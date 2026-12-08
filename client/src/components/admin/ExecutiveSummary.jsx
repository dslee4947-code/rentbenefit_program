import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import BasisDialog from './BasisDialog.jsx';
import { AlertTriangle, ChevronRight, TrendingUp, Car, CalendarClock, Users, Info, Wallet, AlertOctagon } from 'lucide-react';

const API_HOST = import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? '' : `http://${window.location.hostname}:5000`);

/** 1억 1,093만 원처럼 대표가 읽는 단위로 줄인다. 만 원 아래는 버린다. */
const krw = (n) => {
  const v = Math.round(Number(n || 0) / 10000); // 만 원 단위
  if (!v) return '0원';
  const eok = Math.floor(v / 10000);
  const man = v % 10000;
  return `${eok ? `${eok}억 ` : ''}${man ? `${man.toLocaleString()}만` : ''} 원`.replace('  ', ' ').trim();
};
// 이 컴퓨터(한국) 날짜로 적는다. 서버가 주는 시각은 UTC라 앞 10자만 자르면 한국 0~9시에 전날이 찍힌다.
const ymd = (d) => {
  if (!d) return '-';
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

const fetchExecutive = async () => {
  const res = await fetch(`${API_HOST}/api/dashboard/executive`);
  if (!res.ok) throw new Error('경영 요약을 불러오지 못했습니다.');
  return res.json();
};

const card = {
  background: 'var(--bg-surface)', border: '1px solid var(--border-color)', borderRadius: '12px',
  boxShadow: 'var(--shadow-premium)', padding: '1.2rem 1.3rem'
};

/** 숫자 카드. 숫자 하나에 비교 기준 한 줄을 꼭 붙인다(비교가 없으면 좋은지 나쁜지 알 수 없다). 누르면 근거 표가 뜬다. */
function Kpi({ icon, label, value, sub, onClick }) {
  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '0.45rem', cursor: onClick ? 'pointer' : 'default' }} onClick={onClick} title={onClick ? '눌러서 이 숫자가 나온 근거 보기' : undefined}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600 }}>
        <span>{label} {onClick && <span style={{ color: 'var(--primary)', fontSize: '0.75rem', marginLeft: '0.3rem' }}>근거 보기 ›</span>}</span> {icon}
      </div>
      <div style={{ fontSize: '1.7rem', fontWeight: 800, color: 'var(--text-bright)', lineHeight: 1.15 }}>{value}</div>
      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{sub}</div>
    </div>
  );
}

const fetchBasis = async (item) => {
  const res = await fetch(`${API_HOST}/api/dashboard/executive/basis?item=${item}`);
  const d = await res.json();
  if (!res.ok || !d.success) throw new Error(d.message || '근거를 불러오지 못했습니다.');
  return d.rows;
};

const VEHICLE_COLUMNS = [
  { h: '구분', get: (r) => (r.status === '계약중' ? '출고 대기' : r.status) },
  { h: '차량 코드', get: (r) => r.code },
  { h: '차종', get: (r) => r.carModel },
  { h: '차량번호', get: (r) => r.plateNo },
  { h: '계약사·계약자', get: (r) => r.party, wrap: true },
  { h: '출고일', get: (r) => (r.deliveryDate ? `${ymd(r.deliveryDate)}${r.newThisMonth ? ' (이번 달)' : ''}` : '') },
  { h: '월 렌트료 (차량 DB)', get: (r) => r.monthlyFee, money: true, strong: true }
];
const ROUND_COLUMNS = [
  { h: '출금일', get: (r) => ymd(r.dueDate) },
  { h: '계약자', get: (r) => r.party, wrap: true },
  { h: '계약번호', get: (r) => r.contractNo },
  { h: '차량', get: (r) => `${r.carModel} ${r.plateNo}`.trim() },
  { h: '회차', get: (r) => r.no, num: true },
  { h: '청구액', get: (r) => r.total, money: true },
  { h: '상태', get: (r) => r.status || '-' },
  { h: '입금액', get: (r) => r.paid, money: true },
  { h: '입금일', get: (r) => (r.paidAt ? ymd(r.paidAt) : '') }
];

