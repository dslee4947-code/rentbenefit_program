/**
 * 반납 후 손상 확인서(대표님 2026-12-16, S500 142호9168 · CLE200 142호9102 반납 때).
 * 화면은 자금팀 > 반납 시 안내사항 맨 아래에 있다.
 *
 * 금액 근거는 장기렌트 약관이다: 제6조 ①항(반납 상태), 제6조 ⑤항·제7조 ②항 6호(고객부담금은 사고 건당, 수리비가 더 적으면 실수리비).
 * 손상 부위마다 받는 돈이 아니므로 금액은 자동으로 곱하지 않고 사람이 적는다.
 */
import { korDate } from './endDocStyle.js';

/** 차 그림에서 번호를 찍을 자리(viewBox 0 0 220 385). 실내·기타는 그림에 찍지 않는다 */
export const DAMAGE_POSITIONS = {
  앞_운전석: { label: '앞 · 운전석 쪽', x: 62, y: 62 },
  앞_가운데: { label: '앞 · 가운데', x: 110, y: 48 },
  앞_조수석: { label: '앞 · 조수석 쪽', x: 158, y: 62 },
  옆_운전석: { label: '옆면 · 운전석 쪽', x: 48, y: 190 },
  옆_조수석: { label: '옆면 · 조수석 쪽', x: 172, y: 190 },
  뒤_운전석: { label: '뒤 · 운전석 쪽', x: 62, y: 320 },
  뒤_가운데: { label: '뒤 · 가운데', x: 110, y: 332 },
  뒤_조수석: { label: '뒤 · 조수석 쪽', x: 158, y: 320 },
  기타: { label: '실내 · 기타 (그림에 표시 안 함)' }
};

export const MAX_DAMAGES = 5;
export const PHOTO_ROWS_PER_PAGE = 3;

const digits = (v) => Number(String(v ?? '').replace(/[^\d]/g, '')) || 0;

/** 금액을 비워 두면 아직 정하지 않은 것으로 적는다. 0원으로 찍으면 받을 돈이 없다는 뜻이 된다 */
export const damageAmountText = (amount) => {
  const n = digits(amount);
  return n > 0 ? `${n.toLocaleString('ko-KR')}원` : '수리 견적 확인 후 안내';
};

/** 청구 근거 기본 문구. 한 줄이 한 항목이다. deductible은 계약의 고객부담금(예: '50만원') */
export const defaultDamageBasis = (deductible) => (deductible
  ? [
    '차량은 정상적인 사용에 따른 마모를 제외하고 처음 인도받은 상태(판금·도장이 필요 없는 상태)로 반납하셔야 합니다. (약관 제6조 ①항)',
    `고객부담금은 사고 1건당 ${deductible}입니다. 수리비가 이보다 적으면 실제 수리비를 부담하십니다. (약관 제6조 ⑤항, 제7조 ②항 6호)`,
    '확정된 금액은 반납 정산에 반영합니다.'
  ]
  : [
    '정상적인 사용에 따른 마모가 아닌 손상은 계약에 따라 청구됩니다.',
    '확정된 금액은 반납 정산에 반영합니다.'
  ]);

export const basisLines = (basis, deductible) => (typeof basis === 'string'
  ? basis.split('\n').map((t) => t.trim()).filter(Boolean)
  : defaultDamageBasis(deductible));

/** 번호 자리. 같은 자리를 두 번 고르면 겹치지 않게 뒤로(뒤쪽은 앞으로) 옮긴다 */
export const damageMarks = (damages) => {
  const used = {};
  return damages.map((d, i) => {
    const p = DAMAGE_POSITIONS[d.pos];
    if (!p?.x) return null;
    const n = used[d.pos] || 0;
    used[d.pos] = n + 1;
    return { no: i + 1, x: p.x, y: p.y + (p.y > 300 ? -42 : 42) * n };
  }).filter(Boolean);
};

/** 사진을 두 장씩 한 줄로 묶고 세 줄을 한 쪽에 넣는다. 부위가 바뀌면 줄을 새로 시작한다 */
export const damagePhotoPages = (damages) => {
  const rows = damages.flatMap((d, i) => {
    const out = [];
    for (let k = 0; k < d.photos.length; k += 2) {
      out.push({ no: i + 1, part: d.part, continued: k > 0, photos: d.photos.slice(k, k + 2) });
    }
    return out;
  });
  const pages = [];
  for (let k = 0; k < rows.length; k += PHOTO_ROWS_PER_PAGE) pages.push(rows.slice(k, k + PHOTO_ROWS_PER_PAGE));
  return pages;
};

/** 인쇄·저장·메일 전에 채워야 할 것 */
export const damageLacking = ({ party, plateNo, returnDate, damages }) => {
  const out = [];
  if (!String(party || '').trim()) out.push('임차인명');
  if (!String(plateNo || '').trim()) out.push('차량번호');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(returnDate || '')) out.push('실제 반납일');
  damages.forEach((d, i) => {
    if (!d.part.trim()) out.push(`${i + 1}번 손상 부위`);
    if (!d.state.trim()) out.push(`${i + 1}번 손상 상태`);
    if (!d.photos.length) out.push(`${i + 1}번 사진`);
  });
  return out;
};

/** 메일 본문과 문자에 쓰는 글 */
export const damageReportText = ({ party, plateNo, carModel, returnDate, damages, amount, manager }, byMail = true) => [
  `${party || '고객'}님, 안녕하세요. 렌트베네핏입니다.`, '',
  `반납하신 차량을 점검한 결과 손상 ${damages.length}곳을 확인하여 안내해 드립니다.`, '',
  `- 차량: ${[plateNo, carModel].filter(Boolean).join(' ')}`,
  `- 반납일: ${korDate(returnDate) || '-'}`,
  ...damages.map((d, i) => `- 손상 ${i + 1}: ${d.part}${d.state ? ` (${d.state})` : ''}`),
  `- 청구 금액: ${damageAmountText(amount)}`, '',
  `${byMail ? '사진과 자세한 내용은 첨부한 손상 확인서에 있습니다. ' : ''}확인하시고 궁금하신 점은 담당자에게 연락 주시기 바랍니다.`, '',
  `담당자: ${manager || '렌트베네핏 ☎ 02-547-0303'}`
].join('\n');
