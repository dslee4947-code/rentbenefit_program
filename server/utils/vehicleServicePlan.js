import { previousBusinessDay } from './koreanHolidays.js';

/**
 * 차량마다 다음 자동차검사·정기점검이 언제인지 계산한다.
 *
 * DB를 읽지 않는 순수 함수만 둔다. 화면(GET /api/vehicle-services/plan), 매일 캘린더를 맞추는 작업,
 * 확인용 스크립트(scripts/vehicle-service-plan-check.js)가 모두 같은 답을 내야 해서 한곳에 모았다.
 *
 * 날짜는 모두 한국 날짜('YYYY-MM-DD')로 바꿔서 센다. 운영 서버는 UTC로 도는데,
 * DB에 한국 자정으로 저장된 날짜(전날 15:00Z)를 그대로 쓰면 하루씩 당겨진다.
 */

/**
 * 법정 자동차검사 주기 (사업용 대여 승용차 기준).
 *
 * 대표님 결정(2026-10): 최초등록일부터 2년 뒤 첫 검사, 그 뒤로 1년마다.
 * 검사 기간은 검사일(유효기간 만료일) 2개월 전부터 1개월 뒤까지 석 달이다(대표님 2026-10-19).
 * 회사 방침은 검사일 전에 끝내는 것이다. 검사일이 지나면 남은 1개월은 유예로 보고 따로 알린다.
 * 법 조항(자동차관리법 시행규칙 별표15의2)으로 한 번 더 확인해야 하는 값이라 숫자를 여기에만 둔다.
 * 승합·화물·경차 등 차종에 따라 달라지면 이 묶음만 고치면 된다.
 */
export const INSPECTION_RULE = Object.freeze({
  firstAfterMonths: 24, // 최초등록일부터 첫 검사까지
  everyMonths: 12, // 그 뒤 검사 주기
  windowBeforeMonths: 2, // 검사 기간: 검사일 전
  windowAfterMonths: 1 // 검사 기간: 검사일 후. 이 날이 지나면 과태료 대상이다
});

/**
 * 정기점검 주기 (일반정비 '가입' 차량만).
 *
 * 1만 km마다 점검한다. 주행거리 기록이 아직 없어서 연간 약정 주행거리로 월 주행을 어림한다.
 * 약정 2만 km면 월 1,667km → 6개월, 3만 km면 4개월, 4만 km면 3개월.
 * 너무 짧거나 길게 나오지 않게 2~12개월로 묶는다.
 */
export const MAINTENANCE_RULE = Object.freeze({
  everyKm: 10000,
  defaultAnnualKm: 20000, // 약정 주행거리가 비어 있는 차
  minMonths: 2,
  maxMonths: 12
});

// 이 날수 안으로 들어오면 '30일 이내'로 묶어 미리 챙기게 한다
export const SOON_DAYS = 30;

export const SERVICE_KINDS = ['자동차검사', '정기점검', '고장수리', '사고수리', '소모품교환', '기타'];
// 누적 수리비에 넣는 종류. 검사·점검은 정해진 비용이라 고장·사고와 섞으면 차의 상태가 안 보인다.
export const REPAIR_KINDS = ['고장수리', '사고수리'];

const DAY = 24 * 60 * 60 * 1000;
const KST_OFFSET = 9 * 60 * 60 * 1000;

/**
 * 날짜를 한국 날짜 문자열로.
 * @param {Date|string|number} d
 * @returns {string} 'YYYY-MM-DD', 날짜가 아니면 ''
 */
export const kstYmd = (d) => {
  if (!d) return '';
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const t = new Date(d).getTime();
  if (Number.isNaN(t)) return '';
  return new Date(t + KST_OFFSET).toISOString().slice(0, 10);
};

/** 'YYYY-MM-DD'를 날짜 번호(일 단위)로. 두 날짜의 차이를 빼기 한 번으로 셀 수 있다. */
const dayNo = (ymd) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / DAY;
const fromDayNo = (n) => new Date(n * DAY).toISOString().slice(0, 10);

