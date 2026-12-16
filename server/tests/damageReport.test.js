import test from 'node:test';
import assert from 'node:assert/strict';
import { damageAmountText, damageLacking, damageMarks, damagePhotoPages, damageReportText, defaultDamageBasis } from '../../client/src/utils/damageReport.js';

const D = (n, over = {}) => ({ pos: '앞_운전석', part: '앞 범퍼', state: '긁힘', photos: Array.from({ length: n }, (_, i) => ({ id: i })), ...over });

test('금액을 비우면 0원이 아니라 견적 확인 후 안내로 적는다', () => {
  assert.equal(damageAmountText(''), '수리 견적 확인 후 안내');
  assert.equal(damageAmountText('500,000'), '500,000원');
});

test('고객부담금은 사고 1건당으로 적고, 계약에 없으면 금액을 지어내지 않는다', () => {
  assert.match(defaultDamageBasis('50만원').join(), /사고 1건당 50만원/);
  assert.doesNotMatch(defaultDamageBasis('').join(), /만원|약관/);
});

test('사진은 부위마다 두 장씩, 한 쪽에 세 줄', () => {
  const pages = damagePhotoPages([D(3), D(1), D(2)]);
  assert.deepEqual(pages.map((p) => p.length), [3, 1]);
  assert.deepEqual(pages[0].map((r) => [r.no, r.photos.length, r.continued]), [[1, 2, false], [1, 1, true], [2, 1, false]]);
  assert.deepEqual(damagePhotoPages([D(0)]), []);
});

test('같은 자리 번호는 겹치지 않고, 실내는 그림에 찍지 않는다', () => {
  const m = damageMarks([D(0), D(0), D(0, { pos: '기타' })]);
  assert.equal(m.length, 2);
  assert.ok(Math.abs(m[0].y - m[1].y) >= 38);
});

test('빠진 칸을 모두 알려 준다', () => {
  assert.deepEqual(damageLacking({ party: '', plateNo: '1', returnDate: '', damages: [D(0, { state: '' })] }), ['임차인명', '실제 반납일', '1번 손상 상태', '1번 사진']);
  assert.deepEqual(damageLacking({ party: '가', plateNo: '1', returnDate: '2026-12-16', damages: [D(1)] }), []);
});

test('안내 글에 부위와 금액이 들어가고, 문자에는 첨부 얘기가 없다', () => {
  const doc = { party: '가', plateNo: '142호0000', returnDate: '2026-12-16', damages: [D(1), D(1, { part: '뒤 범퍼' })], amount: '' };
  assert.match(damageReportText(doc), /손상 2곳[\s\S]*손상 2: 뒤 범퍼[\s\S]*견적 확인 후[\s\S]*첨부/);
  assert.doesNotMatch(damageReportText(doc, false), /첨부/);
});
