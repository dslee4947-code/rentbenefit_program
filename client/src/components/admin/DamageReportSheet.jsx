import { korDate, LINE, NAVY, PAGE_W, RED } from '../../utils/endDocStyle.js';
import { basisLines, damageAmountText, damageMarks, damagePhotoPages } from '../../utils/damageReport.js';
import { A4Page, Band, DocHead, PairTable } from './EndDocParts.jsx';

const BOX_W = 338;
const BOX_H = 226;
const MARK_RED = '#d9222a';
// 사진 짧은 변에 대한 빨간 동그라미 높이
const MARK_SIZES = { 작게: 0.22, 보통: 0.38, 크게: 0.62 };

/** 사진을 자르지 않고 칸 안에 맞춘 크기 */
const fitBox = (ratio, w, h) => (ratio > w / h ? { width: w, height: Math.round(w / ratio) } : { width: Math.round(h * ratio), height: h });

/** 사진 한 장과 빨간 동그라미 표시. 입력 칸의 미리보기와 서류가 같이 쓴다 */
export function MarkedPhoto({ photo, w, h, onPick }) {
  const s = fitBox(photo.ratio, w, h);
  // 긁힘은 대개 가로로 길어 동그라미도 가로로 넓게 그린다. 세로 사진에서도 같은 모양이 되게 짧은 변을 기준으로 잡는다
  const r = Math.min(s.width, s.height) * MARK_SIZES[photo.size];
  const ring = photo.mark && { w: r * 1.7, h: r };
  const pick = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    onPick({ x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height });
  };
  return (
    <div onClick={onPick ? pick : undefined} style={{ position: 'relative', overflow: 'hidden', width: `${s.width}px`, height: `${s.height}px`, cursor: onPick ? 'crosshair' : 'default' }}>
      <img src={photo.src} alt={`${photo.when} 때 사진`} style={{ width: `${s.width}px`, height: `${s.height}px`, display: 'block' }} />
      {ring && <div style={{ position: 'absolute', boxSizing: 'border-box', left: `${photo.mark.x * s.width - ring.w / 2}px`, top: `${photo.mark.y * s.height - ring.h / 2}px`, width: `${ring.w}px`, height: `${ring.h}px`, border: `3px solid ${MARK_RED}`, borderRadius: '50%' }} />}
    </div>
  );
}

/** 빨간 번호. 글자 위치가 PDF에서 밀리지 않게 차 그림과 같이 svg로 그린다 */
const NumberDot = ({ no }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" style={{ flex: 'none', display: 'block' }}>
    <circle cx="12" cy="12" r="12" fill={MARK_RED} />
    <text x="12" y="17" textAnchor="middle" fontSize="14" fontWeight="700" fill="#fff" fontFamily="'Malgun Gothic', sans-serif">{no}</text>
  </svg>
);

function CarMap({ damages }) {
  return (
    <svg viewBox="0 0 220 385" width="186" height="325" style={{ flex: 'none', display: 'block' }} fontFamily="'Malgun Gothic', sans-serif">
      <text x="110" y="16" textAnchor="middle" fontSize="14" fill="#333">▲ 차량 앞</text>
      <g fill={NAVY}>
        {[[32, 85], [170, 85], [32, 262], [170, 262]].map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="18" height="52" rx="5" />)}
      </g>
      <rect x="46" y="38" width="128" height="304" rx="46" fill="#eef2f8" stroke={NAVY} strokeWidth="3" />
      <g fill="#fff" stroke="#8592a6" strokeWidth="2">
        <rect x="64" y="114" width="92" height="50" rx="11" />
        <rect x="64" y="252" width="92" height="40" rx="11" />
      </g>
      <circle cx="86" cy="192" r="11" fill="none" stroke={NAVY} strokeWidth="3" />
      <text x="84" y="222" textAnchor="middle" fontSize="13" fill="#222">운전석</text>
      <text x="136" y="222" textAnchor="middle" fontSize="13" fill="#222">조수석</text>
      {damageMarks(damages).map((m) => (
        <g key={m.no}>
          <circle cx={m.x} cy={m.y} r="19" fill={MARK_RED} />
          <text x={m.x} y={m.y + 8} textAnchor="middle" fontSize="22" fontWeight="700" fill="#fff">{m.no}</text>
        </g>
      ))}
      <text x="110" y="370" textAnchor="middle" fontSize="13" fill="#333">위에서 내려다본 모습</text>
    </svg>
  );
}

