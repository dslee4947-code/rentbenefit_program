/**
 * 계약사실 증명원의 '운전자 범위'(임직원 / 누구나 / 가족한정…)와 '사고수리'(가입 / 미가입).
 *
 * 계약서 등록 화면에서 고른 값을 차량 DB(insurance.driverRange · insurance.accidentRepair)에 남긴다.
 * 예전 화면은 운전자 범위를 insurance.type에 담아 보냈는데, 서버가 type을 'standard'/'premium'으로만 받아 값이 사라졌다.
 */
export const driverRangeOf = (ins) => {
  const v = String(ins?.driverRange || '').trim();
  if (v) return v;
  const legacy = String(ins?.type || '').trim();
  return legacy && !['standard', 'premium'].includes(legacy) ? legacy : '';
};

/** 사고수리를 고르지 않았으면 자기부담금이 있는 차(자차 가입)를 '가입'으로 본다. 출고 보고서와 같은 규칙 */
export const accidentRepairOf = (ins, deductible = ins?.deductible) =>
  String(ins?.accidentRepair || '').trim() || (Number(deductible) > 0 ? '가입' : '');
