/**
 * 장기렌트 견적 계산식.
 *
 * 견적 작성 화면(QuoteInputView)에 있던 식을 그대로 옮겼다. 차량 손익 원장의 수익성 검토도
 * 견적서에 저장된 입력값으로 이 식을 다시 돌려 "견적 때 잡아 둔 비용"을 꺼낸다.
 * 두 화면이 같은 함수를 써야 견적서와 원장의 숫자가 어긋나지 않는다.
 */

// Financial PMT Function (matching Excel PMT). fv는 만기에 남기는 잔액(엑셀 PMT의 넷째 인자)
export function PMT(rate, nper, pv, fv = 0) {
  if (rate === 0) return -(pv + fv) / nper;
  const pvif = Math.pow(1 + rate, nper);
  return (rate * (pv * pvif + fv)) / (1 - pvif);
}

// 엑셀 RATE와 같은 기간 수익률. 뉴턴법으로 풀고, 답이 없으면 null을 돌려준다.
export function RATE(nper, pmt, pv, fv = 0, guess = 0.003) {
  let rate = guess;
  for (let i = 0; i < 100; i++) {
    const pvif = Math.pow(1 + rate, nper);
    const value = pv * pvif + (pmt * (pvif - 1)) / rate + fv;
    const dPvif = nper * Math.pow(1 + rate, nper - 1);
    const slope = pv * dPvif + (pmt * (dPvif * rate - (pvif - 1))) / (rate * rate);
    const next = rate - value / slope;
    if (!Number.isFinite(next) || next <= -1) return null;
    if (Math.abs(next - rate) < 1e-10) return next;
    rate = next;
  }
  return null;
}

// 조달 상환방식 (엑셀 ver4 118행).
// equal: 원리금 균등상환. 매달 같은 금액을 내고 만기에 남는 원금이 없다.
// balloon: 만기에 '인수가 − 보증금'만큼 원금을 남겨 두고 인수가로 갚는다. 인수가가 높을수록 원금이 늦게 줄어 이자가 늘어난다.
// 새 견적의 기본값은 만기 인수가 상환이다(2026-10-28 대표님 결정).
// 균등상환은 렌트료보다 큰 할부금을 회사 돈으로 메우다 만기 인수가로 돌려받는데, 그동안 묶인 돈의 이자가 원가에 빠진다.
// 돈이 나가고 들어오는 때를 그대로 금리로 할인해 구한 손익분기 렌트료와 비교하면
// G90 60개월·인수가 50%에서 균등상환은 월 14만 원 낮게, 만기 인수가 상환은 1.8만 원 차이로 맞았다.
export const FUNDING_REPAYMENT_MODES = {
  equal: '원리금 균등상환',
  balloon: '만기 인수가 상환'
};
export const DEFAULT_FUNDING_REPAYMENT_MODE = 'balloon';
// 상환방식 칸이 생기기 전에 저장된 견적은 균등상환으로 계산됐다. 다시 열어도 그 숫자 그대로 둔다.
export const LEGACY_FUNDING_REPAYMENT_MODE = 'equal';

// 선수금분이자율(연). 0이면 선수금으로 아낀 조달이자를 모두 고객 렌트료에서 깎아 준다(2026-10-28 대표님 결정, 이전 3%).
// 경쟁사(우리카드 G90)도 선수금 3,053만 원에 월 591,400원을 깎아 줘, 이자를 다 돌려주는 값(591,728원)과 같았다.
export const ADVANCE_PAYMENT_INTEREST_RATE = 0;

// 고잔가(인수가 연동) 수수료 요율: 일반잔가 상한을 넘는 인수가율 1%p마다 차량가의 0.107% (엑셀 ver4 115행).
// 신한캐피탈이 고잔가 전환 때 차량가 1.5%를 한 번에 물리는 것을 잔가 확대폭 14%p로 나눠 편 값이다.
export const DEFAULT_HIGH_RESIDUAL_FEE_RATE_PER_POINT = 0.00107;

