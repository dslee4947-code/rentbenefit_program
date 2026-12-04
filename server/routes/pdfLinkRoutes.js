import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import { protect } from '../middleware/authMiddleware.js';

/**
 * 화면에서 만든 PDF를 잠깐 맡아 두고 진짜 주소로 내준다.
 *
 * 카카오톡 같은 앱 안 브라우저는 화면에서 만든 파일(blob)을 내려받지 못하고 빈 화면(404)을 띄운다.
 * 그래서 PDF를 서버에 올려 30분 동안만 열리는 주소를 만들고, 그 주소를 바깥 브라우저로 연다.
 * 주소는 추측할 수 없는 긴 값이라 로그인 없이 열린다(링크를 연 브라우저에는 로그인 정보가 없다).
 */
const PdfLink = mongoose.models.PdfLink || mongoose.model('PdfLink', new mongoose.Schema({
  token: { type: String, required: true, unique: true },
  fileName: { type: String, required: true },
  data: { type: Buffer, required: true },
  createdAt: { type: Date, default: Date.now, expires: 30 * 60 }
}));

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

router.post('/', protect, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'PDF 파일이 없습니다.' });
    const base = String(req.body.fileName || '문서').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
    const token = crypto.randomBytes(24).toString('hex');
    await PdfLink.create({ token, fileName: base.endsWith('.pdf') ? base : `${base}.pdf`, data: req.file.buffer });
    res.json({ success: true, path: `/api/pdf-links/${token}` });
  } catch (error) {
    console.error('[PDF 링크]', error.message);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/:token', async (req, res) => {
  const link = /^[0-9a-f]{48}$/.test(req.params.token) ? await PdfLink.findOne({ token: req.params.token }) : null;
  if (!link) return res.status(404).send('링크가 만료되었습니다. 프로그램에서 [PDF 파일 받기]를 다시 눌러 주세요.');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="document.pdf"; filename*=UTF-8''${encodeURIComponent(link.fileName)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(link.data);
});

export default router;
