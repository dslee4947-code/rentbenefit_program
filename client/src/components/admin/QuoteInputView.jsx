import React, { useState, useEffect, useRef } from 'react';
import { printFitted, makeFittedPdf, makeFittedImage, PRINT_MARGIN_MM } from '../../utils/printFit.js';
import { downloadComparisonExcel } from '../../utils/comparisonExcel.js';
import usePhoneFit, { phoneFitStyles } from '../../utils/usePhoneFit.js';
import { Sparkles, Save, ArrowRight, UserPlus, Users, Car, Coins, Settings, HelpCircle, CheckCircle, Plus, Trash2, FolderOpen, X, Search, List, Edit, ChevronLeft, ChevronRight, Mail } from 'lucide-react';
import { formatCustomerName, cleanSpecValue, extractQuoteVehicleDetail } from '../../utils/format.js';
import { useDraggableDialog, DIALOG_TOP } from './useDraggableDialog.js';
import { useSaveShortcut } from './useSaveShortcut.js';
import { createPortal } from 'react-dom';
import {
  FUNDING_REPAYMENT_MODES, DEFAULT_FUNDING_REPAYMENT_MODE, LEGACY_FUNDING_REPAYMENT_MODE,
  DEFAULT_HIGH_RESIDUAL_FEE_RATE_PER_POINT, defaultMaintenanceItems, getCalculatedMaintenanceFee, calculateQuoteOption,
  EV_ACQ_TAX_RELIEF_CAP, isElectricFuel,
  getTireCount, getMaintenanceBreakdown, maintenanceTimes, tireReplacementsOf
} from '../../../../shared/quoteCalc.js';
import useBackClose from '../../utils/useBackClose.js';
import UsedRentQuoteView from './UsedRentQuoteView.jsx';
import {
  VEHICLE_GRADES, GRADE_LABEL, detectVehicleGrade, buildMaintenanceItemsFromRates, mergeMaintenanceRates
} from '../../../../shared/maintenanceRates.js';

const API_HOST = import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? '' : `http://${window.location.hostname}:5000`);


// Number formatting with commas
const toCommaString = (num) => {
  if (num === undefined || num === null || isNaN(num)) return '0';
  return Math.round(num).toLocaleString('ko-KR');
};

const parseNumber = (val) => {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  const num = Number(val.toString().replace(/[^0-9.-]/g, ''));
  return isNaN(num) ? 0 : num;
};

// 견적 번호의 마지막 구간에 쓰는 영업이익 코드. 영업이익(원)을 만원 단위로 반올림해서
// 음수면 "-500"처럼 부호를 그대로, 양수면 "030"처럼 3자리로 0채움한다.
const formatProfitCode = (profitWon) => {
  const manwon = Math.round((profitWon || 0) / 10000);
  const sign = manwon < 0 ? '-' : '';
  return `${sign}${String(Math.abs(manwon)).padStart(3, '0')}`;
};

const VEHICLE_COLORS = [
  { primary: '#1890ff', light: '#e6f7ff', border: '#91d5ff', dark: '#0050b3' }, // Blue (차량 1)
  { primary: '#10b981', light: '#ecfdf5', border: '#a7f3d0', dark: '#047857' }, // Emerald Green (차량 2)
  { primary: '#f59e0b', light: '#fffbeb', border: '#fde68a', dark: '#b45309' }, // Amber Orange (차량 3)
  { primary: '#8b5cf6', light: '#f5f3ff', border: '#ddd6fe', dark: '#6d28d9' }, // Violet Purple (차량 4)
  { primary: '#ec4899', light: '#fdf2f8', border: '#fbcfe8', dark: '#be185d' }  // Pink (차량 5)
];

const getVehicleColor = (index) => {
  return VEHICLE_COLORS[index % VEHICLE_COLORS.length];
};


const getRecommendedTirePrices = (carModel) => {
  const model = (carModel || '').toLowerCase();
  
  if (model.includes('gv80') || model.includes('팰리세이드') || model.includes('모하비') || model.includes('렉스턴')) {
    return {
      standard: 160000,
      premium: 260000,
      standardLabel: '금호 크루젠 HP71 (16만원)',
      premiumLabel: '미쉐린 프라이머시 LTX (26만원)'
    };
  }
  if (model.includes('쏘렌토') || model.includes('싼타페') || model.includes('스포티지') || model.includes('투싼') || model.includes('qm6') || model.includes('토레스')) {
    return {
      standard: 140000,
      premium: 220000,
      standardLabel: '한국 다이나프로 HL3 (14만원)',
      premiumLabel: '콘티넨탈 크로스콘택트 (22만원)'
    };
  }
  if (model.includes('g80') || model.includes('g90') || model.includes('그랜저') || model.includes('그랜져') || model.includes('k9') || model.includes('k8') || model.includes('아우디') || model.includes('벤츠') || model.includes('bmw')) {
    return {
      standard: 150000,
      premium: 240000,
      standardLabel: '금호 마제스티9 TA91 (15만원)',
      premiumLabel: '미쉐린 파일럿 스포츠 4 (24만원)'
    };
  }
  if (model.includes('아반떼') || model.includes('k3') || model.includes('k5') || model.includes('쏘나타') || model.includes('소나타') || model.includes('말리부') || model.includes('sm6')) {
    return {
      standard: 110000,
      premium: 170000,
      standardLabel: '금호 솔루스 TA51 (11만원)',
      premiumLabel: '한국 벤투스 S2 AS (17만원)'
    };
  }
  if (model.includes('캐스퍼') || model.includes('레이') || model.includes('모닝') || model.includes('스파크')) {
    return {
      standard: 80000,
      premium: 120000,
      standardLabel: '한국 키너지 EX (8만원)',
      premiumLabel: '금호 솔루스 TA31 (12만원)'
    };
  }
  return {
    standard: 130000,
    premium: 200000,
    standardLabel: '일반 사계절 타이어 (13만원)',
    premiumLabel: '고급 저소음 타이어 (20만원)'
  };
};


// 장기렌터카 견적서 한 장의 크기. A4(210 × 297mm)와 같은 비율로 화면에 그린다.
// 인쇄·PDF 때는 utils/printFit.js가 이 크기 그대로 A4 한 장에 맞춰 줄인다(약 0.88배).
// 세로 1270px은 그 배율로 A4 높이보다 살짝 작아 두 번째 빈 장이 생기지 않는다.
const RENTAL_SHEET_WIDTH_PX = 900;
const RENTAL_SHEET_HEIGHT_PX = 1270;
// 종이 가장자리 여백. 이 종이에서 1mm는 약 4.3px이라 40px이면 인쇄했을 때 사방 약 9mm가 된다.
const RENTAL_SHEET_MARGIN_PX = 40;

// 렌트/리스 구분 표시색. 두 문서(비교표, 장기렌터카 견적서)가 같은 색을 쓰도록 한 곳에서 관리한다.
// 인쇄와 PDF에서도 구분돼야 하므로 회색 농도 차이가 아닌 색상 자체를 다르게 둔다.
const CONTRACT_TYPES = ['렌트', '리스'];
const CONTRACT_TYPE_COLORS = {
  렌트: { solid: '#1d4ed8', onDark: '#93c5fd', tint: 'rgba(29, 78, 216, 0.10)' },
  리스: { solid: '#047857', onDark: '#6ee7b7', tint: 'rgba(4, 120, 87, 0.10)' }
};
const getContractTypeColors = (type) => CONTRACT_TYPE_COLORS[type] || CONTRACT_TYPE_COLORS['렌트'];

// 비교표에서 타사명을 적지 않은 안의 회사명
const OWN_COMPANY_NAME = '렌트베네핏';

// 만기 반납 견적의 인수가는 내부 계산용이라 계약서로 넘길 때는 금액을 빼고 '만기시 반납' 글만 보낸다
const pricingForContract = (pricing) => (pricing?.takeoverNote ? { ...pricing, takeoverPrice: 0 } : pricing);

