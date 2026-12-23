import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import RentalAgreementTemplate from '../models/RentalAgreementTemplate.js';

/**
 * 회차별 계획(rentalPlan)과 청구서에 붙이는 단기 차량 임대 계약서.
 *
 * 에이치와이파트너즈는 장기 계약 하나로 해마다 다른 차를 11개월씩 타고 12번째 달은 쉰다(대표님 2026-12-23).
 * 청구서마다 그달 차의 1개월 임대 계약서가 함께 나간다. 엑셀이 만들던 계약서 쪽을 양식으로 두고
 * 차종·차량번호·대여기간·금액만 흰 칸으로 지우고 다시 찍는다.
 */

/** 이 회차에 해당하는 계획 구간. 없으면 null */
export const planFor = (plan, no) => (plan || []).find((p) => no >= p.fromNo && no <= p.toNo) || null;

const KST = 9 * 3600e3;
const kstParts = (d) => {
  const t = new Date(new Date(d).getTime() + KST);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
const pad = (n) => String(n).padStart(2, '0');
const ymdOf = (y, m, d) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};

/**
 * 대여기간. 엑셀 계약서는 출금일이 있는 달 25일부터 다음 달 24일까지 1개월로 적어 왔다(1·10·13·17·18·20회차 PDF).
 * @param {Date|string} dueDate 회차 출금일
 * @returns {{from: string, to: string}} 'YYYY-MM-DD'
 */
export const rentalPeriodOf = (dueDate) => {
  const { y, m } = kstParts(dueDate);
  return { from: ymdOf(y, m, 25), to: ymdOf(y, m + 1, 24) };
};

/**
 * 계획 구간을 회차에 적용한 값. 회차표를 새로 만들 때와 계획을 처음 넣을 때 같은 값을 쓴다.
 * @returns {{monthlyRent: number, rentalCar: object|undefined, rest: boolean, note: string}|null}
 */
export const plannedRound = (plan, no, dueDate) => {
  const p = planFor(plan, no);
  if (!p) return null;
  const rest = !(Number(p.monthlyRent) > 0);
  const rentalCar = !rest && p.plateNo
    ? { plateNo: p.plateNo, carModel: p.carModel || '', ...rentalPeriodOf(dueDate), agreement: Boolean(p.agreement) }
    : undefined;
  return { monthlyRent: rest ? 0 : Number(p.monthlyRent), rentalCar, rest, note: p.note || '' };
};

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const koreanDate = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  const w = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${y}년 ${m}월 ${d}일 ${w}요일`;
};

const here = path.dirname(fileURLToPath(import.meta.url));
let boldFont = null;
const fontBytes = () => {
  if (!boldFont) boldFont = fs.readFileSync(path.join(here, '..', 'assets', 'fonts', 'Pretendard-Bold.ttf'));
  return boldFont;
};

/**
 * 양식 1쪽(계약서)에서 바꿔 찍는 칸. 단위는 PDF pt, y는 글자 바닥선.
 * 21회차 엑셀 PDF에서 읽은 자리다(box는 지울 흰 칸, 칸 테두리선은 건드리지 않는다).
 */
const FIELDS = {
  carModel: { x: 72.5, y: 763.2, size: 8, box: [60, 759.5, 116, 12.5], maxWidth: 112 },
  plateNo: { x: 228.5, y: 763.2, size: 8, box: [213, 759.5, 104, 12.5], maxWidth: 88 },
  from: { x: 381.1, y: 650.1, size: 9, box: [372, 646.5, 122, 13] },
  to: { x: 381.1, y: 628.1, size: 9, box: [372, 624.5, 122, 13] },
  amount: { right: 536.9, y: 576, size: 12, box: [420, 572, 122, 16] }
};

/**
 * 단기 임대 계약서 PDF(계약서 + 표준약관)를 만든다.
 * @param {{templateData: Buffer, rentalCar: object, amount: number}} args
 * @returns {Promise<PDFDocument>}
 */
export const buildRentalAgreement = async ({ templateData, rentalCar, amount }) => {
  const doc = await PDFDocument.load(templateData);
  doc.registerFontkit(fontkit);
  // 쓴 글자만 넣기(subset)는 이 한글 글꼴에서 글자가 빠졌다(contractPdf.js 2026-10-23)
  const font = await doc.embedFont(fontBytes(), { subset: false });
  const page = doc.getPage(0);
  const black = rgb(0, 0, 0);

  const put = (key, text) => {
    const f = FIELDS[key];
    const [bx, by, bw, bh] = f.box;
    page.drawRectangle({ x: bx, y: by, width: bw, height: bh, color: rgb(1, 1, 1) });
    let size = f.size;
    const width = (s) => font.widthOfTextAtSize(text, s);
    while (f.maxWidth && width(size) > f.maxWidth && size > 5) size -= 0.5;
    const x = f.right ? f.right - width(size) : f.x;
    page.drawText(text, { x, y: f.y, size, font, color: black });
  };

  put('carModel', rentalCar.carModel || '');
  put('plateNo', rentalCar.plateNo || '');
  put('from', koreanDate(rentalCar.from));
  put('to', koreanDate(rentalCar.to));
  put('amount', Number(amount || 0).toLocaleString('ko-KR'));
  return doc;
};

/** 계약에 쓸 양식을 읽는다. 없으면 null */
const loadTemplate = async (schedule) => {
  const id = schedule.rentalAgreementTemplate?._id || schedule.rentalAgreementTemplate;
  if (!id) return null;
  return RentalAgreementTemplate.findById(id).lean();
};

/** 이 회차 청구서에 계약서를 붙여야 하는지 */
export const needsRentalAgreement = (schedule, round) => Boolean(round?.rentalCar?.agreement && round.rentalCar.plateNo
  && (schedule.rentalAgreementTemplate?._id || schedule.rentalAgreementTemplate));

/**
 * 계약서만 PDF로(미리 보기).
 * @returns {Promise<Buffer|null>}
 */
export const rentalAgreementPdf = async (schedule, round, amount = round?.total) => {
  if (!needsRentalAgreement(schedule, round)) return null;
  const template = await loadTemplate(schedule);
  if (!template) return null;
  const doc = await buildRentalAgreement({ templateData: template.data.buffer ? Buffer.from(template.data.buffer) : template.data, rentalCar: round.rentalCar, amount });
  return Buffer.from(await doc.save());
};

/**
 * 청구서 PDF 뒤에 그달 단기 임대 계약서를 붙인다. 붙일 것이 없으면 받은 그대로 돌려준다.
 * 계약서의 1개월 차량대여요금은 청구서 결제금액(범칙금 등 포함)과 같게 적는다(엑셀 계약서와 같다).
 * @param {object} schedule 회차표
 * @param {object} round 회차
 * @param {Buffer} invoicePdf 화면에서 만든 청구서
 * @param {number} [amount] 청구액. 없으면 round.total
 * @returns {Promise<Buffer>}
 */
export const withRentalAgreement = async (schedule, round, invoicePdf, amount = round?.total) => {
  const agreement = await rentalAgreementPdf(schedule, round, amount);
  if (!agreement) return invoicePdf;
  const out = await PDFDocument.load(invoicePdf);
  const add = await PDFDocument.load(agreement);
  const pages = await out.copyPages(add, add.getPageIndices());
  pages.forEach((p) => out.addPage(p));
  return Buffer.from(await out.save());
};