export const defaultMaintenanceItems = [
  { name: '엔진오일', cycle: '7,000~8,000km', desc: '오일필터+에어 클리너', price: 200000, checked: true },
  { name: '에어컨 향균필터', cycle: '15,000~20,000km 또는 1년 도래시', desc: '향균필터', price: 40000, checked: true },
  { name: '와이퍼', cycle: '1년 도래시', desc: '-', price: 25000, checked: true },
  { name: '에어컨 가스', cycle: '1년 도래시', desc: '부족할 시', price: 250000, checked: true },
  { name: '타이어 위치 교환', cycle: '20,000km', desc: '타이어 로테이션 + 휠 밸런스', price: 100000, checked: true },
  { name: '타이어 공기압 보충', cycle: '매 점검시', desc: '-', price: 0, checked: true },
  { name: '타이어 교체', cycle: '50,000~70,000km', desc: '타이어*마모 한계선 도래 시 교체', price: 600000, checked: true },
  { name: '연료 필터', cycle: '40,000km', desc: '-', price: 60000, checked: true },
  { name: '앞 브레이크 패드 / 라이닝', cycle: '40,000km 또는 마모 시', desc: '앞 디스크 브레이크 패드', price: 150000, checked: true },
  { name: '뒤 브레이크 패드 / 라이닝', cycle: '70,000km 또는 마모 시', desc: '뒤 브레이크 라이닝', price: 150000, checked: true },
  { name: '오일류', cycle: '50,000~60,000km', desc: '변속기/브레이크/파워오일', price: 150000, checked: true },
  { name: '밸브류', cycle: '50,000km', desc: '에어컨/파워/팬 벨트', price: 200000, checked: true },
  { name: '전구류', cycle: '필요시', desc: '라이트/안개', price: 50000, checked: true },
  { name: '베터리', cycle: '80,000~100,000km', desc: '베터리', price: 200000, checked: true },
  { name: '점화플러그', cycle: '일반 40,000km / 백금 100,000km', desc: '점화 플러그, 배선', price: 50000, checked: true },
  { name: '타이밍벨트/워터펌프', cycle: '80,000~90,000km', desc: '타이밍 벨트 세트', price: 267450, checked: true },
  { name: '부동액', cycle: '100,000km 또는 필요시', desc: '부동액', price: 50000, checked: true },
  { name: '기타 보충', cycle: '수시', desc: '-', price: 0, checked: true }
];

// ───── 견적 화면과 서버(렌트차량 DB 이익 계산)가 같이 쓰는 기본 식. 한쪽만 고치면 숫자가 어긋나므로 여기서만 고친다.

// 기간별 금리 가산 (E14 기간별 적용금리)
export const addedRateForTerm = (termMonths) => {
  if (termMonths <= 12) return 0.0031;
  if (termMonths <= 24) return 0.0025;
  if (termMonths <= 36) return 0.0019;
  if (termMonths <= 48) return 0.0014;
  return 0.0010;
};

// 취득세 (E21): 공급가 기준 4%, 10원 미만 버림
export const acquisitionTaxFor = (netVehiclePrice) => Math.floor(((netVehiclePrice / 1.1) * 0.04) / 10) * 10;

// 전기차 취득세 감면 한도 (지방세특례제한법 제66조). 2026-12-31 취득분까지 140만 원.
// 2027년부터는 정부안이 70만 원(2029년 말까지)인데 국회 통과 전이라(2026-12-14 기준) 견적마다 한도를 고칠 수 있게 둔다.
export const EV_ACQ_TAX_RELIEF_CAP = 1400000;
export const isElectricFuel = (fuelType) => String(fuelType || '').trim() === '전기';
// 감면액: 전기차만, 취득세와 한도 중 작은 값. 한도를 넣지 않은 예전 견적은 0(감면 없이 계산했던 숫자 그대로)
export const evAcqTaxReliefFor = (acquisitionTax, fuelType, cap) => {
  if (!isElectricFuel(fuelType)) return 0;
  const limit = Number(cap);
  if (!Number.isFinite(limit) || limit <= 0) return 0;
  return Math.min(acquisitionTax, limit);
};

// 공채 (E22): 공급가 × 3% × 16%, 10원 미만 버림
export const publicBondFor = (netVehiclePrice) => Math.floor(((netVehiclePrice / 1.1) * 0.03 * 0.16) / 10) * 10;