/** 카드별 근거 표 설정. rows는 서버(/executive/basis)에서, 만기만 요약에 이미 있는 목록을 쓴다. */
const basisSpec = (item, data, rows, go) => {
  const { fleet, collections, expiring, funnel } = data;
  const isRunning = (r) => r.operating;
  switch (item) {
    case 'rent': return {
      title: '월 렌트 매출', rows, columns: VEHICLE_COLUMNS,
      formula: '렌트차량 DB에서 상태가 장기렌트·단기렌트·사고대차인 차의 "월 렌트료"를 모두 더한 값입니다. 출고 대기(계약중) 차는 아직 매출이 아니라 넣지 않습니다.',
      amount: (r) => r.monthlyFee, counted: isRunning, groupBy: (r) => (r.status === '계약중' ? '출고 대기' : r.status),
      excludedNote: '출고 대기(계약중)라 아직 매출에 넣지 않은 차',
      warn: (r) => r.operating && !r.monthlyFee,
      note: '빨간 줄은 운용 중인데 차량 DB에 월 렌트료가 비어 있는 차입니다. 렌트차량 화면에서 월 렌트료를 넣으면 매출에 더해집니다.',
      expected: fleet.operatingMonthlyRent, expectedLabel: krw(fleet.operatingMonthlyRent), goLabel: '렌트차량 화면으로', onGo: () => go('vehicles')
    };
    case 'fleet': return {
      title: '운용 차량', rows, columns: VEHICLE_COLUMNS, unit: '대', rowsLabel: '운용 차량',
      formula: '렌트차량 DB에서 상태가 장기렌트·단기렌트·사고대차인 차의 대수입니다. 출고 대기(계약중) 차는 따로 셉니다.',
      counted: isRunning, groupBy: (r) => (r.status === '계약중' ? '출고 대기' : r.status),
      excludedNote: '출고 대기(계약중) 차',
      expected: fleet.operatingCount, expectedLabel: `${fleet.operatingCount}대`, goLabel: '렌트차량 화면으로', onGo: () => go('vehicles')
    };
    case 'collect': return {
      title: '이번 달 받을 렌트료', rows, columns: ROUND_COLUMNS, rowsLabel: '이번 달 회차',
      formula: '청구 회차표에서 출금일이 이번 달인 회차의 청구액(렌트료 + 전월 미결제·이자·과태료 등 그 회차 청구 합계)을 모두 더한 값입니다.',
      amount: (r) => r.total,
      groupBy: (r) => (!r.due ? '출금일 전' : r.status === '입금완료' ? '출금일 지남 · 입금 완료' : '출금일 지남 · 입금 기록 없음'),
      warn: (r) => r.due && r.status !== '입금완료',
      note: `빨간 줄은 출금일이 지났는데 입금 완료 기록이 없는 회차입니다. 입금 기록은 ${ymd(collections.lastPaidAt)}까지 들어와 있습니다(갑지 최신화나 입금 입력 후 반영).`,
      expected: collections.thisMonth.billed, expectedLabel: krw(collections.thisMonth.billed), goLabel: '청구·정산 화면으로', onGo: () => go('billing')
    };
    case 'unpaid': return {
      title: '미납', rows, columns: [...ROUND_COLUMNS.slice(0, 6), { h: '못 받은 금액', get: (r) => r.unpaid, money: true, strong: true }, { h: '구분', get: (r) => r.kind }],
      formula: '청구 회차표에서 출금일이 어제까지인데 입금 완료가 아닌 회차 중, 사람이 "미납"으로 처리한 회차의 (청구액 − 들어온 금액)을 더한 값입니다.',
      amount: (r) => r.unpaid, counted: (r) => r.kind === '미납', groupBy: (r) => r.kind,
      excludedNote: '미납으로 처리하지 않은 회차(확인 필요: 기록 기준일 전인데 입금 기록 없음 / 기록 대기: 기록 기준일 뒤라 아직 모름)',
      expected: collections.unpaid.amount, expectedLabel: collections.unpaid.count ? krw(collections.unpaid.amount) : '없음', goLabel: '청구·정산 화면으로', onGo: () => go('billing')
    };
    case 'sales': return {
      title: '이번 달 영업', rows, unit: '건', rowsLabel: '이번 달 계약',
      columns: [
        { h: '구분', get: (r) => r.type }, { h: '날짜', get: (r) => ymd(r.date) }, { h: '고객', get: (r) => r.party, wrap: true },
        { h: '내용', get: (r) => r.detail, wrap: true }, { h: '상태', get: (r) => r.status }, { h: '월 렌트료', get: (r) => r.amount, money: true }
      ],
      formula: '이번 달 1일부터 지금까지 등록된 문의·견적과, 계약일이 이번 달인 계약(임시저장 제외)입니다. 카드의 계약 건수는 계약 줄만 셉니다.',
      counted: (r) => r.type === '계약', groupBy: (r) => r.type, excludedNote: '문의·견적 줄(계약 건수에는 넣지 않음)',
      expected: funnel.thisMonth.contracts, expectedLabel: `계약 ${funnel.thisMonth.contracts}건`, goLabel: '견적 화면으로', onGo: () => go('quote-input')
    };
    case 'expiring': return {
      title: '90일 내 만기', rows: expiring.items,
      columns: [
        { h: '남은 날', get: (r) => `D-${r.dDay}` }, { h: '종료일', get: (r) => ymd(r.endDate) }, { h: '계약자', get: (r) => r.partyName, wrap: true },
        { h: '계약번호', get: (r) => r.contractNo }, { h: '차량', get: (r) => `${r.carModel} ${r.plateNo}`.trim() }, { h: '월 렌트료', get: (r) => r.monthlyFee, money: true, strong: true }
      ],
      formula: '진행중 계약 중 종료일이 오늘부터 90일 안에 있는 계약입니다. 금액은 그 계약들의 월 렌트료 합계(차량 DB 월 렌트료, 없으면 계약서 월 렌트료)입니다.',
      amount: (r) => r.monthlyFee || 0, groupBy: (r) => `${new Date(r.endDate).getMonth() + 1}월 만기`, rowsLabel: '만기 계약',
      expected: expiring.monthlyRent, expectedLabel: `월 ${krw(expiring.monthlyRent)}`, goLabel: '계약 화면으로', onGo: () => go('contract-register')
    };
    case 'streaks': return {
      title: '입금 기록이 끊긴 계약', rows, rowsLabel: '끊긴 회차',
      columns: [
        { h: '계약자', get: (r) => r.party, wrap: true },
        { h: '계약번호', get: (r) => r.contractNo },
        { h: '차량', get: (r) => `${r.carModel} ${r.plateNo}`.trim() },
        { h: '끊긴 시작(출금일)', get: (r) => ymd(r.since), strong: true },
        { h: '회차', get: (r) => r.no, num: true },
        { h: '출금일', get: (r) => ymd(r.dueDate) },
        { h: '상태', get: (r) => r.status },
        { h: '청구액', get: (r) => r.total, money: true },
        { h: '못 받은 금액', get: (r) => r.unpaid, money: true, strong: true },
        { h: '회차표 마지막 입금', get: (r) => r.lastPaidRound, wrap: true },
        { h: '원장 마지막 렌트료 입금', get: (r) => r.ledgerLast },
        { h: '원장 입금(끊긴 뒤)', get: (r) => r.ledgerAfter, wrap: true },
        { h: '판단', get: (r) => r.verdict, strong: true },
        { h: '설명', get: (r) => r.verdictText, wrap: true }
      ],
      formula: `청구 회차표에서 출금일이 지났는데 입금완료가 아닌 회차가 가장 최근 회차부터 두 회차 이상 이어진 계약입니다(입금 기록이 들어와 있는 ${ymd(collections.lastPaidAt)}까지 출금분만). 계약마다 회차표에서 마지막으로 입금완료된 회차와, 차량 손익 원장(갑지)의 렌트료 입금을 함께 놓았습니다. 원장에도 입금이 없으면 '미납 의심', 원장에는 있으면 '반영 누락 의심'입니다.`,
      amount: (r) => r.unpaid, counted: (r) => r.counted !== false,
      excludedNote: '다음 회차 청구액에 이미 들어 있는 앞 회차 미납(두 번 세지 않음)',
      groupBy: (r) => `${r.party} · ${r.contractNo} — ${ymd(r.since)}부터 ${r.months}회차 · ${r.verdict}`,
      warn: (r) => r.verdict === '미납 의심',
      note: "'못 받은 금액'은 회차표의 (청구액 − 들어온 금액)입니다. 앞 회차 미납이 다음 회차 청구액에 넘어가 있으면 마지막 회차만 더합니다(흐린 줄). 빨간 줄은 원장에도 입금이 없는 계약입니다. 구분별 합계의 계약 줄 금액이 대시보드 카드 금액과 같습니다.",
      goLabel: '청구서 보관함으로', onGo: () => go('invoice-archive')
    };
    default: return null;
  }
};

