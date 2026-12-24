// DB 정리 3단계 마무리 + 4단계: 대표님 답(2026-12-24)대로 원장 3곳을 고치고 차대번호 겹침 방지 색인을 건다.
//
// 대표님 답 (2026-12-24)
//  - "셀토스 원장(차량가 27,899,608원)은 Seltos-003(주식회사 레이) 이걸로"
//  - "G80 원장은 G80-010 맞아, 하나로 만들어줘"
//  - "Ray-035 1구간은 청담건설(21110029)이야. 청담건설 대표님이 김의성 위원장님이야"
//  - "차대번호 unique index 바로 진행해줘"
//
// 하는 일 (데이터는 한 트랜잭션. 처음 상태가 아래와 다르면 아무것도 바꾸지 않고 멈춘다)
//  1. '셀토스' 원장을 Seltos-003(주식회사 레이)에 잇는다. 원장 이름은 엑셀 시트 이름이라 그대로 둔다.
//  2. 'G80' 원장을 지운다. 엑셀에서 시트 이름이 G80-010으로 바뀐 뒤 남은 옛 원장이다. 줄 2개(11/27 차량가·보험)는
//     G80-010 원장에 같은 날짜·금액으로 이미 있다. 엑셀에 'G80' 시트가 없어 다시 생기지 않는다.
//  3. Ray-035 1구간(2021-11~2023-11)에 청담건설의 지난 계약 '21110029-이전1'(종료)을 만들어 잇는다.
//     21110029는 2구간(2023-11~2026-11, 36개월) 계약이라 두 구간을 한 계약에 이으면 1~24회차와 1~36회차가 같은 회차로
//     섞인다(utils/ledgerRentPaid.js). 그래서 어제 다른 차와 같이 '지금번호-이전N'으로 따로 둔다.
//  4. 차대번호에 공백이 섞인 차 1대(Sportage-001)를 공백 없이 고친 뒤, 차대번호 겹침 방지 색인(vin_1)을 건다.
//     빈 차대번호는 색인에서 뺀다(아직 모르는 차가 26대).
//
// 실행:
//   cd server && node migrations/2026-12-24_ledger_answers_and_vin_index.js --dry-run
//   cd server && node migrations/2026-12-24_ledger_answers_and_vin_index.js --backup backups/ledger-answers-vin-index-2026-12-24.json

import fs from 'fs';
import path from 'path';
import os from 'os';
import XLSX from 'xlsx';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import connectDB from '../config/db.js';
import Contract from '../models/Contract.js';
import { ledgerPaidRoundKeys } from '../utils/ledgerRentPaid.js';
import { contractEndOf } from '../utils/contractTerm.js';
import { vinKey } from '../utils/vehicleIdentity.js';

dotenv.config();
mongoose.set('autoIndex', false);

const isDryRun = process.argv.includes('--dry-run');
const backupIdx = process.argv.indexOf('--backup');
const backupPath = backupIdx > 0 ? process.argv[backupIdx + 1] : null;
const { EJSON } = mongoose.mongo.BSON;
const O = (s) => new mongoose.Types.ObjectId(s);
const D = (s) => new Date(`${s}T00:00:00.000Z`);
const S = String;
const NOTE = 'DB 정리(2026-12-24, 대표님 답)';
const FEE_GAP = 275; // 원장 렌트료 = 고객 입금 - 수수료 275원

const SELTOS = { ledgerNo: '셀토스', vehicleCode: 'Seltos-003', company: '6a91a8a6df3ed455b0597058' };
const G80 = { ledgerNo: 'G80', into: 'G80-010' };
const RAY = {
  ledgerNo: 'Ray-035', next: '21110029', no: '21110029-이전1',
  customer: '6a53a2f36b6f20933eea7611', company: '6a91a8a3df3ed455b0596f69', partyType: '개인사업자', lease: '청담건설',
  contractDate: '2021-11-25', deliveryDate: '2021-11-25', rentStart: '2021-12-25', billingDay: 25, term: 24, actualEnd: '2023-11-24'
};
const EXCEL_DIR = process.env.LEDGER_EXCEL_LOCAL_DIR
  || path.join(os.homedir(), 'OneDrive - CEO', 'rentbenefit', '5. 렌트카_정산서', '1.렌트베네핏 갑지');

const col = (name) => mongoose.connection.db.collection(name);
const one = async (name, filter) => {
  const list = await col(name).find(filter).toArray();
  if (list.length !== 1) throw new Error(`${name} ${JSON.stringify(filter)}: ${list.length}개 (1개여야 함)`);
  return list[0];
};
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const entryKey = (e) => [e.side, e.category, Math.round(Number(e.amount) || 0), day(e.date)].join('|');

