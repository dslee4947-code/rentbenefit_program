// DB 정리 2단계: 차량 DB에 두세 번 등록된 차 11대를 한 기록으로 합친다.
//
// 배경: 9/3 엑셀 이관 때 지난 계약마다 차가 새로 생겨(코드 끝 _1·_2) 같은 차대번호가 12개 더 있었다.
//       정비 기록·일정·원장이 사본에 갈라져 있어 차 한 대의 이력과 손익을 한곳에서 볼 수 없었다.
//       125호5280 아반떼는 12/1 반납 차를 신규 계약으로 넣어 Avante-006이 새로 생겼다.
// 승인: 대표님 2026-12-23 "추천대로 목록대로 적용" (업무자료/보고서/2026-12-23_겹친차량_합치기_변경예정.html)
//
// 하는 일
//  - 사본에 붙은 정비·일정·견적·원장 등을 남길 차로 옮기고, 사본 문서는 남길 차의 mergedRecords에 통째로 남긴 뒤 지운다.
//  - 주행거리는 큰 값. 차량 코드·계약번호·청구서·폴더·엑셀은 바꾸지 않는다.
//  - 아반떼: 계약 CUST093-2612-02를 Avante-002에 재렌트로 붙이고(이전 계약 22030012), 같은 원장에 구간을 붙인다.
//            평가액은 나중에 계약 화면에서 넣는다(대표님 추천안 승인).
//  - 같은 아반떼를 한 번 더 등록하다 남은 계약 CUST093-2612-01과 빈 원장 Avante-005를 지운다.
//  - 차와 끊겨 있던 원장 Ray-039를 차 Ray-039에 잇는다.
// 차 한 대씩 트랜잭션으로 처리한다. 처음 상태가 목록과 다르면 아무것도 바꾸지 않고 멈춘다.
//
// 실행:
//   cd server && node migrations/2026-12-23_merge_duplicate_vehicles.js --dry-run
//   cd server && node migrations/2026-12-23_merge_duplicate_vehicles.js --backup backups/merge-duplicate-vehicles-2026-12-23.json

import fs from 'fs';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import connectDB from '../config/db.js';

dotenv.config();
mongoose.set('autoIndex', false);

const isDryRun = process.argv.includes('--dry-run');
const backupIdx = process.argv.indexOf('--backup');
const backupPath = backupIdx > 0 ? process.argv[backupIdx + 1] : null;
const { EJSON } = mongoose.mongo.BSON;

// 남길 기록 ← 사본, 사본마다 옮길 정비 건수(변경 예정 목록과 같아야 한다)
const GROUPS = [
  { plate: '142호4378', keep: 'GV80-003', copies: { 'GV80-003_1': 0 } },
  { plate: '125호2333', keep: 'Benz-003', copies: { 'Benz-003_1': 12, 'Benz-003_2': 2 } },
  { plate: '125호3202', keep: 'Ray-039', copies: { 'Ray-039_1': 6 }, linkLedger: 'Ray-039' },
  { plate: '101하7215', keep: 'Benz-001', copies: { 'Benz-001_1': 11 } },
  { plate: '101하5040', keep: 'K9-001', copies: { 'K9-001_1': 22 } },
  { plate: '101호1807', keep: 'G90-001', copies: { 'G90-001_1': 4 } },
  { plate: '125호5225', keep: 'K8-002_2', copies: { 'K8-002': 7 } },
  { plate: '125호5280', keep: 'Avante-002', copies: { 'Avante-006': 0 }, avante: true },
  { plate: '125호5247', keep: 'G80-001', copies: { 'G80-001_1': 6 } },
  { plate: '101호1811', keep: 'G90-003', copies: { 'G90-003_1': 12 } },
  { plate: '125호5288', keep: 'G80-002', copies: { 'G80-002_1': 6 } }
];

// 차량 _id를 들고 있는 곳. 사본을 가리키면 남길 차로 바꾼다
const REFS = [
  ['vehicleservices', 'vehicle'], ['schedules', 'targetVehicle'], ['quotes', 'sourceVehicle'],
  ['rentalrecords', 'vehicle'], ['rentalnotices', 'vehicle'], ['calendarinboxes', 'vehicle'],
  ['caragefilings', 'vehicle'], ['scrapfilings', 'vehicle']
];

const db = () => mongoose.connection.db;
const col = (name) => db().collection(name);
const S = String;

