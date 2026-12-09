import XLSX from 'xlsx';
import BillingSchedule from '../models/BillingSchedule.js';
import Vehicle from '../models/Vehicle.js';
import '../models/Company.js';
import '../models/Customer.js';
import '../models/Contract.js';
import { listChildren, downloadById } from './oneDriveStorage.js';
import { isMaintenanceKind } from './maintenance.js';

/**
 * 청구서 엑셀(결제일별 5개)과 프로그램 회차표를 맞춰 본다.
 *
 * 직원은 OneDrive '0 장기렌트 청구서 갑지'의 5일·10일·15일·25일·말일 청구서 엑셀에 범칙금·미납통행료를 모두 적는다.
 * 프로그램에 옮기다 빠지는 건이 있어, 청구서를 보내기 전에 회차마다 두 값을 나란히 보고 다른 것만 골라 준다
 * (대표님 2026-12-09). 엑셀이 기준이고 프로그램은 고치지 않는다. 보기만 한다.
 *
 * 시트 하나가 고객·차량 하나다. 2행이 제목, 3행부터 회차다. 양식이 두 가지라 열 위치는 제목으로 찾는다.
 *  - 예전 양식: E '범칙금'(E~J 병합, E가 합계·F~J가 건별), K '기타청구'(K 항목명·L 금액)
 *  - 새 양식:   E '전월 미결제 금액', F '이자', G '범칙금'(G~L), M '기타청구'(M·N)
 */
export const INVOICE_EXCEL_FOLDER = (process.env.INVOICE_EXCEL_FOLDER
  || 'rentbenefit/5. 렌트카_정산서/0 장기렌트 청구서 갑지').split('/');

