import assert from 'node:assert/strict';
import { nextInspection, nextMaintenance, mileageUsageOf, mileageReadings, maintenanceIntervalMonths, addMonths, carAgeOf } from '../utils/vehicleServicePlan.js';

/**
 * 정비·검사 계획 계산(utils/vehicleServicePlan.js)이 정한 규칙대로 나오는지 확인한다.
 * DB를 읽지 않는다. 규칙을 고친 뒤 한 번 돌려 보면 된다.
 *
 *   node scripts/vehicle-service-plan-check.js
 */

const TODAY = '2026-10-07';
const check = (name, fn) => {
  fn();
  console.log(`통과  ${name}`);
};

check('말일 + 1개월은 다음 달 말일', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
});

check('검사: 기록이 없으면 등록 2년 뒤가 첫 검사', () => {
  const r = nextInspection({ registrationDate: '2025-12-03' }, [], TODAY);
  assert.equal(r.date, '2027-12-03');
  assert.equal(r.windowStart, '2027-10-03'); // 검사일 2개월 전
  assert.equal(r.windowEnd, '2028-01-03'); // 검사일 1개월 뒤
  assert.equal(r.status, '예정');
});

check('검사: 받은 기록이 있으면 다음 해로 넘어간다', () => {
  const r = nextInspection({ registrationDate: '2021-11-02' }, [{ kind: '자동차검사', date: '2026-09-17' }], TODAY);
  assert.equal(r.date, '2027-11-02');
  assert.equal(r.round, 5);
});

check('검사: 기간보다 며칠 앞선 납부일도 그 회차로 친다', () => {
  const r = nextInspection({ registrationDate: '2021-12-15' }, [{ kind: '자동차검사', date: '2025-11-09' }], TODAY);
  assert.equal(r.date, '2026-12-15');
});

check('검사: 기간 끝(검사일 + 1개월)이 지나면 지남', () => {
  const r = nextInspection({ registrationDate: '2021-10-24' }, [{ kind: '자동차검사', date: '2024-10-30' }], TODAY);
  assert.equal(r.date, '2025-10-24');
  assert.equal(r.status, '지남');
});

check('검사: 검사일은 지났어도 기간 안이면 30일 이내', () => {
  const r = nextInspection({ registrationDate: '2024-09-20' }, [], TODAY);
  assert.equal(r.date, '2026-09-20');
  assert.equal(r.status, '30일 이내');
});

check('검사: 기록이 한 건도 없으면 지난 회차는 받은 것으로 보고 이번 회차를 확인 필요로 보여 준다', () => {
  const r = nextInspection({ registrationDate: '2021-10-24' }, [], TODAY);
  assert.equal(r.date, '2026-10-24');
  assert.equal(r.unverified, true);
  assert.equal(r.status, '30일 이내');
});

check('점검 주기: 2만km 6개월, 3만km 4개월, 4만km 3개월, 미기재 6개월, 1.5만km 8개월', () => {
  assert.equal(maintenanceIntervalMonths(20000), 6);
  assert.equal(maintenanceIntervalMonths(30000), 4);
  assert.equal(maintenanceIntervalMonths(40000), 3);
  assert.equal(maintenanceIntervalMonths(undefined), 6);
  assert.equal(maintenanceIntervalMonths(15000), 8);
  assert.equal(maintenanceIntervalMonths(200000), 2); // 너무 짧으면 2개월로
});

check('점검: 미가입 차는 계산하지 않는다', () => {
  assert.equal(nextMaintenance({ maintenance: { generalMaintenance: '미가입' }, deliveryDate: '2026-01-01' }, [], TODAY), null);
});

check('점검: 기록이 없으면 인도일 + 주기', () => {
  const r = nextMaintenance({ maintenance: { generalMaintenance: '가입', mileage: 30000 }, deliveryDate: '2026-08-01' }, [], TODAY);
  assert.equal(r.date, '2026-12-01');
  assert.equal(r.status, '예정');
});

