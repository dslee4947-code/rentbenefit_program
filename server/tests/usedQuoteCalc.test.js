import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateUsedQuoteOption, compareUsedQuoteMaintenance, usedOwnCarInsurance, vehicleAgeLimit, monthsLabel } from '../../shared/usedQuoteCalc.js';

// 방기태 변호사님 GLE450 견적(2026-10-26 엑셀 '견적서 보고용'). 수수료·딜러 0%로 낸 견적이다.
const GLE = { usedPrice: 22105860, newCarPrice: 118600000, cc: 3000, commissionRate: 0, dealerRate: 0 };
const near = (actual, expected, tol = 1) => assert.ok(Math.abs(actual - expected) <= tol, `${actual} ≠ ${expected}`);

test('자차 보험비는 신차가격을 천만 원 단위로 올려 요율을 곱한다 (엑셀 E26)', () => {
  near(usedOwnCarInsurance(118600000), 1774041);
});

test('GLE450 12개월·보증금=인수가 1,236만·월 1,143,000 → 엑셀 1안과 같은 원가·이익', () => {
  const r = calculateUsedQuoteOption(
    { termMonths: 12, mileage: 20000, deposit: 12360000, takeoverPrice: 12360000, calcMode: 'manual', monthlyFee: 1143000 },
    GLE
  );
  near(r.fundingPrincipal, 12319901);
  near(r.fundingInterest, 561565);
  near(r.pandanbi, 663176);
  near(r.totalCost, 26076642);
  near(r.profit, -642);
});

test('목표 이익 0으로 24개월 → 월 704,000 (엑셀은 버려 703,000, 손익분기점이 되게 천 원 올림)', () => {
  const r = calculateUsedQuoteOption(
    { termMonths: 24, mileage: 20000, deposit: 12360000, takeoverPrice: 12360000, calcMode: 'auto', targetProfit: 0 },
    GLE
  );
  near(r.totalCost, 29247653);
  assert.equal(r.monthlyFee, 704000);
  // 목표 이익 0이면 손해가 나지 않는다(대표님 2026-12-01)
  assert.ok(r.profit >= 0 && r.profit < 24 * 1000);
  // 목표 이익을 주면 그 이익 이상
  const t = calculateUsedQuoteOption({ termMonths: 24, mileage: 20000, deposit: 12360000, takeoverPrice: 12360000, calcMode: 'auto', targetProfit: 1000000 }, GLE);
  assert.ok(t.profit >= 1000000 && t.profit < 1000000 + 24 * 1000);
});

test('보증금·인수가 없이 60개월 → 엑셀 3안 원가', () => {
  const r = calculateUsedQuoteOption({ termMonths: 60, mileage: 20000, calcMode: 'manual', monthlyFee: 0 }, GLE);
  near(r.totalCost, 41515422);
});

test('수수료 3%(양식 기본값)를 넣으면 원가에 중고차 가격의 3%가 더해진다', () => {
  const base = calculateUsedQuoteOption({ termMonths: 12, deposit: 12360000, takeoverPrice: 12360000, calcMode: 'auto' }, GLE);
  const withFee = calculateUsedQuoteOption({ termMonths: 12, deposit: 12360000, takeoverPrice: 12360000, calcMode: 'auto' }, { ...GLE, commissionRate: 0.03 });
  near(withFee.totalCost - base.totalCost, 663176);
  assert.equal(withFee.monthlyFee, 1199000);
});

test('차령: 2000cc 미만은 등록 후 7년 전날까지, 레이 2021-11-03 등록이면 2026-11-10부터 23개월', () => {
  const a = vehicleAgeLimit({ registrationDate: '2021-11-03', cc: 998 }, '2026-11-10');
  assert.equal(a.years, 7);
  assert.equal(a.lastDay, '2028-11-02');
  assert.equal(a.maxMonths, 23);
  assert.equal(vehicleAgeLimit({ registrationDate: '2021-11-03', cc: 998 }, '2026-11-03').maxMonths, 24);
});

