/**
 * 만기 인수 고객에게 보내는 안내와 직원 체크리스트(대표님 2026-12-02).
 *
 * 문구는 청담건설 레이 101호2198 인수 때 보낸 안내(2026-11)를 따른다.
 * 진행 순서: 입금 → 고객이 메일에 붙인 양도증명서를 3부 출력해 V 표시 세 곳 작성(위임장은 형광펜 부분) → 서류와 함께 회신 → 대행업체가 이전 등록.
 * 인수는 렌트 종료일로부터 1주일 안에 끝나야 한다.
 */

import { korDate } from './endDocStyle.js';

const won = (n) => `${(Number(n) || 0).toLocaleString('ko-KR')}원`;
export const toNum = (v) => Number(String(v ?? '').replace(/[^\d-]/g, '')) || 0;

/** 고객이 보내 줄 서류(법인 기준). 한 줄이 한 항목이다 */
export const DEFAULT_TAKEOVER_DOCS = [
  '자동차양도증명서 3부 (첨부 양식, V 표시 세 곳 작성 및 날인)',
  '법인인감증명서 (최근 1개월 내 발급분)',
  '법인 등기부등본 (최근 1개월 내 발급분)',
  '사업자등록증 사본',
  '위임장 1부 (첨부 양식, 형광펜 표시 부분 작성 및 법인인감 날인)',
  '자동차보험 가입 (담당 팀장이 별도로 안내 전화드립니다)'
];

/** 개인 고객이 보내 줄 서류. 주민등록등본과 주민등록증 사본이면 되고 위임장은 받지 않는다(대표님 2026-12-03) */
export const PERSONAL_TAKEOVER_DOCS = [
  '자동차양도증명서 3부 (첨부 양식, V 표시 세 곳 작성 및 서명 또는 인감 날인)',
  '주민등록등본 1부',
  '주민등록증 사본',
  '자동차보험 가입 (담당 팀장이 별도로 안내 전화드립니다)'
];
/** 법인·개인에 맞는 기본 서류 목록 */
export const defaultTakeoverDocs = (form) => (form?.personal ? PERSONAL_TAKEOVER_DOCS : DEFAULT_TAKEOVER_DOCS);
/** 위임장은 법인 고객에게만 보낸다 */
export const needsPowerOfAttorney = (form) => !form?.personal;

/**
 * 메일에 붙이는 자동차양도증명서에서 고객이 적을 곳. 양식에 V 표시를 해 둔 세 군데다(대표님 2026-12-02).
 * 서버 assets/takeover-transfer-form.pdf와 짝이다. 개인 고객이면 날인 문구만 바뀐다.
 */
export const transferFormItems = (form) => [
  '을(양수인) 란 전체 기입 : 성명(명칭), 주민(법인)등록번호, 전화번호, 주소',
  '주행거리 : 차량 계기판의 현재 주행거리(km)',
  `서명란 : 하단 양수인 란에 서명 또는 ${form.personal ? '인감' : '법인인감'} 날인`
];
export const TRANSFER_FORM_NOTE = 'V 표시가 없는 부분은 당사에서 작성하오니 비워 두시면 됩니다. 3부 모두 같게 작성해 주십시오.';

/**
 * 메일에 붙이는 위임장에서 고객이 적을 곳(대표님 2026-12-03, Dropbox 26. 렌트팀 '위임장.pdf').
 * 서버 assets/takeover-power-of-attorney.pdf와 짝이다. 첨부서류 줄은 지우고 '주민등록 번호'는 '사업자 번호'로 바꾼 양식이며,
 * '년 월 일'과 아래 위임자 칸에 형광펜 표시가 되어 있다. 위쪽(위임을 받은 자·차량번호)은 대행업체가 채운다.
 */
export const powerOfAttorneyItems = (form) => [
  '날짜 : 「년 월 일」 칸에 작성일을 손으로 기입',
  form.personal
    ? '위임자 : 성명을 적고 (인감 날인) 자리에 인감 날인'
    : '위임자 : 법인명을 적고 (인감 날인) 자리에 법인인감 날인 (법인명 대신 명판을 찍고 법인인감을 날인하셔도 됩니다)',
  '사업자 번호 · 주소 · 전화번호 기입'
];
export const POWER_OF_ATTORNEY_NOTE = '위쪽(위임을 받은 자·주소·자동차등록번호 등)은 대행업체에서 작성하오니 공란으로 보내 주시면 됩니다. 작성할 곳은 형광펜으로 표시해 두었습니다.';

export const SEND_TO = '서울시 서초구 양재대로 11길 36 서울오토갤러리 은관 505호 ㈜렌트베네핏';

/**
 * 납부 금액 줄. 보증금은 인수가에서 빼는 것(상계)이라 마이너스 줄로 둔다.
 * @returns {{ rows: Array<[string, number]>, total: number }}
 */
