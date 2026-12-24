import { accidentRepairOf } from '../utils/insuranceFacts.js';
import { isMaintenanceKind } from '../utils/maintenance.js';
import VehicleLedger from '../models/VehicleLedger.js';
import { ledgerRentPaymentsOf } from '../utils/ledgerRentPaid.js';
import { withLedgerPayments } from '../../shared/maturityCompare.js';
import { recipientOf } from '../../shared/billingRecipient.js';
import { ledgerCheckOf } from '../utils/settlementLedgerCheck.js';
import { lateInterestByRound, ownAmountOf } from '../utils/lateInterestHistory.js';
import crypto from 'crypto';
import Contract from '../models/Contract.js';
import Vehicle from '../models/Vehicle.js';
import BillingSchedule from '../models/BillingSchedule.js';
// populate가 찾을 수 있게 등록만 해 둔다
import '../models/Company.js';
import '../models/Customer.js';
import { saveDocument, readSavedFile } from '../utils/documentStorageService.js';
import { sendEndDocMail, sendTakeoverGuideMail, sendDamageReportMail } from '../utils/mailService.js';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { logActivity, ACTIONS } from '../utils/activityLog.js';
import { mergeCarModel } from '../utils/carModel.js';
import { vehicleEndOf, lastDayOf } from '../utils/contractTerm.js';
import { describeTireProvision } from '../../shared/quoteCalc.js';
import { stripHonorific, maskResidentNo } from '../utils/personName.js';

/**
 * 계약사실 증명원 · 상환스케쥴표 값 만들기, 저장, 메일 보내기. 계약 종료 서류도 같은 값을 쓴다.
 *
 * 양식은 Dropbox "계약사실 증명원_인도일, 계약 종료일.xlsx"의 '계약사실 증명원'·'상환스케쥴' 시트 그대로다.
 * 화면(자금팀 > 계약사실 증명원)이 PDF를 만들어 보내면 서버가 계약서 폴더(OneDrive)에 저장한다.
 * 메일은 담당자가 [메일 보내기]를 눌렀을 때만 나간다. 자동으로 보내는 길은 없다(2026-11-03).
 */

const DAY = 864e5;

/** 한국 날짜(YYYY-MM-DD). 운영 서버는 UTC라 그냥 자르면 하루가 밀린다. */
export const kstYmd = (d) => {
  if (!d) return '';
  const t = new Date(d).getTime();
  return Number.isNaN(t) ? '' : new Date(t + 9 * 3600e3).toISOString().slice(0, 10);
};
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const todayKst = () => kstYmd(new Date());

const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
const pct = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `${n <= 1 ? Math.round(n * 1000) / 10 : n}%`;
};

// 화면에서 담당자가 고쳐 쓰는 칸. 운전자 범위·사고수리는 렌트차량 DB(보험) 값이 기본이고, 적으면 그 값이 우선한다.
// residentFront: 개인 계약자의 주민등록번호 앞 6자리. 뒷자리는 받지 않고 서류에는 '******'로 찍는다
export const OVERRIDE_FIELDS = ['driverRange', 'accidentRepair', 'commission', 'receiptDate', 'residentFront'];
const BIZ_NO = /^\d{3}-?\d{2}-?\d{5}$/;

/**
 * 한 계약의 두 서류에 들어갈 값을 모두 만든다. 화면 그리기와 발송 전 확인이 같은 값을 쓴다.
 * @param {string} contractId
 * @returns {Promise<object|null>}
 */
