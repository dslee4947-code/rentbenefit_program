// 렌트출고 보고 글 양식(대표님 2026-11-12). 칸 이름과 순서가 곧 양식이다.

export const RELEASE_FIELDS = [
  { group: '연락처 요약', items: [['summary', '요약 (보험사 차량번호 차종 외장/내장 등록일)']] },
  { group: '계약사·담당자', items: [['party', '계약사'], ['managerMain', '책임 담당자'], ['managerOps', '실무 담당자']] },
  { group: '차량', items: [['carModel', '차종'], ['year', '연식'], ['color', '색상 (외장/내장)'], ['vin', '차대번호'], ['plateNo', '차량번호']] },
  { group: '날짜·출고지', items: [['contractDate', '계약일', 'date'], ['registrationDate', '등록일', 'date'], ['deliveryDate', '인도일', 'date'], ['endDate', '종료일', 'date'], ['place', '출고지']] },
  { group: '금액·구입방법', items: [['carPrice', '차량가'], ['term', '기간'], ['deposit', '보증금'], ['advancePayment', '선수금'], ['takeoverPrice', '인수가'], ['monthlyFee', '렌트료']] },
  { group: '용품', items: [['tinting', '썬팅'], ['blackbox', '블랙박스'], ['tire', '타이어']] },
  { group: '보험', items: [['insurance', '보험 (한 줄)', 'textarea']] },
  { group: '정비', items: [['emergency', '긴급출동'], ['accidentRepair', '사고수리'], ['generalMaintenance', '일반정비'], ['consumables', '소모품교환'], ['tireCount', '타이어 본수']] },
  { group: '기타', items: [['extra', '기타작업 (예: 유리막 / PPF / 장우산 1개)']] }
];

const v = (x) => String(x ?? '').trim();

/**
 * 연락처에 적는 한 줄 요약(대표님 2026-12-15). 예: '렌공 151호1890 G80 bl/br 261210'
 * 보험사 · 차량번호 · 차종(모델명만) · 외장/내장 색상 약자 · 등록일(YYMMDD).
 * 색상 약자는 흔한 이름만 맞춘다. 못 맞추면 그 칸에서 고치면 된다.
 */
const INSURER_SHORT = [[/렌터카\s*공제|렌트카\s*공제|공제/, '렌공'], [/삼성/, '삼성'], [/현대/, '현대'], [/DB|동부/i, 'DB'], [/KB/i, 'KB'], [/메리츠/, '메리츠']];
const BRAND = /^(genesis|제네시스|hyundai|현대|kia|기아|mercedes-benz|mercedes|benz|벤츠|bmw|audi|아우디|volvo|볼보|lexus|렉서스|porsche|포르쉐)$/i;
const COLOR_SHORT = [
  [/화이트\s*펄|white\s*pearl|펄\s*화이트/i, 'pw'],
  [/블랙|black|검정|흑/i, 'bl'],
  [/화이트|white|흰/i, 'wh'],
  [/그라파이트|graphite/i, 'gg'],
  [/그레이|grey|gray|회색/i, 'gr'],
  [/실버|silver|은색/i, 'sv'],
  [/네이비|navy/i, 'nv'],
  [/블루|blue|파랑/i, 'bu'],
  [/레드|red|빨강|와인/i, 'rd'],
  [/브라운|brown|카멜|camel|코냑|cognac|에크루|ecru|새들|saddle|마키아토/i, 'br'],
  [/베이지|beige/i, 'be']
];
const colorShort = (s) => {
  const t = v(s);
  if (!t) return '';
  const hit = COLOR_SHORT.find(([re]) => re.test(t));
  return hit ? hit[1] : t.split(/\s+/)[0];
};
export const insurerShort = (s) => {
  const t = v(s);
  if (!t || t === '-' || t === '가입') return '';
  const hit = INSURER_SHORT.find(([re]) => re.test(t));
  return hit ? hit[1] : t;
};
// '더 뉴 레이' → 레이, '모델 Y L' → 모델 Y
const PREFIX = /^(더|뉴|올|디|the|new|all|all-new|올뉴|디올뉴)$/i;
export const modelShort = (s) => {
  const words = v(s).split(/\s+/).filter(Boolean);
  while (words.length > 1 && (BRAND.test(words[0]) || PREFIX.test(words[0]))) words.shift();
  if (/^(model|모델)$/i.test(words[0] || '') && words[1]) return `${words[0]} ${words[1]}`;
  return words[0] || '';
};
export const releaseSummary = (f = {}) => {
  // 색상 칸은 '외장/내장' (외장 이름에 '/'가 없다고 보고 첫 '/'로 나눈다)
  const [ext = '', ...rest] = v(f.color).split('/');
  const colors = [colorShort(ext), colorShort(rest.join('/'))].filter(Boolean).join('/');
  const reg = /^\d{4}-\d{2}-\d{2}$/.test(v(f.registrationDate)) ? v(f.registrationDate).slice(2).replace(/-/g, '') : '';
  return [insurerShort(f.insurer), v(f.plateNo), modelShort(f.carModel), colors, reg].filter(Boolean).join(' ');
};

