// 주식회사 레이 셀토스(27MY)는 차 한 대인데 차량 DB에 Seltos-003과 Seltos-004 두 개, 원장도 '셀토스'와 'Seltos-004' 두 권이었다.
//
// 대표님 2026-12-24: "셀토스 원장과 Seltos-004 원장 두 개가 Seltos-003으로 되어 있어야 해"
//  - Seltos-003: 9월에 만들어 둔 차 기록(계약중, 계약 없음). '셀토스' 원장(계약금·차량가 27,899,608원·보험)이 여기 이어져 있다.
//  - Seltos-004: 12/22 계약 CUST027-2612-02를 등록할 때 새로 생긴 기록. 원장 Seltos-004는 줄이 0개다.
//
// 하는 일 (한 트랜잭션, 처음 상태가 아래와 다르면 아무것도 바꾸지 않고 멈춘다)
//  1. Seltos-003에 지금 계약의 차량 정보(Seltos-004 값)를 덮어쓰고 계약을 잇는다. Seltos-004 원본은 mergedRecords에 남긴다.
//  2. 계약 CUST027-2612-02의 차를 Seltos-003으로 바꾼다.
//  3. '셀토스' 원장에 계약·고객과 1구간(Seltos-004 원장에 있던 구간)을 옮긴다. 원장 이름은 엑셀 시트 이름이라 그대로 둔다.
//  4. 빈 Seltos-004 원장과 Seltos-004 차량 기록을 지운다.
//
// 실행:
//   cd server && node migrations/2026-12-24_merge_seltos_004_into_003.js --dry-run
//   cd server && node migrations/2026-12-24_merge_seltos_004_into_003.js --backup backups/merge-seltos-004-2026-12-24.json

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
const S = String;
const NOTE = 'DB 정리(2026-12-24): Seltos-004를 Seltos-003으로 합침';

// Seltos-004(계약 등록 때 만든 기록)에서 Seltos-003으로 옮길 값. 지금 계약 기준이라 이쪽이 맞다.
const TAKE = ['carModel', 'cc', 'exteriorColor', 'interiorColor', 'options', 'carPrice', 'supplyPrice', 'deposit', 'monthlyFee',
  'insurance', 'banking', 'lateInterestRate', 'earlyTerminationRate', 'serviceNotes'];

const col = (name) => mongoose.connection.db.collection(name);
const one = async (name, filter) => {
  const list = await col(name).find(filter).toArray();
  if (list.length !== 1) throw new Error(`${name} ${JSON.stringify(filter)}: ${list.length}개 (1개여야 함)`);
  return list[0];
};