export const addDays = (ymd, days) => fromDayNo(dayNo(ymd) + days);

/**
 * 몇 달 뒤 같은 날. 1월 31일 + 1개월은 2월 말일로 맞춘다(3월 3일로 넘어가지 않게).
 * 소수 개월(1만 km 주기를 실제 주행으로 나눈 값)은 30.44일로 바꿔 더한다.
 */
export const addMonths = (ymd, months) => {
  const whole = Math.trunc(months);
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7)) - 1 + whole;
  const d = Number(ymd.slice(8, 10));
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const base = new Date(Date.UTC(y, m, Math.min(d, lastDay))).toISOString().slice(0, 10);
  const rest = months - whole;
  return rest ? addDays(base, Math.round(rest * 30.44)) : base;
};

/** today 기준 남은 날. 지났으면 음수. */
export const ddayOf = (ymd, today) => dayNo(ymd) - dayNo(kstYmd(today));

const statusOf = (dday, overdue) => {
  if (overdue) return '지남';
  return dday <= SOON_DAYS ? '30일 이내' : '예정';
};

const sortedDates = (records, kind) => (records || [])
  .filter((r) => r.kind === kind)
  .map((r) => kstYmd(r.date))
  .filter(Boolean)
  .sort();

/**
 * 다음 자동차검사.
 *
 * 최초등록일 + 2년, 그 뒤 1년마다 검사일이 정해져 있다. 검사 기록이 그 검사일을 '덮으면'
 * 다음 해로 넘어간다. 기록은 검사일이 가장 가까운 회차를 받은 것으로 본다(앞뒤 반 주기 안).
 * 원장에서 옮긴 기록은 돈을 낸 날이라 검사 기간보다 며칠 앞서거나 늦기도 하고,
 * 기간을 넘겨 늦게 받은 검사도 그 회차를 받은 것이기 때문이다.
 * 반 주기 넘게 떨어진 기록(출고 때 신규검사 등)은 어느 회차로도 세지 않는다.
 *
 * 마지막으로 덮인 회차보다 앞선 회차는 이미 받은 것으로 본다. 원장 이관 전의 검사는
 * 기록이 빠져 있는 경우가 많아, 이걸 '지남'으로 띄우면 진짜 놓친 차가 묻힌다.
 *
 * @param {object} vehicle registrationDate가 있어야 한다
 * @param {object[]} records 이 차의 정비·검사 기록 ({kind, date})
 * @param {Date|string} [today]
 * @returns {object|null} {date, dday, status, windowStart, windowEnd, round, missed} 등록일이 없으면 null
 */