/** 종료일 = 인도일 + 기간(개월) − 1일. 인도 2026-11-12, 60개월이면 2031-11-11. */
export const releaseEndDate = (deliveryYmd, termMonths) => {
  const m = Number(termMonths);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(deliveryYmd || '')) || !(m > 0)) return '';
  const [y, mo, d] = deliveryYmd.split('-').map(Number);
  const end = new Date(Date.UTC(y, mo - 1 + m, d) - 24 * 3600e3);
  return end.toISOString().slice(0, 10);
};

/** 칸 값으로 보고 글을 만든다. 비어 있는 칸도 줄은 남긴다(양식 그대로). */
export const releaseReportText = (f = {}) => [
  // 맨 위 한 줄은 연락처에 그대로 붙이는 요약(대표님 2026-12-15)
  v(f.summary) || releaseSummary(f),
  '',
  '렌트출고-------------------------------------------------------------------------------',
  '**렌트베네핏',
  `계약사 : ${v(f.party)}`,
  `-책임 담당자 : ${v(f.managerMain)}`,
  `-실무 담당자 : ${v(f.managerOps)}`,
  `-차종/연식 : ${[v(f.carModel), v(f.year)].filter(Boolean).join('/')}`,
  `-색상 : ${v(f.color)}`,
  `1) 계약일 : ${v(f.contractDate)}`,
  `2) 등록일 : ${v(f.registrationDate)}`,
  `3) 인도일 : ${v(f.deliveryDate)}`,
  `4) 종료일 : ${v(f.endDate)}`,
  `5) 출고지 : ${v(f.place)}`,
  `6) 차대 번호 / 차량번호 : ${v(f.vin)} / ${v(f.plateNo)}`,
  `7) 차량가 : ${v(f.carPrice)}`,
  '8) 구입방법',
  `    -기간 : ${v(f.term)}`,
  `    -보증금 : ${v(f.deposit)}`,
  `    -선수금 : ${v(f.advancePayment)}`,
  `    -인수가 : ${v(f.takeoverPrice)}`,
  `    -렌트료 : ${v(f.monthlyFee)}`,
  `9) 썬팅 : ${v(f.tinting)}`,
  `10) 블랙박스 : ${v(f.blackbox)}`,
  `11) 타이어 : ${v(f.tire)}`,
  `12) 보험 : ${v(f.insurance)}`,
  '13) 정비',
  `    -긴급출동 : ${v(f.emergency)}`,
  `    -사고수리 : ${v(f.accidentRepair)}`,
  `    -일반정비 : ${v(f.generalMaintenance)}`,
  `    -소모품교환 : ${v(f.consumables)}`,
  `    -타이어 본수 : ${v(f.tireCount)}`,
  `14) 기타작업 : ${v(f.extra)}`
].map((line) => line.replace(/\s+$/, '')).join('\n');