/** 근거 창: 서버에서 줄을 받아 표로 띄운다. */
function ExecBasis({ item, data, onClose, go }) {
  const { data: rows, isError } = useQuery({
    queryKey: ['dashboard-executive-basis', item],
    queryFn: () => fetchBasis(item),
    enabled: item !== 'expiring',
    staleTime: 30 * 1000
  });
  const spec = basisSpec(item, data, item === 'expiring' ? data.expiring.items : (rows ?? null), go);
  if (isError) spec.note = '근거를 불러오지 못했습니다. 잠시 뒤 다시 눌러 주세요.';
  return <BasisDialog spec={spec} onClose={onClose} />;
}

const pct = (r) => (r === null || r === undefined ? '-' : `${Math.round(r * 100)}%`);
const rateColor = (r) => (r === null || r === undefined ? 'var(--text-muted)' : r >= 1 ? '#15803d' : r >= 0.7 ? '#b45309' : '#b91c1c');

/**
 * 단기렌트 차가 매달 목표만큼 벌어 오는지.
 * 월 목표 = 견적서로 3년·인수가 30%·정비 포함 계약을 잡았을 때의 월 렌트료(이만큼 벌고 3년 뒤 차량가 30%에 팔면 회수).
 * 지금까지 덜 번 금액이 큰 차부터 놓는다.
 */
