import express from 'express';
import multer from 'multer';
import { saveGeneratedDocument } from '../controllers/documentSaveController.js';
import { checkWritePermission } from '../middleware/roleMiddleware.js';

// 화면에서 만든 서류 PDF를 OneDrive에 저장 (계약 만기 안내, 차량반납 안내문, 보증금 안내문)
const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

router.post('/save', checkWritePermission, upload.single('file'), saveGeneratedDocument);

export default router;
