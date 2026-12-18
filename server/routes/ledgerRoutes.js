import express from 'express';
import {
  getLedgers,
  getLedgerById,
  createLedger,
  updateLedger,
  saveLedgerEntries,
  syncLedger,
  linkVehicle,
  deleteLedger,
  getLinkableVehicles,
  extendLedger,
  searchContracts,
  getLedgerLabels,
  getLedgerQuote,
  saveLedgerProfitPlan,
  getShortTermReport,
  getLedgerShortTerm
} from '../controllers/ledgerController.js';
import { recordSale, cancelSale } from '../controllers/vehicleSaleController.js';
import { checkWritePermission, checkFinancePermission } from '../middleware/roleMiddleware.js';

const router = express.Router();

// 자금팀 자료라 서버에서도 자금팀만 연다 (메뉴만 숨기면 주소를 직접 쳐서 볼 수 있었다. 2026-12-18)
router.use(checkFinancePermission);

// 고정 경로를 :id 보다 먼저 선언해야 'linkable-vehicles'가 id로 잘못 해석되지 않는다
router.get('/linkable-vehicles', getLinkableVehicles);
router.get('/contract-search', searchContracts);
router.get('/labels', getLedgerLabels);
router.get('/short-term-report', getShortTermReport);

router.route('/')
  .get(getLedgers)
  .post(checkWritePermission, createLedger);

router.route('/:id')
  .get(getLedgerById)
  .put(checkWritePermission, updateLedger)
  .delete(checkWritePermission, deleteLedger);

router.get('/:id/quote', getLedgerQuote);
router.post('/:id/profit-plan', checkWritePermission, saveLedgerProfitPlan);
router.get('/:id/short-term', getLedgerShortTerm);
router.put('/:id/entries', checkWritePermission, saveLedgerEntries);
router.post('/:id/sync', checkWritePermission, syncLedger);
router.post('/:id/link-vehicle', checkWritePermission, linkVehicle);
router.post('/:id/extend', checkWritePermission, extendLedger);
router.post('/:id/sale', checkWritePermission, recordSale);
router.delete('/:id/sale', checkWritePermission, cancelSale);

export default router;
