/**
 * 에이치와이파트너즈 회차별 계획과 단기 임대 계약서 양식 넣기 (대표님 2026-12-23).
 *
 * 계약서(25030108)는 142호4318 그랜저 48개월 월 846,000원이지만, 실제로는 해마다 다른 차로 11개월 청구하고 12번째 달은 쉰다.
 * 금액과 차는 청구서 엑셀 '월대여료' 시트 그대로다. 청구서마다 그달 차의 단기 임대 계약서를 붙인다.
 *
 *   node migrations/2026-12-23_hy_rental_plan.js "<21회차 청구서 & 단기렌트 계약서 PDF>"          (미리 보기)
 *   node migrations/2026-12-23_hy_rental_plan.js "<PDF>" --apply                                    (저장)
 *
 * 양식은 엑셀이 만든 21회차 PDF의 2·3쪽(계약서·표준약관)이다. 이미 나간 회차(예정이 아닌 회차)는 건드리지 않는다.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import { PDFDocument } from 'pdf-lib';
import BillingSchedule from '../models/BillingSchedule.js';
import RentalAgreementTemplate from '../models/RentalAgreementTemplate.js';
import { plannedRound } from '../utils/rentalAgreement.js';
import { recalcRound } from '../utils/roundTotal.js';

const CONTRACT_ID = '6a98f972f9616a4c601c99f5'; // 25030108 ㈜에이치와이파트너즈
const REST = '쉬는 달 — 11개월 청구 후 12개월째는 받지 않는 계약(청구서 엑셀 월대여료 시트)';
const PLAN = [
  { fromNo: 1, toNo: 11, monthlyRent: 1150000 },
  { fromNo: 12, toNo: 12, monthlyRent: 0, note: REST },
  { fromNo: 13, toNo: 23, monthlyRent: 1070000, plateNo: '142호9185', carModel: '그랜저(H) 1.6T 프리미엄', agreement: true },
  { fromNo: 24, toNo: 24, monthlyRent: 0, note: REST },
  { fromNo: 25, toNo: 35, monthlyRent: 785000, plateNo: '142호9512', carModel: 'K5 하이브리드 프레스티지', agreement: true },
  { fromNo: 36, toNo: 36, monthlyRent: 0, note: REST },
  { fromNo: 37, toNo: 47, monthlyRent: 686636, plateNo: '142호9106', carModel: '쏘나타 DN8 2.0 프리미엄', agreement: true },
  { fromNo: 48, toNo: 48, monthlyRent: 0, note: REST }
];

const [pdfPath, flag] = process.argv.slice(2);
const apply = flag === '--apply';
if (!pdfPath || !fs.existsSync(pdfPath)) {
  console.error('21회차 청구서 & 단기렌트 계약서 PDF 경로를 주세요.');
  process.exit(1);
}

await mongoose.connect(process.env.MONGODB_ATLAS_URL || process.env.MONGO_URI);
const schedule = await BillingSchedule.findOne({ contract: CONTRACT_ID });
if (!schedule) throw new Error('회차표가 없습니다.');

// 양식: 2·3쪽만 남긴다
const src = await PDFDocument.load(fs.readFileSync(pdfPath));
const out = await PDFDocument.create();
(await out.copyPages(src, [1, 2])).forEach((p) => out.addPage(p));
const templateData = Buffer.from(await out.save());

const changes = [];
for (const round of schedule.rounds) {
  if (round.status !== '예정') continue;
  const planned = plannedRound(PLAN, round.no, round.dueDate);
  if (!planned) continue;
  const before = `${round.monthlyRent}`;
  round.monthlyRent = planned.monthlyRent;
  round.rentalCar = planned.rentalCar;
  if (planned.rest) {
    round.status = '입금완료';
    round.paidAmount = 0;
    round.note = planned.note;
  }
  Object.assign(round, recalcRound(round.toObject()));
  changes.push(`${round.no}회 ${before} → ${round.monthlyRent} ${planned.rest ? '쉬는 달' : `${planned.rentalCar?.plateNo} ${planned.rentalCar?.from}~${planned.rentalCar?.to}`} 합계 ${round.total}`);
}
console.log(changes.join('\n'));

if (!apply) {
  console.log('\n미리 보기만 했습니다. --apply 를 붙이면 저장합니다.');
  process.exit(0);
}

const backupDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const backupFile = path.join(backupDir, `hy-billing-schedule-before-plan-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
fs.writeFileSync(backupFile, JSON.stringify(await BillingSchedule.findById(schedule._id).lean(), null, 1));
console.log('백업:', backupFile);

const template = await RentalAgreementTemplate.findOneAndUpdate(
  { name: '에이치와이파트너즈 단기 임대 계약서' },
  { name: '에이치와이파트너즈 단기 임대 계약서', data: templateData, source: path.basename(pdfPath) },
  { new: true, upsert: true }
);
schedule.rentalPlan = PLAN;
schedule.rentalAgreementTemplate = template._id;
await schedule.save();
console.log('저장했습니다. 양식', String(template._id));
process.exit(0);
