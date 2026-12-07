import Vehicle from '../models/Vehicle.js';
import VehicleLedger from '../models/VehicleLedger.js';

// 엑셀 갑지 시트 이름과 같은 차종 이름(Ray-056, Grander-012). 한글 차종명은 이 이름으로 바꾼다
const CODE_NAMES = [
  ['그랜저', 'Grander'], ['그랜져', 'Grander'], ['레이', 'Ray'], ['벤츠', 'Benz'], ['카니발', 'Carnival'],
  ['쏘나타', 'Sonata'], ['소나타', 'Sonata'], ['아반떼', 'Avante'], ['쏘렌토', 'Sorento'], ['소렌토', 'Sorento'],
  ['스포티지', 'Sportage'], ['캐스퍼', 'Casper'], ['코나', 'Cona'], ['아이오닉', 'Ionic'], ['팰리세이드', 'Palisade'],
  ['펠리세이드', 'Palisade'], ['투싼', 'Tucson'], ['셀토스', 'Seltos'], ['니로', 'Niro'], ['모하비', 'Mojave'],
  ['콜레오스', 'Koleos'], ['테슬라', 'Tesla'], ['모닝', 'Morning'], ['스타리아', 'Staria']
];
const MODEL_PREFIX_WORDS = ['더', '뉴', '올', '디', '신형', '올뉴', '디올뉴'];

/**
 * 차량 코드 앞부분(차종 이름). "더 뉴 레이 가솔린" -> "Ray", "G90 3.5 AWD" -> "G90".
 * 예전에는 첫 단어를 그대로 써서 "더 뉴 레이"가 "더-001"이 되어 엑셀 갑지(Ray-056)와 이어지지 않았다(대표님 2026-11-03).
 * 테슬라는 "모델 Y"·"Model 3"처럼 브랜드 없이 들어와 "Y-002"가 되었다. 엑셀 시트는 Tesla-004라 Tesla로 묶는다.
 * 제네시스는 엑셀이 G80-010·GV80-008처럼 차종 이름을 쓰므로 "Genesis G80"도 G80으로 둔다(2026-12-07).
 */
export const vehicleCodeName = (modelName) => {
  const model = String(modelName || '');
  if (/테슬라|tesla|(모델|model)\s*[3SXY](\s|$)/i.test(model)) return 'Tesla';
  const genesis = model.match(/(?:^|[\s(])(GV?\d{2})(?=$|[\s)])/i);
  if (genesis) return genesis[1].toUpperCase();
  const hit = CODE_NAMES.find(([kr]) => model.includes(kr));
  if (hit) return hit[1];
  const latin = model.split(/\s+/).find((w) => /[A-Za-z]/.test(w));
  if (latin) return latin.replace(/[^a-zA-Z0-9]/g, '') || 'VEH';
  const word = model.split(/\s+/).find((w) => w && !MODEL_PREFIX_WORDS.includes(w)) || '';
  return word.replace(/[^a-zA-Z가-힣0-9]/g, '') || 'VEH';
};

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 차종명으로 다음 차량 코드를 정한다 (예: "더 뉴 레이" -> "Ray-057").
 * 번호는 같은 이름의 차량 코드와 원장(엑셀 시트) 이름 중 가장 큰 번호 다음이다.
 * 원장까지 보는 이유: 엑셀에서 먼저 들어온 시트(Tesla-004 등)와 같은 번호를 새 차에 주면 서로 엉킨다.
 */
export const nextVehicleCode = async (modelName) => {
  const name = vehicleCodeName(modelName);
  const pattern = new RegExp(`^${escapeRegex(name)}-(\\d+)`, 'i');
  const [codes, ledgers] = await Promise.all([
    Vehicle.find({ code: pattern }).select('code').lean(),
    VehicleLedger.find({ ledgerNo: pattern }).select('ledgerNo').lean()
  ]);
  const numbers = [...codes.map((v) => v.code), ...ledgers.map((l) => l.ledgerNo)]
    .map((c) => Number(pattern.exec(c)?.[1]) || 0);
  const max = numbers.reduce((m, n) => Math.max(m, n), 0);
  return `${name}-${String(max + 1).padStart(3, '0')}`;
};

/** 지금 코드가 이 차종 이름(Ray-0xx 등)을 따르고 있으면 그대로 둔다. 아니면 새로 채번한다 */
export const vehicleCodeFor = async (modelName, currentCode) => {
  const code = String(currentCode || '').trim();
  const name = vehicleCodeName(modelName);
  if (code && new RegExp(`^${escapeRegex(name)}-\\d+`, 'i').test(code)) return code;
  return nextVehicleCode(modelName);
};