function ShortTermTargets({ st, onOpen }) {
  const lm = st.lastMonth;
  const lmRate = lm.target ? lm.actual / lm.target : null;
  const cumRate = st.cumTarget ? st.cumActual / st.cumTarget : null;
  const month = lm.month ? `${Number(lm.month.slice(5))}월` : '지난달';
  return (
    <div style={{ ...card }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem', gap: '0.5rem', flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 800, color: 'var(--text-bright)' }}>단기렌트 월 목표 달성 ({st.count}대)</span>
        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          월 목표 = 견적서 3년 · 인수가 30% · 정비 포함 월 렌트료 · 실제는 원장 고객입금
        </span>
      </div>
      <div style={{ display: 'flex', gap: '1.6rem', flexWrap: 'wrap', marginBottom: '0.7rem', fontSize: '0.88rem' }}>
        <span>월 목표 합계 <b>{krw(st.monthlyTarget)}</b></span>
        <span>{month} <b style={{ color: rateColor(lmRate) }}>{krw(lm.actual)} / {krw(lm.target)} ({pct(lmRate)})</b> · 못 미친 차 {lm.belowCount}대</span>
        <span>이번 달 오늘까지 {krw(st.thisMonth.actual)} / {krw(st.thisMonth.target)}</span>
        <span>시작 후 누적 <b style={{ color: rateColor(cumRate) }}>{pct(cumRate)}</b> ({krw(st.cumActual - st.cumTarget)})</span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
          <thead>
            <tr style={{ color: 'var(--text-muted)', textAlign: 'left', fontSize: '0.76rem' }}>
              <th style={{ padding: '0.4rem' }}>차량</th>
              <th style={{ padding: '0.4rem', textAlign: 'right' }}>월 목표</th>
              <th style={{ padding: '0.4rem', textAlign: 'right' }}>{month}</th>
              <th style={{ padding: '0.4rem', textAlign: 'right' }}>최근 3개월 평균</th>
              <th style={{ padding: '0.4rem', textAlign: 'right' }}>목표 채운 달</th>
              <th style={{ padding: '0.4rem', textAlign: 'right' }}>누적 목표 대비</th>
            </tr>
          </thead>
          <tbody>
            {st.rows.map((r) => (
              <tr key={r.ledgerId} onClick={onOpen} style={{ borderTop: '1px solid var(--border-color)', cursor: 'pointer' }}>
                <td style={{ padding: '0.45rem' }}>
                  <span style={{ fontWeight: 600 }}>{r.carModel}</span>{' '}
                  <span style={{ color: 'var(--text-muted)' }}>{r.plateNo || r.ledgerNo}</span>
                  {r.startSource === 'afterLongTerm' && <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}> · 장기렌트 후 {ymd(r.startDate).slice(0, 7)}부터</span>}
                </td>
                {r.reason ? (
                  <td colSpan={5} style={{ padding: '0.45rem', color: '#b45309' }}>{r.reason}</td>
                ) : (
                  <>
                    <td style={{ padding: '0.45rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {krw(r.monthlyTarget)}{r.targetSource === 'manual' ? ' *' : ''}
                      {r.ageYear && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{r.ageYear}년차 ×{r.ageFactor}</div>}
                    </td>
                    <td style={{ padding: '0.45rem', textAlign: 'right', whiteSpace: 'nowrap', color: rateColor(r.lastMonth?.rate), fontWeight: 700 }}>
                      {r.lastMonth ? `${krw(r.lastMonth.actual)} (${pct(r.lastMonth.rate)})` : '-'}
                    </td>
                    <td style={{ padding: '0.45rem', textAlign: 'right', whiteSpace: 'nowrap', color: rateColor(r.avg3Rate) }}>
                      {r.avg3 === null ? '-' : `${krw(r.avg3)} (${pct(r.avg3Rate)})`}
                    </td>
                    <td style={{ padding: '0.45rem', textAlign: 'right', whiteSpace: 'nowrap' }}>{r.metMonths} / {r.doneMonths}</td>
                    <td style={{ padding: '0.45rem', textAlign: 'right', whiteSpace: 'nowrap', color: r.gap < 0 ? '#b91c1c' : '#15803d' }}>
                      {r.gap < 0 ? '-' : '+'}{krw(Math.abs(r.gap))}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.5rem', lineHeight: 1.5 }}>
        월 목표는 차령에 따라 1년차 ×1.1 · 2년차 ×1.0 · 3년차 ×0.9 · 4년차 ×0.8 · 5년차 이후 ×0.7로 가감합니다(새 차일수록 더 받음, 3년 합계는 같음). 시작 달과 이번 달은 날짜만큼 나눠 목표를 잡습니다. * 표시는 원장에서 목표를 직접 정한 차입니다. 차마다 달별 내역은 손익 원장 해당 차의 '단기렌트 월 목표'에서 봅니다.
      </div>
    </div>
  );
}

/**
 * 대표용 경영 요약. 대시보드 맨 위에 관리자에게만 보인다.
 *
 * 돈이 잘 도나(월 렌트 매출) / 회사가 크고 있나(운용 대수·영업) / 챙길 게 있나(청구 누락·만기)를
 * 한 화면에서 답한다. 입금률·미납·차량 손익은 자료가 채워진 뒤 붙인다. 지금 보여 주면 틀린 숫자다.
 *
 * @param {object} props
 * @param {object} [props.gapData] 청구 누락 계약 (대시보드가 이미 불러 온 것을 그대로 받는다)
 * @param {(tab: string) => void} props.setActiveTab 해당 화면으로 이동
 */
function ExecutiveSummary({ gapData, setActiveTab, showToast }) {
  const queryClient = useQueryClient();
  // 만기 목록에서는 처리하지 않고 표시만 한다(대표님 2026-12-08: 안내가 먼저라, 안내했는지와 고객이 고른 안만 본다).
  // 실제 연장 반영·반납·인수 처리는 계약 화면에서 한다.
  const [marking, setMarking] = useState('');
  const [allExpiring, setAllExpiring] = useState(false); // 10건 넘으면 [모두 보기]로 나머지도 표시할 수 있게
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['dashboard-executive'] });
  const putMark = async (it, path, body, key) => {
    setMarking(key);
    try {
      const res = await fetch(`${API_HOST}/api/contracts/${it._id}/${path}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) { showToast?.(data.message || '표시하지 못했습니다.', 'error'); return; }
      showToast?.(data.message, 'success');
      await refresh();
    } catch {
      showToast?.('서버 통신 오류가 발생했습니다.', 'error');
    } finally {
      setMarking('');
    }
  };
  // 같은 안을 다시 누르면 지운다
  const markChoice = (it, option) => putMark(it, 'maturity-choice', { option: it.choice?.option === option ? null : option }, `${it._id}:${option}`);
  const markNotice = (it) => putMark(it, 'maturity-notice', { done: !it.notice }, `${it._id}:notice`);
  // 계약사를 누르면 견적서 > 계약 만기 처리로 가서 그 차를 불러온다(대표님 2026-11-23). 견적 화면이 열리며 읽고 지운다
  const openMaturityQuote = (it) => {
    try { sessionStorage.setItem('maturityPick', JSON.stringify({ contractId: it._id, plateNo: it.plateNo || '' })); } catch { /* 저장 못 하면 그냥 견적서만 연다 */ }
    setActiveTab('quote-input');
  };
  const [basis, setBasis] = useState(null); // 근거를 보고 있는 카드
  const { data, isLoading, isError } = useQuery({
    queryKey: ['dashboard-executive'],
    queryFn: fetchExecutive,
    staleTime: 60 * 1000
  });

  if (isLoading) return <div style={{ ...card, color: 'var(--text-muted)' }}>경영 요약을 불러오는 중입니다...</div>;
  if (isError || !data?.success) return <div style={{ ...card, color: '#b91c1c' }}>경영 요약을 불러오지 못했습니다.</div>;

  const { fleet, newDeliveries, funnel, expiring, collections, shortTermTargets: st } = data;
  const mmdd = (d) => (d ? `${new Date(d).getMonth() + 1}/${new Date(d).getDate()}` : '-');
  const recordedUntil = mmdd(collections.lastPaidAt);
  const today = new Date(data.asOf);
  const soon = expiring.items.filter((it) => it.dDay <= 30);

  // 챙길 일. 돈이 걸린 크기 순으로 놓는다. 누르면 그 일을 하는 화면으로 간다.
  const todos = [
    collections.unpaid.count > 0 && {
      tone: 'danger',
      text: `미납 ${collections.unpaid.count}회차 — ${krw(collections.unpaid.amount)}`,
      weight: collections.unpaid.amount,
      tab: 'billing'
    },
    collections.streakCount > 0 && {
      tone: 'warn',
      text: `두 달 이상 입금 기록이 끊긴 계약 ${collections.streakCount}건 — 미납인지 기록 누락인지 자금팀 확인`,
      // 기록 누락이 섞여 있어 금액 순위를 미납보다 앞세우지 않는다
      weight: 1,
      tab: 'invoice-archive'
    },
    gapData?.count > 0 && {
      tone: 'danger',
      text: `청구가 나가지 않는 계약 ${gapData.count}건 — 매달 ${krw(gapData.monthlyLoss)} 누락`,
      weight: gapData.monthlyLoss,
      tab: 'delivery-prep'
    },
    soon.length > 0 && {
      tone: 'warn',
      text: `30일 안에 끝나는 계약 ${soon.length}건 — 재계약·인수 연락 필요 (월 ${krw(soon.reduce((s, it) => s + it.monthlyFee, 0))})`,
      weight: soon.reduce((s, it) => s + it.monthlyFee, 0),
      tab: 'contract-register'
    },
    st?.lastMonth?.belowCount > 0 && {
      tone: 'warn',
      text: `지난달 월 목표에 못 미친 단기렌트 차 ${st.lastMonth.belowCount}대 — 목표 ${krw(st.lastMonth.target)} 중 ${krw(st.lastMonth.actual)} 벌어 옴`,
      weight: Math.max(0, st.lastMonth.target - st.lastMonth.actual),
      tab: 'ledgers'
    },
    funnel.pendingInquiries > 0 && {
      tone: 'info',
      text: `답하지 않은 문의 ${funnel.pendingInquiries}건`,
      weight: 0,
      tab: 'inquiries'
    }
  ].filter(Boolean).sort((a, b) => b.weight - a.weight);

  const toneColor = { danger: '#b91c1c', warn: '#b45309', info: '#0369a1' };
  const f = funnel.thisMonth;
  const fl = funnel.lastMonthFull;
  const fs = funnel.lastMonthSamePeriod;
  const conversion = (x) => (x.quotes ? `${Math.round((x.contracts / x.quotes) * 100)}%` : '-');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
      {/* 한 줄 요약 */}
      <div style={{ ...card, display: 'flex', gap: '1.2rem', flexWrap: 'wrap', alignItems: 'center', padding: '0.9rem 1.3rem' }}>
        <span style={{ fontWeight: 800, color: 'var(--text-bright)' }}>
          {ymd(data.asOf)} ({WEEKDAY[today.getDay()]})
        </span>
        <span style={{ color: todos.length ? '#b45309' : '#15803d', fontWeight: 700 }}>
          {todos.length ? `⚠ 챙길 일 ${todos.length}건` : '✓ 챙길 일 없음'}
        </span>
        <span style={{ color: 'var(--text-muted)' }}>운용 {fleet.operatingCount}대 · 월 렌트 {krw(fleet.operatingMonthlyRent)}</span>
        <span style={{ color: 'var(--text-muted)' }}>90일 내 만기 {expiring.count}건</span>
      </div>

      {/* 핵심 숫자 */}
      {/* 6개라 넓은 화면에서 3개씩 두 줄로 놓는다(5+1로 남지 않게) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(max(260px, 30%), 1fr))', gap: '1rem' }}>
        <Kpi
          icon={<TrendingUp size={18} style={{ color: 'var(--primary)' }} />}
          label="월 렌트 매출"
          value={krw(fleet.operatingMonthlyRent)}
          sub={<>
            운용 중인 차량의 월 렌트료 합계<br />
            이번 달 신규 출고 {newDeliveries.thisMonth.count}대 (+{krw(newDeliveries.thisMonth.monthlyRent)})
            · 지난달 같은 기간 {newDeliveries.lastMonthSamePeriod.count}대
          </>}
          onClick={() => setBasis('rent')}
        />
        <Kpi
          icon={<Car size={18} style={{ color: '#2563eb' }} />}
          label="운용 차량"
          value={`${fleet.operatingCount}대`}
          sub={<>
            장기 {fleet.longTerm.count} · 단기 {fleet.shortTerm.count}{fleet.accident.count ? ` · 사고대차 ${fleet.accident.count}` : ''}<br />
            출고 대기 {fleet.waiting.count}대 (월 {krw(fleet.waiting.monthlyRent)} 예정)
          </>}
          onClick={() => setBasis('fleet')}
        />
        <Kpi
          icon={<Wallet size={18} style={{ color: '#15803d' }} />}
          label="이번 달 받을 렌트료"
          value={krw(collections.thisMonth.billed)}
          sub={<>
            {collections.thisMonth.dueCount
              ? `출금일 지난 ${collections.thisMonth.dueCount}회차 중 ${collections.thisMonth.dueDoneCount}회차 입금 (${Math.round((collections.thisMonth.rate || 0) * 100)}%)`
              : '아직 출금일이 온 회차가 없습니다'}<br />
            입금 기록 기준일 {recordedUntil} · 그 뒤 입금은 갑지 최신화나 입금 입력 후 반영
          </>}
          onClick={() => setBasis('collect')}
        />
        <Kpi
          icon={<AlertOctagon size={18} style={{ color: '#b91c1c' }} />}
          label="미납"
          value={collections.unpaid.count ? krw(collections.unpaid.amount) : '없음'}
          sub={<>
            미납으로 처리한 회차 {collections.unpaid.count}건<br />
            입금 기록 없는 지난 회차 {collections.unconfirmed.count}건 ({krw(collections.unconfirmed.amount)}) — 확인 필요
          </>}
          onClick={() => setBasis('unpaid')}
        />
        <Kpi
          icon={<Users size={18} style={{ color: '#7c3aed' }} />}
          label="이번 달 영업"
          value={`계약 ${f.contracts}건`}
          sub={<>
            문의 {f.inquiries} → 견적 {f.quotes} → 계약 {f.contracts}<br />
            지난달 같은 기간 {fs.contracts}건 · 지난달 전체 견적 {fl.quotes} → 계약 {fl.contracts}
          </>}
          onClick={() => setBasis('sales')}
        />
        <Kpi
          icon={<CalendarClock size={18} style={{ color: '#b45309' }} />}
          label="90일 내 만기"
          value={`${expiring.count}건`}
          sub={expiring.count ? <>
            월 {krw(expiring.monthlyRent)} 규모 — 재계약하면 이어지는 매출<br />
            {Object.entries(expiring.byMonth).map(([m, n]) => `${Number(m.slice(5))}월 ${n}건`).join(' · ')}
          </> : '90일 안에 끝나는 계약이 없습니다'}
          onClick={() => setBasis('expiring')}
        />
      </div>

      {/* 챙길 일 */}
      <div style={{ ...card }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 800, marginBottom: '0.6rem', color: 'var(--text-bright)' }}>
          <AlertTriangle size={17} style={{ color: '#b45309' }} /> 챙길 일
        </div>
        {todos.length === 0 ? (
          <div style={{ color: '#15803d', fontSize: '0.9rem' }}>지금 확인할 위험 신호가 없습니다.</div>
        ) : todos.map((t) => (
          <div
            key={t.text}
            onClick={() => setActiveTab(t.tab)}
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', padding: '0.55rem 0.2rem', borderTop: '1px solid var(--border-color)', cursor: 'pointer', color: toneColor[t.tone], fontWeight: 600, fontSize: '0.9rem' }}
          >
            <span>· {t.text}</span>
            <ChevronRight size={15} />
          </div>
        ))}
      </div>

      {/* 단기렌트 월 목표 달성 */}
      {st && st.rows.length > 0 && <ShortTermTargets st={st} onOpen={() => setActiveTab('ledgers')} />}

      {/* 입금 기록이 끊긴 계약 */}
      {collections.streaks.length > 0 && (
        <div style={{ ...card }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 800, color: 'var(--text-bright)' }}>
              입금 기록이 끊긴 계약 ({collections.streakCount}건){' '}
              <button type="button" onClick={() => setBasis('streaks')} style={{ border: 'none', background: 'none', color: 'var(--primary)', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', padding: 0 }}>근거 보기 ›</button>
            </span>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              실제 미납이거나, 재계약 등으로 원장과 회차표가 연결되지 않은 경우입니다 · {recordedUntil}까지 기록 기준
            </span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
              <tbody>
                {collections.streaks.map((it) => (
                  <tr key={it.contractId} onClick={() => setBasis('streaks')} title="눌러서 근거 보기" style={{ borderTop: '1px solid var(--border-color)', cursor: 'pointer' }}>
                    <td style={{ padding: '0.45rem', fontWeight: 600 }}>{it.partyName}</td>
                    <td style={{ padding: '0.45rem', color: 'var(--text-muted)' }}>{it.contractNo} · {it.carModel} {it.plateNo}</td>
                    <td style={{ padding: '0.45rem', whiteSpace: 'nowrap', color: '#b45309', fontWeight: 700 }}>{ymd(it.sinceDueDate)} 출금분부터 {it.months}회차 연속</td>
                    <td style={{ padding: '0.45rem', whiteSpace: 'nowrap', textAlign: 'right' }}>{krw(it.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {collections.streakCount > collections.streaks.length && (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.4rem' }}>외 {collections.streakCount - collections.streaks.length}건</div>
            )}
          </div>
        </div>
      )}

      {/* 다가오는 만기 */}
      <div style={{ ...card }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
          <span style={{ fontWeight: 800, color: 'var(--text-bright)' }}>다가오는 만기 (90일)</span>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            가까운 순 · 안내 {expiring.items.filter((it) => it.notice).length}/{expiring.items.length}건 · 표시만 합니다(처리는 계약 화면에서) · 계약사를 누르면 만기 비교표
          </span>
        </div>
        {expiring.items.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>90일 안에 끝나는 계약이 없습니다.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
              <tbody>
                {expiring.items.slice(0, allExpiring ? undefined : 10).map((it) => (
                  <tr key={it._id} style={{ borderTop: '1px solid var(--border-color)' }}>
                    <td style={{ padding: '0.45rem', whiteSpace: 'nowrap', fontWeight: 700, color: it.dDay <= 30 ? '#b45309' : 'var(--text-muted)' }}>D-{it.dDay}</td>
                    <td style={{ padding: '0.45rem', fontWeight: 600 }}>
                      <button type="button" onClick={() => openMaturityQuote(it)} title="견적서 > 계약 만기 처리에서 이 차로 비교표를 만듭니다"
                        style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontWeight: 700, color: 'var(--primary)', textDecoration: 'underline', textUnderlineOffset: '3px', textAlign: 'left', fontSize: 'inherit' }}>
                        {it.partyName}
                      </button>
                    </td>
                    <td style={{ padding: '0.45rem', color: 'var(--text-muted)' }}>{it.carModel} {it.plateNo}</td>
                    <td style={{ padding: '0.45rem', whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>{ymd(it.endDate)}</td>
                    <td style={{ padding: '0.45rem', whiteSpace: 'nowrap', textAlign: 'right' }}>{it.monthlyFee ? `월 ${krw(it.monthlyFee)}` : '-'}</td>
                    <td style={{ padding: '0.45rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {/* 안내했는지: 누르면 표시·해제. 인수 안내 메일을 보내면 저절로 표시된다 */}
                      <button
                        type="button"
                        disabled={marking === `${it._id}:notice`}
                        onClick={() => markNotice(it)}
                        title={it.notice ? `${ymd(it.notice.at)} ${it.notice.by || ''} · ${it.notice.via || ''} (다시 누르면 지웁니다)` : '고객에게 만기 안내를 했으면 누르세요'}
                        style={{ border: `1px solid ${it.notice ? '#2563eb' : '#9ca3af'}`, color: it.notice ? '#fff' : '#6b7280', background: it.notice ? '#2563eb' : '#fff', borderRadius: '6px', padding: '0.2rem 0.55rem', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', marginRight: '0.5rem' }}
                      >
                        {it.notice ? `안내함 ${mmdd(it.notice.at)}` : '안내 전'}
                      </button>
                      {/* 고객이 고른 안: 연장·반납·인수 중 하나만 표시. 같은 것을 다시 누르면 지운다 */}
                      {[['연장', '#16a34a'], ['반납', '#b45309'], ['인수', '#7c3aed']].map(([opt, color]) => {
                        const on = it.choice?.option === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={marking === `${it._id}:${opt}`}
                            onClick={() => markChoice(it, opt)}
                            title={on ? `${it.choice.label || opt}${it.choice.decidedAt ? ` · ${ymd(it.choice.decidedAt)}` : ''} (다시 누르면 지웁니다)` : `${opt}(으)로 표시`}
                            style={{ marginLeft: '0.25rem', border: `1px solid ${color}`, color: on ? '#fff' : color, background: on ? color : '#fff', borderRadius: '6px', padding: '0.2rem 0.55rem', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', opacity: it.choice && !on ? 0.45 : 1 }}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {expiring.items.length > 10 && (
              <button type="button" onClick={() => setAllExpiring((v) => !v)}
                style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontSize: '0.78rem', color: 'var(--primary)', marginTop: '0.4rem' }}>
                {allExpiring ? '10건만 보기' : `외 ${expiring.items.length - 10}건 모두 보기`}
              </button>
            )}
          </div>
        )}
      </div>

      {basis && <ExecBasis item={basis} data={data} onClose={() => setBasis(null)} go={setActiveTab} />}


      {/* 부서별 오늘 한 일 (활동 기록) */}
      <div style={{ ...card }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
          <span style={{ fontWeight: 800, color: 'var(--text-bright)' }}>부서별 오늘 한 일</span>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>프로그램에서 처리한 일만 셉니다 · 18:30 일일 보고와 같은 집계</span>
        </div>
        {(data.activityToday || []).length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>오늘 프로그램에서 처리한 일이 아직 없습니다.</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.6rem' }}>
            {data.activityToday.map((d) => (
              <div key={d.dept} style={{ background: 'var(--bg-main)', borderRadius: '8px', padding: '0.6rem 0.8rem' }}>
                <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '0.2rem' }}>{d.dept}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.6 }}>
                  {d.actions.map((a) => `${a.action} ${a.count}건`).join(' · ')}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'flex-start', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
        <Info size={14} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
        입금은 자금팀 원장(정산 리스트)에서 옮긴 기록과 프로그램의 입금 입력을 합친 것입니다({recordedUntil}까지). 차량별 손익은 재계약 구간을 합쳐 계산하도록 고친 뒤 추가됩니다.
      </div>
    </div>
  );
}

export default ExecutiveSummary;