export const buildDeliveryDocs = async (contractId) => {
  const contract = await Contract.findById(contractId)
    .populate('companyId', 'name bizNo corporateRegistrationNo ceoName address billingEmail')
    .populate('customer', 'name address email mobilePhone')
    .lean();
  if (!contract) return null;

  const vehicles = await Vehicle.find(contract.vehicles?.length ? { _id: { $in: contract.vehicles } } : { contract: contract._id })
    .sort({ code: 1 })
    .lean();
  const schedule = await BillingSchedule.findOne({ contract: contract._id }).select('billingEmail rounds.no rounds.dueDate rounds.monthlyRent rounds.status rounds.paidAt rounds.paidAmount rounds.total rounds.prevUnpaid rounds.prevOverpaid rounds.interest rounds.fine rounds.maintenance rounds.other rounds.extras rounds.issuedAt rounds.attachments.kind rounds.attachments.amount rounds.attachments.plateNo rounds.attachments.noticeStatus rounds.sentTo rounds.autoSend.to').lean();
  // 회차표에 입금 표시가 아직 없어도 갑지에 렌트료 입금이 있으면 들어온 것으로 본다(대표님 2026-12-03)
  const rounds = withLedgerPayments([...(schedule?.rounds || [])], await ledgerRentPaymentsOf(contract._id)).sort((a, b) => a.no - b.no);

  const company = contract.companyId || null;
  const customer = contract.customer || null;
  const overrides = contract.deliveryDocs?.overrides || {};

  // 개인 계약자: 고객 이름 칸의 '이승섭 변호사님' 같은 직책은 떼고 이름만 쓴다.
  // 번호는 사업자번호가 있으면(개인사업자) 그것을, 없으면 주민등록번호 앞 6자리만 쓰고 뒷자리는 가린다(대표님 2026-11-03)
  const personal = !company && contract.partyType !== '법인';
  const personalBizNo = BIZ_NO.test(String(customer?.bizNo || '').trim()) ? customer.bizNo.trim() : '';
  const party = {
    name: company?.name || stripHonorific(customer?.name || contract.leaseCompany || ''),
    personal,
    bizNoLabel: personal && !personalBizNo ? '주민등록번호' : '사업자번호',
    bizNo: company?.bizNo || (personal ? personalBizNo || maskResidentNo(overrides.residentFront) : ''),
    corpNo: company?.corporateRegistrationNo || contract.corporateRegistrationNo || '',
    address: company?.address || customer?.address || '',
    ceoName: stripHonorific(company?.ceoName || ''),
    phone: contract.managerMainPhone || contract.managerOpsPhone || customer?.mobilePhone || ''
  };

  // 차가 여러 대면 회차 청구액(계약 전체)을 월 렌트료 비율로 차마다 나눈다.
  const feeSum = vehicles.reduce((s, v) => s + (Number(v.monthlyFee) || 0), 0);
  const termMonths = Number(contract.termMonths) || Number(contract.pricing?.paymentTerm) || 0;

  const docs = vehicles.map((v) => {
    const fee = Number(v.monthlyFee) || 0;
    const share = vehicles.length > 1 && feeSum > 0 ? fee / feeSum : 1;
    const maint = v.maintenance || {};
    const ins = v.insurance || {};
    const joined = maint.generalMaintenance === '가입' || maint.enabled === true;
    const takeover = Number(v.takeoverPrice) || 0;
    const mileage = Number(maint.mileage) || 0;
    return {
      vehicleId: String(v._id),
      code: v.code || '',
      plateNo: v.plateNo || '',
      vin: v.vin || '',
      carModel: mergeCarModel(v.carModel, v.carSpec),
      color: [v.exteriorColor, v.interiorColor].filter((x) => x && x !== '-').join(' / '),
      options: v.options && v.options !== '-' ? v.options : '',
      carPrice: (Number(v.carPrice) || 0) + (Number(v.optionPrice) || 0),
      takeoverPrice: takeover,
      // 인수가 대신 적은 글('신차 전 대차'·'만기시 반납'·'자율 반납')이 있으면 그 글을 쓴다
      takeoverNote: contract.pricing?.takeoverNote || '',
      takeoverText: contract.pricing?.takeoverNote === '신차 전 대차' ? '신차 전 대차' : takeover > 0 ? '만기시 선택' : '만기시 반납',
      mileage,
      deposit: Number(v.deposit) || 0,
      advancePayment: Number(v.advancePayment) || 0,
      termMonths,
      earlyRate: pct(v.earlyTerminationRate ?? contract.terms?.earlyTerminationRate),
      lateRate: pct(v.lateInterestRate ?? contract.terms?.lateInterestRate),
      paymentDay: String(v.monthlyPaymentDay || contract.pricing?.billingDay || ''),
      monthlyFee: fee,
      deliveryDate: kstYmd(v.deliveryDate || contract.deliveryDate),
      // 계약에 저장된 만기일은 예전 계약일 기준으로 남은 것이 있어, 차마다 인도일 + 개월 수로 다시 센다(청구서와 같은 값).
      // 보여 주는 날은 계약 기간의 마지막 날이다(만기일 - 1일)
      endDate: kstYmd(lastDayOf(vehicleEndOf(contract, v) || contract.endDate)),
      firstDueDate: kstYmd(rounds[0]?.dueDate),
      emergency: ins.emergencyService || '',
      regularCheck: maint.regularCheck || '',
      generalMaintenance: maint.generalMaintenance || '',
      consumables: joined ? (maint.consumables || '가입') : '브랜드보증 외 사용자 부담',
      tireText: joined ? describeTireProvision(termMonths, mileage, maint.tireCountOverride) : '브랜드보증 외 사용자 부담',
      // 사고수리가 차량 DB에 없으면 자기부담금(자차 가입)으로 읽는다. 출고 보고서와 같은 규칙
      accidentRepair: overrides.accidentRepair || accidentRepairOf(ins, ins.deductible),
      // 화면에서 입력 칸을 비우면 들어갈 렌트차량 DB 값
      db: { driverRange: ins.driverRange || '', accidentRepair: accidentRepairOf(ins, ins.deductible) },
      insurance: {
        driverRange: overrides.driverRange || ins.driverRange || '',
        driverAge: ins.driverAge || '',
        liability: ins.liabilityLimit || '',
        property: ins.propertyLimit || '',
        personalInjury: ins.personalInjury || '',
        uninsured: ins.uninsuredInjury || '',
        deductible: ins.deductible ? `${(Number(ins.deductible) / 10000).toLocaleString()}만원` : ''
      },
      schedule: rounds.map((r) => ({
        no: r.no,
        dueDate: kstYmd(r.dueDate),
        amount: Math.round((Number(r.monthlyRent) || 0) * share)
      }))
    };
  });

  const deliveryDates = docs.map((d) => d.deliveryDate).filter(Boolean).sort();
  const lastDelivery = deliveryDates[deliveryDates.length - 1] || '';
  const to = contract.deliveryDocs?.to || company?.billingEmail || customer?.email || '';

  // 이것이 비어 있으면 승인하지 못한다
  const missing = [];
  if (!docs.length) missing.push('계약에 묶인 차량이 없습니다');
  docs.forEach((d) => {
    if (!d.plateNo) missing.push(`${d.code || d.carModel} 차량번호(인도·등록 전)`);
    if (!d.deliveryDate) missing.push(`${d.code || d.carModel} 인도일`);
  });
  if (!rounds.length) missing.push('청구 회차표(결제일·렌트료 개시일을 출고 준비에서 넣어 주세요)');
  if (!isEmail(to)) missing.push('받는 사람 이메일(법인 청구 이메일)');
  // 비어 있어도 보낼 수는 있지만 확인이 필요한 칸
  const warnings = [];
  if (company && !party.corpNo) warnings.push('법인등록번호가 비어 있습니다(법인 관리에서 채워 주세요)');
  if (docs.some((d) => !d.insurance.driverRange)) warnings.push('운전자 범위가 렌트차량 DB(보험)에 없습니다. 적어 주세요');

  const data = {
    contractId: String(contract._id),
    contractNo: contract.contractNo,
    contractStatus: contract.status,
    party,
    to,
    sendDate: lastDelivery ? addDays(lastDelivery, 1) : '',
    commission: overrides.commission || '',
    receiptDate: overrides.receiptDate || '',
    docs
  };
  const snapshot = crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
  // 저장해 둔 계약사실 증명원·상환스케쥴표(지문에는 넣지 않는다. 저장할 때마다 바뀌는 기록이다)
  const factDocs = (contract.factDocs || [])
    .map((f) => ({ ...f, _id: String(f._id), vehicleId: f.vehicleId ? String(f.vehicleId) : '' }))
    .sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt));
  const endDocs = (contract.endDocs || [])
    .map((f) => ({ ...f, _id: String(f._id), vehicleId: f.vehicleId ? String(f.vehicleId) : '' }))
    .sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt));
  // 계약종료 확인서에 쓰는 값. 정산이 끝났는지 보려고 결제일이 지났는데 입금되지 않은 회차를 같이 준다
  const today = todayKst();
  const ending = {
    contractDate: kstYmd(contract.contractDate),
    endReason: contract.endReason || '',
    actualEndDate: kstYmd(contract.actualEndDate),
    unpaidRounds: rounds.filter((r) => ['청구됨', '미납'].includes(r.status) && kstYmd(r.dueDate) <= today).map((r) => r.no),
    // 회차별 상태(자금팀 > 인수 시 안내사항에서 마지막 회차 입금 여부·미납 회차를 보여 준다). 계약 전체 금액이다
    // bill은 그 회차 청구서에 렌트료와 함께 나간 금액이다(범칙금·연체 이자·정비·기타). 인수 안내가 렌트료만 보면
    // 이미 청구한 범칙금이 빠지거나 두 번 적힌다(대표님 2026-12-09). 전월 미결제(prevUnpaid)는 앞 회차 금액이라 넣지 않는다
    rounds: rounds.map((r) => ({
      no: r.no,
      dueDate: kstYmd(r.dueDate),
      status: r.status || '예정',
      amount: Number(r.monthlyRent) || 0,
      paidAt: kstYmd(r.paidAt),
      paidAmount: Number(r.paidAmount) || 0,
      issued: Boolean(r.issuedAt),
      bill: {
        interest: Number(r.interest) || 0,
        fine: Number(r.fine) || 0,
        maintenance: Number(r.maintenance) || 0,
        other: Number(r.other) || 0,
        prevOverpaid: Number(r.prevOverpaid) || 0,
        extras: (r.extras || []).filter((e) => Number(e.amount)).map((e) => ({ label: e.label || '기타 청구', amount: Number(e.amount) })),
        notices: (r.attachments || []).filter((a) => !isMaintenanceKind(a.kind)).map((a) => ({
          kind: a.kind || '고지서', amount: Number(a.amount) || 0, plateNo: a.plateNo || '',
          billed: !['납부완료', '변경완료', '고객납부', '청구취소'].includes(a.noticeStatus)
        }))
      }
    })),
    // 종료 서류를 보낼 곳. 청구서를 보내는 메일과 같은 순서로 찾는다
    mailTo: recipientOf(schedule, company, customer) || to
  };
  const factEdits = contract.factEdits || { party: {}, vehicles: {} };
  return { ...data, snapshot, missing, warnings, overrides, factDocs, endDocs, ending, factEdits, deliveryDocs: contract.deliveryDocs || null, docFolderName: contract.docFolderName || contract.contractNo };
};

