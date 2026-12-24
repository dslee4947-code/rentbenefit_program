// DB 정리 3단계: 원장 구간마다 계약 1건이 이어지게 한다.
//
// 배경: 원장(차 1대에 1권) 안에 계약 구간이 있는데, 계약서가 프로그램에 없던 예전 계약 구간은 계약이 비어 있었다.
//       판 차의 원장 24장은 차량 DB에 차가 없어 떠 있었고, 지금 계약인데 구간이 없는 원장도 있었다.
// 승인: 대표님 2026-12-23 "추천대로 목록대로 적용" (업무자료/보고서/2026-12-23_원장_계약구간_잇기_변경예정.html)
//
// 하는 일 (한 트랜잭션, 처음 상태가 목록과 다르면 아무것도 바꾸지 않고 멈춘다)
//  1. 우리 고객 DB에만 고객 4곳을 만든다(시테코·대건하이텍·나은약국·신현용 대표님). 아웃룩은 건드리지 않는다.
//  2. 판 차 24대를 '거래완료'로 차량 DB에 넣고 원장을 잇는다. 차량 코드 = 원장 이름.
//  3. 지난 계약 16건을 '종료'로 넣는다. 번호: 뒤 계약이 있으면 '지금번호-이전N', 판 차면 '차량코드-계약N'.
//     지금 계약에는 previousContract만 채운다(종류·금액·회차표·청구서는 그대로).
//  4. 원장 구간: 비어 있던 구간 10개에 계약을 잇고, 판 차 원장 5장에 구간 6개, 지금 계약 원장 7장에 1구간을 만든다.
//     Ray-039는 구간이 둘이 되어, 엑셀 갱신과 같은 함수(splitByPeriods)로 37~48회차를 2구간 1~12회차로 나눈다.
//  5. 계약금만 냈다 돌려받은 원장 3장(Tesla-003·GLE450·폴스타)을 '보류'로.
//
// 목록에서 뺀 것
//  - 그랜져 원장: 12/23 21:00 엑셀 갱신(adoptSheetsByPlate)이 이미 차(코드 '그랜져'로 바뀜)에 잇고 빈 Grander-013 원장을 지웠다.
//    여기서는 1구간만 만든다.
//  - Grander-007: 단기 월 청구 계약을 구간으로 이으면, 2025년부터 쌓인 다른 단기 고객의 입금 줄까지
//    이 계약 회차의 입금으로 잡힌다(ledgerRentPaid). 진행 중 계약 표시가 바뀌므로 하지 않는다.
//
// 실행:
//   cd server && node migrations/2026-12-23_link_ledger_contract_periods.js --dry-run
//   cd server && node migrations/2026-12-23_link_ledger_contract_periods.js --backup backups/link-ledger-periods-2026-12-23.json

import fs from 'fs';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import connectDB from '../config/db.js';
import Customer from '../models/Customer.js';
import Vehicle from '../models/Vehicle.js';
import Contract from '../models/Contract.js';
import { splitByPeriods } from '../utils/ledgerExcelImport.js';
import { ledgerPaidRoundKeys } from '../utils/ledgerRentPaid.js';
import { contractEndOf } from '../utils/contractTerm.js';

dotenv.config();
mongoose.set('autoIndex', false);

const isDryRun = process.argv.includes('--dry-run');
const backupIdx = process.argv.indexOf('--backup');
const backupPath = backupIdx > 0 ? process.argv[backupIdx + 1] : null;
const { EJSON } = mongoose.mongo.BSON;
const O = (s) => new mongoose.Types.ObjectId(s);
const D = (s) => new Date(`${s}T00:00:00.000Z`);
const DAY = 24 * 60 * 60 * 1000;
const S = String;
const NOTE = 'DB 정리 3단계(2026-12-23)';
// 원장은 고객 입금에서 수수료 275원이 빠진 금액으로 적는다
const FEE_GAP = 275;

