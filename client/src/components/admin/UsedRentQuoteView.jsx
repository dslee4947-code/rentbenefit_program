import React, { useEffect, useRef, useState } from 'react';
import { Search, Save, Printer, Plus, Trash2, FolderOpen, X, AlertTriangle, FileDown, Car, FileSignature, CalendarPlus } from 'lucide-react';
import { printFitted, makeFittedPdf } from '../../utils/printFit.js';
import usePhoneFit, { phoneFitStyles } from '../../utils/usePhoneFit.js';
import MoneyInput from './MoneyInput.jsx';
import ContractExtendDialog from './ContractExtendDialog.jsx';
import ContractCloseDialog from './ContractCloseDialog.jsx';
import MaturityCompareSheet from './MaturityCompareSheet.jsx';
import { compareMaturity, maturityTable, SUCCESSION_FEE, withLedgerPayments } from '../../../../shared/maturityCompare.js';
import { calculateUsedQuoteOption, compareUsedQuoteMaintenance, vehicleAgeLimit, monthsLabel, USED_QUOTE_DEFAULTS } from '../../../../shared/usedQuoteCalc.js';

const API_HOST = import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? '' : `http://${window.location.hostname}:5000`);

// 장기렌터카 견적서와 같은 A4 한 장 크기(가로 900px × 세로 1270px)
const SHEET_WIDTH_PX = 900;
const SHEET_HEIGHT_PX = 1270;
const SHEET_MARGIN_PX = 40;
const MAX_OPTIONS = 4;

const won = (n) => Math.round(Number(n) || 0).toLocaleString('ko-KR');
const pct = (n, digits = 1) => `${((Number(n) || 0) * 100).toFixed(digits)}%`;
// 날짜는 한국 날짜로 'YYYY-MM-DD'
const kstYmd = (v) => {
  if (!v) return '';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
};
const todayYmd = () => kstYmd(new Date());

const emptyCar = () => ({
  vehicleId: '', contractId: '', customerId: '', companyId: '', partyType: '법인',
  partyName: '', carModel: '', plateNo: '', options: '', registrationDate: '', cc: '', fuelType: '', exteriorColor: '', interiorColor: '',
  usedPrice: '', newCarPrice: '', startDate: '', currentMonthlyFee: 0, currentTakeover: 0,
  contractNo: '', contractEnd: '', currentDeposit: 0, currentAdvance: 0
});

/**
 * 견적 종류별로 다른 것.
 *  중고렌트: 반납받은 차(재고·단기·거래완료)를 새 고객에게. 고객은 새로 적고, 보증금도 새로 받는다. 차량가격 = 평가액.
 *  계약연장: 지금 장기렌트 중인 고객에게 같은 차를 더. 고객·보증금(승계)·시작일(지금 계약 만기일)을 계약에서 가져온다.
 *           차량가격 = 지금 인수가.
 * 계산식은 둘 다 엑셀 '견적서 보고용' 그대로다(대표님 2026-11-02 "중고렌트와 계약 연장 두 개로").
 */
const USED_KINDS = {
  중고렌트: {
    title: '중고렌트 견적서', docType: '중고렌트견적서', saved: '중고렌트 견적',
    compareTitle: '중고렌트 조건비교표', compareDocType: '중고렌트비교견적서',
    priceLabel: '중고차 가격 (평가액)', startLabel: '계약 시작일', sheetPriceHead: '차량가격',
    placeholder: '차량번호 · 차종 · 차대번호 (재고·반납 차)'
  },
  계약연장: {
    title: '계약 연장 견적서', docType: '연장견적서', saved: '계약 연장 견적',
    compareTitle: '계약 연장 조건비교표', compareDocType: '연장비교견적서',
    priceLabel: '현재 인수가 (연장 차량가격)', startLabel: '연장 시작일 (기존 계약 만기일)', sheetPriceHead: '현재 인수가',
    placeholder: '차량번호 · 계약사 · 계약번호 (지금 장기렌트 중인 차)'
  }
};
const defaultSettings = () => ({
  baseInterestRate: USED_QUOTE_DEFAULTS.baseInterestRate * 100,
  insuranceFee: USED_QUOTE_DEFAULTS.insuranceFee,
  registrationFee: USED_QUOTE_DEFAULTS.registrationFee,
  commissionRate: USED_QUOTE_DEFAULTS.commissionRate * 100,
  dealerRate: USED_QUOTE_DEFAULTS.dealerRate * 100,
  inspectionMonthly: USED_QUOTE_DEFAULTS.inspectionMonthly,
  tireUnitCost: USED_QUOTE_DEFAULTS.tireUnitCost
});
// 계약 만기 처리 비교표의 입력값(제3자 인수, 반납 예상 수리비)
const defaultMaturity = () => ({ thirdParty: false, successionFee: SUCCESSION_FEE, repair: '', standardValue: '', insurance: '' });
// 연장 시작일 + 개월 - 1일 = 연장 계약 마지막 날
const extensionEndOf = (start, months) => {
  if (!start || !(months > 0)) return '';
  const d = new Date(`${start}T00:00:00Z`);
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  x.setUTCDate(Math.min(d.getUTCDate(), new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate()));
  x.setUTCDate(x.getUTCDate() - 1);
  return x.toISOString().slice(0, 10);
};
const newOption = (termMonths = 12, deposit = '') => ({
  termMonths, mileage: 20000, deposit, advancePayment: 0, takeoverPrice: '', takeoverText: '', discountRate: 0, consignmentFee: 0,
  maintenance: false, calcMode: 'auto', monthlyFee: '', targetProfit: 0, include: true, specialNote: ''
});
// 비교 견적서의 특이사항·비고 입력값(대표님 2026-12-28 "신차처럼 비교 견적서, 비고에도 작성")
// noteMode: 특이사항 줄을 안별로 / 한 칸으로. remarkMode: 오른쪽 비고 열을 항목별로 / 한 칸으로
const defaultCompare = () => ({ noteMode: 'option', mergedNote: '', remarkMode: 'row', remarkMerged: '', remarks: {} });

// 화면 입력(%)을 계산식 값(소수)으로
const carForCalc = (car, s) => ({
  usedPrice: Number(car.usedPrice) || 0,
  newCarPrice: Number(car.newCarPrice) || 0,
  cc: Number(car.cc) || 0,
  baseInterestRate: (Number(s.baseInterestRate) || 0) / 100,
  insuranceFee: Number(s.insuranceFee) || 0,
  registrationFee: Number(s.registrationFee) || 0,
  commissionRate: (Number(s.commissionRate) || 0) / 100,
  dealerRate: (Number(s.dealerRate) || 0) / 100,
  inspectionMonthly: Number(s.inspectionMonthly) || 0,
  tireUnitCost: Number(s.tireUnitCost) || 0
});
/**
 * 월 렌트료와 목표 이익을 두 칸으로 받는다(대표님 2026-12-01).
 * 월 렌트료를 넣으면 그 값으로 이익을 구하고, 비워 두면 목표 이익(비우면 0 = 손익분기점)으로 월 렌트료를 자동 계산한다.
 */
// 인수가 대신 적는 글(예: '자율 반납', 대표님 2026-12-01). 있으면 견적서·계약서·비교표에 금액 대신 이 글이 찍히고,
// 인수가 금액 칸은 반납받은 차의 예상 시세(계산용)로만 쓴다.
const takeoverTextOf = (o) => String(o?.takeoverText || '').trim();
const AUTO_RETURN = '자율 반납';
const feeModeOf = (o) => (String(o.monthlyFee ?? '').trim() !== '' && Number(o.monthlyFee) > 0 ? 'manual' : 'auto');
const optForCalc = (o) => ({ ...o, calcMode: feeModeOf(o), discountRate: (Number(o.discountRate) || 0) / 100 });

/**
 * 중고렌트 견적서.
 *
 * 이미 굴러가는 차(만기 연장, 반납받은 차 재렌트)를 다시 빌려주는 견적이다(대표님 2026-11-02).
 * 계산은 렌트팀 엑셀 '중고렌트_견적서 양식'의 '견적서 보고용' 시트와 같다(shared/usedQuoteCalc.js).
 * 렌트차량 DB에서 차를 고르면 차종·등록일·배기량·지금 인수가(= 중고차 가격)·보증금·계약 만기일을 채우고,
 * 렌터카 차령 한도(연장 포함 2000cc 미만 7년, 이상 10년)로 최대 몇 개월까지 계약할 수 있는지 보여 준다.
 * 한도를 넘는 안은 견적서에 넣을 수 없다.
 */