export const nextInspection = (vehicle, records, today = new Date()) => {
  const reg = kstYmd(vehicle?.registrationDate);
  const R = INSPECTION_RULE;
  const todayYmd = kstYmd(today);
  const done = sortedDates(records, '자동차검사');

  const dueOf = (round) => addMonths(reg, R.firstAfterMonths + (round - 1) * R.everyMonths);
  const startOf = (round) => addMonths(dueOf(round), -R.windowBeforeMonths);
  const halfCycle = Math.round((R.everyMonths * 30.44) / 2);

  // 사이버검사소에서 조회한 유효기간이 있으면 그 만료일이 정답이다(연기·늦은 검사·빠진 검사비 기록과 상관없이).
  const valid = vehicle?.inspectionValidity;
  if (valid?.to) {
    let date = valid.to;
    // 조회한 뒤에 검사를 받았다고 적었으면 다음 해로 넘긴다. 다음 조회 때 사이트 값으로 다시 맞춰진다.
    const checked = kstYmd(valid.checkedAt) || '';
    if (done.some((d) => d > checked && d >= addMonths(date, -R.windowBeforeMonths))) date = addMonths(date, R.everyMonths);
    const windowEnd = addMonths(date, R.windowAfterMonths);
    const dday = ddayOf(date, todayYmd);
    let round = null;
    if (reg) {
      for (let r = 1; r < 200; r += 1) {
        const gap = dayNo(date) - dayNo(dueOf(r));
        if (Math.abs(gap) <= halfCycle) { round = r; break; }
        if (gap < -halfCycle) break;
      }
    }
    return {
      date,
      dday,
      status: statusOf(dday, windowEnd < todayYmd),
      windowStart: addMonths(date, -R.windowBeforeMonths),
      windowEnd,
      round,
      missed: 0,
      lastDone: done[done.length - 1] || '',
      unverified: false,
      checkedAt: checked // 사이버검사소에서 조회한 날
    };
  }
  if (!reg) return null;

  // 기록이 덮는 가장 늦은 회차. 기록이 없으면 0회차(아직 한 번도 안 받음).
  let covered = 0;
  let last = '';
  for (const d of done) {
    for (let round = 1; round < 200; round += 1) {
      const gap = dayNo(d) - dayNo(dueOf(round));
      if (gap < -halfCycle) break; // 이 회차보다 한참 앞선 기록
      if (Math.abs(gap) <= halfCycle) {
        if (round >= covered) { covered = round; last = d; }
        break;
      }
    }
  }

  // 검사 기록이 한 건도 없는 차는 첫 회차부터 '지남'으로 잡으면 전부 빨갛게 떠서 진짜 급한 차가 묻힌다.
  // 이 경우는 지난 회차를 받았다고 보고 올해 회차(기간이 아직 안 끝난 첫 회차)를 보여 주되,
  // unverified로 표시해 사이트에서 확인하게 한다. 기록이 있는데 다음 회차를 넘긴 차는 그대로 '지남'이다.
  let round = covered + 1;
  let unverified = false;
  if (covered === 0 && addMonths(dueOf(round), R.windowAfterMonths) < todayYmd) {
    while (addMonths(dueOf(round), R.windowAfterMonths) < todayYmd) round += 1;
    unverified = true;
  }
  const date = dueOf(round);
  const windowStart = startOf(round);
  const windowEnd = addMonths(date, R.windowAfterMonths);
  const dday = ddayOf(date, todayYmd);

  // 기간이 이미 지났는데 그 뒤 회차의 기간도 지나 있으면, 기록이 몇 번 빠졌는지 함께 알린다
  let missed = 0;
  while (addMonths(dueOf(round + missed + 1), R.windowAfterMonths) < todayYmd) missed += 1;

  return {
    date,
    dday,
    status: statusOf(dday, windowEnd < todayYmd),
    windowStart,
    windowEnd,
    round, // 몇 번째 검사인지 (1 = 등록 2년 뒤 첫 검사)
    missed, // 이 회차 뒤로도 기간이 지나 버린 회차 수
    lastDone: last || '',
    unverified // 검사 기록이 없어 지난 회차는 받은 것으로 본 경우. 사이트·영수증으로 확인이 필요하다
  };
};

/**
 * 연간 약정 주행거리로 정한 정기점검 주기(개월).
 * @param {number} [annualKm]
 * @returns {number}
 */
export const maintenanceIntervalMonths = (annualKm) => {
  const M = MAINTENANCE_RULE;
  const km = Number(annualKm) > 0 ? Number(annualKm) : M.defaultAnnualKm;
  const months = M.everyKm / (km / 12);
  return Math.min(M.maxMonths, Math.max(M.minMonths, Math.round(months * 10) / 10));
};

/**
 * 기록에 적힌 주행거리로 실제 월 주행거리를 어림한다.
 *
 * 주행거리가 적힌 기록이 두 건 이상이고 날짜가 30일 넘게 떨어져 있어야 센다.
 * 날짜가 너무 붙어 있으면 하루 이틀 차이로 월 주행이 수만 km로 튄다.
 *
 * @returns {{kmPerMonth: number, lastYmd: string, lastKm: number}|null}
 */