// ── 1. 우리 고객 DB에 만들 고객
const NEW_CUSTOMERS = {
  citeco: { name: '㈜시테코', contactName: '이동훈 사장님', bizNo: '120-87-10064', company: '6a98df2f9ded633bbd28c620' },
  daegun: { name: '대건하이텍', contactName: '이기찬 대표님', bizNo: '124-35-63962', company: '6a98df349ded633bbd28c6c4' },
  naeun: { name: '나은약국', bizNo: '114-14-46184', company: '6a98df369ded633bbd28c6ec' },
  shin: { name: '신현용 대표님' }
};

// ── 2. 판 차 24대 (원장 이름 = 차량 코드)
const SOLD = ['Benz-004', 'K8-003', 'Benz-008', 'Benz-018', 'Benz-김의성', 'Benz-전필권', 'Range-001', 'Benz-012', 'Range-002',
  'Benz-011', 'Carnival-001', 'G90-004', 'Benz-007', 'Benz-014', 'Ray-054_1', 'Ray-055_1', 'Ray-056_1', 'GV80-001',
  'Carnival-003', 'Carnival-004', 'Sorento-001_1', 'Ray-033', 'Carnival-005', 'Benz-002'];

// ── 3. 지난 계약 16건
// period: 원장 구간. { seq } = 계약이 비어 있던 그 구간에 잇는다, { seq, create: true } = 구간을 새로 만든다
// next: 이 계약 뒤에 오는 지금 계약(previousContract를 이 계약으로 채운다)
const HWAWOO = { customer: '6a53a2f36b6f20933eea760b', partyType: '법인', company: '6a91a8a7df3ed455b059709a', lease: '법무법인(유)화우' };
const TABARON = { customer: '6a53a2f36b6f20933eea761c', partyType: '법인', company: '6a91a8a6df3ed455b0597046', lease: '타바론코리아㈜' };
const CITECO = { customer: 'new:citeco', partyType: '법인', company: '6a98df2f9ded633bbd28c620', lease: '㈜시테코' };
const PAST = [
  { no: '24110003-이전1', vehicle: 'Benz-003', ...HWAWOO, contractDate: '2021-11-12', deliveryDate: '2021-11-13', term: 36, rentStart: '2021-12-25', billingDay: 25,
    fee: 2932000, deposit: 12360000, advance: 0, takeover: 45114000, endReason: '연장', actualEnd: '2024-11-12', period: { seq: 1 } },
  { no: '24110003-이전2', vehicle: 'Benz-003', ...HWAWOO, kind: '연장', prev: '24110003-이전1', depositCarriedOver: true,
    contractDate: '2024-11-13', deliveryDate: '2021-11-13', term: 12, rentStart: '2024-12-25', billingDay: 25,
    fee: 2025000, deposit: 12360000, advance: 0, takeover: 31579800, endReason: '연장', actualEnd: '2025-11-12', period: { seq: 2 }, next: '24110003' },
  { no: '22030013-이전1', vehicle: 'K9-001', customer: '6a53a2f36b6f20933eea75f6', partyType: '법인', company: '6a91a8a2df3ed455b0596f19', lease: '신흥정보통신㈜',
    contractDate: '2022-04-01', deliveryDate: '2022-04-01', term: 48, rentStart: '2022-04-25', billingDay: 25,
    fee: 1690000, deposit: 0, advance: 0, takeover: 39000000, actualEnd: '2026-03-30', period: { seq: 1 }, next: '22030013' },
  { no: '26060142-이전1', vehicle: 'K8-002_2', customer: '6a53a2f36b6f20933eea7639', partyType: '법인', company: '6a91a8a8df3ed455b05970f8', lease: '특허법인 엠에이피에스',
    contractDate: '2022-07-01', deliveryDate: '2022-07-01', term: 48, rentStart: '2022-07-05', billingDay: 5,
    fee: 563530, deposit: 7020000, advance: 0, takeover: 19269900, endReason: '연장', actualEnd: '2026-06-30', period: { seq: 1 }, next: '26060142' },
  { no: '22070030-이전1', vehicle: 'G80-001', customer: 'new:naeun', partyType: '개인사업자', company: '6a98df369ded633bbd28c6ec', lease: '나은약국',
    contractDate: '2022-08-05', deliveryDate: '2022-08-04', term: 48, rentStart: '2022-08-25', billingDay: 25,
    fee: 1285000, deposit: 18600000, advance: 0, takeover: 18600000, actualEnd: '2025-11-03', period: { seq: 1 }, next: '22070030' },
  { no: '22080031-이전1', vehicle: 'G90-003', customer: '6a53a2f36b6f20933eea763d', partyType: '법인', company: '6a91a8a8df3ed455b059710e', lease: '아이엠앤티㈜',
    contractDate: '2022-08-16', deliveryDate: '2022-08-16', term: 48, rentStart: '2022-08-25', billingDay: 25,
    fee: 2399000, deposit: 35760000, advance: 14240000, takeover: 35760000, endReason: '연장', actualEnd: '2026-08-15', period: { seq: 1 }, next: '22080031' },
  { no: '22100034-이전1', vehicle: 'G80-002', customer: '6a53a2f36b6f20933eea763f', partyType: '법인', company: '6a91a8a7df3ed455b05970a0', lease: '㈜지엔',
    contractDate: '2022-12-01', deliveryDate: '2022-12-01', term: 48, rentStart: '2022-12-25', billingDay: 25,
    fee: 1208000, deposit: 27389000, advance: 0, takeover: 27389000, actualEnd: '2025-12-31', period: { seq: 1 }, next: '22100034' },
  { no: 'Ray-039-계약1', vehicle: 'Ray-039', ...TABARON, contractDate: '2022-01-07', deliveryDate: '2022-01-07', term: 36, rentStart: '2022-01-25', billingDay: 25,
    fee: 393700, deposit: 3825000, advance: 0, takeover: 4065000, endReason: '연장', actualEnd: '2025-01-06', period: { seq: 1, create: true } },
  { no: 'Ray-039-계약2', vehicle: 'Ray-039', ...TABARON, kind: '연장', prev: 'Ray-039-계약1',
    contractDate: '2025-01-20', deliveryDate: '2022-01-07', term: 12, rentStart: '2025-01-25', billingDay: 25,
    fee: 230000, deposit: 0, advance: 0, takeover: 3455250, period: { seq: 2, create: true } },
  { no: 'Ray-022-계약1', vehicle: 'Ray-022', ...CITECO, contractDate: '2021-11-18', deliveryDate: '2021-11-18', term: 60, rentStart: '2021-11-25', billingDay: 25,
    fee: 376700, deposit: 0, advance: 0, takeover: 2506900, period: { seq: 1, create: true } },
  { no: 'Ray-026-계약1', vehicle: 'Ray-026', ...CITECO, contractDate: '2021-11-18', deliveryDate: '2021-11-18', term: 60, rentStart: '2021-11-25', billingDay: 25,
    fee: 366700, deposit: 0, advance: 0, takeover: 2506900, period: { seq: 1, create: true } },
  { no: 'G90-002-계약1', vehicle: 'G90-002', customer: 'new:daegun', partyType: '개인사업자', company: '6a98df349ded633bbd28c6c4', lease: '대건하이텍',
    contractDate: '2022-06-24', deliveryDate: '2022-06-24', term: 48, rentStart: '2022-07-25', billingDay: 25,
    fee: 2707000, deposit: 35760000, advance: 0, takeover: 35760000, period: { seq: 1, create: true } },
  { no: 'G90-006-계약1', vehicle: 'G90-006', customer: 'new:shin', partyType: '일반개인', lease: '신현용 대표님',
    contractDate: '2023-12-28', deliveryDate: '2023-12-28', term: 36, rentStart: '2024-01-15', billingDay: 15,
    fee: 3487000, deposit: 0, advance: 0, takeover: 55167000, period: { seq: 1, create: true } },
  // 원장에서 복원한 3건 (원장 1구간 렌트료 + 275원)
  { no: '22030011-이전1', vehicle: 'Avante-001', customer: '6a98e131e380550d45c68a90', partyType: '일반개인', lease: '김수연 원장님',
    contractDate: '2022-11-01', deliveryDate: '2022-11-01', term: 15,
    fee: 400000, deposit: 0, advance: 0, takeover: 0, endReason: '중도해지', actualEnd: '2024-01-17', period: { seq: 1 }, next: '22030011' },
  { no: '22040024-이전1', vehicle: 'Benz-016', customer: '6a53a2f36b6f20933eea762f', partyType: '법인', company: '6a91a8a5df3ed455b0596fd5', lease: '포어러너캐피탈파트너스㈜',
    contractDate: '2022-05-02', deliveryDate: '2022-05-02', term: 24,
    fee: 3916000, deposit: 65280000, advance: 0, takeover: 0, endReason: '연장', actualEnd: '2024-04-18', period: { seq: 1 }, next: '22040024' },
  { no: '22040014-이전1', vehicle: 'Benz-013', customer: '6a98e0536bc5365cafb7e94b', partyType: '일반개인', lease: '송혁진 대표님',
    contractDate: '2022-04-04', deliveryDate: '2022-04-04', term: 36,
    fee: 2975720, deposit: 90872000, advance: 105608000, takeover: 0, endReason: '연장', actualEnd: '2025-04-03', period: { seq: 1 }, next: '22040014' }
];