check('점검: 실제로 더 많이 타면 주행거리 기준 날짜가 앞선다', () => {
  const v = { maintenance: { generalMaintenance: '가입', mileage: 20000 }, deliveryDate: '2026-01-01' };
  const records = [
    { kind: '정기점검', date: '2026-07-01', mileage: 15000 },
    { kind: '고장수리', date: '2026-09-01', mileage: 20000 } // 두 달에 5천km → 월 2,500km
  ];
  const r = nextMaintenance(v, records, TODAY);
  assert.ok(r.date < addMonths('2026-07-01', 6), `주행거리 기준이 더 일러야 한다: ${r.date}`);
  assert.match(r.basis, /실제 주행/);
});

check('점검: 약정보다 덜 타면 주행거리 기준으로 늦춘다 (연 2만km 약정, 6개월에 7천km)', () => {
  const v = { maintenance: { generalMaintenance: '가입', mileage: 20000 }, deliveryDate: '2026-01-01' };
  const records = [
    { kind: '정기점검', date: '2026-01-01', mileage: 10000 },
    { kind: '정기점검', date: '2026-07-01', mileage: 17000 } // 6개월 7천km → 월 약 1,170km
  ];
  const r = nextMaintenance(v, records, '2026-07-02');
  assert.ok(r.date > addMonths('2026-07-01', 8) && r.date < addMonths('2026-07-01', 9), `약 8.6개월 뒤여야 한다: ${r.date}`);
});

check('점검: 거의 안 타도 지난 점검에서 12개월은 넘기지 않는다', () => {
  const v = { maintenance: { generalMaintenance: '가입', mileage: 40000 }, deliveryDate: '2026-01-01' };
  const records = [
    { kind: '정기점검', date: '2026-01-01', mileage: 10000 },
    { kind: '정기점검', date: '2026-04-01', mileage: 10600 } // 월 200km
  ];
  const r = nextMaintenance(v, records, '2026-04-02');
  assert.equal(r.date, '2027-04-01');
  assert.match(r.basis, /최대 12개월/);
});

check('점검: 지난 점검 주행거리가 앞선 기록을 옮겨 적은 값이면 쓰지 않는다 (101하5040)', () => {
  const v = { maintenance: { generalMaintenance: '가입', mileage: 20000 }, deliveryDate: '2026-03-31' };
  const records = [
    { kind: '정기점검', date: '2023-07-19', mileage: 53509 },
    { kind: '정기점검', date: '2026-06-10', mileage: 143242 },
    { kind: '사고수리', date: '2026-07-20', mileage: 143242 },
    { kind: '정기점검', date: '2026-09-15', mileage: 143242 },
    { kind: '정기점검', date: '2026-09-15' },
    { kind: '고장수리', date: '2026-10-27', mileage: 153233 }
  ];
  const r = nextMaintenance(v, records, '2026-11-17');
  assert.equal(r.lastDone, '2026-09-15');
  assert.ok(r.date > '2026-12-31', `9/15 점검 뒤 1만km는 아직이어야 한다: ${r.date}`);
  assert.notEqual(r.status, '지남');
});

check('주행: 옮겨 적은 숫자와 거꾸로 간 숫자는 읽지 않는다', () => {
  const rs = mileageReadings([
    { kind: '정기점검', date: '2026-06-10', mileage: 143242 },
    { kind: '사고수리', date: '2026-07-20', mileage: 143242 },
    { kind: '고장수리', date: '2026-08-01', mileage: 14300 },
    { kind: '자동차검사', date: '2026-10-27', mileage: 153233 },
    { kind: '정기점검', date: '2026-11-01', mileage: 160000, status: '예정' }
  ]);
  assert.deepEqual(rs.map((r) => r.km), [143242, 153233]);
});

check('주행: 중고로 다시 내보낸 차는 인도 뒤 탄 거리로 약정과 견준다', () => {
  // 인도 때 이미 10만 km, 1년 약정 2만 km, 월 1,000km씩 → 계약 끝 예상 1.2만 km = 짧음
  const records = [
    { kind: '정기점검', date: '2026-01-01', mileage: 100000 },
    { kind: '고장수리', date: '2026-04-01', mileage: 102958 },
    { kind: '자동차검사', date: '2026-07-01', mileage: 105950 }
  ];
  const u = mileageUsageOf({ records, deliveryDate: '2026-01-01', contractEnd: '2026-12-31', annualKm: 20000, termMonths: 12, today: '2026-07-02' });
  assert.ok(Math.abs(u.kmPerMonth - 1000) < 20, String(u.kmPerMonth));
  assert.equal(u.allowedKm, 20000);
  assert.ok(u.projectedKm > 11000 && u.projectedKm < 13000, String(u.projectedKm));
  assert.equal(u.verdict, '짧음');
  assert.equal(u.reliable, true);
  assert.equal(u.scope, '계약 중');
});

