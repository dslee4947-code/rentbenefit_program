/**
 * 같은 차가 차량 DB에 두 번 생기지 않는지 점검.
 *
 * 2026-12-01 125호5280 아반떼: 반납받아 단기로 돌리던 Avante-002를 신규 계약으로 넣어
 * Avante-006이 새로 생겼다. 같은 차대번호·차량번호면 새로 만들지 않고 재렌트로 안내해야 한다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchExistingVehicle, findRepeatInList, assertNewVehicles, vinKey, plateKey, asDuplicateVinError } from '../utils/vehicleIdentity.js';

const avante = { _id: 'a2', code: 'Avante-002', plateNo: '125호5280', vin: 'KMHLM41EEPU454944', carModel: 'Avante 모던', status: '재고' };
const soldG80 = { _id: 'g1', code: 'G80-001', plateNo: '125호5247', vin: 'KMTGB41CDNU154297', carModel: 'G80', status: '거래완료' };

test('차대번호·차량번호는 공백과 대소문자를 무시하고 비교한다', () => {
  assert.equal(vinKey(' kmhlm41 eepu454944 '), 'KMHLM41EEPU454944');
  assert.equal(plateKey('125호 5280'), '125호5280');
});

test('반납받은 아반떼를 신규 계약으로 넣으면 걸린다 (차량번호)', () => {
  const hit = matchExistingVehicle([avante], { plateNo: '125호 5280', vin: '' });
  assert.equal(hit.vehicle.code, 'Avante-002');
  assert.equal(hit.by, 'plate');
});

test('차대번호가 같으면 판 차(거래완료)라도 같은 차다', () => {
  const hit = matchExistingVehicle([soldG80], { vin: 'kmtgb41cdnu154297' });
  assert.equal(hit.by, 'vin');
});

test('판 차의 번호를 다른 차가 받으면 막지 않는다', () => {
  assert.equal(matchExistingVehicle([soldG80], { plateNo: '125호5247', vin: 'NEWVIN000000001' }), null);
});

test('자기 자신을 고칠 때는 걸리지 않는다', () => {
  assert.equal(matchExistingVehicle([avante], { plateNo: '125호5280' }, 'a2'), null);
});

test('차대번호·차량번호가 없으면 비교하지 않는다 (출고 전 계약)', () => {
  assert.equal(matchExistingVehicle([avante], { plateNo: '', vin: '' }), null);
});

test('한 번에 같은 차를 두 번 넣으면 알려 준다', () => {
  assert.equal(findRepeatInList([{ plateNo: '142호9185' }, { plateNo: '142호 9185' }]), '142호9185');
  assert.equal(findRepeatInList([{ plateNo: '142호9185' }, { plateNo: '142호9186' }]), null);
});

test('assertNewVehicles는 이미 있는 차면 409와 그 차를 돌려준다', async () => {
  const fakeVehicle = { find: () => ({ select: () => ({ lean: async () => [avante] }) }) };
  await assert.rejects(
    assertNewVehicles(fakeVehicle, [{ model: '아반떼', plateNo: '125호5280' }]),
    (err) => err.status === 409 && err.code === 'DUPLICATE_VEHICLE' && err.vehicle.code === 'Avante-002' && /재렌트/.test(err.message)
  );
});

test('assertNewVehicles는 새 차면 통과한다', async () => {
  const fakeVehicle = { find: () => ({ select: () => ({ lean: async () => [] }) }) };
  await assertNewVehicles(fakeVehicle, [{ model: 'K5', plateNo: '999호9999', vin: 'NEW' }]);
});

test('DB 차대번호 색인에 걸린 오류는 409 안내로 바꾸고, 다른 오류는 그대로 둔다', () => {
  const dbErr = Object.assign(new Error('E11000 duplicate key error collection: vehicles index: vin_1 dup key'), {
    code: 11000, keyPattern: { vin: 1 }, keyValue: { vin: 'KMHLM41EEPU454944' }
  });
  const out = asDuplicateVinError(dbErr);
  assert.equal(out.status, 409);
  assert.equal(out.code, 'DUPLICATE_VEHICLE');
  assert.match(out.message, /KMHLM41EEPU454944/);

  const codeErr = Object.assign(new Error('E11000 dup key: code'), { code: 11000, keyPattern: { code: 1 } });
  assert.equal(asDuplicateVinError(codeErr), codeErr);
  const other = new Error('boom');
  assert.equal(asDuplicateVinError(other), other);
});

test('차량 모델은 차대번호를 공백 없이 대문자로 저장하고, 빈 값은 비워 둔다', async () => {
  const { default: Vehicle } = await import('../models/Vehicle.js');
  assert.equal(new Vehicle({ vin: ' knapv81gdpk 096710 ' }).vin, 'KNAPV81GDPK096710');
  assert.equal(new Vehicle({ vin: '' }).vin, '');
  assert.equal(new Vehicle({}).vin, undefined);
  const idx = Vehicle.schema.indexes().find(([key]) => key.vin === 1);
  assert.ok(idx?.[1]?.unique, '차대번호 겹침 방지 색인');
});