// 자차보험료율 (E24): 공급가가 클수록 낮아진다.
// 엑셀은 천만 원 단위로 올린 값에 곱해 4,990만 원 → 5,010만 원에서 보험료가 16만 원 뛰었다. 공급가에 그대로 곱한다.
export const ownCarInsuranceRate = (netVehiclePrice) => {
  if (netVehiclePrice <= 10000000) return 0.022;
  if (netVehiclePrice >= 500000000) return 0.012;
  return 0.017 - (netVehiclePrice - 10000000) * (0.01 / (500000000 - 10000000));
};

// 연간 자동차세 (E25, 영업용): 배기량 기준. 배기량을 모르면 20,000원
export const annualCarTax = (cc) => {
  const engine = Number(cc) || 0;
  if (engine <= 0) return 20000;
  if (engine <= 1600) return engine * 18;
  if (engine <= 2500) return engine * 19;
  return engine * 24;
};

// 조달이자 총액 (E15). balloon은 만기에 남기는 원금(만기 인수가 상환일 때만, 아니면 0)
export const fundingInterestFor = ({ annualRate, months, principal, balloon = 0 }) => {
  if (!months) return 0;
  return PMT(annualRate / 12, months, -principal, balloon) * months + balloon - principal;
};

/**
 * 보증금 이자 이득 = 보증금 × 금리 × 기간 (2026-10-05 대표님 결정).
 *
 * 보증금은 계약 내내 통째로 들고 있다가 만기에 돌려준다. 고객에게 이자 없이 통째로 빌린 것과 같아서,
 * 그만큼 빌리지 않아도 되는 돈의 이자 전체가 이득이다.
 * 예전 식은 보증금을 매달 나눠 갚는 조달원금에서 빼서 이득을 절반 정도만 잡았다
 * (1,500만 원·48개월·6.14%: 예전 1,955,474원 → 3,684,000원).
 */
export const depositInterestFor = ({ deposit, annualRate, months }) => (Number(deposit) || 0) * annualRate * (months / 12);

// 타이어는 계약 기간에 달리는 거리(연 약정거리 × 연수)가 5만km를 넘을 때마다 4본을 준다(2026-10-04 대표님 결정, 이전 6만km).
export const TIRE_REPLACE_INTERVAL_KM = 50000;
export const TIRES_PER_REPLACEMENT = 4;
// 견적에서 타이어 본수를 직접 정했으면 그 값(0본 포함), 비워 두면 null(자동 계산). 2026-11-05 대표님 요청
export const tireCountOverrideOf = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
};
export const getTireCount = (opt) => tireCountOverrideOf(opt?.tireCountOverride)
  ?? Math.floor(((opt?.termYears || 4) * (opt?.mileage || 20000)) / TIRE_REPLACE_INTERVAL_KM) * TIRES_PER_REPLACEMENT;
// 바꾸는 횟수. 얼라이먼트를 바꿀 때마다 1회 하므로 4본이 안 돼도(2본) 1회다
export const tireReplacementsOf = (count) => Math.ceil(count / TIRES_PER_REPLACEMENT);

// 견적서·계약서에 적는 타이어 제공 문구. 기간·주행거리를 모르면 본수를 지어내지 않는다.
export const describeTireProvision = (termMonths, annualMileage, override) => {
  const fixed = tireCountOverrideOf(override);
  if (fixed !== null) return fixed > 0 ? `계약 기간 동안 ${fixed}본 제공` : '제공 없음';
  const months = Number(termMonths) || 0;
  const mileage = Number(annualMileage) || 0;
  if (!months || !mileage) return '계약 기간 주행거리에 따라 제공';
  const count = getTireCount({ termYears: months / 12, mileage });
  return count > 0 ? `계약 기간 동안 ${count}본 제공` : `제공 없음 (총 주행거리 ${TIRE_REPLACE_INTERVAL_KM / 10000}만km 미만)`;
};

/**
 * 정비 내역을 타이어와 나머지로 나눠 계산한다.
 *
 * 정비 내역 표에는 '타이어 교체' 줄이 들어 있어서, 월 정비비에 타이어 값이 이미 들어간다.
 * 예전에는 원가를 낼 때 이 월 정비비에 타이어 교체비를 한 번 더 더해 타이어가 두 번 잡혔다
 * (48개월·연 2만km면 64만 원). 원가와 손익 원장 정비 예산이 같은 값을 쓰도록 여기서 한 번만 나눈다.
 * 정비 내역에서 '타이어 교체'를 끄면 타이어는 0원이다.
 */