const SKIP_SHEETS = ['갑지', '제외·확인필요'];
const norm = (v) => String(v ?? '').replace(/\s/g, '');
const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = Number(String(v ?? '').replace(/[,원\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const plateKey = (v) => norm(v).replace(/[^0-9가-힣]/g, '');

// 엑셀 날짜는 Date(셀 서식이 날짜) 또는 일련번호로 온다. 한국 날짜 'YYYY-MM-DD'로 바꾼다
const ymdOf = (v) => {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const k = new Date(v.getTime() + 9 * 3600 * 1000);
    return k.toISOString().slice(0, 10);
  }
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const p = XLSX.SSF.parse_date_code(v);
    return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
  }
  const m = String(v || '').match(/(\d{4})[-.](\d{1,2})[-.](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
};
const kstYmd = (d) => (d ? new Date(new Date(d).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10) : '');

/** 시트 이름 '굿모닝코퍼레이션_142호4231', '신흥정보통신_101호2182외19', '한일티엔에스_101호2197(2)'에서 차량번호 */
export const plateFromSheetName = (name) => {
  const tail = String(name).split('_').pop() || '';
  return tail.replace(/\(\d+\)$/, '').replace(/외\d+$/, '').trim();
};

/**
 * 시트 하나를 읽는다.
 * @returns {{sheet: string, plate: string, customer: string, rows: Array<{no, date, rent, fine, fineItems, otherLabel, other}>}}
 */
export const parseInvoiceSheet = (ws, sheetName) => {
  const grid = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const head = (grid[1] || []).map(norm);
  const col = (label) => head.findIndex((h) => h === norm(label));
  const dateCol = col('날짜');
  const rentCol = col('월렌트료');
  const fineCol = col('범칙금');
  const otherCol = col('기타청구');
  const prevCol = col('전월미결제금액');
  const noCol = col('회차') >= 0 ? head.lastIndexOf('회차') : -1;
  // 범칙금 칸은 제목이 병합되어 다음 제목 앞까지가 건별 칸이다
  const nextHead = (from) => { for (let i = from + 1; i < head.length; i += 1) if (head[i]) return i; return head.length; };
  const fineEnd = fineCol >= 0 ? nextHead(fineCol) : -1;

  // 오른쪽 정보 칸(고객명·차량번호)은 3행에 한 번 적혀 있다
  const info = (label) => { const i = col(label); return i >= 0 ? grid[2]?.[i] : null; };
  const plate = norm(info('차량번호')) && norm(info('차량번호')) !== '0' ? norm(info('차량번호')) : plateFromSheetName(sheetName);
  const customer = String(info('고객명') || '').trim();

  const rows = [];
  for (let r = 2; r < grid.length; r += 1) {
    const line = grid[r] || [];
    const date = dateCol >= 0 ? ymdOf(line[dateCol]) : '';
    if (!date) continue;
    const fineItems = [];
    if (fineCol >= 0) for (let c = fineCol + 1; c < fineEnd; c += 1) { const v = num(line[c]); if (v) fineItems.push(v); }
    const fineTotal = fineCol >= 0 ? num(line[fineCol]) : 0;
    const label = otherCol >= 0 ? String(line[otherCol] ?? '').trim() : '';
    rows.push({
      no: noCol >= 0 ? num(line[noCol]) || null : null,
      date,
      rent: rentCol >= 0 ? num(line[rentCol]) : 0,
      prevUnpaid: prevCol >= 0 ? num(line[prevCol]) : 0,
      fine: fineTotal || fineItems.reduce((s, v) => s + v, 0),
      fineItems,
      otherLabel: label === '기타청구' ? '' : label,
      other: otherCol >= 0 ? num(line[otherCol + 1]) : 0
    });
  }
  return { sheet: sheetName, plate, customer, rows };
};

/** 엑셀 파일 하나(결제일 하나)의 시트를 모두 읽는다 */
export const parseInvoiceWorkbook = (buffer, fileName) => {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const payDay = String(fileName).replace(/_?청구서.*$/, '');
  return wb.SheetNames
    .filter((n) => !SKIP_SHEETS.includes(n))
    .map((n) => ({ ...parseInvoiceSheet(wb.Sheets[n], n), file: fileName, payDay }));
};

/** OneDrive 폴더에서 청구서 엑셀 5개를 받아 읽는다 */
export const loadInvoiceSheets = async () => {
  const items = (await listChildren(INVOICE_EXCEL_FOLDER))
    .filter((i) => !i.isFolder && /청구서.*\.xls[xm]?$/i.test(i.name) && !i.name.startsWith('~$'));
  if (!items.length) throw new Error(`청구서 엑셀을 찾지 못했습니다: ${INVOICE_EXCEL_FOLDER.join('/')}`);
  const files = [];
  const sheets = [];
  for (const item of items) {
    const buffer = await downloadById(item.id);
    files.push({ name: item.name, modifiedAt: item.lastModified || null });
    sheets.push(...parseInvoiceWorkbook(buffer, item.name));
  }
  return { files, sheets };
};

const NOT_BILLED = ['납부완료', '변경완료', '고객납부', '청구취소'];

/**
 * 고른 달의 회차를 엑셀과 프로그램에서 나란히 놓는다.
 *
 * @param {string} month 'YYYY-MM'
 * @param {Array} sheets loadInvoiceSheets().sheets
 */
export const compareInvoiceSheets = async (month, sheets) => {
  const schedules = await BillingSchedule.find({ 'rounds.dueDate': { $exists: true } })
    .select('contract company customer rounds.no rounds.dueDate rounds.dueDateOriginal rounds.monthlyRent rounds.fine rounds.maintenance rounds.other rounds.extras rounds.status rounds.issuedAt rounds.attachments.kind rounds.attachments.amount rounds.attachments.plateNo rounds.attachments.noticeStatus rounds.attachments.fileName')
    .populate('company', 'name')
    .populate('customer', 'name')
    .populate('contract', 'contractNo status rentalKind')
    .lean();
  const contractIds = schedules.map((s) => s.contract?._id).filter(Boolean);
  const vehicles = await Vehicle.find({ contract: { $in: contractIds } }).select('plateNo contract').lean();
  const byPlate = new Map();
  for (const v of vehicles) {
    const key = plateKey(v.plateNo);
    if (!key) continue;
    const s = schedules.find((x) => String(x.contract?._id) === String(v.contract));
    if (!s) continue;
    if (!byPlate.has(key)) byPlate.set(key, []);
    if (!byPlate.get(key).includes(s)) byPlate.get(key).push(s);
  }
  const roundIn = (s) => (s.rounds || []).find((r) => kstYmd(r.dueDateOriginal || r.dueDate).startsWith(month)
    || kstYmd(r.dueDate).startsWith(month));

  const usedRounds = new Set();
  const rows = sheets.map((sh) => {
    const excel = sh.rows.find((r) => r.date.startsWith(month)) || null;
    const candidates = byPlate.get(plateKey(sh.plate)) || [];
    const withRound = candidates.map((s) => ({ s, r: roundIn(s) })).filter((x) => x.r);
    // 같은 차의 계약이 둘이면(연장·재렌트) 이번 달 회차가 있는 진행 중 계약을 고른다
    const pick = withRound.find((x) => x.s.contract?.status === '진행중') || withRound[0] || null;
    const base = {
      file: sh.file, payDay: sh.payDay, sheet: sh.sheet, plate: sh.plate, customer: sh.customer,
      excel: excel && { date: excel.date, no: excel.no, rent: excel.rent, fine: excel.fine, fineItems: excel.fineItems, other: excel.other, otherLabel: excel.otherLabel }
    };
    if (!pick) {
      // 엑셀에도 이번 달 줄이 없으면 끝난 계약이다. 맞춰 볼 것이 없다
      if (!excel) return { ...base, state: 'inactive', program: null };
      return { ...base, state: candidates.length ? 'noRound' : 'noProgram', program: null };
    }
    const { s, r } = pick;
    usedRounds.add(`${s._id}:${r.no}`);
    const notices = (r.attachments || []).filter((a) => !isMaintenanceKind(a.kind)).map((a) => ({
      kind: a.kind, amount: a.amount || 0, plateNo: a.plateNo || '', status: a.noticeStatus || '접수',
      billed: !NOT_BILLED.includes(a.noticeStatus)
    }));
    const program = {
      scheduleId: s._id, contractNo: s.contract?.contractNo || '', party: s.company?.name || s.customer?.name || '',
      roundNo: r.no, date: kstYmd(r.dueDate), rent: r.monthlyRent || 0, fine: r.fine || 0,
      other: (r.other || 0) + (r.maintenance || 0), extras: (r.extras || []).map((e) => ({ label: e.label, amount: e.amount })),
      status: r.status, issued: Boolean(r.issuedAt), notices
    };
    let state = 'ok';
    if (!excel) state = 'noExcelRow';
    // 합계는 같은데 범칙금을 기타청구에 넣은 경우(또는 반대)는 금액이 빠진 것은 아니어서 따로 본다
    else if (excel.fine !== program.fine && excel.fine + excel.other === program.fine + program.other) state = 'classDiff';
    else if (excel.fine !== program.fine) state = 'fineDiff';
    else if (excel.other !== program.other) state = 'otherDiff';
    return { ...base, state, program };
  });

  // 프로그램에는 이번 달 범칙금이 있는데 엑셀 시트가 없는 계약
  const missingSheets = [];
  for (const s of schedules) {
    if (s.contract?.rentalKind === '단기렌트') continue;
    const r = roundIn(s);
    if (!r || usedRounds.has(`${s._id}:${r.no}`) || !(r.fine > 0)) continue;
    const plates = vehicles.filter((v) => String(v.contract) === String(s.contract?._id)).map((v) => v.plateNo);
    missingSheets.push({
      scheduleId: s._id, contractNo: s.contract?.contractNo || '', party: s.company?.name || s.customer?.name || '',
      plates, roundNo: r.no, date: kstYmd(r.dueDate), fine: r.fine
    });
  }

  const count = (st) => rows.filter((x) => x.state === st).length;
  return {
    month,
    rows,
    missingSheets,
    summary: {
      sheets: rows.length, ok: count('ok'), fineDiff: count('fineDiff'), classDiff: count('classDiff'), otherDiff: count('otherDiff'),
      noExcelRow: count('noExcelRow'), noProgram: count('noProgram'), noRound: count('noRound'), inactive: count('inactive'), missingSheets: missingSheets.length
    }
  };
};
