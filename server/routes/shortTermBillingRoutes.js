import express from 'express';
import { checkWritePermission, checkFinancePermission } from '../middleware/roleMiddleware.js';
import { listShortTerm, createShortTerm, updateShortTerm, returnShortTerm } from '../controllers/shortTermBillingController.js';

// 단기렌트 월 청구 등록·반납. 청구서는 장기렌트 청구서 화면에서 발행한다
const router = express.Router();

// 자금팀 자료라 서버에서도 자금팀만 연다 (메뉴만 숨기면 주소를 직접 쳐서 볼 수 있었다. 2026-12-18)
router.use(checkFinancePermission);
router.get('/', listShortTerm);
router.post('/', checkWritePermission, createShortTerm);
router.patch('/:id', checkWritePermission, updateShortTerm);
router.post('/:id/return', checkWritePermission, returnShortTerm);
export default router;