/** 고객에게 보내는 손상 확인서. 1쪽은 결론·위치·근거, 2쪽부터 사진(한 쪽에 여섯 장) */
export default function DamageReportSheet({ doc, innerRef, bodyRef }) {
  const pages = damagePhotoPages(doc.damages);
  const total = pages.length + 1;
  const pageNo = (n) => <div style={{ position: 'absolute', right: '52px', bottom: '22px', fontSize: '12px', color: '#555' }}>{n} / {total}</div>;
  return (
    <div ref={innerRef} className="print-fit" style={{ width: `${PAGE_W}px`, background: '#fff' }}>
      <A4Page padding="46px 52px" last={pages.length === 0}>
        <div ref={bodyRef}>
          <DocHead title="차량 반납 손상 확인서" sub="반납하신 차량을 점검한 결과를 안내해 드립니다." issueDate={doc.issueDate} />
          <div style={{ border: `2px solid ${RED}`, background: '#fdf2f2', padding: '13px 18px', marginBottom: '16px' }}>
            <div style={{ fontSize: '16px', lineHeight: 1.5 }}>반납 점검에서 <b>손상 {doc.damages.length}곳</b>을 확인했습니다.</div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #e7b9b9', marginTop: '9px', paddingTop: '9px' }}>
              <b style={{ fontSize: '16px' }}>청구 금액</b>
              <b style={{ fontSize: '23px', color: RED }}>{damageAmountText(doc.amount)}</b>
            </div>
          </div>

          <Band top={0}>1.  계약·차량</Band>
          <PairTable
            label="16%"
            value="34%"
            rows={[
              ['임차인명', doc.party, '차량번호', doc.plateNo],
              ['차종', doc.carModel, '주행거리', doc.mileage ? `${doc.mileage}km` : ''],
              ['출고일', korDate(doc.deliveryDate), '반납일', korDate(doc.returnDate)]
            ]}
          />

          <Band top={18}>2.  손상 위치</Band>
          <div style={{ border: LINE, borderTop: 'none', display: 'flex', gap: '20px', alignItems: 'center', padding: '12px 18px' }}>
            <CarMap damages={doc.damages} />
            <div style={{ flex: 1, minWidth: 0 }}>
              {doc.damages.map((d, i) => (
                <div key={d.id} style={{ display: 'flex', gap: '11px', padding: '10px 0', borderTop: i ? '1px solid #ddd' : 'none', lineHeight: 1.5 }}>
                  <NumberDot no={i + 1} />
                  <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                    <b style={{ fontSize: '15.5px' }}>{d.part || '손상 부위'}</b>
                    <div style={{ fontSize: '14px' }}>{d.state || '손상 상태'}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <Band top={18}>3.  청구 근거와 정산</Band>
          <div style={{ border: LINE, borderTop: 'none', padding: '12px 18px', fontSize: '14px', lineHeight: 1.6 }}>
            {basisLines(doc.basis, doc.deductible).map((t, i) => <div key={i} style={{ marginTop: i ? '6px' : 0 }}>{i + 1}. {t}</div>)}
          </div>
          <div style={{ marginTop: '14px', fontSize: '14px' }}>문의: {doc.manager || '렌트베네핏 ☎ 02-547-0303'}</div>
        </div>
        {pageNo(1)}
      </A4Page>

      {pages.map((rows, p) => (
        <A4Page key={p} padding="40px 52px" last={p === pages.length - 1}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', borderBottom: `2px solid ${NAVY}`, paddingBottom: '7px', color: NAVY }}>
            <b style={{ fontSize: '16px' }}>손상 사진</b>
            <span style={{ fontSize: '13px' }}>{[doc.carModel, doc.plateNo].filter(Boolean).join(' · ')}</span>
          </div>
          {rows.map((r, k) => (
            <div key={k} style={{ marginTop: '14px' }}>
              <div style={{ display: 'flex', gap: '9px', alignItems: 'center', marginBottom: '7px' }}>
                <NumberDot no={r.no} />
                <b style={{ fontSize: '15px' }}>{r.part || '손상 부위'}{r.continued ? ' (이어서)' : ''}</b>
              </div>
              <div style={{ display: 'flex', gap: '14px' }}>
                {r.photos.map((ph) => (
                  <div key={ph.id} style={{ width: `${BOX_W}px` }}>
                    <div style={{ width: `${BOX_W}px`, height: `${BOX_H}px`, background: '#f1f3f6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <MarkedPhoto photo={ph} w={BOX_W} h={BOX_H} />
                    </div>
                    <div style={{ fontSize: '13.5px', marginTop: '5px', fontWeight: 700, color: ph.when === '출고' ? '#1b6e33' : RED }}>{ph.when === '출고' ? '출고 때' : '반납 때'}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {pageNo(p + 2)}
        </A4Page>
      ))}
    </div>
  );
}