export const estimateMonthlyKm = (records, sinceYmd = '') => {
  const all = mileageReadings(records);
  const pick = (rs) => {
    if (rs.length < 2) return null;
    const first = rs[0];
    const last = rs[rs.length - 1];
    const days = dayNo(last.ymd) - dayNo(first.ymd);
    if (days < 30 || last.km <= first.km) return null;
    return {
      kmPerMonth: Math.round(((last.km - first.km) / days) * 30.44),
      firstYmd: first.ymd, firstKm: first.km, lastYmd: last.ymd, lastKm: last.km, count: rs.length
    };
  };
  // 이번 계약(인도일 뒤) 기록으로 셀 수 있으면 그것을 쓴다. 예전 계약 때와 타는 사람이 달라 속도가 다르다.
  const since = sinceYmd ? pick(all.filter((r) => r.ymd >= sinceYmd)) : null;
  if (since) return { ...since, scope: '계약 중' };
  const whole = pick(all);
  return whole ? { ...whole, scope: '전체 기록' } : null;
};

const kmOf = (r) => Number(r?.mileageOut || r?.mileage) || 0;

/**
 * 정기점검·자동차검사·사고수리·고장수리 등 끝난 기록에 적힌 계기판 주행거리를 날짜순으로.
 * 앞선 날과 같은 숫자는 옮겨 적은 값이라 빼고(101하5040, 2026-11-17),
 * 앞 기록보다 작은 숫자도 계기판이 줄 수 없으니 뺀다.
 * @returns {{ymd: string, km: number, kind: string}[]}
 */
export const mileageReadings = (records) => {
  const raw = (records || [])
    .filter((r) => kmOf(r) > 0 && kstYmd(r.date) && (!r.status || r.status === '완료'))
    .map((r) => ({ ymd: kstYmd(r.date), km: kmOf(r), kind: r.kind || '' }))
    .sort((a, b) => (a.ymd < b.ymd ? -1 : a.ymd > b.ymd ? 1 : a.km - b.km));
  const seen = new Set();
  const out = [];
  for (const x of raw) {
    if (seen.has(x.km)) continue;
    seen.add(x.km);
    if (out.length && x.km < out[out.length - 1].km) continue;
    out.push(x);
  }
  return out;
};

// 계약 대비 주행 판정 기준: 계약 끝 예상 주행이 약정 총량의 이 비율 밑이면 '짧음', 넘으면 '김'
export const USAGE_RULE = Object.freeze({ shortBelow: 0.9, longAbove: 1.1 });

/**
 * 계약 기간 대비 주행 분석. 기록의 주행거리로 월 주행을 구해 약정과 견준다.
 *
 * - 연 환산: 이번 계약 기록(없으면 전체 기록)으로 구한 월 주행 × 12. 계기판 숫자 ÷ 인도 뒤 개월로 나누면
 *   중고로 다시 내보낸 차(101하5040, 인도 때 이미 13만 km)가 약정의 10배로 나와서 쓰지 않는다.
 * - 계약 전체: 약정 총량(연 약정 × 계약 개월 ÷ 12)과 계약 끝날 때 예상 주행(인도 뒤 탄 거리 + 남은 개월 × 월 주행).
 * - 판정: 예상이 약정의 90% 밑이면 '짧음', 110% 넘으면 '김', 그 사이 '적정'.
 *
 * @returns {object|null} 주행거리 기록으로 월 주행을 못 구하면 null
 */