export const takeoverAmounts = (form) => {
  // 청구서에 렌트료 말고 범칙금 등이 함께 나갔으면 '청구액'이라 부르고 내역을 셋째 칸에 둔다
  const rows = [
    [`${form.unpaidDetail ? '미납 청구액' : '미납 렌트료'}${form.unpaidRounds ? ` (${form.unpaidRounds}회차)` : ''}`, toNum(form.unpaidRent), form.unpaidDetail || ''],
    [`${form.lastDetail ? '마지막 회차 청구액' : '마지막 렌트료'}${form.lastRound ? ` (${form.lastRound}회차)` : ''}`, toNum(form.lastRent), form.lastDetail || ''],
    ['미납 통행료·과태료', toNum(form.fines), ''],
    ['인수가', toNum(form.takeoverPrice), ''],
    ['보증금 상계', -toNum(form.deposit), '']
  ].filter(([, v]) => v !== 0);
  return { rows, total: rows.reduce((s, [, v]) => s + v, 0) };
};

/**
 * 진행 순서 1번(입금). 납부 금액 표에 실제로 들어간 항목과 합계를 그대로 적는다.
 * 마지막 렌트료를 이미 낸 고객에게 '마지막 렌트료 입금'이라고 쓰면 또 내야 하는지 문의가 오므로(대표님 2026-12-02)
 * 표에 없는 항목은 적지 않는다.
 */
const payStep = (form) => {
  const pay = korDate(form.payDue);
  const { rows, total } = takeoverAmounts(form);
  // '마지막 렌트료 (36회차)' → '마지막 렌트료 36회차'. 괄호 안에 괄호가 들어가지 않게 한다
  const items = rows.filter(([, v]) => v > 0).map(([k]) => k.replace(/\s*\((.+)\)$/, ' $1'));
  const offset = rows.some(([, v]) => v < 0) ? ' − 보증금 상계' : '';
  if (total <= 0) return '아래 납부 금액 확인 (추가로 입금하실 금액은 없습니다)';
  return `${pay ? `${pay}까지 ` : ''}아래 납부 금액 합계 ${won(total)} 입금${items.length ? ` (${items.join(' + ')}${offset})` : ''}`;
};

/**
 * 회차 하나에서 이 차 몫으로 청구한 금액(청구서 기준).
 * 렌트료만 보면 같은 청구서에 들어간 범칙금·연체 이자·기타청구가 빠진다(대표님 2026-12-09).
 * 차가 여러 대면 렌트료는 회차표의 차별 금액, 범칙금은 고지서 차량번호로, 나머지는 렌트료 비율로 나눈다.
 * @returns {{ rent: number, parts: Array<[string, number]>, own: number, paid: number, amount: number }}
 */
export const roundBillOf = (r, { rent, plateNo = '', single = true } = {}) => {
  const b = r.bill || {};
  const rentAmt = rent ?? r.amount ?? 0;
  const share = single ? 1 : (r.amount > 0 ? rentAmt / r.amount : 0);
  const parts = [];
  const add = (label, v) => { const n = Math.round(v || 0); if (n) parts.push([label, n]); };
  // 범칙금·통행료: 한 대면 회차 금액 그대로, 여러 대면 이 차 번호의 고지서 + 번호 없는 몫을 비율로
  let fine = b.fine || 0;
  if (!single) {
    const billed = (b.notices || []).filter((n) => n.billed);
    const mine = billed.filter((n) => n.plateNo && n.plateNo.replace(/\s/g, '') === plateNo.replace(/\s/g, '')).reduce((t, n) => t + n.amount, 0);
    const plated = billed.filter((n) => n.plateNo).reduce((t, n) => t + n.amount, 0);
    fine = mine + Math.max(0, (b.fine || 0) - plated) * share;
  }
  add('범칙금·통행료', fine);
  add('연체 이자', (b.interest || 0) * share);
  add('정비 비용', (b.maintenance || 0) * share);
  if ((b.extras || []).length) b.extras.forEach((e) => add(e.label, e.amount * share));
  else add('기타 청구', (b.other || 0) * share);
  add('전월 초과 입금 차감', -(b.prevOverpaid || 0) * share);
  const own = rentAmt + parts.reduce((t, [, v]) => t + v, 0);
  const paid = Math.round((r.paidAmount || 0) * share);
  return { rent: rentAmt, parts, own, paid, amount: Math.max(0, own - paid) };
};

