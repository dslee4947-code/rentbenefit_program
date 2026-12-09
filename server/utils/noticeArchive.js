import BillingSchedule from '../models/BillingSchedule.js';
import Vehicle from '../models/Vehicle.js';
import { uploadFile, deletePath, moveItem, ensureFolder, isOneDriveConfigured } from './oneDriveStorage.js';
import { sanitizeSegment } from './documentPath.js';
import { vehicleCodeName } from './vehicleCode.js';

/**
 * 장기렌트 고지서(범칙금·과태료·통행료) 모음 폴더.
 *
 * 고지서는 계약서 폴더(14.고지서)에도 저장되지만, 청구서를 보내기 전에 이번 달 고지서를 한눈에 보려고
 * 청구서 갑지 옆 한 폴더에 사본을 모은다(대표님 2026-12-09). 이름은 '58회차_굿모닝코퍼레이션_142호4231_Ray.pdf'.
 * 회사가 대납한 고지서는 대납한 날부터 2개월이 지나면 '베네핏 납부' 폴더로 옮긴다(고객이 낸 건·명의 변경 건은 그대로).
 */
export const NOTICE_ARCHIVE_FOLDER = (process.env.NOTICE_ARCHIVE_FOLDER
  || 'rentbenefit/5. 렌트카_정산서/0 장기렌트 청구서 갑지/범칙금 및 미납통행료').split('/');
export const NOTICE_PAID_FOLDER = [...NOTICE_ARCHIVE_FOLDER, '베네핏 납부'];
export const NOTICE_ARCHIVE_KINDS = ['범칙금', '과태료', '통행료'];
const PAID_MOVE_MONTHS = 2;

// 업무 흐름 점검(로컬 폴더 저장) 중에는 실제 OneDrive 폴더에 쓰지 않는다
export const isNoticeArchiveEnabled = () => !process.env.DOCUMENT_STORAGE_DIR && isOneDriveConfigured();

/** 파일 이름에 쓰는 회사명. 엑셀 청구서 시트 이름처럼 ㈜·(주)·주식회사를 뺀다 */
export const shortPartyName = (name) => sanitizeSegment(String(name || '')
  .replace(/㈜|\(주\)|주식회사|\(유\)|유한회사/g, '')
  .replace(/\s+/g, ''));

/** 차종은 차량 코드 앞부분(Ray, G80, Tesla)으로 쓴다. 엑셀 갑지 시트·원장과 같은 이름이다 */
const modelOf = async (plateNo) => {
  if (!plateNo) return '';
  const v = await Vehicle.findOne({ plateNo: plateNo.replace(/\s/g, '') }).sort({ updatedAt: -1 }).select('carModel code').lean();
  if (!v) return '';
  const fromCode = String(v.code || '').match(/^([A-Za-z0-9]+)-\d+/)?.[1];
  return fromCode || vehicleCodeName(v.carModel);
};

const extOf = (fileName) => (String(fileName || '').match(/\.[^.]+$/) || ['.pdf'])[0].toLowerCase();

/**
 * 모음 폴더에 쓸 이름을 정한다. 같은 회차에 같은 차 고지서가 여러 장이면 _2, _3을 붙인다.
 * 이미 사본이 있는 고지서(같은 파일을 다시 올린 경우)는 그 이름을 그대로 쓴다.
 */
export const archiveNameFor = async ({ round, attachment, partyName, fileName }) => {
  const prev = String(attachment.archivePath || '').split('/').pop();
  if (prev && !attachment.archiveMovedAt) return prev;
  const plate = String(attachment.plateNo || '').replace(/\s/g, '') || '차량번호없음';
  const model = await modelOf(attachment.plateNo);
  const base = [`${round.no}회차`, shortPartyName(partyName), plate, model].filter(Boolean).join('_');
  const ext = extOf(fileName || attachment.fileName);
  const taken = new Set((round.attachments || [])
    .filter((a) => a !== attachment && a.archivePath)
    .map((a) => String(a.archivePath).split('/').pop()));
  let name = `${base}${ext}`;
  for (let n = 2; taken.has(name); n += 1) name = `${base}_${n}${ext}`;
  return name;
};

