import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareMaturity, remainingRoundsOf, maturityTable, SUCCESSION_FEE } from '../../shared/maturityCompare.js';

// 청담건설 101호2198 (2026-11-09): 35회 입금완료, 36회 예정 377,550원(렌트료 376,700 + 통행료 850), 인수가 2,506,900, 보증금 0
const CHEONGDAM = [
  { no: 35, status: '입금완료', total: 376700, paidAmount: 376700 },
  { no: 36, status: '예정', total: 377550, fine: 850, paidAmount: 0 }
];

test('만기 비교: 청담건설 인수는 어제 안내문 합계 2,884,450원, 제3자면 승계 수수료 33만원이 붙는다', () => {
  const m = compareMaturity({ rounds: CHEONGDAM, deposit: 0, takeoverPrice: 2506900 });
  assert.equal(m.remainingSum, 377550);
  assert.equal(m.takeover.settle, 2884450);
  const third = compareMaturity({ rounds: CHEONGDAM, deposit: 0, takeoverPrice: 2506900, thirdParty: true });
  assert.equal(third.takeover.fee, SUCCESSION_FEE);
  assert.equal(third.takeover.settle, 3214450);
});

test('만기 비교: 인수가에서 보증금을 빼고, 반납은 보증금에서 남은 회차·수리비를 빼 돌려드린다', () => {
  const m = compareMaturity({ rounds: CHEONGDAM, deposit: 3000000, takeoverPrice: 2506900, repairEstimate: 200000 });
  assert.equal(m.takeover.pay, -493100);
  assert.equal(m.takeover.settle, 377550 - 493100);
  assert.equal(m.return.depositBack, 2800000);
  assert.equal(m.return.settle, 377550 - 2800000);
  assert.equal(m.extension.settle, 377550);
});

test('남은 회차: 다음 청구서로 넘긴 앞 회차 미납은 두 번 세지 않는다', () => {
  const rounds = [
    { no: 35, status: '미납', total: 376700, paidAmount: 0 },
    { no: 36, status: '청구됨', total: 376700 + 376700 + 5000, prevUnpaid: 376700, paidAmount: 0 }
  ];
  const r = remainingRoundsOf(rounds);
  assert.deepEqual(r.map((x) => x.amount), [376700, 381700]);
});

test('만기 비교: 회차표가 만기 전에 끝나 있으면 빠진 결제일을 월 렌트료로 채운다', () => {
  // 다성테크 125호5288: 11회 2026-11-25가 마지막, 만기 2026-12-02 → 다음 결제일 12-25는 만기 뒤라 빠진 회차 없음
  const ds = [{ no: 10, status: '입금완료', total: 1208000, paidAmount: 1208000, dueDate: '2026-10-25' }, { no: 11, status: '청구됨', total: 1208000, dueDate: '2026-11-25' }];
  const ok = compareMaturity({ rounds: ds, contractEnd: '2026-12-02', monthlyRent: 1208000 });
  assert.equal(ok.missingCount, 0);
  assert.equal(ok.lastNo, 11);
  assert.equal(ok.remainingSum, 1208000);
  // 회차표가 10회에서 멈췄다면 11회(11-25)를 채운다
  const cut = compareMaturity({ rounds: ds.slice(0, 1), contractEnd: '2026-12-02', monthlyRent: 1208000 });
  assert.equal(cut.missingCount, 1);
  assert.deepEqual(cut.remaining.map((r) => [r.no, r.dueDate, r.missing]), [[11, '2026-11-25', true]]);
  // DB 날짜(한국 자정 = UTC 전날 15시)도 한국 날짜로 센다
  const db = compareMaturity({ rounds: [{ no: 10, status: '입금완료', dueDate: new Date('2026-10-24T15:00:00Z') }], contractEnd: new Date('2026-12-01T15:00:00Z'), monthlyRent: 1000 });
  assert.equal(db.remaining[0].dueDate, '2026-11-25');
});

