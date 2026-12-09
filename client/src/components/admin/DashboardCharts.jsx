/**
 * 대표 대시보드 그래프 (2026-12-09 새 양식). 그림 라이브러리 없이 SVG로 그린다.
 * 숫자는 모두 서버 /api/dashboard/executive 값을 그대로 쓴다.
 */

const won = (n) => `${Math.round(Number(n || 0)).toLocaleString('ko-KR')}원`;
const monthOf = (m) => Number(String(m).slice(5));

/** 월별 청구액 꺾은선. 가장 큰 달에 말풍선을 단다. */
export function BillingLine({ rows }) {
  if (!rows?.length) return <div className="db-mut">자료가 없습니다.</div>;
  const W = 560, H = 250, P = { l: 46, r: 12, t: 46, b: 26 };
  const vals = rows.map((r) => r.billed / 1e8);
  const hi = Math.max(...vals);
  const top = Math.max(0.1, Math.ceil(hi * 10) / 10 + 0.1);
  const nz = vals.filter((v) => v > 0);
  const bottom = nz.length ? Math.max(0, Math.floor((Math.min(...nz) - 0.1) * 10) / 10) : 0;
  const x = (i) => P.l + (i * (W - P.l - P.r)) / (vals.length - 1);
  const y = (v) => P.t + ((top - Math.max(v, bottom)) * (H - P.t - P.b)) / (top - bottom || 1);
  const pts = vals.map((v, i) => [x(i), y(v)]);
  const path = pts.reduce((acc, p, i, a) => {
    if (!i) return `M${p[0]},${p[1]}`;
    const q = a[i - 1];
    const cx = (q[0] + p[0]) / 2;
    return `${acc} C${cx},${q[1]} ${cx},${p[1]} ${p[0]},${p[1]}`;
  }, '');
  const steps = 5;
  const ticks = Array.from({ length: steps + 1 }, (_, i) => bottom + ((top - bottom) * i) / steps);
  const peak = vals.indexOf(hi);
  const tipX = Math.min(Math.max(x(peak) - 64, P.l), W - P.r - 128);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="db-chart" role="img" aria-label="월별 청구액">
      <defs>
        <linearGradient id="dbLine" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e5484d" stopOpacity=".18" />
          <stop offset="1" stopColor="#e5484d" stopOpacity="0" />
        </linearGradient>
      </defs>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} className="grid" />
          <text x={P.l - 8} y={y(v) + 4} className="axis" textAnchor="end">{v.toFixed(1)}억</text>
        </g>
      ))}
      <path d={`${path} L${x(vals.length - 1)},${H - P.b} L${x(0)},${H - P.b} Z`} fill="url(#dbLine)" />
      <path d={path} fill="none" stroke="#e5484d" strokeWidth="2.4" />
      {rows.map((r, i) => (
        <g key={r.month}>
          <text x={x(i)} y={H - 6} className="axis" textAnchor="middle">{monthOf(r.month)}월</text>
          <circle cx={x(i)} cy={y(vals[i])} r="9" fill="transparent"><title>{`${monthOf(r.month)}월 ${won(r.billed)}`}</title></circle>
        </g>
      ))}
      <line x1={x(peak)} x2={x(peak)} y1={y(hi)} y2={H - P.b} stroke="#e5484d" strokeDasharray="3 3" opacity=".5" />
      <circle cx={x(peak)} cy={y(hi)} r="5" fill="#1f2a44" stroke="#fff" strokeWidth="2" />
      <g transform={`translate(${tipX},${Math.max(2, y(hi) - 46)})`}>
        <rect width="128" height="38" rx="8" fill="#fff" stroke="#e3e7ef" />
        <text x="64" y="14" textAnchor="middle" className="tip-s">{monthOf(rows[peak].month)}월 최고</text>
        <text x="64" y="30" textAnchor="middle" className="tip-b">{won(rows[peak].billed)}</text>
      </g>
    </svg>
  );
}

