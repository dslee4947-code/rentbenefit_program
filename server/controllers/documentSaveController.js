import mongoose from 'mongoose';
import Contract from '../models/Contract.js';
// populate가 찾을 수 있게 등록만 해 둔다
import '../models/Company.js';
import '../models/Customer.js';
import { saveDocument } from '../utils/documentStorageService.js';
import { stripHonorific } from '../utils/personName.js';

/**
 * 화면에서 만든 서류 PDF를 OneDrive에 저장한다(대표님 2026-12-01: 만든 서류는 모두 OneDrive에 남긴다).
 *
 * 인쇄만 하던 서류(계약 만기 안내 비교표, 차량반납 안내문)와 따로 저장 길이 없던 서류(보증금 안내문)가 쓴다.
 * 경로는 saveDocument가 회사 폴더 연결표로 정한다. 여기서는 회사명과 계약 폴더 이름만 정해 넘긴다.
 */

// 이 길로 저장할 수 있는 문서 종류. 청구서·고지서는 각자 저장하는 곳이 따로 있다
const ALLOWED_KINDS = ['contract', 'expiry', 'termination', 'renewal', 'overdue'];

/**
 * @route POST /api/documents/save (multipart: file, kind, fileName, contractId?, partyName?, subFolder?)
 * contractId를 주면 회사명(없으면 고객명)과 계약 폴더(docFolderName, 없으면 계약번호)를 계약에서 읽는다.
 */
export const saveGeneratedDocument = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'PDF가 없습니다.' });
    const kind = String(req.body.kind || '');
    if (!ALLOWED_KINDS.includes(kind)) return res.status(400).json({ success: false, message: '저장할 문서 종류를 확인해 주세요.' });
    const fileName = String(req.body.fileName || '').trim();
    if (!fileName) return res.status(400).json({ success: false, message: '파일 이름이 없습니다.' });

    let partyName = String(req.body.partyName || '').trim();
    let subFolder = String(req.body.subFolder || '').trim();
    let contractNo = '';
    const contractId = String(req.body.contractId || '');
    if (contractId) {
      if (!mongoose.isValidObjectId(contractId)) return res.status(400).json({ success: false, message: '계약을 확인해 주세요.' });
      const contract = await Contract.findById(contractId).select('contractNo docFolderName companyId customer')
        .populate('companyId', 'name').populate('customer', 'name').lean();
      if (!contract) return res.status(404).json({ success: false, message: '계약을 찾을 수 없습니다.' });
      partyName = contract.companyId?.name || stripHonorific(contract.customer?.name || '') || partyName;
      subFolder = contract.docFolderName || contract.contractNo || subFolder;
      contractNo = contract.contractNo || '';
    }
    if (!partyName) return res.status(400).json({ success: false, message: '회사명(계약자)이 없어 저장할 폴더를 정하지 못했습니다.' });

    const saved = await saveDocument({
      partyName,
      kind,
      subFolder,
      contractNo,
      fileName: /\.pdf$/i.test(fileName) ? fileName : `${fileName}.pdf`,
      fileBuffer: req.file.buffer
    });
    res.json({ success: true, fileName: saved.fileName, savedPath: saved.localPath, message: `${saved.fileName}을(를) OneDrive에 저장했습니다.` });
  } catch (error) {
    res.status(500).json({ success: false, message: `OneDrive에 저장하지 못했습니다: ${error.message}` });
  }
};