export const mileageUsageOf = ({ records, deliveryDate, contractEnd, annualKm, termMonths, longTerm = true, today = new Date() }) => {
  const delivered = kstYmd(deliveryDate);
  const pace = estimateMonthlyKm(records, delivered);
  if (!pace) return null;
  const contractKm = Number(annualKm) > 0 ? Number(annualKm) : null;
  const annualizedKm = pace.kmPerMonth * 12;
  const ratio = contractKm ? annualizedKm / contractKm : null;

  // 인도일 계기판: 기록이 있으면 그 사이를 월 주행으로 거꾸로 짐작한다
  const startKm = delivered
    ? Math.max(0, Math.round(pace.firstKm - (pace.kmPerMonth * (dayNo(pace.firstYmd) - dayNo(delivered))) / 30.44))
    : null;
  const drivenKm = startKm !== null ? Math.max(0, pace.lastKm - startKm) : null;
  const end = kstYmd(contractEnd);
  const allowedKm = contractKm && Number(termMonths) > 0 ? Math.round((contractKm * Number(termMonths)) / 12) : null;
  let projectedKm = null;
  if (drivenKm !== null && end) {
    const daysLeft = Math.max(0, dayNo(end) - dayNo(pace.lastYmd));
    projectedKm = Math.round(drivenKm + (pace.kmPerMonth * daysLeft) / 30.44);
  }
  const projectedRatio = projectedKm !== null && allowedKm ? projectedKm / allowedKm : ratio;
  // 단기렌트·사고대차는 하루·주 단위 약정이라 연 약정과 견주지 않는다. 월 주행만 보여 준다.
  let verdict = null;
  if (longTerm && projectedRatio) verdict = projectedRatio < USAGE_RULE.shortBelow ? '짧음' : projectedRatio > USAGE_RULE.longAbove ? '김' : '적정';

  return {
    kmPerMonth: pace.kmPerMonth,
    scope: pace.scope, // '계약 중' | '전체 기록'
    from: { ymd: pace.firstYmd, km: pace.firstKm },
    to: { ymd: pace.lastYmd, km: pace.lastKm },
    readings: pace.count,
    // 기록 3건 이상, 90일 넘게 떨어져 있어야 믿을 만하다고 본다. 아니면 화면에 '기록 적음'으로 참고만
    reliable: pace.count >= 3 && dayNo(pace.lastYmd) - dayNo(pace.firstYmd) >= 90,
    contractKm,
    annualizedKm,
    ratio: ratio ? Math.round(ratio * 100) : null,
    startKm,
    drivenKm,
    allowedKm: longTerm ? allowedKm : null,
    projectedKm: longTerm ? projectedKm : null,
    projectedRatio: longTerm && projectedRatio ? Math.round(projectedRatio * 100) : null,
    diffKm: longTerm && projectedKm !== null && allowedKm ? projectedKm - allowedKm : null,
    contractEnd: end || null,
    verdict,
    checkedAt: kstYmd(today)
  };
};

/**
 * 지난 정기점검 날의 주행거리. 같은 날 기록이 여럿이면 그날 가장 큰 값을 쓴다.
 * 그보다 앞선 날 기록에 똑같은 숫자가 있으면 예전 값을 옮겨 적은 것이라 믿지 않는다(null).
 * @returns {number|null}
 */
const lastCheckKm = (lastCheck, records) => {
  if (!lastCheck) return null;
  const day = kstYmd(lastCheck.date);
  const kms = (records || [])
    .filter((r) => r.kind === '정기점검' && kstYmd(r.date) === day && kmOf(r) > 0)
    .map((r) => kmOf(r))
    .filter((km) => !(records || []).some((o) => Number(o.mileage) === km && kstYmd(o.date) && kstYmd(o.date) < day));
  return kms.length ? Math.max(...kms) : null;
};

/**
 * 다음 정기점검. 일반정비 '가입' 차량만 계산하고, 아니면 null.
 *
 * 기준일은 마지막 정기점검 기록, 없으면 인도일 → 렌트료 게시일 → 최초등록일 순.
 * 거기에 약정 주행거리로 정한 주기를 더한다.
 *
 * 주행거리가 적힌 기록이 두 건 이상이면 실제 주행 속도로 1만 km가 차는 날을 쓴다(약정보다 이르든 늦든).
 * 많이 타는 차는 일찍 부르고, 덜 타는 차는 연락을 줄인다. 다만 지난 점검에서 12개월은 넘기지 않는다.
 * 주행거리 기록이 모자라면 약정 주기 그대로다.
 *
 * @param {object} vehicle maintenance.generalMaintenance, maintenance.mileage, 각종 날짜
 * @param {object[]} records 이 차의 정비·검사 기록 ({kind, date, mileage})
 * @param {Date|string} [today]
 * @returns {object|null} {date, dday, status, intervalMonths, basis, baseDate, kmPerMonth}
 */