const metrics = async () => {
  const ledgers = await col('vehicleledgers').find({}).project({ entries: 1 }).toArray();
  const vins = await col('vehicles').aggregate([
    { $match: { vin: { $nin: [null, ''] } } },
    { $group: { _id: { $toUpper: '$vin' }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } }
  ]).toArray();
  return {
    vehicles: await col('vehicles').countDocuments(),
    vinDupGroups: vins.length,
    contracts: await col('contracts').countDocuments(),
    ledgers: ledgers.length,
    ledgerEntries: ledgers.reduce((s, l) => s + (l.entries?.length || 0), 0),
    ledgerAmount: ledgers.reduce((s, l) => s + (l.entries || []).reduce((a, e) => a + (Number(e.amount) || 0), 0), 0),
    services: await col('vehicleservices').countDocuments(),
    schedules: await col('schedules').countDocuments(),
    quotes: await col('quotes').countDocuments(),
    billingSchedules: await col('billingschedules').countDocuments()
  };
};

const byCode = async (code) => {
  const list = await col('vehicles').find({ code }).toArray();
  if (list.length !== 1) throw new Error(`차량 코드 ${code}: ${list.length}개 (1개여야 함)`);
  return list[0];
};

const run = async () => {
  await connectDB();
  console.log(`\n[모드] ${isDryRun ? 'DRY-RUN (쓰기 없음)' : '실제 실행'}`);
  if (!isDryRun && !backupPath) throw new Error('--backup <파일> 을 주세요.');

  // ── 1. 처음 상태가 변경 예정 목록과 같은지 확인
  const plan = [];
  for (const g of GROUPS) {
    const keep = await byCode(g.keep);
    const copies = [];
    for (const [code, expectServices] of Object.entries(g.copies)) {
      const v = await byCode(code);
      if (v.vin.toUpperCase() !== keep.vin.toUpperCase()) throw new Error(`${code} 차대번호가 ${g.keep}와 다름`);
      const services = await col('vehicleservices').countDocuments({ vehicle: v._id });
      if (services !== expectServices) throw new Error(`${code} 정비 ${services}건 (목록은 ${expectServices}건)`);
      copies.push(v);
    }
    plan.push({ ...g, keepDoc: keep, copyDocs: copies });
  }
  const c2 = await col('contracts').findOne({ contractNo: 'CUST093-2612-02' });
  const c1 = await col('contracts').findOne({ contractNo: 'CUST093-2612-01' });
  const prev = await col('contracts').findOne({ contractNo: '22030012' });
  const l006 = await col('vehicleledgers').findOne({ ledgerNo: 'Avante-006' });
  const l005 = await col('vehicleledgers').findOne({ ledgerNo: 'Avante-005' });
  const lAv2 = await col('vehicleledgers').findOne({ ledgerNo: 'Avante-002' });
  const lRay = await col('vehicleledgers').findOne({ ledgerNo: 'Ray-039' });
  if (!c2 || !c1 || !prev || !l006 || !l005 || !lAv2 || !lRay) throw new Error('아반떼·Ray 관련 기록 중 없는 것이 있음');
  if (l006.entries?.length || l005.entries?.length) throw new Error('지울 원장 Avante-005/006에 입출금 줄이 있음');
  if (lRay.vehicle) throw new Error('원장 Ray-039가 이미 다른 차에 이어져 있음');
  for (const [name, f] of [['billingschedules', 'contract'], ['invoices', 'contract'], ['schedules', 'contract'], ['contractdocuments', 'contract'], ['vehicleledgers', 'contract']]) {
    const n = await col(name).countDocuments({ [f]: c1._id });
    const allowed = name === 'vehicleledgers' ? 1 : 0; // Avante-005 하나
    if (n > allowed) throw new Error(`CUST093-2612-01에 ${name} ${n}건이 붙어 있어 지울 수 없음`);
  }
  if (await col('vehicles').findOne({ _id: c1.vehicle })) throw new Error('CUST093-2612-01의 차가 아직 있음');
  console.log('처음 상태 확인: 목록과 같음');

  const before = await metrics();
  console.log('적용 전', before);

  // ── 2. 백업
  if (!isDryRun) {
    const vehicleIds = plan.flatMap((p) => [p.keepDoc._id, ...p.copyDocs.map((c) => c._id)]);
    const copyIds = plan.flatMap((p) => p.copyDocs.map((c) => c._id));
    const backup = {
      at: new Date(),
      vehicles: await col('vehicles').find({ _id: { $in: vehicleIds } }).toArray(),
      contracts: await col('contracts').find({ $or: [{ vehicle: { $in: vehicleIds } }, { _id: { $in: [c1._id, c2._id, prev._id] } }] }).toArray(),
      ledgers: await col('vehicleledgers').find({ $or: [{ vehicle: { $in: vehicleIds } }, { _id: { $in: [l005._id, l006._id, lRay._id] } }] }).toArray(),
      billingSchedules: await col('billingschedules').find({ contract: { $in: [c1._id, c2._id] } }).toArray()
    };
    for (const [name, f] of REFS) backup[name] = await col(name).find({ [f]: { $in: copyIds } }).toArray();
    fs.writeFileSync(backupPath, EJSON.stringify(backup, null, 1));
    console.log(`백업: ${backupPath} (차량 ${backup.vehicles.length}, 계약 ${backup.contracts.length}, 원장 ${backup.ledgers.length}, 정비 ${backup.vehicleservices.length})`);
  }

  // ── 3. 한 대씩 합치기
  const client = mongoose.connection.getClient();
  for (const p of plan) {
    const keepId = p.keepDoc._id;
    const log = [];
    const work = async (session) => {
      const o = { session };
      let mileage = Number(p.keepDoc.currentMileage) || 0;
      const merged = [];

      for (const copy of p.copyDocs) {
        for (const [name, f] of REFS) {
          const r = isDryRun ? { modifiedCount: await col(name).countDocuments({ [f]: copy._id }) }
            : await col(name).updateMany({ [f]: copy._id }, { $set: { [f]: keepId } }, o);
          if (r.modifiedCount) log.push(`${name} ${r.modifiedCount}건 ${copy.code} → ${p.keep}`);
        }
        for (const f of ['factDocs', 'endDocs']) {
          const n = await col('contracts').countDocuments({ [`${f}.vehicleId`]: copy._id });
          if (n && !isDryRun) await col('contracts').updateMany({ [`${f}.vehicleId`]: copy._id }, { $set: { [`${f}.$[x].vehicleId`]: keepId } }, { ...o, arrayFilters: [{ 'x.vehicleId': copy._id }] });
          if (n) log.push(`계약 ${f} ${n}건 → ${p.keep}`);
        }

        // 원장: 사본에 붙은 원장을 남길 차로(남길 차에 원장이 없을 때만). 아반떼는 아래에서 따로
        const copyLedger = await col('vehicleledgers').findOne({ vehicle: copy._id }, o);
        if (copyLedger && !p.avante) {
          if (await col('vehicleledgers').findOne({ vehicle: keepId }, o)) throw new Error(`${p.keep}에 이미 원장이 있어 ${copyLedger.ledgerNo}를 옮길 수 없음`);
          if (!isDryRun) await col('vehicleledgers').updateOne({ _id: copyLedger._id }, { $set: { vehicle: keepId } }, o);
          log.push(`원장 ${copyLedger.ledgerNo} ${copy.code} → ${p.keep}`);
        }

        mileage = Math.max(mileage, Number(copy.currentMileage) || 0);
        merged.push({ originalId: copy._id, code: copy.code, status: copy.status, mergedAt: new Date(), snapshot: copy });
      }

      if (p.avante) {
        const copy = p.copyDocs[0];
        const pricing = c2.pricing || {};
        // 계약을 원래 차에 재렌트로 붙인다 (contractLifecycleController.rerentVehicle과 같은 모양)
        if (!isDryRun) {
          await col('contracts').updateOne({ _id: c2._id }, {
            $set: { vehicle: keepId, vehicles: [keepId], contractKind: '재렌트', previousContract: prev._id }
          }, o);
          await col('vehicles').updateOne({ _id: keepId }, {
            $set: {
              contract: c2._id, status: '장기렌트',
              monthlyFee: pricing.monthlyFee ?? copy.monthlyFee, deposit: pricing.deposit ?? copy.deposit ?? 0,
              advancePayment: pricing.advancePayment ?? copy.advancePayment ?? 0, takeoverPrice: pricing.takeoverPrice ?? copy.takeoverPrice ?? 0,
              monthlyPaymentDay: copy.monthlyPaymentDay, deliveryDate: copy.deliveryDate, rentBillingDate: copy.rentBillingDate,
              partyType: '법인', company: c2.companyId, contractorName: ''
            }
          }, o);
          // 같은 원장에 동천에스씨 구간을 붙인다 (ledgerController.appendContractPeriod와 같은 값)
          const period = { ...(l006.contractPeriods || [])[0] };
          delete period._id;
          period.seq = Math.max(0, ...(lAv2.contractPeriods || []).map((x) => x.seq || 0)) + 1;
          period.note = '재렌트 · 고객 변경 (DB 정리 2단계에서 Avante-006 원장에서 옮김, 평가액은 나중에 입력)';
          await col('vehicleledgers').updateOne({ _id: lAv2._id }, {
            $push: { contractPeriods: period },
            $set: {
              contract: c2._id, company: c2.companyId || null, customer: c2.customer || null,
              'terms.monthlyRent': period.monthlyRent, 'terms.termMonths': period.termMonths,
              'header.contractEndAt': period.endDate
            }
          }, o);
          await col('vehicleledgers').deleteOne({ _id: l006._id }, o);
          // 한 번 더 등록하다 남은 계약과 빈 원장
          await col('vehicleledgers').deleteOne({ _id: l005._id }, o);
          await col('contracts').deleteOne({ _id: c1._id }, o);
        }
        log.push(`계약 CUST093-2612-02 → ${p.keep} (재렌트, 이전 계약 22030012), ${p.keep} 장기렌트`);
        log.push(`원장 Avante-002에 구간 추가, 빈 원장 Avante-006·Avante-005 삭제, 계약 CUST093-2612-01 삭제`);
      }

      if (p.linkLedger) {
        if (await col('vehicleledgers').findOne({ vehicle: keepId }, o)) throw new Error(`${p.keep}에 이미 원장이 있음`);
        if (!isDryRun) await col('vehicleledgers').updateOne({ _id: lRay._id }, { $set: { vehicle: keepId } }, o);
        log.push(`끊긴 원장 ${p.linkLedger} → ${p.keep} 연결`);
      }

      if (!isDryRun) {
        await col('vehicles').updateOne({ _id: keepId }, {
          $set: { currentMileage: mileage },
          $push: { mergedRecords: { $each: merged } }
        }, o);
        await col('vehicles').deleteMany({ _id: { $in: p.copyDocs.map((c) => c._id) } }, o);
      }
      if (mileage !== (Number(p.keepDoc.currentMileage) || 0)) log.push(`주행거리 ${p.keepDoc.currentMileage || 0} → ${mileage}`);
      log.push(`사본 ${p.copyDocs.map((c) => c.code).join(', ')} 정리`);
    };

    if (isDryRun) await work(undefined);
    else {
      const session = client.startSession();
      try { await session.withTransaction(() => work(session)); } finally { await session.endSession(); }
    }
    console.log(`\n■ ${p.plate} ${p.keep}\n  - ${log.join('\n  - ')}`);
  }

  // ── 4. 확인
  if (isDryRun) return;
  const after = await metrics();
  console.log('\n적용 후', after);
  const checks = [
    ['차량 기록 12개 줄어듦 (사본 정리)', after.vehicles === before.vehicles - 12],
    ['차대번호 겹침 0', after.vinDupGroups === 0],
    ['계약 1건 줄어듦 (CUST093-2612-01)', after.contracts === before.contracts - 1],
    ['원장 2권 줄어듦 (빈 Avante-005·006)', after.ledgers === before.ledgers - 2],
    ['원장 입출금 줄 수 그대로', after.ledgerEntries === before.ledgerEntries],
    ['원장 입출금 합계 그대로', after.ledgerAmount === before.ledgerAmount],
    ['정비 기록 건수 그대로', after.services === before.services],
    ['일정 건수 그대로', after.schedules === before.schedules],
    ['견적 건수 그대로', after.quotes === before.quotes],
    ['청구 회차표 건수 그대로', after.billingSchedules === before.billingSchedules]
  ];
  // 지운 사본·빈 원장의 차·지운 계약을 아직 가리키는 기록이 없어야 한다
  const goneIds = [...plan.flatMap((p) => p.copyDocs.map((c) => c._id)), c1.vehicle].filter(Boolean);
  let dangling = 0;
  for (const [name, f] of [...REFS, ['vehicleledgers', 'vehicle'], ['contracts', 'vehicle'], ['contracts', 'vehicles']]) {
    dangling += await col(name).countDocuments({ [f]: { $in: goneIds } });
  }
  dangling += await col('vehicles').countDocuments({ contract: c1._id });
  checks.push(['지워진 차를 가리키는 기록 없음', dangling === 0]);
  const vAv = await col('vehicles').findOne({ code: 'Avante-002' });
  checks.push(['Avante-002 장기렌트 · 계약 CUST093-2612-02', vAv.status === '장기렌트' && S(vAv.contract) === S(c2._id)]);
  for (const [label, ok] of checks) console.log(`${ok ? '✅' : '❌'} ${label}`);
  if (dangling) console.log(`  지워진 차를 가리키는 기록 ${dangling}건`);
  if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
};

run()
  .catch((err) => { console.error('\n멈춤:', err.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
