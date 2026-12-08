import mongoose from 'mongoose';
import { PARTY_TYPES } from '../utils/partyType.js';
import { contractEndOf } from '../utils/contractTerm.js';
const { Schema } = mongoose;

const ContractSchema = new Schema({
  contractNo: { type: String, required: true, unique: true }, // 자동 채번
  // 임시저장 단계에서는 아직 차량이 없다(최종 등록/전환 시점에 생성되어 여기 연결된다)
  // 이 계약으로 묶인 차량 전체.
  //
  // 청구서·세금계산서가 모두 계약서 단위라, 같은 날 같은 법인과 계약해도
  // 계약서가 다르면 청구서도 따로 나가야 한다. 그래서 차량을 계약에 묶는다.
  // 차량 쪽 Vehicle.contract와 짝을 이루며, 둘 중 이 배열을 목록 조회의 기준으로 쓴다.
  vehicles: [{ type: Schema.Types.ObjectId, ref: 'Vehicle' }],

  // 대표 차량 (목록·검색에서 계약을 한 줄로 보여줄 때 쓴다). vehicles의 첫 번째와 같다.
  vehicle: { type: Schema.Types.ObjectId, ref: 'Vehicle' },
  // 임시저장 상태의 차량 정보를 그대로 담아 두는 자리. 최종 등록 시 이 값을 바탕으로
  // 실제 Vehicle 문서를 만들고 나면 더 이상 쓰지 않는다(차량은 vehicle 필드가 정본이 된다).
  vehicleInfo: Schema.Types.Mixed,
  customer: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  quote: { type: Schema.Types.ObjectId, ref: 'Quote' },
  // 계약구분. '개인'은 계약서 등록 화면이 아직 쓰는 예전 값이라 함께 받아 둔다
  // (렌트차량 DB는 개인사업자/일반개인으로 나눠 본다).
  partyType: { type: String, enum: [...PARTY_TYPES, '개인'], default: '일반개인' },
  companyId: { type: Schema.Types.ObjectId, ref: 'Company' }, // partyType이 '법인'일 때만 사용
  leaseCompany: String, // 계약사
  contractDate: Date,
  deliveryDate: Date,
  termMonths: Number,
  endDate: Date, // 만기일. 인도일 + 개월수(연장은 계약일 + 개월수). pre-save 훅과 utils/contractEndDate.js가 계산
  branch: String,
  managerMain: String, // 책임담당자
  managerMainPhone: String, // 책임담당자 연락처
  managerOps: String, // 실무담당자
  managerOpsPhone: String, // 실무담당자 연락처
  
  rentPeriodYears: Number, // 렌트 기간(Y)
  rentStartDate: Date, // 렌트료 개시일
  rentPeriodDays: Number, // 렌트 기간 일수
  remainingPeriodCalc: String, // 남은 기간 계산
  
  finesEmail: String, // 범칙금 E-MAIL 1
  finesEmail2: String, // 범칙금 E-MAIL 2
  corporateRegistrationNo: String, // 법인/식별번호

  /**
   * 범칙금·과태료 고지서를 어떻게 처리하는 계약인지.
   *
   * 고객마다 방식이 정해져 있다. 고지서가 올 때마다 사람이 판단하면 놓치거나 엇갈리므로
   * 계약에 미리 정해 두고, 고지서 한 건만 다르게 갈 때 그 건에서 바꾼다.
   *
   *  대납청구 - 우리가 먼저 내고 다음 청구서에 얹어 청구한다
   *  고객납부 - 법인 담당자를 거쳐 운전자가 직접 낸다. 기한을 넘기면 우리가 떠안게 되어 추적이 필요하다
   *  명의변경 - 경찰서·구청에 계약서와 함께 넘겨 고객에게 직접 고지되게 한다. 우리는 청구하지 않는다
   */
  fineHandling: {
    type: String,
    enum: ['대납청구', '고객납부', '명의변경'],
    default: '대납청구'
  },

  // 초기에는 차량 한 대마다 계약번호를 따로 매겼다. 그 계약들을 한 건으로 묶으면서
  // 원래 번호를 남겨 둔다. 예전 계약서·세금계산서를 찾을 때 이 번호로 대조한다.
  mergedContractNos: [String],

  // 계약 조건 - 견적서에서 정한 값이 그대로 넘어온다.
  // 연체 이율은 청구서에서 연체 이자를 계산할 때 쓴다.
  terms: {
    lateInterestRate: { type: Number, default: 25 }, // 연체 이율 (연 %)
    earlyTerminationRate: { type: Number, default: 35 } // 중도해지 수수료율 (%)
  },

  // '보관됨'은 계약서를 고객 폴더에 저장해 마무리한 상태다.
  // 계약서 목록에서 감춰지고, 이 계약에 묶인 차량은 렌트차량 DB에서 수정할 수 없다.
  // 되돌리면 다시 '진행중'이 되어 수정할 수 있다. 지우지 않고 상태로 두는 이유는
  // 차량과 청구서가 이 계약을 가리키고 있어, 삭제하면 그 연결이 끊기기 때문이다.
  status: { type: String, enum: ['임시저장', '진행중', '보관됨', '종료', '중도해지'], default: '진행중' },

  /**
   * 단기렌트 월 청구(대표님 2026-11-03). 단기렌트·사고대차 차를 한 달 단위로 빌려주고 매달 청구하는 건이다.
   * 계약 기간이 없고 반납일(returnDate)에 끝난다. 회차표는 utils/shortTermBilling.js가 만든다.
   */
  rentalKind: { type: String, enum: ['장기렌트', '단기렌트'], default: '장기렌트' },
  returnDate: Date,

  /**
   * 계약의 이어짐. 차 한 대에 계약이 순서대로 붙는다(신규 → 연장 → 반납 후 재렌트 …).
   *
   * 예전에는 연장할 때 기존 계약의 계약일을 고쳐 쓰거나 계약을 새로 만들면서 차량도 새로 만들었다.
   * 그러면 최초 계약의 회차·입금이 사라지거나, 같은 차가 렌트차량 DB에 두 번 생겼다.
   * 이제 이전 계약은 '종료'로 닫고 새 계약을 이어 붙인다. 기록은 지우지 않는다.
   */
  contractKind: { type: String, enum: ['신규', '연장', '재렌트'], default: '신규' },
  previousContract: { type: Schema.Types.ObjectId, ref: 'Contract' },
  // 연장 번호는 최초 계약번호 뒤에 -1, -2를 붙인다(대표님 결정 2026-10-05). 그 뿌리와 순번.
  baseContractNo: String,
  extensionSeq: { type: Number, default: 0 },
  // 계약이 끝난 사유와 실제 끝난 날. 만기 전에 연장·반납하면 endDate(예정)와 다르다.
  endReason: { type: String, enum: ['연장', '반납', '인수', '매각', '중도해지'] },
  actualEndDate: Date,
  // 보증금을 이전 계약에서 그대로 넘겨받았는지. 계약자가 같으면 승계, 다르면 돌려주고 새로 받는다.
  depositCarriedOver: { type: Boolean, default: false },
  // 연장 계약일 때 이전 계약의 마지막 모습. 청구서에 "1회 (연장 계약 · 이전 계약 60회 다음)"을 찍는 데 쓴다(대표님 2026-10-26).
  extensionInfo: {
    previousContractNo: String,
    previousLastRound: Number, // 이전 계약 회차표의 마지막 회차 번호
    previousMonthlyRent: Number // 이전 계약 월 렌트료(계약 전체 합계)
  },

  /**
   * 서명 완료본(모두싸인 등에서 서명을 마친 계약서 PDF). 신차·중고·연장 모두 같은 방식으로 올린다(대표님 2026-10-26).
   * 파일은 계약자 폴더 01.계약서/{계약 폴더}에 저장하고 여기에는 기록만 둔다. 다시 올리면 새 버전이 붙고 예전 것은 남는다.
   * 연장은 이것이 있어야 청구서·원장에 반영한다(없으면 관리자가 사유를 적고 먼저 반영할 수 있다 → signedOverride).
   */
  signedDocuments: [{
    _id: false,
    version: Number,
    fileName: String,
    savedPath: String,
    webUrl: String,
    size: Number,
    uploadedAt: Date,
    uploadedBy: String,
    note: String
  }],
  signedAt: Date, // 마지막 서명 완료본을 올린 때
  // 서명 완료본 없이 연장을 먼저 반영한 경우(서명이 늦어 첫 청구가 먼저 나가야 할 때). 관리자만, 사유 필수
  signedOverride: { by: String, at: Date, reason: String },
  // 만기 안내 뒤 고객이 고른 안(대표님 2026-12-01 "고객 결정에 대한 고른 안 기록하기").
  // 계약 만기 처리 비교표에서 기록하고, 대시보드 만기 목록과 처리 버튼(연장 반영·인수 처리·반납 처리)이 이 값을 본다.
  // 고른 것만 남기고 계약은 바꾸지 않는다. 실제 처리는 연장 반영·반납·인수 처리에서 한다.
  maturityChoice: {
    option: { type: String, enum: ['연장', '인수', '반납'] },
    label: String, // 비교표의 안 이름(예: '1안 계약 연장 · 24개월')
    amount: Number, // 그 안의 만기 시 청구 비용(연장은 월 렌트료)
    note: String,
    decidedAt: Date, // 고객이 고른 날
    by: String // 기록한 직원
  },
  // 만기 안내를 했는지(대표님 2026-12-08: 처리보다 안내가 먼저라 대시보드에서 안내 여부만 표시).
  // 대시보드 [안내함]을 누르거나 인수 안내 메일을 보내면 채워진다. 계약은 바꾸지 않는다.
  maturityNotice: {
    at: Date,
    by: String,
    via: String // '직접 표시' 또는 '인수 안내 메일'
  },
  // 반납할 때 정산한 내용. 보증금 반환·손상 수리비·초과 주행은 원장에도 줄로 들어간다.
  returnInfo: {
    returnDate: Date,
    mileage: Number, // 반납 때 주행거리
    depositRefund: Number, // 돌려준 보증금
    damageCharge: Number, // 고객에게 받는 손상 수리비
    excessMileageCharge: Number, // 초과 주행 정산
    note: String
  },
  // 재렌트 계약의 차량 평가액. 중고차 사업부가 알려 준 금액을 직원이 넣는다(대표님 결정 2026-10-05).
  // 이 구간의 수익성은 신차가가 아니라 이 금액을 원가로 보고 따진다.
  appraisalValue: Number,
  archivedAt: Date, // 계약서를 폴더에 저장해 보관한 시각
  customerFolder: String, // 계약자 폴더명 (계약자명). 나중에 계약자명이 바뀌어도 파일을 찾을 수 있게 남긴다

  // 이 계약의 서류가 들어가는 폴더 이름 ("계약번호_차종").
  // 만들 때 정해서 저장해 둔다. 나중에 차종을 고쳐도 폴더 이름이 바뀌면
  // 이미 저장된 계약서·청구서를 그 경로에서 못 찾게 되기 때문이다.
  docFolderName: String,
  pricing: {
    basePrice: Number,
    optionPrice: Number, // 옵션가
    discount: Number,
    supplyPrice: Number,
    deliveryFee: Number,
    acquisitionTax: Number,
    publicBond: Number,
    stampFee: Number,
    plateFee: Number,
    registrationAgencyFee: Number,
    commission: Number,
    deposit: Number,
    advancePayment: Number,
    takeoverPrice: Number,
    takeoverNote: String, // 인수가 대신 적는 말(예: '자율 반납', 대표님 2026-12-01). 있으면 인수가는 0이고 문서에 이 글을 찍는다
    monthlyFee: Number, // 월 대여료 / 월 납입금
    paymentTerm: Number, // 기간 (월 납입금 납부 개월 수)
    monthlyFeeTotal: Number, // 월 납입금 계
    billingDay: Number, // 월 대여료 결제일
    invoiceDay: Number, // 계산서발행일
    penaltyRate: Number,
    overdueRate: Number,
    pandanbi: Number, // 판관비
    individualConsumptionTax: Number, // 개별소비세(교육세,가산세포함)
    baseInterestRate: Number, // 금리 - 견적서에서 그대로 이관, 출고 준비 시 렌트차량 DB로 다시 넘어감
    dealerCommission: Number // 타딜러수수료
  },
  gifts: [{ name: String, price: Number }],

  /**
   * 인도 서류 발송 (계약사실 증명원 + 상환스케쥴).
   *
   * 차량을 인도하면 차량번호가 정해지므로, 인도일 다음 날 아침 9시에 고객에게 두 서류를 보낸다.
   * 청구서 자동 발송과 같은 길이다: 담당자가 화면에서 확인하고 승인하면 화면이 PDF를 만들어 OneDrive에 저장하고,
   * 서버가 발송일 아침에 그 파일을 그대로 보낸다. 승인 뒤 내용이 바뀌면(지문이 다르면) 보내지 않고 '변경됨'으로 둔다.
   *
   * overrides는 프로그램에 없는 칸(운전자 범위·사고수리 등)을 담당자가 채운 값이다. 같은 계약을 다시 열어도 남는다.
   */
  deliveryDocs: {
    status: { type: String, enum: ['승인', '발송중', '발송완료', '실패', '변경됨', '보내지 않음'] },
    to: String,
    approvedAt: Date,
    approvedBy: String,
    snapshot: String,
    pdfFileName: String,
    pdfSavedPath: String,
    pdfHash: String,
    sentAt: Date,
    message: String,
    overrides: Schema.Types.Mixed,
    // 보낸 기록. 인도 다음 날 자동 발송과, 고객이 다시 요청해서 바로 보낸 것을 모두 남긴다.
    history: [{ sentAt: Date, to: String, by: String, kind: String, fileName: String, _id: false }]
  },

  /**
   * 계약사실 증명원에 손으로 고친 값 (2026-11-19 대표님: 주소 없음 등을 직접 넣어 출력).
   * { party: { address, ... }, vehicles: { [vehicleId]: { vin, color, ... } } }
   * DB 값과 다른 칸만 남긴다. 인도 서류(자동 발송) 지문에는 넣지 않는다.
   */
  factEdits: Schema.Types.Mixed,

  /**
   * 계약사실 증명원 · 상환스케쥴표 저장 기록 (장기렌트 청구서 > 계약사실 증명원).
   *
   * 장기렌트 계약서는 차가 나오기 전에 써서 차량번호가 없다. 차량번호·차대번호가 든 계약사실 증명원이
   * 있어야 고지서 운전자(임차인) 변경 때 관공서에 낼 수 있다. 만든 파일은 계약서 폴더에 두고 여기 경로를 남긴다.
   * kind: 'fact'(계약사실 증명원) · 'schedule'(상환스케쥴표) · 'both'(둘을 한 파일로)
   */
  factDocs: [{
    kind: { type: String, enum: ['fact', 'schedule', 'both'] },
    vehicleId: { type: Schema.Types.ObjectId, ref: 'Vehicle' },
    plateNo: String,
    vin: String,
    fileName: String,
    savedPath: String,
    savedAt: Date,
    savedBy: String,
    // 메일로 보냈으면 언제 어디로 보냈는지. 저장만 했으면 비어 있다
    sentAt: Date,
    sentTo: String
  }],
  // 보낸 보증금·선수금 안내문(계약·출고 > 보증금·선수금 안내)
  // 보증금·선수금 중 먼저 받은 돈(예: 테슬라 예약금 500만원). 안내문에서 빼고 남은 돈만 입금 안내한다(대표님 2026-12-07)
  depositPrepaid: {
    amount: { type: Number, default: 0 },
    note: { type: String, default: '' }
  },
  depositNotices: [{
    prepaid: Number,
    deposit: Number,
    advancePayment: Number,
    fileName: String,
    savedPath: String,
    sentAt: Date,
    sentTo: String,
    sentBy: String
  }],
  // 저장해 둔 계약종료 확인서(자금팀 > 계약종료 확인서). 중도해지 · 만기 후 인수 · 만기 후 반납, settlement = 중도해지 정산서
  endDocs: [{
    kind: { type: String, enum: ['early', 'takeover', 'return', 'settlement'] },
    // 정산서만: 납부 회차와 총 정산금(음수면 환급). endDate는 차량 반납일이다
    paidCount: Number,
    settleAmount: Number,
    vehicleId: { type: Schema.Types.ObjectId, ref: 'Vehicle' },
    plateNo: String,
    endDate: String,
    fileName: String,
    savedPath: String,
    savedAt: Date,
    savedBy: String,
    // 메일로 보냈으면 언제 어디로 보냈는지. 저장만 했으면 비어 있다
    sentAt: Date,
    sentTo: String
  }]
}, { timestamps: true });

// Dashboard/list filters query by `status`; populate joins query by `customer`/`vehicle`
ContractSchema.index({ status: 1 });
ContractSchema.index({ customer: 1 });
ContractSchema.index({ vehicle: 1 });
ContractSchema.index({ vehicles: 1 });
ContractSchema.index({ createdAt: -1 });
ContractSchema.index({ previousContract: 1 });

// 만기일은 계약일이 아니라 인도일 기준이다(연장 계약만 계약일). 자세한 이유는 utils/contractTerm.js.
// 계약 문서는 차량을 모르므로 계약의 인도일로 계산한다. 차량 인도일이 바뀌면
// utils/contractEndDate.js가 계약의 인도일과 만기일을 함께 맞춘다.
ContractSchema.pre('save', function (next) {
  const end = contractEndOf(this);
  if (end) this.endDate = end;
  next();
});

const Contract = mongoose.model('Contract', ContractSchema);
export default Contract;