export const nextMaintenance = (vehicle, records, today = new Date()) => {
  if (vehicle?.maintenance?.generalMaintenance !== '가입') return null;
  const M = MAINTENANCE_RULE;

  const checks = (records || []).filter((r) => r.kind === '정기점검' && kstYmd(r.date))
    .sort((a, b) => (kstYmd(a.date) < kstYmd(b.date) ? -1 : 1));
  const lastCheck = checks[checks.length - 1];
  const [baseLabel, baseDate] = lastCheck
    ? ['지난 점검', kstYmd(lastCheck.date)]
    : [['인도일', vehicle.deliveryDate], ['렌트료 게시일', vehicle.rentBillingDate], ['최초등록일', vehicle.registrationDate]]
      .map(([label, d]) => [label, kstYmd(d)])
      .find(([, d]) => d) || ['', ''];
  if (!baseDate) return null;

  const annualKm = Number(vehicle.maintenance?.mileage) > 0 ? Number(vehicle.maintenance.mileage) : null;
  const intervalMonths = maintenanceIntervalMonths(annualKm);
  let date = addMonths(baseDate, intervalMonths);
  let basis = `${baseLabel} + 약정 ${((annualKm || M.defaultAnnualKm) / 10000)}만km/년 → ${intervalMonths}개월${annualKm ? '' : ' (약정 미기재, 2만km 가정)'}`;

  // 정기점검·자동차검사·사고수리·고장수리 때 적은 주행거리로 실제 월 주행을 구한다(대표님 2026-11-17).
  // 이번 계약(인도일 뒤) 기록을 먼저 쓴다.
  const pace = estimateMonthlyKm(records, kstYmd(vehicle.deliveryDate));
  let kmDate = '';
  let baseKm = null;
  let baseKmEstimated = false;
  let nextKm = null;
  if (pace && pace.kmPerMonth > 0) {
    // 기준일의 주행거리: 지난 점검에 적혀 있으면 그 값, 없으면 실제 주행 속도로 거꾸로 짐작한다.
    // 앞선 다른 날 기록과 같은 숫자는 옮겨 적은 값으로 보고 쓰지 않는다
    // (101하5040: 6/10·7/20·9/15 모두 143,242km라 9/15 점검이 10/27에 벌써 '지남'으로 나왔다, 2026-11-17).
    const written = lastCheckKm(lastCheck, records);
    baseKmEstimated = written === null;
    baseKm = Math.max(0, Math.round(written ?? pace.lastKm - (pace.kmPerMonth * (dayNo(pace.lastYmd) - dayNo(baseDate))) / 30.44));
    nextKm = baseKm + M.everyKm;
    const remainKm = nextKm - pace.lastKm;
    kmDate = addDays(pace.lastYmd, Math.round((remainKm / pace.kmPerMonth) * 30.44));
    // 주행거리 기록이 있으면 약정과 상관없이 1만 km가 차는 날로 부른다. 덜 타는 차는 늦게, 많이 타는 차는 일찍.
    // 고객이 점검 전화를 번거로워해서 필요할 때만 연락한다(대표님 2026-11-30).
    // 덜 타도 엔진오일은 해가 지나면 낡으니 지난 점검에서 최대 12개월(maxMonths)을 넘기지 않는다.
    const capDate = addMonths(baseDate, M.maxMonths);
    const capped = kmDate > capDate;
    const contractDate = date;
    date = capped ? capDate : kmDate;
    basis = `${baseLabel} ${baseDate} ${baseKm.toLocaleString()}km${baseKmEstimated ? '(추정)' : ''} + 1만km = ${nextKm.toLocaleString()}km, `
      + `실제 주행 월 ${pace.kmPerMonth.toLocaleString()}km(${pace.scope} ${pace.firstYmd}~${pace.lastYmd})로 도달 예상 ${kmDate}`
      + `${capped ? ` → 최대 ${M.maxMonths}개월로 ${capDate}` : ''} (약정 기준이면 ${contractDate})`;
  }

  const dday = ddayOf(date, today);
  return {
    date,
    dday,
    status: statusOf(dday, dday < 0),
    intervalMonths,
    basis,
    baseDate,
    kmPerMonth: pace?.kmPerMonth || null,
    baseKm, // 지난 점검(없으면 인도일) 때 주행거리
    baseKmEstimated, // 기록에 없어 월 주행으로 짐작한 값
    nextKm, // 다음 점검 주행거리
    kmDate: kmDate || null, // 실제 주행으로 본 날(약정 기준과 다를 수 있다)
    lastDone: lastCheck ? kstYmd(lastCheck.date) : ''
  };
};

