/**
 * 비교 견적서(차량 조건비교표)를 엑셀 파일로 만든다.
 *
 * 화면의 비교표와 같은 줄·같은 숫자를 쓴다. 숫자는 글자가 아니라 숫자 칸으로 넣어
 * 받은 사람이 엑셀에서 그대로 더하고 고칠 수 있게 한다.
 * exceljs는 크기가 커서 버튼을 누를 때만 불러온다.
 *
 * data = {
 *   customer, date, quoteNo, landscape,
 *   groups: [{ model, span }],             // 차종 머리(안 여러 개를 한 칸으로 합침)
 *   companies: ['렌트베네핏', ...] | null,  // 회사명 줄(타사 안이 있을 때만)
 *   options: [{ title: '1안 · 렌트 · 48개월', cond: '보증금 30% / 선수금 0% / 인수가 50%' }],
 *   rows: [{ label, cells: [number|string], kind?: 'discount'|'strong'|'total'|'center' }],
 *   note: { label, cells: [{ text, span }] },
 *   footer
 * }
 */

const NAVY = 'FF111E38';
const GOLD = 'FFAD885C';
const STRIPE = 'FFF9F8F6';
const GRAY_LINE = 'FFE2E8F0';
const FONT = 'Malgun Gothic';
const NUM_FMT = '#,##0';

const thin = (argb) => ({ style: 'thin', color: { argb } });