test('비교표: 한 칸에 한 내용, 다성테크는 1안 24개월 월 268,000원 · 인수 금액 0원 · 보증금 반환 27,389,000원', () => {
  const ds = [{ no: 10, status: '입금완료', total: 1208000, paidAmount: 1208000, dueDate: '2026-10-25' }, { no: 11, status: '청구됨', total: 1208000, dueDate: '2026-11-25' }];
  const m = compareMaturity({ rounds: ds, contractEnd: '2026-12-02', monthlyRent: 1208000, deposit: 27389000, takeoverPrice: 27389000 });
  const { cols, rows } = maturityTable({ m, ext: [{ months: 24, monthlyFee: 268000, takeoverPrice: 17389000, deposit: 17389000, advancePayment: 10000000, maintenance: false, endDate: '2028-12-01' }], startDate: '2026-12-02' });
  assert.deepEqual(cols.map((c) => c.title), ['1안 계약 연장', '2안 인수', '3안 반납']);
  const cell = (label) => rows.find((r) => r.label === label).cells;
  assert.deepEqual(cell('방법'), ['24개월 연장', '인수', '반납']);
  assert.deepEqual(cell('월 렌트료'), ['268,000원', '없음', '없음']);
  assert.deepEqual(cell('마지막 렌트료'), ['1,208,000원', '1,208,000원', '1,208,000원']);
  assert.deepEqual(cell('인수 금액'), ['없음', '0원', '없음']);
  // 1안: 기존 보증금 27,389,000원을 보증금 17,389,000원 + 선수금 10,000,000원으로 나눈다(2026-11-18)
  assert.deepEqual(cell('보증금'), ['17,389,000원', '27,389,000원', '27,389,000원']);
  assert.deepEqual(cell('선수금'), ['10,000,000원', '없음', '없음']);
  assert.deepEqual(rows.find((r) => r.label === '선수금').notes, ['기존 보증금에서 전환 · 렌트료 차감', '', '']);
  assert.deepEqual(rows.slice(2, 6).map((r) => r.label), ['보증금', '선수금', '인수가', '월 렌트료']);
  assert.deepEqual(cell('인수가'), ['17,389,000원', '27,389,000원', '없음']);
  assert.deepEqual(rows.find((r) => r.label === '인수가').notes, ['연장 만기 때', '', '']);
  assert.equal(rows.some((r) => r.cells.some((v) => /[()]/.test(v))), false);
  assert.deepEqual(rows.find((r) => r.label === '보증금').notes, ['기존 보증금 27,389,000원 중', '인수가와 상계', '반납 후 반환']);
  assert.deepEqual(cell('보증금 반환'), ['없음', '없음', '27,389,000원']);
  assert.equal(rows.some((r) => r.label === '승계 수수료'), false);
  assert.equal(rows.some((r) => r.label === '수리비'), false);
  assert.equal(rows.some((r) => r.label === '인수 시 취득세'), false);
  // 차 정보를 주면 취득세 줄: 연장 안은 연장이 끝나는 2028년, 인수는 2026년 기준
  const withTax = maturityTable({ m, ext: [{ months: 24, monthlyFee: 268000, takeoverPrice: 17389000, deposit: 17389000, advancePayment: 10000000, maintenance: false, endDate: '2028-12-01' }], startDate: '2026-12-02',
    tax: { registrationDate: '2022-12-01', model: 'G80 2.5T AWD', cc: 2497, newCarPrice: 64000000, contractEnd: '2026-12-02' } });
  const taxRow = withTax.rows.find((r) => r.label === '인수 시 취득세');
  // 1안 연장은 당장 내는 돈이 아니라 취득세를 빼고, 2안 인수만 계산한다(2026-11-18)
  assert.deepEqual(taxRow.cells, ['없음', '1,917,230원', '없음']);
  assert.deepEqual(taxRow.notes, ['', '2026년 4년차 과표율 43.7%\n인수가 과표 27,389,000원', '']);
  // 결론 줄: 1안 연장 월 렌트료 · 2안 인수 금액 + 취득세 · 3안 0원
  const total = withTax.rows.find((r) => r.label === '만기 시 청구 비용');
  assert.equal(total.section, 'total');
  assert.deepEqual(total.cells, ['268,000원', '1,917,230원', '0원']);
  assert.deepEqual(total.notes, ['월 렌트료 · 24개월', '인수 금액 0원 + 취득세 1,917,230원', '보증금 27,389,000원 반환']);
  assert.equal(total.labelNote, '마지막 렌트료 별도');
  // 법인 인수는 보험료 약 120만원을 더한다(2026-11-18)
  const withIns = maturityTable({ m, ext: [], startDate: '2026-12-02', insurance: 1200000,
    tax: { registrationDate: '2022-12-01', model: 'G80 2.5T AWD', cc: 2497, newCarPrice: 64000000, contractEnd: '2026-12-02' } });
  const insTotal = withIns.rows.find((r) => r.label === '만기 시 청구 비용');
  assert.equal(insTotal.cells[1], '3,117,230원');
  assert.equal(insTotal.notes[1], '인수 금액 0원 + 취득세 1,917,230원 + 보험료 약 1,200,000원');
  assert.deepEqual(withIns.rows.find((r) => r.label === '인수 후 보험료').cells, ['없음', '1,200,000원', '없음']);
  // 제3자 인수면 승계 수수료 줄이 생긴다
  const third = maturityTable({ m: compareMaturity({ rounds: ds, contractEnd: '2026-12-02', monthlyRent: 1208000, deposit: 0, takeoverPrice: 2506900, thirdParty: true }), thirdParty: true });
  assert.deepEqual(third.rows.find((r) => r.label === '승계 수수료').cells, ['없음', '330,000원', '없음']);
  assert.deepEqual(third.rows.find((r) => r.label === '방법').cells, ['연장 견적 없음', '제3자 인수', '반납']);
});