/**
 * 렌터카(자동차대여사업용 승용차) 차령.
 *
 * 여객자동차 운수사업법 시행령 별표 2: 경형·소형·중형 5년, 대형 8년.
 * 규모는 자동차관리법 시행규칙 별표 1로 정한다. 배기량 2,000cc 이상이 대형이고 그 아래는 모두 5년이다.
 * 전기차는 배기량이 없어 크기로 정하는데, 대형은 길이·너비·높이가 모두 소형을 넘어야 해서(높이 2m) 승용 전기차는 중형 이하로 본다.
 *
 * 차령 연장: 차령이 끝나기 전 2개월 안에 검사(대여 승용차는 정기검사로 갈음)를 받으면서 함께 신청한다.
 * 검사를 받았다고 연장까지 한 것은 아니다(2026-11-17 대표님: E350 125호2370은 검사만 받고 연장은 안 함).
 * 그래서 자동차검사 기록에 '차령 연장 신청함'(carAgeExtended)이 체크된 것만 연장으로 센다.
 * 사이버검사소 유효기간이나 검사 기록만 있으면 inspectedInWindow로 알려만 준다.
 * 연장은 1년씩, 모두 합쳐 2년을 넘을 수 없다. 연장 기간에는 1년마다 다시 검사를 받는다.
 * 환경친화적자동차는 시·도 조례로 2년을 더 주는 곳이 있어 따로 확인한다.
 */
export const CAR_AGE_RULE = Object.freeze({
  largeCc: 2000, // 이 배기량 이상이 대형
  baseYears: 5, // 경형·소형·중형
  largeYears: 8, // 대형
  maxExtendYears: 2, // 연장 한도
  applyBeforeMonths: 2, // 만료 2개월 전부터 검사·연장 신청
  noticeDays: 183 // 이 안으로 들어오면 미리 알린다(6개월)
});

const sizeClassOf = (vehicle) => {
  const cc = Number(vehicle?.cc) || 0;
  // 전기차의 cc 칸에는 모터 출력(kW)이 들어 있기도 해서 배기량으로 보지 않는다
  if (/전기|수소/.test(vehicle?.fuelType || '') || !cc) return { size: '중형 이하(전기·배기량 없음)', large: false, byCc: false };
  if (cc >= CAR_AGE_RULE.largeCc) return { size: '대형', large: true, byCc: true };
  return { size: cc < 1000 ? '경형' : cc < 1600 ? '소형' : '중형', large: false, byCc: true };
};

/**
 * @param {object} vehicle registrationDate, cc, fuelType, inspectionValidity
 * @param {object[]} records 끝난 정비·검사 기록. carAgeExtended가 체크된 자동차검사로 연장을 센다.
 * @returns {object|null} {size, years, expiry, limit, maxLimit, applyStart, dday, level, extendedOn} 등록일이 없으면 null
 *   level: 'end' 연장 한도까지 지남 · 'expired' 차령(연장분 포함) 지남 · 'confirm' 지났지만 검사 흔적이 있어 연장 여부 확인 필요 · 'apply' 연장 신청 기간 · 'last' 더 연장 못 함(만료 2개월 이내) · 'soon' 6개월 이내
 */