const metrics = async () => {
  const ledgers = await col('vehicleledgers').find({}).project({ ledgerNo: 1, vehicle: 1, ledgerType: 1, contractPeriods: 1, entries: 1 }).toArray();
  const active = await col('contracts').find({ status: { $nin: ['종료', '중도해지', '임시저장'] } }).project({ _id: 1 }).toArray();
  const schedules = await col('billingschedules').find({ contract: { $in: active.map((c) => c._id) } }).sort({ _id: 1 }).toArray();
  return {
    vehicles: await col('vehicles').countDocuments(),
    contracts: await col('contracts').countDocuments(),
    ledgers: ledgers.length,
    ledgerEntries: ledgers.reduce((s, l) => s + (l.entries?.length || 0), 0),
    ledgerAmount: Math.round(ledgers.reduce((s, l) => s + (l.entries || []).reduce((a, e) => a + (Number(e.amount) || 0), 0), 0)),
    carless: ledgers.filter((l) => !l.vehicle).map((l) => l.ledgerNo).sort(),
    contractlessLongPeriods: ledgers.filter((l) => l.vehicle && l.ledgerType === '장기렌트' && (l.contractPeriods || []).some((p) => !p.contract)).map((l) => l.ledgerNo).sort(),
    billingSchedules: await col('billingschedules').countDocuments(),
    activeScheduleJson: EJSON.stringify(schedules),
    invoices: await col('invoices').countDocuments(),
    excelInvoices: EJSON.stringify(await col('excelinvoices').find({}).sort({ _id: 1 }).toArray()),
    paidKeys: [...await ledgerPaidRoundKeys(active.map((c) => S(c._id)))].sort()
  };
};

const excelSheetNames = () => {
  const files = fs.readdirSync(EXCEL_DIR).filter((n) => /\.xlsx?$/i.test(n) && !n.startsWith('~$'));
  if (!files.length) throw new Error(`갑지 엑셀을 찾지 못함: ${EXCEL_DIR}`);
  return files.flatMap((f) => XLSX.read(fs.readFileSync(path.join(EXCEL_DIR, f)), { type: 'buffer', bookSheets: true }).SheetNames);
};