// ── 4. 지금 계약인데 구간이 없는 원장 → 1구간 (Tesla-002는 날짜 빈 1구간을 채운다)
const CURRENT = ['Seltos-001', 'Seltos-002', 'Tesla-004', '테슬라-001', 'G80-010', 'Tesla-002', '그랜져'];

// ── 5. 보류로 바꿀 원장
const HOLD = ['Tesla-003', 'GLE450', '폴스타'];

const db = () => mongoose.connection.db;
const col = (name) => db().collection(name);

const metrics = async () => {
  const ledgers = await col('vehicleledgers').find({}).project({ ledgerNo: 1, vehicle: 1, ledgerType: 1, contractPeriods: 1, entries: 1 }).toArray();
  const active = await col('contracts').find({ status: { $nin: ['종료', '중도해지', '임시저장'] } }).project({ _id: 1 }).toArray();
  const activeIds = active.map((c) => S(c._id));
  const schedules = await col('billingschedules').find({ contract: { $in: active.map((c) => c._id) } }).sort({ _id: 1 }).toArray();
  return {
    vehicles: await col('vehicles').countDocuments(),
    sold: await col('vehicles').countDocuments({ status: '거래완료' }),
    contracts: await col('contracts').countDocuments(),
    customers: await col('customers').countDocuments(),
    ledgers: ledgers.length,
    ledgerEntries: ledgers.reduce((s, l) => s + (l.entries?.length || 0), 0),
    ledgerAmount: ledgers.reduce((s, l) => s + (l.entries || []).reduce((a, e) => a + (Number(e.amount) || 0), 0), 0),
    carless: ledgers.filter((l) => !l.vehicle).map((l) => l.ledgerNo).sort(),
    contractlessLongPeriods: ledgers.filter((l) => l.vehicle && l.ledgerType === '장기렌트' && (l.contractPeriods || []).some((p) => !p.contract)).map((l) => l.ledgerNo).sort(),
    billingSchedules: await col('billingschedules').countDocuments(),
    activeScheduleJson: EJSON.stringify(schedules),
    invoices: await col('invoices').countDocuments(),
    excelInvoices: EJSON.stringify(await col('excelinvoices').find({}).sort({ _id: 1 }).toArray()),
    paidKeys: [...await ledgerPaidRoundKeys(activeIds)].sort()
  };
};