/** '렌트료 753,400 + 범칙금·통행료 80,000 − 일부 입금 100,000'. 렌트료 말고 다른 것이 없으면 빈 글 */
export const billDetailText = (items) => {
  const rent = items.reduce((t, x) => t + x.rent, 0);
  const sums = new Map();
  items.forEach((x) => x.parts.forEach(([k, v]) => sums.set(k, (sums.get(k) || 0) + v)));
  const paid = items.reduce((t, x) => t + x.paid, 0);
  if (!sums.size && !paid) return '';
  const fmt = (n) => Math.abs(n).toLocaleString();
  const parts = [`렌트료 ${fmt(rent)}`, ...[...sums].map(([k, v]) => `${v < 0 ? '− ' : '+ '}${k} ${fmt(v)}`)];
  if (paid) parts.push(`− 일부 입금 ${fmt(paid)}`);
  return parts.join(' ');
};

/**
 * 청구 회차표로 본 렌트료 상태(인수 안내를 쓰기 전에 확인할 것).
 * rounds는 계약 전체 회차(서버 ending.rounds), schedule은 이 차의 회차별 렌트료(차가 여러 대면 월 렌트료 비율로 나눈 값)이다.
 * 금액은 청구서에 실제로 나간 금액(범칙금·연체 이자·기타 포함)에서 일부 입금을 뺀 것이다.
 *  - unpaid: 결제일이 지났는데 입금되지 않은 회차(마지막 회차 빼고)
 *  - pending: 아직 청구서를 내지 않은 중간 회차(만기 전에 인수할 때)
 *  - paidFines: 이미 입금된 청구서에 들어 있던 범칙금. 또 받지 않게 보여 준다
 */
export const rentStatusOf = (rounds = [], schedule = [], today = '', { plateNo = '', single = true } = {}) => {
  const billOf = (r) => ({ ...r, ...roundBillOf(r, { rent: schedule.find((s) => s.no === r.no)?.amount ?? r.amount, plateNo, single }) });
  const sorted = [...(rounds || [])].sort((a, b) => a.no - b.no);
  const lastRaw = sorted[sorted.length - 1] || null;
  const last = lastRaw ? billOf(lastRaw) : null;
  const unpaid = sorted
    .filter((r) => r !== lastRaw && ['청구됨', '미납'].includes(r.status) && (!today || r.dueDate <= today))
    .map(billOf)
    .filter((r) => r.amount > 0);
  const pending = sorted
    .filter((r) => r !== lastRaw && r.status !== '입금완료' && !unpaid.some((u) => u.no === r.no))
    .map(billOf)
    .filter((r) => r.amount > 0);
  const paidFines = sorted
    .filter((r) => r.status === '입금완료')
    .map((r) => ({ no: r.no, fine: billOf(r).parts.find(([k]) => k === '범칙금·통행료')?.[1] || 0 }))
    .filter((x) => x.fine > 0);
  const lastPaid = last?.status === '입금완료' || (last && last.amount <= 0);
  return {
    last,
    lastPaid,
    lastAmount: last ? last.amount : 0,
    lastDetail: last && !lastPaid ? billDetailText([last]) : '',
    unpaid,
    unpaidSum: unpaid.reduce((t, r) => t + r.amount, 0),
    unpaidDetail: billDetailText(unpaid),
    pending,
    paidFines
  };
};

/** 진행 순서. 날짜를 비워 두면 그 부분은 빼고 적는다 */
export const takeoverSteps = (form) => {
  const docs = korDate(form.docsDue);
  const reg = korDate(form.registerDate);
  return [
    payStep(form),
    `첨부한 자동차양도증명서를 3부 출력하여 V 표시된 세 곳(양수인 정보·주행거리·서명란) 작성${needsPowerOfAttorney(form) ? ', 위임장 1부는 형광펜 표시 부분 작성' : ''}`,
    `작성한 양도증명서 3부${needsPowerOfAttorney(form) ? '와 위임장' : ''}를 아래 요청 서류와 함께 ${docs ? `${docs}까지 ` : ''}당사로 회신`,
    `서류 접수 후 대행업체에서 직접 연락드려${reg ? `, ${reg}에` : ''} 차량번호 변경 및 이전 등록 진행`
  ];
};

/** 화면에서 고친 서류 목록(form.docs)이 있으면 그것을, 없으면 기본 목록을 쓴다 */
export const takeoverDocLines = (form) => (typeof form.docs === 'string'
  ? form.docs.split('\n').map((t) => t.trim()).filter(Boolean)
  : defaultTakeoverDocs(form));

/**
 * 주의 문구. pay는 납부 금액 아래에, deadline은 안내 끝에 붙는다.
 * @returns {{ pay: string[], deadline: string[] }}
 */
export const takeoverNotes = (form) => {
  const pay = korDate(form.payDue);
  const reg = korDate(form.registerDate);
  const docs = korDate(form.docsDue);
  return {
    pay: [
      form.cmsSkip && `위 합계를 입금해 주시면 ${korDate(form.cmsSkip)} CMS 출금은 진행되지 않습니다.`,
      '차량 인수는 렌트 종료일로부터 1주일 이내에 완료되어야 하여, 기한 내 입금 부탁드립니다.'
    ].filter(Boolean),
    deadline: reg && (docs || pay)
      ? [`${reg} 등록 진행을 위해 입금과 서류 모두 ${docs || pay}까지 완료 부탁드립니다. 서류가 당사에 도착해야 대행업체의 번호 변경 및 등록 절차가 시작됩니다.`]
      : []
  };
};