export const carAgeOf = (vehicle, records, today = new Date()) => {
  const reg = kstYmd(vehicle?.registrationDate);
  if (!reg) return null;
  const R = CAR_AGE_RULE;
  const { size, large, byCc } = sizeClassOf(vehicle);
  const years = large ? R.largeYears : R.baseYears;
  const expiry = addDays(addMonths(reg, years * 12), -1);
  const maxLimit = addDays(addMonths(reg, (years + R.maxExtendYears) * 12), -1);
  const extended = (records || []).filter((r) => r.kind === '자동차검사' && r.carAgeExtended)
    .map((r) => kstYmd(r.date)).filter(Boolean).sort();
  let limit = expiry;
  const extendedOn = [];
  for (const d of extended) {
    if (limit >= maxLimit) break;
    const next = addMonths(limit, 12);
    limit = next > maxLimit ? maxLimit : next;
    extendedOn.push(d);
  }
  const applyStart = addMonths(limit, -R.applyBeforeMonths);
  // 연장 신청 기간 안(또는 뒤)에 검사는 받았는데 연장 표시가 없는 경우. 사이버검사소 유효기간 시작일도 검사 받은 흔적으로 본다.
  const inspected = [...sortedDates(records, '자동차검사'), kstYmd(vehicle?.inspectionValidity?.from)].filter(Boolean).sort();
  const inspectedInWindow = limit < maxLimit ? inspected.find((d) => d >= applyStart) || '' : '';
  const todayYmd = kstYmd(today);
  const dday = ddayOf(limit, todayYmd);

  let level = null;
  if (maxLimit < todayYmd) level = 'end';
  // 차령은 지났는데 기간 안에 검사 받은 흔적이 있으면 연장했을 수도 있다. 지남으로 단정하지 않고 확인을 부탁한다.
  else if (limit < todayYmd) level = inspectedInWindow ? 'confirm' : 'expired';
  else if (applyStart <= todayYmd) level = limit >= maxLimit ? 'last' : 'apply';
  else if (dday <= R.noticeDays) level = 'soon';

  return {
    size,
    byCc,
    cc: Number(vehicle?.cc) || null,
    years,
    expiry,
    limit,
    maxLimit,
    applyStart,
    dday,
    level,
    extendedOn, // 연장으로 본 검사 날짜(1년씩)
    inspectedInWindow // 연장 신청 기간에 검사는 받았는데 연장 표시가 없으면 그 날짜
  };
};

/**
 * AS 일정은 평일에만 잡는다(대표님 2026-10-30). 계산한 날이 주말·공휴일이면 그 전 평일로 당긴다.
 * 뒤로 미루면 검사 기한을 넘길 수 있어 앞으로 당긴다. 원래 날은 movedFrom에 남긴다.
 * 사람이 직접 잡은 일정(예정 기록)은 그 날 진행하는 것이라 옮기지 않는다.
 */
const onWeekday = (plan, today) => {
  if (!plan?.date) return plan;
  const moved = kstYmd(previousBusinessDay(`${plan.date}T00:00:00+09:00`));
  if (!moved || moved === plan.date) return plan;
  return { ...plan, date: moved, movedFrom: plan.date, dday: ddayOf(moved, today) };
};

/**
 * 차 한 대의 계획을 한 번에. 화면과 캘린더 작업이 이것만 부른다.
 * @returns {{inspection: object|null, maintenance: object|null, carAge: object|null, lastRecord: object|null, repairTotal: number}}
 */
export const planVehicle = (vehicle, records, today = new Date()) => {
  // 다음 날짜는 실제로 끝난 기록으로만 센다. '예정'·'입고'·'수리 중'을 받은 것으로 치면 아직 안 받은 검사의 색이 빠진다.
  // 예전 기록에는 status가 없다(모두 끝난 건).
  records = (records || []).filter((r) => !r.status || r.status === '완료');
  const sorted = [...records].sort((a, b) => (kstYmd(a.date) < kstYmd(b.date) ? 1 : -1));
  const last = sorted[0];
  return {
    inspection: onWeekday(nextInspection(vehicle, records, today), today),
    maintenance: onWeekday(nextMaintenance(vehicle, records, today), today),
    carAge: carAgeOf(vehicle, records, today),
    lastRecord: last ? { kind: last.kind, date: kstYmd(last.date), description: last.description || '', amount: last.amount || 0 } : null,
    repairTotal: (records || []).filter((r) => REPAIR_KINDS.includes(r.kind)).reduce((s, r) => s + (Number(r.amount) || 0), 0)
  };
};
