import BillingSchedule from '../models/BillingSchedule.js';
import Vehicle from '../models/Vehicle.js';
import { recipientOf } from '../../shared/billingRecipient.js';
import { unpaidSummary, twoMonthEpisodes, suggestStage, ymd, STAGES } from '../../shared/unpaidNotice.js';
import { loadLateInterestRates } from './billingScheduleController.js';
import { sendUnpaidNoticeMail } from '../utils/mailService.js';
import { logActivity, ACTIONS } from '../utils/activityLog.js';

/**
 * 미납 고객 (장기렌트 청구서 아래, 대표님 2026-12-01).
 *
 * 청구서 화면에서 회차를 '미납'으로 바꾼 계약을 모아, 밀린 회차·금액과 1·2·3차 중 보낼 단계를 보여 준다.
 * 메일 글은 화면이 shared/unpaidNotice.js로 만들고 담당자가 고친 뒤 [보내기]를 눌러야 나간다(자동 발송 없음).
 */

const todayYmd = () => ymd(new Date());

/** @route GET /api/billing-schedules/unpaid-customers */
export const getUnpaidCustomers = async (req, res) => {
  try {
    const schedules = await BillingSchedule.find({ 'rounds.status': '미납' })
      .populate('contract', 'contractNo status terms')
      .populate('company', 'name ceoName billingEmail')
      .populate('customer', 'name contactName email')
      .lean();
    const today = todayYmd();
    const live = schedules.filter((s) => !['종료', '중도해지', '보관됨'].includes(s.contract?.status));
    const rates = await loadLateInterestRates(live.map((s) => s.contract?._id).filter(Boolean));
    const vehicles = await Vehicle.find({ contract: { $in: live.map((s) => s.contract?._id).filter(Boolean) } })
      .select('contract plateNo carModel lateInterestRate').lean();

    const items = [];
    for (const s of live) {
      const summary = unpaidSummary(s.rounds, today);
      if (!summary) continue;
      const key = String(s.contract?._id || '');
      const cars = vehicles.filter((v) => String(v.contract) === key);
      const notices = (s.unpaidNotices || []).map((n) => ({ ...n, sentAt: n.sentAt }));
      items.push({
        _id: s._id,
        contractNo: s.contract?.contractNo || '',
        contractStatus: s.contract?.status || '',
        customerName: s.company?.name || s.customer?.name || '',
        contactName: s.company?.ceoName ? `${s.company.ceoName} 대표` : (s.customer?.contactName || ''),
        to: recipientOf(s),
        carText: cars.length === 1
          ? `${cars[0].plateNo || ''}${cars[0].carModel ? `(${cars[0].carModel})` : ''}`
          : cars.length ? `${cars[0].plateNo || ''} 외 ${cars.length - 1}대` : '',
        monthlyRent: s.monthlyRent || summary.rounds[0]?.monthlyRent || 0,
        // 이율을 못 찾으면 청구서 계산(applyCarryForward)과 같이 25%
        rate: s.interestWaived ? 0 : (rates.get(key) || s.contract?.terms?.lateInterestRate || 25),
        interestHold: !!s.interestHold,
        interestWaived: !!s.interestWaived,
        summary,
        episodes: twoMonthEpisodes(s.rounds, today),
        suggestedStage: suggestStage(summary.count, notices, today),
        notices
      });
    }
    items.sort((a, b) => b.suggestedStage - a.suggestedStage || b.summary.outstanding - a.summary.outstanding);
    res.json({ success: true, today, items });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 미납 안내 메일을 보낸다. 담당자가 화면에서 두 번(확인) 눌렀을 때만 온다.
 * @route POST /api/billing-schedules/:id/unpaid-notice  { stage, to, cc, subject, body, amount, deadline, roundNos }
 */
export const sendUnpaidNotice = async (req, res) => {
  try {
    const { stage, to, cc, subject, body, amount, deadline, roundNos } = req.body || {};
    const stageNo = Number(stage);
    if (!STAGES.some((x) => x.stage === stageNo)) return res.status(400).json({ success: false, message: '1·2·3차 중 하나를 골라 주세요.' });
    // 메일 보내는 곳이 받는 사람·참조를 한 주소씩만 받는다
    const email = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
    const toAddr = String(to || '').trim();
    const ccAddr = String(cc || '').trim();
    if (!email.test(toAddr)) return res.status(400).json({ success: false, message: '받는 사람 이메일을 한 개만 정확히 적어 주세요.' });
    if (ccAddr && !email.test(ccAddr)) return res.status(400).json({ success: false, message: '참조 이메일을 한 개만 정확히 적어 주세요.' });
    if (!String(subject || '').trim() || !String(body || '').trim()) return res.status(400).json({ success: false, message: '제목과 본문을 채워 주세요.' });

    const schedule = await BillingSchedule.findById(req.params.id).populate('contract', 'contractNo').populate('company', 'name');
    if (!schedule) return res.status(404).json({ success: false, message: '회차표를 찾을 수 없습니다.' });

    const sent = await sendUnpaidNoticeMail({
      to: toAddr,
      cc: ccAddr || undefined,
      mailSubject: subject,
      mailBody: body
    });
    const record = {
      stage: stageNo,
      sentAt: new Date(),
      by: req.user?.name || '',
      to: toAddr,
      cc: ccAddr,
      subject: String(subject).trim(),
      body: String(body),
      amount: Number(amount) || 0,
      deadline: deadline ? ymd(deadline) : '',
      roundNos: (roundNos || []).map(Number).filter(Boolean)
    };
    await BillingSchedule.updateOne({ _id: schedule._id }, { $push: { unpaidNotices: record } });
    const stageName = STAGES.find((x) => x.stage === stageNo).name;
    await logActivity({ req, dept: '청구부', action: ACTIONS.UNPAID_NOTICE, target: { model: 'BillingSchedule', id: schedule._id },
      summary: `${stageName} (${schedule.company?.name || ''} ${schedule.contract?.contractNo || ''} → ${record.to})`,
      meta: { stage: stageNo, amount: record.amount } });
    res.json({ success: true, to: sent.to, notice: record });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