const one = async (name, filter) => {
  const list = await col(name).find(filter).toArray();
  if (list.length !== 1) throw new Error(`${name} ${JSON.stringify(filter)}: ${list.length}개 (1개여야 함)`);
  return list[0];
};
const plateKey = (s) => S(s || '').replace(/\s/g, '');
const lastDay = (end) => (end ? new Date(end.getTime() - DAY) : undefined);

const run = async () => {
  await connectDB();
  console.log(`\n[모드] ${isDryRun ? 'DRY-RUN (쓰기 없음)' : '실제 실행'}`);
  if (!isDryRun && !backupPath) throw new Error('--backup <파일> 을 주세요.');

  // ── 처음 상태 확인
  const exists = await col('contracts').find({ contractNo: { $in: PAST.map((p) => p.no) } }).project({ contractNo: 1 }).toArray();
  if (exists.length) throw new Error(`이미 있는 계약번호: ${exists.map((c) => c.contractNo).join(', ')}`);
  for (const c of Object.values(NEW_CUSTOMERS)) {
    if (await col('customers').findOne({ name: c.name, source: 'manual' })) throw new Error(`고객 ${c.name}이 이미 있음`);
  }

  const ledgerByNo = {};
  const vehicleByCode = {};
  const loadLedger = async (no) => { ledgerByNo[no] ||= await one('vehicleledgers', { ledgerNo: no }); return ledgerByNo[no]; };
  const loadVehicle = async (code) => { vehicleByCode[code] ||= await one('vehicles', { code }); return vehicleByCode[code]; };

  for (const p of PAST) {
    const v = await loadVehicle(p.vehicle);
    const l = await loadLedger(p.vehicle);
    if (S(l.vehicle) !== S(v._id)) throw new Error(`원장 ${p.vehicle}이 차 ${p.vehicle}에 이어져 있지 않음`);
    const periods = l.contractPeriods || [];
    if (p.period.create) {
      if (periods.some((x) => x.seq === p.period.seq)) throw new Error(`${p.vehicle} ${p.period.seq}구간이 이미 있음`);
      if (p.period.seq === 1 && periods.length) throw new Error(`${p.vehicle}에 구간이 이미 있음`);
    } else {
      const target = periods.find((x) => x.seq === p.period.seq);
      if (!target) throw new Error(`${p.vehicle} ${p.period.seq}구간이 없음`);
      if (target.contract) throw new Error(`${p.vehicle} ${p.period.seq}구간에 이미 계약이 있음`);
    }
    if (p.company && !(await col('companies').findOne({ _id: O(p.company) }))) throw new Error(`${p.no} 사업자 없음`);
    if (!p.customer.startsWith('new:') && !(await col('customers').findOne({ _id: O(p.customer) }))) throw new Error(`${p.no} 고객 없음`);
    if (p.next) {
      const next = await one('contracts', { contractNo: p.next });
      if (next.previousContract) throw new Error(`계약 ${p.next}에 이미 이전 계약이 있음`);
      if (!(next.vehicles || []).some((id) => S(id) === S(v._id)) && S(next.vehicle) !== S(v._id)) throw new Error(`계약 ${p.next}의 차가 ${p.vehicle}이 아님`);
      p.nextDoc = next;
    }
  }

  const currentPlan = [];
  for (const no of CURRENT) {
    const l = await loadLedger(no);
    const v = l.vehicle && await col('vehicles').findOne({ _id: l.vehicle });
    if (!v || !v.contract || S(v.contract) !== S(l.contract)) throw new Error(`원장 ${no}의 계약이 차의 계약과 다름`);
    const periods = l.contractPeriods || [];
    const emptyOne = periods.length === 1 && !periods[0].contract && !periods[0].startDate;
    if (periods.length && !emptyOne) throw new Error(`원장 ${no}에 이미 구간이 있음`);
    currentPlan.push({ ledger: l, contract: await one('contracts', { _id: v.contract }), fill: emptyOne });
  }

  const soldPlan = [];
  const allVehicles = await col('vehicles').find({}).project({ code: 1, plateNo: 1, plateHistory: 1 }).toArray();
  const usedPlates = new Set(allVehicles.flatMap((v) => [v.plateNo, ...(v.plateHistory || []).map((h) => h.plateNo)]).map(plateKey).filter(Boolean));
  for (const no of SOLD) {
    const l = await loadLedger(no);
    if (l.vehicle) throw new Error(`원장 ${no}이 이미 차에 이어져 있음`);
    if (l.status !== '거래완료') throw new Error(`원장 ${no} 상태가 거래완료가 아님 (${l.status})`);
    if (!plateKey(l.header?.plateNo)) throw new Error(`원장 ${no}에 차량번호가 없음`);
    if (usedPlates.has(plateKey(l.header.plateNo))) throw new Error(`차량번호 ${l.header.plateNo}를 쓰는 차가 있음`);
    if (allVehicles.some((v) => v.code === no)) throw new Error(`차량 코드 ${no}가 이미 있음`);
    soldPlan.push(l);
  }

  for (const no of HOLD) {
    const l = await loadLedger(no);
    if (l.vehicle || l.status !== '차량미배정') throw new Error(`원장 ${no}이 차량미배정 상태가 아님`);
  }
  console.log('처음 상태 확인: 목록과 같음');

  const before = await metrics();
  console.log('적용 전', { ...before, activeScheduleJson: `${before.activeScheduleJson.length}자`, excelInvoices: `${before.excelInvoices.length}자`, paidKeys: `${before.paidKeys.length}개` });

  // ── 백업
  if (!isDryRun) {
    const ledgerIds = Object.values(ledgerByNo).map((l) => l._id);
    const backup = {
      at: new Date(),
      ledgers: await col('vehicleledgers').find({ _id: { $in: ledgerIds } }).toArray(),
      contracts: await col('contracts').find({ _id: { $in: PAST.filter((p) => p.nextDoc).map((p) => p.nextDoc._id) } }).toArray()
    };
    fs.writeFileSync(backupPath, EJSON.stringify(backup, null, 1));
    console.log(`백업: ${backupPath} (원장 ${backup.ledgers.length}, 계약 ${backup.contracts.length})`);
  }

  // ── 적용
  const log = [];
  const work = async (session) => {
    const o = { session };
    const save = async (Model, doc) => {
      const m = new Model(doc);
      await m.validate();
      if (!isDryRun) await m.save(o);
      return m;
    };

    // 1. 고객
    const customerIds = {};
    let n = (await col('customers').countDocuments({}, o)) + 1;
    for (const [key, c] of Object.entries(NEW_CUSTOMERS)) {
      while (await col('customers').findOne({ customerId: `CUST${n}` }, o)) n += 1;
      const doc = await save(Customer, {
        customerId: `CUST${n}`, name: c.name, contactName: c.contactName, bizNo: c.bizNo, source: 'manual',
        companies: c.company ? [{ companyId: O(c.company), role: '대표', isPrimary: true }] : []
      });
      customerIds[key] = doc._id;
      log.push(`고객 ${doc.customerId} ${c.name}`);
      n += 1;
    }

    // 2. 판 차
    for (const l of soldPlan) {
      const h = l.header || {};
      const reg = h.registeredAt && new Date(h.registeredAt).getUTCFullYear() > 1900 ? h.registeredAt : undefined;
      const v = await save(Vehicle, {
        code: l.ledgerNo, carModel: h.carModel || l.ledgerNo.split(/[-_]/)[0], carSpec: h.carSpec || undefined,
        plateNo: h.plateNo, vin: h.vin || undefined, cc: h.cc || undefined, year: h.year || undefined,
        registrationDate: reg, carPrice: h.carPrice || undefined, status: '거래완료',
        notes: `${NOTE}: 판매완료 원장 ${l.ledgerNo}에서 만든 판 차 기록. 마지막 고객 ${[h.customerName, h.contractorName].filter(Boolean).join(' / ') || '-'}`
      });
      if (!isDryRun) await col('vehicleledgers').updateOne({ _id: l._id }, { $set: { vehicle: v._id } }, o);
      vehicleByCode[l.ledgerNo] = v;
    }
    log.push(`판 차 ${soldPlan.length}대 거래완료로 등록, 원장 연결`);

    // 3. 지난 계약
    const contractByNo = {};
    for (const p of PAST) {
      const v = vehicleByCode[p.vehicle];
      const customer = p.customer.startsWith('new:') ? customerIds[p.customer.slice(4)] : O(p.customer);
      const prev = p.prev ? contractByNo[p.prev] : null;
      const c = await save(Contract, {
        contractNo: p.no, vehicle: v._id, vehicles: [v._id], customer,
        partyType: p.partyType, companyId: p.company ? O(p.company) : undefined, leaseCompany: p.lease,
        contractDate: D(p.contractDate), deliveryDate: D(p.deliveryDate), termMonths: p.term,
        rentStartDate: p.rentStart ? D(p.rentStart) : undefined,
        status: '종료', rentalKind: '장기렌트', contractKind: p.kind || '신규',
        previousContract: prev?._id, depositCarriedOver: Boolean(p.depositCarriedOver),
        endReason: p.endReason, actualEndDate: p.actualEnd ? D(p.actualEnd) : undefined,
        pricing: { monthlyFee: p.fee, deposit: p.deposit, advancePayment: p.advance, takeoverPrice: p.takeover, paymentTerm: p.term, billingDay: p.billingDay },
        customerFolder: p.lease,
        endDate: contractEndOf({ contractKind: p.kind || '신규', contractDate: D(p.contractDate), deliveryDate: D(p.deliveryDate), termMonths: p.term })
      });
      contractByNo[p.no] = c;

      // 원장 구간
      const l = ledgerByNo[p.vehicle];
      if (p.period.create) {
        const period = {
          _id: new mongoose.Types.ObjectId(), seq: p.period.seq, contract: c._id, contractNo: p.no,
          startDate: D(p.contractDate), endDate: lastDay(c.endDate), rentStartDate: p.rentStart ? D(p.rentStart) : undefined,
          termMonths: p.term, monthlyRent: p.fee - FEE_GAP, deposit: p.deposit, advancePayment: p.advance, takeoverPrice: p.takeover,
          note: `${NOTE}: ${p.kind === '연장' ? '연장 계약' : '최초 계약'}. 계약서는 프로그램에 없음`
        };
        if (!isDryRun) await col('vehicleledgers').updateOne({ _id: l._id }, { $push: { contractPeriods: period } }, o);
        l.contractPeriods = [...(l.contractPeriods || []), period];
        log.push(`계약 ${p.no} → 원장 ${l.ledgerNo} ${p.period.seq}구간 새로 만듦`);
      } else {
        if (!isDryRun) {
          await col('vehicleledgers').updateOne({ _id: l._id }, { $set: { 'contractPeriods.$[p].contract': c._id, 'contractPeriods.$[p].contractNo': p.no } },
            { ...o, arrayFilters: [{ 'p.seq': p.period.seq }] });
        }
        log.push(`계약 ${p.no} → 원장 ${l.ledgerNo} ${p.period.seq}구간에 연결`);
      }
      if (p.nextDoc) {
        if (!isDryRun) await col('contracts').updateOne({ _id: p.nextDoc._id }, { $set: { previousContract: c._id } }, o);
        log.push(`  지금 계약 ${p.next}의 이전 계약 = ${p.no}`);
      }
    }

    // Ray-039: 구간이 둘이 되어 엑셀의 연속 회차(1~48)를 구간별 회차로 나눈다 (엑셀 갱신과 같은 함수)
    const ray = await col('vehicleledgers').findOne({ ledgerNo: 'Ray-039' }, o);
    const rayEntries = ray.entries.map((e) => ({ ...e }));
    const moved = splitByPeriods(rayEntries, isDryRun ? ledgerByNo['Ray-039'].contractPeriods : ray.contractPeriods);
    if (!isDryRun) await col('vehicleledgers').updateOne({ _id: ray._id }, { $set: { entries: rayEntries } }, o);
    log.push(`원장 Ray-039 ${moved}줄을 2구간으로 (금액·줄 수 그대로)`);

    // 4. 지금 계약 1구간
    for (const { ledger: l, contract: c, fill } of currentPlan) {
      const t = l.terms || {};
      const pr = c.pricing || {};
      const period = {
        seq: 1, contract: c._id, contractNo: c.contractNo, startDate: c.contractDate, endDate: c.endDate,
        rentStartDate: t.rentStartDate || c.rentStartDate || undefined,
        termMonths: t.termMonths ?? c.termMonths ?? pr.paymentTerm, monthlyRent: t.monthlyRent ?? pr.monthlyFee,
        deposit: t.deposit ?? pr.deposit, advancePayment: t.advancePayment ?? pr.advancePayment, takeoverPrice: t.takeoverPrice ?? pr.takeoverPrice,
        note: `${NOTE}: 지금 계약으로 1구간`
      };
      if (!isDryRun) {
        if (fill) {
          const set = Object.fromEntries(Object.entries(period).filter(([, v]) => v !== undefined).map(([k, v]) => [`contractPeriods.0.${k}`, v]));
          await col('vehicleledgers').updateOne({ _id: l._id }, { $set: set }, o);
        } else {
          await col('vehicleledgers').updateOne({ _id: l._id }, { $push: { contractPeriods: { _id: new mongoose.Types.ObjectId(), ...period } } }, o);
        }
      }
      log.push(`원장 ${l.ledgerNo} 1구간 ${fill ? '채움' : '만듦'} (${c.contractNo}, 월 ${period.monthlyRent ?? '-'})`);
    }

    // 5. 보류
    if (!isDryRun) await col('vehicleledgers').updateMany({ ledgerNo: { $in: HOLD } }, { $set: { status: '보류' } }, o);
    log.push(`원장 ${HOLD.join('·')} 보류`);
  };

  if (isDryRun) await work(undefined);
  else {
    const session = mongoose.connection.getClient().startSession();
    try { await session.withTransaction(() => work(session)); } finally { await session.endSession(); }
  }
  console.log(`\n  - ${log.join('\n  - ')}`);

  // ── 확인
  if (isDryRun) return;
  const after = await metrics();
  console.log('\n적용 후', { ...after, activeScheduleJson: `${after.activeScheduleJson.length}자`, excelInvoices: `${after.excelInvoices.length}자`, paidKeys: `${after.paidKeys.length}개` });
  const expectCarless = ['GLE450', 'G80', 'Tesla-003', '공통지출내역', '셀토스', '아이오닉', '판매완료_갑지_1', '폴스타'].sort();
  const tesla2 = currentPlan.find((x) => x.ledger.ledgerNo === 'Tesla-002').contract;
  const addedKeys = after.paidKeys.filter((k) => !before.paidKeys.includes(k));
  const lostKeys = before.paidKeys.filter((k) => !after.paidKeys.includes(k));
  const checks = [
    ['차량 24대 늘어남 (판 차)', after.vehicles === before.vehicles + 24],
    ['거래완료 24대 늘어남', after.sold === before.sold + 24],
    ['계약 16건 늘어남', after.contracts === before.contracts + 16],
    ['고객 4곳 늘어남', after.customers === before.customers + 4],
    ['원장 권 수 그대로', after.ledgers === before.ledgers],
    ['원장 입출금 줄 수 그대로', after.ledgerEntries === before.ledgerEntries],
    ['원장 입출금 합계 그대로', after.ledgerAmount === before.ledgerAmount],
    ['청구 회차표 건수 그대로', after.billingSchedules === before.billingSchedules],
    ['진행 중 계약 회차표 내용 그대로', after.activeScheduleJson === before.activeScheduleJson],
    ['청구서 건수 그대로', after.invoices === before.invoices],
    ['엑셀 청구서 그대로', after.excelInvoices === before.excelInvoices],
    ['차 없는 원장은 8장만', JSON.stringify(after.carless) === JSON.stringify(expectCarless)],
    // Avante-003은 원장 종류가 단기렌트라 이 목록에 들지 않는다(빈 1구간은 그대로 둔다)
    ['계약 빈 장기 구간은 Ray-035만', JSON.stringify(after.contractlessLongPeriods) === JSON.stringify(['Ray-035'])],
    ['원장 입금으로 본 회차: 빠진 것 없음', lostKeys.length === 0],
    ['원장 입금으로 본 회차: 새로 생긴 것은 Tesla-002 계약뿐', addedKeys.every((k) => k.startsWith(`${S(tesla2._id)}|`))]
  ];
  for (const [label, ok] of checks) console.log(`${ok ? '✅' : '❌'} ${label}`);
  if (addedKeys.length) console.log(`  새로 입금으로 잡힌 회차: ${addedKeys.join(', ')} (Tesla-002 ${tesla2.contractNo})`);
  if (JSON.stringify(after.carless) !== JSON.stringify(expectCarless)) console.log('  차 없는 원장:', after.carless.join(', '));
  if (JSON.stringify(after.contractlessLongPeriods) !== JSON.stringify(['Ray-035'])) console.log('  계약 빈 장기 구간:', after.contractlessLongPeriods.join(', '));
  if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
};

run()
  .catch((err) => { console.error('\n멈춤:', err.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