/** 월별 신규 출고 막대. 가장 많은 달(같으면 최근 달)을 빨강으로. */
export function DeliveryBars({ rows }) {
  if (!rows?.length) return <div className="db-mut">자료가 없습니다.</div>;
  const W = 560, H = 250;
  const vals = rows.map((r) => r.count);
  const max = Math.max(2, Math.ceil(Math.max(...vals) / 2) * 2);
  const slot = (W - 52) / rows.length;
  const bx = (i) => 40 + i * slot + (slot - 24) / 2;
  const by = (v) => 16 + ((max - v) * (H - 42)) / max;
  const hiI = vals.lastIndexOf(Math.max(...vals));
  const ticks = Array.from({ length: max / 2 + 1 }, (_, i) => i * 2);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="db-chart" role="img" aria-label="월별 신규 출고">
      {ticks.map((v) => (
        <g key={v}>
          <line x1="40" x2={W - 12} y1={by(v)} y2={by(v)} className="grid" />
          <text x="32" y={by(v) + 4} className="axis" textAnchor="end">{v}</text>
        </g>
      ))}
      {rows.map((r, i) => (
        <g key={r.month}>
          {r.count > 0 && <rect x={bx(i)} y={by(r.count)} width="24" height={by(0) - by(r.count)} rx="6" fill={i === hiI ? '#e5484d' : '#1f2a44'}><title>{`${monthOf(r.month)}월 ${r.count}대`}</title></rect>}
          {r.count > 0 && <text x={bx(i) + 12} y={by(r.count) - 6} className="axis" textAnchor="middle">{r.count}</text>}
          <text x={bx(i) + 12} y={H - 6} className="axis" textAnchor="middle">{monthOf(r.month)}월</text>
        </g>
      ))}
    </svg>
  );
}

/** 도넛. parts = [[이름, 값, 색]] */
export function Donut({ parts, label }) {
  const total = parts.reduce((s, p) => s + p[1], 0);
  const R = 70, C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <>
      <svg viewBox="0 0 200 200" className="db-donut" role="img" aria-label={label}>
        <circle cx="100" cy="100" r={R} fill="none" stroke="#f1f3f8" strokeWidth="26" />
        {total > 0 && parts.filter((p) => p[1] > 0).map(([name, n, color]) => {
          const len = (n / total) * C;
          const el = (
            <circle key={name} cx="100" cy="100" r={R} fill="none" stroke={color} strokeWidth="26"
              strokeDasharray={`${Math.max(len - 3, 1)} ${C - Math.max(len - 3, 1)}`} strokeDashoffset={-acc} transform="rotate(-90 100 100)">
              <title>{`${name} ${n}대`}</title>
            </circle>
          );
          acc += len;
          return el;
        })}
        <text x="100" y="98" textAnchor="middle" style={{ fontSize: 30, fontWeight: 800, fill: '#1f2a44' }}>{total}</text>
        <text x="100" y="120" textAnchor="middle" style={{ fontSize: 11, fill: '#8a93a7' }}>{label}</text>
      </svg>
      <div className="db-legend">
        {parts.map(([name, n, color]) => (
          <div key={name}><i style={{ background: color }} />{name}<b>{n}대 · {total ? Math.round((n / total) * 100) : 0}%</b></div>
        ))}
      </div>
    </>
  );
}

const FAMILY_NAMES = {
  Ray: '레이', Benz: '벤츠', Grander: '그랜저', Avante: '아반떼', Tesla: '테슬라', Palisade: '팰리세이드', Seltos: '셀토스',
  Tucson: '투싼', Ionic6: '아이오닉6', Cona: '코나', Sonata: '쏘나타', Carnival: '카니발', Koleos: '콜레오스', Niro: '니로',
  Mojave: '모하비', Sportage: '스포티지', Casper: '캐스퍼', Sorento: '쏘렌토', ALPHARD: '알파드'
};
const familyName = (k) => FAMILY_NAMES[k] || k;

/** 장기렌트 차종 구성. 위에서 여섯 개, 나머지는 '기타'. */
export function CarFamilies({ rows }) {
  if (!rows?.length) return <div className="db-mut">자료가 없습니다.</div>;
  const total = rows.reduce((s, r) => s + r.count, 0);
  const top = rows.slice(0, 6);
  const rest = rows.slice(6);
  const list = rest.length ? [...top, { name: '기타', count: rest.reduce((s, r) => s + r.count, 0), title: rest.map((r) => `${familyName(r.name)} ${r.count}`).join(', ') }] : top;
  return list.map((r, i) => (
    <div key={r.name} className={`db-type${i === 0 ? ' top' : ''}`} title={r.title}>
      <div className="ic">{familyName(r.name).slice(0, 2)}</div>
      <div className="body">
        <div className="top-line"><span>{familyName(r.name)}<em>{r.count}대</em></span><b>{Math.round((r.count / total) * 100)}%</b></div>
        <div className="db-bar"><i style={{ width: `${(r.count / total) * 100}%`, background: i === 0 ? '#e5484d' : '#1f2a44' }} /></div>
      </div>
    </div>
  ));
}

