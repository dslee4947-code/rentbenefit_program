import express from 'express';
import {
  getInvoices,
  getInvoiceById,
  createInvoice,
  deleteInvoice
} from '../controllers/invoiceController.js';
import { checkWritePermission, checkFinancePermission } from '../middleware/roleMiddleware.js';

const router = express.Router();

// 자금팀 자료라 서버에서도 자금팀만 연다 (메뉴만 숨기면 주소를 직접 쳐서 볼 수 있었다. 2026-12-18)
router.use(checkFinancePermission);

router.route('/')
  .get(getInvoices)
  .post(checkWritePermission, createInvoice);

router.route('/:id')
  .get(getInvoiceById)
  .delete(checkWritePermission, deleteInvoice);

export default router;
