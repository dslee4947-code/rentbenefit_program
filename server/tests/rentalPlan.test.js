/**
 * 회차별 계획(에이치와이파트너즈: 해마다 다른 차 11개월 + 쉬는 달)과 단기 계약서 대여기간 점검.
 *
 *   cd server && npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { planFor, plannedRound, rentalPeriodOf } from '../utils/rentalAgreement.js';

const PLAN = [
  { fromNo: 13, toNo: 23, monthlyRent: 1070000, plateNo: '142호9185', carModel: '그랜저(H) 1.6T 프리미엄', agreement: true },
  { fromNo: 24, toNo: 24, monthlyRent: 0, note: '쉬는 달' },
  { fromNo: 25, toNo: 35, monthlyRent: 785000, plateNo: '142호9512', carModel: 'K5 하이브리드 프레스티지', agreement: true }
];

test('구간을 회차 번호로 찾는다', () => {
  assert.equal(planFor(PLAN, 23).plateNo, '142호9185');
  assert.equal(planFor(PLAN, 25).plateNo, '142호9512');
  assert.equal(planFor(PLAN, 50), null);
});

test('대여기간은 출금월 25일부터 다음 달 24일까지 (한국 날짜)', () => {
  // 말일 출금은 UTC로 전날 15시일 수도 있다
  assert.deepEqual(rentalPeriodOf('2026-12-31T03:00:00Z'), { from: '2026-12-25', to: '2027-01-24' });
  assert.deepEqual(rentalPeriodOf('2027-01-30T15:00:00Z'), { from: '2027-01-25', to: '2027-02-24' });
});

test('계획 회차는 렌트료·차·계약서 여부를 채운다', () => {
  const r = plannedRound(PLAN, 22, '2026-12-31T03:00:00Z');
  assert.equal(r.monthlyRent, 1070000);
  assert.equal(r.rest, false);
  assert.deepEqual(r.rentalCar, { plateNo: '142호9185', carModel: '그랜저(H) 1.6T 프리미엄', from: '2026-12-25', to: '2027-01-24', agreement: true });
});

test('렌트료 0원 구간은 쉬는 달이고 차·계약서가 없다', () => {
  const r = plannedRound(PLAN, 24, '2027-02-28T03:00:00Z');
  assert.equal(r.monthlyRent, 0);
  assert.equal(r.rest, true);
  assert.equal(r.rentalCar, undefined);
  assert.equal(r.note, '쉬는 달');
});

test('계획이 없는 계약은 그대로 둔다', () => {
  assert.equal(plannedRound(undefined, 5, new Date()), null);
  assert.equal(plannedRound([], 5, new Date()), null);
});
