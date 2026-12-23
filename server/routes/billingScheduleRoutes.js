import express from 'express';
import multer from 'multer';
import {
  generateSchedule,
  getScheduleByContract,
  getDueRounds,
  updateRound,
  issueRound,
  issueCombined,
  getCombinedMailDraft,
  addRoundAttachment,
  removeRoundAttachment,
  bulkUpdateRoundStatus,
  addUpcomingAttachment,
  getIssuedRounds,
  getSchedulesSummary,
  importBillingHistory,
  downloadHistoryTemplate,
  updateRoundPayment,
  toggleRoundUnpaid,
  updateRoundAttachment,
  updateAttachmentNoticeStatus,
  updateAttachmentDriver,
  getOverdueNotices,
  getFineNotices,
  sendNoticeMail,
  bulkUpdateNotices,
  getRoundFile,
  getRentalAgreementFile,
  getAutoSendQueue,
  approveAutoSend,
  cancelAutoSend,
  runAutoSendNow,
  getAutoSendFile,
  getSendHistory,
  getPaymentChecks,
  resendInvoice,
  resolveStuckSend,
  testSendInvoice,
  getMailDraft,
  getExcelInvoiceCheck
} from '../controllers/billingScheduleController.js';
import { checkWritePermission, checkFinancePermission } from '../middleware/roleMiddleware.js';
import { getUnpaidCustomers, sendUnpaidNotice } from '../controllers/unpaidNoticeController.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
const router = express.Router();

// 청구 자료라 서버에서도 자금팀만 연다 (메뉴만 숨기면 주소를 직접 쳐서 볼 수 있었다. 2026-12-18)
// 예외: 견적서 화면(재렌트 견적)이 계약의 회차를 읽는 GET /contract/:contractId 하나.
router.use((req, res, next) => (
  req.method === 'GET' && /^\/contract\/[^/]+\/?$/.test(req.path)
    ? next()
    : checkFinancePermission(req, res, next)
));

// 고정 경로를 :id 보다 먼저 선언해야 'due'가 id로 잘못 해석되지 않는다
router.get('/due', getDueRounds);
router.get('/issued', getIssuedRounds);
// 청구서 엑셀(결제일별 5개)과 프로그램 범칙금 대조. 보내기 전 더블체크
router.get('/excel-check', getExcelInvoiceCheck);
router.get('/history-template', downloadHistoryTemplate);
// 납부기한이 지났는데 고객이 아직 안 낸 고지서
router.get('/overdue-notices', getOverdueNotices);
// 고지서 관리 화면 목록 (계약을 가로질러 모은다)
router.get('/fine-notices', getFineNotices);
router.post('/import-history', checkWritePermission, upload.single('file'), importBillingHistory);
// 청구서 자동 발송: 발송 전날 승인 -> 발송일 아침에 서버가 보낸다 (:id 보다 먼저 선언해야 한다)
router.get('/auto-send/queue', getAutoSendQueue);
router.post('/auto-send/run', checkWritePermission, runAutoSendNow);
router.get('/auto-send/history', getSendHistory);
router.get('/auto-send/payments', getPaymentChecks);
// 미납 고객과 1·2·3차 안내 메일(:id 보다 먼저 선언)
router.get('/unpaid-customers', getUnpaidCustomers);
// 합산 청구서(같은 법인·같은 출금일의 계약 여러 건을 1장으로)
router.post('/combined/mail-draft', checkWritePermission, getCombinedMailDraft);
router.post('/combined/issue', checkWritePermission, upload.single('file'), issueCombined);
router.get('/', getSchedulesSummary);
router.get('/contract/:contractId', getScheduleByContract);
// 회차를 고르지 않고 '다음에 나갈 청구서'에 서류를 붙인다
router.post('/contract/:contractId/upcoming/attachments', checkWritePermission, upload.single('file'), addUpcomingAttachment);
router.patch('/rounds/bulk-status', checkWritePermission, bulkUpdateRoundStatus);
// 고른 고지서를 한꺼번에 처리하거나 목록에서 뺀다 (:id 보다 먼저 선언해야 한다)
router.post('/notices/bulk', checkWritePermission, bulkUpdateNotices);
router.post('/generate/:contractId', checkWritePermission, generateSchedule);
router.get('/:id/rounds/:no/file', getRoundFile);
router.get('/:id/rounds/:no/rental-agreement', getRentalAgreementFile);
router.post('/:id/rounds/:no/auto-send', checkWritePermission, upload.single('file'), approveAutoSend);
router.delete('/:id/rounds/:no/auto-send', checkWritePermission, cancelAutoSend);
router.get('/:id/rounds/:no/auto-send/file', getAutoSendFile);
router.post('/:id/rounds/:no/auto-send/resolve', checkWritePermission, resolveStuckSend);
router.post('/:id/rounds/:no/resend', checkWritePermission, resendInvoice);
router.post('/:id/rounds/:no/test-send', checkWritePermission, upload.single('file'), testSendInvoice);
// 발송 창에서 보고 고칠 청구 메일 제목·본문 (저장·발송하지 않는다)
router.post('/:id/rounds/:no/mail-draft', checkWritePermission, getMailDraft);
router.put('/:id/rounds/:no', checkWritePermission, updateRound);
router.patch('/:id/rounds/:no/payment', checkWritePermission, updateRoundPayment);
// [미납으로 처리] / [미납 취소] — 다음 청구서에 원금·이자를 바로 붙인다(dryRun이면 미리보기만)
router.post('/:id/rounds/:no/unpaid', checkWritePermission, toggleRoundUnpaid);
router.post('/:id/unpaid-notice', checkWritePermission, sendUnpaidNotice);
router.post('/:id/rounds/:no/issue', checkWritePermission, upload.single('file'), issueRound);
router.post('/:id/rounds/:no/attachments', checkWritePermission, upload.single('file'), addRoundAttachment);
router.delete('/:id/rounds/:no/attachments/:index', checkWritePermission, removeRoundAttachment);
// 올린 고지서 내용 고치기(금액·납부기한·위반일·종류·고지번호·차량번호)
router.patch('/:id/rounds/:no/attachments/:index', checkWritePermission, updateRoundAttachment);
// 고지서 안내 메일 (계약의 범칙금 E-MAIL로 원본을 붙여 보낸다)
router.post('/:id/rounds/:no/attachments/:index/notify', checkWritePermission, sendNoticeMail);
// 고객이 직접 낸 고지서 표시 (청구액에서 빼되 기록은 남긴다)
router.patch('/:id/rounds/:no/attachments/:index/notice-status', checkWritePermission, updateAttachmentNoticeStatus);
router.patch('/:id/rounds/:no/attachments/:index/driver', checkWritePermission, updateAttachmentDriver);

export default router;
