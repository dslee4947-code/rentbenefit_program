import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driverRangeOf, accidentRepairOf } from '../utils/insuranceFacts.js';

test('운전자 범위: 고른 값을 그대로 쓴다', () => {
  assert.equal(driverRangeOf({ driverRange: '누구나', type: 'standard' }), '누구나');
});

test('운전자 범위: 예전 화면이 type에 담아 보낸 값도 살린다', () => {
  assert.equal(driverRangeOf({ type: '임직원' }), '임직원');
});

test('운전자 범위: 보험 프리셋(standard/premium)은 운전자 범위가 아니다', () => {
  assert.equal(driverRangeOf({ type: 'standard' }), '');
  assert.equal(driverRangeOf({ type: 'premium' }), '');
  assert.equal(driverRangeOf(undefined), '');
});

test('사고수리: 고른 값이 먼저다', () => {
  assert.equal(accidentRepairOf({ accidentRepair: '미가입', deductible: 300000 }), '미가입');
});

test('사고수리: 비어 있으면 자기부담금이 있는 차를 가입으로 본다', () => {
  assert.equal(accidentRepairOf({ deductible: 300000 }), '가입');
  assert.equal(accidentRepairOf({}, 500000), '가입');
  assert.equal(accidentRepairOf({ deductible: 0 }), '');
});
