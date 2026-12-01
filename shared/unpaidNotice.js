// 장기렌트 미납 고객 안내 메일 (대표님 2026-12-01).
//
// 청구서 화면에서 회차를 '미납'으로 바꾼 고객을 모아 단계에 맞는 메일을 만든다.
// 단계는 「렌트료 미납 조치 절차」(2026-11-12)를 따른다.
//   1차: 미납 안내. 7일 안에 입금하면 추가 이자 없음, 넘기면 다음 청구서에 미납분 + 연체 이자
//   2차: 미납 최종 통보. 2회 이상 미납은 해지 사유. 기한 안에 안 들어오면 별도 통보 없이 해지·회수
//   3차: 계약 해지·차량 회수 통보. 반환이 늦으면 하루 대여료, 정산서는 반환 뒤에 따로
// 메일은 화면에서 [보내기]를 눌렀을 때만 나간다. 자동 발송은 없다.
// 화면(미리보기)과 서버(테스트)가 같은 글을 쓰도록 순수 함수만 둔다.

export const DEPOSIT_ACCOUNT_TEXT = '부산은행 101-2077-5994-03 (예금주 ㈜렌트베네핏)';

/** 결제일이 지나고 며칠 뒤부터 '청구됨' 회차를 입금 안 된 것으로 보는가. CMS 출금은 우리 통장에 약 3영업일 뒤 들어온다 */
export const UNCONFIRMED_AFTER_DAYS = 5;

export const STAGES = [
  { stage: 1, name: '1차 미납 안내', short: '1차 안내', defaultDays: 7 },
  { stage: 2, name: '2차 미납 최종 통보', short: '2차 최종 통보', defaultDays: 7 },
  { stage: 3, name: '3차 계약 해지·차량 회수 통보', short: '3차 해지 통보', defaultDays: 3 }
];