check('주행: 약정보다 많이 타면 김, 단기렌트는 판정하지 않는다', () => {
  const records = [
    { kind: '정기점검', date: '2026-01-01', mileage: 10000 },
    { kind: '고장수리', date: '2026-07-01', mileage: 25000 } // 월 2,500km
  ];
  const long = mileageUsageOf({ records, deliveryDate: '2026-01-01', contractEnd: '2026-12-31', annualKm: 20000, termMonths: 12 });
  assert.equal(long.verdict, '김');
  assert.equal(long.reliable, false); // 기록 2건
  const short = mileageUsageOf({ records, deliveryDate: '2026-01-01', contractEnd: '2026-12-31', annualKm: 20000, termMonths: 12, longTerm: false });
  assert.equal(short.verdict, null);
  assert.ok(short.kmPerMonth > 2400);
});

check('검사: 사이버검사소 만료일이 있으면 기록이 빠져도 그 날짜가 다음 검사일', () => {
  // 2025년 검사비가 원장에 없던 101호2169 (2026-10-28)
  const v = { registrationDate: '2021-10-25', inspectionValidity: { from: '2026-10-25', to: '2027-10-24', checkedAt: '2026-10-28' } };
  const r = nextInspection(v, [{ kind: '자동차검사', date: '2024-10-31' }], '2026-10-28');
  assert.equal(r.date, '2027-10-24');
  assert.equal(r.round, 5); // 2023·2024·2025·2026 다음
  assert.equal(r.status, '예정');
  assert.equal(r.unverified, false);
});

check('검사: 조회 뒤에 검사 기록을 적으면 다음 해로 넘어간다', () => {
  const v = { registrationDate: '2023-10-20', inspectionValidity: { from: '2025-10-20', to: '2026-10-19', checkedAt: '2026-10-28' } };
  assert.equal(nextInspection(v, [], '2026-10-29').date, '2026-10-19');
  assert.equal(nextInspection(v, [{ kind: '자동차검사', date: '2026-10-30' }], '2026-10-30').date, '2027-10-19');
});

check('차령: 검사만 받고 연장 표시가 없으면 연장으로 치지 않는다 (E350 125호2370)', () => {
  const v = { registrationDate: '2021-12-16', cc: 1991, fuelType: '가솔린', inspectionValidity: { from: '2026-12-16', to: '2027-12-15' } };
  const a = carAgeOf(v, [], '2026-11-17');
  assert.equal(a.limit, '2026-12-15');
  assert.equal(a.level, 'apply');
  assert.deepEqual(a.extendedOn, []);
  assert.equal(a.inspectedInWindow, '2026-12-16');
});

check('차령: 연장 신청함이 체크된 검사만 1년 늘린다', () => {
  const v = { registrationDate: '2021-10-25', cc: 998, fuelType: '가솔린' };
  const a = carAgeOf(v, [{ kind: '자동차검사', date: '2026-10-06', carAgeExtended: true }], '2026-11-17');
  assert.equal(a.limit, '2027-10-24');
  assert.equal(a.level, null);
  assert.equal(a.inspectedInWindow, '');
  const b = carAgeOf(v, [{ kind: '자동차검사', date: '2026-10-06' }], '2026-11-17');
  assert.equal(b.limit, '2026-10-24');
  assert.equal(b.level, 'confirm'); // 검사 흔적이 있으면 지남 대신 연장 여부 확인
  assert.equal(b.inspectedInWindow, '2026-10-06');
  assert.equal(carAgeOf(v, [], '2026-11-17').level, 'expired');
});

console.log('\n모두 통과했습니다.');