const run = async () => {
  await connectDB();
  console.log(`\n[모드] ${isDryRun ? 'DRY-RUN (쓰기 없음)' : '실제 실행'}`);
  if (!isDryRun && !backupPath) throw new Error('--backup <파일> 을 주세요.');

  const v3 = await one('vehicles', { code: 'Seltos-003' });
  const v4 = await one('vehicles', { code: 'Seltos-004' });
  const c = await one('contracts', { contractNo: 'CUST027-2612-02' });
  const l3 = await one('vehicleledgers', { ledgerNo: '셀토스' });
  const l4 = await one('vehicleledgers', { ledgerNo: 'Seltos-004' });

  if (v3.contract) throw new Error('Seltos-003에 이미 계약이 있음');
  if (S(v4.contract) !== S(c._id)) throw new Error('Seltos-004의 계약이 CUST027-2612-02가 아님');
  if (S(c.vehicle) !== S(v4._id) || (c.vehicles || []).length !== 1 || S(c.vehicles[0]) !== S(v4._id)) throw new Error('계약의 차가 Seltos-004 한 대가 아님');
  if (S(v3.company) !== S(c.companyId)) throw new Error('Seltos-003의 계약사가 계약과 다름');
  if (S(l3.vehicle) !== S(v3._id) || l3.contract) throw new Error("'셀토스' 원장이 Seltos-003에만 이어진 상태가 아님");
  if (S(l4.vehicle) !== S(v4._id) || (l4.entries || []).length) throw new Error('Seltos-004 원장이 비어 있지 않음');
  if ((l3.contractPeriods || []).length) throw new Error("'셀토스' 원장에 이미 구간이 있음");
  if (v4.vin || v4.plateNo || v3.vin || v3.plateNo) throw new Error('차대번호·차량번호가 들어와 있음 — 다시 확인 필요');
  // Seltos-004를 가리키는 다른 데이터가 없어야 지울 수 있다
  const refs = [];
  for (const name of (await mongoose.connection.db.listCollections().toArray()).map((x) => x.name)) {
    const n = await col(name).countDocuments({ $or: [{ vehicle: v4._id }, { vehicles: v4._id }, { vehicleId: v4._id }] });
    if (n) refs.push(`${name} ${n}`);
  }
  if (refs.sort().join(',') !== ['contracts 1', 'vehicleledgers 1'].join(',')) throw new Error(`Seltos-004를 가리키는 데이터: ${refs.join(', ')}`);
  console.log('처음 상태 확인: 목록과 같음');

  if (!isDryRun) {
    const backup = { at: new Date(), vehicles: [v3, v4], contracts: [c], ledgers: [l3, l4] };
    fs.writeFileSync(backupPath, EJSON.stringify(backup, null, 1));
    console.log(`백업: ${backupPath}`);
  }

  const take = Object.fromEntries(TAKE.filter((k) => v4[k] !== undefined && v4[k] !== '').map((k) => [k, v4[k]]));
  const period = { ...l4.contractPeriods?.[0] };
  if (!period.seq) throw new Error('Seltos-004 원장에 1구간이 없음');
  const header = { ...(l3.header || {}) };
  ['contractorName', 'carModel', 'carSpec', 'cc', 'carPrice', 'contractedAt', 'contractEndAt'].forEach((k) => {
    if ((header[k] === undefined || header[k] === '') && l4.header?.[k] !== undefined && l4.header[k] !== '') header[k] = l4.header[k];
  });

  const log = [];
  const work = async (session) => {
    const o = { session };
    const w = async (fn) => { if (!isDryRun) await fn(); };
    const { _id, mergedRecords, ...snapshot } = v4;
    await w(() => col('vehicles').updateOne({ _id: v3._id, contract: { $exists: false } }, {
      $set: { ...take, contract: c._id, monthlyPaymentDay: S(c.pricing?.billingDay || v3.monthlyPaymentDay || ''), updatedAt: new Date() },
      $push: { mergedRecords: { originalId: v4._id, code: v4.code, status: v4.status, mergedAt: new Date(), snapshot } }
    }, o));
    log.push(`Seltos-003에 지금 계약 차량 정보 옮김 (${Object.keys(take).join(', ')}), 계약 CUST027-2612-02 연결`);

    await w(() => col('contracts').updateOne({ _id: c._id }, { $set: { vehicle: v3._id, vehicles: [v3._id] } }, o));
    log.push('계약 CUST027-2612-02의 차 → Seltos-003');

    await w(() => col('vehicleledgers').updateOne({ _id: l3._id }, {
      $set: {
        contract: c._id, customer: c.customer, company: c.companyId, header,
        terms: { ...(l4.terms || {}), ...(l3.terms || {}) },
        contractPeriods: [{ ...period, note: [period.note, NOTE].filter(Boolean).join(' / ') }]
      }
    }, o));
    log.push(`'셀토스' 원장에 계약·고객과 1구간(${period.contractNo}, 월 ${period.monthlyRent}) 옮김`);

    await w(() => col('vehicleledgers').deleteOne({ _id: l4._id, entries: { $size: 0 } }, o));
    await w(() => col('vehicles').deleteOne({ _id: v4._id }, o));
    log.push('빈 Seltos-004 원장과 Seltos-004 차량 기록 지움');
  };

  if (isDryRun) await work(undefined);
  else {
    const session = mongoose.connection.getClient().startSession();
    try { await session.withTransaction(() => work(session)); } finally { await session.endSession(); }
  }
  console.log(`\n  - ${log.join('\n  - ')}`);
  if (isDryRun) return;

  const v = await col('vehicles').findOne({ _id: v3._id });
  const cc = await col('contracts').findOne({ _id: c._id });
  const l = await col('vehicleledgers').findOne({ _id: l3._id });
  const checks = [
    ['Seltos-004 차량 기록 없음', !(await col('vehicles').findOne({ code: 'Seltos-004' }))],
    ['Seltos-004 원장 없음', !(await col('vehicleledgers').findOne({ ledgerNo: 'Seltos-004' }))],
    ['Seltos-003 ↔ 계약 CUST027-2612-02', S(v.contract) === S(c._id) && S(cc.vehicle) === S(v3._id)],
    ["'셀토스' 원장 ↔ Seltos-003·계약", S(l.vehicle) === S(v3._id) && S(l.contract) === S(c._id) && l.contractPeriods?.[0]?.contractNo === 'CUST027-2612-02'],
    ["'셀토스' 원장 줄 그대로", l.entries.length === l3.entries.length],
    ['Seltos-003 월 렌트료 500,000 · 차량가 29,120,000', v.monthlyFee === 500000 && v.carPrice === 29120000]
  ];
  for (const [label, ok] of checks) console.log(`${ok ? '✅' : '❌'} ${label}`);
  if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
};

run()
  .catch((err) => { console.error('\n멈춤:', err.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