/**
 * 정비 항목 한 줄을 계약 기간에 몇 번 하는지.
 * 단가표에서 만든 줄(unitPrice + basis)만 센다. 예전 견적의 줄은 price가 기간 전체 금액이라 1번으로 본다.
 */
export const maintenanceTimes = (item, opt) => {
  if (item.unitPrice === undefined || item.unitPrice === null || !item.basis) return 1;
  const termMonths = (opt?.termYears || 4) * 12;
  const totalKm = (opt?.termYears || 4) * (opt?.mileage || 20000);
  if (item.basis === 'km') return item.cycleKm > 0 ? Math.floor(totalKm / item.cycleKm) : 0;
  if (item.basis === 'months') return item.cycleMonths > 0 ? Math.floor(termMonths / item.cycleMonths) : 0;
  return 1;
};

export const getMaintenanceBreakdown = (opt, vehicle) => {
  const termMonths = (opt?.termYears || 4) * 12;
  if (!opt || !vehicle || termMonths <= 0) {
    return { monthlyFee: !opt || !vehicle ? 50000 : 0, tireCount: 0, tireCost: 0, otherSum: 0, lines: [], tireReplacements: 0, alignmentCost: 0 };
  }

  const rawItems = opt.maintenanceItems || vehicle.maintenanceItems || defaultMaintenanceItems;
  const checked = rawItems.filter(item => item.checked);
  const tireIncluded = checked.some(item => item.name === '타이어 교체');
  const tireCount = tireIncluded ? getTireCount(opt) : 0;
  const tireUnit = opt.tireUnitCost || 150000;
  // 타이어를 바꿀 때마다(4본씩) 얼라이먼트 1회. 예전 견적에는 이 값이 없어 0원으로 둔다(지난 견적 숫자 유지).
  const tireReplacements = tireReplacementsOf(tireCount);
  const alignmentUnit = Number(opt.tireAlignmentCost) || 0;
  const alignmentCost = tireReplacements * alignmentUnit;
  const tireCost = tireCount * tireUnit + alignmentCost;

  // 항목별 계획: 손익 원장에서 실제 지출과 항목별로 맞대 보는 데 쓴다
  const lines = checked
    .filter(item => item.name !== '타이어 교체')
    .map((item) => {
      const times = maintenanceTimes(item, opt);
      const hasUnit = item.unitPrice !== undefined && item.unitPrice !== null && item.basis;
      const cost = hasUnit ? (Number(item.unitPrice) || 0) * times : (Number(item.price) || 0);
      return { key: item.key || item.name, name: item.name, times: hasUnit ? times : null, unitPrice: hasUnit ? Number(item.unitPrice) || 0 : null, cost };
    });
  if (tireIncluded) lines.push({ key: 'tire', name: '타이어 교체', times: tireCount, unitPrice: tireUnit, cost: tireCost, unit: '본', alignmentTimes: tireReplacements, alignmentUnit });
  const otherSum = lines.filter((l) => l.key !== 'tire').reduce((sum, l) => sum + l.cost, 0);

  // 월 정비비는 타이어까지 포함해 1000원 단위로 버린다(화면의 '월 정비비')
  const monthlyFee = Math.floor(((otherSum + tireCost) / termMonths) / 1000) * 1000;
  return { monthlyFee, tireCount, tireCost, otherSum, lines, tireReplacements, alignmentCost };
};

// 화면에 보여 주는 월 정비비 (타이어 포함)
export const getCalculatedMaintenanceFee = (opt, vehicle) => getMaintenanceBreakdown(opt, vehicle).monthlyFee;

/**
 * 안에 따로 넣은 할인 금액. 비워 두면(null/undefined/'') null을 돌려주어 차의 할인 금액을 따르게 한다.
 */