const run = async () => {
  await connectDB();
  console.log(`\n[모드] ${isDryRun ? 'DRY-RUN (쓰기 없음)' : '실제 실행'}`);
  if (!isDryRun && !backupPath) throw new Error('--backup <파일> 을 주세요.');

  // ── 처음 상태 확인
  const sheets = new Set(excelSheetNames());
  if (!sheets.has(SELTOS.ledgerNo)) throw new Error(`엑셀에 '${SELTOS.ledgerNo}' 시트가 없음`);
  if (sheets.has(G80.ledgerNo)) throw new Error(`엑셀에 '${G80.ledgerNo}' 시트가 아직 있음 — 지우면 엑셀 갱신 때 다시 생긴다`);
  if (!sheets.has(G80.into)) throw new Error(`엑셀에 '${G80.into}' 시트가 없음`);

  const seltos = await one('vehicleledgers', { ledgerNo: SELTOS.ledgerNo });
  const seltosCar = await one('vehicles', { code: SELTOS.vehicleCode });
  if (seltos.vehicle || seltos.status !== '차량미배정') throw new Error(`원장 ${SELTOS.ledgerNo}이 차량미배정이 아님`);
  if (!seltos.entries.some((e) => e.category === '차량가' && Math.round(e.amount) === 27899608)) throw new Error('셀토스 원장에 차량가 27,899,608원 줄이 없음');
  if (await col('vehicleledgers').findOne({ vehicle: seltosCar._id })) throw new Error(`${SELTOS.vehicleCode}에 이미 원장이 있음`);
  if (S(seltosCar.company) !== SELTOS.company) throw new Error(`${SELTOS.vehicleCode}의 계약사가 주식회사 레이가 아님`);

  const g80 = await one('vehicleledgers', { ledgerNo: G80.ledgerNo });
  const g80010 = await one('vehicleledgers', { ledgerNo: G80.into });
  if (g80.vehicle) throw new Error(`원장 ${G80.ledgerNo}이 차에 이어져 있음`);
  const inTarget = new Set(g80010.entries.map(entryKey));
  const missing = g80.entries.filter((e) => !inTarget.has(entryKey(e)));
  if (missing.length) throw new Error(`G80 원장 줄 중 G80-010에 없는 줄: ${missing.map(entryKey).join(', ')}`);
  for (const name of ['contracts', 'billingschedules', 'invoices', 'vehicles']) {
    if (await col(name).findOne({ $or: [{ ledger: g80._id }, { vehicleLedger: g80._id }, { ledgerId: g80._id }] })) throw new Error(`${name}이 G80 원장을 가리킴`);
  }

  const ray = await one('vehicleledgers', { ledgerNo: RAY.ledgerNo });
  const p1 = (ray.contractPeriods || []).find((p) => p.seq === 1);
  const p2 = (ray.contractPeriods || []).find((p) => p.seq === 2);
  if (!p1 || p1.contract) throw new Error('Ray-035 1구간이 없거나 이미 계약이 있음');
  const next = await one('contracts', { contractNo: RAY.next });
  if (!p2 || S(p2.contract) !== S(next._id)) throw new Error('Ray-035 2구간이 21110029가 아님');
  if (next.previousContract) throw new Error('21110029에 이미 이전 계약이 있음');
  if (S(next.companyId) !== RAY.company || S(next.customer) !== RAY.customer) throw new Error('21110029의 계약자가 청담건설이 아님');
  if (await col('contracts').findOne({ contractNo: RAY.no })) throw new Error(`계약번호 ${RAY.no}가 이미 있음`);
  if (S(ray.vehicle) !== S(next.vehicle)) throw new Error('Ray-035 원장의 차와 21110029의 차가 다름');

  const vehicles = await col('vehicles').find({}).project({ code: 1, vin: 1 }).toArray();
  const byVin = {};
  vehicles.forEach((v) => { const k = vinKey(v.vin); if (k) (byVin[k] ||= []).push(v.code); });
  const dupVins = Object.entries(byVin).filter(([, a]) => a.length > 1);
  if (dupVins.length) throw new Error(`차대번호가 겹치는 차: ${JSON.stringify(dupVins)}`);
  const unnormalized = vehicles.filter((v) => typeof v.vin === 'string' && v.vin !== vinKey(v.vin));
  if ((await col('vehicles').indexes()).some((i) => i.key?.vin === 1)) throw new Error('차대번호 색인이 이미 있음');
  console.log('처음 상태 확인: 목록과 같음');

  const before = await metrics();
  console.log('적용 전', { ...before, activeScheduleJson: `${before.activeScheduleJson.length}자`, excelInvoices: `${before.excelInvoices.length}자`, paidKeys: `${before.paidKeys.length}개` });

  // ── 백업
  if (!isDryRun) {
    const backup = {
      at: new Date(),
      ledgers: await col('vehicleledgers').find({ _id: { $in: [seltos._id, g80._id, ray._id] } }).toArray(),
      contracts: await col('contracts').find({ _id: next._id }).toArray(),
      vehicles: await col('vehicles').find({ _id: { $in: unnormalized.map((v) => v._id) } }).toArray()
    };
    fs.writeFileSync(backupPath, EJSON.stringify(backup, null, 1));
    console.log(`백업: ${backupPath} (원장 ${backup.ledgers.length}, 계약 ${backup.contracts.length}, 차량 ${backup.vehicles.length})`);
  }

  // ── 적용
  const log = [];
  const work = async (session) => {
    const o = { session };
    const w = async (fn) => { if (!isDryRun) await fn(); };

    // 1. 셀토스 → Seltos-003
    await w(() => col('vehicleledgers').updateOne({ _id: seltos._id, vehicle: null }, {
      $set: { vehicle: seltosCar._id, company: O(SELTOS.company), status: '운용중' }
    }, o));
    log.push(`원장 '${SELTOS.ledgerNo}' → ${SELTOS.vehicleCode} (주식회사 레이), 운용중`);

    // 2. G80 옛 원장 지우기
    await w(() => col('vehicleledgers').deleteOne({ _id: g80._id, vehicle: null }, o));
    log.push(`원장 '${G80.ledgerNo}' 지움 (줄 ${g80.entries.length}개는 ${G80.into}에 이미 있음)`);

    // 3. Ray-035 1구간 = 청담건설 21110029-이전1
    const c = new Contract({
      contractNo: RAY.no, vehicle: next.vehicle, vehicles: [next.vehicle], customer: O(RAY.customer),
      partyType: RAY.partyType, companyId: O(RAY.company), leaseCompany: RAY.lease,
      contractDate: D(RAY.contractDate), deliveryDate: D(RAY.deliveryDate), termMonths: RAY.term, rentStartDate: D(RAY.rentStart),
      status: '종료', rentalKind: '장기렌트', contractKind: '신규',
      actualEndDate: D(RAY.actualEnd),
      pricing: { monthlyFee: (p1.monthlyRent || 0) + FEE_GAP, deposit: 0, advancePayment: 0, paymentTerm: RAY.term, billingDay: RAY.billingDay },
      customerFolder: RAY.lease,
      endDate: contractEndOf({ contractKind: '신규', contractDate: D(RAY.contractDate), deliveryDate: D(RAY.deliveryDate), termMonths: RAY.term })
    });
    await c.validate();
    await w(() => c.save(o));
    await w(() => col('vehicleledgers').updateOne({ _id: ray._id }, {
      $set: {
        'contractPeriods.$[p].contract': c._id,
        'contractPeriods.$[p].contractNo': RAY.no,
        'contractPeriods.$[p].note': `청담건설(대표 김의성 위원장님) 계약, 2021-11~2023-11. 2023-11-30 승계수수료 뒤 21110029(3년)로 이어짐. 계약서는 프로그램에 없음. ${NOTE}`
      }
    }, { ...o, arrayFilters: [{ 'p.seq': 1 }] }));
    await w(() => col('contracts').updateOne({ _id: next._id }, { $set: { previousContract: c._id } }, o));
    log.push(`계약 ${RAY.no} (청담건설, 종료, 월 ${(p1.monthlyRent || 0) + FEE_GAP}) → 원장 Ray-035 1구간, 21110029의 이전 계약`);

    // 4. 차대번호 공백 정리
    for (const v of unnormalized) {
      await w(() => col('vehicles').updateOne({ _id: v._id }, { $set: { vin: vinKey(v.vin) } }, o));
      log.push(`차량 ${v.code} 차대번호 [${v.vin}] → ${vinKey(v.vin)}`);
    }
  };

  if (isDryRun) await work(undefined);
  else {
    const session = mongoose.connection.getClient().startSession();
    try { await session.withTransaction(() => work(session)); } finally { await session.endSession(); }
  }

  // 5. 색인 (트랜잭션 밖)
  if (!isDryRun) {
    await col('vehicles').createIndex({ vin: 1 }, { name: 'vin_1', unique: true, partialFilterExpression: { vin: { $type: 'string', $gt: '' } } });
  }
  log.push('차대번호 겹침 방지 색인 vin_1 (빈 값 제외)');
  console.log(`\n  - ${log.join('\n  - ')}`);

  // ── 확인
  if (isDryRun) return;
  const after = await metrics();
  console.log('\n적용 후', { ...after, activeScheduleJson: `${after.activeScheduleJson.length}자`, excelInvoices: `${after.excelInvoices.length}자`, paidKeys: `${after.paidKeys.length}개` });
  const g80Amount = Math.round(g80.entries.reduce((a, e) => a + (Number(e.amount) || 0), 0));
  const expectCarless = before.carless.filter((n) => n !== SELTOS.ledgerNo && n !== G80.ledgerNo);
  const vinIndex = (await col('vehicles').indexes()).find((i) => i.name === 'vin_1');
  let blocked = false;
  try {
    const dupVin = (await col('vehicles').findOne({ vin: { $type: 'string', $gt: '' } })).vin;
    const s = mongoose.connection.getClient().startSession();
    try {
      await s.withTransaction(async () => {
        await col('vehicles').insertOne({ code: '__vin_index_check__', vin: dupVin }, { session: s });
        throw new Error('rollback');
      });
    } finally { await s.endSession(); }
  } catch (err) { blocked = err.code === 11000; }
  const checks = [
    ['차량 수 그대로', after.vehicles === before.vehicles],
    ['계약 1건 늘어남', after.contracts === before.contracts + 1],
    ['원장 1권 줄어듦 (G80)', after.ledgers === before.ledgers - 1],
    [`원장 줄 ${g80.entries.length}개 줄어듦 (G80, G80-010에 같은 줄 있음)`, after.ledgerEntries === before.ledgerEntries - g80.entries.length],
    ['원장 합계는 G80 금액만큼만 줄어듦', after.ledgerAmount === before.ledgerAmount - g80Amount],
    ['청구 회차표 건수 그대로', after.billingSchedules === before.billingSchedules],
    ['진행 중 계약 회차표 내용 그대로', after.activeScheduleJson === before.activeScheduleJson],
    ['청구서 건수 그대로', after.invoices === before.invoices],
    ['엑셀 청구서 그대로', after.excelInvoices === before.excelInvoices],
    ['진행 중 계약의 원장 입금 회차 그대로', JSON.stringify(after.paidKeys) === JSON.stringify(before.paidKeys)],
    ['차 없는 원장에서 셀토스·G80이 빠짐', JSON.stringify(after.carless) === JSON.stringify(expectCarless)],
    ['계약 빈 장기 구간 없음 (Ray-035 정리)', after.contractlessLongPeriods.length === 0],
    ['차대번호 색인이 unique로 걸림', Boolean(vinIndex?.unique)],
    ['같은 차대번호를 넣으면 DB가 막음', blocked]
  ];
  for (const [label, ok] of checks) console.log(`${ok ? '✅' : '❌'} ${label}`);
  if (after.contractlessLongPeriods.length) console.log('  계약 빈 장기 구간:', after.contractlessLongPeriods.join(', '));
  console.log('  차 없는 원장:', after.carless.join(', '));
  if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
};

run()
  .catch((err) => { console.error('\n멈춤:', err.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