/**
 * 고지서 사본을 모음 폴더에 올리고 attachment.archivePath에 적는다. 실패해도 고지서 등록은 막지 않는다.
 * @returns {Promise<string>} 올린 경로(못 올렸으면 '')
 */
export const copyNoticeToArchive = async ({ round, attachment, partyName, buffer, fileName }) => {
  if (!isNoticeArchiveEnabled() || !NOTICE_ARCHIVE_KINDS.includes(attachment.kind) || !buffer?.length) return '';
  try {
    const name = await archiveNameFor({ round, attachment, partyName, fileName });
    await uploadFile([...NOTICE_ARCHIVE_FOLDER, name], buffer);
    attachment.archivePath = [...NOTICE_ARCHIVE_FOLDER, name].join('/');
    attachment.archiveMovedAt = undefined;
    return attachment.archivePath;
  } catch (err) {
    console.error('[고지서 모음 폴더] 사본 저장 실패:', err.message);
    return '';
  }
};

/** 목록에서 뺀 고지서의 사본을 모음 폴더에서 지운다. '베네핏 납부'로 옮긴 것은 기록이라 남긴다 */
export const removeNoticeArchive = async (attachment) => {
  if (!isNoticeArchiveEnabled() || !attachment?.archivePath || attachment.archiveMovedAt) return;
  try {
    await deletePath(String(attachment.archivePath).split('/'));
  } catch (err) {
    console.error('[고지서 모음 폴더] 사본 삭제 실패:', err.message);
  }
};

const monthsAgo = (months, now = new Date()) => {
  const d = new Date(now);
  d.setMonth(d.getMonth() - months);
  return d;
};

/**
 * 회사가 대납한 지 2개월이 지난 고지서 사본을 '베네핏 납부' 폴더로 옮긴다. 매일 밤 한 번 돈다.
 * @returns {Promise<{moved: number, failed: Array<{name: string, reason: string}>}>}
 */
export const movePaidNotices = async ({ now = new Date(), dryRun = false } = {}) => {
  const result = { moved: 0, failed: [], targets: [] };
  if (!isNoticeArchiveEnabled()) return result;
  const cutoff = monthsAgo(PAID_MOVE_MONTHS, now);
  const due = (a) => a.noticeStatus === '대납완료' && a.paidByUsAt && new Date(a.paidByUsAt) <= cutoff
    && a.archivePath && !a.archiveMovedAt;

  const schedules = await BillingSchedule.find({
    rounds: { $elemMatch: { attachments: { $elemMatch: {
      noticeStatus: '대납완료', paidByUsAt: { $lte: cutoff }, archivePath: { $nin: [null, ''] }, archiveMovedAt: null
    } } } }
  });
  if (schedules.length && !dryRun) await ensureFolder(NOTICE_PAID_FOLDER);

  for (const schedule of schedules) {
    let touched = false;
    for (const round of schedule.rounds) {
      for (const att of round.attachments || []) {
        if (!due(att)) continue;
        const from = String(att.archivePath).split('/');
        const name = from[from.length - 1];
        result.targets.push(name);
        if (dryRun) continue;
        let movedName = name;
        let r = await moveItem(from, NOTICE_PAID_FOLDER);
        // 같은 이름이 이미 있으면 대납한 날을 붙여 옮긴다. 덮어쓰면 다른 고지서가 사라진다
        if (!r.moved && /같은 이름/.test(r.reason || '')) {
          const paid = new Date(att.paidByUsAt).toISOString().slice(0, 10);
          movedName = name.replace(/(\.[^.]+)?$/, `_${paid}$1`);
          r = await moveItem(from, NOTICE_PAID_FOLDER, movedName);
        }
        if (r.moved) {
          att.archivePath = [...NOTICE_PAID_FOLDER, movedName].join('/');
          att.archiveMovedAt = new Date();
          result.moved += 1;
          touched = true;
        } else {
          result.failed.push({ name, reason: r.reason || '' });
          // 모음 폴더에서 손으로 지웠거나 옮긴 파일은 다시 찾지 않는다
          if (/itemNotFound|찾지 못/.test(r.reason || '')) { att.archiveMovedAt = new Date(); touched = true; }
        }
      }
    }
    if (touched) {
      schedule.markModified('rounds');
      await schedule.save();
    }
  }
  return result;
};
