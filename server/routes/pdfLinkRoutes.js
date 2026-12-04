import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import { protect } from '../middleware/authMiddleware.js';

/**
 * 화면에서 만든 PDF·사진을 잠깐 맡아 두고 진짜 주소로 내준다.
 *
 * 핸드폰은 화면에서 만든 파일(blob)을 받으면 미리보기만 뜨고, 카카오톡 같은 앱 안 브라우저는 404 빈 화면을 띄운다.
 * 그래서 파일을 서버에 올려 30분 동안만 열리는 주소를 만들고 그 주소로 연다(?download=1이면 내려받기).
 * 주소는 추측할 수 없는 긴 값이라 로그인 없이 열린다(링크를 연 바깥 브라우저에는 로그인 정보가 없다).
 */
const PdfLink = mongoose.models.PdfLink || mongoose.model('PdfLink', new mongoose.Schema({
  token: { type: String, required: true, unique: true },
  fileName: { type: String, required: true },
  contentType: { type: String, default: 'application/pdf' },
  data: { type: Buffer, required: true },
  createdAt: { type: Date, default: Date.now, expires: 30 * 60 }
}));

// PDF와 사진(견적서를 사진으로 받기)만 맡는다
const TYPES = { 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg' };

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

router.post('/', protect, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: '파일이 없습니다.' });
    const contentType = TYPES[req.file.mimetype] ? req.file.mimetype : 'application/pdf';
    const base = String(req.body.fileName || '문서')
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\.(pdf|png|jpe?g)$/i, '')
      .slice(0, 120);
    const token = crypto.randomBytes(24).toString('hex');
    await PdfLink.create({ token, fileName: `${base}${TYPES[contentType]}`, contentType, data: req.file.buffer });
    res.json({ success: true, path: `/api/pdf-links/${token}` });
  } catch (error) {
    console.error('[파일 링크]', error.message);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/:token', async (req, res) => {
  const link = /^[0-9a-f]{48}$/.test(req.params.token) ? await PdfLink.findOne({ token: req.params.token }) : null;
  if (!link) return res.status(404).type('text/plain; charset=utf-8').send('링크가 만료되었습니다. 프로그램에서 다시 받아 주세요.');
  const contentType = link.contentType || 'application/pdf';
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="document${TYPES[contentType] || '.pdf'}"; filename*=UTF-8''${encodeURIComponent(link.fileName)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(link.data);
});

export default router;
