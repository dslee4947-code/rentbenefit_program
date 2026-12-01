/**
 * 미납 고객 안내 메일 계산 점검 (shared/unpaidNotice.js). 숫자는 동춘푸드 2026-12-01 상태를 줄인 것이다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unpaidSummary, suggestStage, buildUnpaidMail, lateInterest, dailyRentOf, twoMonthEpisodes } from '../../shared/unpaidNotice.js';

const at = (d) => new Date(`${d}T03:00:00Z`);
const rounds = [
  { no: 35, dueDate: at('2026-09-25'), monthlyRent: 1367000, prevUnpaid: 2734000, total: 4101000, paidAmount: 1367000, status: '입금완료', issuedAt: at('2026-09-11') },
  { no: 36, dueDate: at('2026-10-25'), monthlyRent: 1367000, prevUnpaid: 2734000, interest: 67410, total: 4168410, paidAmount: 2734000, status: '미납', issuedAt: at('2026-10-28') },
  { no: 37, dueDate: at('2026-11-25'), monthlyRent: 1367000, prevUnpaid: 1367000, interest: 23220, total: 2757220, paidAmount: 0, status: '청구됨', issuedAt: at('2026-11-16') },
  { no: 38, dueDate: at('2026-12-25'), monthlyRent: 1367000, other: 390320, total: 1757320, status: '예정', pastInterestCharge: { amount: 390320 } }
];

test('다음 청구서로 넘어간 미납은 두 번 세지 않는다', () => {
  const s = unpaidSummary(rounds, '2026-12-01');
  assert.deepEqual(s.rounds.map((r) => r.no), [36, 37]);
  assert.equal(s.count, 2);
  // 37회차 남은 돈 2,757,220 + 36회차 이자 중 37회차에 안 넘어간 67,410
  assert.equal(s.outstanding, 2824630);
  assert.equal(s.principal, 2734000);
  assert.equal(s.interest, 90630);
  assert.equal(s.pendingPastInterest, 390320);
  assert.equal(s.lastDue, '2026-11-25');
});

test('결제일이 5일 안 지난 청구됨 회차는 아직 미납으로 세지 않는다', () => {
  const s = unpaidSummary(rounds, '2026-11-28');
  assert.deepEqual(s.rounds.map((r) => r.no), [36]);
});

test('미납 회차가 없으면 목록에 올리지 않는다', () => {
  assert.equal(unpaidSummary(rounds.map((r) => ({ ...r, status: r.no <= 36 ? '입금완료' : r.status })), '2026-12-01'), null);
});

test('추천 단계: 밀린 달 수, 앞 안내 기한이 지나면 다음 단계', () => {
  assert.equal(suggestStage(1, [], '2026-12-01'), 1);
  assert.equal(suggestStage(2, [], '2026-12-01'), 2);
  assert.equal(suggestStage(5, [], '2026-12-01'), 3);
  assert.equal(suggestStage(2, [{ stage: 2, sentAt: '2026-12-01', deadline: '2026-12-02' }], '2026-12-03'), 3);
  assert.equal(suggestStage(2, [{ stage: 2, sentAt: '2026-12-01', deadline: '2026-12-02' }], '2026-12-02'), 2);
});

test('이자·하루 대여료 계산', () => {
  assert.equal(lateInterest(2734000, 20, 7), 10480);
  assert.equal(dailyRentOf(1367000), 44940);
});

test('6개월 안 2회 미납 단계는 이어진 달을 한 번으로 센다', () => {
  const r = [
    { no: 1, dueDate: at('2026-07-25'), monthlyRent: 100, prevUnpaid: 200 },
    { no: 2, dueDate: at('2026-08-25'), monthlyRent: 100, prevUnpaid: 200 },
    { no: 3, dueDate: at('2026-09-25'), monthlyRent: 100, prevUnpaid: 0 },
    { no: 4, dueDate: at('2026-10-25'), monthlyRent: 100, prevUnpaid: 200 }
  ];
  assert.equal(twoMonthEpisodes(r, '2026-12-01'), 2);
});

test('단계별 메일: 금액 합계와 핵심 문구', () => {
  const s = unpaidSummary(rounds, '2026-12-01');
  const base = { customerName: '㈜동춘푸드', contactName: '송정근 대표', carText: '125호8668(E250 EX)', contractNo: '23090033', rounds: s.rounds,
    principal: s.principal, interest: s.interest, pastInterest: s.pendingPastInterest, rate: 20, monthlyRent: 1367000, today: '2026-12-01' };
  const m1 = buildUnpaidMail(1, { ...base, deadline: '2026-12-08' });
  assert.equal(m1.total, 3214950);
  assert.match(m1.subject, /미납 안내 \(125호8668\)/);
  assert.match(m1.body, /2026년 12월 8일\(화\)까지/);
  const m2 = buildUnpaidMail(2, { ...base, deadline: '2026-12-02', extraInterest: 10480, interestUntil: '2026-12-02' });
  assert.equal(m2.total, 3225430);
  assert.match(m2.body, /별도 통보 없이 계약을 해지/);
  const m3 = buildUnpaidMail(3, { ...base, returnBy: '2026-12-05', finalNoticeDate: '2026-12-01', finalDeadline: '2026-12-02' });
  assert.match(m3.subject, /계약 해지 및 차량 회수 통보/);
  assert.match(m3.body, /하루 44,940원/);
  assert.match(m3.body, /내용증명/);
});