const CHOICE_COLOR = { 인수: '#9fd8b4', 반납: '#9fb0d8', 연장: '#e9c98f' };
const DAY = 86400000;

/**
 * 만기 일정판. 오늘이 든 주 월요일부터 13주, 차마다 오늘~만기 막대와 만기 뒤 2주 반납 유예(빗금).
 * 막대 색은 고객이 고른 안(인수·반납·연장, 없으면 회색).
 */
export function MaturityTimeline({ items, asOf, onPick }) {
  const today = new Date(asOf);
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const lastEnd = Math.max(...items.map((i) => new Date(i.endDate).getTime() + 14 * DAY), today.getTime());
  const weeks = Math.max(8, Math.min(16, Math.ceil((lastEnd - start.getTime()) / (7 * DAY))));
  const span = weeks * 7 * DAY;
  const pos = (t) => Math.max(0, Math.min(100, ((t - start.getTime()) / span) * 100));
  const gridBg = `repeating-linear-gradient(90deg, transparent 0, transparent calc(100% / ${weeks} - 1px), #eef0f5 calc(100% / ${weeks} - 1px), #eef0f5 calc(100% / ${weeks}))`;
  return (
    <div style={{ overflowX: 'auto' }}>
      <div style={{ minWidth: 760 }}>
        <div className="db-tl-head">
          <div className="db-tl-name" style={{ fontWeight: 700 }}>차량</div>
          <div className="db-tl-wks" style={{ gridTemplateColumns: `repeat(${weeks}, 1fr)` }}>
            {Array.from({ length: weeks }, (_, i) => {
              const d = new Date(start.getTime() + i * 7 * DAY);
              return <div key={i} className={`db-tl-wk${i === 0 ? ' now' : ''}`}>{d.getMonth() + 1}/{d.getDate()}</div>;
            })}
          </div>
        </div>
        {items.map((it) => {
          const end = new Date(it.endDate);
          end.setHours(0, 0, 0, 0);
          const option = it.choice?.option;
          const left = pos(today.getTime());
          const right = pos(end.getTime() + DAY);
          return (
            <div key={it._id} className="db-tl-row">
              <div className="db-tl-name" title={`${it.plateNo} ${it.carModel}`}><b>{it.plateNo || '-'}</b> {String(it.carModel || '').split(' ').slice(0, 2).join(' ')}</div>
              <div className="db-tl-track" style={{ background: gridBg }}>
                <div className="db-tl-bar" onClick={() => onPick?.(it)}
                  title={`${it.partyName} · 만기 ${end.getMonth() + 1}/${end.getDate()} (D-${it.dDay}) · ${option || '고객 선택 전'}`}
                  style={{ left: `${left}%`, width: `${Math.max(right - left, 0.6)}%`, background: CHOICE_COLOR[option] || '#d9dde6' }}>
                  {option || '미정'} · {it.partyName}
                </div>
                <div className="db-tl-grace" style={{ left: `${right}%`, width: `${pos(end.getTime() + 15 * DAY) - right}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const LEGEND = [['인수', CHOICE_COLOR.인수], ['반납', CHOICE_COLOR.반납], ['연장', CHOICE_COLOR.연장], ['미정', '#d9dde6']];

/** 만기 일정판 색 설명 */
export function TimelineLegend() {
  return (
    <div className="db-tl-legend">
      {LEGEND.map(([n, c]) => <span key={n}><i style={{ background: c }} />{n}</span>)}
      <span><i style={{ background: 'repeating-linear-gradient(45deg,#e3e7ef 0,#e3e7ef 3px,#fff 3px,#fff 6px)' }} />반납 유예 2주</span>
    </div>
  );
}