function UsedRentQuoteView({ kind = '중고렌트', showToast, currentUser, onOpenContractDocument }) {
  const K = USED_KINDS[kind] || USED_KINDS.중고렌트;
  const isExt = kind === '계약연장';
  const [car, setCar] = useState(emptyCar);
  const [settings, setSettings] = useState(defaultSettings);
  const [options, setOptions] = useState(() => [newOption(12)]);
  const [remark, setRemark] = useState('');
  // 고객에게 내는 문서 양식: 'quote' 견적서 · 'compare' 비교 견적서(조건비교표)
  const [sheetType, setSheetType] = useState('quote');
  const [compare, setCompare] = useState(defaultCompare);
  const isCompare = sheetType === 'compare';
  const [createdBy, setCreatedBy] = useState(currentUser?.name || '이두식');
  const [quoteId, setQuoteId] = useState('');
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [list, setList] = useState([]);
  const [docBusy, setDocBusy] = useState(-1);
  const [extendWith, setExtendWith] = useState(null);
  // 계약 만기 처리: 지금 계약의 회차표(남은 렌트료)와 비교표 입력값
  const [schedule, setSchedule] = useState({ contractId: '', rounds: [], carCount: 0, error: '' });
  const [maturity, setMaturity] = useState(defaultMaturity);
  const maturityOuterRef = useRef(null);
  const maturityRef = useRef(null);
  // 만기 안내 뒤 고객이 고른 안(계약에 저장, 대표님 2026-12-01). closeMode는 반납·인수 처리 창을 열 탭
  const [choice, setChoice] = useState({ contractId: '', value: null, busy: false });
  const [choiceDate, setChoiceDate] = useState(todayYmd());
  const [closeMode, setCloseMode] = useState('');
  const maturityFit = phoneFitStyles(usePhoneFit(maturityOuterRef, maturityRef, SHEET_WIDTH_PX, []), SHEET_WIDTH_PX);
  const canWrite = currentUser?.role !== 'viewer';

  const sheetOuterRef = useRef(null);
  const sheetRef = useRef(null);
  const fit = phoneFitStyles(usePhoneFit(sheetOuterRef, sheetRef, SHEET_WIDTH_PX, []), SHEET_WIDTH_PX);

  const setCarField = (patch) => setCar((prev) => ({ ...prev, ...patch }));
  // 새 안은 1안 조건(기간·보증금·약정거리 등)을 그대로 복사해 바꿀 곳만 고치게 한다
  const addOption = () => setOptions((p) => (p.length >= MAX_OPTIONS ? p : [...p, { ...(p[p.length - 1] || newOption(12)), include: true, specialNote: '' }]));
  const setOpt = (i, patch) => setOptions((prev) => prev.map((o, j) => (j === i ? { ...o, ...patch } : o)));

  const ageLimit = vehicleAgeLimit({ registrationDate: car.registrationDate, cc: car.cc }, car.startDate || todayYmd());
  const calcCar = carForCalc(car, settings);
  const rows = options.map((o) => {
    const calc = calculateUsedQuoteOption(optForCalc(o), calcCar);
    const maint = compareUsedQuoteMaintenance(optForCalc(o), calcCar);
    const overAge = ageLimit?.maxMonths !== null && ageLimit?.maxMonths !== undefined && Number(o.termMonths) > ageLimit.maxMonths;
    return { opt: o, calc, maint, overAge };
  });
  const sheetRows = rows.filter((r) => r.opt.include && !r.overAge && r.calc.months > 0);

  // 만기 비교: 1안은 견적서에 넣는 연장 안들, 2안·3안은 지금 계약의 인수가·보증금
  const maturityExt = sheetRows.map((r) => ({
    months: r.calc.months, monthlyFee: r.calc.monthlyFee, takeoverPrice: r.calc.takeoverPrice,
    // 연장 안의 보증금·선수금(기존 보증금을 나눠 넣은 값)을 비교표에 보여 준다(대표님 2026-11-18)
    deposit: Number(r.calc.deposit) || 0, advancePayment: Number(r.calc.advancePayment) || 0,
    takeoverText: takeoverTextOf(r.opt),
    maintenance: r.opt.maintenance === true, endDate: extensionEndOf(car.startDate, r.calc.months)
  }));
  const maturityData = compareMaturity({
    rounds: schedule.contractId === car.contractId ? schedule.rounds : [],
    contractEnd: car.contractEnd, monthlyRent: car.currentMonthlyFee,
    deposit: car.currentDeposit, takeoverPrice: car.currentTakeover, extensions: maturityExt,
    thirdParty: maturity.thirdParty, successionFee: maturity.successionFee, repairEstimate: maturity.repair
  });

  // 인수 시 취득세(예상). 시가표준액을 위택스에서 조회해 넣으면 그 값으로 센다(shared/usedCarTax.js)
  const maturityTax = car.registrationDate ? {
    registrationDate: car.registrationDate, model: car.carModel, cc: car.cc, newCarPrice: car.newCarPrice,
    contractEnd: car.contractEnd, standardValueNow: maturity.standardValue, standardYear: todayYmd()
  } : null;
  // 인수 후 보험료는 차마다 달라(레이는 120만원보다 훨씬 적다) 우리가 직접 넣는다. 비우면 비교표에서 뺀다(대표님 2026-11-23)
  const maturityInsurance = Math.max(0, Number(maturity.insurance) || 0);
  const maturityView = maturityTable({ m: maturityData, ext: maturityExt, startDate: car.startDate, thirdParty: maturity.thirdParty, repairKnown: Number(maturity.repair) > 0, tax: maturityTax, insurance: maturityInsurance, carPrice: car.newCarPrice });

  /** 지금 계약의 회차표를 읽어 남은 렌트료를 잡는다 */
  const loadChoice = async (contractId) => {
    if (!contractId) { setChoice({ contractId: '', value: null, busy: false }); return; }
    try {
      const res = await fetch(`${API_HOST}/api/contracts/${contractId}/maturity-choice`, { cache: 'no-store' });
      const data = await res.json();
      setChoice({ contractId, value: data.success ? data.choice : null, status: data.status, busy: false });
    } catch {
      setChoice({ contractId, value: null, busy: false });
    }
  };
  /** 비교표의 한 열(안)을 고객이 고른 안으로 기록한다. col이 없으면 기록을 지운다 */
  const saveChoice = async (col, i) => {
    if (!car.contractId) return;
    const totalRow = maturityView.rows.find((r) => r.section === 'total');
    const option = col ? { ext: '연장', takeover: '인수', return: '반납' }[col.kind] : null;
    const label = col ? (col.kind === 'ext' && col.o ? `${col.title} · ${col.o.months}개월` : col.title) : '';
    const amount = col && totalRow ? Number(String(totalRow.cells[i] || '').replace(/[^\d]/g, '')) || 0 : 0;
    setChoice((p) => ({ ...p, busy: true }));
    try {
      const res = await fetch(`${API_HOST}/api/contracts/${car.contractId}/maturity-choice`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ option, label, amount, decidedAt: choiceDate })
      });
      const data = await res.json();
      if (!data.success) { showToast?.(data.message || '기록하지 못했습니다.', 'error'); setChoice((p) => ({ ...p, busy: false })); return; }
      showToast?.(data.message, 'success');
      setChoice((p) => ({ ...p, contractId: car.contractId, value: data.choice, busy: false }));
    } catch {
      showToast?.('서버 통신 오류가 발생했습니다.', 'error');
      setChoice((p) => ({ ...p, busy: false }));
    }
  };

  const loadSchedule = async (contractId) => {
    if (!contractId) { setSchedule({ contractId: '', rounds: [], carCount: 0, error: '' }); return; }
    try {
      const res = await fetch(`${API_HOST}/api/billing-schedules/contract/${contractId}`, { cache: 'no-store' });
      const data = await res.json();
      // 회차표에 입금 표시가 아직 없어도 갑지에 그 회차 렌트료 입금이 있으면 낸 것으로 본다(대표님 2026-12-03)
      setSchedule({ contractId, rounds: withLedgerPayments(data.schedule?.rounds || [], data.ledgerPaid), carCount: (data.vehicles || []).length, error: data.success ? '' : (data.message || '회차표를 읽지 못했습니다.') });
    } catch {
      setSchedule({ contractId, rounds: [], carCount: 0, error: '회차표를 읽지 못했습니다.' });
    }
  };

  /** 렌트차량 DB에서 차를 찾는다(차량번호·차종·계약사·계약번호) */
  const runSearch = async () => {
    if (!search.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(`${API_HOST}/api/vehicles?search=${encodeURIComponent(search.trim())}&limit=30`);
      const data = await res.json();
      // 연장은 지금 계약이 걸린 장기렌트 차만 고른다(끝난 계약의 옛 기록은 빼고)
      const found = (data.vehicles || []).filter((v) => !isExt || (v.contract && typeof v.contract === 'object' && v.status !== '거래완료'));
      setResults(found);
      if (!found.length) showToast?.(isExt ? '지금 계약 중인 차를 찾지 못했습니다. 반납받은 차는 [중고렌트 견적]에서 내 주세요.' : '찾는 차가 없습니다.', 'warning');
    } catch {
      showToast?.('서버 통신 오류가 발생했습니다.', 'error');
    } finally {
      setSearching(false);
    }
  };

  /** 고른 차로 채운다. 연장이면 지금 인수가가 중고차 가격, 지금 계약 만기일이 시작일이다. */
  const pickVehicle = async (v) => {
    const contract = v.contract && typeof v.contract === 'object' ? v.contract : null;
    const company = contract?.companyId || v.company || null;
    const customer = contract?.customer || null;
    const partyType = company ? '법인' : '개인';
    const partyName = company?.name || customer?.name || v.contractorName || '';
    const newCarPrice = (Number(v.carPrice) || 0) + (Number(v.optionPrice) || 0) || Number(v.supplyPrice) || '';
    // 중고렌트는 새 고객에게 내는 견적이라 예전 계약자를 채우지 않는다
    setCar({
      vehicleId: v._id,
      contractId: isExt ? contract?._id || '' : '',
      customerId: isExt ? customer?._id || '' : '',
      companyId: isExt ? company?._id || '' : '',
      partyType: isExt ? partyType : '법인',
      partyName: isExt ? partyName : '',
      carModel: v.carModel || '',
      plateNo: v.plateNo || '',
      options: v.options || '',
      registrationDate: kstYmd(v.registrationDate),
      cc: v.cc || '',
      fuelType: v.fuelType || '',
      exteriorColor: v.exteriorColor || '',
      interiorColor: v.interiorColor || '',
      usedPrice: v.takeoverPrice || '',
      newCarPrice,
      // 계약 만기일(저장값은 기간 다음 날 = 연장 시작일)
      startDate: isExt ? kstYmd(contract?.endDate) || todayYmd() : todayYmd(),
      currentMonthlyFee: isExt ? v.monthlyFee || 0 : 0,
      currentTakeover: v.takeoverPrice || 0,
      contractNo: isExt ? contract?.contractNo || '' : '',
      contractEnd: isExt ? kstYmd(contract?.endDate) : '',
      currentDeposit: isExt ? v.deposit || 0 : 0,
      currentAdvance: isExt ? v.advancePayment || 0 : 0
    });
    // 연장은 계약자가 같아 보증금을 그대로 승계한다(대표님 결정 2026-10-05). 중고렌트는 새로 정한다.
    setOptions((prev) => prev.map((o) => ({ ...o, deposit: isExt ? v.deposit || 0 : '' })));
    setMaturity(defaultMaturity());
    if (isExt) { loadSchedule(contract?._id || ''); loadChoice(contract?._id || ''); }
    setResults([]);
    setQuoteId('');
    showToast?.(`${v.plateNo || ''} ${v.carModel || ''}을(를) 불러왔습니다.`, 'success');

    // 연장한 차는 연장 때마다 차량 기록이 새로 생기고, 그 기록의 차량가 칸에는 직전 인수가가 들어 있다
    // (125호2333: 118,600,000 → 45,114,000 → 31,579,800). 자차 보험비는 신차가격 기준이라
    // 같은 차(차대번호·차량번호)의 기록 중 가장 큰 차량가를 신차가격으로 쓴다.
    const key = v.vin || v.plateNo;
    if (!key) return;
    try {
      const res = await fetch(`${API_HOST}/api/vehicles?search=${encodeURIComponent(key)}&limit=50`);
      const data = await res.json();
      const same = (data.vehicles || []).filter((x) => (v.vin ? x.vin === v.vin : x.plateNo === v.plateNo));
      const original = Math.max(0, ...same.map((x) => (Number(x.carPrice) || 0) + (Number(x.optionPrice) || 0)));
      if (original > (Number(newCarPrice) || 0)) setCar((prev) => (prev.vehicleId === v._id ? { ...prev, newCarPrice: original } : prev));
    } catch {
      // 신차가격은 손으로 고칠 수 있으니 못 찾아도 넘어간다
    }
  };

  // 대시보드 '다가오는 만기'에서 계약사를 눌러 왔으면 그 계약의 차를 바로 불러온다(대표님 2026-11-23)
  useEffect(() => {
    if (!isExt) return;
    let pick = null;
    try { pick = JSON.parse(sessionStorage.getItem('maturityPick') || 'null'); sessionStorage.removeItem('maturityPick'); } catch { pick = null; }
    if (!pick?.plateNo) return;
    (async () => {
      try {
        await Promise.resolve();
        setSearch(pick.plateNo);
        const res = await fetch(`${API_HOST}/api/vehicles?search=${encodeURIComponent(pick.plateNo)}&limit=30`);
        const data = await res.json();
        const list = (data.vehicles || []).filter((v) => v.contract && typeof v.contract === 'object' && v.status !== '거래완료');
        const v = list.find((x) => String(x.contract._id) === String(pick.contractId)) || list.find((x) => x.plateNo === pick.plateNo);
        if (v) pickVehicle(v);
        else { setResults(list); showToast?.(`${pick.plateNo} 차를 바로 찾지 못했습니다. 목록에서 골라 주세요.`, 'warning'); }
      } catch {
        showToast?.('서버 통신 오류가 발생했습니다.', 'error');
      }
    })();
    // 화면이 열릴 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const payload = () => ({
    quoteKind: kind,
    usedRent: { car, settings, options, remark, sheetType, compare, ...(isExt ? { maturity } : {}) },
    sourceVehicle: car.vehicleId || undefined,
    sourceContract: car.contractId || undefined,
    customerId: car.customerId || undefined,
    partyType: car.partyType,
    companyId: car.partyType === '법인' ? (car.companyId || undefined) : undefined,
    customerName: car.partyName,
    companyName: car.partyType === '법인' ? car.partyName : undefined,
    vehicleModel: car.carModel || '차종 미입력',
    vehicleSpec: car.plateNo,
    totalPrice: Number(car.usedPrice) || 0,
    monthlyEstimates: sheetRows.map((r, i) => ({ termMonths: r.calc.months, monthlyFee: r.calc.monthlyFee, name: `${i + 1}안`, contractType: '렌트', maintenanceEnabled: r.opt.maintenance })),
    rentalRemark: remark,
    createdBy
  });

  const saveQuote = async ({ silent = false } = {}) => {
    if (currentUser?.role === 'viewer') { showToast?.('수정 및 등록 권한이 없습니다. 관리자에게 문의하세요.', 'error'); return ''; }
    if (!car.partyName.trim()) { showToast?.('고객명(계약사)을 넣어 주세요.', 'error'); return ''; }
    if (!car.carModel.trim()) { showToast?.('차종을 넣어 주세요.', 'error'); return ''; }
    setSaving(true);
    try {
      const res = await fetch(quoteId ? `${API_HOST}/api/quotes/${quoteId}` : `${API_HOST}/api/quotes`, {
        method: quoteId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload())
      });
      const data = await res.json();
      if (!res.ok || !data._id) { showToast?.(data.message || '저장하지 못했습니다.', 'error'); return ''; }
      setQuoteId(data._id);
      if (!silent) showToast?.(`${K.saved}을 저장했습니다.`, 'success');
      return data._id;
    } catch {
      showToast?.('서버 통신 오류가 발생했습니다.', 'error');
      return '';
    } finally {
      setSaving(false);
    }
  };

  const openList = async () => {
    setListOpen(true);
    try {
      const res = await fetch(`${API_HOST}/api/quotes?kind=${encodeURIComponent(kind)}`);
      const data = await res.json();
      setList(Array.isArray(data) ? data : []);
    } catch {
      showToast?.('견적 목록을 불러오지 못했습니다.', 'error');
    }
  };

  const loadQuote = (q) => {
    const u = q.usedRent || {};
    setCar({ ...emptyCar(), ...(u.car || {}) });
    setSettings({ ...defaultSettings(), ...(u.settings || {}) });
    // 예전 저장본은 계산 방식(목표 이익 → 렌트료)을 따로 골랐다. 그때 렌트료 칸에 남은 값이 지정값으로 읽히지 않게 비운다
    setOptions(u.options?.length ? u.options.map((o) => (o.calcMode === 'auto' ? { ...o, monthlyFee: '' } : o)) : [newOption(12)]);
    setRemark(u.remark || '');
    setSheetType(u.sheetType === 'compare' ? 'compare' : 'quote');
    setCompare({ ...defaultCompare(), ...(u.compare || {}) });
    setMaturity({ ...defaultMaturity(), ...(u.maturity || {}) });
    if (isExt) { loadSchedule(u.car?.contractId || ''); loadChoice(u.car?.contractId || ''); }
    setCreatedBy(q.createdBy || createdBy);
    setQuoteId(q._id);
    setListOpen(false);
    showToast?.('견적을 불러왔습니다.', 'success');
  };

  const docType = isCompare ? K.compareDocType : K.docType;
  const fileTitle = `${docType}_${car.partyName || '고객'}_${todayYmd()}`;
  const blockedReason = () => {
    if (!sheetRows.length) return '견적서에 넣을 안이 없습니다. 기간·금액을 넣고 차령 한도 안인지 확인해 주세요.';
    return '';
  };

  /** 화면 모양 그대로 A4 한 장에 맞춰 인쇄한다. 저장된 견적이면 PDF를 고객 폴더에도 남긴다. */
  const printSheet = async () => {
    const why = blockedReason();
    if (why) { showToast?.(why, 'error'); return; }
    printFitted(sheetRef.current, { orientation: 'portrait', marginMm: 0, title: fileTitle });
    const id = quoteId || (currentUser?.role !== 'viewer' ? await saveQuote({ silent: true }) : '');
    if (!id) return;
    try {
      document.body.classList.add('pdf-making');
      const blob = await makeFittedPdf(sheetRef.current, { orientation: 'portrait', marginMm: 0, onePage: true });
      const fd = new FormData();
      fd.append('file', blob, 'quote.pdf');
      fd.append('docType', docType);
      const res = await fetch(`${API_HOST}/api/quotes/${id}/document`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!data.success) showToast?.(data.message || '견적서 파일을 남기지 못했습니다.', 'warning');
    } catch {
      showToast?.('견적서 파일을 남기지 못했습니다. 인쇄는 그대로 진행됩니다.', 'warning');
    } finally {
      document.body.classList.remove('pdf-making');
    }
  };

  /** 만기 비교표만 A4 한 장으로 인쇄한다. 견적서와 같은 인쇄 틀이라 찍는 동안 견적서는 숨긴다 */
  const printMaturity = async () => {
    if (!car.contractId) { showToast?.('지금 계약 중인 차를 [찾기]로 골라 주세요.', 'error'); return; }
    const title = `계약만기안내_${car.partyName || '고객'}_${car.plateNo || ''}_${todayYmd()}`;
    document.body.classList.add('print-maturity');
    const done = () => { document.body.classList.remove('print-maturity'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    printFitted(maturityRef.current, { orientation: 'portrait', marginMm: 0, title });
    // 인쇄한 비교표를 계약 폴더의 13.계약 연장 안내문에도 남긴다(대표님 2026-12-01). 저장이 안 돼도 인쇄는 그대로다
    if (currentUser?.role === 'viewer') return;
    try {
      document.body.classList.add('pdf-making');
      const blob = await makeFittedPdf(maturityRef.current, { orientation: 'portrait', marginMm: 0, onePage: true });
      const fd = new FormData();
      fd.append('file', blob, 'maturity.pdf');
      fd.append('kind', 'renewal');
      fd.append('contractId', car.contractId);
      fd.append('fileName', `${title}.pdf`);
      const res = await fetch(`${API_HOST}/api/documents/save`, { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!data.success) showToast?.(data.message || '비교표 파일을 남기지 못했습니다.', 'warning');
    } catch {
      showToast?.('비교표 파일을 남기지 못했습니다. 인쇄는 그대로 진행됩니다.', 'warning');
    } finally {
      document.body.classList.remove('pdf-making');
    }
  };

  // 연장 계약서·연장 반영에 넘기는 한 안의 조건
  const extensionTerms = (r) => ({
    startDate: car.startDate,
    termMonths: r.calc.months,
    monthlyFee: r.calc.monthlyFee,
    takeoverPrice: takeoverTextOf(r.opt) ? 0 : r.calc.takeoverPrice,
    takeoverText: takeoverTextOf(r.opt),
    advancePayment: r.calc.advancePayment,
    carPrice: r.calc.vehiclePrice,
    deposit: r.calc.deposit,
    annualMileage: Number(r.opt.mileage) || 0,
    maintenance: r.opt.maintenance === true
  });
  const extensionBlocked = (r) => {
    if (!car.contractId) return '지금 계약 중인 차를 [찾기]로 골라야 연장 계약서를 만들 수 있습니다.';
    if (r.overAge) return '차령 한도를 넘는 안입니다.';
    if (!(r.calc.months > 0) || !(r.calc.monthlyFee > 0)) return '기간과 월 렌트료를 먼저 계산해 주세요.';
    return '';
  };

  /**
   * 이 안으로 연장 계약서 PDF(서명받기 전 본)를 만든다. 신차와 같은 전체 계약서에 '연장 계약·이전 계약번호·보증금 승계'를 찍는다.
   * 모두싸인으로 서명받은 뒤 [연장 반영]에서 서명 완료본을 올리면 연장된다.
   */
  /**
   * 이 안으로 장기렌트 전자계약서를 만들고 전자계약서 화면에서 연다. 신차 계약서처럼 칸을 고치고 PDF를 받는다.
   * 이미 만든 연장 계약서가 있으면 그 계약서의 견적 칸만 이 안으로 바꾼다(직접 고친 칸은 그대로).
   */
  const writeExtensionContract = async (r, i) => {
    const why = extensionBlocked(r);
    if (why) { showToast?.(why, 'error'); return; }
    setDocBusy(`w${i}`);
    try {
      const res = await fetch(`${API_HOST}/api/contracts/${car.contractId}/extension-contract-document`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(extensionTerms(r))
      });
      const data = await res.json().catch(() => ({}));
      if (!data.success) { showToast?.(data.message || '연장 계약서를 만들지 못했습니다.', 'error'); return; }
      showToast?.(data.message, 'success');
      onOpenContractDocument?.(data.documentId);
    } catch {
      showToast?.('서버 통신 오류가 발생했습니다.', 'error');
    } finally {
      setDocBusy(-1);
    }
  };

  const downloadExtensionContract = async (r, i) => {
    const why = extensionBlocked(r);
    if (why) { showToast?.(why, 'error'); return; }
    setDocBusy(i);
    try {
      const res = await fetch(`${API_HOST}/api/contracts/${car.contractId}/extension-document`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(extensionTerms(r))
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast?.(data.message || '연장 계약서를 만들지 못했습니다.', 'error');
        return;
      }
      const blob = await res.blob();
      const name = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get('Content-Disposition') || '')?.[1];
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name ? decodeURIComponent(name) : `연장계약서_${car.contractNo || ''}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      const saved = res.headers.get('X-Saved-Path');
      const saveError = res.headers.get('X-Saved-Error');
      showToast?.(saved
        ? `연장 계약서를 내려받고 계약 폴더에 넣었습니다 (${decodeURIComponent(saved).split(/[\\/]/).slice(-2).join('/')}). 모두싸인으로 서명받은 뒤 [연장 반영]에서 서명 완료본을 올려 주세요.`
        : `연장 계약서를 내려받았습니다.${saveError ? ` 계약 폴더에는 넣지 못했습니다(${decodeURIComponent(saveError)}).` : ''} 모두싸인으로 서명받은 뒤 [연장 반영]에서 서명 완료본을 올려 주세요.`,
      saved || !saveError ? 'success' : 'warning');
    } catch {
      showToast?.('서버 통신 오류가 발생했습니다.', 'error');
    } finally {
      setDocBusy(-1);
    }
  };

  // ───── 화면 조각
  const card = { background: '#fff', border: '1px solid var(--border-color)', borderRadius: '12px', padding: '1rem 1.1rem' };
  const label = { fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: '0.2rem', display: 'block' };
  const input = { width: '100%', boxSizing: 'border-box', padding: '0.45rem 0.55rem', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '0.85rem' };
  const cardTitle = { fontWeight: 800, fontSize: '0.95rem', color: 'var(--text-bright)', marginBottom: '0.7rem', display: 'flex', alignItems: 'center', gap: '0.4rem' };
  const btn = (primary) => ({ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.5rem 0.9rem', borderRadius: '6px', fontSize: '0.84rem', fontWeight: 700, cursor: 'pointer', border: primary ? 'none' : '1px solid var(--border-color)', background: primary ? 'var(--primary)' : '#fff', color: primary ? '#fff' : 'var(--text-main)' });
  const field = (title, el) => <div><span style={label}>{title}</span>{el}</div>;

  const th = { padding: '0.4rem 0.5rem', background: 'var(--bg-main)', fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', textAlign: 'left', whiteSpace: 'nowrap', borderBottom: '1px solid var(--border-color)' };
  // 안 칸은 너비를 정해 둔다. 표를 화면 폭에 늘리면 안이 하나일 때 1안 칸이 항목 이름에서 멀리 떨어진다(대표님 2026-12-01)
  const td = { padding: '0.3rem 0.4rem', borderBottom: '1px solid var(--border-color)', fontSize: '0.82rem', width: '190px', minWidth: '150px' };
  const tdNum = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' };
  const optInput = { ...input, padding: '0.3rem 0.45rem', fontSize: '0.82rem' };

  const inputRow = (title, render) => (
    <tr>
      <th style={th}>{title}</th>
      {rows.map((r, i) => <td key={i} style={td}>{render(r.opt, i, r)}</td>)}
    </tr>
  );
  const calcRow = (title, value, opts = {}) => (
    <tr style={opts.strong ? { background: '#f8fafc' } : undefined}>
      <th style={{ ...th, background: opts.strong ? '#eef2ff' : th.background, color: opts.strong ? 'var(--text-bright)' : th.color }}>{title}</th>
      {rows.map((r, i) => {
        const v = value(r.calc, r.opt);
        const color = opts.sign ? (r.calc.profit < 0 ? '#dc2626' : '#15803d') : undefined;
        return <td key={i} style={{ ...tdNum, fontWeight: opts.strong ? 800 : 500, color }}>{v}</td>;
      })}
    </tr>
  );

  return (
    <div className="used-quote-view" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* 1. 차 고르기 */}
      <div style={card} className="no-print">
        <div style={cardTitle}><Car size={17} style={{ color: 'var(--primary)' }} /> 차 고르기 (렌트차량 DB)</div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <input value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') runSearch(); }}
            placeholder={K.placeholder} style={{ ...input, flex: '1 1 260px', width: 'auto' }} />
          <button type="button" onClick={runSearch} disabled={searching} style={btn(true)}><Search size={15} /> {searching ? '찾는 중…' : '찾기'}</button>
          <button type="button" onClick={openList} style={btn(false)}><FolderOpen size={15} /> 저장한 {K.saved}</button>
        </div>
        {results.length > 0 && (
          <div style={{ marginTop: '0.6rem', border: '1px solid var(--border-color)', borderRadius: '8px', maxHeight: '260px', overflowY: 'auto' }}>
            {results.map((v) => {
              const contract = v.contract && typeof v.contract === 'object' ? v.contract : null;
              const party = contract?.companyId?.name || v.company?.name || contract?.customer?.name || v.contractorName || '-';
              return (
                <button key={v._id} type="button" onClick={() => pickVehicle(v)}
                  style={{ display: 'flex', width: '100%', gap: '0.6rem', alignItems: 'center', padding: '0.5rem 0.7rem', border: 'none', borderBottom: '1px solid var(--border-color)', background: '#fff', cursor: 'pointer', textAlign: 'left', fontSize: '0.84rem' }}>
                  <b style={{ minWidth: '90px' }}>{v.plateNo || '-'}</b>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.carModel}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{party}</span>
                  <span style={{ fontSize: '0.75rem', padding: '0.1rem 0.4rem', borderRadius: '4px', background: 'var(--bg-main)' }}>{v.status || '-'}</span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>인수가 {won(v.takeoverPrice)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. 차량 정보 */}
      <div style={card} className="no-print">
        <div style={cardTitle}>■ 차량 정보 {quoteId && <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>(저장된 견적을 고치는 중)</span>}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.7rem' }}>
          {field('고객명(계약사)', <input value={car.partyName} onChange={(e) => setCarField({ partyName: e.target.value })} style={input} />)}
          {field('구분', (
            <select value={car.partyType} onChange={(e) => setCarField({ partyType: e.target.value })} style={input}>
              <option value="법인">법인</option><option value="개인">개인</option>
            </select>
          ))}
          {field('차종(모델명)', <input value={car.carModel} onChange={(e) => setCarField({ carModel: e.target.value })} style={input} />)}
          {field('차량번호', <input value={car.plateNo} onChange={(e) => setCarField({ plateNo: e.target.value })} style={input} />)}
          {field('옵션', <input value={car.options} onChange={(e) => setCarField({ options: e.target.value })} style={input} placeholder="-" />)}
          {field('최초등록일', <input type="date" max="9999-12-31" value={car.registrationDate} onChange={(e) => setCarField({ registrationDate: e.target.value })} style={input} />)}
          {field('배기량(cc)', <input type="number" value={car.cc} onChange={(e) => setCarField({ cc: e.target.value })} style={input} />)}
          {field('연료', <input value={car.fuelType} onChange={(e) => setCarField({ fuelType: e.target.value })} style={input} />)}
          {field('외장 색상', <input value={car.exteriorColor || ''} onChange={(e) => setCarField({ exteriorColor: e.target.value })} style={input} />)}
          {field('내장 색상', <input value={car.interiorColor || ''} onChange={(e) => setCarField({ interiorColor: e.target.value })} style={input} />)}
          {field(K.priceLabel, <MoneyInput value={car.usedPrice} onChange={(e) => setCarField({ usedPrice: e.target.value })} style={input} />)}
          {field('신차가격 (자차 보험비 기준)', <MoneyInput value={car.newCarPrice} onChange={(e) => setCarField({ newCarPrice: e.target.value })} style={input} />)}
          {field(K.startLabel, <input type="date" max="9999-12-31" value={car.startDate} onChange={(e) => setCarField({ startDate: e.target.value })} style={input} />)}
          {field('담당자', <input value={createdBy} onChange={(e) => setCreatedBy(e.target.value)} style={input} />)}
        </div>
        {isExt && car.contractNo && (
          <div style={{ marginTop: '0.6rem', fontSize: '0.82rem', padding: '0.6rem 0.8rem', background: 'var(--bg-main)', borderRadius: '6px' }}>
            <div style={{ marginBottom: '0.45rem' }}><b>기존 계약</b> {car.contractNo} · 만기 {car.contractEnd || '-'}</div>
            {/* 기존 렌트 조건(대표님 2026-11-30 "월 렌트료·보증금·선수금·인수가는 차량 정보에서 보이게") */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.5rem' }}>
              {[
                ['월 렌트료', car.currentMonthlyFee],
                ['보증금', car.currentDeposit, '연장 시 승계'],
                ['선수금', car.currentAdvance],
                ['만기 인수가', car.currentTakeover]
              ].map(([label, value, note]) => (
                <div key={label} style={{ background: '#fff', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '0.4rem 0.6rem' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>{label}{note && <span style={{ marginLeft: '0.3rem', color: 'var(--primary)' }}>{note}</span>}</div>
                  <div style={{ fontWeight: 800, fontSize: '0.95rem' }}>{value === undefined ? '-' : `${won(value)}원`}</div>
                </div>
              ))}
            </div>
          </div>
        )}
        {!isExt && car.vehicleId && (
          <div style={{ marginTop: '0.6rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            새 고객에게 내는 견적입니다. 고객명과 보증금을 넣어 주세요. 차량가격은 직전 인수가({won(car.currentTakeover)}원)를 채워 두었으니 중고차 사업부 평가액으로 고쳐 주세요.
          </div>
        )}
        {/* 차령 한도 */}
        <div style={{ marginTop: '0.7rem', padding: '0.6rem 0.8rem', borderRadius: '8px', fontSize: '0.84rem', lineHeight: 1.6,
          background: !ageLimit ? '#fffbeb' : ageLimit.maxMonths === 0 ? '#fef2f2' : '#eff6ff',
          border: `1px solid ${!ageLimit ? '#fcd34d' : ageLimit.maxMonths === 0 ? '#fca5a5' : '#bfdbfe'}` }}>
          {!ageLimit ? (
            <span><AlertTriangle size={14} style={{ verticalAlign: '-2px', color: '#d97706' }} /> 최초등록일을 넣으면 렌터카로 최대 몇 년까지 쓸 수 있는지 계산합니다.</span>
          ) : (
            <>
              <b>차령 한도</b> · 최초등록 {ageLimit.firstRegistered} · {ageLimit.label}
              <div>
                {car.startDate || todayYmd()} 시작이면 <b style={{ color: ageLimit.maxMonths === 0 ? '#dc2626' : 'var(--primary)', fontSize: '0.95rem' }}>
                  최대 {monthsLabel(ageLimit.maxMonths)}{ageLimit.maxMonths >= 12 ? ` (${ageLimit.maxMonths}개월)` : ''}
                </b>까지 계약할 수 있습니다{ageLimit.maxMonths === 0 ? ' — 차령 한도가 끝나 렌트로 더 쓸 수 없습니다.' : '.'}
              </div>
            </>
          )}
        </div>
      </div>

      {/* 계약 만기 처리 비교(대표님 2026-11-17): 1안 연장 · 2안 인수 · 3안 반납을 한 장으로 */}
      {isExt && car.contractId && (
        <div style={{ ...card, border: '1px solid #ad885c', borderTop: '3px solid #111e38' }} className="no-print">
          <div style={cardTitle}>■ 계약 만기 처리 비교 <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>{maturityView.cols.map((c) => c.title.replace(' 계약', '')).join(' · ')}</span></div>
          {!choice.value ? (
            // 고객 선택은 카드 맨 위에 크게(대표님 2026-12-01 "중간에 있어 잘 안 보인다, 1안 연장·2안 인수·3안 반납으로")
            <div style={{ marginBottom: '0.8rem', padding: '0.75rem 0.9rem', borderRadius: '10px', background: '#f7f0e4', border: '1.5px solid #ad885c', display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <span style={{ background: '#111e38', color: '#fff', fontWeight: 800, fontSize: '0.85rem', padding: '0.2rem 0.7rem', borderRadius: '999px' }}>고객 선택</span>
              <span style={{ fontSize: '0.82rem', color: '#5d5a52' }}>고객이 고른 안을 누르면 계약에 기록됩니다</span>
              <span style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginLeft: 'auto', alignItems: 'center' }}>
                {maturityView.cols.map((c, i) => {
                  const off = c.kind === 'ext' && !c.o;
                  return (
                    <button key={i} type="button" disabled={choice.busy || off} onClick={() => saveChoice(c, i)}
                      title={off ? '연장 안을 먼저 넣어 주세요' : `고객이 ${c.title}을(를) 골랐다고 기록합니다`}
                      style={{ border: '2px solid #111e38', background: '#fff', color: '#111e38', borderRadius: '8px', padding: '0.45rem 1rem', fontSize: '0.95rem', fontWeight: 900, cursor: off ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap', opacity: off ? 0.4 : 1 }}>
                      {c.title.replace(' 계약', '')}
                    </button>
                  );
                })}
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  고른 날
                  <input type="date" max="9999-12-31" value={choiceDate} onChange={(e) => setChoiceDate(e.target.value)} style={{ ...input, width: '140px', padding: '0.2rem 0.4rem' }} />
                </label>
              </span>
            </div>
          ) : (() => {
            const v = choice.value;
            const next = {
              연장: { text: '연장 계약서 만들기로', hint: '고른 안의 [계약서 작성] → 모두싸인 서명 → [연장 반영]에 서명 완료본을 올립니다.', go: () => document.getElementById('extension-doc-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
              인수: { text: '인수 처리 하기', hint: '인수 대금 입금을 확인한 뒤 인수일과 실제 받은 인수가를 넣고 [인수 처리]를 누릅니다.', go: () => setCloseMode('인수') },
              반납: { text: '반납 처리 하기', hint: '차를 받은 날 반납일·주행거리·돌려줄 보증금·수리비를 넣고 [반납 처리]를 누릅니다.', go: () => setCloseMode('반납') }
            }[v.option];
            const closed = choice.status && !['진행중', '보관됨'].includes(choice.status);
            return (
              <div style={{ marginBottom: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', padding: '0.75rem 0.9rem', borderRadius: '10px', background: '#f7f0e4', border: '1.5px solid #ad885c' }}>
                <span style={{ background: '#111e38', color: '#fff', fontWeight: 800, fontSize: '0.8rem', padding: '0.15rem 0.6rem', borderRadius: '999px' }}>고객 선택</span>
                <b style={{ color: '#111e38', fontSize: '1.05rem' }}>{v.label}</b>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{kstYmd(v.decidedAt)}{v.by ? ` · ${v.by} 기록` : ''}</span>
                <span style={{ marginLeft: 'auto', display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  {next && !closed && (
                    <button type="button" onClick={next.go} title={next.hint} style={{ ...btn(true), background: '#111e38', borderColor: '#111e38' }}>{next.text} →</button>
                  )}
                  <button type="button" disabled={choice.busy} onClick={() => saveChoice(null)} style={btn(false)}>선택 바꾸기</button>
                </span>
                {next && !closed && <div style={{ flexBasis: '100%', fontSize: '0.78rem', color: '#5d5a52' }}>다음: {next.hint}</div>}
                {closed && <div style={{ flexBasis: '100%', fontSize: '0.78rem', color: '#15803d', fontWeight: 700 }}>이 계약은 이미 {choice.status} 처리되었습니다.</div>}
              </div>
            );
          })()}
          {maturityData.missingCount > 0 && (
            <div style={{ fontSize: '0.8rem', color: '#b91c1c', background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '6px', padding: '0.4rem 0.6rem', marginBottom: '0.5rem' }}>
              <AlertTriangle size={13} style={{ verticalAlign: '-2px' }} /> 회차표가 계약 만기({car.contractEnd})보다 먼저 끝나 있습니다. 상환스케줄 기준으로 빠진 {maturityData.missingCount}개 회차
              ({maturityData.remaining.filter((r) => r.missing).map((r) => `${r.no}회 ${r.dueDate}`).join(', ')})를 월 렌트료로 넣어 계산했습니다. 계약 기간과 회차표를 확인해 주세요.
            </div>
          )}
          {schedule.error && <div style={{ fontSize: '0.8rem', color: '#b91c1c', marginBottom: '0.5rem' }}><AlertTriangle size={13} style={{ verticalAlign: '-2px' }} /> {schedule.error} 남은 렌트료 없이 계산합니다.</div>}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: '0.84rem' }}>
              <thead>
                <tr>
                  <th style={{ padding: '0.4rem', textAlign: 'left', borderBottom: '1px solid var(--border-color)' }}></th>
                  {maturityView.cols.map((c, i) => (
                    <th key={i} style={{ padding: '0.4rem', textAlign: 'right', color: '#111e38', borderBottom: '2px solid #ad885c' }}>{c.title}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {maturityView.rows.map((r) => (
                  // 결론 줄(만기 시 청구 비용)은 금색 바탕에 크게(대표님 2026-11-18)
                  <tr key={r.label} style={r.section === 'total' ? { background: '#f7f0e4', borderTop: '2px solid #ad885c', borderBottom: '2px solid #ad885c' } : r.section === 'settle' ? { background: '#f9f8f6' } : undefined}>
                    <th style={{ padding: r.section === 'total' ? '0.5rem 0.4rem' : '0.3rem 0.4rem', textAlign: 'left', fontWeight: r.section ? 800 : 700, color: r.section === 'total' ? '#111e38' : undefined }}>{r.label}{r.labelNote ? <span style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--text-muted)' }}> {r.labelNote}</span> : null}</th>
                    {r.cells.map((v, i) => (
                      <td key={i} style={{ padding: r.section === 'total' ? '0.5rem 0.4rem' : '0.3rem 0.4rem', textAlign: 'right', fontSize: r.section === 'total' ? '1.1rem' : undefined, fontWeight: r.section === 'total' ? 900 : r.section === 'settle' && v !== '없음' ? 800 : 500, color: v === '없음' || v === '-' ? 'var(--text-muted)' : '#111e38' }}>
                        {v}
                        {r.notes?.[i] ? <div style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--text-muted)', whiteSpace: 'pre-line' }}>{r.notes[i]}</div> : null}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-end', marginTop: '0.7rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.84rem' }}>
              <input type="checkbox" checked={maturity.thirdParty} onChange={(e) => setMaturity((p) => ({ ...p, thirdParty: e.target.checked }))} /> 제3자 인수 (승계 수수료)
            </label>
            {maturity.thirdParty && field('승계 수수료', <MoneyInput value={maturity.successionFee} onChange={(e) => setMaturity((p) => ({ ...p, successionFee: e.target.value }))} style={{ ...input, width: '140px' }} />)}
            {field('시가표준액 (위택스 조회값, 비우면 신차 공급가로 추정)', <MoneyInput value={maturity.standardValue} onChange={(e) => setMaturity((p) => ({ ...p, standardValue: e.target.value }))} style={{ ...input, width: '200px' }} placeholder="추정" />)}
            {field('인수 후 보험료 (1년 예상, 직접 입력 · 비우면 표에서 뺌)', <MoneyInput value={maturity.insurance} onChange={(e) => setMaturity((p) => ({ ...p, insurance: e.target.value }))} style={{ ...input, width: '180px', borderColor: maturityInsurance ? undefined : '#d97706' }} placeholder="보험료 입력" />)}
            {field('반납 예상 수리비 (비우면 반납 뒤 확정)', <MoneyInput value={maturity.repair} onChange={(e) => setMaturity((p) => ({ ...p, repair: e.target.value }))} style={{ ...input, width: '180px' }} placeholder="반납 뒤 확정" />)}
            <button type="button" onClick={printMaturity} style={{ ...btn(true), marginLeft: 'auto' }}><Printer size={15} /> 비교표 인쇄 / PDF</button>
          </div>
          <div style={{ marginTop: '0.5rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            연장 안은 아래 [안별 조건 · 계산]에서 견적서에 넣은 안으로 채워집니다. 연장 안을 더 넣으면 1안·2안 연장, 그다음 인수·반납 순서로 번호가 붙습니다. 비교표는 맨 아래에서 미리 볼 수 있습니다.
            {options.length < MAX_OPTIONS && (
              <button type="button" onClick={addOption} style={{ ...btn(false), marginLeft: '0.5rem', padding: '0.25rem 0.6rem', fontSize: '0.78rem' }}><Plus size={13} /> 연장 안 추가 ({options.length + 1}안)</button>
            )}
          </div>
        </div>
      )}

      {/* 3. 공통 조건 */}
      <div style={card} className="no-print">
        <div style={cardTitle}>■ 공통 조건 <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>엑셀 '견적서 보고용' 기본값</span></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.7rem' }}>
          {field('이자율 (연 %)', <input type="number" step="0.01" value={settings.baseInterestRate} onChange={(e) => setSettings((p) => ({ ...p, baseInterestRate: e.target.value }))} style={input} />)}
          {field('보험 (연)', <MoneyInput value={settings.insuranceFee} onChange={(e) => setSettings((p) => ({ ...p, insuranceFee: e.target.value }))} style={input} />)}
          {field('등록비용', <MoneyInput value={settings.registrationFee} onChange={(e) => setSettings((p) => ({ ...p, registrationFee: e.target.value }))} style={input} />)}
          {field('렌트베네핏 수수료 (%)', <input type="number" step="0.1" value={settings.commissionRate} onChange={(e) => setSettings((p) => ({ ...p, commissionRate: e.target.value }))} style={input} />)}
          {field('딜러 인센 (%)', <input type="number" step="0.1" value={settings.dealerRate} onChange={(e) => setSettings((p) => ({ ...p, dealerRate: e.target.value }))} style={input} />)}
          {field('정기점검 (월)', <MoneyInput value={settings.inspectionMonthly} onChange={(e) => setSettings((p) => ({ ...p, inspectionMonthly: e.target.value }))} style={input} />)}
          {field('타이어 1본', <MoneyInput value={settings.tireUnitCost} onChange={(e) => setSettings((p) => ({ ...p, tireUnitCost: e.target.value }))} style={input} />)}
        </div>
        <div style={{ marginTop: '0.5rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          자차 보험비 = 신차가격(천만 원 단위 올림) × 자차 보험율 · 자동차세는 배기량 기준(영업용) · 판관비 = 중고차 가격 × 3% · 이자율은 기간별로 0.10~0.31%p 더해집니다.
        </div>
      </div>

      {/* 4. 안별 조건과 계산 */}
      <div style={card} className="no-print">
        <div style={{ ...cardTitle, justifyContent: 'space-between' }}>
          <span>■ 안별 조건 · 계산</span>
          {options.length < MAX_OPTIONS && (
            <button type="button" onClick={addOption} style={{ ...btn(true), padding: '0.4rem 0.9rem' }}><Plus size={14} /> {options.length + 1}안 추가</button>
          )}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', width: 'auto' }}>
            <thead>
              <tr>
                <th style={th}></th>
                {rows.map((r, i) => (
                  <th key={i} style={{ ...th, color: r.overAge ? '#dc2626' : 'var(--text-bright)' }}>
                    {i + 1}안
                    {options.length > 1 && (
                      <button type="button" onClick={() => setOptions((p) => p.filter((_, j) => j !== i))} title="이 안 지우기"
                        style={{ marginLeft: '0.4rem', border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)', verticalAlign: '-2px' }}><Trash2 size={13} /></button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {inputRow('기간 (개월)', (o, i, r) => (
                <div>
                  <input type="number" min="1" value={o.termMonths} onChange={(e) => setOpt(i, { termMonths: e.target.value })} style={{ ...optInput, borderColor: r.overAge ? '#dc2626' : undefined }} />
                  {r.overAge && <div style={{ fontSize: '0.75rem', color: '#dc2626', marginTop: '0.15rem' }}>차령 한도 {ageLimit.maxMonths}개월 초과</div>}
                </div>
              ))}
              {inputRow('약정거리 (km/년)', (o, i) => <MoneyInput value={o.mileage} onChange={(e) => setOpt(i, { mileage: e.target.value })} style={optInput} />)}
              {inputRow('보증금', (o, i) => <MoneyInput value={o.deposit} onChange={(e) => setOpt(i, { deposit: e.target.value })} style={optInput} />)}
              {inputRow('선수금', (o, i) => <MoneyInput value={o.advancePayment} onChange={(e) => setOpt(i, { advancePayment: e.target.value })} style={optInput} />)}
              {/* 인수가 대신 '자율 반납' 같은 글을 넣을 수 있다(대표님 2026-12-01). 글이 있으면 금액은 반납 차 예상 시세(계산용) */}
              {inputRow('인수가 (끝날 때)', (o, i) => {
                const text = takeoverTextOf(o);
                return (
                  <div>
                    <MoneyInput value={o.takeoverPrice} onChange={(e) => setOpt(i, { takeoverPrice: e.target.value })} style={optInput}
                      placeholder={text ? '반납 차 예상 시세' : '인수가'} />
                    {text && <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>위 금액은 계산용(반납받을 차 예상 시세) · 문서에는 안 찍힘</div>}
                    <div style={{ display: 'flex', gap: '0.3rem', marginTop: '0.25rem', alignItems: 'center' }}>
                      <input type="text" value={o.takeoverText || ''} onChange={(e) => setOpt(i, { takeoverText: e.target.value })}
                        placeholder="글로 적기 (예: 자율 반납)" style={{ ...optInput, flex: 1, minWidth: 0, borderColor: text ? '#2563eb' : undefined }} />
                      <button type="button" onClick={() => setOpt(i, { takeoverText: text === AUTO_RETURN ? '' : AUTO_RETURN })}
                        title="인수가 대신 '자율 반납'으로 적기"
                        style={{ ...btn(text === AUTO_RETURN), padding: '0.2rem 0.45rem', fontSize: '0.72rem', whiteSpace: 'nowrap' }}>자율 반납</button>
                    </div>
                  </div>
                );
              })}
              {inputRow('할인/면세율 (%)', (o, i) => <input type="number" step="0.1" value={o.discountRate} onChange={(e) => setOpt(i, { discountRate: e.target.value })} style={optInput} />)}
              {inputRow('탁송료', (o, i) => <MoneyInput value={o.consignmentFee} onChange={(e) => setOpt(i, { consignmentFee: e.target.value })} style={optInput} />)}
              {inputRow('정비', (o, i) => (
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.8rem' }}>
                  <input type="checkbox" checked={o.maintenance} onChange={(e) => setOpt(i, { maintenance: e.target.checked })} /> 가입
                </label>
              ))}
              {inputRow('타이어 본수 (비우면 자동)', (o, i) => (
                <input type="text" inputMode="numeric" value={o.tireCountOverride ?? ''} disabled={!o.maintenance} placeholder="자동"
                  onChange={(e) => { const digits = e.target.value.replace(/[^0-9]/g, ''); setOpt(i, { tireCountOverride: digits === '' ? null : Number(digits) }); }} style={optInput} />
              ))}
              {/* 월 렌트료 · 목표 이익 두 칸(대표님 2026-12-01). 월 렌트료를 비우면 목표 이익으로 자동 계산(목표 0 = 손익분기점) */}
              {inputRow('월 렌트료 (지정)', (o, i, r) => (
                <div>
                  <MoneyInput value={o.monthlyFee} onChange={(e) => setOpt(i, { monthlyFee: e.target.value })} style={optInput}
                    placeholder={r.calc.monthlyFee ? `자동 ${won(r.calc.monthlyFee)}` : '월 렌트료'} />
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                    {feeModeOf(o) === 'manual' ? '지정한 렌트료로 이익 계산' : '비움 → 목표 이익으로 자동'}
                  </div>
                </div>
              ))}
              {/* 목표 이익은 늘 입력. 월 렌트료를 넣었으면 인수가 계산에, 비웠으면 렌트료 계산에 쓴다(대표님 2026-12-01) */}
              {inputRow('목표 이익 (지정)', (o, i, r) => (
                <div>
                  <MoneyInput value={o.targetProfit} onChange={(e) => setOpt(i, { targetProfit: e.target.value })} style={optInput} placeholder="0 = 손익분기점" />
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                    {feeModeOf(o) === 'manual'
                      ? <>지금 이익 <b style={{ color: r.calc.profit < 0 ? '#dc2626' : '#111e38' }}>{won(r.calc.profit)}원</b> · 아래 인수가 계산에 사용</>
                      : (Number(o.targetProfit) ? '이 이익이 나는 렌트료' : '0 = 손익분기점 렌트료')}
                  </div>
                </div>
              ))}
              {/* 월 렌트료를 넣으면 목표 이익을 지키면서 인수가를 얼마까지 낮출 수 있는지(대표님 2026-12-01) */}
              {inputRow('인수가 (가능 최저)', (o, i, r) => {
                if (feeModeOf(o) !== 'manual') return <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', padding: '0.3rem 0' }}>월 렌트료를 넣으면 계산</div>;
                if (!r.calc.months) return '-';
                const min = r.calc.minTakeoverPrice;
                const now = Number(o.takeoverPrice) || 0;
                return (
                  <div style={{ fontSize: '0.8rem' }}>
                    <b style={{ color: '#2563eb', fontSize: '0.88rem' }}>{won(min)}원</b>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                      {min === 0 ? '렌트료만으로 목표 이익 달성' : `목표 이익 ${won(Number(o.targetProfit) || 0)}원 기준`}
                      {now !== min && <> · 지금 인수가보다 {now > min ? `${won(now - min)}원 낮출 수 있음` : `${won(min - now)}원 높여야 함`}</>}
                    </div>
                    {now !== min && (
                      <button type="button" onClick={() => setOpt(i, { takeoverPrice: min })}
                        style={{ ...btn(false), padding: '0.15rem 0.5rem', fontSize: '0.74rem', marginTop: '0.2rem' }}>이 인수가 적용</button>
                    )}
                  </div>
                );
              })}
              {inputRow('견적서에 넣기', (o, i, r) => (
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.8rem', color: r.overAge ? '#dc2626' : undefined }}>
                  <input type="checkbox" checked={o.include && !r.overAge} disabled={r.overAge} onChange={(e) => setOpt(i, { include: e.target.checked })} />
                  {r.overAge ? '한도 초과로 제외' : '넣기'}
                </label>
              ))}
              {calcRow('차량가격', (c) => won(c.vehiclePrice))}
              {calcRow('조달원금', (c) => won(c.fundingPrincipal))}
              {calcRow('이자부담율', (c) => pct(c.interestRate, 2))}
              {calcRow('조달이자', (c) => won(c.fundingInterest))}
              {calcRow('보험 + 자차 (기간)', (c) => won((c.insuranceFee + c.ownCarInsuranceFee) * c.years))}
              {calcRow('자동차세 (기간)', (c) => won(c.carTaxAnnual * c.years))}
              {calcRow('등록비용', (c) => won(c.registrationFee + c.acquisitionTax + c.publicBond))}
              {calcRow('판관비/노무비', (c) => won(c.pandanbi))}
              {calcRow('수수료 + 딜러', (c) => won(c.companyCommission + c.dealerCommission))}
              {calcRow('정비 + 타이어', (c) => (c.inspectionCost + c.tireCost ? `${won(c.inspectionCost + c.tireCost)}${c.tireCount ? ` (타이어 ${c.tireCount}본)` : ''}` : '-'))}
              {calcRow('총구입가 (원가)', (c) => won(c.totalCost), { strong: true })}
              {calcRow('월 렌트료', (c) => `${won(c.monthlyFee)}원`, { strong: true })}
              <tr>
                <th style={th}>정비 포함 비교<div style={{ fontSize: '0.7rem', fontWeight: 500 }}>{rows.some((r) => feeModeOf(r.opt) !== 'auto') ? '같은 영업이익 기준' : '같은 목표 이익 기준'}</div></th>
                {rows.map((r, i) => {
                  const m = r.maint;
                  if (!r.calc.months) return <td key={i} style={tdNum}>-</td>;
                  const line = (on, fee) => (
                    <div style={{ fontWeight: r.opt.maintenance === on ? 800 : 500, color: r.opt.maintenance === on ? 'var(--text-bright)' : 'var(--text-muted)' }}>
                      {on ? '포함' : '미포함'} 월 {won(fee)}원{r.opt.maintenance === on ? ' ✓' : ''}
                    </div>
                  );
                  return (
                    <td key={i} style={{ ...tdNum, lineHeight: 1.5 }}>
                      {line(false, m.withoutFee)}
                      {line(true, m.withFee)}
                      <div style={{ fontSize: '0.75rem', color: '#2563eb', fontWeight: 700 }}>차이 월 +{won(m.diff)}원</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        정비 원가 {won(m.cost)}원{m.tireCount ? ` (타이어 ${m.tireCount}본 포함)` : ''}
                      </div>
                    </td>
                  );
                })}
              </tr>
              {calcRow('총수입 (렌트료 + 인수가 + 선수금)', (c) => won(c.totalRevenue))}
              {calcRow('영업이익', (c) => won(c.profit), { strong: true, sign: true })}
              {calcRow('회사 몫 (이익 + 수수료) / 중고차 가격', (c) => pct(c.profitRate))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. 문서 양식 · 비고 · 버튼 */}
      <div style={card} className="no-print">
        {/* 신차 견적처럼 견적서 / 비교 견적서(조건비교표)를 골라 찍는다(대표님 2026-12-28) */}
        <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.8rem', background: 'var(--bg-main)', padding: '0.3rem', borderRadius: '8px', border: '1px solid var(--border-color)', width: 'fit-content' }}>
          {[['quote', `📄 ${K.title}`], ['compare', '📋 비교 견적서 (조건비교표)']].map(([t, text]) => (
            <button key={t} type="button" onClick={() => setSheetType(t)}
              style={{ padding: '0.45rem 0.9rem', borderRadius: '6px', border: 'none', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', background: sheetType === t ? 'var(--primary)' : 'transparent', color: sheetType === t ? '#fff' : 'var(--text-muted)' }}>
              {text}
            </button>
          ))}
        </div>
        {!isCompare ? (
          <>
            <span style={label}>견적서 비고 (왼쪽 아래 '비고' 칸)</span>
            <textarea value={remark} onChange={(e) => setRemark(e.target.value)} rows={3} style={{ ...input, resize: 'vertical' }}
              placeholder="예: 보증금 12,360,000원 승계 · 종료 후 인수 시 이전등록비 별도" />
          </>
        ) : (
          <CompareNotesInput rows={sheetRows} compare={compare} setCompare={setCompare} setOpt={(r, patch) => setOpt(options.indexOf(r.opt), patch)}
            compareRows={compareRowsOf(isExt)} input={input} label={label} />
        )}
        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '0.7rem', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => saveQuote()} disabled={saving} style={btn(false)}><Save size={15} /> {saving ? '저장 중…' : quoteId ? '고친 내용 저장' : '견적 저장'}</button>
          <button type="button" onClick={printSheet} style={btn(true)}><Printer size={15} /> {isCompare ? '비교 견적서 인쇄 / PDF' : '인쇄하기 / PDF 다운로드'}</button>
        </div>
      </div>

      {/* 6. 연장 계약서 — 조건을 다 정한 뒤 누르도록 맨 아래에 안마다 한 줄로 둔다(대표님 2026-11-03 "중간에 있어 찾기 어렵다") */}
      {isExt && (
        <div id="extension-doc-card" style={{ ...card, border: '2px solid #2563eb' }} className="no-print">
          <div style={cardTitle}><FileSignature size={17} style={{ color: '#2563eb' }} /> 연장 계약서 만들기</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {rows.map((r, i) => {
              const why = extensionBlocked(r);
              const b = (solid) => ({ ...btn(false), opacity: why ? 0.5 : 1, ...(solid && !why ? { background: '#2563eb', color: '#fff', border: 'none' } : {}) });
              return (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', flexWrap: 'wrap', padding: '0.6rem 0.8rem', borderRadius: '8px', background: 'var(--bg-main)' }}>
                  <div style={{ flex: '1 1 260px', fontSize: '0.86rem' }}>
                    <b style={{ fontSize: '0.95rem' }}>{i + 1}안</b>
                    <span style={{ marginLeft: '0.6rem' }}>{r.calc.months || '-'}개월 · 월 <b>{won(r.calc.monthlyFee)}원</b> · {takeoverTextOf(r.opt) || `인수가 ${won(r.calc.takeoverPrice)}원`}{r.opt.maintenance ? ' · 정비 포함' : ''}</span>
                    {why && <div style={{ fontSize: '0.75rem', color: '#b45309', marginTop: '0.15rem' }}>{why}</div>}
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    {canWrite && (
                      <button type="button" title={why || '이 안으로 장기렌트 계약서를 만들어 전자계약서 화면에서 고쳐 쓰기'} onClick={() => writeExtensionContract(r, i)} disabled={docBusy === `w${i}`} style={b(true)}>
                        <FileSignature size={14} /> {docBusy === `w${i}` ? '만드는 중…' : '계약서 작성'}
                      </button>
                    )}
                    <button type="button" title={why || '이 안으로 연장 계약서 PDF 바로 받기'} onClick={() => downloadExtensionContract(r, i)} disabled={docBusy === i} style={b(false)}>
                      <FileDown size={14} /> {docBusy === i ? '만드는 중…' : '계약서 PDF'}
                    </button>
                    <button type="button" title={why || '서명 완료본을 올려 연장 반영'} onClick={() => { if (why) { showToast?.(why, 'error'); return; } setExtendWith(extensionTerms(r)); }} style={b(false)}>
                      <CalendarPlus size={14} /> 연장 반영
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <ol style={{ margin: '0.7rem 0 0', paddingLeft: '1.2rem', fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.7 }}>
            <li>고객이 고른 안의 <b>[계약서 작성]</b> → 전자계약서 화면에서 칸을 확인·수정하고 PDF를 받습니다. 고칠 것이 없으면 <b>[계약서 PDF]</b>로 바로 받아도 됩니다.</li>
            <li>모두싸인으로 서명을 받습니다.</li>
            <li>서명 완료본을 <b>[연장 반영]</b>에 올리면 새 계약번호로 연장되고 청구·원장에 반영됩니다. 작성한 계약서는 새 계약의 전자계약서가 됩니다.</li>
          </ol>
          <div style={{ marginTop: '0.3rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            연장 계약서는 약관 제2조③에 따라 신차와 같은 전체 계약서입니다(개인정보·신용조회 동의서는 갱신에도 유효해 다시 받지 않아도 됩니다).
          </div>
        </div>
      )}

      {/* 계약 만기 안내 비교표 (A4 한 장). 견적서와 같은 인쇄 틀을 쓰고, [비교표 인쇄]일 때만 이것을 찍는다 */}
      {isExt && car.contractId && (
        <div className="comparison-sheet-section maturity-sheet-section">
          <div className="print-fit-scroll m-fit-outer" ref={maturityOuterRef} style={{ overflowX: 'auto', ...maturityFit.outer }}>
            <div ref={maturityRef} className={`used-rent-print-area print-fit m-doc${maturityFit.outer ? ' m-fitted' : ''}`}
              style={{ width: `${SHEET_WIDTH_PX}px`, minHeight: `${SHEET_HEIGHT_PX}px`, margin: '0 auto', background: '#fff', padding: `${SHEET_MARGIN_PX}px`, color: '#000', fontFamily: "'Apple SD Gothic Neo', 'Malgun Gothic', '맑은 고딕', sans-serif", fontSize: '12.16px', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', overflow: 'visible', boxShadow: '0 0 0 1px var(--border-color)', ...maturityFit.inner }}>
              <MaturityCompareSheet car={car} m={maturityData} ext={maturityExt} thirdParty={maturity.thirdParty}
                repairKnown={Number(maturity.repair) > 0} multiCar={schedule.carCount > 1} createdBy={createdBy} tax={maturityTax} insurance={maturityInsurance} />
            </div>
          </div>
        </div>
      )}
      <style>{`@media print {
        body:not(.print-maturity) .maturity-sheet-section { display: none !important; }
        body.print-maturity .used-quote-view > .comparison-sheet-section:not(.maturity-sheet-section) { display: none !important; }
      }`}</style>

      {/* 7. 고객용 견적서 (A4 한 장) */}
      {/* comparison-sheet-section: 인쇄 때 이것만 남기는 견적서 공통 틀(QuoteInputView의 인쇄 규칙) */}
      <div className="comparison-sheet-section">
      <div className="print-fit-scroll m-fit-outer" ref={sheetOuterRef} style={{ overflowX: 'auto', ...fit.outer }}>
        <div ref={sheetRef} className={`used-rent-print-area print-fit m-doc${fit.outer ? ' m-fitted' : ''}`}
          style={{ width: `${SHEET_WIDTH_PX}px`, height: `${SHEET_HEIGHT_PX}px`, margin: '0 auto', background: '#fff', padding: `${SHEET_MARGIN_PX}px`, color: '#000', fontFamily: "'Apple SD Gothic Neo', 'Malgun Gothic', '맑은 고딕', sans-serif", fontSize: '12.16px', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', overflow: 'hidden', boxShadow: '0 0 0 1px var(--border-color)', ...fit.inner }}>
          {isCompare
            ? <UsedRentCompareSheet kind={kind} car={car} rows={sheetRows} compare={compare} createdBy={createdBy} />
            : <UsedRentSheet kind={kind} car={car} rows={sheetRows} remark={remark} createdBy={createdBy} />}
        </div>
      </div>
      </div>

      {closeMode && (
        <ContractCloseDialog contractId={car.contractId} initialMode={closeMode} showToast={showToast}
          onClose={() => setCloseMode('')}
          onDone={() => loadChoice(car.contractId)} />
      )}

      {extendWith && (
        <ContractExtendDialog contractId={car.contractId} initial={extendWith} showToast={showToast}
          onClose={() => setExtendWith(null)}
          onDone={(c) => showToast?.(`${c?.contractNo || ''} 연장 계약이 만들어졌습니다.`, 'success')} />
      )}

      {listOpen && (
        <div onClick={() => setListOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '6vh 16px' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#fff', borderRadius: '12px', width: 'min(720px, 100%)', maxHeight: '80vh', overflowY: 'auto', boxShadow: '0 20px 40px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14.4px 17.6px', borderBottom: '1px solid var(--border-color)', fontWeight: 800 }}>
              저장한 {K.saved}
              <button type="button" onClick={() => setListOpen(false)} style={{ border: 'none', background: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            {!list.length ? (
              <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>저장한 {K.saved}이 없습니다.</div>
            ) : list.map((q) => (
              <button key={q._id} type="button" onClick={() => loadQuote(q)}
                style={{ display: 'flex', width: '100%', gap: '11.2px', padding: '9.6px 17.6px', border: 'none', borderBottom: '1px solid var(--border-color)', background: '#fff', cursor: 'pointer', textAlign: 'left', fontSize: '13.6px' }}>
                <span style={{ color: 'var(--text-muted)', minWidth: '84px' }}>{kstYmd(q.createdAt)}</span>
                <b style={{ minWidth: '120px' }}>{q.customerName || '-'}</b>
                <span style={{ flex: 1 }}>{q.vehicleModel} {q.vehicleSpec || ''}</span>
                <span style={{ color: 'var(--text-muted)' }}>{(q.monthlyEstimates || []).map((m) => `${m.termMonths}개월 ${won(m.monthlyFee)}`).join(' / ')}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 고객에게 건네는 중고렌트 견적서 한 장. 엑셀 '고객용' 시트와 같은 항목을 장기렌터카 견적서 모양으로 그린다.
 * 신차 견적서의 예상납기·색상 자리에 차량번호와 색상(외장/내장)을 넣는다. 차량가격 칸은 신차가격이다.
 * 계약 연장 견적서는 색상 대신 연장 시작일과 최초등록일을 넣고, 차량가격 칸은 현재 인수가다.
 */
function UsedRentSheet({ kind, car, rows, remark, createdBy }) {
  const K = USED_KINDS[kind] || USED_KINDS.중고렌트;
  const isExt = kind === '계약연장';
  const cellHead = { background: '#dcdcdc', padding: '4px 6px', fontWeight: '700', border: '1px solid #000', textAlign: 'center' };
  const cell = { padding: '4px 6px', border: '1px solid #000' };
  const today = todayYmd();
  const first = rows[0];
  // 중고렌트 견적서에는 중고차 가격(평가액) 대신 신차가격을 찍는다. 중고차 가격은 계산에만 쓴다(대표님 2026-12-14).
  // 보증금·선수금·인수가 비율도 견적서에 찍힌 차량가격(신차가격) 기준으로 맞춘다.
  const sheetPrice = isExt ? Number(car.usedPrice) || 0 : Number(car.newCarPrice) || 0;
  const rate = (n) => (sheetPrice > 0 ? `${Math.round((n / sheetPrice) * 100)}%` : '-');
  const colorText = [car.exteriorColor && `외장 ${car.exteriorColor}`, car.interiorColor && `내장 ${car.interiorColor}`].filter(Boolean).join(' / ');
  const quoteNo = `RU-${today.replace(/-/g, '').substring(2)}-${String(Math.max(0, Math.round((first?.calc.profit || 0) / 10000))).padStart(3, '0')}`;

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6.4px', borderBottom: '2.5px double #000', paddingBottom: '9.6px' }}>
        <div style={{ width: '150px' }}><span style={{ fontSize: '17.6px', fontWeight: '800', color: '#111e38' }}>(주)렌트베네핏</span></div>
        <h2 style={{ fontSize: '28.8px', fontWeight: '800', color: '#111e38', margin: 0, letterSpacing: '2px', flex: 1, textAlign: 'center' }}>{K.title}</h2>
        <div style={{ display: 'flex', justifyContent: 'flex-end', width: '150px' }}><img src="/logo.png" alt="RENT BENefit" style={{ maxWidth: '120px', height: 'auto' }} /></div>
      </div>

      <div style={{ display: 'flex', gap: '16px', marginBottom: '4.8px' }}>
        <table style={{ width: '50%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '11.84px' }}>
          <tbody>
            <tr><td style={{ ...cellHead, width: '25%' }}>고객명</td><td style={{ ...cell, fontWeight: '700', fontSize: '12.48px' }}>{car.partyName || '-'} 귀하</td></tr>
            <tr><td style={cellHead}>차종</td><td style={{ ...cell, fontWeight: '600', fontSize: '11.52px' }}>{car.carModel || '차종 미입력'}</td></tr>
            <tr><td style={cellHead}>차량번호</td><td style={{ ...cell, fontWeight: '700' }}>{car.plateNo || '-'}{isExt && car.registrationDate ? <span style={{ fontWeight: 500, fontSize: '11.2px' }}> (최초등록 {car.registrationDate})</span> : null}</td></tr>
            {/* 연장 견적서에는 계약 가능 기간(차령 한도)을 넣지 않는다(대표님 2026-11-02). 한도는 화면에서만 본다 */}
            {isExt ? (
              <tr><td style={cellHead}>연장 시작일</td><td style={{ ...cell, fontWeight: '700' }}>{car.startDate || '-'}</td></tr>
            ) : (
              // 중고렌트 견적서는 계약 가능 기간·최초등록 대신 차량 색상을 넣는다(대표님 2026-12-14). 차령 한도는 화면에서만 본다
              <tr><td style={cellHead}>색상</td><td style={{ ...cell, fontWeight: '600', fontSize: '11.52px' }}>{colorText || '-'}</td></tr>
            )}
            {isExt ? (
              <tr>
                <td style={cellHead}>현재 계약</td>
                <td style={{ ...cell, fontSize: '11.2px' }}>
                  {car.contractNo || '-'} · 만기 {car.contractEnd || '-'} · 월 {won(car.currentMonthlyFee)}원
                </td>
              </tr>
            ) : (
              <tr><td style={cellHead}>옵션</td><td style={{ ...cell, fontSize: '11.2px', color: '#d9534f', fontWeight: '600' }}>{car.options || '-'}</td></tr>
            )}
          </tbody>
        </table>
        <table style={{ width: '50%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '11.84px' }}>
          <tbody>
            <tr><td style={{ ...cellHead, width: '25%' }}>작성일</td><td style={{ ...cell, textAlign: 'center' }}>{today}</td></tr>
            <tr><td style={{ ...cellHead, whiteSpace: 'nowrap' }}>견적서 보관 기간</td><td style={{ ...cell, textAlign: 'center' }}>작성일로부터 10일 간 보관</td></tr>
            <tr><td style={cellHead}>견적 번호</td><td style={{ ...cell, textAlign: 'center', fontWeight: '600' }}>{quoteNo}</td></tr>
            <tr><td style={cellHead}>담당자</td><td style={{ ...cell, textAlign: 'center', fontWeight: '700' }}>{createdBy} 팀장</td></tr>
            <tr>
              <td style={cellHead}>연락처</td>
              <td style={{ padding: '2px 6px', border: '1px solid #000', fontSize: '11.2px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>TEL</span><span>02-547-0303 / 010-9061-3000</span></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dotted #ccc', paddingTop: '1px', marginTop: '1px' }}><span>FAX</span><span>02-529-3303</span></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dotted #ccc', paddingTop: '1px', marginTop: '1px' }}><span>E-Mail</span><span style={{ color: '#0056b3', textDecoration: 'underline' }}>rent@sdibenefit.com</span></div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div style={{ background: '#fafafa', border: '1px solid #adadad', padding: '4px 10px', fontSize: '10.88px', color: '#333', marginBottom: '4.8px', borderRadius: '4px', lineHeight: '1.3' }}>
        <div style={{ fontWeight: '700', textAlign: 'center', marginBottom: '1px' }}>• 매출액 10억 이하인 경우 및 최근 2개년 재무제표 미제출시에 한함 •</div>
        <div>1. 기업의 신용도 판단 목적으로 대표자의 개인신용정보를 조회할 경우, 렌트베네핏은 해당 기업의 대표자에게 조회 사실 및 이유 등을 사전 고지하여야 합니다.</div>
        <div>2. 렌트베네핏에 장기 견적을 요청한 업무담당자께서는 귀사의 대표자에게 신용조회가 발생할 수 있음을 반드시 사전 보고해 주시기 바랍니다.</div>
      </div>

      <table style={{ width: '100%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '11.84px', marginBottom: '1.6px' }}>
        <thead>
          <tr style={{ background: '#dcdcdc', borderBottom: '1.5px solid #000' }}>
            {[['구분', '6%'], ['차종', '32%'], ['수량', '6%'], ['계약기간', '8%'], [K.sheetPriceHead, '12%'], ['보증금', '9%'], ['선수금', '9%'], ['인수가', '9%'], ['월대여료', '11%']].map(([t, w]) => (
              <th key={t} style={{ width: w, padding: '4px 2px', border: '1px solid #000', fontWeight: '700', textAlign: 'center' }}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[0, 1, 2, 3].map((index) => {
            const r = rows[index];
            if (!r) {
              return (
                <React.Fragment key={index}>
                  <tr style={{ height: '22.4px' }}>
                    <td rowSpan={2} style={{ textAlign: 'center', border: '1px solid #000', fontWeight: '700', background: '#fafafa', color: '#ccc' }}>{index + 1}</td>
                    {Array.from({ length: 8 }).map((_, k) => <td key={k} style={{ border: '1px solid #000' }}></td>)}
                  </tr>
                  <tr className="quote-sub-row" style={{ height: '17.6px' }}>
                    <td style={{ border: '1px solid #000' }}></td><td colSpan={3} style={{ border: '1px solid #000' }}></td>
                    {Array.from({ length: 4 }).map((_, k) => <td key={k} style={{ border: '1px solid #000' }}></td>)}
                  </tr>
                </React.Fragment>
              );
            }
            const { calc, opt } = r;
            const num = { textAlign: 'right', padding: '4px 4px', border: '1px solid #000' };
            const sub = { textAlign: 'right', padding: '2px 4px', border: '1px solid #000', color: '#555', fontWeight: '600' };
            return (
              <React.Fragment key={index}>
                <tr style={{ height: '24px' }}>
                  <td rowSpan={2} style={{ textAlign: 'center', padding: '4px 2px', border: '1px solid #000', fontWeight: '700', background: '#fafafa' }}>{index + 1}</td>
                  <td style={{ padding: '4px 4px', border: '1px solid #000', fontWeight: '700', fontSize: '11.2px' }}>{car.carModel}</td>
                  <td style={{ textAlign: 'center', border: '1px solid #000' }}>1</td>
                  <td style={{ textAlign: 'center', border: '1px solid #000' }}>{calc.months}</td>
                  <td style={num}>{won(isExt ? calc.usedPrice : car.newCarPrice)}</td>
                  <td style={num}>{won(calc.deposit)}</td>
                  <td style={num}>{won(calc.advancePayment)}</td>
                  <td style={takeoverTextOf(opt) ? { ...num, textAlign: 'center', fontWeight: 700, fontSize: '10.88px' } : num}>{takeoverTextOf(opt) || won(calc.takeoverPrice)}</td>
                  <td style={{ ...num, fontWeight: '700', color: '#111e38' }}>{won(calc.monthlyFee)}</td>
                </tr>
                <tr className="quote-sub-row" style={{ fontSize: '10.56px', height: '19.2px' }}>
                  <td style={{ padding: '2px 4px', border: '1px solid #000', color: '#555' }}>정비 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; <strong>{opt.maintenance ? '가입' : '미가입'}</strong></td>
                  <td colSpan={3} style={{ border: '1px solid #000' }}></td>
                  <td style={sub}>{rate(calc.deposit)}</td>
                  <td style={sub}>{rate(calc.advancePayment)}</td>
                  <td style={sub}>{takeoverTextOf(opt) ? '' : rate(calc.takeoverPrice)}</td>
                  <td style={{ border: '1px solid #000' }}></td>
                </tr>
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
      <div style={{ textAlign: 'right', fontSize: '9.92px', color: '#555', marginBottom: '3.2px', fontWeight: '600' }}>
        대당 / {isExt ? '현재 인수가 기준' : '차량가격: 신차 가격'} / 월대여료 : VAT포함
      </div>

      <div style={{ background: '#fdfbfa', border: '1px dashed #ad885c', padding: '4px 8px', fontSize: '10.56px', color: '#555', marginBottom: '4.8px', lineHeight: '1.35' }}>
        <div>• 상기 견적 금액은 운용대수(계약대수/차량보유대수), 차량가 변동 또는 정부 시책에 따라 변동될 수 있습니다.</div>
        <div>• 선납금을 선택하신 경우, 상기 월대여료는 선납금을 계약기간으로 균등하게 나눈 금액을 <b>이미 차감한 실제 매월 납부 금액</b>입니다.</div>
        {isExt && <div>• 연장 계약은 {car.startDate || '현재 계약 만기일'}부터 시작하며, 현재 계약의 보증금은 연장 계약으로 그대로 승계됩니다.</div>}
      </div>

      <div style={{ display: 'flex', gap: '9.6px', marginBottom: '4.8px' }}>
        <div style={{ width: '50%', display: 'flex', flexDirection: 'column', gap: '6.4px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '10.88px' }}>
            <thead><tr style={{ background: '#dcdcdc', borderBottom: '1px solid #000' }}><th style={{ padding: '3px', fontWeight: '700' }}>월대여료 포함사항</th></tr></thead>
            <tbody>
              <tr>
                <td style={{ padding: '4px 6px', border: '1px solid #000', lineHeight: '1.4', fontWeight: '500' }}>
                  <div>• 보험료, 차량 검사비, 세금, 공과금 전부 포함</div>
                  <div>• 차량점검, 수리 / 소모품 교체 비용 등 불포함</div>
                  <div>• 유류비, 세차비, 과태료, 범칙금은 임차인 부담</div>
                </td>
              </tr>
            </tbody>
          </table>
          <table style={{ width: '100%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '10.56px' }}>
            <thead><tr style={{ background: '#dcdcdc', borderBottom: '1px solid #000' }}><th colSpan={4} style={{ padding: '3px', fontWeight: '700' }}>보험 가입 내용</th></tr></thead>
            <tbody>
              {[
                ['운전 범위', '임직원', '운전자 연령', '만26세'],
                ['대 인', '무 제 한'], ['대 물', '2 억 원'], ['자 기 신 체', '사상 1억 / 부상 1500만'],
                ['자기부담금(CMD)', '30만원'], ['무보험차상해', '2억원 / 1인당'], ['긴급출동', '5회/년']
              ].map((r) => (
                <tr key={r[0]}>
                  <td style={{ width: '22%', background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700', whiteSpace: 'nowrap' }}>{r[0]}</td>
                  {r.length === 4 ? (
                    <>
                      <td style={{ width: '28%', padding: '2px 4px', border: '1px solid #000', textAlign: 'center' }}>{r[1]}</td>
                      <td style={{ width: '22%', background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>{r[2]}</td>
                      <td style={{ width: '28%', padding: '2px 4px', border: '1px solid #000', textAlign: 'center' }}>{r[3]}</td>
                    </>
                  ) : <td colSpan={3} style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '600' }}>{r[1]}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ width: '50%', display: 'flex', flexDirection: 'column', gap: '3.2px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '10.88px' }}>
            <thead><tr style={{ background: '#dcdcdc', borderBottom: '1px solid #000' }}><th colSpan={2} style={{ padding: '3px', fontWeight: '700' }}>대여 조건</th></tr></thead>
            <tbody>
              <tr>
                <td style={{ width: '40%', background: '#fafafa', padding: '3px 6px', border: '1px solid #000', fontWeight: '700' }}>• 약정주행거리</td>
                <td style={{ padding: '3px 6px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>{first ? `${won(first.opt.mileage)} km/년` : '-'}</td>
              </tr>
              <tr><td style={{ background: '#fafafa', padding: '3px 6px', border: '1px solid #000', fontWeight: '700' }}>• 중도해지 수수료율</td><td style={{ padding: '3px 6px', border: '1px solid #000', textAlign: 'center', fontWeight: '600' }}>35%</td></tr>
              <tr><td style={{ background: '#fafafa', padding: '3px 6px', border: '1px solid #000', fontWeight: '700' }}>• 연체 이율</td><td style={{ padding: '3px 6px', border: '1px solid #000', textAlign: 'center', fontWeight: '600' }}>연 25%</td></tr>
            </tbody>
          </table>
          <table style={{ width: '100%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '10.56px' }}>
            <thead><tr style={{ background: '#dcdcdc', borderBottom: '1px solid #000' }}><th colSpan={3} style={{ padding: '3px', fontWeight: '700' }}>차량 관리 서비스</th></tr></thead>
            <tbody>
              <tr>
                <td rowSpan={3} style={{ width: '22%', background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700', whiteSpace: 'nowrap' }}>기본제공 사항</td>
                <td style={{ width: '53%', padding: '2px 4px', border: '1px solid #000' }}>• 차량 법정 검사 대행</td>
                <td style={{ width: '25%', padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>가입</td>
              </tr>
              <tr><td style={{ padding: '2px 4px', border: '1px solid #000' }}>• 차량사고시 사고처리 및 사고수리</td><td style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>자기부담금</td></tr>
              <tr><td style={{ padding: '2px 4px', border: '1px solid #000' }}>• 차량사고/고장시 긴급 출동서비스</td><td style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>5회/년</td></tr>
              <tr style={{ background: '#dcdcdc' }}><th colSpan={3} style={{ padding: '3px', fontWeight: '700', borderTop: '1.5px solid #000', borderBottom: '1px solid #000' }}>정비 서비스</th></tr>
              {[
                ['• 순회정비 차량을 이용한 정기 순회점검', first?.opt.maintenance ? '가입' : '미가입'],
                ['• 일반정비(고장수리) 서비스', first?.opt.maintenance ? '가입' : '미가입'],
                ['• 소모품 교환(오일류, 배터리, 기타)', first?.opt.maintenance ? '가입' : '미가입'],
                ['• 타이어 교체', first?.opt.maintenance && first.calc.tireCount > 0 ? `${first.calc.tireCount}본 제공` : '미제공']
              ].map(([t, v], k) => (
                <tr key={t}>
                  {k === 0 && <td rowSpan={4} style={{ width: '22%', background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700', whiteSpace: 'nowrap' }}>서비스별 적용사항</td>}
                  <td style={{ padding: '2px 4px', border: '1px solid #000' }}>{t}</td>
                  <td style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 남은 세로 공간을 비고·특약사항이 가져간다 */}
      <div style={{ display: 'flex', gap: '9.6px', marginBottom: '4.8px', flex: 1, minHeight: '80px' }}>
        <div style={{ width: '50%', display: 'flex', flexDirection: 'column', border: '1.5px solid #000', fontSize: '10.88px' }}>
          <div style={{ background: '#dcdcdc', borderBottom: '1px solid #000', padding: '3px', fontWeight: '700', textAlign: 'center' }}>비고</div>
          <div style={{ flex: 1, padding: '5px 8px', color: '#333', whiteSpace: 'pre-wrap', lineHeight: '1.4', overflow: 'hidden' }}>{remark}</div>
        </div>
        <div style={{ width: '50%', display: 'flex', flexDirection: 'column', border: '1.5px solid #000', fontSize: '10.56px' }}>
          <div style={{ background: '#dcdcdc', borderBottom: '1px solid #000', padding: '3px', fontWeight: '700', textAlign: 'center', fontSize: '10.88px' }}>특약사항</div>
          <div style={{ flex: 1, padding: '5px 8px', lineHeight: '1.4', color: '#333', overflow: 'hidden' }}>
            <div>• 계약 종료 후 인수하시는 경우 이전등록 비용(취득세 등)은 인수자 부담입니다.</div>
            <div style={{ marginTop: '2px' }}>• 전기차의 대차는 내연기관 차량으로 제공됩니다.</div>
          </div>
        </div>
      </div>

      <div style={{ border: '1px solid #000', padding: '4px 8px', fontSize: '10.88px', marginBottom: '6.4px', display: 'flex', gap: '6.4px', lineHeight: '1.25' }}>
        <div style={{ fontWeight: '800', whiteSpace: 'nowrap' }}>계약시 필요서류</div>
        <div style={{ color: '#333' }}><strong>• 법인:</strong> 법인등기부등본(원본), 법인인감증명서(원본), 사업자등록증(사본), 사용인감사용시 사용인감계, 대리인 날인시 위임장, CMS통장사본</div>
      </div>

      <div style={{ textAlign: 'center', marginTop: '3.2px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.6px' }}>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'baseline', gap: '19.2px' }}>
          <span style={{ fontSize: '17.6px', fontWeight: '800', letterSpacing: '2px', color: '#111e38' }}>주식회사 렌트베네핏</span>
          <span style={{ fontSize: '16px', fontWeight: '800', color: '#111e38' }}>대표이사 신 동 일</span>
        </div>
        <div style={{ fontSize: '11.2px', fontWeight: '800', letterSpacing: '3px', color: '#ad885c', marginTop: '3.2px' }}>TOTAL CAR PREMIUM SOLUTION</div>
      </div>
    </>
  );
}

/**
 * 비교 견적서(조건비교표) 줄. 신차 비교 견적서와 같은 항목·순서다.
 * 화면의 비고 입력칸과 문서가 같은 목록을 써서 줄 이름이 어긋나지 않게 한다.
 */
const compareRowsOf = (isExt) => [
  { key: 'price', label: isExt ? '현재 인수가' : '차량가격' },
  { key: 'deposit', label: '보증금' },
  { key: 'advance', label: '선수금' },
  { key: 'takeover', label: '인수가' },
  { key: 'upfront', label: isExt ? '계약 시 납입액' : '출고전 납입액' },
  { key: 'monthly', label: '월 납입액' },
  { key: 'months', label: '기간(개월)' },
  { key: 'monthlyTotal', label: '월 납입액계' },
  { key: 'afterEnd', label: '종료 후 납입액' },
  { key: 'total', label: '총구입가' },
  { key: 'mileage', label: '약정운행거리(년)' },
  { key: 'maintenance', label: '정비' },
  { key: 'note', label: '특이사항' }
];

/** 비교 견적서에 들어갈 특이사항(안별·통합)과 오른쪽 비고 열(항목별·통합)을 받는 칸 */
function CompareNotesInput({ rows, compare, setCompare, setOpt, compareRows, input, label }) {
  const set = (patch) => setCompare((p) => ({ ...p, ...patch }));
  const modeBtns = (value, onPick, choices) => (
    <span style={{ display: 'flex', gap: '0.25rem', marginLeft: 'auto' }}>
      {choices.map(([v, text]) => (
        <button key={v} type="button" onClick={() => onPick(v)}
          style={{ padding: '0.2rem 0.6rem', borderRadius: '5px', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', border: value === v ? 'none' : '1px solid var(--border-color)', background: value === v ? 'var(--primary)' : '#fff', color: value === v ? '#fff' : 'var(--text-muted)' }}>{text}</button>
      ))}
    </span>
  );
  const head = (title, hint, btns) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
      <span style={{ fontSize: '0.85rem', fontWeight: 800, color: 'var(--text-bright)' }}>{title}</span>
      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{hint}</span>
      {btns}
    </div>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div>
        {head('특이사항', compare.noteMode === 'merged' ? '비교 견적서 맨 아래 줄을 한 칸으로 합쳐 표시합니다' : '비교 견적서 맨 아래 줄에 안별로 표시합니다',
          modeBtns(compare.noteMode, (v) => set({ noteMode: v }), [['merged', '통합'], ['option', '안별']]))}
        {compare.noteMode === 'merged' ? (
          <textarea rows={3} value={compare.mergedNote} onChange={(e) => set({ mergedNote: e.target.value })} placeholder="특이사항 입력 (안 구분 없이 하나로 표시)" style={{ ...input, resize: 'vertical' }} />
        ) : !rows.length ? (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>견적서에 넣을 안을 먼저 만들어 주세요.</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(rows.length, 4)}, 1fr)`, gap: '0.6rem' }}>
            {rows.map((r, i) => (
              <div key={i}>
                <span style={label}>{i + 1}안 · {r.calc.months}개월</span>
                <textarea rows={3} value={r.opt.specialNote || ''} onChange={(e) => setOpt(r, { specialNote: e.target.value })} placeholder="특이사항 입력" style={{ ...input, resize: 'vertical' }} />
              </div>
            ))}
          </div>
        )}
      </div>
      <div>
        {head('비고', compare.remarkMode === 'merged' ? '오른쪽 비고 열을 한 칸으로 합쳐 표시합니다' : '오른쪽 비고 열에 항목마다 표시합니다 (비우면 -)',
          modeBtns(compare.remarkMode, (v) => set({ remarkMode: v }), [['merged', '통합'], ['row', '항목별']]))}
        {compare.remarkMode === 'merged' ? (
          <textarea rows={4} value={compare.remarkMerged} onChange={(e) => set({ remarkMerged: e.target.value })} placeholder="예: 보증금 승계 · 종료 후 인수 시 이전등록비 별도" style={{ ...input, resize: 'vertical' }} />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.4rem 0.8rem' }}>
            {compareRows.map((row) => (
              <label key={row.key} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ ...label, marginBottom: 0, minWidth: '104px' }}>{row.label}</span>
                <input value={compare.remarks?.[row.key] || ''} onChange={(e) => set({ remarks: { ...compare.remarks, [row.key]: e.target.value } })}
                  placeholder="-" style={{ ...input, padding: '0.3rem 0.45rem' }} />
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 고객에게 건네는 중고렌트·연장 비교 견적서 한 장(A4 세로). 신차 비교 견적서(차량 조건비교표)와 같은 모양이다.
 * 차량가격은 견적서와 같은 기준(중고렌트 = 신차가격, 연장 = 현재 인수가), 비율도 그 값 기준이다.
 */
function UsedRentCompareSheet({ kind, car, rows, compare, createdBy }) {
  const K = USED_KINDS[kind] || USED_KINDS.중고렌트;
  const isExt = kind === '계약연장';
  const today = todayYmd();
  const sheetPrice = isExt ? Number(car.usedPrice) || 0 : Number(car.newCarPrice) || 0;
  const rate = (n) => (sheetPrice > 0 ? `${Math.round((n / sheetPrice) * 100)}%` : '-');
  const quoteNo = `RU-${today.replace(/-/g, '').substring(2)}-${String(Math.max(0, Math.round((rows[0]?.calc.profit || 0) / 10000))).padStart(3, '0')}`;
  const list = compareRowsOf(isExt);
  const GOLD = '#ad885c';
  const NAVY = '#111e38';
  const headCell = { background: NAVY, color: '#fff', borderBottom: `1px solid ${GOLD}`, borderRight: `1px solid ${GOLD}`, textAlign: 'center' };
  const muted = { textAlign: 'center', color: '#94a3b8' };

  const values = (r) => {
    const { calc, opt } = r;
    const text = takeoverTextOf(opt);
    const deposit = Number(calc.deposit) || 0;
    const advance = Number(calc.advancePayment) || 0;
    const monthlyTotal = (Number(calc.monthlyFee) || 0) * (Number(calc.months) || 0);
    const after = (Number(calc.takeoverPrice) || 0) - deposit;
    return {
      price: [won(isExt ? calc.usedPrice : car.newCarPrice)],
      deposit: deposit > 0 ? [won(deposit)] : ['-', muted],
      advance: advance > 0 ? [won(advance)] : ['-', muted],
      takeover: text ? [text, { textAlign: 'center', fontWeight: 700, color: '#b45309' }] : [won(calc.takeoverPrice)],
      upfront: [won(deposit + advance), { fontWeight: 800, color: NAVY }],
      monthly: [won(calc.monthlyFee), { fontWeight: 800, fontSize: '15.2px', color: NAVY }],
      months: [calc.months],
      monthlyTotal: [won(monthlyTotal), { fontWeight: 600 }],
      // 인수 없이 반납하는 안은 만기에 낼 돈이 없고 보증금만 돌려받는다
      afterEnd: text
        ? [deposit > 0 ? `보증금 반환 (${won(deposit)})` : '-', { textAlign: 'center' }]
        : after < 0 ? [`보증금 반환 (${won(-after)})`, { textAlign: 'center' }] : [won(after)],
      total: [
        <>{won(advance + monthlyTotal + (text ? 0 : Number(calc.takeoverPrice) || 0))}{text && <div style={{ fontSize: '9pt', fontWeight: 600, color: '#b45309' }}>반납 시 총 비용</div>}</>,
        { fontWeight: 800, fontSize: '15.2px' }
      ],
      mileage: [`${won(opt.mileage || 20000)}km`],
      maintenance: [opt.maintenance ? '가입' : '미가입', { textAlign: 'center' }]
    };
  };
  const vals = rows.map(values);
  const noteCell = { verticalAlign: 'top', whiteSpace: 'pre-wrap', lineHeight: 1.35, textAlign: 'left', padding: '10px', fontSize: '12.5px' };

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '22px', marginTop: '4.8px', borderBottom: `2px solid ${GOLD}`, paddingBottom: '9.6px' }}>
        <div style={{ width: '150px' }}><span style={{ fontSize: '17.6px', fontWeight: 800, color: NAVY }}>(주)렌트베네핏</span></div>
        <h2 style={{ fontWeight: 800, fontSize: '27.2px', color: NAVY, margin: 0, letterSpacing: '1px', flex: 1, textAlign: 'center' }}>{K.compareTitle}</h2>
        <div style={{ display: 'flex', justifyContent: 'flex-end', width: '150px' }}><img src="/logo.png" alt="RENT BENefit" style={{ height: '32px', width: 'auto', objectFit: 'contain' }} /></div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '16px', color: NAVY, fontSize: '15.68px', fontWeight: 700 }}>
        <div>
          <div><span style={{ color: GOLD, marginRight: '9.6px' }}>수신</span>{car.partyName || '-'} 귀하</div>
          <div style={{ fontSize: '13.6px', fontWeight: 600, color: '#555', marginTop: '4px' }}>
            차량번호 {car.plateNo || '-'}
            {isExt
              ? <> · 연장 시작일 {car.startDate || '-'}{car.contractNo ? ` · 현재 계약 ${car.contractNo}` : ''}</>
              : <>{car.registrationDate ? ` · 최초등록 ${car.registrationDate}` : ''}{car.exteriorColor ? ` · 외장 ${car.exteriorColor}` : ''}</>}
          </div>
        </div>
        <div style={{ color: '#555', fontWeight: 500, fontSize: '14.4px', textAlign: 'right' }}>
          <div>작성일 {today}</div>
          <div>견적번호 {quoteNo}</div>
          <div>담당자 {createdBy} 팀장</div>
        </div>
      </div>

      <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: '14.08px', color: '#334155', background: '#fff', borderTop: `3px solid ${NAVY}`, borderBottom: `3px solid ${NAVY}` }}>
        <colgroup>
          <col style={{ width: '140px' }} />
          {rows.map((_, i) => <col key={i} />)}
          <col style={{ width: '150px' }} />
        </colgroup>
        <thead>
          <tr>
            <th rowSpan={2} style={{ ...headCell, fontWeight: 800, fontSize: '15.2px' }}>구 분</th>
            <th colSpan={Math.max(1, rows.length)} style={{ ...headCell, fontWeight: 800, fontSize: '16px', padding: '16px 8px', letterSpacing: '0.5px' }}>
              {car.carModel || '차종 미입력'}
            </th>
            <th rowSpan={2} style={{ ...headCell, borderRight: 'none', fontWeight: 800, fontSize: '15.2px' }}>비고</th>
          </tr>
          <tr>
            {rows.length ? rows.map(({ calc, opt }, i) => (
              <th key={i} style={{ ...headCell, padding: '11px 8px', fontWeight: 700 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5.6px', fontSize: '11pt', fontWeight: 800, lineHeight: 1.3, whiteSpace: 'nowrap' }}>
                  <span style={{ background: GOLD, color: '#fff', padding: '1.6px 6.4px', borderRadius: '4px' }}>{i + 1}안</span>
                  <span>{calc.months}개월</span>
                </div>
                <div style={{ fontSize: '9pt', fontWeight: 500, color: '#cbd5e1', lineHeight: 1.6, marginTop: '4px' }}>
                  <div>보증금 {rate(calc.deposit)}</div>
                  <div>선수금 {rate(calc.advancePayment)}</div>
                  <div>{takeoverTextOf(opt) || `인수가 ${rate(calc.takeoverPrice)}`}</div>
                </div>
              </th>
            )) : <th style={{ ...headCell, padding: '11px 8px' }}>-</th>}
          </tr>
        </thead>
        <tbody>
          {list.map((row, k) => {
            const bg = k % 2 ? '#f9f8f6' : '#ffffff';
            const line = row.key === 'total' ? { borderTop: `2px solid ${GOLD}`, borderBottom: `2px solid ${GOLD}` } : {};
            const cellBase = { padding: '11px 10px', borderBottom: '1px solid #e9e6e0', borderRight: `1px solid ${GOLD}`, background: bg };
            let cells;
            if (row.key === 'note') {
              cells = compare.noteMode === 'merged'
                ? [<td key="m" colSpan={Math.max(1, rows.length)} style={{ ...cellBase, ...noteCell }}>{compare.mergedNote?.trim() || '-'}</td>]
                : (rows.length ? rows : [null]).map((r, i) => <td key={i} style={{ ...cellBase, ...noteCell }}>{r?.opt.specialNote?.trim() || '-'}</td>);
            } else {
              cells = (rows.length ? vals : [null]).map((v, i) => {
                const [content, extra] = v ? v[row.key] : ['-', muted];
                return <td key={i} style={{ ...cellBase, textAlign: 'right', paddingRight: '24px', fontWeight: 500, fontVariantNumeric: 'tabular-nums', ...extra }}>{content}</td>;
              });
            }
            // 비고 열: 항목별이면 줄마다, 통합이면 첫 줄에서 아래 끝까지 한 칸
            let remarkCell = null;
            if (compare.remarkMode === 'merged') {
              if (k === 0) remarkCell = <td rowSpan={list.length} style={{ ...cellBase, borderRight: 'none', background: '#fff', ...noteCell, color: '#333' }}>{compare.remarkMerged?.trim() || ''}</td>;
            } else {
              const t = compare.remarks?.[row.key]?.trim();
              remarkCell = <td style={{ ...cellBase, borderRight: 'none', fontSize: '12.5px', lineHeight: 1.35, whiteSpace: 'pre-wrap', ...(t ? { color: '#333', textAlign: 'left' } : muted) }}>{t || '-'}</td>;
            }
            return (
              <tr key={row.key} style={line}>
                <td style={{ ...cellBase, color: NAVY, fontWeight: 800, textAlign: 'center', whiteSpace: 'nowrap', padding: '11px 12px' }}>{row.label}</td>
                {cells}
                {remarkCell}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div style={{ textAlign: 'right', fontSize: '11px', color: '#555', marginTop: '6px', fontWeight: 600 }}>
        대당 / {isExt ? '차량가격: 현재 인수가' : '차량가격: 신차 가격'} / 월 납입액: VAT 포함
      </div>

      <div style={{ flex: 1 }} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '20px', fontSize: '12.48px', color: '#777', fontWeight: 500, borderTop: '1px solid #e9e6e0', paddingTop: '14px' }}>
        <div>본 비교표는 계약 조건에 따라 변동될 수 있습니다. · TEL 02-547-0303 · rent@sdibenefit.com</div>
        <div style={{ color: GOLD, fontWeight: 800, letterSpacing: '2px', fontSize: '13.6px' }}>RENT BENEFIT</div>
      </div>
    </>
  );
}

export default UsedRentQuoteView;