function QuoteInputView({ setActiveTab, setPrefilledQuoteData, setPrefilledContractData, showToast, currentUser, openContractDocument }) {
  const [customers, setCustomers] = useState([]);
  const [useExistingCustomer, setUseExistingCustomer] = useState(true);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [partyType, setPartyType] = useState('개인'); // '개인' | '법인' - selectedCustomer.companies로 결정
  const [selectedCompanyId, setSelectedCompanyId] = useState(''); // partyType이 '법인'일 때 어느 법인인지
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const [customerSearchResults, setCustomerSearchResults] = useState([]);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [customerQuotes, setCustomerQuotes] = useState([]); // 선택된 고객의 지난 견적 목록
  const [loadingCustomerQuotes, setLoadingCustomerQuotes] = useState(false);
  const [showQuoteHistory, setShowQuoteHistory] = useState(false);

  // 견적비교에서 "최종선택"으로 표시만 해둔 옵션 (저장/전환은 "계약서 등록 전환" 버튼을 눌러야 실행됨)
  const [finalSelection, setFinalSelection] = useState(null); // { vehicleId, optionId } | null

  // 견적서 작성 / 견적서 목록(하위 화면) 전환 - 계약/견적 목록 페이지가 없어지면서 이 화면 안으로 들어옴
  const [viewMode, setViewMode] = useState('form'); // 'form' | 'list'
  const [quotesListData, setQuotesListData] = useState([]);
  const [quotesListLoading, setQuotesListLoading] = useState(false);
  const [quotesListSearch, setQuotesListSearch] = useState('');
  const [selectedQuoteListIds, setSelectedQuoteListIds] = useState(new Set());

  // 견적서 화면 상단 "불러오기" - 고객 선택 여부와 무관하게 전체 견적서를 검색해서 불러온다
  const [showLoadModal, setShowLoadModal] = useState(false);
  // 뒤로 가기(핸드폰 화면 쓸기)로 닫는다 — utils/useBackClose.js
  useBackClose(showLoadModal, () => setShowLoadModal(false));
  // 팝업을 제목 줄로 잡아 끌어 옮길 수 있게 한다
  const { dragHandleProps, dragStyle } = useDraggableDialog(showLoadModal);
  const [loadModalQuotes, setLoadModalQuotes] = useState([]);
  const [loadModalLoading, setLoadModalLoading] = useState(false);
  const [loadModalSearch, setLoadModalSearch] = useState('');

  // New Customer Form State
  const [newCustomer, setNewCustomer] = useState({
    name: '',
    bizNo: '',
    ceoName: '',
    address: '',
    contactName: '',
    contactPhone: '',
    email: '',
    bankName: '',
    bankAccount: '',
    bankHolder: ''
  });

  // 장기렌터카 견적서 왼쪽 하단 '비고' 칸에 직접 입력하는 내용 (문서 단위)
  const [rentalRemark, setRentalRemark] = useState('');

  // 대여 조건 (문서 단위).
  // 견적서 '대여 조건' 표에 찍히고, 계약서로 그대로 넘어가 청구서의 연체 이자 계산에 쓰인다.
  // 예전에는 35% / 연 25%가 문서에 박혀 있어 건마다 다르게 줄 수 없었다.
  const [earlyTerminationRate, setEarlyTerminationRate] = useState('35');
  const [lateInterestRate, setLateInterestRate] = useState('25');

  // 비교 견적서 '특이사항' 입력 방식.
  // false = 안별로 따로 입력, true = 안 구분 없이 하나로 입력하고 표에서는 칸을 가로로 병합해 표시
  const [isSpecialNoteMerged, setIsSpecialNoteMerged] = useState(false);
  // 특이사항을 차종별로 한 칸씩 쓸지(통합이 아닐 때만). 내용은 차량마다 veh.specialNote에 둔다
  const [isSpecialNoteByVehicle, setIsSpecialNoteByVehicle] = useState(false);
  const [mergedSpecialNote, setMergedSpecialNote] = useState('');

  // Helper to create a new vehicle structure
  const createNewVehicle = (id) => ({
    id,
    quoteId: null, // 이 "안"으로 이미 저장된 견적서가 있으면 그 _id. 있으면 다시 저장할 때 새로 만들지 않고 그 견적서를 수정한다
    carModel: '',
    carOptionsName: '-',
    carPrice: 0,
    carOptionPrice: 0,
    discountPrice: 0,
    fuelType: '가솔린',
    // 전기차 취득세 감면 한도. 유종이 '전기'일 때만 쓴다(2026년 140만 원, 2027년은 국회 결정에 따라 고친다)
    evAcqTaxReliefCap: EV_ACQ_TAX_RELIEF_CAP,
    cc: 0,
    deliveryPeriod: '-',
    exteriorColor: '-',
    interiorColor: '-',
    
    // Vehicle-specific financial settings
    baseInterestRate: 0.06,
    fundingRepaymentMode: DEFAULT_FUNDING_REPAYMENT_MODE,
    // 일반잔가로 쓸 수 있는 최대 인수가율(캐피탈 잔가군표 기준). 비워 두면 고잔가 수수료를 붙이지 않는다.
    generalResidualCap: null,
    highResidualFeeRatePerPoint: DEFAULT_HIGH_RESIDUAL_FEE_RATE_PER_POINT,
    commissionRateP: 0.03,
    dealerCommissionRateP: 0.00, // 타딜러수수료는 붙는 건이 예외적이라 0%에서 시작한다

    tireCount: 4,
    monthlyMaintenanceFee: 50000,
    consignmentFee: 360000,
    isBondExempt: false,
    globalInsuranceFee: 800000,
    globalRegistrationAgencyFee: 100000,
    isPandanbiEnabled: true,
    isMaintenanceEnabled: true,
    maintenanceItems: null,
    
    // Options specific to this vehicle comparison
    options: [
      {
        id: 1,
        name: '1안',
        companyName: '',
        termYears: 4,
        mileage: 20000,
        residualRate: 0.55,
        depositRate: 0.30,
        advancePaymentRate: 0.00,
        dealerIncentiveRate: 0.00,
        tireUnitCost: 160000,
        tireType: 'standard',
        discountRate: 0.00,
        contractType: '렌트', // 렌트 | 리스. 리스는 타사 견적 값을 그대로 옮겨 적는 용도라 계산에 관여하지 않는다
        specialNote: '', // 비교표 '특이사항' 행에 안별로 입력하는 내용
        insuranceFeeAnnual: 800000,
        insuranceType: 'standard',
        registrationAgencyFee: 100000,
        calcMode: 'manual',
        monthlyFeeInput: 0,
        targetProfitInput: 0
      },
      // 2안은 1안과 같은 조건에서 출발한다. 보통 조건 하나만 바꿔 비교하기 때문에
      // 서로 다른 값으로 시작하면 매번 1안에 맞추는 작업부터 해야 한다.
      {
        id: 2,
        name: '2안',
        companyName: '',
        termYears: 4,
        mileage: 20000,
        residualRate: 0.55,
        depositRate: 0.30,
        advancePaymentRate: 0.00,
        dealerIncentiveRate: 0.00,
        tireUnitCost: 160000,
        tireType: 'standard',
        discountRate: 0.00,
        contractType: '렌트', // 렌트 | 리스. 리스는 타사 견적 값을 그대로 옮겨 적는 용도라 계산에 관여하지 않는다
        specialNote: '', // 비교표 '특이사항' 행에 안별로 입력하는 내용
        insuranceFeeAnnual: 800000,
        insuranceType: 'standard',
        registrationAgencyFee: 100000,
        calcMode: 'manual',
        monthlyFeeInput: 0,
        targetProfitInput: 0
      }
    ],
    selectedOptionId: 1,
    selectedOptionIds: [1]
  });

  const [vehicles, setVehicles] = useState([createNewVehicle(1)]);
  const [selectedVehicleId, setSelectedVehicleId] = useState(1);
  const [activeInputKey, setActiveInputKey] = useState(null); // e.g., 'option-1-depositRate'
  const [activeInputValue, setActiveInputValue] = useState(''); // temporary input string
  const [createdBy, setCreatedBy] = useState('이두식');
  const [printFormType, setPrintFormType] = useState('rental'); // 'comparison' or 'rental'
  // 신차 견적 / 중고렌트 견적(연장·재렌트). 중고렌트는 계산식이 달라 화면을 통째로 바꾼다(UsedRentQuoteView)
  // 대시보드 '다가오는 만기'에서 계약사를 눌러 왔으면 계약 만기 처리로 연다(UsedRentQuoteView가 차를 불러온다)
  const [quoteKind, setQuoteKind] = useState(() => { try { return sessionStorage.getItem('maturityPick') ? '계약연장' : '신차'; } catch { return '신차'; } });
  const [isMaintenanceDetailModalOpen, setIsMaintenanceDetailModalOpen] = useState(false);
  const [subView, setSubView] = useState('quote'); // 'quote' or 'maintenance'
  const [tempMaintenanceItems, setTempMaintenanceItems] = useState([]);
  const [tempMonthlyMaintenanceFee, setTempMonthlyMaintenanceFee] = useState(0);

  const activeVehicle = vehicles.find(v => v.id === selectedVehicleId) || vehicles[0];

  const updateActiveVehicle = (fields) => {
    setVehicles(prev => prev.map(v => {
      if (v.id !== selectedVehicleId) return v;
      
      const nextVehicle = { ...v, ...fields };
      const totalCarPrice = nextVehicle.carPrice + nextVehicle.carOptionPrice;
      const autoType = totalCarPrice >= 70000000 ? 'premium' : 'standard';
      
      const previousTotal = v.carPrice + v.carOptionPrice;
      const thresholdCrossed = (previousTotal >= 70000000) !== (totalCarPrice >= 70000000);
      
      if (thresholdCrossed) {
        nextVehicle.options = nextVehicle.options.map(opt => ({
          ...opt,
          insuranceType: autoType
        }));
      }
      
      return nextVehicle;
    }));
  };

  // 할인 금액을 바꾸면 '렌트료 직접입력' 안의 월 렌트료도 할인만큼 내린다(2026-12-14 대표님 요청).
  // '영업이익 지정' 안은 원가가 줄어 렌트료가 저절로 내려가지만, 직접입력 안은 입력한 렌트료가 그대로라
  // 할인이 이익으로만 들어갔다. 할인으로 줄어든 원가(차량가·취득세·공채·보험·이자)를 개월 수로 나눠 렌트료에서 뺀다.
  // 입력칸에 들어갈 때의 값을 기준으로 잡아, 한 글자씩 칠 때마다 반올림이 쌓이지 않게 한다.
  const discountBaseRef = useRef(null);
  const beginDiscountEdit = () => {
    discountBaseRef.current = { vehicleId: selectedVehicleId, vehicle: activeVehicle };
  };
  const endDiscountEdit = () => { discountBaseRef.current = null; };
  const changeDiscount = (discountPrice) => {
    const base = discountBaseRef.current?.vehicleId === selectedVehicleId ? discountBaseRef.current.vehicle : activeVehicle;
    if (!discountBaseRef.current) discountBaseRef.current = { vehicleId: selectedVehicleId, vehicle: activeVehicle };
    const options = activeVehicle.options.map((opt) => {
      const baseOpt = base.options.find((o) => o.id === opt.id);
      if (!baseOpt || baseOpt.calcMode !== 'manual' || !(baseOpt.monthlyFeeInput > 0) || baseOpt.contractType === '리스') return opt;
      const months = Math.round(Number(baseOpt.termYears) * 12);
      if (!months) return opt;
      const costBefore = calculateQuoteOption(baseOpt, base).totalCost;
      const costAfter = calculateQuoteOption(baseOpt, { ...base, discountPrice }).totalCost;
      const saved = costBefore - costAfter;
      if (!saved) return { ...opt, monthlyFeeInput: baseOpt.monthlyFeeInput };
      return { ...opt, monthlyFeeInput: Math.max(0, Math.round((baseOpt.monthlyFeeInput - saved / months) / 100) * 100) };
    });
    updateActiveVehicle({ discountPrice, options });
  };

  // 비교 견적서의 안별 할인 금액. 비워 두면 위의 차 할인 금액을 따른다(shared/quoteCalc.js optionDiscountOf).
  // 우리 회사 안이 '렌트료 직접입력'이면 위 할인처럼 줄어든 원가만큼 월 렌트료도 내린다.
  // 타사 안은 받은 견적의 렌트료를 그대로 둔다(그쪽 렌트료에 이미 할인이 들어 있다).
  const optionDiscountBaseRef = useRef(null);
  const endOptionDiscountEdit = () => { optionDiscountBaseRef.current = null; };
  const changeOptionDiscount = (veh, opt, raw) => {
    const key = `${veh.id}-${opt.id}`;
    if (optionDiscountBaseRef.current?.key !== key) optionDiscountBaseRef.current = { key, veh, opt };
    const { veh: baseVeh, opt: baseOpt } = optionDiscountBaseRef.current;
    const discountPrice = String(raw).replace(/[^0-9]/g, '') === '' ? null : parseNumber(raw);
    const fields = { discountPrice };
    const isOtherCompany = !!(baseOpt.companyName || '').trim() && baseOpt.companyName.trim() !== OWN_COMPANY_NAME;
    const months = Math.round(Number(baseOpt.termYears) * 12);
    if (!isOtherCompany && baseOpt.calcMode === 'manual' && baseOpt.monthlyFeeInput > 0 && baseOpt.contractType !== '리스' && months) {
      const saved = calculateQuoteOption(baseOpt, baseVeh).totalCost - calculateQuoteOption({ ...baseOpt, discountPrice }, baseVeh).totalCost;
      fields.monthlyFeeInput = saved
        ? Math.max(0, Math.round((baseOpt.monthlyFeeInput - saved / months) / 100) * 100)
        : baseOpt.monthlyFeeInput;
    }
    updateVehicleOption(veh.id, opt.id, fields);
  };

  // 비교표는 여러 차량의 안을 한 화면에 함께 보여주므로, 활성 차량이 아닌 안도 수정할 수 있어야 한다
  const updateVehicleOption = (vehicleId, optionId, fields) => {
    setVehicles(prev => prev.map(v => {
      if (v.id !== vehicleId) return v;
      const updatedOptions = v.options.map(opt => opt.id === optionId ? { ...opt, ...fields } : opt);
      return { ...v, options: updatedOptions };
    }));
  };

  const updateVehicleById = (vehicleId, fields) => {
    setVehicles(prev => prev.map(v => (v.id === vehicleId ? { ...v, ...fields } : v)));
  };

  const updateActiveVehicleOption = (optionId, fields) => {
    updateVehicleOption(selectedVehicleId, optionId, fields);
  };

  // 차종 등급별 정비 단가표. 관리자가 '정비 단가표'에서 고친 값을 받아 오고, 못 받으면 기본값(근거 포함)을 쓴다.
  const [maintenanceRates, setMaintenanceRates] = useState(() => mergeMaintenanceRates(null));
  useEffect(() => {
    fetch(`${API_HOST}/api/settings/maintenance-rates`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data?.rates) setMaintenanceRates(data.rates); })
      .catch(() => {});
  }, []);

  /**
   * 이 차의 모든 안에 등급 단가표를 채운다. 정비 내역(항목별 1회 단가·주기)과 타이어 1본 가격이 바뀐다.
   * 견적서에는 이 값이 그대로 저장되므로, 나중에 단가표를 고쳐도 이 견적의 숫자는 바뀌지 않는다.
   */
  const applyMaintenanceRates = (gradeKey) => {
    const grade = maintenanceRates.grades?.[gradeKey];
    if (!grade) {
      updateActiveVehicle({ vehicleGrade: '' });
      return;
    }
    updateActiveVehicle({
      vehicleGrade: gradeKey,
      options: activeVehicle.options.map((opt) => ({
        ...opt,
        maintenanceItems: buildMaintenanceItemsFromRates(maintenanceRates, gradeKey),
        tireUnitCost: opt.tireType === 'premium' ? grade.tire.premium : grade.tire.standard,
        tireAlignmentCost: Number(grade.tire.alignment) || 0
      }))
    });
  };

  // 견적 화면에서 고를 수 있는 연간 주행거리. 5만km는 2026-12-23 대표님 요청으로 추가
  const MILEAGE_CHOICES = [10000, 15000, 20000, 25000, 30000, 40000, 50000];

  /**
   * 연간 주행거리를 바꾼다. 정비비는 항목별 주기(km)로 횟수를 세어 다시 계산되므로 거리가 늘면 같이 오른다.
   * 예전 방식 정비 내역(기간 전체 금액만 있고 주기가 없는 줄)은 거리를 바꿔도 금액이 그대로라,
   * 이때는 차종 등급 단가표로 정비 내역을 새로 채워 주행거리에 맞게 오르게 한다.
   */
  const changeOptionMileage = (opt, mileage) => {
    if (!opt) return;
    const fields = { mileage };
    const items = opt.maintenanceItems || activeVehicle.maintenanceItems;
    const perCycle = (items || []).some((it) => it.unitPrice !== undefined && it.unitPrice !== null && it.basis);
    if (!perCycle) {
      const gradeKey = activeVehicle.vehicleGrade || detectVehicleGrade(activeVehicle);
      const grade = gradeKey && maintenanceRates.grades?.[gradeKey];
      if (grade) {
        fields.maintenanceItems = buildMaintenanceItemsFromRates(maintenanceRates, gradeKey);
        fields.tireUnitCost = opt.tireType === "premium" ? grade.tire.premium : grade.tire.standard;
        fields.tireAlignmentCost = Number(grade.tire.alignment) || 0;
        if (!activeVehicle.vehicleGrade) updateActiveVehicle({ vehicleGrade: gradeKey });
      }
    }
    updateActiveVehicleOption(opt.id, fields);
  };

  // 새 견적에서 차종을 적으면 등급을 알아서 고르고 단가표를 채운다.
  // 불러온 견적(quoteId 있음)과 이미 정비 내역을 손본 견적은 건드리지 않는다. 지난 견적 숫자가 바뀌면 안 된다.
  useEffect(() => {
    if (activeVehicle.vehicleGrade || activeVehicle.quoteId) return;
    if ((activeVehicle.options || []).some((o) => o.maintenanceItems)) return;
    const detected = detectVehicleGrade(activeVehicle);
    if (detected) applyMaintenanceRates(detected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVehicle.carModel, activeVehicle.fuelType, maintenanceRates]);

  const handleAddVehicle = () => {
    // Generate next ID
    const nextId = vehicles.length > 0 ? Math.max(...vehicles.map(v => v.id)) + 1 : 1;
    const newVeh = createNewVehicle(nextId);
    setVehicles(prev => [...prev, newVeh]);
    setSelectedVehicleId(nextId);
  };

  const handleDeleteVehicle = (vehicleId, e) => {
    e.stopPropagation(); // Avoid switching tabs when deleting
    if (vehicles.length <= 1) return; // Prevent deleting the last vehicle
    
    setVehicles(prev => prev.filter(v => v.id !== vehicleId));
    if (selectedVehicleId === vehicleId) {
      // Find another vehicle to select
      const remaining = vehicles.filter(v => v.id !== vehicleId);
      setSelectedVehicleId(remaining[0].id);
    }
  };

  /**
   * 비교 차량의 순서를 한 칸씩 옮긴다.
   * vehicles 배열 순서가 곧 "차량 1/2/3" 번호, 비교표 열 순서, 차량별 색상까지 결정하므로
   * 배열 자체를 재정렬하면 화면과 문서가 함께 따라온다.
   */
  const handleMoveVehicle = (vehicleId, direction, e) => {
    e.stopPropagation(); // 순서만 바꾸고 탭 선택은 건드리지 않는다
    setVehicles(prev => {
      const from = prev.findIndex(v => v.id === vehicleId);
      const to = from + direction;
      if (from === -1 || to < 0 || to >= prev.length) return prev;

      const next = [...prev];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  };

  const toggleOptionSelection = (optionId) => {
    const currentIds = activeVehicle.selectedOptionIds || (activeVehicle.selectedOptionId ? [activeVehicle.selectedOptionId] : [1]);
    let newIds;
    if (currentIds.includes(optionId)) {
      if (currentIds.length <= 1) {
        showToast('적어도 하나의 안은 선택되어야 합니다.', 'info');
        return;
      }
      newIds = currentIds.filter(id => id !== optionId);
    } else {
      newIds = [...currentIds, optionId];
    }
    updateActiveVehicle({ selectedOptionIds: newIds });
  };

  const handleAddOption = () => {
    const nextId = activeVehicle.options.length + 1;
    const totalCarPrice = activeVehicle.carPrice + activeVehicle.carOptionPrice;

    // 새 안은 1안을 그대로 복사해서 시작한다. 대부분 조건 하나만 바꿔 비교하기 때문에
    // 빈 값에서 시작하면 같은 값을 매번 다시 입력해야 한다. 복사 후 자유롭게 수정 가능하다.
    const baseOpt = activeVehicle.options[0];
    const newOpt = baseOpt
      ? {
          ...baseOpt,
          id: nextId,
          name: `${nextId}안`,
          // 특이사항·타사명은 안마다 다른 내용이라 복사하지 않는다
          specialNote: '',
          companyName: ''
        }
      : {
          id: nextId,
          name: `${nextId}안`,
          companyName: '',
          termYears: 4,
          mileage: 20000,
          residualRate: 0.55,
          depositRate: 0.30,
          advancePaymentRate: 0.00,
          dealerIncentiveRate: 0.00,
          tireUnitCost: 160000,
          discountRate: 0.00,
          contractType: '렌트',
          specialNote: '',
          insuranceFeeAnnual: 800000,
          insuranceType: totalCarPrice >= 70000000 ? 'premium' : 'standard',
          registrationAgencyFee: 100000,
          calcMode: 'manual',
          monthlyFeeInput: 0,
          targetProfitInput: 0
        };
    const currentIds = activeVehicle.selectedOptionIds || (activeVehicle.selectedOptionId ? [activeVehicle.selectedOptionId] : [1]);
    updateActiveVehicle({
      options: [...activeVehicle.options, newOpt],
      selectedOptionId: nextId,
      selectedOptionIds: [...currentIds, nextId]
    });
  };

  useEffect(() => {
    // Fetch initial customers
    const fetchInitialCustomers = async () => {
      try {
        const response = await fetch(`${API_HOST}/api/customers?limit=50`);
        if (response.ok) {
          const data = await response.json();
          const list = data.customers || data || [];
          setCustomerSearchResults(list);
          setCustomers(list);
          setSelectedCustomerId('');
          setSelectedCustomer(null);
          setCustomerSearchQuery('');
        }
      } catch (err) {
        console.error('Failed to fetch customers', err);
      }
    };
    fetchInitialCustomers();
  }, []);

  useEffect(() => {
    if (!customerSearchQuery.trim()) {
      const fetchInitial = async () => {
        try {
          const response = await fetch(`${API_HOST}/api/customers?limit=50`);
          if (response.ok) {
            const data = await response.json();
            const list = data.customers || data || [];
            setCustomerSearchResults(list);
          }
        } catch (e) {
          console.error(e);
        }
      };
      fetchInitial();
      return;
    }

    // Debounce search API calls
    const delayDebounceFn = setTimeout(async () => {
      try {
        const response = await fetch(`${API_HOST}/api/customers?search=${encodeURIComponent(customerSearchQuery)}&limit=50`);
        if (response.ok) {
          const data = await response.json();
          const list = data.customers || data || [];
          setCustomerSearchResults(list);
        }
      } catch (err) {
        console.error('Search query failed', err);
      }
    }, 250);

    return () => clearTimeout(delayDebounceFn);
  }, [customerSearchQuery]);

  // 고객이 선택되면 그 고객의 지난 견적 목록을 불러온다 ("불러오기" 드롭다운용)
  useEffect(() => {
    if (!useExistingCustomer || !selectedCustomerId) {
      setCustomerQuotes([]);
      setShowQuoteHistory(false);
      return;
    }
    setLoadingCustomerQuotes(true);
    fetch(`${API_HOST}/api/quotes?customerId=${selectedCustomerId}`)
      .then(res => res.json())
      .then(data => setCustomerQuotes(Array.isArray(data) ? data : []))
      .catch(err => console.error('Failed to fetch customer quotes', err))
      .finally(() => setLoadingCustomerQuotes(false));
  }, [selectedCustomerId, useExistingCustomer]);

  // "불러오기" 모달이 열려 있는 동안 검색어에 맞는 견적서 목록을 가져온다
  useEffect(() => {
    if (!showLoadModal) return;
    setLoadModalLoading(true);
    const delayDebounceFn = setTimeout(() => {
      const url = loadModalSearch.trim()
        ? `${API_HOST}/api/quotes?search=${encodeURIComponent(loadModalSearch.trim())}`
        : `${API_HOST}/api/quotes`;
      fetch(url)
        .then(res => res.json())
        .then(data => setLoadModalQuotes(Array.isArray(data) ? data : []))
        .catch(err => console.error('Failed to fetch quotes', err))
        .finally(() => setLoadModalLoading(false));
    }, 250);
    return () => clearTimeout(delayDebounceFn);
  }, [showLoadModal, loadModalSearch]);

  // 고객이 바뀌면 그 고객의 소속 법인 수에 따라 개인/법인 건을 자동 판정한다.
  // 0곳: 개인, 1곳: 자동 선택, 2곳 이상: 주 소속을 기본값으로 (사용자가 드롭다운에서 바꿀 수 있음)
  useEffect(() => {
    const companies = (selectedCustomer?.companies || []).filter(a => a.companyId);
    if (!useExistingCustomer || companies.length === 0) {
      setPartyType('개인');
      setSelectedCompanyId('');
      return;
    }
    setPartyType('법인');
    if (companies.length === 1) {
      setSelectedCompanyId(companies[0].companyId._id);
    } else {
      const primary = companies.find(a => a.isPrimary);
      setSelectedCompanyId((primary || companies[0]).companyId._id);
    }
  }, [selectedCustomer, useExistingCustomer]);

  /** 문서 단위 값(비고, 통합 특이사항)은 어느 복원 경로로 들어와도 똑같이 되살린다 */
  const restoreDocumentLevelFields = (quote) => {
    setRentalRemark(quote.rentalRemark || '');
    setIsSpecialNoteMerged(!!quote.specialNoteMerged);
    setIsSpecialNoteByVehicle(!!quote.specialNoteByVehicle);
    setMergedSpecialNote(quote.mergedSpecialNote || '');
    setEarlyTerminationRate(String(quote.terms?.earlyTerminationRate ?? 35));
    setLateInterestRate(String(quote.terms?.lateInterestRate ?? 25));
  };

  // 지난 견적을 선택하면 그 내용 그대로 하단 입력 필드에 불러온다
  const handleLoadQuote = (quote) => {
    // 비교 차량 스냅샷이 있으면 화면 상태를 통째로 되살린다.
    // 이 필드가 생기기 전에 저장된 견적서에는 없으므로, 그때는 아래의 대표 차량 1대 복원으로 넘어간다.
    if (Array.isArray(quote.comparisonVehicles) && quote.comparisonVehicles.length > 0) {
      const restored = quote.comparisonVehicles.map((veh) => ({
        ...veh,
        // 저장할 때 빼둔 값. 이후 저장이 새 견적서를 만들지 않고 이 견적서를 수정하도록 다시 채운다
        quoteId: quote._id
      }));

      setVehicles(restored);
      const stillExists = restored.some((v) => v.id === quote.activeVehicleId);
      setSelectedVehicleId(stillExists ? quote.activeVehicleId : restored[0].id);
      restoreDocumentLevelFields(quote);

      showToast(
        `지난 견적 정보를 불러왔습니다. (비교 차량 ${restored.length}대)`,
        'success'
      );
      return;
    }

    // Reconstruct specs from quote.vehicleSpec
    let parsedSpec = {
      carOptionsName: '-',
      fuelType: '가솔린',
      cc: 2500,
      deliveryPeriod: '-',
      exteriorColor: '-',
      interiorColor: '-'
    };
    if (quote.vehicleSpec) {
      const parts = quote.vehicleSpec.split(' / ');
      if (parts.length > 0) parsedSpec.carOptionsName = parts[0];
      parts.forEach(part => {
        if (part.startsWith('연료: ')) {
          parsedSpec.fuelType = part.replace('연료: ', '');
        } else if (part.startsWith('배기량: ')) {
          const ccStr = part.replace('배기량: ', '').replace('cc', '');
          parsedSpec.cc = Number(ccStr) || 2500;
        } else if (part.startsWith('납기: ')) {
          parsedSpec.deliveryPeriod = part.replace('납기: ', '');
        } else if (part.startsWith('외장: ')) {
          parsedSpec.exteriorColor = part.replace('외장: ', '');
        } else if (part.startsWith('내장: ')) {
          parsedSpec.interiorColor = part.replace('내장: ', '');
        }
      });
    }

    const totalCarPrice = quote.totalPrice || 0;
    const basePrice = quote.pricing?.basePrice || totalCarPrice;
    const carOptionPrice = Math.max(0, totalCarPrice - basePrice);

    const restoredOptions = (quote.monthlyEstimates && quote.monthlyEstimates.length > 0)
      ? quote.monthlyEstimates.map((est, index) => {
          const id = index + 1;
          const isPrimary = est.termMonths === quote.pricing?.paymentTerm;
          
          const depositRate = (isPrimary && totalCarPrice > 0 && quote.pricing?.deposit !== undefined)
            ? (quote.pricing.deposit / totalCarPrice)
            : (id === 1 ? 0.30 : 0.00);
          const advancePaymentRate = (isPrimary && totalCarPrice > 0 && quote.pricing?.advancePayment !== undefined)
            ? (quote.pricing.advancePayment / totalCarPrice)
            : 0.00;
          const residualRate = (isPrimary && totalCarPrice > 0 && quote.pricing?.takeoverPrice !== undefined)
            ? (quote.pricing.takeoverPrice / totalCarPrice)
            : 0.55;

          return {
            id,
            name: est.name || `${id}안`,
            companyName: est.companyName || '',
            termYears: (est.termMonths || 48) / 12,
            mileage: 20000,
            residualRate,
            depositRate,
            advancePaymentRate,
            dealerIncentiveRate: 0.00,
            tireUnitCost: id === 1 ? 160000 : 240000,
            discountRate: 0.00,
            // 저장된 견적서를 다시 열 때 안별 입력값을 그대로 되살린다.
            // 이 필드들이 추가되기 전에 저장된 견적서에는 값이 없으므로 기본값으로 떨어진다.
            contractType: est.contractType || '렌트',
            specialNote: est.specialNote || '',
            isMaintenanceEnabled: est.maintenanceEnabled !== false,
            insuranceFeeAnnual: 800000,
            insuranceType: totalCarPrice >= 70000000 ? 'premium' : 'standard',
            registrationAgencyFee: quote.pricing?.registrationAgencyFee || 100000,
            calcMode: 'manual',
            monthlyFeeInput: est.monthlyFee || 0,
            targetProfitInput: 0
          };
        })
      : [
          {
            id: 1,
            name: '1안',
            companyName: '',
            termYears: 4,
            mileage: 20000,
            residualRate: 0.55,
            depositRate: 0.30,
            advancePaymentRate: 0.00,
            dealerIncentiveRate: 0.00,
            tireUnitCost: 160000,
            tireType: 'standard',
            discountRate: 0.00,
            contractType: '렌트', // 렌트 | 리스. 리스는 타사 견적 값을 그대로 옮겨 적는 용도라 계산에 관여하지 않는다
            specialNote: '', // 비교표 '특이사항' 행에 안별로 입력하는 내용
            insuranceFeeAnnual: 800000,
            insuranceType: 'standard',
            registrationAgencyFee: 100000,
            calcMode: 'manual',
            monthlyFeeInput: quote.pricing?.monthlyFee || 0,
            targetProfitInput: 0
          }
        ];

    // Find the primary selected option id
    const selectedOptionIds = quote.pricing?.paymentTerm 
      ? [restoredOptions.find(o => o.termYears * 12 === quote.pricing.paymentTerm)?.id || 1]
      : [1];

    setVehicles(prev => prev.map(v => {
      if (v.id !== selectedVehicleId) return v;
      return {
        ...v,
        // 이 견적서를 불러왔으니, 이후 저장은 새로 만들지 않고 이 견적서를 그대로 수정한다
        quoteId: quote._id,
        carModel: quote.vehicleModel,
        carOptionsName: parsedSpec.carOptionsName,
        carPrice: basePrice,
        carOptionPrice: carOptionPrice,
        discountPrice: quote.pricing?.discount || 0,
        fuelType: parsedSpec.fuelType,
        cc: parsedSpec.cc,
        deliveryPeriod: parsedSpec.deliveryPeriod,
        exteriorColor: parsedSpec.exteriorColor,
        interiorColor: parsedSpec.interiorColor,
        consignmentFee: quote.pricing?.deliveryFee || 360000,
        globalRegistrationAgencyFee: quote.pricing?.registrationAgencyFee || 100000,
        options: restoredOptions,
        selectedOptionIds: selectedOptionIds
      };
    }));

    // 비고와 통합 특이사항은 문서 단위 값이라 차량/옵션과 별도로 복원한다
    restoreDocumentLevelFields(quote);

    showToast('지난 견적 정보를 하단 필드에 성공적으로 불러왔습니다.', 'success');
  };

  // "불러오기" 모달에서 견적을 고르면 그 견적의 고객 정보까지 함께 복원한 뒤 차량/옵션 정보를 불러온다
  const handleSelectQuoteFromModal = (quote) => {
    if (quote.customer && quote.customer._id) {
      setUseExistingCustomer(true);
      setSelectedCustomerId(quote.customer._id);
      setSelectedCustomer(quote.customer);
      setCustomerSearchQuery((quote.customer.surname || quote.customer.name || '').trim());
      // 목록 응답의 customer는 companies가 populate 안 되어 있으므로 상세 조회로 보강한다.
      fetch(`${API_HOST}/api/customers/${quote.customer._id}`)
        .then(res => res.ok ? res.json() : null)
        .then(full => { if (full) setSelectedCustomer(full); })
        .catch(() => {});
    }
    handleLoadQuote(quote);
    setShowLoadModal(false);
  };

  // "견적서 목록" 하위 화면 - 계약/견적 목록 페이지가 없어지면서 이 화면 안으로 들어옴
  const fetchQuotesList = async () => {
    setQuotesListLoading(true);
    try {
      const res = await fetch(`${API_HOST}/api/quotes`);
      if (res.ok) {
        const data = await res.json();
        setQuotesListData(Array.isArray(data) ? data : (data.quotes || data.data || []));
      }
    } catch (err) {
      console.error('Failed to load quotes list', err);
    } finally {
      setQuotesListLoading(false);
    }
  };

  const handleLoadQuoteFromList = (quote) => {
    handleSelectQuoteFromModal(quote);
    setViewMode('form');
  };

  // 견적서 목록에서 바로 "계약전환"을 누른 경우도, 진행 중 화면과 똑같이 계약서 목록에
  // 임시저장 계약을 즉시 만들어 둔 뒤 이어서 입력하도록 계약서 등록 화면을 연다.
  const handleConvertQuoteToContract = async (quote) => {
    const customerId = quote.customer?._id || quote.customer;
    if (!customerId) {
      showToast('견적서에 고객 정보가 없어 계약서로 전환할 수 없습니다.', 'error');
      return;
    }

    const est = (quote.monthlyEstimates && quote.monthlyEstimates[0]) || null;
    const quotePartyType = quote.partyType || (quote.companyId ? '법인' : '개인');
    // 유종/배기량/납기/외장·내장 색상. 이걸 안 실어 보내면 계약서 차량 정보가 빈칸으로 열린다.
    const spec = extractQuoteVehicleDetail(quote);

    try {
      const draftPayload = {
        customerId,
        partyType: quotePartyType,
        companyId: quotePartyType === '법인' ? (quote.companyId?._id || quote.companyId) : undefined,
        contractDate: todayDateStr,
        termMonths: quote.pricing?.paymentTerm || est?.termMonths || 48,
        pricing: pricingForContract(quote.pricing),
        quoteId: quote._id,
        vehicleInfo: {
          model: quote.vehicleModel,
          // vehicleSpec은 "옵션명 / 연료: .. / 배기량: .. / .." 형태로 저장돼 있고, 첫 구간이 옵션명이다
          options: (quote.vehicleSpec || '').split(' / ')[0] || undefined,
          fuelType: spec.fuelType,
          cc: spec.cc,
          color: spec.exteriorColor,
          colorInterior: spec.interiorColor,
          deliveryPeriod: spec.deliveryPeriod,
          vehiclePrice: quote.totalPrice,
          insurance: quote.insurance ? { type: quote.insurance.type } : undefined,
          maintenance: quote.maintenance ? { enabled: quote.maintenance.enabled, mileage: quote.maintenance.mileage, tireCountOverride: quote.maintenance.tireCountOverride } : undefined
        }
      };

      const res = await fetch(`${API_HOST}/api/contracts/draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-Role': currentUser?.role || 'viewer' },
        body: JSON.stringify(draftPayload)
      });

      if (!res.ok) {
        const err = await res.json();
        showToast(err.message || '계약서 임시저장에 실패했습니다.', 'error');
        return;
      }

      const draftContract = await res.json();
      setPrefilledQuoteData(null);
      setPrefilledContractData(draftContract);
      showToast('계약서가 목록에 임시저장되었습니다. 이어서 등록을 완료해주세요.', 'success');
      setActiveTab('contract-register');
    } catch (err) {
      console.error(err);
      showToast('계약서 임시저장 중 서버 통신 오류가 발생했습니다.', 'error');
    }
  };

  const handleDeleteQuoteFromList = async (id) => {
    if (currentUser?.role === 'viewer') {
      showToast('수정 및 삭제 권한이 없습니다. 관리자에게 문의하세요.', 'error');
      return;
    }
    if (!window.confirm('정말 이 견적서를 삭제하시겠습니까?')) return;
    try {
      const res = await fetch(`${API_HOST}/api/quotes/${id}`, {
        method: 'DELETE',
        headers: { 'X-User-Role': currentUser?.role || 'viewer' }
      });
      if (res.ok) {
        showToast('견적서가 삭제되었습니다.', 'success');
        setQuotesListData(prev => prev.filter(q => q._id !== id));
        setSelectedQuoteListIds(prev => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      } else {
        showToast('견적서 삭제 실패', 'error');
      }
    } catch (err) {
      showToast('서버 연결 오류', 'error');
    }
  };

  const toggleQuoteListSelection = (id) => {
    setSelectedQuoteListIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllQuoteList = (ids) => {
    setSelectedQuoteListIds(prev => (prev.size === ids.length ? new Set() : new Set(ids)));
  };

  const handleBulkDeleteQuoteList = async () => {
    if (currentUser?.role === 'viewer') {
      showToast('수정 및 삭제 권한이 없습니다. 관리자에게 문의하세요.', 'error');
      return;
    }
    if (selectedQuoteListIds.size === 0) return;
    if (!window.confirm(`선택한 견적서 ${selectedQuoteListIds.size}건을 삭제하시겠습니까?`)) return;
    try {
      const ids = Array.from(selectedQuoteListIds);
      const results = await Promise.all(ids.map(id =>
        fetch(`${API_HOST}/api/quotes/${id}`, {
          method: 'DELETE',
          headers: { 'X-User-Role': currentUser?.role || 'viewer' }
        })
      ));
      const failCount = results.filter(r => !r.ok).length;
      if (failCount > 0) {
        showToast(`${ids.length - failCount}건 삭제 완료, ${failCount}건 실패`, 'error');
      } else {
        showToast(`견적서 ${ids.length}건이 삭제되었습니다.`, 'success');
      }
      setQuotesListData(prev => prev.filter(q => !selectedQuoteListIds.has(q._id)));
      setSelectedQuoteListIds(new Set());
    } catch (err) {
      showToast('서버 연결 오류', 'error');
    }
  };

  const filteredQuotesListData = quotesListData.filter(q => {
    if (!quotesListSearch.trim()) return true;
    const val = quotesListSearch.toLowerCase();
    return (
      (q.customer?.name || '').toLowerCase().includes(val) ||
      (q.customer?.surname || '').toLowerCase().includes(val) ||
      (q.customer?.givenName || '').toLowerCase().includes(val) ||
      (q.vehicleModel || '').toLowerCase().includes(val)
    );
  });

  // 4. 수식 계산 로직 (Formulas implementation)
  const calculateOptionValues = (opt, vehicle = activeVehicle) => calculateQuoteOption(opt, vehicle);

  const handleOptionChange = (id, field, value) => {
    updateActiveVehicleOption(id, { [field]: value });
  };

  // 포커싱 헬퍼 핸들러들
  const handleFocus = (optionId, field) => {
    setActiveInputKey(`option-${optionId}-${field}`);
    setActiveInputValue(''); // 클릭 시 빈칸으로 비움
  };

  const handleBlur = () => {
    setActiveInputKey(null);
    setActiveInputValue('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.target.blur();
    }
  };

  const handleInputChange = (optionId, field, rawValue) => {
    setActiveInputValue(rawValue);

    // 실시간으로 역산/연동 수식 계산 반영
    let parsed = parseNumber(rawValue);

    // 백분율(%) 입력은 내부적으로 소수점으로 변환
    if (field === 'depositRate' || field === 'advancePaymentRate' || field === 'residualRate' || field === 'dealerIncentiveRate') {
      parsed = parsed / 100;
    }

    // 금액 입력을 요율로 역산하는 경우
    const totalCarPrice = activeVehicle.carPrice + activeVehicle.carOptionPrice;
    if (field === 'depositAmount') {
      const rate = totalCarPrice > 0 ? parsed / totalCarPrice : 0;
      handleOptionChange(optionId, 'depositRate', rate);
    } else if (field === 'advancePaymentAmount') {
      const rate = totalCarPrice > 0 ? parsed / totalCarPrice : 0;
      handleOptionChange(optionId, 'advancePaymentRate', rate);
    } else if (field === 'residualAmount') {
      const rate = totalCarPrice > 0 ? parsed / totalCarPrice : 0;
      handleOptionChange(optionId, 'residualRate', rate);
    } else if (field === 'termMonths') {
      handleOptionChange(optionId, 'termYears', parsed / 12);
    } else {
      handleOptionChange(optionId, field, parsed);
    }
  };

  const getInputValue = (optionId, field, stateValue) => {
    const key = `option-${optionId}-${field}`;
    if (activeInputKey === key) {
      return activeInputValue;
    }
    // 평소 상태일 때는 포맷팅해서 출력
    if (field === 'termYears') return stateValue || '';
    if (field === 'termMonths') return stateValue || '';
    if (field === 'mileage' || field === 'monthlyMaintenanceFee' || field === 'tireUnitCost') {
      return stateValue !== undefined ? toCommaString(stateValue) : '';
    }
    
    // 백분율 요율 필드는 100을 곱하고 소수점 2자리 정리 + '%' 붙이기
    if (field === 'depositRate' || field === 'advancePaymentRate' || field === 'residualRate' || field === 'dealerIncentiveRate') {
      if (stateValue === undefined || stateValue === null || isNaN(stateValue)) return '0%';
      const val = stateValue === 0 ? '0' : parseFloat((stateValue * 100).toFixed(2));
      return val + '%';
    }
    
    return stateValue;
  };

  const validateForm = () => {
    if (useExistingCustomer && !selectedCustomerId) {
      showToast('고객을 선택해주세요.', 'error');
      return false;
    }
    if (!useExistingCustomer) {
      if (!newCustomer.name.trim() || !newCustomer.bizNo.trim()) {
        showToast('신규 고객명과 사업자/주민번호는 필수입니다.', 'error');
        return false;
      }
    }
    if (!activeVehicle.carModel || !activeVehicle.carModel.trim()) {
      showToast('차종 / 모델명을 입력해주세요.', 'error');
      return false;
    }
    return true;
  };

  // 저장 가능한 최소 조건(고객 정보 + 차종)만 조용히 체크 - 인쇄/문서함저장 시 자동 저장용 (토스트 없이 스킵 가능)
  const isFormValidForSave = () => {
    if (useExistingCustomer && !selectedCustomerId) return false;
    if (!useExistingCustomer && (!newCustomer.name.trim() || !newCustomer.bizNo.trim())) return false;
    if (!activeVehicle.carModel || !activeVehicle.carModel.trim()) return false;
    return true;
  };

  // 현재 견적 내용을 DB에 저장한다. silent=true면 검증 실패/에러를 조용히 무시한다(인쇄·문서함저장 시 백그라운드 자동저장용).
  // warnUnsaved=true: 인쇄·PDF처럼 저장을 뒤에서 하는 버튼용. 저장이 안 되면 문서는 그대로 만들되
  // "프로그램에 안 남았다"고 알린다. 모르고 넘어가면 나중에 [불러오기]에서 견적을 못 찾는다(2026-12-28 GLE 견적).
  const saveQuoteRecord = async ({ silent = false, overrideOpt = null, warnUnsaved = false } = {}) => {
    const unsaved = (why) => {
      if (warnUnsaved) showToast(`이 견적은 프로그램에 저장되지 않았습니다. ${why} 그래야 [불러오기]에 남습니다.`, 'error');
      return null;
    };
    if (silent && !isFormValidForSave()) {
      if (!activeVehicle.carModel || !activeVehicle.carModel.trim()) return unsaved('차종을 넣어 주세요.');
      return unsaved(useExistingCustomer
        ? '[기존 고객 검색]에서 고객을 골라 주세요.'
        : '신규 고객은 사업자/주민번호까지 넣거나, [기존 고객 검색]에서 고객을 골라 주세요.');
    }
    if (!silent && !validateForm()) return null;

    // Get the currently selected option values (use first selected option as primary),
    // unless the caller explicitly picked one (e.g. "최종선택" on a specific comparison card)
    const selectedOptionIds = activeVehicle.selectedOptionIds || (activeVehicle.selectedOptionId ? [activeVehicle.selectedOptionId] : [1]);
    const primarySelectedId = selectedOptionIds[0] || 1;
    const selectedOpt = overrideOpt || activeVehicle.options.find(o => o.id === primarySelectedId) || activeVehicle.options[0];
    const calculated = calculateOptionValues(selectedOpt, activeVehicle);

    // 나중에 "불러오기"로 계약서 등록에 바로 연결할 수 있도록 가격 상세를 항상 함께 저장한다
    const pricing = {
      basePrice: activeVehicle.carPrice,
      // 옵션가는 차량가에 합치지 않고 따로 넘긴다. 계약서·렌트차량 DB에서 나눠 봐야 한다.
      optionPrice: activeVehicle.carOptionPrice,
      discount: calculated.discountAmount,
      supplyPrice: calculated.netVehiclePrice,
      deliveryFee: activeVehicle.consignmentFee,
      acquisitionTax: calculated.acquisitionTax,
      evAcqTaxRelief: calculated.evAcqTaxRelief,
      publicBond: calculated.publicBond,
      commission: calculated.companyCommission,
      deposit: calculated.deposit,
      advancePayment: calculated.advancePayment,
      takeoverPrice: calculated.takeoverPrice,
      // 만기 반납 안이면 계약서에도 같은 글이 이어진다. 인수가 금액은 견적에만 내부 계산용으로 남긴다.
      takeoverNote: selectedOpt.returnOnly ? '만기시 반납' : '',
      monthlyFee: calculated.monthlyLeaseFee,
      paymentTerm: selectedOpt.termYears * 12,
      pandanbi: calculated.pandanbi,
      individualConsumptionTax: calculated.carTaxAnnual * selectedOpt.termYears,
      registrationAgencyFee: activeVehicle.globalRegistrationAgencyFee,
      baseInterestRate: activeVehicle.baseInterestRate,
      dealerCommission: calculated.dealerCommission
    };

    try {
      const payload = {
        customerId: useExistingCustomer ? selectedCustomerId : undefined,
        newCustomer: !useExistingCustomer ? {
          name: newCustomer.name,
          bizNo: newCustomer.bizNo,
          ceoName: newCustomer.ceoName,
          address: newCustomer.address,
          contactName: newCustomer.contactName,
          contactPhone: newCustomer.contactPhone,
          email: newCustomer.email,
          bank: {
            name: newCustomer.bankName,
            account: newCustomer.bankAccount,
            holder: newCustomer.bankHolder
          }
        } : undefined,
        partyType: useExistingCustomer ? partyType : '개인',
        companyId: (useExistingCustomer && partyType === '법인') ? selectedCompanyId : undefined,
        // 스냅샷: 저장 시점의 고객명/법인명/사업자번호를 문서에 그대로 고정
        customerName: useExistingCustomer
          ? (selectedCustomer?.surname || selectedCustomer?.name || '').trim()
          : (newCustomer.name || '').trim(),
        companyName: selectedCompanyInfo?.name,
        companyBizNo: selectedCompanyInfo?.bizNo,
        vehicleModel: activeVehicle.carModel,
        vehicleSpec: `${activeVehicle.carOptionsName} / 연료: ${activeVehicle.fuelType} / 배기량: ${activeVehicle.cc}cc / 납기: ${activeVehicle.deliveryPeriod} / 외장: ${activeVehicle.exteriorColor} / 내장: ${activeVehicle.interiorColor}`,
        // 계약서 등록 시 차량 정보 항목을 파싱 없이 그대로 채울 수 있도록 구조화된 값도 함께 저장
        vehicleDetail: {
          fuelType: activeVehicle.fuelType,
          cc: activeVehicle.cc,
          deliveryPeriod: activeVehicle.deliveryPeriod,
          exteriorColor: activeVehicle.exteriorColor,
          interiorColor: activeVehicle.interiorColor
        },
        totalPrice: calculated.totalCarPrice,
        // Convert options to estimates terms list
        monthlyEstimates: activeVehicle.options.map(opt => {
          const optCalc = calculateOptionValues(opt, activeVehicle);
          return {
            termMonths: opt.termYears * 12,
            monthlyFee: optCalc.monthlyLeaseFee,
            name: opt.name,
            companyName: opt.companyName,
            contractType: opt.contractType || '렌트',
            specialNote: opt.specialNote || '',
            maintenanceEnabled: opt.isMaintenanceEnabled !== false
          };
        }),
        rentalRemark,
        terms: {
          earlyTerminationRate: Number(earlyTerminationRate) || 35,
          lateInterestRate: Number(lateInterestRate) || 25
        },
        specialNoteMerged: isSpecialNoteMerged,
        specialNoteByVehicle: isSpecialNoteByVehicle,
        mergedSpecialNote,
        // 비교하던 차량 전체를 그대로 저장한다. 위의 vehicleModel/pricing은 대표 차량 1대 정보라
        // 이것이 없으면 3대를 비교한 견적을 다시 열었을 때 나머지 2대가 사라진다.
        // quoteId는 이 견적서 자체를 가리키는 값이라 스냅샷에서는 빼둔다.
        comparisonVehicles: vehicles.map(({ quoteId: _quoteId, ...veh }) => veh),
        activeVehicleId: selectedVehicleId,
        pricing,
        // 계약서 등록 시 보험/정비 항목을 그대로 채울 수 있도록 선택된 옵션의 값을 함께 저장
        insurance: {
          type: selectedOpt.insuranceType === 'premium' ? 'premium' : 'standard',
          deductible: selectedOpt.insuranceType === 'premium' ? 500000 : 300000,
          annualFee: activeVehicle.globalInsuranceFee
        },
        maintenance: {
          enabled: selectedOpt.isMaintenanceEnabled !== false,
          tireType: selectedOpt.tireType,
          mileage: selectedOpt.mileage,
          tireCountOverride: selectedOpt.tireCountOverride ?? null
        },
        createdBy
      };

      // 이 "안"으로 이미 저장된 견적서가 있으면(불러오기로 열었거나 이전에 저장한 적이 있으면)
      // 새로 만들지 않고 그 견적서를 그대로 수정한다. 저장을 여러 번 눌러도 견적서가 중복 생성되지 않는다.
      const existingQuoteId = activeVehicle.quoteId;
      const response = await fetch(
        existingQuoteId ? `${API_HOST}/api/quotes/${existingQuoteId}` : `${API_HOST}/api/quotes`,
        {
          method: existingQuoteId ? 'PUT' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-Role': currentUser?.role || 'viewer'
          },
          body: JSON.stringify(payload)
        }
      );

      if (response.ok) {
        const savedQuote = await response.json();
        if (!existingQuoteId) {
          // 비교 차량 전체가 이 견적서 하나에 저장되므로 모든 차량에 같은 id를 달아 둔다.
          // 활성 차량에만 달면 다른 차량 탭에서 저장할 때 견적서가 새로 만들어진다.
          setVehicles(prev => prev.map(v => ({ ...v, quoteId: savedQuote._id })));
        }
        if (!silent) showToast(existingQuoteId ? '견적서가 수정되었습니다.' : '견적서가 저장되었습니다.', 'success');
        return { savedQuote, calculated, selectedOpt, pricing };
      }
      if (!silent) {
        const err = await response.json();
        showToast(err.message || '견적서 저장에 실패했습니다.', 'error');
        return null;
      }
      const err = await response.json().catch(() => ({}));
      return unsaved(err.message ? `(${err.message})` : '');
    } catch (err) {
      console.error(err);
      if (!silent) showToast('서버 통신 오류', 'error');
      return unsaved('(서버 통신 오류)');
    }
  };

  /**
   * 인쇄한 견적서를 PDF로 떠서 계약자 폴더에 남긴다.
   *
   * 견적 내용은 DB에 있지만, 고객에게 실제로 건넨 종이와 같은 모양의 문서가 따로 있어야
   * 나중에 "그때 뭘로 견적을 냈는지"를 댈 수 있다.
   *
   * 인쇄를 막지 않도록 뒤에서 조용히 돌고, 실패해도 알림만 띄운다.
   */
  /**
   * 지금 보고 있는 견적서의 인쇄 설정. 인쇄 창과 보관용 PDF가 같은 설정을 써야 두 결과가 같다.
   * - 비교견적서: 5안 이상이면 가로 A4. 종이 여백은 printFit이 둔다.
   * - 장기렌터카 견적서: 문서 안에 여백까지 그려 둔 A4 한 장이라 바깥 여백 없이 꽉 채운다.
   */
  // 핸드폰에서는 A4 견적서·비교견적서를 원래 크기로 그린 뒤 화면 폭에 맞춰 통째로 줄여 보여 준다(utils/usePhoneFit.js).
  // 인쇄·PDF는 이 축소와 상관없이 원래 크기로 만든다(아래 withoutPhoneZoom, mobile.css의 pdf-making).
  const rentalScrollRef = useRef(null);
  const rentalSheetRef = useRef(null);
  const compOuterRef = useRef(null);
  const compSheetRef = useRef(null);
  const withoutPhoneZoom = async (work) => {
    document.body.classList.add('pdf-making');
    try { return await work(); } finally { document.body.classList.remove('pdf-making'); }
  };

  const sheetPrintSetup = () => (printFormType === 'rental'
    ? { element: document.querySelector('.rental-print-area'), orientation: 'portrait', marginMm: 0 }
    : {
      element: document.querySelector('.comparison-print-area'),
      orientation: isComparisonLandscape ? 'landscape' : 'portrait',
      marginMm: PRINT_MARGIN_MM
    });

  /** 화면에 보이는 견적서를 모양 그대로 A4 한 장에 맞춰 인쇄 창을 연다. */
  const printSheet = (title) => {
    const { element, ...options } = sheetPrintSetup();
    printFitted(element, { ...options, title });
  };

  const makeSheetPdf = () => {
    const { element, orientation, marginMm } = sheetPrintSetup();
    if (!element) return null;
    return withoutPhoneZoom(() => makeFittedPdf(element, { orientation, marginMm, onePage: true }));
  };

  /**
   * 견적서를 PDF 파일로 바로 내려받는다. 핸드폰은 인쇄 창이 잘 안 떠서 이 버튼으로 받는다.
   * 내려받은 파일과 같은 PDF를 계약자 폴더에도 남긴다.
   */
  const [pdfMaking, setPdfMaking] = useState(false);
  const [excelMaking, setExcelMaking] = useState(false);
  // 사진으로 받기: 만든 사진을 미리 보여 주고 [사진 저장·카톡 보내기]로 내보낸다
  const [imageShot, setImageShot] = useState(null); // { url, file }
  const [imageMaking, setImageMaking] = useState(false);
  const isInAppBrowser = () => /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(navigator.userAgent);

  /**
   * 견적서를 고해상도 사진(PNG)으로 받는다. 핸드폰 화면 캡처는 글자가 뭉개져서 문서를 직접 크게 그린다.
   * 카카오톡 안 브라우저는 사진 저장이 안 돼서 서버 주소를 사파리로 열어 길게 눌러 저장하게 한다.
   */
  const downloadSheetImage = async (fileName) => {
    if (imageMaking) return;
    const { element } = sheetPrintSetup();
    if (!element) { showToast('견적서 화면을 찾지 못했습니다.', 'error'); return; }
    setImageMaking(true);
    try {
      const blob = await withoutPhoneZoom(() => makeFittedImage(element));
      const file = new File([blob], `${fileName}.png`, { type: 'image/png' });
      if (isInAppBrowser()) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('fileName', fileName);
        const res = await fetch(`${API_HOST}/api/pdf-links`, { method: 'POST', body: fd });
        const data = await res.json();
        if (!data.success) throw new Error(data.message || '사진 주소를 만들지 못했습니다.');
        const link = `${API_HOST || window.location.origin}${data.path}`;
        window.location.href = /KAKAOTALK/i.test(navigator.userAgent)
          ? `kakaotalk://web/openExternal?url=${encodeURIComponent(link)}`
          : link;
        return;
      }
      setImageShot({ url: URL.createObjectURL(blob), file });
    } catch (err) {
      console.error('[견적서 사진 받기]', err);
      showToast(err.message || '사진을 만들지 못했습니다.', 'error');
    } finally {
      setImageMaking(false);
    }
  };
  const closeImageShot = () => {
    if (imageShot?.url) URL.revokeObjectURL(imageShot.url);
    setImageShot(null);
  };
  const shareImageShot = async () => {
    try {
      await navigator.share({ files: [imageShot.file], title: imageShot.file.name });
    } catch (err) {
      if (err?.name !== 'AbortError') showToast('공유하지 못했습니다. 사진을 길게 눌러 저장해 주세요.', 'warning');
    }
  };
  const saveImageShotFile = () => {
    const a = document.createElement('a');
    a.href = imageShot.url;
    a.download = imageShot.file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  const downloadSheetPdf = async (fileName) => {
    if (pdfMaking) return;
    setPdfMaking(true);
    try {
      const saved = saveQuoteRecord({ silent: true, warnUnsaved: true });
      const blob = await makeSheetPdf();
      if (!blob) throw new Error('견적서 화면을 찾지 못했습니다.');

      // 핸드폰은 화면에서 만든 파일(blob)을 받으면 미리보기만 뜨고 공유하면 쓸모없는 주소만 넘어간다.
      // 카카오톡 같은 앱 안 브라우저는 아예 404 빈 화면을 띄운다.
      // 그래서 핸드폰이면 서버에 올려 30분짜리 '내려받기' 주소를 받아 연다 → 파일 앱에 진짜 PDF 파일로 저장된다.
      // 카카오톡이면 그 주소를 사파리·크롬(바깥 브라우저)으로 연다.
      if (/iPhone|iPad|iPod|Android|KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(navigator.userAgent)) {
        const fd = new FormData();
        fd.append('file', blob, 'quote.pdf');
        fd.append('fileName', fileName);
        const res = await fetch(`${API_HOST}/api/pdf-links`, { method: 'POST', body: fd });
        const data = await res.json();
        if (!data.success) throw new Error(data.message || 'PDF 주소를 만들지 못했습니다.');
        const link = `${API_HOST || window.location.origin}${data.path}?download=1`;
        // 페이지를 떠나기 전에 계약자 폴더 보관까지 끝낸다(떠나면 보관이 끊긴다)
        const result = await saved;
        if (result?.savedQuote?._id) await archiveQuotePdf(result.savedQuote._id, blob);
        window.location.href = /KAKAOTALK/i.test(navigator.userAgent)
          ? `kakaotalk://web/openExternal?url=${encodeURIComponent(link)}`
          : link;
        return;
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${fileName}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      showToast('PDF 파일을 내려받았습니다.', 'success');
      saved.then((result) => { if (result?.savedQuote?._id) archiveQuotePdf(result.savedQuote._id, blob); });
    } catch (err) {
      console.error('[견적서 PDF 받기]', err);
      showToast(err.message || 'PDF 파일을 만들지 못했습니다.', 'error');
    } finally {
      setPdfMaking(false);
    }
  };

  const archiveQuotePdf = async (quoteId, madeBlob = null) => {
    const { element } = sheetPrintSetup();
    if ((!element && !madeBlob) || !quoteId) return;

    try {
      const blob = madeBlob || await makeSheetPdf();

      const fd = new FormData();
      fd.append('file', blob, 'quote.pdf');
      fd.append('docType', printFormType === 'comparison' ? '비교견적서' : '견적서');

      const res = await fetch(`${API_HOST}/api/quotes/${quoteId}/document`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!data.success) showToast(data.message || '견적서 파일을 남기지 못했습니다.', 'warning');
    } catch (err) {
      console.error('[견적서 보관]', err);
      showToast('견적서 파일을 남기지 못했습니다. 인쇄는 그대로 진행됩니다.', 'warning');
    }
  };

  /**
   * 견적서 메일 보내기(대표님 2026-12-15). 고객 연락처로 진행할 때 연락처의 이메일이 받는 사람으로 채워진다.
   * 창에서 받는 사람·제목·본문을 확인하고 [보내기]를 눌러야만 나간다(자동 발송 없음).
   * 보내는 PDF는 [인쇄하기]와 같은 모양이고, 같은 파일이 상담 고객 폴더에도 남는다.
   */
  const [quoteMail, setQuoteMail] = useState(null); // { to, cc, subject, body }
  const [quoteMailSending, setQuoteMailSending] = useState(false);
  const isEmailText = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
  const quoteDocLabel = () => (printFormType === 'comparison' ? '비교견적서' : '장기렌터카 견적서');
  const openQuoteMail = () => {
    if (currentUser?.role === 'viewer') { showToast('수정 및 등록 권한이 없습니다. 관리자에게 문의하세요.', 'error'); return; }
    if (!isFormValidForSave()) { showToast('고객과 차종을 먼저 넣어 주세요. 견적을 저장한 뒤 보냅니다.', 'error'); return; }
    const to = (useExistingCustomer && (selectedCustomer?.email || selectedCompanyInfo?.billingEmail)) || '';
    const car = String(activeVehicle?.carModel || '').trim();
    setQuoteMail({
      to,
      cc: '',
      subject: `[㈜렌트베네핏] ${car ? `${car} ` : ''}${quoteDocLabel()}`,
      body: [
        '안녕하세요, ㈜렌트베네핏입니다.',
        '',
        `요청하신 ${car ? `${car} ` : ''}${quoteDocLabel()}를 보내드립니다.`,
        '첨부 파일을 확인해 주시고, 궁금하신 점은 언제든지 연락 주세요.',
        '',
        '감사합니다.'
      ].join('\n')
    });
  };
  const sendQuoteMail = async () => {
    if (!isEmailText(quoteMail.to)) { showToast('받는 사람 이메일을 확인해 주세요.', 'error'); return; }
    if (quoteMail.cc.trim() && !isEmailText(quoteMail.cc)) { showToast('참조 이메일을 확인해 주세요. 한 주소만 적을 수 있습니다.', 'error'); return; }
    setQuoteMailSending(true);
    try {
      const result = await saveQuoteRecord({ silent: true });
      const quoteId = result?.savedQuote?._id;
      if (!quoteId) throw new Error('견적을 저장하지 못해 보내지 않았습니다. 고객·차종을 확인해 주세요.');
      const blob = await makeSheetPdf();
      if (!blob) throw new Error('견적서 화면을 찾지 못했습니다.');
      const fd = new FormData();
      fd.append('file', blob, 'quote.pdf');
      fd.append('to', quoteMail.to.trim());
      fd.append('cc', quoteMail.cc.trim());
      fd.append('subject', quoteMail.subject);
      fd.append('body', quoteMail.body);
      fd.append('docType', printFormType === 'comparison' ? '비교견적서' : '견적서');
      const data = await fetch(`${API_HOST}/api/quotes/${quoteId}/mail`, { method: 'POST', body: fd }).then((r) => r.json()).catch(() => null);
      if (!data?.success) throw new Error(data?.message || '메일을 보내지 못했습니다.');
      showToast(data.message, 'success');
      setQuoteMail(null);
    } catch (err) {
      console.error('[견적서 메일]', err);
      showToast(err.message || '메일을 보내지 못했습니다.', 'error');
    } finally {
      setQuoteMailSending(false);
    }
  };

  const handleSaveQuote = async (convertToContractAfterSave = false) => {
    if (currentUser?.role === 'viewer') {
      showToast('수정 및 등록 권한이 없습니다. 관리자에게 문의하세요.', 'error');
      return;
    }

    // 견적비교에서 "최종선택"으로 표시해둔 옵션이 있으면 그 옵션 그대로 저장/전환한다
    const overrideOpt = (finalSelection && finalSelection.vehicleId === activeVehicle.id)
      ? (activeVehicle.options || []).find(o => o.id === finalSelection.optionId) || null
      : null;

    const result = await saveQuoteRecord({ silent: false, overrideOpt });
    if (!result) return;
    const { savedQuote, calculated, selectedOpt, pricing } = result;

    if (convertToContractAfterSave) {
      setFinalSelection(null);

      // "계약서 등록 전환"을 누른 순간 계약서 목록에 실제로 저장되도록 임시저장 계약을 바로 만든다.
      // 렌트차량 DB에는 아직 차량을 만들지 않고(최종 "저장"에서 만든다), 계약서만 먼저 확보해 둔다.
      const customerId = savedQuote.customer?._id || savedQuote.customer;
      if (!customerId) {
        showToast('견적서에 고객 정보가 없어 계약서로 전환할 수 없습니다.', 'error');
        return;
      }

      try {
        const draftPayload = {
          customerId,
          partyType,
          companyId: partyType === '법인' ? selectedCompanyId : undefined,
          contractDate: todayDateStr,
          termMonths: selectedOpt.termYears * 12,
          pricing: pricingForContract(pricing),
          quoteId: savedQuote._id,
          vehicleInfo: {
            model: activeVehicle.carModel,
            options: activeVehicle.carOptionsName,
            fuelType: activeVehicle.fuelType,
            cc: activeVehicle.cc,
            // 견적 화면의 '-'(값 없음 표기)가 그대로 계약서 색상 칸에 박히지 않도록 걸러 낸다
            color: cleanSpecValue(activeVehicle.exteriorColor),
            colorInterior: cleanSpecValue(activeVehicle.interiorColor),
            deliveryPeriod: cleanSpecValue(activeVehicle.deliveryPeriod),
            vehiclePrice: calculated.totalCarPrice,
            insurance: { type: selectedOpt.insuranceType === 'premium' ? 'premium' : 'standard' },
            maintenance: { enabled: selectedOpt.isMaintenanceEnabled !== false, mileage: selectedOpt.mileage, tireType: selectedOpt.tireType, tireCountOverride: selectedOpt.tireCountOverride ?? null }
          },
          terms: {
            earlyTerminationRate: Number(earlyTerminationRate) || 35,
            lateInterestRate: Number(lateInterestRate) || 25
          }
        };

        const draftRes = await fetch(`${API_HOST}/api/contracts/draft`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-Role': currentUser?.role || 'viewer' },
          body: JSON.stringify(draftPayload)
        });

        if (!draftRes.ok) {
          const err = await draftRes.json();
          showToast(err.message || '계약서 임시저장에 실패했습니다.', 'error');
          return;
        }

        const draftContract = await draftRes.json();
        setPrefilledQuoteData(null);
        setPrefilledContractData(draftContract);
        showToast('계약서가 목록에 임시저장되었습니다. 이어서 등록을 완료해주세요.', 'success');
        setActiveTab('contract-register');
      } catch (err) {
        console.error(err);
        showToast('계약서 임시저장 중 서버 통신 오류가 발생했습니다.', 'error');
      }
    } else {
      // Trigger print preview of the comparison sheet first, then go to the quote list
      setTimeout(() => {
        printSheet();
        fetchQuotesList();
        setViewMode('list');
      }, 800);
    }
  };

  // 견적을 쓰는 동안 Ctrl+S로 저장한다
  useSaveShortcut(viewMode === 'form', () => handleSaveQuote());

  // 견적비교에서 "최종선택"을 누르면 저장/전환 없이 그 옵션에 표시만 해둔다.
  // 실제 저장 및 계약서 등록 화면으로의 전환은 "계약서 등록 전환" 버튼을 눌러야 실행된다.
  const handleFinalSelection = (opt, vehicle) => {
    setFinalSelection({ vehicleId: vehicle.id, optionId: opt.id });
    showToast(`"${opt.name || '해당 옵션'}"이(가) 최종 선택되었습니다. 하단의 '계약서 등록 전환' 버튼을 눌러 계약서 등록으로 진행해주세요.`, 'success');
  };

  const selectedOptionIds = activeVehicle.selectedOptionIds || (activeVehicle.selectedOptionId ? [activeVehicle.selectedOptionId] : [1]);
  const primarySelectedId = selectedOptionIds[0] || 1;
  const options = activeVehicle.options || [];
  const selectedOpt = options.find(o => o.id === primarySelectedId) || options[0] || {};
  const selectedCalc = calculateOptionValues(selectedOpt, activeVehicle);
  // 타이어 추천 가격: 등급을 정했으면 정비 단가표의 등급 가격, 아니면 예전 차종 이름 기준 추천표
  const tirePricesFor = (vehicle) => {
    const grade = maintenanceRates.grades?.[vehicle?.vehicleGrade];
    if (!grade) return getRecommendedTirePrices(vehicle?.carModel);
    const label = GRADE_LABEL[vehicle.vehicleGrade];
    return {
      standard: grade.tire.standard,
      premium: grade.tire.premium,
      standardLabel: `정비 단가표 ${label} 표준 (${toCommaString(grade.tire.standard)}원/본)`,
      premiumLabel: `정비 단가표 ${label} 프리미엄 (${toCommaString(grade.tire.premium)}원/본)`
    };
  };
  const recTires = tirePricesFor(activeVehicle);
  const totalCarPrice = activeVehicle.carPrice + activeVehicle.carOptionPrice;
  const activeIndex = vehicles.findIndex(v => v.id === selectedVehicleId) + 1;
  const displayOpts = options.filter(o => selectedOptionIds.includes(o.id));
  const fallbackDisplayOpts = displayOpts.length > 0 ? displayOpts : [options[0]];

  const activeVehicleIndex = vehicles.findIndex(v => v.id === selectedVehicleId);
  const activeVehicleColor = getVehicleColor(activeVehicleIndex);

  // Collect all selected options across all vehicles
  const allSelectedOptions = vehicles.flatMap((veh, vIdx) => {
    const vColor = getVehicleColor(vIdx);
    const sIds = veh.selectedOptionIds || (veh.selectedOptionId ? [veh.selectedOptionId] : [1]);
    const sOpts = (veh.options || []).filter(o => sIds.includes(o.id));
    return sOpts.map(opt => ({
      veh,
      vIdx,
      vColor,
      opt,
      calc: calculateOptionValues(opt, veh)
    }));
  });

  // If absolutely none are selected across any vehicles, fallback to active vehicle's first option
  const displaySelectedOptions = allSelectedOptions.length > 0 
    ? allSelectedOptions 
    : [{
        veh: activeVehicle,
        vIdx: activeVehicleIndex,
        vColor: activeVehicleColor,
        opt: options[0],
        calc: calculateOptionValues(options[0], activeVehicle)
      }];

  // 특이사항 '차종별': 같은 차의 안 칸을 합쳐 차마다 한 칸으로 보여 준다
  const noteVehicleGroups = [];
  displaySelectedOptions.forEach((item, idx) => {
    const last = noteVehicleGroups[noteVehicleGroups.length - 1];
    if (last && last.veh.id === item.veh.id) last.span += 1;
    else noteVehicleGroups.push({ veh: item.veh, span: 1, startIdx: idx });
  });

  const selectedCompanyInfo = (partyType === '법인' && selectedCustomer && selectedCompanyId)
    ? (selectedCustomer.companies || []).find(a => a.companyId?._id === selectedCompanyId)?.companyId
    : null;

  const rawCustomerName = selectedCustomer
    ? (selectedCustomer.surname || selectedCustomer.name || '').trim()
    : (newCustomer.name || '고객');

  // 법인 건은 "법인명 / 대표자 이름", 개인 건은 이름만 표기.
  // 대표자 이름은 법인의 ceoName(사업자등록증 기준 대표자명)을 쓰고, 없으면 담당자 이름으로 대신한다.
  const displayCustomerName = selectedCompanyInfo
    ? `${selectedCompanyInfo.name} / ${selectedCompanyInfo.ceoName || rawCustomerName}`
    : rawCustomerName;

  const todayDateStr = new Date().toISOString().substring(0, 10);
  const firstOption = displaySelectedOptions[0];

  const vehicleColSpans = [];
  let currentVehId = null;
  let currentSpan = 0;
  let currentModel = '';
  let currentVehIndex = 0;

  displaySelectedOptions.forEach((item, idx) => {
    if (currentVehId === null) {
      currentVehId = item.veh.id;
      currentSpan = 1;
      currentModel = item.veh.carModel || '차종 미입력';
      currentVehIndex = item.vIdx;
    } else if (item.veh.id === currentVehId) {
      currentSpan++;
    } else {
      vehicleColSpans.push({ model: currentModel, span: currentSpan, vIdx: currentVehIndex });
      currentVehId = item.veh.id;
      currentSpan = 1;
      currentModel = item.veh.carModel || '차종 미입력';
      currentVehIndex = item.vIdx;
    }
    if (idx === displaySelectedOptions.length - 1) {
      vehicleColSpans.push({ model: currentModel, span: currentSpan, vIdx: currentVehIndex });
    }
  });

  // 1안~4안은 세로(A4 portrait), 5안 이상은 가로(A4 landscape)로 1페이지에 맞춰 인쇄
  const isComparisonLandscape = printFormType === 'comparison' && displaySelectedOptions.length >= 5;
  // 회사명 줄은 타사 견적이 하나라도 있을 때만 넣는다. 우리 안끼리 비교하는 표에는 필요 없다
  const hasCompanyRow = displaySelectedOptions.some(({ opt }) => opt.companyName?.trim());

  // 비교 견적서 엑셀: 아래 비교표와 같은 줄·같은 계산으로 만든다(utils/comparisonExcel.js).
  // 비교표 줄을 고치면 여기도 같이 고친다.
  const comparisonExcelData = () => {
    const items = displaySelectedOptions;
    const months = (opt) => opt.termYears * 12;
    const monthlyTotal = ({ opt, calc }) => calc.monthlyLeaseFee * months(opt);
    const rows = [{ label: '차량가격', cells: items.map(({ calc }) => calc.totalCarPrice) }];
    if (items.some(({ calc }) => calc.discountAmount > 0)) {
      rows.push({ label: '할인 금액', kind: 'discount', cells: items.map(({ calc }) => (calc.discountAmount > 0 ? calc.discountAmount : '-')) });
      rows.push({ label: '실판매 금액', kind: 'strong', cells: items.map(({ calc }) => calc.totalCarPrice - calc.discountAmount) });
    }
    rows.push(
      { label: '보증금', cells: items.map(({ calc }) => (calc.deposit > 0 ? calc.deposit : '-')) },
      { label: '선수금', cells: items.map(({ calc }) => (calc.advancePayment > 0 ? calc.advancePayment : '-')) },
      { label: '인수가', cells: items.map(({ opt, calc }) => (opt.returnOnly ? '만기 반납' : calc.takeoverPrice)) },
      { label: '출고전 납입액', kind: 'strong', cells: items.map(({ calc }) => calc.deposit + calc.advancePayment) },
      { label: '월 납입액', kind: 'strong', cells: items.map(({ calc }) => calc.monthlyLeaseFee) },
      { label: '기간(개월)', cells: items.map(({ opt }) => months(opt)) },
      { label: '월 납입액계', cells: items.map(monthlyTotal) },
      { label: '종료 후 납입액', cells: items.map(({ opt, calc }) => (opt.returnOnly
        ? (calc.deposit > 0 ? `보증금 반환 (${toCommaString(calc.deposit)})` : '-')
        : calc.takeoverPrice - calc.deposit)) },
      { label: '총구입가', kind: 'total', cells: items.map((it) => it.calc.advancePayment + monthlyTotal(it) + (it.opt.returnOnly ? 0 : it.calc.takeoverPrice)) },
      { label: '약정운행거리(년)', cells: items.map(({ opt }) => (opt.mileage ? `${opt.mileage.toLocaleString()}km` : '20,000km')) },
      { label: '정비', cells: items.map(({ opt }) => (opt.isMaintenanceEnabled !== false ? '가입' : '미가입')) }
    );
    const noteCells = isSpecialNoteMerged
      ? [{ text: mergedSpecialNote.trim() || '-', span: items.length }]
      : isSpecialNoteByVehicle
        ? noteVehicleGroups.map(({ veh, span }) => ({ text: veh.specialNote?.trim() || '-', span }))
        : items.map(({ opt }) => ({ text: opt.specialNote?.trim() || '-', span: 1 }));
    return {
      customer: displayCustomerName,
      date: todayDateStr,
      quoteNo: `RB-${todayDateStr.replace(/-/g, '').substring(2)}-${formatProfitCode(firstOption?.calc?.profitMargin)}`,
      landscape: items.length >= 5,
      groups: vehicleColSpans.map(({ model, span }) => ({ model, span })),
      companies: hasCompanyRow ? items.map(({ opt }) => opt.companyName?.trim() || OWN_COMPANY_NAME) : null,
      options: items.map(({ opt }) => ({
        title: `${opt.name} · ${opt.contractType || '렌트'} · ${months(opt)}개월`,
        cond: `보증금 ${Math.round(opt.depositRate * 100)}% / 선수금 ${Math.round(opt.advancePaymentRate * 100)}% / ${opt.returnOnly ? '만기 반납' : `인수가 ${Math.round(opt.residualRate * 100)}%`}`
      })),
      rows,
      note: { label: '특이사항', cells: noteCells },
      footer: '본 비교표는 계약 조건에 따라 변동될 수 있습니다.'
    };
  };
  const downloadComparisonXlsx = async () => {
    if (excelMaking) return;
    setExcelMaking(true);
    try {
      // 인쇄·PDF처럼 견적 내용도 프로그램에 남긴다
      saveQuoteRecord({ silent: true, warnUnsaved: true });
      await downloadComparisonExcel(comparisonExcelData(), `비교견적서_${displayCustomerName}_${todayDateStr}`);
    } catch (err) {
      console.error(err);
      showToast(`엑셀 파일을 만들지 못했습니다. ${err.message || ''}`, 'error');
    } finally {
      setExcelMaking(false);
    }
  };
  // 핸드폰 축소: 비교견적서는 세로 900px, 가로(5안 이상) 1250px 폭으로 그린 모양을 줄인다
  const COMPARISON_PHONE_WIDTH = isComparisonLandscape ? 1250 : 900;
  const rentalFit = phoneFitStyles(usePhoneFit(rentalScrollRef, rentalSheetRef, RENTAL_SHEET_WIDTH_PX, [printFormType]), RENTAL_SHEET_WIDTH_PX);
  const compFitRaw = usePhoneFit(compOuterRef, compSheetRef, COMPARISON_PHONE_WIDTH, [printFormType, isComparisonLandscape]);
  const compFit = phoneFitStyles(compFitRaw, COMPARISON_PHONE_WIDTH);


  // 타이어 본수 칸. 비워 두면 주행거리로 자동 계산한 본수를 쓴다
  const tireCountInput = (opt, style) => (
    <input
      type="text"
      inputMode="numeric"
      data-tire-count={opt?.id}
      value={opt?.tireCountOverride ?? ''}
      placeholder={`자동 ${getTireCount({ ...opt, tireCountOverride: null })}본`}
      disabled={opt?.isMaintenanceEnabled === false}
      onChange={(e) => {
        const digits = e.target.value.replace(/[^0-9]/g, '');
        updateActiveVehicleOption(opt.id, { tireCountOverride: digits === '' ? null : Number(digits) });
      }}
      style={style}
    />
  );

  const renderMaintenancePage = () => {
    // Determine dynamic tire count and cost for selected option
    const computedTireCount = getTireCount(selectedOpt);
    // 타이어를 바꿀 때마다(4본씩) 얼라이먼트 1회를 같이 한다
    const computedAlignment = tireReplacementsOf(computedTireCount) * (Number(selectedOpt?.tireAlignmentCost) || 0);
    const computedTireCost = computedTireCount * (selectedOpt?.tireUnitCost || 150000) + computedAlignment;

    const rawItems = tempMaintenanceItems.length > 0 ? tempMaintenanceItems : defaultMaintenanceItems;
    
    // 타이어 줄은 본수 × 1본 가격, 단가표에서 온 줄은 1회 단가 × 계약 기간 횟수로 금액을 낸다.
    // 예전 견적의 줄(단가 없이 금액만 있는 줄)은 금액을 그대로 쓴다.
    const items = rawItems.map(item => {
      if (item.name === '타이어 교체') {
        return {
          ...item,
          desc: `타이어*마모 한계선 도래 시 교체 (${computedTireCount}본)${computedAlignment > 0 ? ` + 얼라이먼트 ${computedTireCount / 4}회 ${toCommaString(computedAlignment)}원` : ''}`,
          price: computedTireCost
        };
      }
      if (item.unitPrice !== undefined && item.unitPrice !== null && item.basis) {
        const times = maintenanceTimes(item, selectedOpt);
        return { ...item, times, price: (Number(item.unitPrice) || 0) * times };
      }
      return item;
    });

    // Calculate total sum of checked items
    const totalSum = items
      .filter(item => item.checked)
      .reduce((sum, item) => sum + (item.price || 0), 0);
      
    const termMonths = selectedOpt ? selectedOpt.termYears * 12 : 48;
    const calculatedMonthly = Math.floor((totalSum / termMonths) / 1000) * 1000;

    const updateTempItem = (index, fields) => {
      setTempMaintenanceItems(prev => prev.map((item, idx) => idx === index ? { ...item, ...fields } : item));
    };

    return (
      <div style={{ background: 'var(--bg-surface)', padding: '2rem', borderRadius: '12px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {/* Header Title Area */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: '800', color: 'var(--text-bright)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              🛠️ 정비 항목별 교환주기 및 단가 조정
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '0.2rem' }}>
              차량 {vehicles.findIndex(v => v.id === selectedVehicleId) + 1} ({activeVehicle.carModel || '차종 미지정'})의 정비 세부 항목을 선택하고 개별 단가를 직접 조정합니다.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.6rem' }}>
            <button
              type="button"
              onClick={() => {
                // Apply the calculated monthly fee and save the items list to the selected option
                updateActiveVehicleOption(selectedOpt.id, {
                  maintenanceItems: items,
                  monthlyMaintenanceFee: calculatedMonthly
                });
                setSubView('quote');
                showToast('정비 상세 내역과 월 정비비가 견적서에 적용되었습니다.', 'success');
              }}
              style={{
                background: 'var(--primary)',
                color: '#fff',
                border: 'none',
                borderRadius: '6px',
                padding: '0.5rem 1.2rem',
                fontSize: '0.88rem',
                fontWeight: '700',
                cursor: 'pointer',
                boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
              }}
            >
              적용 및 돌아가기
            </button>
            <button
              type="button"
              onClick={() => {
                setSubView('quote');
              }}
              style={{
                background: 'var(--bg-main)',
                color: 'var(--text-main)',
                border: '1px solid var(--border-color)',
                borderRadius: '6px',
                padding: '0.5rem 1.2rem',
                fontSize: '0.88rem',
                fontWeight: '700',
                cursor: 'pointer'
              }}
            >
              돌아가기
            </button>
          </div>
        </div>

        {/* Summary Card and Controls */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.2rem', background: 'var(--bg-main)', padding: '1.2rem 1.5rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
          <div>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: '600' }}>선택 항목 합계 (총 정비 원가)</span>
            <h3 style={{ margin: '0.2rem 0 0 0', fontSize: '1.5rem', fontWeight: '800', color: 'var(--text-bright)' }}>
              {toCommaString(totalSum)} 원
            </h3>
          </div>
          <div>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: '600' }}>나누는 계약 기간</span>
            <h3 style={{ margin: '0.2rem 0 0 0', fontSize: '1.5rem', fontWeight: '800', color: '#fa8c16' }}>
              {termMonths} 개월 ({selectedOpt?.name || '1안'} 기준)
            </h3>
          </div>
          <div>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: '600' }}>계산된 월 정비비</span>
            <h3 style={{ margin: '0.2rem 0 0 0', fontSize: '1.5rem', fontWeight: '800', color: 'var(--primary)' }}>
              {toCommaString(calculatedMonthly)} 원 / 월
            </h3>
          </div>
          <div>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: '600', display: 'block', marginBottom: '0.2rem' }}>최종 적용 월 정비비 (원)</span>
            <input 
              type="text"
              value={toCommaString(calculatedMonthly)}
              disabled
              style={{
                width: '100%',
                padding: '0.4rem 0.6rem',
                border: '1px solid var(--border-color)',
                borderRadius: '6px',
                fontSize: '1rem',
                fontWeight: '700',
                color: 'var(--primary)',
                background: '#f5f5f5'
              }}
            />
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.2rem' }}>* (합계 / 개월 수)로 자동 고정 적용됩니다.</span>
          </div>
        </div>

        {/* Consumables Table */}
        <div style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: '8px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead>
              <tr style={{ background: 'var(--bg-main)', borderBottom: '2px solid var(--border-color)' }}>
                <th style={{ padding: '0.8rem 1rem', width: '8%', textAlign: 'center', borderRight: '1px solid var(--border-color)' }}>
                  <input 
                    type="checkbox"
                    checked={items.every(item => item.checked)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setTempMaintenanceItems(prev => prev.map(item => ({ ...item, checked })));
                    }}
                    style={{ transform: 'scale(1.15)', cursor: 'pointer' }}
                  />
                </th>
                <th style={{ padding: '0.8rem 1rem', fontWeight: '700', color: 'var(--text-bright)', borderRight: '1px solid var(--border-color)', textAlign: 'left', width: '22%' }}>소모품</th>
                <th style={{ padding: '0.8rem 1rem', fontWeight: '700', color: 'var(--text-bright)', borderRight: '1px solid var(--border-color)', textAlign: 'left', width: '30%' }}>교환주기</th>
                <th style={{ padding: '0.8rem 1rem', fontWeight: '700', color: 'var(--text-bright)', borderRight: '1px solid var(--border-color)', textAlign: 'left', width: '25%' }}>부품내역</th>
                <th style={{ padding: '0.8rem 1rem', fontWeight: '700', color: 'var(--text-bright)', textAlign: 'right', width: '15%' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--primary)', marginBottom: '0.2rem' }}>총 {toCommaString(totalSum)} 원</div>
                  1회 단가 / 금액 (원)
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((row, idx) => (
                <tr 
                  key={idx} 
                  style={{ 
                    borderBottom: '1px solid var(--border-color)',
                    background: row.checked ? 'transparent' : 'rgba(0,0,0,0.02)',
                    transition: 'background 0.2s'
                  }}
                >
                  <td style={{ padding: '0.65rem 1rem', textAlign: 'center', borderRight: '1px solid var(--border-color)' }}>
                    <input 
                      type="checkbox"
                      checked={row.checked}
                      onChange={(e) => {
                        updateTempItem(idx, { checked: e.target.checked });
                      }}
                      style={{ transform: 'scale(1.15)', cursor: 'pointer' }}
                    />
                  </td>
                  <td style={{ padding: '0.65rem 1rem', fontWeight: '700', borderRight: '1px solid var(--border-color)', color: row.checked ? 'var(--text-main)' : 'var(--text-muted)' }}>{row.name}</td>
                  <td style={{ padding: '0.65rem 1rem', borderRight: '1px solid var(--border-color)', color: row.checked ? '#444' : 'var(--text-muted)' }}>
                    {row.cycle}
                    {row.times !== undefined && <span style={{ marginLeft: '0.4rem', fontWeight: '700', color: 'var(--primary)' }}>· 계약 기간 {row.times}회</span>}
                  </td>
                  <td style={{ padding: '0.65rem 1rem', borderRight: '1px solid var(--border-color)', color: row.checked ? '#444' : 'var(--text-muted)' }}>{row.desc}</td>
                  <td style={{ padding: '0.4rem 1rem', textAlign: 'right' }}>
                    {row.times !== undefined ? (
                      <>
                        {/* 단가표에서 온 줄은 1회 단가를 고친다. 금액은 횟수를 곱해 자동으로 나온다 */}
                        <input
                          type="text"
                          disabled={!row.checked}
                          value={toCommaString(row.unitPrice)}
                          title="1회 단가"
                          onChange={(e) => updateTempItem(idx, { unitPrice: parseNumber(e.target.value) })}
                          style={{
                            padding: '0.3rem 0.5rem',
                            border: '1px solid var(--border-color)',
                            borderRadius: '4px',
                            fontSize: '0.85rem',
                            fontWeight: '700',
                            textAlign: 'right',
                            width: '120px',
                            background: row.checked ? '#fff' : '#f5f5f5',
                            color: row.checked ? 'var(--text-bright)' : '#999'
                          }}
                        />
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                          × {row.times}회 = {toCommaString(row.price)}원
                        </div>
                      </>
                    ) : (
                    <input
                      type="text"
                      disabled={!row.checked}
                      value={toCommaString(row.price)}
                      onChange={(e) => {
                        const newPrice = parseNumber(e.target.value);
                        if (row.name === '타이어 교체') {
                          // 금액을 고치면 얼라이먼트를 뺀 나머지로 1본 가격을 다시 낸다
                          const unitCost = computedTireCount > 0 ? Math.round(Math.max(0, newPrice - computedAlignment) / computedTireCount) : 0;
                          if (selectedOpt) {
                            updateActiveVehicleOption(selectedOpt.id, { tireUnitCost: unitCost });
                          }
                        } else {
                          updateTempItem(idx, { price: newPrice });
                        }
                      }}
                      style={{
                        padding: '0.3rem 0.5rem',
                        border: '1px solid var(--border-color)',
                        borderRadius: '4px',
                        fontSize: '0.85rem',
                        fontWeight: '700',
                        textAlign: 'right',
                        width: '120px',
                        background: row.checked ? '#fff' : '#f5f5f5',
                        color: row.checked ? 'var(--text-bright)' : '#999'
                      }}
                    />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  if (subView === 'maintenance') {
    return renderMaintenancePage();
  }

  const getCellStyles = (idx, isEvenRow = false, extraStyles = {}) => {
    return {
      background: isEvenRow ? '#f9f8f6' : '#ffffff',
      textAlign: 'right',
      fontWeight: '500',
      paddingTop: '12px',
      paddingBottom: '12px',
      // 열마다 오른쪽 여백이 2.5rem(40px)이던 것을 줄였다. 안이 6개면 그것만으로 240px을 쓴다
      paddingLeft: '10px',
      paddingRight: '12px',
      transition: 'all 0.15s ease',
      ...extraStyles
    };
  };

  // 컨테이너 폭을 고정하지 않고 화면을 따라가게 한다. 좌우 여백은 상위 .main-content의 padding이 담당한다.
  // 비교표는 안이 늘어날수록 넓어지는데, 폭을 묶어두면 표 안에서만 가로 스크롤이 생겨
  // 실제로 보이는 구간이 좁아진다.
  return (
    <div className="quote-input-container fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', background: '#fff', padding: '1.5rem', borderRadius: '12px', border: '1px solid var(--border-color)', boxShadow: 'var(--shadow-premium)', width: '100%', boxSizing: 'border-box' }}>
      <style dangerouslySetInnerHTML={{ __html: `
          /* Print Overrides
             인쇄는 화면 모양 그대로 A4에 맞춰 배율만 줄인다(utils/printFit.js, docs/print-a4-guide.md).
             여기서는 대시보드 화면 요소를 숨기고 문서를 종이 왼쪽 위에 놓는 일만 한다.
             글자·여백·칸 크기를 인쇄 때만 따로 바꾸지 않는다. 바꾸면 화면과 종이가 달라지고,
             그래도 A4 폭에 안 들어가면 표 오른쪽이 잘린다(2026-10-07 비교견적서).
             신차·중고렌트·계약 연장 견적서가 이 규칙 하나를 같이 쓴다. 문서를 감싼 곳에 comparison-sheet-section을 단다.
             (2026-11-05 이 규칙이 신차 화면 안에만 있어 연장·중고 견적서를 인쇄하면 메뉴까지 찍혀 2장이 됐다) */
          @media print {
            @page {
              size: A4 ${quoteKind === '신차' && printFormType === 'comparison' && isComparisonLandscape ? 'landscape' : 'portrait'};
              margin: 0 !important; /* 브라우저 기본 머리글·바닥글(주소, 날짜)을 없앤다. 종이 여백은 printFit이 둔다 */
            }
            body {
              background: #fff !important;
              color: #000 !important;
              margin: 0 !important;
              padding: 0 !important;
            }
            /* Hide dashboard components during print */
            aside, header, nav, footer, button, .no-print,
            body .desktop-sidebar, body .mobile-header {
              display: none !important;
            }
            .quote-input-container > :not(.comparison-sheet-section):not(.used-quote-view),
            .used-quote-view > :not(.comparison-sheet-section) {
              display: none !important;
            }
            main, body .main-content, body .admin-container {
              padding: 0 !important;
              margin: 0 !important;
              overflow: visible !important;
              /* 화면 배경색(회색)이 종이 가장자리와 문서 아래에 비치지 않게 한다 */
              background: #fff !important;
            }
            /* 바깥 카드의 테두리·그림자가 종이 가장자리에 흐린 선으로 찍히지 않게 한다 */
            .quote-input-container {
              border: none !important;
              box-shadow: none !important;
            }
            /* 문서를 감싼 카드는 종이 왼쪽 위에 붙인다. 문서의 위치·여백은 printFit이 정한다 */
            .comparison-sheet-section {
              position: absolute !important;
              left: 0 !important;
              top: 0 !important;
              width: 100% !important;
              border: none !important;
              border-radius: 0 !important;
              box-shadow: none !important;
              padding: 0 !important;
              margin: 0 !important;
              background: #fff !important;
              box-sizing: border-box !important;
            }
            .rental-sheet-scroll {
              padding: 0 !important;
            }
            /* 머리글 아래 금색 선은 화면에서 inset 그림자로 그린다. 인쇄에서는 그림자가 칸 전체를 칠하기도 해서 끈다 */
            .comparison-table-modern thead th {
              box-shadow: none !important;
            }
            .comparison-table-wrapper,
            .comparison-table-modern {
              page-break-inside: avoid !important;
              break-inside: avoid !important;
            }
          }
        `}} />
      
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.8rem' }}>
        <h3 style={{ fontSize: '1.4rem', fontWeight: '700', color: 'var(--text-bright)', display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
          <Coins style={{ color: 'var(--primary)' }} /> 견적서
          <span style={{ display: 'inline-flex', marginLeft: '0.6rem', background: 'var(--bg-main)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.2rem' }}>
            {['신차', '중고렌트', '계약연장'].map((k) => (
              <button key={k} type="button" onClick={() => setQuoteKind(k)}
                style={{ padding: '0.35rem 0.8rem', borderRadius: '6px', border: 'none', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                  background: quoteKind === k ? 'var(--primary)' : 'transparent', color: quoteKind === k ? '#fff' : 'var(--text-muted)' }}>
                {k === '신차' ? '🚗 신차 견적' : k === '중고렌트' ? '🔁 중고렌트 견적' : '📅 계약 만기 처리'}
              </button>
            ))}
          </span>
        </h3>
        {quoteKind === '신차' && <button
          type="button"
          onClick={() => { setShowLoadModal(true); setLoadModalSearch(''); }}
          style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', background: '#fff', color: 'var(--primary)', border: '1px solid var(--primary)', padding: '0.5rem 0.9rem', borderRadius: '6px', fontSize: '0.85rem', fontWeight: '700', cursor: 'pointer' }}
        >
          <FolderOpen size={16} /> 불러오기
        </button>}
      </div>

      {/* key: 종류를 바꾸면 입력하던 값을 비우고 새로 시작한다 */}
      {quoteKind !== '신차' ? <UsedRentQuoteView key={quoteKind} kind={quoteKind} showToast={showToast} currentUser={currentUser} onOpenContractDocument={openContractDocument} /> : (<>

      {/* 견적서 작성 / 견적서 목록 전환 탭 */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border-color)' }}>
        <button
          type="button"
          onClick={() => setViewMode('form')}
          style={{ flex: 1, padding: '0.8rem', border: 'none', background: viewMode === 'form' ? 'var(--primary-glow)' : 'transparent', borderBottom: viewMode === 'form' ? '3px solid var(--primary)' : 'none', color: viewMode === 'form' ? 'var(--primary)' : 'var(--text-main)', fontWeight: viewMode === 'form' ? '700' : '500', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', fontSize: '0.9rem' }}
        >
          <Coins size={16} /> 견적서 작성
        </button>
        <button
          type="button"
          onClick={() => { setViewMode('list'); fetchQuotesList(); }}
          style={{ flex: 1, padding: '0.8rem', border: 'none', background: viewMode === 'list' ? 'var(--primary-glow)' : 'transparent', borderBottom: viewMode === 'list' ? '3px solid var(--primary)' : 'none', color: viewMode === 'list' ? 'var(--primary)' : 'var(--text-main)', fontWeight: viewMode === 'list' ? '700' : '500', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', fontSize: '0.9rem' }}
        >
          <List size={16} /> 견적서 목록 ({quotesListData.length})
        </button>
      </div>

      {viewMode === 'list' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, position: 'relative', minWidth: '240px' }}>
              <input
                type="text"
                placeholder="고객명, 차종 검색..."
                value={quotesListSearch}
                onChange={(e) => setQuotesListSearch(e.target.value)}
                style={{ width: '100%', padding: '0.5rem 0.5rem 0.5rem 2rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem' }}
              />
              <Search size={14} style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            </div>
            {selectedQuoteListIds.size > 0 && (
              <button
                type="button"
                onClick={handleBulkDeleteQuoteList}
                style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', background: 'var(--error)', color: '#fff', border: 'none', padding: '0.5rem 1rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: '700', cursor: 'pointer' }}
              >
                <Trash2 size={14} /> 선택 삭제 ({selectedQuoteListIds.size})
              </button>
            )}
          </div>

          <div style={{ background: '#fff', borderRadius: '8px', border: '1px solid var(--border-color)', overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: 'var(--bg-main)', borderBottom: '1px solid var(--border-color)', color: 'var(--text-bright)', fontWeight: '700' }}>
                  <th style={{ padding: '0.8rem', width: '40px' }}>
                    <input
                      type="checkbox"
                      checked={filteredQuotesListData.length > 0 && selectedQuoteListIds.size === filteredQuotesListData.length}
                      onChange={() => toggleSelectAllQuoteList(filteredQuotesListData.map(q => q._id))}
                      style={{ cursor: 'pointer' }}
                    />
                  </th>
                  <th style={{ padding: '0.8rem' }}>고객명</th>
                  <th style={{ padding: '0.8rem' }}>차종 / 사양</th>
                  <th style={{ padding: '0.8rem' }}>차량총액</th>
                  <th style={{ padding: '0.8rem' }}>작성일</th>
                  <th style={{ padding: '0.8rem' }}>작성자</th>
                  <th style={{ padding: '0.8rem' }}>견적 상태</th>
                  <th style={{ padding: '0.8rem', width: '140px' }}>관리 및 전환</th>
                </tr>
              </thead>
              <tbody>
                {quotesListLoading ? (
                  <tr><td colSpan="8" style={{ textAlign: 'center', padding: '2rem' }}>로딩 중...</td></tr>
                ) : filteredQuotesListData.length === 0 ? (
                  <tr><td colSpan="8" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>등록된 견적서가 없습니다.</td></tr>
                ) : (
                  filteredQuotesListData.map(q => (
                    <tr key={q._id} style={{ borderBottom: '1px solid var(--border-color)', background: selectedQuoteListIds.has(q._id) ? 'var(--primary-glow)' : 'transparent' }}>
                      <td style={{ padding: '0.8rem' }}>
                        <input
                          type="checkbox"
                          checked={selectedQuoteListIds.has(q._id)}
                          onChange={() => toggleQuoteListSelection(q._id)}
                          style={{ cursor: 'pointer' }}
                        />
                      </td>
                      <td style={{ padding: '0.8rem', fontWeight: '700' }}>{formatCustomerName(q.customer)}</td>
                      <td style={{ padding: '0.8rem' }}>{q.vehicleModel}</td>
                      <td style={{ padding: '0.8rem' }}>{q.totalPrice ? `${q.totalPrice.toLocaleString()}원` : '-'}</td>
                      <td style={{ padding: '0.8rem' }}>{new Date(q.createdAt).toLocaleDateString()}</td>
                      <td style={{ padding: '0.8rem' }}>{q.createdBy}</td>
                      <td style={{ padding: '0.8rem' }}>
                        <span style={{
                          background: q.status === '계약전환' ? '#dcfce7' : '#e2e8f0',
                          color: q.status === '계약전환' ? '#16a34a' : '#475569',
                          padding: '0.2rem 0.4rem',
                          borderRadius: '4px',
                          fontSize: '0.75rem',
                          fontWeight: '600'
                        }}>
                          {q.status}
                        </span>
                      </td>
                      <td style={{ padding: '0.8rem', display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                        <button
                          onClick={() => handleLoadQuoteFromList(q)}
                          title="불러와서 수정"
                          style={{ border: 'none', background: 'none', color: 'var(--primary)', cursor: 'pointer' }}
                        >
                          <Edit size={16} />
                        </button>
                        {q.status !== '계약전환' && (
                          <button
                            onClick={() => handleConvertQuoteToContract(q)}
                            style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', border: 'none', background: 'var(--primary-glow)', color: 'var(--primary)', padding: '0.2rem 0.5rem', borderRadius: '4px', fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer' }}
                          >
                            계약전환 <ArrowRight size={10} />
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteQuoteFromList(q._id)}
                          style={{ border: 'none', background: 'none', color: 'var(--error)', cursor: 'pointer' }}
                          title="견적서 삭제"
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
      <>
      {showLoadModal && (
        createPortal(
        /* 팝업은 document.body에 직접 그린다.
           페이지 쪽 조상에 transform/animation이 걸려 있으면 position:fixed의 기준이 그 요소로 바뀌어
           팝업이 스크롤되는 콘텐츠 영역 안에 갇히고, 화면 기준 위치가 어긋난다. */
        <div
          onClick={() => setShowLoadModal(false)}
          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 1000, padding: `${DIALOG_TOP} 1rem 1rem` }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ ...dragStyle, background: '#fff', borderRadius: '10px', width: '90%', maxWidth: '760px', maxHeight: '88vh', display: 'flex', flexDirection: 'column', boxShadow: '0 10px 40px rgba(0,0,0,0.2)' }}
          >
            <div {...dragHandleProps} style={{ ...dragHandleProps.style, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1.2rem 1.5rem', borderBottom: '1px solid var(--border-color)' }}>
              <h4 style={{ margin: 0, fontWeight: '800', fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <FolderOpen size={18} style={{ color: 'var(--primary)' }} /> 견적서 불러오기
              </h4>
              <button type="button" onClick={() => setShowLoadModal(false)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
                <X size={20} />
              </button>
            </div>
            <div style={{ padding: '1rem 1.5rem', borderBottom: '1px solid var(--border-color)' }}>
              <div style={{ position: 'relative' }}>
                <Search size={16} style={{ position: 'absolute', left: '0.8rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  autoFocus
                  placeholder="고객명, 차종으로 검색..."
                  value={loadModalSearch}
                  onChange={(e) => setLoadModalSearch(e.target.value)}
                  style={{ width: '100%', padding: '0.6rem 1rem 0.6rem 2.2rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.9rem', outline: 'none' }}
                />
              </div>
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              {loadModalLoading ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>불러오는 중...</div>
              ) : loadModalQuotes.length === 0 ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                  {loadModalSearch.trim() ? '검색 결과가 없습니다.' : '저장된 견적서가 없습니다.'}
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-main)', borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)', textAlign: 'left' }}>
                      <th style={{ padding: '0.6rem 1rem' }}>고객명</th>
                      <th style={{ padding: '0.6rem 1rem' }}>차종 / 사양</th>
                      <th style={{ padding: '0.6rem 1rem' }}>차량총액</th>
                      <th style={{ padding: '0.6rem 1rem' }}>작성일</th>
                      <th style={{ padding: '0.6rem 1rem' }}>상태</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadModalQuotes.map(q => (
                      <tr
                        key={q._id}
                        onClick={() => handleSelectQuoteFromModal(q)}
                        style={{ borderBottom: '1px solid #f0f0f0', cursor: 'pointer' }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = '#f5f5f5'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = '#fff'; }}
                      >
                        <td style={{ padding: '0.6rem 1rem', fontWeight: '700' }}>{formatCustomerName(q.customer)}</td>
                        <td style={{ padding: '0.6rem 1rem' }}>{q.vehicleModel || '-'}</td>
                        <td style={{ padding: '0.6rem 1rem' }}>{q.totalPrice ? `${q.totalPrice.toLocaleString()}원` : '-'}</td>
                        <td style={{ padding: '0.6rem 1rem' }}>{new Date(q.createdAt).toLocaleDateString()}</td>
                        <td style={{ padding: '0.6rem 1rem' }}>
                          <span style={{
                            background: q.status === '계약전환' ? '#dcfce7' : '#e2e8f0',
                            color: q.status === '계약전환' ? '#16a34a' : '#475569',
                            padding: '0.2rem 0.5rem',
                            borderRadius: '4px',
                            fontSize: '0.75rem',
                            fontWeight: '600'
                          }}>
                            {q.status || '작성중'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>, document.body)
      )}

      {/* Section 1: Customer info */}
      <div style={{ background: 'var(--bg-main)', padding: '1.2rem 1.5rem', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 style={{ fontWeight: '700', color: 'var(--text-bright)', margin: 0 }}>👥 1. 고객 정보 지정</h4>
          <button 
            type="button"
            onClick={() => {
              setUseExistingCustomer(!useExistingCustomer);
              setVehicles(prev => prev.map(v => ({ ...v, quoteId: null })));
            }}
            style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', background: 'var(--primary)', color: '#fff', border: 'none', padding: '0.4rem 0.8rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: '600', cursor: 'pointer' }}
          >
            {useExistingCustomer ? <><UserPlus size={14} /> 신규 고객 등록하기</> : <><Users size={14} /> 기존 고객 검색하기</>}
          </button>
        </div>

        {useExistingCustomer ? (
          <div style={{ position: 'relative' }}>
            <div style={{ position: 'relative' }}>
              <input 
                type="text" 
                placeholder="고객명(성/이름), 차량정보, 연락처, 사업자번호 등으로 검색..."
                value={customerSearchQuery}
                onChange={(e) => {
                  setCustomerSearchQuery(e.target.value);
                  setIsDropdownOpen(true);
                }}
                onFocus={() => setIsDropdownOpen(true)}
                style={{ width: '100%', padding: '0.6rem 1rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.9rem', outline: 'none', background: '#fff' }}
              />
              {customerSearchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomerSearchQuery('');
                    setSelectedCustomerId('');
                    setSelectedCustomer(null);
                    setIsDropdownOpen(true);
                  }}
                  style={{
                    position: 'absolute',
                    right: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    fontSize: '0.9rem',
                    zIndex: 2
                  }}
                >
                  ✕
                </button>
              )}
            </div>

            {isDropdownOpen && (
              <div 
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  background: '#fff',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                  zIndex: 1000,
                  maxHeight: '300px',
                  overflowY: 'auto',
                  marginTop: '4px'
                }}
              >
                {customerSearchResults.length === 0 ? (
                  <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                    검색 결과가 없습니다.
                  </div>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                    <thead>
                      <tr style={{ background: '#fafafa', borderBottom: '1px solid #e8e8e8', color: '#666', fontSize: '0.78rem' }}>
                        <th style={{ padding: '0.6rem 0.8rem', fontWeight: '700' }}>성</th>
                        <th style={{ padding: '0.6rem 0.8rem', fontWeight: '700' }}>이름</th>
                        <th style={{ padding: '0.6rem 0.8rem', fontWeight: '700' }}>차량정보</th>
                        <th style={{ padding: '0.6rem 0.8rem', fontWeight: '700' }}>휴대전화</th>
                        <th style={{ padding: '0.6rem 0.8rem', fontWeight: '700' }}>사업자/주민번호</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customerSearchResults.map(c => {
                        const isSelected = c._id === selectedCustomerId;
                        const surname = c.surname || c.name || '-';
                        const givenName = c.givenName || c.displayName || c.contactName || '-';
                        return (
                          <tr
                            key={c._id}
                            onClick={() => {
                              setSelectedCustomerId(c._id);
                              setSelectedCustomer(c);
                              setCustomerSearchQuery((c.surname || c.name || '').trim());
                              setIsDropdownOpen(false);
                              // 다른 고객으로 바꿨으므로 이전에 불러왔던 견적서와의 연결을 끊는다
                              // (안 그러면 저장 시 그 고객의 견적서가 지금 고객 데이터로 덮어써질 수 있음)
                              setVehicles(prev => prev.map(v => ({ ...v, quoteId: null })));
                              // 목록 검색 응답은 companies가 populate 안 되어 있으므로
                              // 소속 법인 정보(이름/사업자번호)가 필요해 상세 조회로 보강한다.
                              fetch(`${API_HOST}/api/customers/${c._id}`)
                                .then(res => res.ok ? res.json() : null)
                                .then(full => { if (full) setSelectedCustomer(full); })
                                .catch(() => {});
                            }}
                            style={{
                              borderBottom: '1px solid #f0f0f0',
                              cursor: 'pointer',
                              background: isSelected ? '#e6f7ff' : '#fff',
                              transition: 'background 0.15s'
                            }}
                            onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.background = '#f5f5f5'; }}
                            onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.background = '#fff'; }}
                          >
                            <td style={{ padding: '0.6rem 0.8rem', fontWeight: '700', color: '#111' }}>{surname}</td>
                            <td style={{ padding: '0.6rem 0.8rem', fontWeight: '600', color: '#333' }}>{givenName}</td>
                            <td style={{ padding: '0.6rem 0.8rem', color: '#555' }}>{c.companyName || '-'}</td>
                            <td style={{ padding: '0.6rem 0.8rem', color: '#666' }}>{c.mobilePhone || c.contactPhone || '-'}</td>
                            <td style={{ padding: '0.6rem 0.8rem', color: '#777', fontSize: '0.78rem' }}>{c.bizNo || '-'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {isDropdownOpen && (
              <div 
                onClick={() => setIsDropdownOpen(false)}
                style={{
                  position: 'fixed',
                  top: 0,
                  bottom: 0,
                  left: 0,
                  right: 0,
                  zIndex: 999,
                  background: 'transparent'
                }}
              />
            )}

            {selectedCustomer && (
              <div style={{ marginTop: '0.8rem', background: '#fff', border: '1px solid #d9d9d9', borderRadius: '6px', padding: '0.8rem 1rem', display: 'flex', flexWrap: 'wrap', gap: '1.5rem', fontSize: '0.82rem', color: '#555' }}>
                <div>
                  <strong>선택된 고객:</strong> <span style={{ color: 'var(--primary)', fontWeight: '700', fontSize: '0.9rem' }}>{formatCustomerName(selectedCustomer)}</span>
                </div>
                {selectedCustomer.companyName && (
                  <div>
                    <strong>차량정보:</strong> {selectedCustomer.companyName}
                  </div>
                )}
                <div>
                  <strong>연락처:</strong> {selectedCustomer.contactPhone || selectedCustomer.mobilePhone || '-'}
                </div>
                <div>
                  <strong>사업자/주민번호:</strong> {selectedCustomer.bizNo || '-'}
                </div>
              </div>
            )}

            {selectedCustomer && (() => {
              const companies = (selectedCustomer.companies || []).filter(a => a.companyId);
              if (companies.length === 0) return null;

              // 소속 법인이 하나뿐이어도 드롭다운으로 보여줘서 항상 다른 법인으로 바꿔 선택할 수 있게 한다.
              return (
                <div style={{ marginTop: '0.6rem', background: '#f0f7ff', border: '1px solid #bbdefb', borderRadius: '6px', padding: '0.7rem 1rem' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', color: '#0056b3', marginBottom: '0.4rem' }}>
                    법인 건: 어느 법인으로 진행할까요?
                  </label>
                  <select
                    value={selectedCompanyId}
                    onChange={(e) => setSelectedCompanyId(e.target.value)}
                    style={{ width: '100%', maxWidth: '360px', padding: '0.5rem 0.7rem', borderRadius: '6px', border: '1px solid #91d5ff', fontSize: '0.85rem', background: '#fff' }}
                  >
                    {companies.map((a) => (
                      <option key={a.companyId._id} value={a.companyId._id}>
                        {a.companyId.name} {a.companyId.bizNo ? `(${a.companyId.bizNo})` : ''}{a.isPrimary ? ' (주 소속)' : ''}{a.role ? ` - ${a.role}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })()}

            {selectedCustomer && customerQuotes.length > 0 && (
              <div style={{ marginTop: '0.6rem' }}>
                <button
                  type="button"
                  onClick={() => setShowQuoteHistory(!showQuoteHistory)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '0.4rem',
                    background: 'none', border: 'none', color: 'var(--primary)',
                    fontSize: '0.82rem', fontWeight: '700', cursor: 'pointer', padding: '0.2rem 0'
                  }}
                >
                  {showQuoteHistory ? '▲' : '▼'} 이 고객의 지난 견적 {customerQuotes.length}건 불러오기
                </button>
                {showQuoteHistory && (
                  <div style={{ marginTop: '0.4rem', border: '1px solid #d9d9d9', borderRadius: '6px', background: '#fff', overflow: 'hidden' }}>
                    {customerQuotes.map(q => (
                      <div
                        key={q._id}
                        onClick={() => handleLoadQuote(q)}
                        style={{
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                          padding: '0.6rem 0.9rem', borderBottom: '1px solid #f0f0f0',
                          cursor: 'pointer', fontSize: '0.82rem'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.background = '#f6f8fb'}
                        onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                      >
                        <div>
                          <span style={{ color: '#8c8c8c', marginRight: '0.6rem' }}>{new Date(q.createdAt).toLocaleDateString('ko-KR')}</span>
                          <span style={{ fontWeight: '700' }}>{q.vehicleModel}</span>
                          {q.status === '계약전환' && (
                            <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', background: '#e6f7ff', color: '#1890ff', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>계약전환됨</span>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          <span style={{ color: 'var(--primary)', fontWeight: '700' }}>{(q.totalPrice || 0).toLocaleString()}원</span>
                          <ArrowRight size={14} color="#8c8c8c" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '0.3rem' }}>고객/법인명 *</label>
              <input type="text" placeholder="예: (주)렌트베네핏" value={newCustomer.name} onChange={(e) => setNewCustomer({...newCustomer, name: e.target.value})} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '0.3rem' }}>사업자/주민번호 *</label>
              <input type="text" placeholder="123-45-67890" value={newCustomer.bizNo} onChange={(e) => setNewCustomer({...newCustomer, bizNo: e.target.value})} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '0.3rem' }}>대표자명</label>
              <input type="text" value={newCustomer.ceoName} onChange={(e) => setNewCustomer({...newCustomer, ceoName: e.target.value})} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '0.3rem' }}>고객 연락처</label>
              <input type="text" value={newCustomer.contactPhone} onChange={(e) => setNewCustomer({...newCustomer, contactPhone: e.target.value})} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem' }} />
            </div>
          </div>
        )}
      </div>

      {/* 🚗 차량 비교 탭 선택 */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', background: 'var(--bg-main)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', alignItems: 'center' }}>
        <div style={{ fontSize: '0.85rem', fontWeight: '700', color: 'var(--text-main)', marginRight: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
          <Car size={16} /> 비교 차량 목록:
        </div>
        {vehicles.map((v, index) => {
          const isSelected = v.id === selectedVehicleId;
          const colorObj = getVehicleColor(index);
          return (
            <div 
              key={v.id} 
              onClick={() => setSelectedVehicleId(v.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.5rem 0.8rem',
                borderRadius: '6px',
                border: isSelected ? `2px solid ${colorObj.primary}` : `1px solid ${colorObj.border}`,
                background: isSelected ? colorObj.primary : colorObj.light,
                color: isSelected ? '#fff' : colorObj.dark,
                fontWeight: '700',
                fontSize: '0.85rem',
                cursor: 'pointer',
                transition: 'all 0.15s ease-in-out',
                boxShadow: isSelected ? `0 2px 8px ${colorObj.primary}33` : 'none'
              }}
            >
              <span>차량 {index + 1} ({v.carModel ? (v.carModel.length > 15 ? v.carModel.substring(0, 15) + '...' : v.carModel) : '모델명 미입력'})</span>
              {vehicles.length > 1 && (
                <span style={{ display: 'flex', alignItems: 'center', marginLeft: '0.15rem' }}>
                  {[
                    { dir: -1, Icon: ChevronLeft, label: '앞으로 이동', disabled: index === 0 },
                    { dir: 1, Icon: ChevronRight, label: '뒤로 이동', disabled: index === vehicles.length - 1 }
                  ].map(({ dir, Icon, label, disabled }) => (
                    <button
                      key={dir}
                      type="button"
                      title={label}
                      disabled={disabled}
                      onClick={(e) => handleMoveVehicle(v.id, dir, e)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: isSelected ? '#fff' : colorObj.dark,
                        cursor: disabled ? 'default' : 'pointer',
                        opacity: disabled ? 0.25 : 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 0,
                        borderRadius: '4px'
                      }}
                    >
                      <Icon size={15} />
                    </button>
                  ))}
                </span>
              )}
              {vehicles.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => handleDeleteVehicle(v.id, e)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: isSelected ? '#fff' : colorObj.dark,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0.1rem',
                    borderRadius: '4px',
                    marginLeft: '0.2rem'
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = '#ff4d4f'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = isSelected ? '#fff' : colorObj.dark; }}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={handleAddVehicle}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.3rem',
            padding: '0.5rem 0.8rem',
            borderRadius: '6px',
            border: '1px dashed var(--primary)',
            background: '#e6f7ff',
            color: 'var(--primary)',
            fontWeight: '700',
            fontSize: '0.85rem',
            cursor: 'pointer',
            transition: 'all 0.15s ease-in-out'
          }}
          onMouseEnter={(e) => { e.currentTarget.style.background = '#bae7ff'; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = '#e6f7ff'; }}
        >
          <Plus size={14} /> 차량 추가
        </button>
      </div>

      {/* 차량 기본 정보 */}
      <div style={{ background: 'var(--bg-main)', padding: '1.2rem 1.5rem', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <h4 style={{ fontWeight: '700', color: activeVehicleColor.dark, margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Car size={18} style={{ color: activeVehicleColor.primary }} /> 차량 {activeIndex} 기본 정보
        </h4>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.8rem' }}>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '0.2rem' }}>차종 / 모델명</label>
            <input type="text" value={activeVehicle.carModel} onChange={(e) => updateActiveVehicle({ carModel: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff' }} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '0.2rem' }}>옵션 품목</label>
            <textarea 
              rows={2}
              value={activeVehicle.carOptionsName} 
              onChange={(e) => updateActiveVehicle({ carOptionsName: e.target.value })} 
              style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', resize: 'vertical', fontFamily: 'inherit' }} 
              placeholder="옵션 품목을 상세히 기재해 주세요."
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '0.2rem' }}>기본 차량가 (원)</label>
            <input type="text" value={activeVehicle.carPrice ? toCommaString(activeVehicle.carPrice) : ''} onChange={(e) => updateActiveVehicle({ carPrice: parseNumber(e.target.value) })} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '0.2rem' }}>옵션가 (원)</label>
            <input type="text" value={toCommaString(activeVehicle.carOptionPrice)} onChange={(e) => updateActiveVehicle({ carOptionPrice: parseNumber(e.target.value) })} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '0.2rem' }}>할인 금액 (원)</label>
            <input type="text" value={toCommaString(activeVehicle.discountPrice)} onFocus={beginDiscountEdit} onBlur={endDiscountEdit} onChange={(e) => changeDiscount(parseNumber(e.target.value))} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff' }} />
            {activeVehicle.discountPrice > 0 && (
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                옵션가가 없어도 적용됩니다. 렌트료 직접입력 안은 할인만큼 월 렌트료가 내려갑니다.
              </div>
            )}
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '0.2rem' }}>탁송료 (원)</label>
            <input type="text" value={toCommaString(activeVehicle.consignmentFee)} onChange={(e) => updateActiveVehicle({ consignmentFee: parseNumber(e.target.value) })} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '0.2rem' }}>유종</label>
            <select value={activeVehicle.fuelType} onChange={(e) => updateActiveVehicle({
              fuelType: e.target.value,
              // 감면 한도가 생기기 전에 저장한 견적을 전기로 바꾸면 기본 한도를 넣는다
              ...(isElectricFuel(e.target.value) && (activeVehicle.evAcqTaxReliefCap === undefined || activeVehicle.evAcqTaxReliefCap === null) ? { evAcqTaxReliefCap: EV_ACQ_TAX_RELIEF_CAP } : {})
            })} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff' }}>
              <option value="가솔린">가솔린</option>
              <option value="디젤">디젤</option>
              <option value="LPI">LPI</option>
              <option value="하이브리드">하이브리드</option>
              <option value="전기">전기</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '0.2rem' }}>배기량 (cc)</label>
            <input type="number" value={activeVehicle.cc || ''} onChange={(e) => updateActiveVehicle({ cc: parseNumber(e.target.value) })} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '0.2rem', color: 'var(--primary)' }}>자동차세 (연간/원)</label>
            <input 
              type="text" 
              value={toCommaString(
                activeVehicle.cc <= 0 || !activeVehicle.cc ? 20000 :
                activeVehicle.cc <= 1600 ? activeVehicle.cc * 18 :
                activeVehicle.cc <= 2500 ? activeVehicle.cc * 19 : activeVehicle.cc * 24
              )} 
              disabled 
              style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#666', fontWeight: '600' }} 
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '0.2rem' }}>납기</label>
            <input type="text" value={activeVehicle.deliveryPeriod} onChange={(e) => updateActiveVehicle({ deliveryPeriod: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff' }} placeholder="예: 즉시출고 / 4주" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '0.2rem' }}>외장 색상</label>
            <input type="text" value={activeVehicle.exteriorColor} onChange={(e) => updateActiveVehicle({ exteriorColor: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff' }} placeholder="예: 크리미 화이트 펄" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', marginBottom: '0.2rem' }}>내장 색상</label>
            <input type="text" value={activeVehicle.interiorColor} onChange={(e) => updateActiveVehicle({ interiorColor: e.target.value })} style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff' }} placeholder="예: 웜그레이" />
          </div>
        </div>
      </div>

      {/* 등록비용, 금융 정보, 정비와 주행거리 보험 & 렌트베네핏 총구입가 (차량 상세 설정) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {/* 등록비용 */}
        <div style={{ background: 'var(--bg-main)', padding: '1.2rem 1.5rem', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <h4 style={{ fontWeight: '700', color: 'var(--text-bright)', margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Settings size={18} /> {activeIndex}.1 등록비용
          </h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.8rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>
                취득세 (원){selectedCalc.evAcqTaxRelief > 0 ? ' · 감면 후' : ''}
              </label>
              <input
                type="text"
                value={toCommaString(selectedCalc.acquisitionTax)}
                disabled
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#666', fontWeight: '600' }}
              />
              {selectedCalc.evAcqTaxRelief > 0 && (
                <div style={{ fontSize: '0.72rem', color: '#059669', marginTop: '0.2rem', fontWeight: '600' }}>
                  감면 전 {toCommaString(selectedCalc.acquisitionTaxGross)} − 전기차 감면 {toCommaString(selectedCalc.evAcqTaxRelief)}
                </div>
              )}
            </div>
            {isElectricFuel(activeVehicle.fuelType) && (
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', color: '#059669', fontWeight: '700', marginBottom: '0.2rem' }}>전기차 취득세 감면 한도 (원)</label>
                <input
                  type="text"
                  value={toCommaString(activeVehicle.evAcqTaxReliefCap ?? 0)}
                  onChange={(e) => updateActiveVehicle({ evAcqTaxReliefCap: parseNumber(e.target.value) })}
                  style={{ width: '100%', padding: '0.5rem', border: '1px solid #10b981', borderRadius: '6px', fontSize: '0.85rem', background: '#fff' }}
                />
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                  2026-12-31 취득분까지 140만 원. 2027년은 70만 원 안이 국회 심의 중이라 정해지면 고쳐 넣으세요. 0이면 감면 없음.
                </div>
              </div>
            )}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.2rem' }}>
                <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600' }}>공채 (원)</label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.75rem', cursor: 'pointer', color: 'var(--primary)', fontWeight: '600' }}>
                  <input 
                    type="checkbox" 
                    checked={activeVehicle.isBondExempt} 
                    onChange={(e) => updateActiveVehicle({ isBondExempt: e.target.checked })} 
                    style={{ cursor: 'pointer' }}
                  />
                  면제
                </label>
              </div>
              <input 
                type="text" 
                value={toCommaString(selectedCalc.publicBond)} 
                disabled 
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#666', fontWeight: '600' }} 
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>자동차세 (연간/원)</label>
              <input 
                type="text" 
                value={toCommaString(selectedCalc.carTaxAnnual)} 
                disabled 
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#666', fontWeight: '600' }} 
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>등록비용 (등록대행료) (원)</label>
              <input 
                type="text" 
                value={activeInputKey === `${selectedVehicleId}-global-registrationAgencyFee` ? activeInputValue : toCommaString(activeVehicle.globalRegistrationAgencyFee)} 
                onChange={(e) => {
                  setActiveInputValue(e.target.value);
                  updateActiveVehicle({ globalRegistrationAgencyFee: parseNumber(e.target.value) });
                }} 
                onFocus={() => {
                  setActiveInputKey(`${selectedVehicleId}-global-registrationAgencyFee`);
                  setActiveInputValue(activeVehicle.globalRegistrationAgencyFee.toString());
                }}
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff' }} 
              />
            </div>
          </div>
        </div>

        {/* 금융 정보 */}
        <div style={{ background: 'var(--bg-main)', padding: '1.2rem 1.5rem', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <h4 style={{ fontWeight: '700', color: 'var(--text-bright)', margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Settings size={18} /> {activeIndex}.2 금융 정보
          </h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.8rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>거래 차량가 (원)</label>
              <input type="text" value={toCommaString(selectedCalc.netVehiclePrice)} disabled style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#333', fontWeight: '600' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>조달원금율</label>
              <input type="text" value={selectedCalc.netVehiclePrice > 0 ? ((selectedCalc.fundingPrincipal / selectedCalc.netVehiclePrice) * 100).toFixed(2) + '%' : '0%'} disabled style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#333', fontWeight: '600' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>조달원금 (원)</label>
              <input type="text" value={toCommaString(selectedCalc.fundingPrincipal)} disabled style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#333', fontWeight: '600' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>기준 금리 (%)</label>
              <input 
                type="text" 
                value={activeInputKey === `${selectedVehicleId}-global-baseInterestRate` ? activeInputValue : (activeVehicle.baseInterestRate * 100).toFixed(1) + '%'} 
                onChange={(e) => {
                  setActiveInputValue(e.target.value);
                  updateActiveVehicle({ baseInterestRate: parseNumber(e.target.value) / 100 });
                }} 
                onFocus={() => {
                  setActiveInputKey(`${selectedVehicleId}-global-baseInterestRate`);
                  setActiveInputValue('');
                }}
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }} title="만기 인수가 상환: 만기에 (인수가 − 보증금)만큼 원금을 남겨 인수가로 갚는 방식. 인수가가 높을수록 조달이자가 늘어납니다.">조달 상환방식</label>
              <select
                value={activeVehicle.fundingRepaymentMode || LEGACY_FUNDING_REPAYMENT_MODE}
                onChange={(e) => updateActiveVehicle({ fundingRepaymentMode: e.target.value })}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }}
              >
                {Object.entries(FUNDING_REPAYMENT_MODES).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }} title="캐피탈 잔가군표에서 이 차종·기간·약정거리로 일반잔가를 쓸 수 있는 최대 인수가율. 인수가율이 이 값을 넘으면 넘은 1%p마다 차량가의 0.107%를 고잔가 수수료로 원가에 더합니다. 비워 두면 수수료를 붙이지 않습니다.">일반잔가 상한 (%)</label>
              <input
                type="text"
                placeholder="비우면 미적용"
                value={activeInputKey === `${selectedVehicleId}-global-generalResidualCap`
                  ? activeInputValue
                  : (activeVehicle.generalResidualCap ? (activeVehicle.generalResidualCap * 100).toFixed(1) + '%' : '')}
                onChange={(e) => {
                  setActiveInputValue(e.target.value);
                  const raw = e.target.value.trim();
                  updateActiveVehicle({ generalResidualCap: raw === '' ? null : parseNumber(raw) / 100 });
                }}
                onFocus={() => {
                  setActiveInputKey(`${selectedVehicleId}-global-generalResidualCap`);
                  setActiveInputValue(activeVehicle.generalResidualCap ? String(+(activeVehicle.generalResidualCap * 100).toFixed(2)) : '');
                }}
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>중도해지 수수료율 (%)</label>
              <input
                type="number"
                value={earlyTerminationRate}
                onChange={(e) => setEarlyTerminationRate(e.target.value)}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>연체 이율 (연 %)</label>
              <input
                type="number"
                value={lateInterestRate}
                onChange={(e) => setLateInterestRate(e.target.value)}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>이자부담율</label>
              <input type="text" value={(selectedCalc.interestRate * 100).toFixed(2) + '%'} disabled style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#333', fontWeight: '600' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>조달이자 (원)</label>
              <input type="text" value={toCommaString(selectedCalc.fundingInterest)} disabled style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#333', fontWeight: '600' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>선수금분이자 (원)</label>
              <input type="text" value={toCommaString(selectedCalc.advancePaymentInterest)} disabled style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#333', fontWeight: '600' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>월할부금 (원)</label>
              <input type="text" value={toCommaString(selectedCalc.monthlyInstallment)} disabled style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#333', fontWeight: '600' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>월할부금계 (원)</label>
              <input type="text" value={toCommaString(selectedCalc.monthlyInstallmentSum)} disabled style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#333', fontWeight: '600' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>할부 시 총구입가 (원)</label>
              <input type="text" value={toCommaString(selectedCalc.totalBuyPriceWithFinancing)} disabled style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#333', fontWeight: '600' }} />
            </div>
          </div>
        </div>

        {/* 3. 정비와 주행거리 보험 */}
        <div style={{ background: 'var(--bg-main)', padding: '1.2rem 1.5rem', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ fontWeight: '700', color: 'var(--text-bright)', margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Settings size={18} /> {activeIndex}.3 정비와 주행거리 보험 ({selectedOpt?.name || '1안'} 설정)
            </h4>
            <button 
              type="button"
              onClick={() => {
                const items = selectedOpt?.maintenanceItems || defaultMaintenanceItems;
                setTempMaintenanceItems(items.map(item => ({ ...item })));
                setTempMonthlyMaintenanceFee(selectedOpt?.monthlyMaintenanceFee || 0);
                setSubView('maintenance');
              }}
              style={{
                background: 'var(--primary-glow)',
                color: 'var(--primary)',
                border: '1px solid var(--primary)',
                borderRadius: '6px',
                padding: '0.25rem 0.6rem',
                fontSize: '0.75rem',
                fontWeight: '700',
                cursor: 'pointer',
                transition: 'all 0.2s',
                display: 'flex',
                alignItems: 'center',
                gap: '0.2rem'
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--primary)'; e.currentTarget.style.color = '#fff'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--primary-glow)'; e.currentTarget.style.color = 'var(--primary)'; }}
            >
              📋 상세내역
            </button>
          </div>
          {/* 차종 등급: 정비 단가표에서 이 등급의 정비 단가와 타이어 가격을 가져온다 */}
          {(() => {
            const detected = detectVehicleGrade(activeVehicle);
            const current = activeVehicle.vehicleGrade || '';
            return (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.78rem' }}>
                <label style={{ color: 'var(--text-muted)', fontWeight: '600' }}>차종 등급</label>
                <select
                  value={current}
                  onChange={(e) => {
                    applyMaintenanceRates(e.target.value);
                    if (e.target.value) showToast(`${GRADE_LABEL[e.target.value]} 정비 단가표를 모든 안에 적용했습니다.`, 'success');
                  }}
                  style={{ padding: '0.35rem 0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.8rem', fontWeight: '600', background: '#fff' }}
                >
                  <option value="">등급 미지정 (예전 기본 정비 내역)</option>
                  {VEHICLE_GRADES.map((g) => <option key={g.key} value={g.key}>{g.label} — {g.examples}</option>)}
                </select>
                {current && (
                  <button
                    type="button"
                    onClick={() => { applyMaintenanceRates(current); showToast('정비 단가표를 다시 불러왔습니다. 손으로 고친 정비 단가는 단가표 값으로 바뀝니다.', 'success'); }}
                    style={{ padding: '0.3rem 0.6rem', border: '1px solid var(--border-color)', borderRadius: '6px', background: 'var(--bg-surface)', fontSize: '0.75rem', fontWeight: '600', cursor: 'pointer' }}
                  >
                    단가표 다시 적용
                  </button>
                )}
                {!current && detected && (
                  <span style={{ color: '#e08a1e', fontWeight: '600' }}>차종으로 보면 {GRADE_LABEL[detected]}입니다. 등급을 고르면 단가표가 적용됩니다.</span>
                )}
                {current && detected && detected !== current && (
                  <span style={{ color: '#e08a1e', fontWeight: '600' }}>차종 이름으로는 {GRADE_LABEL[detected]}로 보입니다.</span>
                )}
              </div>
            );
          })()}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.8rem' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600' }}>정비 가입</label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.75rem', cursor: 'pointer', color: 'var(--primary)', fontWeight: '600' }}>
                  <input 
                    type="checkbox" 
                    checked={activeVehicle.isMaintenanceEnabled} 
                    onChange={(e) => updateActiveVehicle({ isMaintenanceEnabled: e.target.checked })} 
                    style={{ cursor: 'pointer' }}
                  />
                  가입
                </label>
              </div>
              <input 
                type="text" 
                value={activeVehicle.isMaintenanceEnabled ? "가입" : "미가입"} 
                disabled 
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#666', fontWeight: '600', marginTop: '0.2rem' }} 
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>월 정비비 (원)</label>
              <input 
                type="text" 
                value={toCommaString(getCalculatedMaintenanceFee(selectedOpt, activeVehicle))} 
                disabled 
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#666', fontWeight: '600' }} 
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>타이어 등급</label>
              <select
                value={selectedOpt?.tireType || 'standard'}
                onChange={(e) => {
                  const type = e.target.value;
                  const price = type === 'premium' ? recTires.premium : recTires.standard;
                  if (selectedOpt) {
                    updateActiveVehicleOption(selectedOpt.id, { tireType: type, tireUnitCost: price });
                  }
                }}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }}
              >
                <option value="standard">일반형</option>
                <option value="premium">고급형</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>제공 타이어 본수 (본)</label>
              {tireCountInput(selectedOpt, { width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem' })}
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>타이어 본당 비용 (원)</label>
              <input 
                type="text" 
                value={activeInputKey === `option-${selectedOpt?.id}-tireUnitCost` ? activeInputValue : toCommaString(selectedOpt?.tireUnitCost)} 
                onChange={(e) => {
                  setActiveInputValue(e.target.value);
                  if (selectedOpt) {
                    updateActiveVehicleOption(selectedOpt.id, { tireUnitCost: parseNumber(e.target.value) });
                  }
                }} 
                onFocus={() => {
                  if (selectedOpt) {
                    setActiveInputKey(`option-${selectedOpt.id}-tireUnitCost`);
                    setActiveInputValue(selectedOpt.tireUnitCost.toString());
                  }
                }}
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }} 
              />
              <div style={{ display: 'flex', gap: '0.3rem', marginTop: '0.3rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedOpt) {
                      updateActiveVehicleOption(selectedOpt.id, { tireType: 'standard', tireUnitCost: recTires.standard });
                    }
                  }}
                  style={{
                    background: (selectedOpt?.tireType === 'standard' || !selectedOpt?.tireType) ? 'var(--primary-glow)' : 'var(--bg-main)',
                    border: `1px solid ${(selectedOpt?.tireType === 'standard' || !selectedOpt?.tireType) ? 'var(--primary)' : 'var(--border-color)'}`,
                    borderRadius: '4px',
                    padding: '0.2rem 0.4rem',
                    fontSize: '0.75rem',
                    fontWeight: '600',
                    cursor: 'pointer',
                    color: (selectedOpt?.tireType === 'standard' || !selectedOpt?.tireType) ? 'var(--primary)' : 'var(--text-muted)'
                  }}
                >
                  일반: {toCommaString(recTires.standard)}원
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedOpt) {
                      updateActiveVehicleOption(selectedOpt.id, { tireType: 'premium', tireUnitCost: recTires.premium });
                    }
                  }}
                  style={{
                    background: selectedOpt?.tireType === 'premium' ? 'var(--primary-glow)' : 'var(--bg-main)',
                    border: `1px solid ${selectedOpt?.tireType === 'premium' ? 'var(--primary)' : 'var(--border-color)'}`,
                    borderRadius: '4px',
                    padding: '0.2rem 0.4rem',
                    fontSize: '0.75rem',
                    fontWeight: '600',
                    cursor: 'pointer',
                    color: selectedOpt?.tireType === 'premium' ? 'var(--primary)' : 'var(--text-muted)'
                  }}
                >
                  고급: {toCommaString(recTires.premium)}원
                </button>
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                * 추천: {selectedOpt?.tireType === 'premium' ? recTires.premiumLabel : recTires.standardLabel}
              </div>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>연간 주행거리 (km)</label>
              <select
                value={selectedOpt?.mileage || 20000}
                onChange={(e) => {
                  changeOptionMileage(selectedOpt, Number(e.target.value));
                }}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }}
              >
                {MILEAGE_CHOICES.map((km) => <option key={km} value={km}>{km.toLocaleString()} km</option>)}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>보험 등급</label>
              <select
                value={selectedOpt?.insuranceType || 'standard'}
                onChange={(e) => {
                  updateActiveVehicleOption(selectedOpt.id, { insuranceType: e.target.value });
                }}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }}
              >
                <option value="standard">일반형</option>
                <option value="premium">고급형</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>보험 (원)</label>
              <input 
                type="text" 
                value={activeInputKey === `${selectedVehicleId}-global-insuranceFee` ? activeInputValue : toCommaString(activeVehicle.globalInsuranceFee)} 
                onChange={(e) => {
                  setActiveInputValue(e.target.value);
                  updateActiveVehicle({ globalInsuranceFee: parseNumber(e.target.value) });
                }} 
                onFocus={() => {
                  setActiveInputKey(`${selectedVehicleId}-global-insuranceFee`);
                  setActiveInputValue(activeVehicle.globalInsuranceFee.toString());
                }}
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }} 
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>보험(자차 보험비) (원)</label>
              <input 
                type="text" 
                value={toCommaString(selectedCalc.ownCarInsuranceFee)} 
                disabled 
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#666', fontWeight: '600' }} 
              />
            </div>
          </div>
        </div>

        {/* 4. 렌트베네핏 총구입가 */}
        <div style={{ background: 'var(--bg-main)', padding: '1.2rem 1.5rem', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <h4 style={{ fontWeight: '700', color: 'var(--text-bright)', margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Settings size={18} /> {activeIndex}.4 렌트베네핏 총구입가
          </h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.8rem' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600' }}>판매관리비</label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.75rem', cursor: 'pointer', color: 'var(--primary)', fontWeight: '600' }}>
                  <input 
                    type="checkbox" 
                    checked={activeVehicle.isPandanbiEnabled} 
                    onChange={(e) => updateActiveVehicle({ isPandanbiEnabled: e.target.checked })} 
                    style={{ cursor: 'pointer' }}
                  />
                  청구 (3%)
                </label>
              </div>
              <input 
                type="text" 
                value={toCommaString(selectedCalc.pandanbi)} 
                disabled 
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#666', fontWeight: '600', marginTop: '0.2rem' }} 
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>회사 수수료율 (%)</label>
              <input 
                type="text" 
                value={activeInputKey === `${selectedVehicleId}-global-commissionRateP` ? activeInputValue : (activeVehicle.commissionRateP * 100).toFixed(1) + '%'} 
                onChange={(e) => {
                  setActiveInputValue(e.target.value);
                  updateActiveVehicle({ commissionRateP: parseNumber(e.target.value) / 100 });
                }} 
                onFocus={() => {
                  setActiveInputKey(`${selectedVehicleId}-global-commissionRateP`);
                  setActiveInputValue('');
                }}
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }} 
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>회사 수수료 (원)</label>
              <input 
                type="text" 
                value={activeInputKey === `${selectedVehicleId}-global-commissionAmount` ? activeInputValue : toCommaString(totalCarPrice * activeVehicle.commissionRateP)} 
                onChange={(e) => {
                  setActiveInputValue(e.target.value);
                  const parsedAmount = parseNumber(e.target.value);
                  const rate = totalCarPrice > 0 ? (parsedAmount / totalCarPrice) : 0;
                  updateActiveVehicle({ commissionRateP: rate });
                }} 
                onFocus={() => {
                  setActiveInputKey(`${selectedVehicleId}-global-commissionAmount`);
                  setActiveInputValue('');
                }}
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }} 
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>딜러 수수료율 (%)</label>
              <input 
                type="text" 
                value={activeInputKey === `${selectedVehicleId}-global-dealerCommissionRateP` ? activeInputValue : (activeVehicle.dealerCommissionRateP * 100).toFixed(1) + '%'} 
                onChange={(e) => {
                  setActiveInputValue(e.target.value);
                  updateActiveVehicle({ dealerCommissionRateP: parseNumber(e.target.value) / 100 });
                }} 
                onFocus={() => {
                  setActiveInputKey(`${selectedVehicleId}-global-dealerCommissionRateP`);
                  setActiveInputValue('');
                }}
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }} 
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>딜러 수수료 (원)</label>
              <input 
                type="text" 
                value={activeInputKey === `${selectedVehicleId}-global-dealerCommissionAmount` ? activeInputValue : toCommaString(totalCarPrice * activeVehicle.dealerCommissionRateP)} 
                onChange={(e) => {
                  setActiveInputValue(e.target.value);
                  const parsedAmount = parseNumber(e.target.value);
                  const rate = totalCarPrice > 0 ? (parsedAmount / totalCarPrice) : 0;
                  updateActiveVehicle({ dealerCommissionRateP: rate });
                }} 
                onFocus={() => {
                  setActiveInputKey(`${selectedVehicleId}-global-dealerCommissionAmount`);
                  setActiveInputValue('');
                }}
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#fff', color: '#333', fontWeight: '600' }} 
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600', marginBottom: '0.2rem' }}>배네핏 총구입가 (원)</label>
              <input 
                type="text" 
                value={toCommaString(selectedCalc.totalCost)} 
                disabled 
                style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', background: '#f5f5f5', color: '#333', fontWeight: '700' }} 
              />
            </div>
          </div>
        </div>
      </div>

      {/* 📊 견적비교 */}
      <div>
        <h4 style={{ fontWeight: '700', color: 'var(--text-bright)', marginBottom: '0.8rem', marginTop: 0 }}>📊 견적비교</h4>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
          {options.map(opt => {
            const calc = calculateOptionValues(opt, activeVehicle);
            const isSelected = selectedOptionIds.includes(opt.id);
            const isFinalSelected = finalSelection && finalSelection.vehicleId === activeVehicle.id && finalSelection.optionId === opt.id;
            return (
              <div
                key={opt.id}
                onClick={() => toggleOptionSelection(opt.id)}
                style={{
                  background: '#fff',
                  border: isFinalSelected ? '3px solid #10b981' : (isSelected ? `2px solid ${activeVehicleColor.primary}` : '1px solid var(--border-color)'),
                  borderRadius: '10px',
                  boxShadow: isFinalSelected ? '0 4px 16px rgba(16, 185, 129, 0.35)' : (isSelected ? `0 4px 16px ${activeVehicleColor.primary}26` : '0 2px 4px rgba(0,0,0,0.03)'),
                  cursor: 'pointer',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  transition: 'all 0.2s ease-in-out'
                }}
              >
                {/* Proposal Title Header */}
                <div 
                  onClick={() => toggleOptionSelection(opt.id)}
                  style={{ 
                    background: isSelected ? activeVehicleColor.primary : '#fafafa', 
                    color: isSelected ? '#fff' : 'var(--text-main)', 
                    padding: '0.7rem 1rem', 
                    fontWeight: '800', 
                    fontSize: '0.9rem', 
                    display: 'flex', 
                    alignItems: 'center', 
                    gap: '0.4rem',
                    cursor: 'pointer',
                    userSelect: 'none'
                  }}
                >
                  <input 
                    type="checkbox"
                    checked={isSelected}
                    readOnly
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleOptionSelection(opt.id);
                    }}
                    style={{ cursor: 'pointer', transform: 'scale(1.1)', marginRight: '0.3rem' }}
                  />
                  <span style={{ whiteSpace: 'nowrap' }}>{opt.name}</span>
                  <select
                    value={opt.contractType || '렌트'}
                    onClick={(e) => e.stopPropagation()} // 카드 선택 방지
                    onChange={(e) => updateActiveVehicleOption(opt.id, { contractType: e.target.value })}
                    title="리스는 타사에서 받은 견적 값을 그대로 입력하는 용도입니다"
                    style={{
                      padding: '0.2rem 0.3rem',
                      border: `2px solid ${getContractTypeColors(opt.contractType).solid}`,
                      borderRadius: '4px',
                      fontSize: '0.75rem',
                      fontWeight: '800',
                      color: getContractTypeColors(opt.contractType).solid,
                      background: '#fff',
                      cursor: 'pointer',
                      marginLeft: '0.4rem'
                    }}
                  >
                    {CONTRACT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>

                <div onClick={(e) => e.stopPropagation()} style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.8rem', flex: 1 }}>
                  {/* Settings Input Grid */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.5rem', fontSize: '0.8rem' }}>
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>연간 주행거리 (km)</label>
                      <select 
                        value={opt.mileage || 20000} 
                        onChange={(e) => {
                          changeOptionMileage(opt, Number(e.target.value));
                        }}
                        style={{ width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px', background: '#fff', color: '#333' }} 
                      >
                        {MILEAGE_CHOICES.map((km) => <option key={km} value={km}>{km.toLocaleString()} km</option>)}
                      </select>
                    </div>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.15rem' }}>
                        <label style={{ display: 'block', color: '#666' }}>월 정비비 (원)</label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.75rem', cursor: 'pointer', color: 'var(--primary)', fontWeight: '600' }}>
                          <input 
                            type="checkbox" 
                            checked={opt.isMaintenanceEnabled !== false} 
                            onChange={(e) => {
                              updateActiveVehicleOption(opt.id, { isMaintenanceEnabled: e.target.checked });
                            }} 
                            style={{ cursor: 'pointer', transform: 'scale(0.95)' }}
                          />
                          포함
                        </label>
                      </div>
                      <input 
                        type="text" 
                        value={opt.isMaintenanceEnabled !== false ? toCommaString(getCalculatedMaintenanceFee(opt, activeVehicle)) : '0'} 
                        disabled 
                        style={{ 
                          width: '100%', 
                          padding: '0.2rem', 
                          border: '1px solid #ccc', 
                          borderRadius: '4px', 
                          background: '#f5f5f5', 
                          color: opt.isMaintenanceEnabled !== false ? '#666' : '#bbb', 
                          fontWeight: '600' 
                        }} 
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>타이어 등급</label>
                      <select
                        value={opt.tireType || 'standard'}
                        onChange={(e) => {
                          const type = e.target.value;
                          const recTiresForOpt = tirePricesFor(activeVehicle);
                          const price = type === 'premium' ? recTiresForOpt.premium : recTiresForOpt.standard;
                          updateActiveVehicleOption(opt.id, { tireType: type, tireUnitCost: price });
                        }}
                        style={{ width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px', background: '#fff', color: '#333' }}
                      >
                        <option value="standard">일반형</option>
                        <option value="premium">고급형</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>타이어 본당 비용 (원)</label>
                      <input 
                        type="text" 
                        value={getInputValue(opt.id, 'tireUnitCost', opt.tireUnitCost)} 
                        onChange={(e) => handleInputChange(opt.id, 'tireUnitCost', e.target.value)} 
                        onFocus={() => handleFocus(opt.id, 'tireUnitCost')}
                        onBlur={handleBlur}
                        onKeyDown={handleKeyDown}
                        style={{ width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px' }} 
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>타이어 본수 (비우면 자동)</label>
                      {tireCountInput(opt, { width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px' })}
                    </div>
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>보험 등급</label>
                      <select
                        value={opt.insuranceType || 'standard'}
                        onChange={(e) => {
                          updateActiveVehicleOption(opt.id, { insuranceType: e.target.value });
                        }}
                        style={{ width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px', background: '#fff', color: '#333' }}
                      >
                        <option value="standard">일반형</option>
                        <option value="premium">고급형</option>
                      </select>
                    </div>
                    {/* 빈칸: 아래 보증금/선수금/인수가의 율(왼쪽)과 액(오른쪽)이 같은 줄에 맞게 둔다 */}
                    <div />
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>기간 (년수)</label>
                      <select 
                        value={opt.termYears || 4} 
                        onChange={(e) => {
                          const years = Number(e.target.value);
                          updateActiveVehicleOption(opt.id, { termYears: years });
                        }}
                        style={{ width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px', background: '#fff', color: '#333' }} 
                      >
                        <option value={1}>1년</option>
                        <option value={2}>2년</option>
                        <option value={3}>3년</option>
                        <option value={4}>4년</option>
                        <option value={5}>5년</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>기간 (개월수)</label>
                      <select 
                        value={opt.termYears ? Math.round(opt.termYears * 12) : 48} 
                        onChange={(e) => {
                          const months = Number(e.target.value);
                          updateActiveVehicleOption(opt.id, { termYears: months / 12 });
                        }}
                        style={{ width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px', background: '#fff', color: '#333' }} 
                      >
                        <option value={12}>12개월</option>
                        <option value={24}>24개월</option>
                        <option value={36}>36개월</option>
                        <option value={48}>48개월</option>
                        <option value={60}>60개월</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>보증금율 (%)</label>
                      <input 
                        type="text" 
                        value={getInputValue(opt.id, 'depositRate', opt.depositRate)} 
                        onChange={(e) => handleInputChange(opt.id, 'depositRate', e.target.value)} 
                        onFocus={() => handleFocus(opt.id, 'depositRate')}
                        onBlur={handleBlur}
                        onKeyDown={handleKeyDown}
                        style={{ width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px' }} 
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>보증금액 (원)</label>
                      <input 
                        type="text" 
                        value={getInputValue(opt.id, 'depositAmount', toCommaString(Math.floor((totalCarPrice * opt.depositRate) / 1000) * 1000))} 
                        onChange={(e) => handleInputChange(opt.id, 'depositAmount', e.target.value)} 
                        onFocus={() => handleFocus(opt.id, 'depositAmount')}
                        onBlur={handleBlur}
                        onKeyDown={handleKeyDown}
                        style={{ width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px' }} 
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>선수금율 (%)</label>
                      <input 
                        type="text" 
                        value={getInputValue(opt.id, 'advancePaymentRate', opt.advancePaymentRate)} 
                        onChange={(e) => handleInputChange(opt.id, 'advancePaymentRate', e.target.value)} 
                        onFocus={() => handleFocus(opt.id, 'advancePaymentRate')}
                        onBlur={handleBlur}
                        onKeyDown={handleKeyDown}
                        style={{ width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px' }} 
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>선수금액 (원)</label>
                      <input 
                        type="text" 
                        value={getInputValue(opt.id, 'advancePaymentAmount', toCommaString(Math.floor((totalCarPrice * opt.advancePaymentRate) / 1000) * 1000))} 
                        onChange={(e) => handleInputChange(opt.id, 'advancePaymentAmount', e.target.value)} 
                        onFocus={() => handleFocus(opt.id, 'advancePaymentAmount')}
                        onBlur={handleBlur}
                        onKeyDown={handleKeyDown}
                        style={{ width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px' }} 
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>인수가율 (%)</label>
                      <input 
                        type="text" 
                        value={getInputValue(opt.id, 'residualRate', opt.residualRate)} 
                        onChange={(e) => handleInputChange(opt.id, 'residualRate', e.target.value)} 
                        onFocus={() => handleFocus(opt.id, 'residualRate')}
                        onBlur={handleBlur}
                        onKeyDown={handleKeyDown}
                        style={{ width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px' }} 
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', color: '#666', marginBottom: '0.15rem' }}>인수가액 (원)</label>
                      <input 
                        type="text" 
                        value={getInputValue(opt.id, 'residualAmount', toCommaString(Math.floor((totalCarPrice * opt.residualRate) / 1000) * 1000))} 
                        onChange={(e) => handleInputChange(opt.id, 'residualAmount', e.target.value)} 
                        onFocus={() => handleFocus(opt.id, 'residualAmount')}
                        onBlur={handleBlur}
                        onKeyDown={handleKeyDown}
                        style={{ width: '100%', padding: '0.2rem', border: '1px solid #ccc', borderRadius: '4px' }} 
                      />
                    </div>
                    {/* 만기 반납이면 고객 견적서에는 금액 대신 '만기 반납'만 찍고, 위 인수가는 이익 계산에만 쓴다(대표님 2026-12-15) */}
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontWeight: '700', color: opt.returnOnly ? '#b45309' : '#666', cursor: 'pointer' }}>
                        <input type="checkbox" checked={!!opt.returnOnly} onChange={(e) => handleOptionChange(opt.id, 'returnOnly', e.target.checked)} />
                        만기 반납
                      </label>
                      {opt.returnOnly && (
                        <div style={{ color: '#b45309', fontSize: '0.72rem', marginTop: '0.1rem' }}>
                          위 인수가는 내부 계산용(반납 차 예상 시세)입니다. 견적서에는 &apos;만기 반납&apos;으로 찍힙니다.
                        </div>
                      )}
                    </div>
                  </div>

                  <hr style={{ border: 'none', borderTop: '1px solid #eee', margin: '0.3rem 0' }} />

                  {/* Mode & Target Pricing Selector */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.8rem' }}>
                    <div style={{ display: 'flex', gap: '1rem', fontWeight: '600' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', cursor: 'pointer' }}>
                        <input type="radio" checked={opt.calcMode === 'manual'} onChange={() => handleOptionChange(opt.id, 'calcMode', 'manual')} />
                        렌트료 직접입력
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', cursor: 'pointer' }}>
                        <input type="radio" checked={opt.calcMode === 'auto'} onChange={() => handleOptionChange(opt.id, 'calcMode', 'auto')} />
                        영업이익 지정
                      </label>
                    </div>

                    {opt.calcMode === 'manual' ? (
                      <div>
                        <label style={{ display: 'block', fontWeight: '700', marginBottom: '0.2rem', color: activeVehicleColor.primary }}>월 렌트료 입력 (원)</label>
                        <input
                          type="text"
                          value={opt.monthlyFeeInput ? toCommaString(opt.monthlyFeeInput) : ''}
                          onChange={(e) => handleOptionChange(opt.id, 'monthlyFeeInput', parseNumber(e.target.value))}
                          style={{ width: '100%', padding: '0.4rem', border: `2px solid ${activeVehicleColor.primary}`, borderRadius: '4px', fontSize: '0.9rem', fontWeight: '700', outline: 'none' }}
                        />
                      </div>
                    ) : (
                      <div>
                        <label style={{ display: 'block', fontWeight: '700', marginBottom: '0.2rem', color: '#10b981' }}>목표 영업이익 입력 (원)</label>
                        <input 
                          type="text" 
                          value={toCommaString(opt.targetProfitInput)} 
                          onChange={(e) => handleOptionChange(opt.id, 'targetProfitInput', parseNumber(e.target.value))} 
                          style={{ width: '100%', padding: '0.4rem', border: '2px solid #10b981', borderRadius: '4px', fontSize: '0.9rem', fontWeight: '700', outline: 'none' }} 
                        />
                      </div>
                    )}
                  </div>

                  {/* Calculations breakdown list */}
                  <div style={{ background: '#fafafa', borderRadius: '6px', padding: '0.6rem 0.8rem', fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: 'auto' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#666' }}>조달원금</span>
                      <span style={{ fontWeight: '600' }}>{toCommaString(calc.fundingPrincipal)}원</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#666' }}>적용 이자율</span>
                      <span style={{ fontWeight: '600', color: '#fa8c16' }}>{(calc.interestRate * 100).toFixed(2)}%</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#666' }}>조달이자 ({FUNDING_REPAYMENT_MODES[calc.fundingRepaymentMode] || 'PMT'})</span>
                      <span style={{ fontWeight: '600' }}>{toCommaString(calc.grossFundingInterest)}원</span>
                    </div>
                    {calc.depositInterestBenefit > 0 && (
                      <>
                        {/* 보증금은 계약 내내 통째로 들고 있어 보증금 × 금리 × 기간만큼 이자를 아낀다 */}
                        <div style={{ display: 'flex', justifyContent: 'space-between' }} title="보증금 × 적용 이자율 × 계약 기간">
                          <span style={{ color: '#666' }}>보증금 이자 이득</span>
                          <span style={{ fontWeight: '600', color: '#10b981' }}>- {toCommaString(calc.depositInterestBenefit)}원</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: '#666' }}>실제 조달 부담</span>
                          <span style={{ fontWeight: '600' }}>{toCommaString(calc.fundingInterest)}원</span>
                        </div>
                      </>
                    )}
                    {calc.highResidualFee > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#666' }}>고잔가 수수료 (상한 {(calc.generalResidualCap * 100).toFixed(1)}% 초과)</span>
                        <span style={{ fontWeight: '600', color: '#fa8c16' }}>{toCommaString(calc.highResidualFee)}원</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#666' }}>총구입원가(비용포함)</span>
                      <span style={{ fontWeight: '600' }}>{toCommaString(calc.totalCost)}원</span>
                    </div>
                    <hr style={{ border: 'none', borderTop: '1px dotted #ccc', margin: '0.15rem 0' }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                      <span style={{ fontWeight: '700' }}>월 렌트료</span>
                      <span style={{ fontWeight: '800', color: 'var(--primary)' }}>{toCommaString(calc.monthlyLeaseFee)}원</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                      <span style={{ fontWeight: '700' }}>영업이익</span>
                      <span style={{ fontWeight: '800', color: calc.profitMargin >= 0 ? '#10b981' : '#ff4d4f' }}>
                        {toCommaString(calc.profitMargin)}원
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#666' }}>영업마진율 (AD31)</span>
                      <span style={{ fontWeight: '600' }}>{(calc.profitRate * 100).toFixed(2)}%</span>
                    </div>
                    {/* 자금이 들어가고 돌아오는 시점까지 따진 수익률. 조달금리보다 낮으면 빌린 돈 이자도 못 버는 견적이라 빨간색으로 보인다. */}
                    <div style={{ display: 'flex', justifyContent: 'space-between' }} title="사업 IRR(연, 세전): 조달이자를 뺀 실제 투입액 대비, 월 렌트료와 만기 인수가로 돌아오는 수익률. 적용 이자율보다 낮으면 빨간색입니다.">
                      <span style={{ color: '#666' }}>사업 IRR (연, 세전)</span>
                      <span style={{ fontWeight: '600', color: calc.businessIrr === null ? '#999' : (calc.businessIrr < calc.interestRate ? '#ff4d4f' : '#10b981') }}>
                        {calc.businessIrr === null ? '-' : (calc.businessIrr * 100).toFixed(2) + '%'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleFinalSelection(opt, activeVehicle);
                    }}
                    style={{
                      marginTop: '0.6rem',
                      background: isFinalSelected ? '#10b981' : 'var(--primary)',
                      color: '#fff',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '0.5rem',
                      fontSize: '0.85rem',
                      fontWeight: '700',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.3rem',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
                      transition: 'background 0.2s'
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = isFinalSelected ? '#059669' : 'var(--primary-dark, #0050b3)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = isFinalSelected ? '#10b981' : 'var(--primary)'; }}
                  >
                    <CheckCircle size={15} /> {isFinalSelected ? '최종선택됨' : '최종선택'}
                  </button>
                </div>
              </div>
            );
          })}

          {/* 안 추가 카드 (+) */}
          <div 
            onClick={handleAddOption}
            style={{
              background: '#f9f9f9',
              border: '2px dashed var(--border-color)',
              borderRadius: '10px',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: '400px',
              transition: 'all 0.2s ease-in-out',
              gap: '0.5rem',
              color: 'var(--text-muted)'
            }}
            onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--primary)'; e.currentTarget.style.color = 'var(--primary)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border-color)'; e.currentTarget.style.color = 'var(--text-muted)'; }}
          >
            <span style={{ fontSize: '3rem', fontWeight: '300' }}>+</span>
            <span style={{ fontSize: '0.9rem', fontWeight: '600' }}>안 추가하기</span>
          </div>
        </div>
      </div>

       {/* Selected option summary display */}
       <div style={{ background: '#f8f9fa', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '1.2rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
         <div>
           <span style={{ fontSize: '0.85rem', color: 'var(--text-bright)', fontWeight: '700' }}>선택된 안: </span>
           <div style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '0.6rem', marginLeft: '0.4rem' }}>
             {vehicles.map((veh, vIdx) => {
               const vColor = getVehicleColor(vIdx);
               const sIds = veh.selectedOptionIds || (veh.selectedOptionId ? [veh.selectedOptionId] : [1]);
               const sOpts = (veh.options || []).filter(o => sIds.includes(o.id));
               if (sOpts.length === 0) return null;
               
               const modelShortName = veh.carModel 
                 ? (veh.carModel.length > 15 ? veh.carModel.substring(0, 15) + '...' : veh.carModel) 
                 : '차종 미입력';
               
               return (
                 <span 
                   key={veh.id} 
                   style={{ 
                     background: vColor.light, 
                     border: `1px solid ${vColor.border}`, 
                     borderRadius: '4px', 
                     padding: '0.15rem 0.4rem', 
                     fontSize: '0.8rem', 
                     color: vColor.dark, 
                     fontWeight: '700' 
                   }}
                 >
                   차량 {vIdx + 1}({modelShortName}): {sOpts.map(o => `${o.name}${o.companyName ? ` (${o.companyName})` : ''}`).join(', ')}
                 </span>
               );
             })}
           </div>
         </div>
         <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', marginTop: '0.2rem', fontSize: '0.88rem', color: '#111' }}>
           {displaySelectedOptions.map(({ veh, vIdx, vColor, opt, calc }) => {
             const modelShortName = veh.carModel 
               ? (veh.carModel.length > 12 ? veh.carModel.substring(0, 12) + '...' : veh.carModel) 
               : '차종 미입력';
             
             return (
               <div 
                 key={`${veh.id}-${opt.id}`} 
                 style={{ 
                   background: vColor.light, 
                   border: `2px solid ${vColor.border}`, 
                   borderRadius: '6px', 
                   padding: '0.6rem 1rem', 
                   display: 'flex', 
                   gap: '1rem', 
                   flexWrap: 'wrap', 
                   alignItems: 'center',
                   boxShadow: '0 2px 4px rgba(0,0,0,0.02)'
                 }}
               >
                 <span style={{ fontWeight: '800', color: vColor.dark }}>
                   [차량 {vIdx + 1}: {modelShortName}] {opt.name}{opt.companyName ? ` (${opt.companyName})` : ''}
                 </span>
                 <span style={{ color: '#444' }}><strong>기간:</strong> {opt.termYears}년 ({opt.termYears * 12}개월)</span>
                 <span style={{ color: '#444' }}><strong>보증금:</strong> {toCommaString(calc.deposit)}원 ({opt.depositRate * 100}%)</span>
                 <span style={{ color: '#444' }}><strong>월 렌트료:</strong> <strong style={{ color: vColor.primary, fontSize: '1rem' }}>{toCommaString(calc.monthlyLeaseFee)}원</strong></span>
               </div>
             );
           })}
         </div>
         <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', borderTop: '1px dotted var(--border-color)', paddingTop: '0.4rem', marginTop: '0.2rem' }}>
           * 저장 또는 계약 전환 시 선택된 안들의 조건 정보가 함께 보존되며, 차량 1의 첫 번째 선택된 안이 주계약 기본정보로 연동됩니다.
         </div>
       </div>

      {/* Created By & Actions */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border-color)', paddingTop: '1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.85rem', fontWeight: '600' }}>작성 담당자:</span>
          <input 
            type="text" 
            value={createdBy} 
            onChange={(e) => setCreatedBy(e.target.value)} 
            style={{ padding: '0.4rem 0.6rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.85rem', outline: 'none', width: '120px', background: '#fff' }}
          />
        </div>

        <div style={{ display: 'flex', gap: '1rem' }}>
          <button 
            type="button"
            onClick={() => handleSaveQuote(false)}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: '#fff', border: '1px solid var(--border-color)', color: 'var(--text-main)', padding: '0.7rem 1.5rem', borderRadius: '8px', fontWeight: '600', cursor: 'pointer', transition: 'all 0.2s' }}
            className="btn-save-draft"
          >
            <Save size={16} /> 견적 저장
          </button>
          
          <button 
            type="button"
            onClick={() => handleSaveQuote(true)}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'var(--primary)', border: 'none', color: '#fff', padding: '0.7rem 1.5rem', borderRadius: '8px', fontWeight: '600', cursor: 'pointer', transition: 'all 0.2s' }}
            className="btn-convert-contract"
          >
            계약서 등록 전환 <ArrowRight size={16} />
          </button>
        </div>
      </div>

      {/* 📋 비교견적서 (차량 조건비교표) */}
      <div 
        id="print-comparison-area" 
        style={{ 
          marginTop: '1rem', 
          background: '#fff', 
          border: '1px solid var(--border-color)', 
          borderRadius: '16px', 
          padding: '2.5rem', 
          boxShadow: 'var(--shadow-premium)'
        }}
        className="comparison-sheet-section"
      >
        {/* 견적서 인쇄 양식 선택 탭 (no-print) */}
        <div className="no-print" style={{ 
          display: 'flex', 
          gap: '0.5rem', 
          marginBottom: '1.5rem', 
          background: 'var(--bg-main)', 
          padding: '0.4rem', 
          borderRadius: '10px', 
          border: '1px solid var(--border-color)',
          alignSelf: 'flex-start',
          width: 'fit-content'
        }}>
          <button
            type="button"
            onClick={() => setPrintFormType('rental')}
            style={{
              padding: '0.5rem 1rem',
              borderRadius: '6px',
              border: 'none',
              fontSize: '0.8rem',
              fontWeight: '700',
              cursor: 'pointer',
              background: printFormType === 'rental' ? 'var(--primary)' : 'transparent',
              color: printFormType === 'rental' ? '#fff' : 'var(--text-muted)',
              transition: 'all 0.15s ease'
            }}
          >
            📄 장기렌터카 견적서
          </button>
          <button
            type="button"
            onClick={() => setPrintFormType('comparison')}
            style={{
              padding: '0.5rem 1rem',
              borderRadius: '6px',
              border: 'none',
              fontSize: '0.8rem',
              fontWeight: '700',
              cursor: 'pointer',
              background: printFormType === 'comparison' ? 'var(--primary)' : 'transparent',
              color: printFormType === 'comparison' ? '#fff' : 'var(--text-muted)',
              transition: 'all 0.15s ease'
            }}
          >
            📋 비교 견적서 (조건비교표)
          </button>
        </div>

        {/* 문서에 들어갈 특이사항/비고를 미리 입력하는 영역.
            문서 위에서 바로 타이핑하면 인쇄 영역 안에 입력칸이 들어가 있어야 해서
            PDF 변환 시 다루기 까다롭다. 입력은 여기서 받고 문서에는 결과만 찍는다. */}
        <div className="no-print" style={{
          marginBottom: '1.5rem',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-color)',
          borderRadius: '10px',
          padding: '1rem 1.2rem'
        }}>
          {printFormType === 'comparison' ? (
            <>
              {displaySelectedOptions.length > 0 && (
                <div style={{ marginBottom: '1rem', paddingBottom: '1rem', borderBottom: '1px solid var(--border-color)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.7rem', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.85rem', fontWeight: '800', color: 'var(--text-bright)' }}>회사명</span>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      타사 견적이면 회사명을 적으세요. 비교 견적서 안 이름 위 줄에 표시되고, 비워 둔 안은 {OWN_COMPANY_NAME}으로 나옵니다
                    </span>
                  </div>
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${Math.min(displaySelectedOptions.length, 4)}, 1fr)`,
                    gap: '0.7rem'
                  }}>
                    {displaySelectedOptions.map(({ veh, opt }, idx) => (
                      <div key={idx}>
                        <label style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                          fontSize: '0.76rem',
                          fontWeight: '700',
                          color: 'var(--text-muted)',
                          marginBottom: '0.25rem'
                        }}>
                          <span style={{
                            backgroundColor: getContractTypeColors(opt.contractType).solid,
                            color: '#fff',
                            padding: '0.05rem 0.35rem',
                            borderRadius: '3px',
                            fontSize: '0.75rem',
                            fontWeight: '800'
                          }}>{opt.contractType || '렌트'}</span>
                          <span>{veh.carModel ? `${veh.carModel.split(' ')[0]} ` : ''}{opt.name}</span>
                        </label>
                        <input
                          type="text"
                          value={opt.companyName || ''}
                          placeholder={OWN_COMPANY_NAME}
                          onChange={(e) => updateVehicleOption(veh.id, opt.id, { companyName: e.target.value })}
                          style={{
                            width: '100%',
                            padding: '0.5rem 0.6rem',
                            borderRadius: '6px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-main)',
                            color: 'var(--text-bright)',
                            fontSize: '0.82rem',
                            fontFamily: 'inherit'
                          }}
                        />
                        {/* 만기에 차를 사지 못하고 꼭 돌려줘야 하는 상품(벤츠 모빌리티 장기렌트 등).
                            비교 견적서에서 인수가 대신 '만기 반납', 종료 후 납입액은 보증금 반환으로 보여 준다 */}
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginTop: '0.3rem', fontSize: '0.75rem', color: 'var(--text-muted)', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={!!opt.returnOnly}
                            onChange={(e) => updateVehicleOption(veh.id, opt.id, { returnOnly: e.target.checked })}
                          />
                          만기 반납 (인수 불가)
                        </label>
                        <label style={{ display: 'block', marginTop: '0.4rem', fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted)' }}>
                          할인 금액 (원)
                          <input
                            type="text"
                            inputMode="numeric"
                            value={opt.discountPrice === null || opt.discountPrice === undefined || opt.discountPrice === '' ? '' : toCommaString(opt.discountPrice)}
                            placeholder={veh.discountPrice > 0 ? `차 할인 ${toCommaString(veh.discountPrice)}` : '할인 없음'}
                            onBlur={endOptionDiscountEdit}
                            onChange={(e) => changeOptionDiscount(veh, opt, e.target.value)}
                            style={{
                              display: 'block',
                              width: '100%',
                              marginTop: '0.2rem',
                              padding: '0.45rem 0.6rem',
                              borderRadius: '6px',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-main)',
                              color: 'var(--text-bright)',
                              fontSize: '0.82rem',
                              fontWeight: '400',
                              fontFamily: 'inherit'
                            }}
                          />
                        </label>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.7rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: '800', color: 'var(--text-bright)' }}>특이사항</span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {isSpecialNoteMerged
                    ? '비교 견적서 맨 아래 줄의 칸을 합쳐서 한 번에 표시됩니다'
                    : isSpecialNoteByVehicle
                      ? '비교 견적서 맨 아래 줄에 차종별로 한 칸씩 표시됩니다'
                      : '비교 견적서 맨 아래 줄에 안별로 표시됩니다'}
                </span>
                <div style={{ display: 'flex', gap: '0.25rem', marginLeft: 'auto' }}>
                  {[['merged', '통합'], ['vehicle', '차종별'], ['option', '안별']].map(([mode, label]) => {
                    const on = mode === 'merged' ? isSpecialNoteMerged
                      : mode === 'vehicle' ? (!isSpecialNoteMerged && isSpecialNoteByVehicle)
                        : (!isSpecialNoteMerged && !isSpecialNoteByVehicle);
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => { setIsSpecialNoteMerged(mode === 'merged'); setIsSpecialNoteByVehicle(mode === 'vehicle'); }}
                        style={{
                          padding: '0.2rem 0.6rem', borderRadius: '5px', fontSize: '0.76rem', fontWeight: '700', cursor: 'pointer',
                          border: on ? 'none' : '1px solid var(--border-color)',
                          background: on ? 'var(--primary)' : '#fff', color: on ? '#fff' : 'var(--text-muted)'
                        }}
                      >{label}</button>
                    );
                  })}
                </div>
              </div>

              {!isSpecialNoteMerged && isSpecialNoteByVehicle ? (
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${Math.max(1, Math.min(noteVehicleGroups.length, 3))}, 1fr)`,
                  gap: '0.7rem'
                }}>
                  {noteVehicleGroups.map(({ veh }) => (
                    <div key={veh.id}>
                      <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: '800', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                        {veh.carModel || '차종 미입력'}
                      </label>
                      <textarea
                        rows={6}
                        value={veh.specialNote || ''}
                        placeholder="이 차의 특이사항 (연식, 주행거리, 색상, 신차가격 등)"
                        onChange={(e) => updateVehicleById(veh.id, { specialNote: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '0.5rem 0.6rem',
                          borderRadius: '6px',
                          border: '1px solid var(--border-color)',
                          background: 'var(--bg-main)',
                          color: 'var(--text-bright)',
                          fontSize: '0.82rem',
                          fontFamily: 'inherit',
                          resize: 'vertical'
                        }}
                      />
                    </div>
                  ))}
                </div>
              ) : isSpecialNoteMerged ? (
                <textarea
                  rows={3}
                  value={mergedSpecialNote}
                  placeholder="특이사항 입력 (안 구분 없이 하나로 표시)"
                  onChange={(e) => setMergedSpecialNote(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.5rem 0.6rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-main)',
                    color: 'var(--text-bright)',
                    fontSize: '0.82rem',
                    fontFamily: 'inherit',
                    resize: 'vertical'
                  }}
                />
              ) : displaySelectedOptions.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  비교할 안을 먼저 선택해 주세요.
                </div>
              ) : (
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${Math.min(displaySelectedOptions.length, 4)}, 1fr)`,
                  gap: '0.7rem'
                }}>
                  {displaySelectedOptions.map(({ veh, opt }, idx) => (
                    <div key={idx}>
                      <label style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        fontSize: '0.76rem',
                        fontWeight: '700',
                        color: 'var(--text-muted)',
                        marginBottom: '0.25rem'
                      }}>
                        <span style={{
                          backgroundColor: getContractTypeColors(opt.contractType).solid,
                          color: '#fff',
                          padding: '0.05rem 0.35rem',
                          borderRadius: '3px',
                          fontSize: '0.75rem',
                          fontWeight: '800'
                        }}>{opt.contractType || '렌트'}</span>
                        <span>{veh.carModel ? `${veh.carModel.split(' ')[0]} ` : ''}{opt.name}</span>
                      </label>
                      <textarea
                        rows={3}
                        value={opt.specialNote || ''}
                        placeholder="특이사항 입력"
                        onChange={(e) => updateVehicleOption(veh.id, opt.id, { specialNote: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '0.5rem 0.6rem',
                          borderRadius: '6px',
                          border: '1px solid var(--border-color)',
                          background: 'var(--bg-main)',
                          color: 'var(--text-bright)',
                          fontSize: '0.82rem',
                          fontFamily: 'inherit',
                          resize: 'vertical'
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.7rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: '800', color: 'var(--text-bright)' }}>비고</span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  장기렌터카 견적서 왼쪽 하단 비고 칸에 표시됩니다
                </span>
              </div>
              <textarea
                rows={4}
                value={rentalRemark}
                placeholder="비고 입력"
                onChange={(e) => setRentalRemark(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.5rem 0.6rem',
                  borderRadius: '6px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-main)',
                  color: 'var(--text-bright)',
                  fontSize: '0.82rem',
                  fontFamily: 'inherit',
                  resize: 'vertical'
                }}
              />
            </>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.8rem', marginBottom: '2rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem' }} className="no-print">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
            <h4 style={{ fontWeight: '800', color: 'var(--text-bright)', margin: 0, fontSize: '1.2rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              {printFormType === 'comparison' ? '📋 비교견적서 (차량 조건비교표)' : '📄 장기렌터카 견적서'}
            </h4>
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {printFormType === 'comparison' 
                ? '선택하신 비교 사양을 한눈에 대조하고 인쇄용 조건표를 다운로드할 수 있습니다.' 
                : '선택하신 차량 사양의 정식 인쇄용 견적서를 출력하고 다운로드할 수 있습니다.'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={() => {
              // 견적 내용은 DB에, 인쇄한 모양 그대로의 PDF는 계약자 폴더에 남긴다.
              // 인쇄를 기다리게 하지 않도록 저장은 뒤에서 따로 돌린다.
              saveQuoteRecord({ silent: true, warnUnsaved: true }).then((result) => {
                if (result?.savedQuote?._id) archiveQuotePdf(result.savedQuote._id);
              });
              printSheet(printFormType === 'comparison'
                ? `비교견적서_${displayCustomerName}_${todayDateStr}`
                : `견적서_${displayCustomerName}_${todayDateStr}`);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              background: '#111e38',
              color: '#fff',
              border: 'none',
              padding: '0.6rem 1.2rem',
              borderRadius: '8px',
              fontWeight: '700',
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(17,30,56,0.25)',
              transition: 'var(--transition-smooth)'
            }}
          >
            인쇄하기 / PDF 다운로드
          </button>
          <button
            type="button"
            disabled={pdfMaking}
            onClick={() => downloadSheetPdf(printFormType === 'comparison'
              ? `비교견적서_${displayCustomerName}_${todayDateStr}`
              : `견적서_${displayCustomerName}_${todayDateStr}`)}
            style={{
              display: 'flex', alignItems: 'center', gap: '0.4rem', background: '#fff', color: '#111e38',
              border: '1.5px solid #111e38', padding: '0.55rem 1.1rem', borderRadius: '8px', fontWeight: '700',
              cursor: pdfMaking ? 'wait' : 'pointer', opacity: pdfMaking ? 0.6 : 1
            }}
          >
            {pdfMaking ? 'PDF 만드는 중…' : 'PDF 파일 받기 (핸드폰)'}
          </button>
          <button
            type="button"
            disabled={imageMaking}
            onClick={() => downloadSheetImage(printFormType === 'comparison'
              ? `비교견적서_${displayCustomerName}_${todayDateStr}`
              : `견적서_${displayCustomerName}_${todayDateStr}`)}
            style={{
              display: 'flex', alignItems: 'center', gap: '0.4rem', background: '#fff', color: '#ad885c',
              border: '1.5px solid #ad885c', padding: '0.55rem 1.1rem', borderRadius: '8px', fontWeight: '700',
              cursor: imageMaking ? 'wait' : 'pointer', opacity: imageMaking ? 0.6 : 1
            }}
          >
            {imageMaking ? '사진 만드는 중…' : '사진으로 받기'}
          </button>
          {printFormType === 'comparison' && (
            <button
              type="button"
              disabled={excelMaking}
              onClick={downloadComparisonXlsx}
              style={{
                display: 'flex', alignItems: 'center', gap: '0.4rem', background: '#fff', color: '#15803d',
                border: '1.5px solid #15803d', padding: '0.55rem 1.1rem', borderRadius: '8px', fontWeight: '700',
                cursor: excelMaking ? 'wait' : 'pointer', opacity: excelMaking ? 0.6 : 1
              }}
            >
              {excelMaking ? '엑셀 만드는 중…' : '엑셀로 받기'}
            </button>
          )}
          <button
            type="button"
            onClick={openQuoteMail}
            style={{
              display: 'flex', alignItems: 'center', gap: '0.4rem', background: '#059669', color: '#fff',
              border: 'none', padding: '0.6rem 1.1rem', borderRadius: '8px', fontWeight: '700', cursor: 'pointer'
            }}
          >
            <Mail size={15} /> 메일 보내기
          </button>
          {quoteMail && createPortal(
            <div role="dialog" aria-modal="true" className="no-print"
              style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
              <div style={{ background: '#fff', borderRadius: '10px', padding: '1rem 1.2rem', width: '600px', maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.6rem', fontSize: '0.88rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <b style={{ fontSize: '1rem' }}>{quoteDocLabel()} 메일 보내기</b>
                  <button type="button" onClick={() => !quoteMailSending && setQuoteMail(null)} aria-label="닫기" style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
                </div>
                {[['to', '받는 사람'], ['cc', '참조 (선택, 한 주소)'], ['subject', '제목']].map(([k, title]) => (
                  <label key={k}>
                    <div style={{ fontWeight: 700, marginBottom: '0.2rem' }}>{title}</div>
                    <input value={quoteMail[k]} onChange={(e) => setQuoteMail((m) => ({ ...m, [k]: e.target.value }))}
                      placeholder={k === 'to' ? '고객 이메일' : ''}
                      style={{ width: '100%', boxSizing: 'border-box', padding: '0.45rem 0.6rem', border: `1px solid ${k === 'to' && !isEmailText(quoteMail.to) ? '#d97706' : 'var(--border-color)'}`, borderRadius: '6px', fontSize: '0.88rem' }} />
                    {k === 'to' && !quoteMail.to && <div style={{ fontSize: '0.75rem', color: '#b45309', marginTop: '0.15rem' }}>고객 연락처에 이메일이 없습니다. 직접 적어 주세요.</div>}
                  </label>
                ))}
                <label>
                  <div style={{ fontWeight: 700, marginBottom: '0.2rem' }}>본문 <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>(아래에 회사 서명이 붙습니다)</span></div>
                  <textarea value={quoteMail.body} onChange={(e) => setQuoteMail((m) => ({ ...m, body: e.target.value }))} rows={9}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.6rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.88rem', lineHeight: 1.5, resize: 'vertical', fontFamily: 'inherit' }} />
                </label>
                <div style={{ background: '#f3f4f6', borderRadius: '6px', padding: '0.5rem 0.7rem', lineHeight: 1.6 }}>
                  <b>첨부</b> 지금 화면의 {quoteDocLabel()} PDF (인쇄와 같은 모양) · 보내는 사람 rent@sdibenefit.com
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                  <button type="button" onClick={() => setQuoteMail(null)} disabled={quoteMailSending}
                    style={{ background: '#fff', color: 'var(--text-muted)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '0.5rem 0.9rem', fontWeight: 700, cursor: 'pointer' }}>취소</button>
                  <button type="button" onClick={sendQuoteMail} disabled={quoteMailSending}
                    style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#059669', color: '#fff', border: 'none', borderRadius: '6px', padding: '0.5rem 0.9rem', fontWeight: 700, cursor: quoteMailSending ? 'wait' : 'pointer', opacity: quoteMailSending ? 0.6 : 1 }}>
                    <Mail size={14} /> {quoteMailSending ? '보내는 중…' : '보내기'}
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )}
          {imageShot && createPortal(
            <div
              onClick={closeImageShot}
              style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(15,23,42,0.85)', display: 'flex', flexDirection: 'column', padding: '12px', gap: '10px' }}
            >
              <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                {typeof navigator.canShare === 'function' && navigator.canShare({ files: [imageShot.file] }) && (
                  <button type="button" onClick={shareImageShot}
                    style={{ background: '#ad885c', color: '#fff', border: 'none', borderRadius: '8px', padding: '0.6rem 1rem', fontWeight: 800 }}>
                    사진 저장 · 카톡 보내기
                  </button>
                )}
                <button type="button" onClick={saveImageShotFile}
                  style={{ background: '#fff', color: '#111e38', border: 'none', borderRadius: '8px', padding: '0.6rem 1rem', fontWeight: 700 }}>
                  파일로 내려받기
                </button>
                <button type="button" onClick={closeImageShot}
                  style={{ marginLeft: 'auto', background: 'transparent', color: '#fff', border: '1px solid #fff', borderRadius: '8px', padding: '0.55rem 0.9rem', fontWeight: 700 }}>
                  닫기
                </button>
              </div>
              <div style={{ color: '#e2e8f0', fontSize: '0.8rem' }}>사진을 길게 눌러도 '사진 앱에 저장'할 수 있습니다. 두 손가락으로 벌리면 크게 볼 수 있습니다.</div>
              <div onClick={(e) => e.stopPropagation()} style={{ flex: 1, overflow: 'auto', background: '#fff', borderRadius: '8px' }}>
                <img src={imageShot.url} alt={imageShot.file.name} style={{ width: '100%', height: 'auto', display: 'block' }} />
              </div>
            </div>,
            document.body
          )}
          </div>
        </div>

        {/* Print & Screen Stylesheet */}
        <style dangerouslySetInnerHTML={{__html: `
          /* Screen CSS variables and classes */
          .comparison-table-wrapper {
            overflow-x: auto;
            /* 1안/2안 헤더를 고정하려면 세로로 스크롤되는 상자가 있어야 한다.
               overflow-x만 auto면 세로 스크롤이 생기지 않아 sticky가 걸릴 기준이 없다.
               화면 전용이며, 인쇄와 PDF에서는 아래에서 해제한다. */
            max-height: 72vh;
            overflow-y: auto;
            margin-top: 24px;
            border-radius: 0;
            box-shadow: none;
          }
          /* thead 전체를 한 덩어리로 고정한다. 행별로 top을 주면 1행 높이를 추정해야 하고,
             비고 칸이 rowspan으로 여러 행에 걸쳐 있어 행 단위 고정과 맞지 않는다. */
          .comparison-table-modern thead {
            position: sticky;
            top: 0;
            z-index: 3;
          }
          /* border-collapse 상태에서는 고정된 셀의 테두리가 함께 스크롤되어 사라지므로
             inset 그림자로 같은 위치에 선을 다시 그려 준다.
             화면에서만 쓴다 - html2canvas가 inset 그림자를 배경 채움으로 그려서
             PDF에서 헤더 색이 통째로 바뀐다. 인쇄/PDF에서는 아래에서 해제한다. */
          .comparison-table-modern thead th {
            box-shadow: inset 0 -1px 0 #ad885c;
          }
          .comparison-table-modern {
            width: 100%;
            border-collapse: collapse;
            font-size: 14.08px;
            color: #334155;
            background: #fff;
            border-top: 3px solid #111e38;
            border-bottom: 3px solid #111e38;
          }
          /* 항목명이 좁아지면 "고 전 납 입 액"처럼 세로로 쪼개져 행 높이가 튄다 */
          .comparison-table-modern td.row-header {
            white-space: nowrap;
          }
          .comparison-table-modern th, .comparison-table-modern td {
            padding: 12px 10px;
            border-bottom: 1px solid #e9e6e0;
            border-right: 1px solid #ad885c;
            transition: all 0.15s ease;
          }
          .comparison-table-modern thead tr:first-child th:last-child,
          .comparison-table-modern tbody tr td:last-child {
            border-right: none;
          }
          .row-header {
            color: #111e38;
            font-weight: 800;
            text-align: center !important;
            padding-left: 12px !important;
            padding-right: 12px !important;
            width: 15% !important;
            border-right: 1px solid #ad885c !important;
          }
          .value-cell {
            text-align: right !important;
            padding-right: 40px !important;
            font-weight: 500;
          }
          .badge-gold {
            background-color: #ad885c;
            color: #fff;
            padding: 2.4px 6.4px;
            border-radius: 4px;
            font-weight: 800;
            font-size: 11.52px;
            display: inline-block;
          }
          .print-only {
            display: none;
          }
          /* 장기렌터카 견적서는 A4 한 장 크기로 고정해 그린다.
             화면이 좁으면 줄이지 않고 옆으로 넘겨 보게 해서, 화면과 종이 모양이 달라지지 않게 한다. */
          .rental-sheet-scroll {
            overflow-x: auto;
            padding: 4px 2px 8px;
          }
          .rental-print-area {
            box-shadow: 0 0 0 1px #e2e8f0, 0 4px 16px rgba(15, 23, 42, 0.08);
          }

          /* Mobile responsiveness optimization */
          @media screen and (max-width: 768px) {
            .comparison-sheet-section {
              padding: 16px !important;
            }
            .comparison-table-modern {
              min-width: 800px !important;
            }
            .mobile-scroll-hint {
              display: block !important;
            }
            .customer-info-bar {
              flex-direction: column !important;
              align-items: flex-start !important;
              gap: 8px !important;
            }
          }

        `}} />

        {/* PDF Layout Content */}
        {/* PDF Layout Content */}
        {printFormType === 'comparison' ? (
          <div ref={compOuterRef} className="m-fit-outer" style={compFit.outer}>
          <div ref={compSheetRef} className={`comparison-print-area print-fit m-doc${compFitRaw ? ' m-fitted' : ''}`} style={{ maxWidth: isComparisonLandscape ? '100%' : '900px', margin: '0 auto', background: '#fff', padding: '10px', ...compFit.inner }}>
            {/* Document Title Header */}
            <div className="comparison-doc-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: isComparisonLandscape ? '12.8px' : '24px', marginTop: '4.8px', borderBottom: '2px solid #ad885c', paddingBottom: '9.6px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', width: '150px' }}>
                <span style={{ fontSize: '17.6px', fontWeight: '800', color: '#111e38' }}>(주)렌트베네핏</span>
              </div>
              <h2 className="comparison-doc-title" style={{ fontWeight: '800', fontSize: '27.2px', color: '#111e38', margin: 0, letterSpacing: '1px', flex: 1, textAlign: 'center' }}>
                차량 조건비교표
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', width: '150px' }}>
                <img src="/logo.png" alt="RENT BENefit" className="comparison-doc-logo" style={{ height: '32px', width: 'auto', objectFit: 'contain' }} />
              </div>
            </div>

            {/* Customer & Date Info Bar */}
            <div className="customer-info-bar" style={{ 
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'center', 
              marginBottom: '16px',
              color: '#111e38',
              fontSize: '15.68px',
              fontWeight: '700'
            }}>
              <div>
                <span style={{ color: '#ad885c', marginRight: '9.6px' }}>수신</span>
                <span>{displayCustomerName} 귀하</span>
              </div>
              <div style={{ color: '#555', fontWeight: '500', fontSize: '14.4px', textAlign: 'right' }}>
                <div>작성일 {todayDateStr}</div>
                <div>견적번호 RB-{todayDateStr.replace(/-/g, '').substring(2)}-{formatProfitCode(firstOption?.calc?.profitMargin)}</div>
              </div>
            </div>

            {/* Mobile Scroll Hint */}
            <div className="mobile-scroll-hint" style={{ 
              display: 'none', 
              textAlign: 'center', 
              fontSize: '12.8px', 
              color: '#ad885c', 
              backgroundColor: '#fdfbfa',
              border: '1px dashed #ad885c',
              borderRadius: '6px',
              padding: '9.6px',
              marginBottom: '16px', 
              fontWeight: '700' 
            }}>
              ← 좌우로 밀어서 전체 비교표를 확인하세요 →
            </div>

            {/* Table Wrapper */}
            <div className="comparison-table-wrapper print-fit-scroll">
              <table className="comparison-table-modern" style={{ tableLayout: 'fixed' }}>
                {/* 안 열은 내용 길이와 상관없이 늘 같은 폭(대표님 2026-11-18 "1안만 넓고 2안은 좁다").
                    구분·비고만 폭을 정하고, 안 열은 폭을 비워 남은 폭을 똑같이 나눠 갖게 한다(table-layout: fixed) */}
                {/* 안이 1개면 구분·비고를 넓혀 안 열만 혼자 넓어 보이지 않게 한다(2026-12-29 "가운데 견적 부분만 너무 넓다").
                    900px 폭 기준 240 | 420 | 240. 2안 이상은 예전처럼 140px. */}
                <colgroup>
                  <col style={{ width: displaySelectedOptions.length === 1 ? '240px' : '140px' }} />
                  {displaySelectedOptions.map((_, idx) => <col key={idx} />)}
                  <col style={{ width: displaySelectedOptions.length === 1 ? '240px' : '140px' }} />
                </colgroup>
                <thead>
                  {/* Row 1: Vehicle model colspans */}
                  <tr style={{ background: '#111e38', color: '#fff' }}>
                    {/* 구분과 비고는 같은 폭으로 둔다(양끝 균형).
                        가장 긴 항목명 "약정운행거리(년)"이 줄바꿈 없이 들어가는 값이 기준이다. */}
                    <th className="comparison-th-corner" rowSpan={hasCompanyRow ? 3 : 2} style={{ background: '#111e38', color: '#fff', fontWeight: '800', fontSize: '15.2px', width: '11%', minWidth: '140px', borderBottom: '1px solid #ad885c', textAlign: 'center', borderRight: '1px solid #ad885c' }}>구 분</th>
                    {vehicleColSpans.map((group, idx) => {
                      return (
                        <th
                          key={idx}
                          colSpan={group.span}
                          className="comparison-th-group"
                          style={{
                            background: '#111e38',
                            color: '#fff',
                            fontWeight: '800',
                            fontSize: '16px',
                            padding: '19.2px 8px',
                            borderBottom: '1px solid #ad885c',
                            borderRight: '1px solid #ad885c',
                            textAlign: 'center',
                            letterSpacing: '0.5px'
                          }}
                        >
                          {group.model}
                        </th>
                      );
                    })}
                    {/* 구분 열과 같은 값. 문구가 길면 이 폭 안에서 두 줄로 흘러간다 */}
                    <th className="comparison-th-corner" rowSpan={hasCompanyRow ? 3 : 2} style={{ background: '#111e38', color: '#fff', fontWeight: '800', fontSize: '15.2px', width: '11%', minWidth: '140px', borderBottom: '1px solid #ad885c', textAlign: 'center' }}>비고</th>
                  </tr>
                  {/* 회사명: 1안/2안 바로 위 줄 */}
                  {hasCompanyRow && (
                    <tr style={{ background: '#111e38', color: '#fff' }}>
                      {displaySelectedOptions.map(({ opt }, idx) => (
                        <th
                          key={idx}
                          className="comparison-th-company"
                          style={{
                            background: '#111e38',
                            borderBottom: '1px solid #ad885c',
                            borderRight: '1px solid #ad885c',
                            padding: '8px',
                            fontSize: '11pt',
                            fontWeight: '800',
                            color: '#fff',
                            textAlign: 'center'
                          }}
                        >
                          {opt.companyName?.trim() || OWN_COMPANY_NAME}
                        </th>
                      ))}
                    </tr>
                  )}
                  {/* Row 2: Options descriptions */}
                  <tr style={{ background: '#111e38', color: '#fff' }}>
                    {displaySelectedOptions.map(({ opt }, idx) => {
                      return (
                        <th
                          key={idx}
                          className="comparison-th-option"
                          style={{
                            background: '#111e38',
                            borderBottom: '1px solid #ad885c',
                            borderRight: '1px solid #ad885c',
                            padding: '12.8px 8px',
                            fontWeight: '700',
                            color: '#fff',
                            textAlign: 'center'
                          }}
                        >
                          {/* 1줄: 안 이름 · 렌트/리스 · 계약기간 (11pt 굵게) */}
                          <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '5.6px',
                            fontSize: '11pt',
                            fontWeight: '800',
                            lineHeight: '1.3',
                            whiteSpace: 'nowrap'
                          }}>
                            <span style={{
                              backgroundColor: '#ad885c',
                              color: '#fff',
                              padding: '1.6px 6.4px',
                              borderRadius: '4px',
                              fontWeight: '800',
                              display: 'inline-block'
                            }}>{opt.name}</span>
                            <span style={{
                              backgroundColor: getContractTypeColors(opt.contractType).solid,
                              color: '#fff',
                              padding: '1.6px 6.4px',
                              borderRadius: '4px',
                              fontWeight: '800',
                              display: 'inline-block'
                            }}>{opt.contractType || '렌트'}</span>
                            <span>{opt.termYears * 12}개월</span>
                          </div>
                          {/* 2~4줄: 조건 (9pt). 인쇄 CSS가 자식 div의 margin을 0으로 만들기 때문에
                              줄 간격은 line-height로 준다 */}
                          <div style={{
                            fontSize: '9pt',
                            fontWeight: '500',
                            color: '#cbd5e1',
                            lineHeight: '1.6',
                            marginTop: '4px'
                          }}>
                            <div>보증금 {Math.round(opt.depositRate * 100)}%</div>
                            <div>선수금 {Math.round(opt.advancePaymentRate * 100)}%</div>
                            <div>{opt.returnOnly ? '만기 반납' : `인수가 ${Math.round(opt.residualRate * 100)}%`}</div>
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {/* 차량가격 */}
                  <tr>
                    <td className="row-header" style={{ background: '#ffffff', borderRight: '1px solid #ad885c' }}>차량가격</td>
                    {displaySelectedOptions.map(({ calc }, idx) => (
                      <td key={idx} style={getCellStyles(idx, false)}>{toCommaString(calc.totalCarPrice)}</td>
                    ))}
                    <td style={{ background: '#ffffff', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                  {/* 할인 금액 + 실판매 금액 - 어느 안이든 할인이 있을 때만 두 줄을 함께 넣는다.
                      실판매 금액 = 차량가격 - 할인 금액(할인이 없는 안은 차량가격 그대로) */}
                  {displaySelectedOptions.some(({ calc }) => calc.discountAmount > 0) && (
                    <>
                    <tr>
                      <td className="row-header" style={{ background: '#ffffff', borderRight: '1px solid #ad885c' }}>할인 금액</td>
                      {displaySelectedOptions.map(({ calc }, idx) => (
                        <td key={idx} style={getCellStyles(idx, false, calc.discountAmount > 0
                          ? { fontWeight: '700', color: '#b91c1c' }
                          : { textAlign: 'center', paddingLeft: '16px', paddingRight: '16px' })}>
                          {calc.discountAmount > 0 ? `- ${toCommaString(calc.discountAmount)}` : '-'}
                        </td>
                      ))}
                      <td style={{ background: '#ffffff', textAlign: 'center', color: '#94a3b8' }}>-</td>
                    </tr>
                    <tr>
                      <td className="row-header" style={{ background: '#ffffff', borderRight: '1px solid #ad885c' }}>실판매 금액</td>
                      {displaySelectedOptions.map(({ calc }, idx) => (
                        <td key={idx} style={getCellStyles(idx, false, { fontWeight: '800', color: '#111e38' })}>
                          {toCommaString(calc.totalCarPrice - calc.discountAmount)}
                        </td>
                      ))}
                      <td style={{ background: '#ffffff', textAlign: 'center', color: '#94a3b8' }}>-</td>
                    </tr>
                    </>
                  )}
                  {/* 보증금 */}
                  <tr>
                    <td className="row-header" style={{ background: '#f9f8f6', borderRight: '1px solid #ad885c' }}>보증금</td>
                    {displaySelectedOptions.map(({ calc }, idx) => {
                      const hasDeposit = calc.deposit && calc.deposit > 0;
                      return (
                        <td 
                          key={idx} 
                          style={getCellStyles(idx, true, !hasDeposit ? { textAlign: 'center', paddingLeft: '16px', paddingRight: '16px' } : {})}
                        >
                          {hasDeposit ? toCommaString(calc.deposit) : '-'}
                        </td>
                      );
                    })}
                    <td style={{ background: '#f9f8f6', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                  {/* 선수금 */}
                  <tr>
                    <td className="row-header" style={{ background: '#ffffff', borderRight: '1px solid #ad885c' }}>선수금</td>
                    {displaySelectedOptions.map(({ calc }, idx) => {
                      const hasAdvance = calc.advancePayment && calc.advancePayment > 0;
                      return (
                        <td 
                          key={idx} 
                          style={getCellStyles(idx, false, !hasAdvance ? { textAlign: 'center', paddingLeft: '16px', paddingRight: '16px' } : {})}
                        >
                          {hasAdvance ? toCommaString(calc.advancePayment) : '-'}
                        </td>
                      );
                    })}
                    <td style={{ background: '#ffffff', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                  {/* 인수가 */}
                  <tr>
                    <td className="row-header" style={{ background: '#f9f8f6', borderRight: '1px solid #ad885c' }}>인수가</td>
                    {displaySelectedOptions.map(({ opt, calc }, idx) => (
                      <td key={idx} style={getCellStyles(idx, true, opt.returnOnly ? { textAlign: 'center', fontWeight: '700', color: '#b45309' } : {})}>
                        {opt.returnOnly ? '만기 반납' : toCommaString(calc.takeoverPrice)}
                      </td>
                    ))}
                    <td style={{ background: '#f9f8f6', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                  {/* 출고전 납입액 */}
                  <tr>
                    <td className="row-header" style={{ background: '#ffffff', borderRight: '1px solid #ad885c' }}>출고전 납입액</td>
                    {displaySelectedOptions.map(({ calc }, idx) => (
                      <td key={idx} style={getCellStyles(idx, false, { fontWeight: '800', color: '#111e38' })}>{toCommaString(calc.deposit + calc.advancePayment)}</td>
                    ))}
                    <td style={{ background: '#ffffff', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                  {/* 월 납입액 */}
                  <tr>
                    <td className="row-header" style={{ background: '#f9f8f6', borderRight: '1px solid #ad885c' }}>월 납입액</td>
                    {displaySelectedOptions.map(({ calc }, idx) => (
                      <td key={idx} style={getCellStyles(idx, true, { fontWeight: '800', fontSize: '15.2px', color: '#111e38' })}>{toCommaString(calc.monthlyLeaseFee)}</td>
                    ))}
                    <td style={{ background: '#f9f8f6', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                  {/* 기간(개월) */}
                  <tr>
                    <td className="row-header" style={{ background: '#ffffff', borderRight: '1px solid #ad885c' }}>기간(개월)</td>
                    {displaySelectedOptions.map(({ opt }, idx) => (
                      <td key={idx} style={getCellStyles(idx, false)}>{opt.termYears * 12}</td>
                    ))}
                    <td style={{ background: '#ffffff', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                  {/* 월 납입액계 */}
                  <tr>
                    <td className="row-header" style={{ background: '#f9f8f6', borderRight: '1px solid #ad885c' }}>월 납입액계</td>
                    {displaySelectedOptions.map(({ opt, calc }, idx) => (
                      <td key={idx} style={getCellStyles(idx, true, { fontWeight: '600' })}>{toCommaString(calc.monthlyLeaseFee * opt.termYears * 12)}</td>
                    ))}
                    <td style={{ background: '#f9f8f6', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                  {/* 종료 후 납입액 */}
                  <tr>
                    <td className="row-header" style={{ background: '#ffffff', borderRight: '1px solid #ad885c' }}>종료 후 납입액</td>
                    {displaySelectedOptions.map(({ opt, calc }, idx) => (
                      // 만기 반납 상품은 만기에 낼 돈이 없고 보증금만 돌려받는다
                      <td key={idx} style={getCellStyles(idx, false, opt.returnOnly ? { textAlign: 'center' } : {})}>
                        {opt.returnOnly ? (calc.deposit > 0 ? `보증금 반환 (${toCommaString(calc.deposit)})` : '-') : toCommaString(calc.takeoverPrice - calc.deposit)}
                      </td>
                    ))}
                    <td style={{ background: '#ffffff', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                  {/* 총구입가 */}
                  <tr style={{ borderTop: '2px solid #ad885c', borderBottom: '2px solid #ad885c' }}>
                    <td className="row-header" style={{ background: '#f9f8f6', borderRight: '1px solid #ad885c' }}>총구입가</td>
                    {displaySelectedOptions.map(({ opt, calc }, idx) => {
                      // 만기 반납 상품은 차를 사지 않으니 인수가를 더하지 않는다(선수금 + 월 납입액계 = 총 비용)
                      const totalBuyCost = calc.advancePayment + (calc.monthlyLeaseFee * opt.termYears * 12) + (opt.returnOnly ? 0 : calc.takeoverPrice);
                      return (
                        <td 
                          key={idx} 
                          style={getCellStyles(idx, true, { fontWeight: '800', fontSize: '15.2px' })}
                        >
                          {toCommaString(totalBuyCost)}
                          {opt.returnOnly && <div style={{ fontSize: '9pt', fontWeight: '600', color: '#b45309' }}>반납 시 총 비용</div>}
                        </td>
                      );
                    })}
                    <td style={{ background: '#f9f8f6', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                  {/* 약정운행거리(년) */}
                  <tr>
                    <td className="row-header" style={{ background: '#f9f8f6', borderRight: '1px solid #ad885c' }}>약정운행거리(년)</td>
                    {displaySelectedOptions.map(({ opt }, idx) => (
                      <td key={idx} style={getCellStyles(idx, false)}>{opt.mileage ? opt.mileage.toLocaleString() + 'km' : '20,000km'}</td>
                    ))}
                    <td style={{ background: '#f9f8f6', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                  {/* 정비 - 옵션 카드의 '월 정비비 포함' 체크박스가 그대로 반영된다 */}
                  <tr>
                    <td className="row-header" style={{ background: '#ffffff', borderRight: '1px solid #ad885c' }}>정비</td>
                    {displaySelectedOptions.map(({ opt }, idx) => (
                      <td key={idx} style={getCellStyles(idx, true, { textAlign: 'center', paddingLeft: '16px', paddingRight: '16px' })}>
                        {opt.isMaintenanceEnabled !== false ? '가입' : '미가입'}
                      </td>
                    ))}
                    <td style={{ background: '#ffffff', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                  {/* 특이사항 - 위쪽 입력 영역에서 받은 값을 표시만 한다.
                      통합이면 안별 칸을 가로로 병합해 한 칸으로 보여준다 */}
                  <tr style={{ borderBottom: '3px solid #111e38' }}>
                    <td className="row-header" style={{ background: '#f9f8f6', borderRight: '1px solid #ad885c' }}>특이사항</td>
                    {isSpecialNoteMerged ? (
                      <td
                        colSpan={displaySelectedOptions.length}
                        style={getCellStyles(0, false, { verticalAlign: 'top', whiteSpace: 'pre-wrap', lineHeight: '1.35', textAlign: 'left' })}
                      >
                        {mergedSpecialNote.trim() ? mergedSpecialNote : '-'}
                      </td>
                    ) : isSpecialNoteByVehicle ? (
                      noteVehicleGroups.map(({ veh, span, startIdx }) => (
                        <td key={veh.id} colSpan={span} style={getCellStyles(startIdx, false, { verticalAlign: 'top', whiteSpace: 'pre-wrap', lineHeight: '1.35', textAlign: 'left', borderRight: '1px solid #ad885c' })}>
                          {veh.specialNote?.trim() ? veh.specialNote : '-'}
                        </td>
                      ))
                    ) : (
                      displaySelectedOptions.map(({ opt }, idx) => (
                        <td key={idx} style={getCellStyles(idx, false, { verticalAlign: 'top', whiteSpace: 'pre-wrap', lineHeight: '1.35', textAlign: 'left' })}>
                          {opt.specialNote?.trim() ? opt.specialNote : '-'}
                        </td>
                      ))
                    )}
                    <td style={{ background: '#f9f8f6', textAlign: 'center', color: '#94a3b8' }}>-</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Footer Area */}
            <div style={{ 
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'center', 
              marginTop: '24px', 
              fontSize: '12.48px',
              color: '#777',
              fontWeight: '500',
              borderTop: '1px solid #e9e6e0',
              paddingTop: '16px'
            }}>
              <div>
                본 비교표는 계약 조건에 따라 변동될 수 있습니다.
              </div>
              <div style={{ 
                color: '#ad885c', 
                fontWeight: '800', 
                letterSpacing: '2px', 
                fontSize: '13.6px' 
              }}>
                RENT BENEFIT
              </div>
            </div>
          </div>
          </div>
        ) : (
          <div className="rental-sheet-scroll print-fit-scroll m-fit-outer" ref={rentalScrollRef} style={rentalFit.outer}>
          {/* 화면에서 A4 한 장과 같은 비율(가로 900px × 세로 1270px)로 그린다.
              인쇄와 PDF는 이 모양을 그대로 A4 한 장에 맞게 줄이기만 한다(utils/printFit.js).
              예전에는 인쇄할 때만 글자·여백을 따로 줄이고 세로를 억지로 늘려서, 화면과 종이 모양이 달랐다. */}
          <div ref={rentalSheetRef} className={`rental-print-area print-fit m-doc${rentalFit.outer ? ' m-fitted' : ''}`} style={{ width: `${RENTAL_SHEET_WIDTH_PX}px`, height: `${RENTAL_SHEET_HEIGHT_PX}px`, margin: '0 auto', background: '#fff', padding: `${RENTAL_SHEET_MARGIN_PX}px`, color: '#000', fontFamily: "'Apple SD Gothic Neo', 'Malgun Gothic', '맑은 고딕', sans-serif", fontSize: '12.16px', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', overflow: 'hidden', ...rentalFit.inner }}>
            {/* 1. Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6.4px', borderBottom: '2.5px double #000', paddingBottom: '9.6px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', width: '150px' }}>
                <span style={{ fontSize: '17.6px', fontWeight: '800', color: '#111e38' }}>(주)렌트베네핏</span>
              </div>
              <h2 style={{ fontSize: '28.8px', fontWeight: '800', color: '#111e38', margin: 0, letterSpacing: '2px', flex: 1, textAlign: 'center' }}>장기렌터카 견적서</h2>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', width: '150px' }}>
                <img src="/logo.png" alt="RENT BENefit" style={{ maxWidth: '120px', height: 'auto' }} />
              </div>
            </div>

            {/* 2. Customer & Document Meta Info */}
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', marginBottom: '4.8px' }}>
              {/* 왼쪽 테이블: 고객 및 차량 정보 */}
              <table style={{ width: '50%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '11.84px' }}>
                <tbody>
                  <tr>
                    <td style={{ width: '25%', background: '#dcdcdc', padding: '4px 6px', fontWeight: '700', border: '1px solid #000', textAlign: 'center' }}>고객명</td>
                    <td style={{ width: '75%', padding: '4px 6px', border: '1px solid #000', fontWeight: '700', fontSize: '12.48px' }}>{displayCustomerName} 귀하</td>
                  </tr>
                  <tr>
                    <td style={{ background: '#dcdcdc', padding: '4px 6px', fontWeight: '700', border: '1px solid #000', textAlign: 'center' }}>차종</td>
                    <td style={{ padding: '4px 6px', border: '1px solid #000', fontSize: '11.52px', fontWeight: '600' }}>{firstOption?.veh.carModel || '차종 미입력'}</td>
                  </tr>
                  <tr>
                    <td style={{ background: '#dcdcdc', padding: '4px 6px', fontWeight: '700', border: '1px solid #000', textAlign: 'center' }}>예상납기</td>
                    <td style={{ padding: '4px 6px', border: '1px solid #000', color: '#d9534f', fontWeight: '700' }}>{firstOption?.veh.deliveryPeriod || '협의'}</td>
                  </tr>
                  <tr>
                    <td style={{ background: '#dcdcdc', padding: '4px 6px', fontWeight: '700', border: '1px solid #000', textAlign: 'center' }}>색상</td>
                    <td style={{ padding: '4px 6px', border: '1px solid #000', fontSize: '11.52px' }}>
                      [외장]: <span style={{ color: '#d9534f', fontWeight: '700' }}>{firstOption?.veh.exteriorColor || '-'}</span>, &nbsp;
                      [내장]: <span style={{ color: '#d9534f', fontWeight: '700' }}>{firstOption?.veh.interiorColor || '-'}</span>
                    </td>
                  </tr>
                  <tr>
                    <td style={{ background: '#dcdcdc', padding: '4px 6px', fontWeight: '700', border: '1px solid #000', textAlign: 'center' }}>옵션</td>
                    <td style={{ padding: '4px 6px', border: '1px solid #000', fontSize: '11.2px', color: '#d9534f', fontWeight: '600' }}>{firstOption?.veh.carOptionsName || '-'}</td>
                  </tr>
                </tbody>
              </table>

              {/* 오른쪽 테이블: 견적 정보 및 담당자 */}
              <table style={{ width: '50%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '11.84px' }}>
                <tbody>
                  <tr>
                    <td style={{ width: '25%', background: '#dcdcdc', padding: '4px 6px', fontWeight: '700', border: '1px solid #000', textAlign: 'center' }}>작성일</td>
                    <td style={{ width: '75%', padding: '4px 6px', border: '1px solid #000', textAlign: 'center' }}>{todayDateStr}</td>
                  </tr>
                  <tr>
                    <td style={{ background: '#dcdcdc', padding: '4px 6px', fontWeight: '700', border: '1px solid #000', textAlign: 'center', whiteSpace: 'nowrap' }}>견적서 보관 기간</td>
                    <td style={{ padding: '4px 6px', border: '1px solid #000', textAlign: 'center' }}>작성일로부터 10일 간 보관</td>
                  </tr>
                  <tr>
                    <td style={{ background: '#dcdcdc', padding: '4px 6px', fontWeight: '700', border: '1px solid #000', textAlign: 'center' }}>견적 번호</td>
                    <td style={{ padding: '4px 6px', border: '1px solid #000', textAlign: 'center', fontWeight: '600' }}>
                      {`RB-${todayDateStr.replace(/-/g, '').substring(2)}-${formatProfitCode(firstOption?.calc?.profitMargin)}`}
                    </td>
                  </tr>
                  <tr>
                    <td style={{ background: '#dcdcdc', padding: '4px 6px', fontWeight: '700', border: '1px solid #000', textAlign: 'center' }}>담당자</td>
                    <td style={{ padding: '4px 6px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>{createdBy} 팀장</td>
                  </tr>
                  <tr>
                    <td style={{ background: '#dcdcdc', padding: '4px 6px', fontWeight: '700', border: '1px solid #000', textAlign: 'center' }}>연락처</td>
                    <td style={{ padding: '2px 6px', border: '1px solid #000', fontSize: '11.2px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>TEL</span>
                        <span>02-547-0303 / 010-9061-3000</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dotted #ccc', paddingTop: '1px', marginTop: '1px' }}>
                        <span>FAX</span>
                        <span>02-529-3303</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dotted #ccc', paddingTop: '1px', marginTop: '1px' }}>
                        <span>E-Mail</span>
                        <span style={{ color: '#0056b3', textDecoration: 'underline' }}>rent@sdibenefit.com</span>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* 3. Credit Information Notice */}
            <div style={{ background: '#fafafa', border: '1px solid #adadad', padding: '4px 10px', fontSize: '10.88px', color: '#333', marginBottom: '4.8px', borderRadius: '4px', lineHeight: '1.3' }}>
              <div style={{ fontWeight: '700', textAlign: 'center', marginBottom: '1px' }}>• 대출액 10억 이하인 경우 및 최근 1개년 재무제표 미제출시에 한함 •</div>
              <div>1. 기업의 신용도 판단 목적으로 대표자의 개인신용정보를 조회할 경우, 렌트베네핏은 해당 기업의 대표자에게 조회 사실 및 이유 등을 사전 고지하여야 합니다.</div>
              <div>2. 렌트베네핏에 장기 견적을 요청한 업무담당자께서는 귀사의 대표자에게 신용조회가 발생할 수 있음을 반드시 사전 보고해 주시기 바랍니다.</div>
            </div>

            {/* 4. Main Rental Details Table */}
            <table style={{ width: '100%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '11.84px', marginBottom: '1.6px' }}>
              <thead>
                <tr style={{ background: '#dcdcdc', borderBottom: '1.5px solid #000' }}>
                  <th style={{ width: '6%', padding: '4px 2px', border: '1px solid #000', fontWeight: '700', textAlign: 'center' }}>구분</th>
                  <th style={{ width: '32%', padding: '4px 2px', border: '1px solid #000', fontWeight: '700', textAlign: 'center' }}>차종</th>
                  <th style={{ width: '6%', padding: '4px 2px', border: '1px solid #000', fontWeight: '700', textAlign: 'center' }}>수량</th>
                  <th style={{ width: '8%', padding: '4px 2px', border: '1px solid #000', fontWeight: '700', textAlign: 'center' }}>계약기간</th>
                  <th style={{ width: '12%', padding: '4px 2px', border: '1px solid #000', fontWeight: '700', textAlign: 'center' }}>차량가격</th>
                  <th style={{ width: '9%', padding: '4px 2px', border: '1px solid #000', fontWeight: '700', textAlign: 'center' }}>보증금</th>
                  <th style={{ width: '9%', padding: '4px 2px', border: '1px solid #000', fontWeight: '700', textAlign: 'center' }}>선수금</th>
                  <th style={{ width: '9%', padding: '4px 2px', border: '1px solid #000', fontWeight: '700', textAlign: 'center' }}>인수가</th>
                  <th style={{ width: '11%', padding: '4px 2px', border: '1px solid #000', fontWeight: '700', textAlign: 'center' }}>월대여료</th>
                </tr>
              </thead>
              <tbody>
                {[0, 1, 2, 3].map(index => {
                  const item = displaySelectedOptions[index];
                  if (item) {
                    const { veh, opt, calc } = item;
                    return (
                      <React.Fragment key={index}>
                        <tr style={{ height: '24px' }}>
                          {/* 렌트/리스 구분은 비교 견적서에만 표시한다 */}
                          <td rowSpan={2} style={{ textAlign: 'center', padding: '4px 2px', border: '1px solid #000', fontWeight: '700', background: '#fafafa' }}>{index + 1}</td>
                          <td style={{ padding: '4px 4px', border: '1px solid #000', fontWeight: '700', fontSize: '11.2px' }}>{veh.carModel}</td>
                          <td style={{ textAlign: 'center', padding: '4px 2px', border: '1px solid #000' }}>1</td>
                          <td style={{ textAlign: 'center', padding: '4px 2px', border: '1px solid #000' }}>{opt.termYears * 12}</td>
                          <td style={{ textAlign: 'right', padding: '4px 4px', border: '1px solid #000' }}>{toCommaString(calc.totalCarPrice)}</td>
                          <td style={{ textAlign: 'right', padding: '4px 4px', border: '1px solid #000' }}>{toCommaString(calc.deposit)}</td>
                          <td style={{ textAlign: 'right', padding: '4px 4px', border: '1px solid #000' }}>{toCommaString(calc.advancePayment)}</td>
                          <td style={{ textAlign: opt.returnOnly ? 'center' : 'right', padding: '4px 4px', border: '1px solid #000' }}>{opt.returnOnly ? '만기 반납' : toCommaString(calc.takeoverPrice)}</td>
                          <td style={{ textAlign: 'right', padding: '4px 4px', border: '1px solid #000', fontWeight: '700', color: '#111e38' }}>{toCommaString(calc.monthlyLeaseFee)}</td>
                        </tr>
                        <tr className="quote-sub-row" style={{ fontSize: '10.56px', height: '19.2px' }}>
                          <td style={{ padding: '2px 4px', border: '1px solid #000', color: '#555' }}>
                            정비 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; <strong>{opt.isMaintenanceEnabled !== false ? '가입' : '미가입'}</strong>
                          </td>
                          <td colSpan={3} style={{ border: '1px solid #000' }}></td>
                          <td style={{ textAlign: 'right', padding: '2px 4px', border: '1px solid #000', color: '#555', fontWeight: '600' }}>
                            {Math.round(opt.depositRate * 100)}%
                          </td>
                          <td style={{ textAlign: 'right', padding: '2px 4px', border: '1px solid #000', color: '#555', fontWeight: '600' }}>
                            {Math.round(opt.advancePaymentRate * 100)}%
                          </td>
                          <td style={{ textAlign: 'right', padding: '2px 4px', border: '1px solid #000', color: '#555', fontWeight: '600' }}>
                            {opt.returnOnly ? '' : `${Math.round(opt.residualRate * 100)}%`}
                          </td>
                          <td style={{ border: '1px solid #000' }}></td>
                        </tr>
                      </React.Fragment>
                    );
                  } else {
                    return (
                      <React.Fragment key={index}>
                        <tr style={{ height: '22.4px' }}>
                          <td rowSpan={2} style={{ textAlign: 'center', padding: '4px 2px', border: '1px solid #000', fontWeight: '700', background: '#fafafa', color: '#ccc' }}>{index + 1}</td>
                          <td style={{ padding: '4px 4px', border: '1px solid #000' }}></td>
                          <td style={{ border: '1px solid #000' }}></td>
                          <td style={{ border: '1px solid #000' }}></td>
                          <td style={{ border: '1px solid #000' }}></td>
                          <td style={{ border: '1px solid #000' }}></td>
                          <td style={{ border: '1px solid #000' }}></td>
                          <td style={{ border: '1px solid #000' }}></td>
                          <td style={{ border: '1px solid #000' }}></td>
                        </tr>
                        <tr className="quote-sub-row" style={{ height: '17.6px' }}>
                          <td style={{ border: '1px solid #000' }}></td>
                          <td colSpan={3} style={{ border: '1px solid #000' }}></td>
                          <td style={{ border: '1px solid #000' }}></td>
                          <td style={{ border: '1px solid #000' }}></td>
                          <td style={{ border: '1px solid #000' }}></td>
                          <td style={{ border: '1px solid #000' }}></td>
                        </tr>
                      </React.Fragment>
                    );
                  }
                })}
              </tbody>
            </table>

            <div style={{ textAlign: 'right', fontSize: '9.92px', color: '#555', marginBottom: '3.2px', fontWeight: '600' }}>
              대당 / 차량소비자가격 * 옵션 및 VAT포함 / 월대여료 : VAT포함
            </div>

            {/* 5. Fine Print / Guidelines */}
            <div style={{ background: '#fdfbfa', border: '1px dashed #ad885c', padding: '4px 8px', fontSize: '10.56px', color: '#555', marginBottom: '4.8px', lineHeight: '1.35' }}>
              <div>• 상기 견적 금액은 운용대수(계약대수/차량보유대수), 차량가 변동 또는 정부 시책에 따라 변동될 수 있습니다.</div>
              {/* 표의 월대여료는 이미 선납금을 뺀 금액이다. 예전 문구("월대여료에서 차감하고 청구")는
                  표의 금액에서 한 번 더 빼는 것처럼 읽혀, 실제 청구액보다 적게 낼 것으로 오해하게 했다. */}
              <div>• 선납금을 선택하신 경우, 상기 월대여료는 선납금을 계약기간으로 균등하게 나눈 금액을 <b>이미 차감한 실제 매월 납부 금액</b>입니다(예: 월 렌트료 100만원, 선납금 600만원·60개월이면 월 10만원 차감 → 월대여료 90만원).</div>
              <div>• 차량 등급별 세부 옵션 사항을 반드시 확인하시기 바라며, 각 차종의 세부 옵션 사항은 차량제조사 홈페이지에서 확인이 가능합니다.</div>
              <div>• 전기차 지역 보조금 소진 및 정부 정책에 따라 견적 상세 내용이 변경될 수 있으며, 안내되는 보조금 신청 사항 및 서류 접수 내용과 상이할 경우 견적이 취소됩니다.</div>
            </div>

            {/* 6. Rental and Insurance Clauses Grid */}
            <div style={{ display: 'flex', gap: '9.6px', marginBottom: '4.8px' }}>
              {/* 왼쪽 블록: 대여료 포함사항 & 보험가입내용 */}
              <div style={{ width: '50%', display: 'flex', flexDirection: 'column', gap: '6.4px' }}>
                {/* 원대여료 포함사항 */}
                <table style={{ width: '100%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '10.88px' }}>
                  <thead>
                    <tr style={{ background: '#dcdcdc', borderBottom: '1px solid #000' }}>
                      <th style={{ padding: '3px', fontWeight: '700', textAlign: 'center' }}>원대여료 포함사항</th>
                    </tr>
                  </thead>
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

                {/* 보험 가입 내용 */}
                <table style={{ width: '100%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '10.56px' }}>
                  <thead>
                    <tr style={{ background: '#dcdcdc', borderBottom: '1px solid #000' }}>
                      <th colSpan={4} style={{ padding: '3px', fontWeight: '700', textAlign: 'center' }}>보험 가입 내용</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style={{ width: '22%', background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>운전 범위</td>
                      <td style={{ width: '28%', padding: '2px 4px', border: '1px solid #000', textAlign: 'center' }}>임직원</td>
                      <td style={{ width: '22%', background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>운전자 연령</td>
                      <td style={{ width: '28%', padding: '2px 4px', border: '1px solid #000', textAlign: 'center' }}>만26세</td>
                    </tr>
                    <tr>
                      <td style={{ background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>대 인</td>
                      <td colSpan={3} style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '600' }}>무 제 한</td>
                    </tr>
                    <tr>
                      <td style={{ background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>대 물</td>
                      <td colSpan={3} style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '600' }}>
                        {firstOption?.opt.insuranceType === 'premium' ? '5 억 원' : '2 억 원'}
                      </td>
                    </tr>
                    <tr>
                      <td style={{ background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>자 기 신 체</td>
                      <td colSpan={3} style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '600' }}>
                        {firstOption?.opt.insuranceType === 'premium' ? '자손 2억 / 부상 3000만' : '자손 1억 / 부상 1500만'}
                      </td>
                    </tr>
                    <tr>
                      <td style={{ background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700', whiteSpace: 'nowrap' }}>자기부담금(CMD)</td>
                      <td colSpan={3} style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '600' }}>
                        {firstOption?.opt.insuranceType === 'premium' ? '50만원' : '30만원'}
                      </td>
                    </tr>
                    <tr>
                      <td style={{ background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>무보험차상해</td>
                      <td colSpan={3} style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '600' }}>2억원 / 1인당</td>
                    </tr>
                    <tr>
                      <td style={{ background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>긴급출동</td>
                      <td colSpan={3} style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '600' }}>5회/년</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* 오른쪽 블록: 대여조건 & 차량관리/정비서비스 */}
              <div style={{ width: '50%', display: 'flex', flexDirection: 'column', gap: '3.2px' }}>
                {/* 대여 조건 */}
                <table style={{ width: '100%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '10.88px' }}>
                  <thead>
                    <tr style={{ background: '#dcdcdc', borderBottom: '1px solid #000' }}>
                      <th colSpan={2} style={{ padding: '3px', fontWeight: '700', textAlign: 'center' }}>대여 조건</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style={{ width: '40%', background: '#fafafa', padding: '3px 6px', border: '1px solid #000', fontWeight: '700' }}>• 약정주행거리</td>
                      <td style={{ width: '60%', padding: '3px 6px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>
                        {firstOption?.opt.mileage ? firstOption.opt.mileage.toLocaleString() + ' km/년' : '30,000 km/년'}
                      </td>
                    </tr>
                    <tr>
                      <td style={{ background: '#fafafa', padding: '3px 6px', border: '1px solid #000', fontWeight: '700' }}>• 중도해지 수수료율</td>
                      <td style={{ padding: '3px 6px', border: '1px solid #000', textAlign: 'center', fontWeight: '600' }}>{earlyTerminationRate}%</td>
                    </tr>
                    <tr>
                      <td style={{ background: '#fafafa', padding: '3px 6px', border: '1px solid #000', fontWeight: '700' }}>• 연체 이율</td>
                      <td style={{ padding: '3px 6px', border: '1px solid #000', textAlign: 'center', fontWeight: '600' }}>연 {lateInterestRate}%</td>
                    </tr>
                  </tbody>
                </table>

                {/* 차량 관리 서비스 */}
                <table style={{ width: '100%', borderCollapse: 'collapse', border: '1.5px solid #000', fontSize: '10.56px' }}>
                  <thead>
                    <tr style={{ background: '#dcdcdc', borderBottom: '1px solid #000' }}>
                      <th colSpan={3} style={{ padding: '3px', fontWeight: '700', textAlign: 'center' }}>차량 관리 서비스</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td rowSpan={3} style={{ width: '22%', background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700', whiteSpace: 'nowrap' }}>기본제공 사항</td>
                      <td style={{ width: '53%', padding: '2px 4px', border: '1px solid #000' }}>• 차량 법정 검사 대행</td>
                      <td style={{ width: '25%', padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>가입</td>
                    </tr>
                    <tr>
                      <td style={{ padding: '2px 4px', border: '1px solid #000' }}>• 차량사고시 사고처리 및 사고수리</td>
                      <td style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>자기부담금</td>
                    </tr>
                    <tr>
                      <td style={{ padding: '2px 4px', border: '1px solid #000' }}>• 차량사고/고장시 긴급 출동서비스</td>
                      <td style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>5회/년</td>
                    </tr>

                    <tr style={{ background: '#dcdcdc', borderBottom: '1px solid #000' }}>
                      <th colSpan={3} style={{ padding: '3px', fontWeight: '700', textAlign: 'center', borderTop: '1.5px solid #000', borderBottom: '1px solid #000' }}>정비 서비스</th>
                    </tr>
                    <tr>
                      <td rowSpan={4} style={{ width: '22%', background: '#fafafa', padding: '2px', border: '1px solid #000', textAlign: 'center', fontWeight: '700', whiteSpace: 'nowrap' }}>서비스별 적용사항</td>
                      <td style={{ padding: '2px 4px', border: '1px solid #000' }}>• 순회정비 차량을 이용한 정기 순회점검</td>
                      <td style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>
                        {firstOption?.opt.isMaintenanceEnabled !== false ? '가입' : '미가입'}
                      </td>
                    </tr>
                    <tr>
                      <td style={{ padding: '2px 4px', border: '1px solid #000' }}>• 일반정비(고장수리) 서비스</td>
                      <td style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>
                        {firstOption?.opt.isMaintenanceEnabled !== false ? '가입' : '미가입'}
                      </td>
                    </tr>
                    <tr>
                      <td style={{ padding: '2px 4px', border: '1px solid #000' }}>• 소모품 교환(오일류, 배터리, 기타)</td>
                      <td style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>
                        {firstOption?.opt.isMaintenanceEnabled !== false ? '가입' : '미가입'}
                      </td>
                    </tr>
                    <tr>
                      <td style={{ padding: '2px 4px', border: '1px solid #000' }}>• 타이어 교체</td>
                      <td style={{ padding: '2px 4px', border: '1px solid #000', textAlign: 'center', fontWeight: '700' }}>
                        {(() => {
                          // 정비 내역에서 타이어 교체를 뺐거나 주행거리가 5만km에 못 미치면 '미제공'이다
                          if (firstOption?.opt.isMaintenanceEnabled === false) return '미제공';
                          const tireCount = getMaintenanceBreakdown(firstOption?.opt, firstOption?.veh).tireCount;
                          return tireCount > 0 ? `${tireCount}본 제공` : '미제공';
                        })()}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* 7. Notes and Special Terms
                A4 한 장에서 위 내용을 다 그리고 남은 세로 공간을 이 줄이 전부 가져간다(flex: 1).
                표(table)는 남은 높이만큼 늘어나지 않아서 상자(div)로 그린다. */}
            <div style={{ display: 'flex', gap: '9.6px', marginBottom: '4.8px', flex: 1, minHeight: '80px' }}>
              <div style={{ width: '50%', display: 'flex', flexDirection: 'column', border: '1.5px solid #000', fontSize: '10.88px' }}>
                <div style={{ background: '#dcdcdc', borderBottom: '1px solid #000', padding: '3px', fontWeight: '700', textAlign: 'center' }}>비고</div>
                {/* 위쪽 입력 영역에서 받은 비고를 표시만 한다 */}
                <div style={{ flex: 1, padding: '5px 8px', color: '#333', whiteSpace: 'pre-wrap', lineHeight: '1.4', overflow: 'hidden' }}>
                  {rentalRemark}
                </div>
              </div>

              <div style={{ width: '50%', display: 'flex', flexDirection: 'column', border: '1.5px solid #000', fontSize: '10.56px' }}>
                <div style={{ background: '#dcdcdc', borderBottom: '1px solid #000', padding: '3px', fontWeight: '700', textAlign: 'center', fontSize: '10.88px' }}>특약사항</div>
                <div style={{ flex: 1, padding: '5px 8px', lineHeight: '1.4', color: '#333', overflow: 'hidden' }}>
                  <div>• 개별소비세 관련 정부 정책 변경 이후 출고되는 차량의 렌탈료는 [개별소비세 변동 금액/계약 개월 수]만큼 변동됩니다.</div>
                  <div style={{ marginTop: '2px' }}>• 전기차의 대차는 내연기관 차량으로 제공됩니다.</div>
                  <div style={{ marginTop: '2px' }}>• 전기차 일반형/임반형 정비상품은 순회정비시, 소모품은 에어컨 필터, 와이퍼, 워셔액 교제만 가능하며, 그외 서비스(소독, 차량 생활물질, 스캐너 진단)는 희망시 제공됩니다.</div>
                </div>
              </div>
            </div>

            {/* 8. Required Documents */}
            <div style={{ border: '1px solid #000', padding: '4px 8px', fontSize: '10.88px', marginBottom: '6.4px', display: 'flex', gap: '6.4px', lineHeight: '1.25' }}>
              <div style={{ fontWeight: '800', whiteSpace: 'nowrap' }}>계약시 필요서류</div>
              <div style={{ color: '#333' }}>
                <strong>• 법인:</strong> 법인등기부등본(원본), 법인인감증명서(원본), 사업자등록증(사본), 사용인감사용시 사용인감계, 대리인 날인시 위임장, CMS통장사본
              </div>
            </div>

            {/* 9. Signatures (Footer) */}
            <div style={{ textAlign: 'center', marginTop: '3.2px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.6px' }}>
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'baseline', gap: '19.2px' }}>
                <span style={{ fontSize: '17.6px', fontWeight: '800', letterSpacing: '2px', color: '#111e38' }}>주식회사 렌트베네핏</span>
                <span style={{ fontSize: '16px', fontWeight: '800', color: '#111e38' }}>대표이사 신 동 일</span>
              </div>
              <div style={{ fontSize: '11.2px', fontWeight: '800', letterSpacing: '3px', color: '#ad885c', marginTop: '3.2px' }}>
                TOTAL CAR PREMIUM SOLUTION
              </div>
            </div>
          </div>
          </div>
        )}
      </div>
      </>
      )}
      </>)}
    </div>
  );
}

export default QuoteInputView;
