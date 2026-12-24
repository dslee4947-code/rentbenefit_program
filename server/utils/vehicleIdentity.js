// 같은 차가 차량 DB에 두 번 생기지 않게 막는다.
//
// 차량 DB는 실제 차 한 대에 기록 하나다(DB 분리 계획, 대표님 2026-12-23 "추천대로 진행").
// 그런데 계약서를 등록할 때마다 차량을 새로 만들어 같은 차가 두세 번 생겼다.
// 125호5280 아반떼는 반납받아 단기로 돌리던 차를 신규 계약으로 넣어 Avante-002와 Avante-006 두 개가 됐다.
// 이미 있는 차를 다시 계약할 때는 재렌트(차량 DB의 재렌트 버튼)로 같은 기록에 계약을 붙여야 한다.
//
// 차대번호가 같으면 상태와 상관없이 같은 차다.
// 차량번호는 판 차(거래완료)의 번호를 다른 차가 받는 일이 있어, 거래완료가 아닌 차끼리만 비교한다.

/** 차대번호를 비교할 수 있게 공백을 빼고 대문자로. */
export const vinKey = (value) => String(value || '').replace(/\s+/g, '').toUpperCase();

/** 차량번호를 비교할 수 있게 공백을 뺀다. */
export const plateKey = (value) => String(value || '').replace(/\s+/g, '');

const SOLD = '거래완료';

/**
 * 새로 넣으려는 차가 이미 있는 차와 같은지 본다.
 *
 * @param {Array<{_id?: any, vin?: string, plateNo?: string, status?: string}>} vehicles 이미 있는 차량들
 * @param {{vin?: string, plateNo?: string}} info 새로 넣으려는 차
 * @param {any} [excludeId] 자기 자신(수정할 때)
 * @returns {{vehicle: object, by: 'vin'|'plate'}|null}
 */
export const matchExistingVehicle = (vehicles, info, excludeId) => {
  const vin = vinKey(info?.vin);
  const plate = plateKey(info?.plateNo);
  const others = (vehicles || []).filter((v) => !excludeId || String(v._id) !== String(excludeId));
  if (vin) {
    // 같은 차대번호가 여럿이면(아직 합치지 않은 사본) 운행 중인 기록을 먼저 알려 준다
    const hits = others.filter((v) => vinKey(v.vin) === vin);
    const hit = hits.find((v) => v.status !== SOLD) || hits[0];
    if (hit) return { vehicle: hit, by: 'vin' };
  }
  if (plate) {
    const hit = others.find((v) => v.status !== SOLD && plateKey(v.plateNo) === plate);
    if (hit) return { vehicle: hit, by: 'plate' };
  }
  return null;
};

/**
 * 한 번에 여러 대를 넣을 때 그 안에서 같은 차가 두 번 적혔는지 본다.
 *
 * @param {Array<{vin?: string, plateNo?: string}>} infos
 * @returns {string|null} 겹친 차대번호나 차량번호
 */
export const findRepeatInList = (infos) => {
  const seen = new Set();
  for (const info of infos || []) {
    for (const key of [vinKey(info?.vin) && `vin:${vinKey(info.vin)}`, plateKey(info?.plateNo) && `plate:${plateKey(info.plateNo)}`]) {
      if (!key) continue;
      if (seen.has(key)) return key.split(':')[1];
      seen.add(key);
    }
  }
  return null;
};

/** 막을 때 화면에 보여 줄 말. */
export const duplicateMessage = ({ vehicle, by }) => {
  const label = [vehicle.code, vehicle.plateNo, vehicle.carModel].filter(Boolean).join(' ');
  const what = by === 'vin' ? '차대번호' : '차량번호';
  if (vehicle.status === SOLD) {
    return `${what}가 같은 차가 이미 차량 DB에 있습니다 (${label}, 거래완료). 같은 차라면 새로 만들지 말고 그 차의 상태를 바꾼 뒤 재렌트로 계약을 붙여 주세요.`;
  }
  return `${what}가 같은 차가 이미 차량 DB에 있습니다 (${label}, ${vehicle.status || '상태 없음'}). 같은 차를 다시 계약하는 거라면 차량 DB에서 [재렌트]로 계약을 붙여 주세요.`;
};

/** 같은 차가 있어 막을 때 던지는 오류. 컨트롤러는 status(409)와 vehicle을 그대로 돌려준다. */
export class DuplicateVehicleError extends Error {
  constructor(match) {
    super(duplicateMessage(match));
    this.status = 409;
    this.code = 'DUPLICATE_VEHICLE';
    this.vehicle = { _id: match.vehicle._id, code: match.vehicle.code, plateNo: match.vehicle.plateNo, status: match.vehicle.status };
  }
}

/**
 * 저장하다 DB의 차대번호 겹침 방지 색인(models/Vehicle.js)에 걸린 오류를 화면에 보여 줄 409 오류로 바꾼다.
 * 미리 보는 assertNewVehicles를 지나서도 걸리는 경우는 같은 차를 두 사람이 거의 동시에 넣었을 때다.
 * 다른 오류는 그대로 돌려준다.
 * @param {any} err
 * @returns {any}
 */
export const asDuplicateVinError = (err) => {
  if (err?.code !== 11000 || !(err.keyPattern?.vin || /vin_1/.test(err.message || ''))) return err;
  const out = new Error(`차대번호가 같은 차(${err.keyValue?.vin || ''})가 이미 차량 DB에 있습니다. 같은 차를 다시 계약하는 거라면 차량 DB에서 [재렌트]로 계약을 붙여 주세요.`);
  out.status = 409;
  out.code = 'DUPLICATE_VEHICLE';
  return out;
};

/**
 * 넣으려는 차들이 차량 DB에 이미 있으면 DuplicateVehicleError를 던진다.
 *
 * @param {import('mongoose').Model} Vehicle
 * @param {Array<{vin?: string, plateNo?: string}>} infos
 * @param {any} [excludeId] 수정할 때 자기 자신
 */
export const assertNewVehicles = async (Vehicle, infos, excludeId) => {
  const list = (infos || []).filter(Boolean);
  const repeat = findRepeatInList(list);
  if (repeat) {
    const err = new Error(`같은 차(${repeat})가 이번 등록에 두 번 들어 있습니다.`);
    err.status = 400;
    throw err;
  }
  const vins = list.map((i) => vinKey(i.vin)).filter(Boolean);
  const plates = list.map((i) => plateKey(i.plateNo)).filter(Boolean);
  if (!vins.length && !plates.length) return;

  // 저장된 값에 공백이 섞여 있을 수 있어 정규식으로 찾지 않고 후보를 넉넉히 가져와 위에서 비교한다
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const loose = (s) => new RegExp(`^\\s*${s.split('').map(escape).join('\\s*')}\\s*$`, 'i');
  const candidates = await Vehicle.find({
    $or: [
      ...vins.map((v) => ({ vin: loose(v) })),
      ...plates.map((p) => ({ plateNo: loose(p) }))
    ]
  }).select('code plateNo vin carModel status').lean();

  for (const info of list) {
    const match = matchExistingVehicle(candidates, info, excludeId);
    if (match) throw new DuplicateVehicleError(match);
  }
};