/** 메일·문자에 붙여 넣을 글 */
export const takeoverGuideText = (form, account) => {
  const { rows, total } = takeoverAmounts(form);
  const car = [form.carModel, form.plateNo && `(${form.plateNo})`].filter(Boolean).join('');
  const end = korDate(form.endDate);
  const notes = takeoverNotes(form);
  return [
    '[㈜렌트베네핏] 차량 인수 절차 안내', '',
    '안녕하십니까.', `㈜렌트베네핏 ${form.manager || '담당자'}입니다.`, '',
    '오랜 기간 이용해 주셔서 감사드립니다.',
    `${car || '차량'}의 렌트 계약이 ${end || '계약 종료일에'} 만기되어, 인수 절차를 안내드립니다.`, '',
    '■ 진행 순서', ...takeoverSteps(form).map((t, i) => `${i + 1}. ${t}`), '',
    '■ 납부 금액', ...rows.map(([k, v, d]) => `-.${k} : ${won(v)}${d ? ` (${d})` : ''}`), `-.합계 : ${won(total)}`,
    form.payDue && `-.납부 기한 : ${korDate(form.payDue)}`,
    ...notes.pay.map((t) => `※ ${t}`), '',
    '■ 입금 계좌 안내', `-.계좌번호 : ${account.accountNo} (${account.bankName})`, `-.예금주 : ${account.holder}`, '',
    '■ 자동차양도증명서 작성 방법 (첨부 파일의 V 표시 세 곳)', ...transferFormItems(form).map((t, i) => `${i + 1}. ${t}`), `※ ${TRANSFER_FORM_NOTE}`, '',
    ...(needsPowerOfAttorney(form) ? ['■ 위임장 작성 방법 (첨부 파일의 형광펜 표시 부분)', ...powerOfAttorneyItems(form).map((t, i) => `${i + 1}. ${t}`), `※ ${POWER_OF_ATTORNEY_NOTE}`, ''] : []),
    '■ 요청 서류', ...takeoverDocLines(form).map((t) => `-.${t}`), '',
    '■ 서류 보내실 곳', `-.${form.sendTo || SEND_TO}`, '',
    ...notes.deadline.map((t) => `※ ${t}`),
    '문의사항은 언제든 연락 주십시오.', '감사합니다.', '',
    `㈜렌트베네핏 ${form.manager || '담당자'} 드림`
  ].filter((t) => typeof t === 'string').join('\n');
};

/** 직원 체크리스트. 화면에만 보이고 고객 안내문에는 들어가지 않는다 */
export const TAKEOVER_CHECKLIST = [
  {
    title: '안내 전',
    items: [
      '계약 만기 처리 비교표로 고객이 인수를 골랐는지 확인',
      '마지막 회차와 미납 회차 확인 (청구 화면)',
      '고지서 관리에서 미납 통행료·과태료 확인',
      '보증금이 있으면 인수가에서 뺄 금액 확인',
      '고객에게 [메일 보내기]로 안내문·자동차양도증명서(V 표시본)·위임장(형광펜 표시본, 법인만)을 함께 보내기'
    ]
  },
  {
    title: '입금·서류',
    items: [
      '합계 금액 입금 확인',
      '합계를 받았으면 마지막 회차 CMS 출금 중지',
      '양도증명서 3부에 양수인 정보·주행거리·서명(날인) 세 곳이 모두 적혔는지 확인',
      '(법인) 위임장에 날짜·위임자·법인인감 날인·사업자 번호·주소·전화번호가 적혔는지 확인',
      '(개인) 주민등록등본 1부와 주민등록증 사본이 왔는지 확인',
      '고객 서류 도착 확인 (법인 인감증명서·등기부등본은 1개월 내 발급분인지)',
      '보험 담당 팀장이 고객 보험 가입 안내'
    ]
  },
  {
    title: '이전 등록 후',
    items: [
      '대행업체 이전 등록 완료와 새 차량번호 확인',
      '세금계산서 발행 (인수가)',
      '계약서 목록 > [반납·인수] > [인수] 처리. 인수가는 계약상 금액 전액',
      '보증금을 상계했으면 원장에 "보증금 상계" 줄도 함께 적기',
      '계약종료 확인서를 "만기 후 인수"로 만들어 보내기',
      '회사 보험 해지, 감차 공문, CMS 해지',
      '이전일 뒤 도착하는 과태료·통행료는 새 소유자에게 안내'
    ]
  }
];