test('차령: 2000cc 이상은 10년, GLE450 2021-11-12 등록·2026-11-13 시작이면 59개월', () => {
  const a = vehicleAgeLimit({ registrationDate: '2021-11-12', cc: 2999 }, '2026-11-13');
  assert.equal(a.years, 10);
  assert.equal(a.lastDay, '2031-11-11');
  assert.equal(a.maxMonths, 59);
});

test('차령: DB 날짜(한국 자정 = UTC 전날 15시)도 한국 날짜로 읽는다', () => {
  const a = vehicleAgeLimit({ registrationDate: new Date('2021-11-02T15:00:00Z'), cc: 998 }, new Date('2026-11-02T15:00:00Z'));
  assert.equal(a.firstRegistered, '2021-11-03');
  assert.equal(a.maxMonths, 24);
});

test('차령: 이미 한도를 지난 차는 0개월, 등록일이 없으면 null', () => {
  assert.equal(vehicleAgeLimit({ registrationDate: '2019-01-01', cc: 1600 }, '2026-11-01').maxMonths, 0);
  assert.equal(vehicleAgeLimit({ cc: 1600 }, '2026-11-01'), null);
});

test('개월 표시', () => {
  assert.equal(monthsLabel(47), '3년 11개월');
  assert.equal(monthsLabel(12), '1년');
  assert.equal(monthsLabel(5), '5개월');
});

test('정비 포함 비교: 목표 이익이면 두 렌트료를 각각 계산하고, 직접 입력이면 정비 원가를 개월로 나눠 더한다', () => {
  const base = { termMonths: 24, mileage: 30000, deposit: 12360000, takeoverPrice: 12360000 };
  const on = calculateUsedQuoteOption({ ...base, maintenance: true }, GLE);
  assert.ok(on.inspectionCost > 0 && on.tireCost > 0);

  const auto = compareUsedQuoteMaintenance({ ...base, calcMode: 'auto', targetProfit: 1000000 }, GLE);
  assert.equal(auto.cost, on.inspectionCost + on.tireCost);
  assert.equal(auto.withFee, calculateUsedQuoteOption({ ...base, maintenance: true, calcMode: 'auto', targetProfit: 1000000 }, GLE).monthlyFee);
  assert.equal(auto.withoutFee, calculateUsedQuoteOption({ ...base, maintenance: false, calcMode: 'auto', targetProfit: 1000000 }, GLE).monthlyFee);
  assert.ok(auto.diff > 0);

  const perMonth = Math.ceil(auto.cost / 24 / 1000) * 1000;
  const manualOff = compareUsedQuoteMaintenance({ ...base, calcMode: 'manual', monthlyFee: 1000000, maintenance: false }, GLE);
  assert.deepEqual([manualOff.withoutFee, manualOff.withFee], [1000000, 1000000 + perMonth]);
  const manualOn = compareUsedQuoteMaintenance({ ...base, calcMode: 'manual', monthlyFee: 1000000, maintenance: true }, GLE);
  assert.deepEqual([manualOn.withFee, manualOn.withoutFee], [1000000, 1000000 - perMonth]);
});

test('월 렌트료를 넣으면 목표 이익을 지키는 가장 낮은 인수가를 낸다 (대표님 2026-12-01)', () => {
  const base = { termMonths: 12, mileage: 20000, deposit: 12360000, takeoverPrice: 12360000, calcMode: 'manual', monthlyFee: 1143000 };
  for (const targetProfit of [0, 1000000]) {
    const r = calculateUsedQuoteOption({ ...base, targetProfit }, GLE);
    // 그 인수가를 넣으면 이익이 목표 이상이고, 천 원 덜 받으면 목표 밑이다
    const at = calculateUsedQuoteOption({ ...base, targetProfit, takeoverPrice: r.minTakeoverPrice }, GLE);
    assert.ok(at.profit >= targetProfit, `${at.profit} < ${targetProfit}`);
    assert.ok(at.profit - 1000 < targetProfit);
  }
  // 렌트료만으로 목표를 넘기면 0원
  assert.equal(calculateUsedQuoteOption({ ...base, monthlyFee: 5000000, targetProfit: 0 }, GLE).minTakeoverPrice, 0);
});