// 계약사실 증명원에서 손으로 고칠 수 있는 칸
export const FACT_PARTY_FIELDS = ['name', 'bizNo', 'corpNo', 'address', 'ceoName', 'phone'];
export const FACT_VEHICLE_FIELDS = [
  'plateNo', 'vin', 'carModel', 'color', 'options', 'carPrice', 'takeoverPrice', 'takeoverText', 'mileage', 'deposit', 'advancePayment',
  'termMonths', 'earlyRate', 'lateRate', 'paymentDay', 'monthlyFee', 'deliveryDate', 'endDate', 'firstDueDate',
  'emergency', 'regularCheck', 'generalMaintenance', 'consumables', 'tireText',
  'driverAge', 'liability', 'property', 'personalInjury', 'uninsured', 'deductible'
];

/**
 * 계약사실 증명원에 손으로 고친 값을 저장한다. 빈 문자열은 'DB 값 쓰기'로 보고 지운다.
 * 인도 서류 발송 상태와 상관없이 저장한다(증명원은 필요할 때마다 다시 뽑는 서류다).
 * @route PUT /api/delivery-docs/:contractId/fact-edits
 */
export const saveFactEdits = async (req, res) => {
  try {
    const contract = await Contract.findById(req.params.contractId);
    if (!contract) return res.status(404).json({ success: false, message: '계약을 찾을 수 없습니다.' });
    const clean = (obj, fields) => {
      const out = {};
      fields.forEach((k) => {
        const v = obj?.[k];
        if (v !== undefined && v !== null && String(v).trim() !== '') out[k] = String(v).trim();
      });
      return out;
    };
    const party = clean(req.body?.party, FACT_PARTY_FIELDS);
    const vehicles = {};
    Object.entries(req.body?.vehicles || {}).forEach(([id, v]) => {
      if (!/^[a-f0-9]{24}$/i.test(id)) return;
      const c = clean(v, FACT_VEHICLE_FIELDS);
      if (Object.keys(c).length) vehicles[id] = c;
    });
    contract.factEdits = { party, vehicles };
    contract.markModified('factEdits');
    await contract.save();
    res.json({ success: true, data: contract.factEdits, message: '고친 내용을 저장했습니다.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/** @route GET /api/delivery-docs/:contractId */
export const getDeliveryDocs = async (req, res) => {
  try {
    const d = await buildDeliveryDocs(req.params.contractId);
    if (!d) return res.status(404).json({ success: false, message: '계약을 찾을 수 없습니다.' });
    res.json({ success: true, data: d });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 담당자가 채우는 칸(운전자 범위·사고수리·수수료·영수일)과 받는 주소를 저장한다.
 * @route PUT /api/delivery-docs/:contractId
 */
export const saveDeliveryDocsInput = async (req, res) => {
  try {
    const contract = await Contract.findById(req.params.contractId);
    if (!contract) return res.status(404).json({ success: false, message: '계약을 찾을 수 없습니다.' });
    if (['발송중', '발송완료'].includes(contract.deliveryDocs?.status)) {
      return res.status(409).json({ success: false, message: '이미 보냈거나 보내는 중인 서류입니다.' });
    }
    const current = contract.deliveryDocs?.toObject?.() || contract.deliveryDocs || {};
    const overrides = { ...(current.overrides || {}) };
    OVERRIDE_FIELDS.forEach((k) => {
      if (req.body[k] !== undefined) overrides[k] = String(req.body[k] || '').trim();
    });
    // 주민등록번호는 앞 6자리만 둔다. 뒷자리까지 넣어도 잘라 버린다
    if (overrides.residentFront !== undefined) overrides.residentFront = (/^\s*(\d{6})/.exec(overrides.residentFront) || [])[1] || '';
    const to = req.body.to !== undefined ? String(req.body.to || '').trim() : current.to;
    contract.deliveryDocs = { ...current, overrides, to };
    contract.markModified('deliveryDocs');
    await contract.save();
    const d = await buildDeliveryDocs(contract._id);
    res.json({ success: true, data: d, message: '저장했습니다.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 고객·계약 검색. 인도 다음 날 자동 발송과 별개로, 고객이 다시 요청하면 찾아서 바로 보낸다.
 * 계약자(법인·고객) 이름, 계약번호, 차량번호로 찾는다.
 * @route GET /api/delivery-docs/search?q=
 */
export const searchDeliveryDocs = async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ success: true, items: [] });
    // 띄어쓰기는 있어도 없어도 찾는다("주식회사 대건" = "주식회사대건")
    const chars = [...q.replace(/\s+/g, '')].map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const rx = new RegExp(chars.join('\\s*'), 'i');
    const Company = Contract.db.model('Company');
    const Customer = Contract.db.model('Customer');
    const [companies, customers, vehicles] = await Promise.all([
      Company.find({ name: rx }).select('_id').limit(50).lean(),
      Customer.find({ $or: [{ name: rx }, { surname: rx }] }).select('_id').limit(50).lean(),
      Vehicle.find({ plateNo: rx }).select('contract').limit(50).lean()
    ]);
    const contracts = await Contract.find({
      status: { $ne: '임시저장' },
      $or: [
        { contractNo: rx },
        { companyId: { $in: companies.map((c) => c._id) } },
        { customer: { $in: customers.map((c) => c._id) } },
        { _id: { $in: vehicles.map((v) => v.contract).filter(Boolean) } }
      ]
    })
      .populate('companyId', 'name billingEmail')
      .populate('customer', 'name surname email')
      .select('contractNo status vehicles companyId customer deliveryDocs.status deliveryDocs.sentAt deliveryDocs.to contractDate')
      .sort({ contractDate: -1 })
      .limit(30)
      .lean();
    const vehicleMap = new Map((await Vehicle.find({ contract: { $in: contracts.map((c) => c._id) } }).select('contract plateNo carModel deliveryDate').lean())
      .reduce((m, v) => m.set(String(v.contract), [...(m.get(String(v.contract)) || []), v]), new Map()));
    res.json({
      success: true,
      items: contracts.map((c) => ({
        contractId: String(c._id),
        contractNo: c.contractNo,
        contractStatus: c.status,
        partyName: c.companyId?.name || stripHonorific(c.customer?.surname || c.customer?.name || ''),
        to: c.deliveryDocs?.to || c.companyId?.billingEmail || c.customer?.email || '',
        status: c.deliveryDocs?.status || '',
        sentAt: c.deliveryDocs?.sentAt || null,
        vehicles: (vehicleMap.get(String(c._id)) || []).map((v) => ({ plateNo: v.plateNo, carModel: v.carModel, deliveryDate: kstYmd(v.deliveryDate) }))
      }))
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const FACT_KIND_NAME = { fact: '계약사실증명원', schedule: '상환스케쥴표', both: '계약사실증명원_상환스케쥴표' };
// 메일 양식의 {{서류}}에 넣을 이름
const FACT_MAIL_NAME = { fact: '계약사실 증명원', schedule: '상환스케쥴표', both: '계약사실 증명원 및 상환스케쥴표' };

/**
 * 요청에서 서류 종류와 차를 고르고 빠진 값을 확인한다. 저장과 메일이 같이 쓴다.
 * 계약사실 증명원은 차량번호·차대번호를 증명하려고 만드는 서류라 둘 다 있어야 한다.
 */
const pickFactDoc = (req, d) => {
  if (!req.file) return { error: 'PDF가 없습니다.' };
  const kind = FACT_KIND_NAME[req.body.kind] ? req.body.kind : 'both';
  const vehicleId = String(req.body.vehicleId || '');
  const docs = vehicleId ? d.docs.filter((x) => x.vehicleId === vehicleId) : d.docs;
  if (!docs.length) return { error: '이 계약에 묶인 차량을 찾지 못했습니다.' };
  const lacking = docs.filter((x) => !x.plateNo || (kind !== 'schedule' && !x.vin));
  if (lacking.length) return { error: `차량번호·차대번호가 없는 차가 있어 저장하지 않았습니다: ${lacking.map((x) => x.code || x.carModel).join(', ')} (렌트차량 DB에서 채워 주세요)` };
  if (kind !== 'fact' && docs.some((x) => !x.schedule.length)) return { error: '청구 회차표가 없어 상환스케쥴표를 만들 수 없습니다.' };
  return { kind, docs, plates: docs.map((x) => x.plateNo).join(',') };
};

const storeFactDoc = (req, d, { kind, plates }) => saveDocument({
  partyName: d.party.name,
  kind: 'contract',
  subFolder: d.docFolderName,
  fileName: `${FACT_KIND_NAME[kind]}_${d.party.name}_${plates}_${todayKst()}.pdf`,
  fileBuffer: req.file.buffer
});

/** 계약에 남길 기록. 차가 여러 대면 차마다 한 줄이다 */
const factDocEntries = (req, { kind, docs }, saved, sent = {}) => docs.map((x) => ({
  kind,
  vehicleId: x.vehicleId,
  plateNo: x.plateNo,
  vin: x.vin,
  fileName: saved.fileName,
  savedPath: saved.localPath,
  savedAt: new Date(),
  savedBy: req.user?.name || req.user?.email || '',
  ...sent
}));

/** 같은 차에 같은 서류를 메일로 보낸 기록 */
export const alreadySentFactDoc = (factDocs, kind, vehicleIds) => (factDocs || [])
  .find((f) => f.sentAt && f.kind === kind && vehicleIds.includes(String(f.vehicleId)));

/**
 * 계약사실 증명원 · 상환스케쥴표를 계약서 폴더에 저장한다.
 * @route POST /api/delivery-docs/:contractId/fact-docs (multipart: file, kind, vehicleId?)
 */
export const saveFactDoc = async (req, res) => {
  try {
    const d = await buildDeliveryDocs(req.params.contractId);
    if (!d) return res.status(404).json({ success: false, message: '계약을 찾을 수 없습니다.' });
    const picked = pickFactDoc(req, d);
    if (picked.error) return res.status(400).json({ success: false, message: picked.error });
    const saved = await storeFactDoc(req, d, picked);
    await Contract.updateOne({ _id: d.contractId }, { $push: { factDocs: { $each: factDocEntries(req, picked, saved) } } });
    res.json({ success: true, message: `${saved.fileName}을(를) 계약서 폴더에 저장했습니다.`, data: await buildDeliveryDocs(d.contractId) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 계약사실 증명원 · 상환스케쥴표를 고객에게 메일로 보내고 계약서 폴더에도 저장한다 (화면의 [메일 보내기]).
 * 같은 차에 같은 서류를 이미 보냈으면 force 없이는 다시 보내지 않는다(고객이 두 번 받는다).
 * @route POST /api/delivery-docs/:contractId/fact-docs/send (multipart: file, kind, vehicleId?, to, force?)
 */
export const sendFactDoc = async (req, res) => {
  try {
    const d = await buildDeliveryDocs(req.params.contractId);
    if (!d) return res.status(404).json({ success: false, message: '계약을 찾을 수 없습니다.' });
    const picked = pickFactDoc(req, d);
    if (picked.error) return res.status(400).json({ success: false, message: picked.error });
    const to = String(req.body.to || d.ending.mailTo || '').trim();
    if (!isEmail(to)) return res.status(400).json({ success: false, message: '받는 사람 이메일을 확인해 주세요.' });
    const sent = alreadySentFactDoc(d.factDocs, picked.kind, picked.docs.map((x) => x.vehicleId));
    if (sent && req.body.force !== 'true') {
      return res.status(409).json({ success: false, alreadySent: true, message: `이미 ${kstYmd(sent.sentAt)}에 ${sent.sentTo}(으)로 보낸 기록이 있습니다.` });
    }
    const saved = await storeFactDoc(req, d, picked);
    await sendEndDocMail({
      to,
      templateKey: 'contract-fact',
      fileName: saved.fileName,
      fileBuffer: req.file.buffer,
      values: { 계약자: d.party.name, 계약번호: d.contractNo, 차량번호: picked.plates, 서류: FACT_MAIL_NAME[picked.kind] }
    });
    await Contract.updateOne({ _id: d.contractId }, { $push: { factDocs: { $each: factDocEntries(req, picked, saved, { sentAt: new Date(), sentTo: to }) } } });
    res.json({ success: true, message: `${to}(으)로 메일을 보내고 계약서 폴더에 저장했습니다.`, data: await buildDeliveryDocs(d.contractId) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/** 저장해 둔 계약사실 증명원 열기. @route GET /api/delivery-docs/:contractId/fact-docs/:docId/file */
export const getFactDocFile = async (req, res) => {
  try {
    const contract = await Contract.findById(req.params.contractId).select('factDocs').lean();
    const doc = (contract?.factDocs || []).find((f) => String(f._id) === req.params.docId);
    if (!doc?.savedPath) return res.status(404).json({ success: false, message: '저장한 서류가 없습니다.' });
    const buffer = await readSavedFile(doc.savedPath);
    if (!buffer) return res.status(410).json({ success: false, message: '파일이 OneDrive에서 옮겨졌거나 지워져 열 수 없습니다.' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(doc.fileName || 'fact.pdf')}`);
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const END_KIND_NAME = { early: '계약종료확인서_중도해지', takeover: '계약종료확인서_만기인수', return: '계약종료확인서_만기반납', settlement: '중도해지정산서' };
const END_KIND_MAIL = { early: 'contract-end', takeover: 'contract-end', return: 'contract-end', settlement: 'early-settlement' };

/** 같은 차에 같은 서류를 메일로 보낸 기록. 계약종료 확인서는 종료 구분이 달라도 같은 서류로 본다 */
export const alreadySentEndDoc = (endDocs, kind, vehicleIds) => (endDocs || [])
  .find((f) => f.sentAt && END_KIND_MAIL[f.kind] === END_KIND_MAIL[kind] && vehicleIds.includes(String(f.vehicleId)));

/** 요청에서 서류 종류와 차를 고른다. 저장과 메일이 같이 쓴다 */
const pickEndDoc = (req, d) => {
  if (!req.file) return { error: 'PDF가 없습니다.' };
  const kind = req.body.kind;
  if (!END_KIND_NAME[kind]) return { error: '종료 구분(중도해지·만기 인수·만기 반납·중도해지 정산서)을 골라 주세요.' };
  const vehicleId = String(req.body.vehicleId || '');
  const docs = vehicleId ? d.docs.filter((x) => x.vehicleId === vehicleId) : d.docs;
  if (!docs.length) return { error: '이 계약에 묶인 차량을 찾지 못했습니다.' };
  if (docs.some((x) => !x.plateNo)) return { error: '차량번호가 없는 차가 있어 저장하지 않았습니다.' };
  return { kind, docs, plates: docs.map((x) => x.plateNo).join(',') };
};

// 중도해지 서류는 09.중도해지, 만기 인수·반납 서류는 08.계약만료시준비서류에 넣는다(대표님 2026-12-01)
const END_FOLDER_KIND = { early: 'termination', settlement: 'termination', takeover: 'expiry', return: 'expiry' };

const storeEndDoc = (req, d, { kind, plates }) => saveDocument({
  partyName: d.party.name,
  kind: END_FOLDER_KIND[kind] || 'contract',
  subFolder: d.docFolderName,
  fileName: `${END_KIND_NAME[kind]}_${d.party.name}_${plates}_${todayKst()}.pdf`,
  fileBuffer: req.file.buffer
});

/** 계약에 남길 기록. 차가 여러 대면 차마다 한 줄이다 */
const endDocEntries = (req, { kind, docs }, saved, sent = {}) => {
  const endDate = /^\d{4}-\d{2}-\d{2}$/.test(req.body.endDate || '') ? req.body.endDate : '';
  // 정산서는 납부 회차와 정산금을 남긴다. 계약종료 확인서가 미입금 회차를 맞춰 볼 때 읽는다
  const settle = kind === 'settlement' && req.body.paidCount !== undefined && Number.isFinite(Number(req.body.paidCount))
    ? { paidCount: Number(req.body.paidCount), settleAmount: Number(req.body.settleAmount) || 0 }
    : {};
  return docs.map((x) => ({
    ...settle,
    kind,
    vehicleId: x.vehicleId,
    plateNo: x.plateNo,
    endDate,
    fileName: saved.fileName,
    savedPath: saved.localPath,
    savedAt: new Date(),
    savedBy: req.user?.name || req.user?.email || '',
    ...sent
  }));
};

/**
 * 계약종료 확인서를 계약서 폴더에 저장한다 (자금팀 > 계약종료 확인서).
 * 중도해지 · 만기 후 인수 · 만기 후 반납으로 정산이 끝난 고객에게 보내는 서류다. 메일은 보내지 않는다.
 * kind 'settlement'는 중도해지 정산서(자금팀 > 중도해지 정산서)이고, endDate는 차량 반납일이다.
 * @route POST /api/delivery-docs/:contractId/end-docs (multipart: file, kind, vehicleId?, endDate)
 */
export const saveEndDoc = async (req, res) => {
  try {
    const d = await buildDeliveryDocs(req.params.contractId);
    if (!d) return res.status(404).json({ success: false, message: '계약을 찾을 수 없습니다.' });
    const picked = pickEndDoc(req, d);
    if (picked.error) return res.status(400).json({ success: false, message: picked.error });
    const saved = await storeEndDoc(req, d, picked);
    await Contract.updateOne({ _id: d.contractId }, { $push: { endDocs: { $each: endDocEntries(req, picked, saved) } } });
    res.json({ success: true, message: `${saved.fileName}을(를) 계약서 폴더에 저장했습니다.`, data: await buildDeliveryDocs(d.contractId) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 계약 종료 서류를 고객에게 메일로 보내고 계약서 폴더에도 저장한다 (자금팀 화면의 [메일 보내기]).
 * 청구서와 같은 계정·서명으로 나간다. 담당자가 버튼을 눌렀을 때만 나가고, 자동으로 보내는 길은 없다.
 * 같은 차에 같은 서류를 이미 보냈으면 force 없이는 다시 보내지 않는다(고객이 두 번 받는다).
 * @route POST /api/delivery-docs/:contractId/end-docs/send (multipart: file, kind, vehicleId?, endDate, to, force?)
 */
export const sendEndDoc = async (req, res) => {
  try {
    const d = await buildDeliveryDocs(req.params.contractId);
    if (!d) return res.status(404).json({ success: false, message: '계약을 찾을 수 없습니다.' });
    const picked = pickEndDoc(req, d);
    if (picked.error) return res.status(400).json({ success: false, message: picked.error });
    const to = String(req.body.to || d.ending.mailTo || '').trim();
    if (!isEmail(to)) return res.status(400).json({ success: false, message: '받는 사람 이메일을 확인해 주세요.' });
    const sent = alreadySentEndDoc(d.endDocs, picked.kind, picked.docs.map((x) => x.vehicleId));
    if (sent && req.body.force !== 'true') {
      return res.status(409).json({ success: false, alreadySent: true, message: `이미 ${kstYmd(sent.sentAt)}에 ${sent.sentTo}(으)로 보낸 기록이 있습니다.` });
    }
    const saved = await storeEndDoc(req, d, picked);
    await sendEndDocMail({
      to,
      templateKey: END_KIND_MAIL[picked.kind],
      fileName: saved.fileName,
      fileBuffer: req.file.buffer,
      values: { 계약자: d.party.name, 계약번호: d.contractNo, 차량번호: picked.plates }
    });
    await Contract.updateOne({ _id: d.contractId }, { $push: { endDocs: { $each: endDocEntries(req, picked, saved, { sentAt: new Date(), sentTo: to }) } } });
    res.json({ success: true, message: `${to}(으)로 메일을 보내고 계약서 폴더에 저장했습니다.`, data: await buildDeliveryDocs(d.contractId) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 중도해지 정산서에 넣을 미납 연체 이자(대표님 2026-11-11, 동춘푸드).
 *
 * 청구서에 찍힌 이자(회차의 interest)와 모아 청구한 이자(pastInterestCharge), 청구 보류 이자(unbilledInterest)에는
 * 같은 이자가 여러 곳에 들어가 있다(동춘푸드 36회차 이자 67,410원 중 44,940원이 37회차 묶음에 또 있다).
 * 그래서 청구서 규칙(utils/lateInterestHistory.js)으로 회차마다 붙었어야 할 이자를 건별로 다시 세고 겹치지 않게 나눈다.
 *  - 넣는 이자(owed): 아직 입금되지 않은 청구서에 붙은 건, 또는 아직 입금되지 않은 회차에 모아 청구하기로 한 건
 *  - 보류 이자(held): 청구한 적 없는 지난 이자. 받지 않기로 한 돈이라 정산서에 넣지 않고 화면에만 알린다
 *  - 입금완료 회차에 청구한 이자는 받은 것이라 뺀다
 * 마지막 청구서 출금일(since) 뒤의 이자는 반납일에 따라 달라 화면에서 센다(principal × 연이율 × 일수 ÷ 365).
 * @returns {{ rate, owed, count, fromNo, toNo, held, heldCount, principal, since, unpaidNos }}
 */
export const unpaidInterestOf = (rounds, rate) => {
  const empty = { rate, owed: 0, count: 0, fromNo: 0, toNo: 0, held: 0, heldCount: 0, principal: 0, since: '', unpaidNos: [] };
  if (!rate || !rounds.length) return empty;
  const byNo = new Map(rounds.map((r) => [r.no, r]));
  const isPaid = (no) => byNo.get(no)?.status === '입금완료';
  const chargedOn = new Map(); // 'onNo:fromNo' -> 모아 청구한 회차 번호
  rounds.forEach((r) => (r.pastInterestCharge?.items || []).forEach((it) => chargedOn.set(`${it.onNo}:${it.fromNo}`, r.no)));
  const all = [...lateInterestByRound(rounds, rate).entries()].flatMap(([onNo, list]) => list.map((it) => ({ ...it, onNo })));
  const owedItems = [];
  const heldItems = [];
  for (const it of all) {
    const charged = chargedOn.get(`${it.onNo}:${it.fromNo}`);
    const billed = Number(byNo.get(it.onNo)?.interest) > 0;
    if (charged !== undefined) { if (!isPaid(charged)) owedItems.push(it); continue; }
    if (billed) { if (!isPaid(it.onNo)) owedItems.push(it); continue; }
    heldItems.push(it);
  }
  // 아직 안 받은 회차의 원금. 마지막 미납 회차의 출금일부터 반납일까지 이자가 더 붙는다
  const today = kstYmd(new Date());
  const unpaid = rounds.filter((r) => ['청구됨', '미납'].includes(r.status) && kstYmd(r.dueDate) <= today).sort((a, b) => a.no - b.no);
  const principal = unpaid.reduce((s, r) => s + ownAmountOf(r), 0);
  const sum = (list) => list.reduce((s, it) => s + (Number(it.amount) || 0), 0);
  return {
    rate,
    owed: sum(owedItems),
    count: owedItems.length,
    fromNo: owedItems.length ? Math.min(...owedItems.map((it) => it.fromNo)) : 0,
    toNo: owedItems.length ? Math.max(...owedItems.map((it) => it.onNo)) : 0,
    held: sum(heldItems),
    heldCount: heldItems.length,
    principal: Math.max(0, principal),
    since: unpaid.length ? kstYmd(unpaid[unpaid.length - 1].dueDate) : '',
    unpaidNos: unpaid.map((r) => r.no)
  };
};

/**
 * 중도해지 정산서에 넣을 값. 납부 회차는 청구 회차표의 입금완료 수다.
 * 연장 계약은 회차와 렌트료가 연장 구간부터 다시 시작해 periodStart(구간 시작일)도 준다.
 * 차량의 인도일은 최초 인도일로 남아 있는 차가 있다(Ray-001: 2021년 인도, 2026-10-28 연장).
 * @route GET /api/delivery-docs/:contractId/settlement-info
 * @returns data = { 차량 id: { paidRounds, roundRent, firstRoundRent, hasLedger, ledgerNo, ledgerRounds, advanceIn, periodStart } }
 */
export const getSettlementInfo = async (req, res) => {
  try {
    const contract = await Contract.findById(req.params.contractId).select('vehicles terms.lateInterestRate').lean();
    if (!contract) return res.status(404).json({ success: false, message: '계약을 찾을 수 없습니다.' });
    const vehicles = await Vehicle.find(contract.vehicles?.length ? { _id: { $in: contract.vehicles } } : { contract: contract._id }).select('monthlyFee lateInterestRate').lean();
    const schedule = await BillingSchedule.findOne({ contract: contract._id }).lean();
    const rounds = schedule?.rounds || [];
    const feeSum = vehicles.reduce((s, v) => s + (Number(v.monthlyFee) || 0), 0);
    const paidRounds = rounds.filter((r) => r.status === '입금완료').length;
    const rentOf = (no) => Number(rounds.find((r) => r.no === no)?.monthlyRent) || 0;
    const rate = Number(vehicles.find((v) => v.lateInterestRate)?.lateInterestRate) || Number(contract.terms?.lateInterestRate) || 0;
    const interest = unpaidInterestOf(rounds, rate);
    const data = {};
    for (const v of vehicles) {
      const share = vehicles.length > 1 && feeSum > 0 ? (Number(v.monthlyFee) || 0) / feeSum : 1;
      const part = (n) => Math.floor((n * share) / 10) * 10;
      const ledger = await VehicleLedger.findOne({ vehicle: v._id }).select('ledgerNo entries contractPeriods').lean();
      const period = (ledger?.contractPeriods || []).find((p) => String(p.contract) === String(contract._id));
      const periodSeq = period?.seq || 1;
      data[v._id] = {
        paidRounds,
        roundRent: Math.round(rentOf(2) * share),
        firstRoundRent: Math.round(rentOf(1) * share),
        hasLedger: Boolean(ledger),
        ledgerNo: ledger?.ledgerNo || '',
        periodStart: periodSeq > 1 ? kstYmd(period.startDate) : '',
        interest: { ...interest, owed: part(interest.owed), held: part(interest.held), principal: part(interest.principal) },
        ...(ledger ? ledgerCheckOf({ entries: ledger.entries, periodSeq }) : {})
      };
    }
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/** 저장해 둔 계약종료 확인서 열기. @route GET /api/delivery-docs/:contractId/end-docs/:docId/file */
export const getEndDocFile = async (req, res) => {
  try {
    const contract = await Contract.findById(req.params.contractId).select('endDocs').lean();
    const doc = (contract?.endDocs || []).find((f) => String(f._id) === req.params.docId);
    if (!doc?.savedPath) return res.status(404).json({ success: false, message: '저장한 서류가 없습니다.' });
    const buffer = await readSavedFile(doc.savedPath);
    if (!buffer) return res.status(410).json({ success: false, message: '파일이 OneDrive에서 옮겨졌거나 지워져 열 수 없습니다.' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(doc.fileName || 'end.pdf')}`);
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/* ── 차량 인수 안내 메일 (자금팀 > 인수 시 안내사항) ───────────────────────── */

/**
 * 고객이 작성할 자동차양도증명서. 작성할 곳 세 군데(을(양수인) 란, 주행거리, 양수인 서명란)에 V 표시를 해 둔 양식이다
 * (대표님 2026-12-02, Dropbox 08.계약만료시준비서류 '안내문 설정_자동차양도증명서' 1쪽).
 */
const TRANSFER_FORM_PATH = fileURLToPath(new URL('../assets/takeover-transfer-form.pdf', import.meta.url));
export const TRANSFER_FORM_NAME = '자동차양도증명서(작성할 곳 V 표시).pdf';
const readTransferForm = () => fs.promises.readFile(TRANSFER_FORM_PATH);

/**
 * 고객이 작성할 위임장(대표님 2026-12-03, Dropbox 26. 렌트팀 '위임장.pdf'). 첨부서류 줄을 지우고 '주민등록 번호'를 '사업자 번호'로 바꿨으며,
 * 고객이 채울 '년 월 일'과 위임자 칸에 형광펜 표시를 해 두었다. 위쪽은 대행업체가 채우므로 공란으로 보낸다.
 */
const POWER_OF_ATTORNEY_PATH = fileURLToPath(new URL('../assets/takeover-power-of-attorney.pdf', import.meta.url));
export const POWER_OF_ATTORNEY_NAME = '위임장(작성할 곳 형광펜 표시).pdf';
const readPowerOfAttorney = () => fs.promises.readFile(POWER_OF_ATTORNEY_PATH);

/** @route GET /api/delivery-docs/takeover-form(?kind=poa) — 화면에서 양도증명서(또는 위임장)를 열어 보거나 인쇄할 때 */
export const getTakeoverForm = async (req, res) => {
  try {
    const poa = req.query.kind === 'poa';
    const buf = await (poa ? readPowerOfAttorney() : readTransferForm());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(poa ? POWER_OF_ATTORNEY_NAME : TRANSFER_FORM_NAME)}`);
    res.send(buf);
  } catch (error) {
    res.status(500).json({ success: false, message: `양식을 읽지 못했습니다: ${error.message}` });
  }
};

const fileNameOf = (file) => Buffer.from(file?.originalname || '', 'latin1').toString('utf8').replace(/[\\/:*?"<>|\r\n]/g, '_');

/**
 * 인수 안내문 PDF, 자동차양도증명서, 위임장을 고객에게 메일로 보낸다. 담당자가 [메일 보내기]를 눌렀을 때만 나간다.
 * 안내문은 08.계약만료시준비서류 > 차량번호 폴더에도 남긴다(인쇄할 때와 같은 곳).
 * @route POST /api/delivery-docs/takeover-guide/send (multipart: file, to, cc?, subject, body, partyName, plateNo, contractId?)
 */
export const sendTakeoverGuide = async (req, res) => {
  try {
    if (!req.file || req.file.mimetype !== 'application/pdf') return res.status(400).json({ success: false, message: '안내문 PDF를 만들지 못했습니다.' });
    const to = String(req.body.to || '').trim();
    const cc = String(req.body.cc || '').trim();
    const subject = String(req.body.subject || '').trim();
    const body = String(req.body.body || '').trim();
    const partyName = String(req.body.partyName || '').trim();
    const plateNo = String(req.body.plateNo || '').trim();
    if (!isEmail(to)) return res.status(400).json({ success: false, message: '받는 사람 이메일을 확인해 주세요.' });
    if (cc && !isEmail(cc)) return res.status(400).json({ success: false, message: '참조 이메일을 확인해 주세요. 한 주소만 적을 수 있습니다.' });
    if (!subject || !body) return res.status(400).json({ success: false, message: '제목과 본문을 적어 주세요.' });

    const guideName = fileNameOf(req.file) || '차량인수안내.pdf';
    const files = [
      { fileName: guideName, buffer: req.file.buffer, contentType: 'application/pdf' },
      { fileName: TRANSFER_FORM_NAME, buffer: await readTransferForm(), contentType: 'application/pdf' }
    ];
    // 위임장은 법인 고객만(개인은 주민등록등본·주민등록증 사본만 받는다, 대표님 2026-12-03)
    const withPoa = req.body.withPoa !== '0';
    if (withPoa) files.push({ fileName: POWER_OF_ATTORNEY_NAME, buffer: await readPowerOfAttorney(), contentType: 'application/pdf' });
    await sendTakeoverGuideMail({ to, cc, mailSubject: subject, mailBody: body, files });

    // 폴더 저장은 메일이 나간 뒤 덤이다. 실패해도 발송은 된 것이라 알리기만 한다
    let saveNote = '';
    if (partyName && plateNo) {
      try {
        await saveDocument({ partyName, kind: 'expiry', subFolder: plateNo, fileName: guideName, fileBuffer: req.file.buffer });
      } catch (e) {
        saveNote = ` (안내문 파일은 폴더에 남기지 못했습니다: ${e.message})`;
      }
    }
    const contractId = String(req.body.contractId || '');
    // 인수 안내 메일을 보냈으면 대시보드 만기 목록에 '안내함'과 '인수'를 표시한다(이미 고른 안이 있으면 그대로 둔다)
    if (/^[a-f0-9]{24}$/.test(contractId)) {
      const by = req.user?.name || req.user?.email || '';
      await Contract.updateOne({ _id: contractId }, { $set: { maturityNotice: { at: new Date(), by, via: '인수 안내 메일' } } }).catch(() => {});
      await Contract.updateOne({ _id: contractId, 'maturityChoice.option': { $exists: false } },
        { $set: { maturityChoice: { option: '인수', label: '인수', decidedAt: new Date(), by } } }).catch(() => {});
    }
    logActivity({
      req, dept: '계약·출고부', action: ACTIONS.CONTRACT_TAKEOVER,
      target: /^[a-f0-9]{24}$/.test(contractId) ? { model: 'Contract', id: contractId } : undefined,
      summary: `차량 인수 안내 메일 보냄: ${partyName} ${plateNo} → ${to} (안내문·양도증명서${withPoa ? '·위임장' : ''})`
    });
    res.json({ success: true, message: `${to}(으)로 인수 안내문, 자동차양도증명서${withPoa ? ', 위임장' : ''}을 보냈습니다.${saveNote}` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 반납 후 손상 확인서를 고객에게 메일로 보낸다(대표님 2026-12-16). 담당자가 [보내기]를 눌렀을 때만 나간다.
 * 확인서는 반납 안내문과 같은 08.계약만료시준비서류 > 차량번호 폴더에도 남긴다. 계약에 없는 단기렌트 차도 보낼 수 있다.
 * @route POST /api/delivery-docs/damage-report/send (multipart: file, to, cc?, subject, body, partyName, plateNo, contractId?)
 */
export const sendDamageReport = async (req, res) => {
  try {
    if (!req.file || req.file.mimetype !== 'application/pdf') return res.status(400).json({ success: false, message: '확인서 PDF를 만들지 못했습니다.' });
    const [to, cc, subject, body, partyName, plateNo, contractId] = ['to', 'cc', 'subject', 'body', 'partyName', 'plateNo', 'contractId']
      .map((k) => String(req.body[k] || '').trim());
    if (!isEmail(to)) return res.status(400).json({ success: false, message: '받는 사람 이메일을 확인해 주세요.' });
    if (cc && !isEmail(cc)) return res.status(400).json({ success: false, message: '참조 이메일을 확인해 주세요. 한 주소만 적을 수 있습니다.' });
    if (!subject || !body) return res.status(400).json({ success: false, message: '제목과 본문을 적어 주세요.' });
    if (!partyName || !plateNo) return res.status(400).json({ success: false, message: '임차인명과 차량번호를 적어 주세요.' });

    const fileName = fileNameOf(req.file) || '반납손상확인서.pdf';
    await sendDamageReportMail({ to, cc, mailSubject: subject, mailBody: body, files: [{ fileName, buffer: req.file.buffer, contentType: 'application/pdf' }] });

    // 폴더 저장은 메일이 나간 뒤 덤이다. 실패해도 발송은 된 것이라 알리기만 한다
    let saveNote = ' 확인서는 회사 폴더에도 저장했습니다.';
    try {
      await saveDocument({ partyName, kind: 'expiry', subFolder: plateNo, fileName, fileBuffer: req.file.buffer });
    } catch (e) {
      saveNote = ` (확인서 파일은 폴더에 남기지 못했습니다: ${e.message})`;
    }
    logActivity({
      req, dept: '계약·출고부', action: ACTIONS.CONTRACT_RETURN,
      target: /^[a-f0-9]{24}$/.test(contractId) ? { model: 'Contract', id: contractId } : undefined,
      summary: `반납 손상 확인서 메일 보냄: ${partyName} ${plateNo} → ${to}`
    });
    res.json({ success: true, message: `${to}(으)로 손상 확인서를 보냈습니다.${saveNote}` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