const DAY = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 날짜 → 한국 날짜 'YYYY-MM-DD'. 회차 결제일은 UTC 03:00(한국 정오)로 저장돼 있다 */
export const ymd = (d) => {
  if (!d) return '';
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? '' : new Date(t.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
};

/** 'YYYY-MM-DD' + n일 */
export const addDays = (day, n) => {
  const t = new Date(`${ymd(day)}T00:00:00Z`);
  return new Date(t.getTime() + n * DAY).toISOString().slice(0, 10);
};

const daysFrom = (a, b) => Math.round((new Date(`${ymd(b)}T00:00:00Z`) - new Date(`${ymd(a)}T00:00:00Z`)) / DAY);

/** '2026-12-02' → '2026년 12월 2일(수)' */
export const koDate = (day) => {
  const s = ymd(day);
  if (!s) return '';
  const [y, m, d] = s.split('-').map(Number);
  return `${y}년 ${m}월 ${d}일(${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
};

const won = (n) => `${Math.round(Number(n) || 0).toLocaleString('ko-KR')}원`;

/** 연체 이자: 원금 × 연 이율 × 날수 / 365, 10원 미만 버림 (서버 calcLateInterest와 같다) */
export const lateInterest = (principal, rate, days) => {
  if (!(principal > 0) || !(rate > 0) || !(days > 0)) return 0;
  return Math.floor((principal * (rate / 100) / 365) * days / 10) * 10;
};

/** 계약 해지 뒤 반환이 늦을 때 하루 대여료 = 월 렌트료 × 12 ÷ 365 (10원 미만 버림) */
export const dailyRentOf = (monthlyRent) => Math.floor(((Number(monthlyRent) || 0) * 12 / 365) / 10) * 10;

const oweOf = (r) => Math.max(0, (Number(r.total) || 0) - (Number(r.paidAmount) || 0));
const interestOf = (r) => (Number(r.interest) || 0) + (Number(r.pastInterestCharge?.amount) || 0);

/**
 * 회차표에서 지금 밀려 있는 돈을 센다.
 *
 * 마지막 입금완료 회차 뒤로 결제일이 지난 회차 중 '미납'과, 결제일이 5일 넘게 지났는데 아직 '청구됨'인 회차를 미납으로 본다.
 * '미납' 회차가 하나도 없으면 미납 고객이 아니다(청구서 화면에서 미납으로 바꿔야 이 목록에 올라온다).
 *
 * 금액은 고객이 받은 청구서 기준이다. 미납은 다음 청구서의 '전월 미결제'로 넘어가므로 마지막 미납 회차의 남은 돈에
 * 앞 회차에서 다음 청구서로 넘어가지 못한 돈(예: 앞 회차 이자)만 더한다. 두 번 세지 않기 위해서다.
 *
 * @param {Array<object>} rounds 회차들
 * @param {string|Date} today 오늘
 * @returns {null | {rounds: Array<object>, count: number, outstanding: number, principal: number, interest: number,
 *   lastDue: string, pendingPastInterest: number, pendingPastInterestNo: number|null}}
 */
export const unpaidSummary = (rounds, today) => {
  const now = ymd(today);
  const sorted = [...(rounds || [])].sort((a, b) => a.no - b.no);
  const due = sorted.filter((r) => ymd(r.dueDate) && ymd(r.dueDate) <= now);
  const lastPaidIdx = due.map((r) => r.status).lastIndexOf('입금완료');
  const streak = due.slice(lastPaidIdx + 1).filter((r) => r.status === '미납'
    || (r.status === '청구됨' && daysFrom(r.dueDate, now) > UNCONFIRMED_AFTER_DAYS));
  if (!streak.some((r) => r.status === '미납' && oweOf(r) > 0)) return null;

  let outstanding = 0;
  let interest = 0;
  streak.forEach((r, i) => {
    const next = sorted.find((x) => x.no === r.no + 1);
    const owe = oweOf(r);
    const isLast = i === streak.length - 1;
    // 다음 청구서가 이미 나갔으면 그 '전월 미결제'에 들어간 만큼은 거기서 센다
    const carried = !isLast && next?.issuedAt ? Math.min(owe, Number(next.prevUnpaid) || 0) : 0;
    const left = isLast ? owe : owe - carried;
    outstanding += left;
    interest += Math.min(left, interestOf(r));
  });

  // 아직 결제일이 안 된 다음 청구서에 모아 넣어 둔 지난 연체 이자(동춘푸드 38회차처럼)
  const pending = sorted.find((r) => ymd(r.dueDate) > now && Number(r.pastInterestCharge?.amount) > 0 && r.status !== '입금완료');

  return {
    rounds: streak.map((r) => ({
      no: r.no,
      dueDate: ymd(r.dueDate),
      status: r.status,
      monthlyRent: Number(r.monthlyRent) || 0,
      total: Number(r.total) || 0,
      paid: Number(r.paidAmount) || 0
    })),
    count: streak.length,
    outstanding,
    principal: Math.max(0, outstanding - interest),
    interest,
    lastDue: ymd(streak[streak.length - 1].dueDate),
    pendingPastInterest: pending ? Number(pending.pastInterestCharge.amount) : 0,
    pendingPastInterestNo: pending ? pending.no : null
  };
};

/**
 * 최근 6개월 안에 '2개월 이상 밀린' 일이 몇 번 있었나. 절차상 두 번이면 다음 미납 때 바로 해지 대상이다.
 * 회차 청구서의 전월 미결제가 월 렌트료 2배 가까이 되면 그 달에 2회 단계였다고 본다. 이어진 달은 한 번으로 센다.
 */
export const twoMonthEpisodes = (rounds, today) => {
  const now = ymd(today);
  const from = addDays(now, -183);
  let episodes = 0;
  let inEpisode = false;
  for (const r of [...(rounds || [])].sort((a, b) => a.no - b.no)) {
    const d = ymd(r.dueDate);
    if (!d || d > now) break;
    const two = (Number(r.prevUnpaid) || 0) >= (Number(r.monthlyRent) || 0) * 1.9 && (Number(r.monthlyRent) || 0) > 0;
    if (two && !inEpisode && d >= from) episodes += 1;
    inEpisode = two;
  }
  return episodes;
};

/**
 * 추천 단계. 밀린 달 수가 기본이고, 앞 단계 메일의 기한이 지났으면 다음 단계로 올린다.
 * @param {number} count 밀린 회차 수
 * @param {Array<{stage: number, deadline?: string}>} notices 지금까지 보낸 미납 안내
 */
export const suggestStage = (count, notices = [], today) => {
  const now = ymd(today);
  let stage = Math.min(3, Math.max(1, count));
  const last = [...notices].sort((a, b) => String(a.sentAt).localeCompare(String(b.sentAt))).pop();
  if (last?.deadline && ymd(last.deadline) < now) stage = Math.max(stage, Math.min(3, last.stage + 1));
  return stage;
};

/**
 * 메일 제목과 본문.
 *
 * @param {number} stage 1·2·3
 * @param {object} f
 * @param {string} f.customerName 고객(법인)명
 * @param {string} [f.contactName] 받는 분 (대표자명 등)
 * @param {string} [f.contractNo]
 * @param {string} [f.carText] '125호8668(E250 EX)'
 * @param {Array<{no: number, dueDate: string, monthlyRent: number}>} f.rounds 미납 회차
 * @param {number} f.principal 미납 렌트료 등 원금
 * @param {number} f.interest 청구서에 들어간 연체 이자
 * @param {number} [f.pastInterest] 따로 모아 둔 지난 연체 이자 (넣을 때만)
 * @param {number} [f.extraInterest] 마지막 결제일부터 interestUntil까지 늘어나는 이자 (넣을 때만)
 * @param {string} [f.interestUntil] 추가 이자를 센 날(1·2차는 입금 기한, 3차는 해지일)
 * @param {number} [f.rate] 연체 이율(연 %)
 * @param {string} f.deadline 입금 기한(1·2차) 'YYYY-MM-DD'
 * @param {string} [f.returnBy] 차량 반환 기한(3차)
 * @param {string} [f.finalNoticeDate] 2차 최종 통보를 보낸 날(3차)
 * @param {string} [f.finalDeadline] 2차 최종 통보의 기한(3차)
 * @param {number} [f.monthlyRent] 월 렌트료(3차 하루 대여료)
 * @param {string} [f.today]
 * @returns {{subject: string, body: string, total: number}}
 */
export const buildUnpaidMail = (stage, f) => {
  const who = f.contactName ? `${f.customerName} ${f.contactName}님` : `${f.customerName} 담당자님`;
  const car = f.carText || '렌트 차량';
  const tag = f.carText ? ` (${String(f.carText).split('(')[0].trim()})` : '';
  const rate = Number(f.rate) || 0;
  const pastInterest = Number(f.pastInterest) || 0;
  const extraInterest = Number(f.extraInterest) || 0;
  const total = (Number(f.principal) || 0) + (Number(f.interest) || 0) + pastInterest + extraInterest;
  const roundNos = (f.rounds || []).map((r) => `${r.no}회차`).join('·');

  const lines = [
    ...(f.rounds || []).map((r) => ` - ${r.no}회차 렌트료 (${ymd(r.dueDate)} 출금분): ${won(r.monthlyRent)}`),
    ...((Number(f.principal) || 0) - (f.rounds || []).reduce((s, r) => s + (r.monthlyRent || 0), 0) > 0
      ? [` - 그 밖의 청구 금액(범칙금·정비비 등): ${won((Number(f.principal) || 0) - (f.rounds || []).reduce((s, r) => s + (r.monthlyRent || 0), 0))}`]
      : []),
    ...((Number(f.interest) || 0) > 0 ? [` - 청구서에 들어간 연체 이자: ${won(f.interest)}`] : []),
    ...(pastInterest > 0 ? [` - 그동안 청구하지 않은 지난 연체 이자: ${won(pastInterest)}`] : []),
    ...(extraInterest > 0 ? [` - ${ymd(f.rounds?.[f.rounds.length - 1]?.dueDate)} 이후 ${koDate(f.interestUntil || f.deadline || f.today)}까지 연체 이자: ${won(extraInterest)}`] : [])
  ];
  const amountBlock = [`■ 미납 합계: ${won(total)}`, ...lines];
  const account = `■ 입금 계좌: ${DEPOSIT_ACCOUNT_TEXT}`;
  const opening = [`${who}, 안녕하십니까.`, '㈜렌트베네핏입니다.'].join('\n');
  const closing = '입금하신 뒤 연락 주시면 바로 확인하겠습니다.\n감사합니다.';

  if (stage === 1) {
    return {
      total,
      subject: `[렌트베네핏] 렌트료 미납 안내${tag}`,
      body: [
        opening,
        `${car} 차량의 ${roundNos} 렌트료가 출금되지 않아 안내드립니다. 잔액 부족 등으로 자동이체가 되지 않은 것으로 보입니다.`,
        amountBlock.join('\n'),
        [`■ 입금 기한: ${koDate(f.deadline)}까지`, account].join('\n'),
        `기한 안에 입금해 주시면 추가 연체 이자 없이 정리됩니다. 기한이 지나면 미납 금액에 연체 이자${rate ? `(연 ${rate}%)` : ''}를 더해 다음 달 청구서에 함께 청구됩니다.`,
        '이미 입금하셨다면 이 메일은 넘기셔도 됩니다.',
        closing
      ].join('\n\n')
    };
  }

  if (stage === 2) {
    return {
      total,
      subject: `[렌트베네핏] 렌트료 미납 최종 통보${tag}`,
      body: [
        opening,
        `${car} 차량의 렌트료가 ${(f.rounds || []).length}회(${roundNos}) 미납되어, 자동차 임대차 계약 약관에 따른 계약 해지 사유에 해당하게 되었습니다. 이에 미납 최종 통보를 드립니다.`,
        amountBlock.join('\n'),
        [`■ 최종 입금 기한: ${koDate(f.deadline)}까지`, account].join('\n'),
        '기한까지 전액이 입금되지 않으면 별도 통보 없이 계약을 해지하고 차량을 회수합니다. 이 경우 미납 렌트료와 연체 이자, 중도해지 위약금 등은 정산하여 따로 청구드립니다.',
        '그동안 믿고 기다려 왔으나 더 이상 기다리기 어려운 상황이라는 점 너그러이 양해 부탁드립니다.',
        closing
      ].join('\n\n')
    };
  }

  const daily = dailyRentOf(f.monthlyRent);
  const today = f.today || ymd(new Date());
  return {
    total,
    subject: `[렌트베네핏] 자동차 임대차 계약 해지 및 차량 회수 통보${tag}`,
    body: [
      opening,
      `${f.finalNoticeDate ? `${koDate(f.finalNoticeDate)}에 미납 최종 통보를 드렸으나 ` : ''}${f.finalDeadline ? `기한(${koDate(f.finalDeadline)})까지 ` : '기한까지 '}미납 렌트료가 입금되지 않아, 자동차 임대차 계약 약관에 따라 ${f.contractNo ? `계약번호 ${f.contractNo} ` : ''}${car} 차량의 임대차 계약을 해지함을 통보드립니다.`,
      [
        `■ 계약 해지일: ${koDate(today)}`,
        `■ 차량 반환: ${koDate(f.returnBy)}까지 차량과 열쇠 전부를 반환해 주십시오. 반환 일시와 장소를 알려 주시면 당사가 직접 회수하러 가겠습니다.`
      ].join('\n'),
      amountBlock.join('\n').replace('■ 미납 합계', '■ 미납 합계(해지일 기준)'),
      account,
      [
        daily ? `반환 기한이 지나면 반환하시는 날까지 하루 ${won(daily)}(월 렌트료 × 12 ÷ 365)의 대여료가 더해집니다.` : '',
        '미납 렌트료, 연체 이자, 중도해지 위약금과 보증금 상계 내역은 차량 반환 뒤 중도해지 정산서로 따로 보내드립니다.',
        '차량을 반환하지 않으시면 부득이 법적 절차를 진행할 수밖에 없음을 알려드립니다. 같은 내용을 내용증명 우편으로도 발송합니다.'
      ].filter(Boolean).join('\n'),
      '문의 사항은 담당자에게 연락 주시기 바랍니다.\n감사합니다.'
    ].join('\n\n')
  };
};