export const optionDiscountOf = (opt) => {
  const v = opt?.discountPrice;
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * 견적 한 안(opt)의 원가·렌트료·이익을 계산한다.
 * vehicle은 견적 화면의 차량 상태(견적서 comparisonVehicles에 저장되는 값)다.
 */
export const calculateQuoteOption = (opt, vehicle) => {
  if (!opt || !vehicle) return {
    totalCarPrice: 0,
    discountAmount: 0,
    netVehiclePrice: 0,
    acquisitionTaxGross: 0,
    evAcqTaxRelief: 0,
    acquisitionTax: 0,
    publicBond: 0,
    ownCarInsuranceFee: 0,
    carTaxAnnual: 0,
    deposit: 0,
    advancePayment: 0,
    fundingPrincipal: 0,
    grossFundingInterest: 0,
    depositInterestBenefit: 0,
    interestRate: 0,
    fundingInterest: 0,
    advancePaymentInterest: 0,
    monthlyInstallmentSum: 0,
    monthlyInstallment: 0,
    totalBuyPriceWithFinancing: 0,
    dealerCommission: 0,
    companyCommission: 0,
    pandanbi: 0,
    tireCostTotal: 0,
    maintenanceFeeTotal: 0,
    maintenanceLines: [],
    tireCount: 0,
    carTaxTotal: 0,
    registrationCost: 0,
    totalCost: 0,
    takeoverPrice: 0,
    monthlyLeaseFee: 0,
    profitMargin: 0,
    profitRate: 0,
    fundingRepaymentMode: DEFAULT_FUNDING_REPAYMENT_MODE,
    fundingBalloon: 0,
    generalResidualCap: null,
    highResidualFee: 0,
    businessIrr: null
  };

  const {
    carPrice,
    carOptionPrice,
    consignmentFee,
    isBondExempt,
    globalInsuranceFee,
    cc,
    baseInterestRate,
    dealerCommissionRateP,
    commissionRateP,
    isPandanbiEnabled,
    tireCount,
    monthlyMaintenanceFee,
    isMaintenanceEnabled,
    globalRegistrationAgencyFee
  } = vehicle;

  // 총 차량가격 = 차량가격 + 옵션가격
  const totalCarPrice = carPrice + carOptionPrice;
  
  // 할인/면세액. 안(opt)마다 할인을 따로 넣었으면 그 값을, 아니면 차의 할인 금액을 쓴다.
  // 비교 견적서에서 안마다 할인을 다르게 보여 줄 수 있게 한 것이다(2026-12-29).
  const discountPrice = optionDiscountOf(opt) ?? (Number(vehicle.discountPrice) || 0);
  const discountAmount = discountPrice;
  
  // 차량가격 (11행: E11) -> 8번 결론식: 기본차량가 + 옵션가 - 할인가 + 탁송료
  const netVehiclePrice = carPrice + carOptionPrice - discountPrice + consignmentFee;
  
  // 취득세 (E21), 공채 (E22, 면제 시 0)
  // 전기차는 감면액을 뺀 취득세를 원가에 넣는다. 등록비용과 총구입가가 그만큼 내려간다.
  const acquisitionTaxGross = acquisitionTaxFor(netVehiclePrice);
  const evAcqTaxRelief = evAcqTaxReliefFor(acquisitionTaxGross, vehicle.fuelType, vehicle.evAcqTaxReliefCap);
  const acquisitionTax = acquisitionTaxGross - evAcqTaxRelief;
  const publicBond = isBondExempt ? 0 : publicBondFor(netVehiclePrice);

  // 자차보험비 (E24) - 공급가액에 요율을 곱한다
  const ownCarInsuranceFee = netVehiclePrice * ownCarInsuranceRate(netVehiclePrice);

  // 자동차세 (E25)
  const carTaxAnnual = annualCarTax(cc);

  // 보증금 (E38) 및 선수금 (E40) -> 천단위 미만 버림
  const deposit = Math.floor((totalCarPrice * opt.depositRate) / 1000) * 1000;
  const advancePayment = Math.floor((totalCarPrice * opt.advancePaymentRate) / 1000) * 1000;
  
  // 조달원금 (E13). 보증금은 여기서 빼지 않고 아래에서 '보증금 이자 이득'으로 따로 뺀다.
  const fundingPrincipal = netVehiclePrice - advancePayment + acquisitionTax + publicBond + globalInsuranceFee + ownCarInsuranceFee;
  
  // 이자부담율 (E14)
  const termMonths = Math.round(Number(opt.termYears) * 12);
  const interestRate = baseInterestRate + addedRateForTerm(termMonths);
  
  const rentPeriodMonths = opt.termYears * 12; // E32

  // 인수가 (E36) -> 천단위 미만 버림
  const takeoverPrice = Math.floor((totalCarPrice * opt.residualRate) / 1000) * 1000;

  // 조달이자 (E15, 엑셀 ver4 '인수가 연동')
  // 만기 인수가 상환이면 만기에 '인수가 − 보증금'만큼 원금이 남는다(E77). 그만큼 원금이 늦게 줄어 이자가 붙는다.
  // 엑셀은 보증금이 인수가보다 크면 이 값이 음수가 되어 오히려 균등상환보다 이자가 적게 나오는데,
  // 원금을 기간보다 빨리 갚는 대출은 없으므로 0 아래로 내려가지 않게 막는다.
  const fundingRepaymentMode = vehicle.fundingRepaymentMode || LEGACY_FUNDING_REPAYMENT_MODE;
  // 만기 인수가 상환이면 만기에 인수가만큼 원금을 남겨 인수가로 갚는다. 보증금은 원금에서 빼지 않으므로 인수가 그대로다.
  const fundingBalloon = fundingRepaymentMode === 'balloon' ? Math.min(Math.max(0, takeoverPrice), Math.max(0, fundingPrincipal)) : 0;
  const grossFundingInterest = fundingInterestFor({ annualRate: interestRate, months: rentPeriodMonths, principal: fundingPrincipal, balloon: fundingBalloon });
  // 보증금 이자 이득을 뺀 것이 실제 조달 부담이다
  const depositInterestBenefit = depositInterestFor({ deposit, annualRate: interestRate, months: rentPeriodMonths });
  const fundingInterest = grossFundingInterest - depositInterestBenefit;
  
  // 선수금분이자 (E16)
  const advancePaymentInterest = advancePayment * ADVANCE_PAYMENT_INTEREST_RATE * opt.termYears;
  
  // 월할부금계 (E18)
  const monthlyInstallmentSum = fundingPrincipal + fundingInterest - advancePaymentInterest;
  
  // 월할부금 (E17)
  const monthlyInstallment = monthlyInstallmentSum / rentPeriodMonths;
  
  // 할부 시 총구입가 (E19)
  const totalBuyPriceWithFinancing = netVehiclePrice + fundingInterest + advancePaymentInterest;
  
  // 딜러 수수료 (AD6)
  const dealerCommission = totalCarPrice * dealerCommissionRateP;
  
  // 수수료 (AD2)
  const companyCommission = totalCarPrice * commissionRateP;
  
  // 판관비/노무비 (E28) - 글로벌 설정 기준
  const pandanbi = isPandanbiEnabled ? totalCarPrice * 0.03 : 0;
  
  // 정비비와 타이어 교체비 (AD16, AD13)
  // 월 정비비(타이어 포함) × 개월 수가 정비 원가 전체다. 그중 타이어 몫을 떼어 타이어 교체비로 따로 보여 주고,
  // 나머지를 정기점검 등 정비비로 둔다. 둘을 더하면 정비 원가 전체가 되어 타이어가 한 번만 잡힌다.
  const maintenance = getMaintenanceBreakdown(opt, vehicle);
  const tireCostTotal = maintenance.tireCost;
  const maintenanceFeeTotal = Math.max(0, maintenance.monthlyFee * rentPeriodMonths - tireCostTotal);
  
  // 고잔가(인수가 연동) 수수료 (E147)
  // 인수가율이 일반잔가 상한을 넘으면, 넘은 %p마다 차량가의 일정 비율을 원가에 더한다. 10원 미만 버림.
  // 상한은 차종·기간·약정거리마다 달라(캐피탈 잔가군표) 견적 담당자가 넣는다. 비어 있으면 붙이지 않는다.
  const generalResidualCap = Number(vehicle.generalResidualCap) > 0 ? Number(vehicle.generalResidualCap) : null;
  const highResidualFeeRatePerPoint = Number(vehicle.highResidualFeeRatePerPoint ?? DEFAULT_HIGH_RESIDUAL_FEE_RATE_PER_POINT) || 0;
  const highResidualFee = generalResidualCap === null
    ? 0
    : Math.floor((Math.max(0, opt.residualRate - generalResidualCap) * 100 * highResidualFeeRatePerPoint * totalCarPrice) / 10) * 10;

  // 총구입원가 (E30) - 옵션별 정비 가입 여부 적용
  const optMaintenanceEnabled = opt.isMaintenanceEnabled !== undefined ? opt.isMaintenanceEnabled : isMaintenanceEnabled;
  let totalCost;
  const basicFees = ((globalInsuranceFee + ownCarInsuranceFee) * opt.termYears) + (carTaxAnnual * opt.termYears) + totalBuyPriceWithFinancing + globalRegistrationAgencyFee + publicBond + acquisitionTax + companyCommission + pandanbi + dealerCommission + highResidualFee;

  if (optMaintenanceEnabled) {
    totalCost = basicFees + maintenanceFeeTotal + tireCostTotal;
  } else {
    totalCost = basicFees;
  }

  // 최종 결과 계산 (월 렌트료 & 영업이익)
  let monthlyLeaseFee = 0;
  let profitMargin = 0;
  
  if (opt.calcMode === 'manual') {
    // 월 렌트료 직접 입력 모드
    monthlyLeaseFee = opt.monthlyFeeInput;
    const totalRevenue = (monthlyLeaseFee * rentPeriodMonths) + takeoverPrice + advancePayment;
    profitMargin = totalRevenue - totalCost;
  } else {
    // 영업이익 직접 입력 모드 (기본 계산식 등)
    profitMargin = opt.targetProfitInput;
    const targetRevenue = totalCost + profitMargin;
    const totalLeasePayments = targetRevenue - takeoverPrice - advancePayment;
    monthlyLeaseFee = Math.floor((totalLeasePayments / rentPeriodMonths) / 1000) * 1000; // 1000원 단위 절사
  }
  
  const profitRate = (profitMargin + companyCommission) / totalCarPrice; // AD31

  // 사업 IRR (연, 세전. 엑셀 ver4 76~78행)
  // 처음에 들어가는 돈 = 원가 − 조달이자 − 선수금분이자(금융비용은 빼고 본다) − 보증금 − 선수금(고객이 처음에 낸 돈)
  // 매달 들어오는 돈 = 월 렌트료, 만기에 들어오는 돈 = 인수가 − 보증금 반환
  // 엑셀은 선수금을 빼지 않아 선수금이 있는 견적의 IRR이 실제보다 크게 낮게 나온다(마이바흐 1안 −1.86% → 실제 5.55%).
  const businessInvestment = totalCost - fundingInterest - advancePaymentInterest - deposit - advancePayment;
  const businessIrrMonthly = (monthlyLeaseFee > 0 && businessInvestment > 0 && rentPeriodMonths > 0)
    ? RATE(rentPeriodMonths, monthlyLeaseFee, -businessInvestment, takeoverPrice - deposit)
    : null;
  const businessIrr = businessIrrMonthly === null ? null : businessIrrMonthly * 12;

  return {
    totalCarPrice,
    discountAmount,
    netVehiclePrice,
    acquisitionTaxGross,
    evAcqTaxRelief,
    acquisitionTax,
    publicBond,
    ownCarInsuranceFee,
    carTaxAnnual,
    deposit,
    advancePayment,
    fundingPrincipal,
    grossFundingInterest,
    depositInterestBenefit,
    interestRate,
    fundingInterest,
    advancePaymentInterest,
    monthlyInstallmentSum,
    monthlyInstallment,
    totalBuyPriceWithFinancing,
    dealerCommission,
    companyCommission,
    pandanbi,
    tireCostTotal,
    maintenanceFeeTotal,
    // 정비 항목별 계획(횟수 × 단가)과 타이어 본수. 손익 원장 검증에 쓴다.
    maintenanceLines: optMaintenanceEnabled ? maintenance.lines : [],
    tireCount: optMaintenanceEnabled ? maintenance.tireCount : 0,
    carTaxTotal: carTaxAnnual * opt.termYears,
    registrationCost: acquisitionTax + publicBond + globalRegistrationAgencyFee,
    totalCost,
    takeoverPrice,
    monthlyLeaseFee,
    profitMargin,
    profitRate,
    fundingRepaymentMode,
    fundingBalloon,
    generalResidualCap,
    highResidualFee,
    businessIrr
  };
};