export const buildComparisonWorkbook = async (data) => {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = '렌트베네핏';
  const ws = wb.addWorksheet('조건비교표', {
    pageSetup: {
      paperSize: 9, // A4
      orientation: data.landscape ? 'landscape' : 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      horizontalCentered: true,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 }
    },
    views: [{ showGridLines: false }]
  });

  const n = data.options.length;
  const lastCol = n + 2; // 구분 + 안들 + 비고
  // 안이 1개면 구분·비고를 넓혀 가운데만 넓지 않게(화면 240 | 420 | 240과 같은 비율)
  const sideW = n === 1 ? 26 : 17;
  const optW = n === 1 ? 46 : Math.max(16, Math.min(24, Math.round(92 / n)));
  ws.columns = [{ width: sideW }, ...data.options.map(() => ({ width: optW })), { width: sideW }];

  const font = (extra = {}) => ({ name: FONT, size: 10, ...extra });
  const setCell = (r, c, value, style = {}) => {
    const cell = ws.getCell(r, c);
    cell.value = value;
    cell.font = font(style.font);
    cell.alignment = { vertical: 'middle', horizontal: style.align || 'center', wrapText: true };
    if (style.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: style.fill } };
    if (style.numFmt) cell.numFmt = style.numFmt;
    if (style.border) cell.border = style.border;
    return cell;
  };

  // 1~3줄: 문서 머리
  let r = 1;
  ws.mergeCells(r, 1, r, lastCol);
  setCell(r, 1, '차량 조건비교표', { font: { size: 18, bold: true, color: { argb: NAVY } } });
  ws.getRow(r).height = 34;
  r += 1;
  setCell(r, 1, '(주)렌트베네핏', { align: 'left', font: { bold: true, size: 11, color: { argb: NAVY } } });
  ws.mergeCells(r, 2, r, lastCol);
  setCell(r, 2, `작성일 ${data.date}    견적번호 ${data.quoteNo}`, { align: 'right', font: { size: 9, color: { argb: 'FF475569' } } });
  r += 1;
  ws.mergeCells(r, 1, r, lastCol);
  const recv = ws.getCell(r, 1);
  recv.value = { richText: [{ text: '수신  ', font: font({ bold: true, color: { argb: GOLD } }) }, { text: `${data.customer} 귀하`, font: font({ bold: true, size: 11 }) }] };
  recv.alignment = { vertical: 'middle', horizontal: 'left' };
  recv.border = { bottom: thin(GOLD) };
  for (let c = 2; c <= lastCol; c += 1) ws.getCell(r, c).border = { bottom: thin(GOLD) };
  ws.getRow(r).height = 22;
  r += 2;

  // 표 머리: 차종 / (회사명) / 안
  const headTop = r;
  const headRows = data.companies ? 3 : 2;
  const headStyle = (extra = {}) => ({ fill: NAVY, font: { bold: true, color: { argb: 'FFFFFFFF' }, ...extra }, border: { top: thin(GOLD), bottom: thin(GOLD), left: thin(GOLD), right: thin(GOLD) } });
  ws.mergeCells(headTop, 1, headTop + headRows - 1, 1);
  setCell(headTop, 1, '구 분', headStyle({ size: 11 }));
  ws.mergeCells(headTop, lastCol, headTop + headRows - 1, lastCol);
  setCell(headTop, lastCol, '비고', headStyle({ size: 11 }));
  let c = 2;
  for (const g of data.groups) {
    if (g.span > 1) ws.mergeCells(headTop, c, headTop, c + g.span - 1);
    for (let k = 0; k < g.span; k += 1) setCell(headTop, c + k, g.model, headStyle({ size: 11 }));
    c += g.span;
  }
  ws.getRow(headTop).height = 26;
  let hr = headTop + 1;
  if (data.companies) {
    data.companies.forEach((name, i) => setCell(hr, 2 + i, name, headStyle()));
    ws.getRow(hr).height = 20;
    hr += 1;
  }
  data.options.forEach((o, i) => {
    const cell = setCell(hr, 2 + i, null, headStyle());
    cell.value = { richText: [
      { text: `${o.title}\n`, font: font({ bold: true, size: 10.5, color: { argb: 'FFFFFFFF' } }) },
      { text: o.cond, font: font({ size: 8.5, color: { argb: 'FFCBD5E1' } }) }
    ] };
  });
  // 병합된 머리칸의 나머지 칸에도 테두리·색을 칠해 둔다
  for (let rr = headTop; rr < headTop + headRows; rr += 1) {
    for (const cc of [1, lastCol]) {
      const cell = ws.getCell(rr, cc);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
      cell.border = headStyle().border;
    }
  }
  ws.getRow(hr).height = 44;
  r = hr + 1;

  // 본문 줄
  data.rows.forEach((row, i) => {
    const stripe = i % 2 === 1 ? STRIPE : 'FFFFFFFF';
    const isTotal = row.kind === 'total';
    const lineBorder = (left) => ({
      top: thin(isTotal ? GOLD : GRAY_LINE),
      bottom: thin(isTotal ? GOLD : GRAY_LINE),
      left: thin(left ? GOLD : GRAY_LINE),
      right: thin(GOLD)
    });
    setCell(r, 1, row.label, { fill: stripe, font: { bold: true }, border: lineBorder(false) });
    row.cells.forEach((v, j) => {
      const isNum = typeof v === 'number';
      const fontStyle = row.kind === 'discount' ? { bold: true, color: { argb: 'FFB91C1C' } }
        : (row.kind === 'strong' || isTotal) ? { bold: true, color: { argb: NAVY }, size: isTotal ? 11 : 10 }
          : {};
      setCell(r, 2 + j, isNum && row.kind === 'discount' ? -v : v, {
        fill: stripe,
        align: isNum ? 'right' : 'center',
        numFmt: isNum ? (row.kind === 'discount' ? '- #,##0;- #,##0' : NUM_FMT) : undefined,
        font: fontStyle,
        border: lineBorder(true)
      });
    });
    setCell(r, lastCol, '-', { fill: stripe, font: { color: { argb: 'FF94A3B8' } }, border: lineBorder(true) });
    ws.getRow(r).height = isTotal ? 24 : 21;
    r += 1;
  });

  // 특이사항
  const noteStripe = data.rows.length % 2 === 1 ? STRIPE : 'FFFFFFFF';
  const noteBorder = { top: thin(GRAY_LINE), bottom: { style: 'medium', color: { argb: NAVY } }, left: thin(GOLD), right: thin(GOLD) };
  setCell(r, 1, data.note.label, { fill: noteStripe, font: { bold: true }, border: noteBorder });
  c = 2;
  let noteLines = 1;
  for (const nc of data.note.cells) {
    if (nc.span > 1) ws.mergeCells(r, c, r, c + nc.span - 1);
    for (let k = 0; k < nc.span; k += 1) {
      const cell = setCell(r, c + k, nc.text, { fill: noteStripe, align: 'left', border: noteBorder });
      cell.alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
    }
    noteLines = Math.max(noteLines, String(nc.text).split('\n').length);
    c += nc.span;
  }
  setCell(r, lastCol, '-', { fill: noteStripe, font: { color: { argb: 'FF94A3B8' } }, border: noteBorder });
  ws.getRow(r).height = Math.max(24, noteLines * 15 + 8);
  r += 2;

  ws.mergeCells(r, 1, r, lastCol - 1);
  setCell(r, 1, data.footer, { align: 'left', font: { size: 9, color: { argb: 'FF777777' } } });
  setCell(r, lastCol, 'RENT BENEFIT', { align: 'right', font: { size: 9, bold: true, color: { argb: GOLD } } });

  ws.pageSetup.printArea = `A1:${ws.getColumn(lastCol).letter}${r}`;
  return wb;
};

export const downloadComparisonExcel = async (data, fileName) => {
  const wb = await buildComparisonWorkbook(data);
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
