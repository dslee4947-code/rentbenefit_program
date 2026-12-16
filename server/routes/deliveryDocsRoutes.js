import express from 'express';
import multer from 'multer';
import {
  getDeliveryDocs,
  saveDeliveryDocsInput,
  searchDeliveryDocs,
  saveFactDoc,
  sendFactDoc,
  getFactDocFile,
  saveEndDoc,
  sendEndDoc,
  getEndDocFile, getSettlementInfo, saveFactEdits,
  getTakeoverForm, sendTakeoverGuide, sendDamageReport
} from '../controllers/deliveryDocsController.js';
import { getDepositNotices, sendDepositNotice, saveDepositPrepaid, getDepositNoticeDraft } from '../controllers/depositNoticeController.js';
import { getReleaseReport, saveReleaseReport } from '../controllers/releaseReportController.js';
import { checkWritePermission } from '../middleware/roleMiddleware.js';

// 계약사실 증명원 · 상환스케쥴표 · 계약 종료 서류 · 보증금·선수금 안내문
const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// 고정 경로를 :contractId 보다 먼저 둔다
router.get('/search', searchDeliveryDocs);
router.get('/deposit-notices', getDepositNotices);
// 차량 인수 안내 (자금팀 > 인수 시 안내사항): 양도증명서 양식 · 안내문과 양도증명서 메일
router.get('/takeover-form', getTakeoverForm);
router.post('/takeover-guide/send', checkWritePermission, upload.single('file'), sendTakeoverGuide);
// 반납 후 손상 확인서 메일 (자금팀 > 반납 시 안내사항)
router.post('/damage-report/send', checkWritePermission, upload.single('file'), sendDamageReport);

router.get('/:contractId', getDeliveryDocs);
// 렌트출고 보고 글
router.get('/:contractId/release-report', getReleaseReport);
router.put('/:contractId/release-report/:vehicleId', checkWritePermission, saveReleaseReport);
router.put('/:contractId', checkWritePermission, saveDeliveryDocsInput);
router.post('/:contractId/deposit-notice/send', checkWritePermission, upload.single('file'), sendDepositNotice);
router.get('/:contractId/deposit-notice/draft', getDepositNoticeDraft);
router.put('/:contractId/deposit-prepaid', checkWritePermission, saveDepositPrepaid);
// 계약사실 증명원 · 상환스케쥴표 따로 만들어 저장 (장기렌트 청구서 > 계약사실 증명원, 고지서 운전자 변경)
router.put('/:contractId/fact-edits', checkWritePermission, saveFactEdits);
router.post('/:contractId/fact-docs', checkWritePermission, upload.single('file'), saveFactDoc);
router.post('/:contractId/fact-docs/send', checkWritePermission, upload.single('file'), sendFactDoc);
router.get('/:contractId/fact-docs/:docId/file', getFactDocFile);
// 계약종료 확인서 (중도해지 · 만기 인수 · 만기 반납) 저장
router.post('/:contractId/end-docs', checkWritePermission, upload.single('file'), saveEndDoc);
router.post('/:contractId/end-docs/send', checkWritePermission, upload.single('file'), sendEndDoc);
router.get('/:contractId/end-docs/:docId/file', getEndDocFile);
router.get('/:contractId/settlement-info', getSettlementInfo);

export default router;