test('연장 안 인수가에 "자율 반납"을 적으면 비교표 인수가 칸에 금액 대신 그 글이 찍힌다 (대표님 2026-12-01)', () => {
  const m = compareMaturity({ rounds: CHEONGDAM, deposit: 0, takeoverPrice: 2506900 });
  const { rows } = maturityTable({ m, ext: [{ months: 12, monthlyFee: 300000, takeoverPrice: 0, takeoverText: '자율 반납', deposit: 0, advancePayment: 0, maintenance: false, endDate: '2027-12-01' }], startDate: '2026-12-02' });
  const row = rows.find((r) => r.label === '인수가');
  assert.equal(row.cells[0], '자율 반납');
  assert.equal(row.notes[0], '연장 만기 때');
});

test('갑지에 렌트료 입금이 있으면 회차표가 청구됨이어도 잔여 렌트료에서 뺀다', async () => {
  const { withLedgerPayments } = await import('../../shared/maturityCompare.js');
  const rounds = [
    { no: 59, dueDate: '2026-11-25', status: '청구됨', total: 3980150, paidAmount: 0 },
    { no: 60, dueDate: '2026-12-25', status: '예정', total: 3892150, paidAmount: 0 }
  ];
  const fixed = withLedgerPayments(rounds, [{ no: 59, amount: 3979875, date: '2026-11-30' }]);
  assert.equal(fixed[0].status, '입금완료');
  assert.equal(fixed[0].ledgerPaid, true);
  assert.deepEqual(remainingRoundsOf(fixed).map((r) => r.no), [60]);
  // 일부만 들어왔으면 남은 금액만
  const part = withLedgerPayments(rounds, [{ no: 59, amount: 1000000 }]);
  assert.equal(part[0].status, '청구됨');
  assert.equal(remainingRoundsOf(part)[0].amount, 2980150);
});
