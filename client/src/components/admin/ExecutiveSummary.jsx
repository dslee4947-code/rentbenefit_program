import { useState } from 'react';
import './dashboard.css';
import { BillingLine, DeliveryBars, Donut, CarFamilies, MaturityTimeline, TimelineLegend } from './DashboardCharts.jsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import BasisDialog from './BasisDialog.jsx';
import { ChevronRight, TrendingUp, Car, CalendarClock, Info, Wallet, AlertOctagon } from 'lucide-react';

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
  background: '#fff', border: '1px solid #eef0f5', borderRadius: '16px',
  boxShadow: '0 2px 10px rgba(31, 42, 68, .04)', padding: '20px'
};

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
        { h: '계약번호', get: (r) => r.contractNo }, { h: '차량', get: (r) => (r.cars?.length ? r.cars : [r]).map((c) => `${c.carModel} ${c.plateNo}`.trim()).join(', '), wrap: true }, { h: '월 렌트료', get: (r) => r.monthlyFee, money: true, strong: true }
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
function ExecutiveSummary({ gapData, setActiveTab, showToast, notifications = [], canOpenBilling = false }) {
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

  // 앞으로 7일 일정: 종류와 날짜가 같은 일정은 한 줄로 묶는다(청구서발송은 같은 날 수십 건)
  const scheduleGroups = (() => {
    const map = new Map();
    for (const it of notifications || []) {
      const key = `${ymd(it.dueDate)}|${it.type}`;
      if (!map.has(key)) map.set(key, { key, date: it.dueDate, dDay: Math.max(0, Number(it.dDay) || 0), type: it.type, items: [] });
      map.get(key).items.push(it);
    }
    return [...map.values()].sort((a, b) => a.dDay - b.dDay || a.type.localeCompare(b.type, 'ko')).slice(0, 6);
  })();
  const whoOf = (it) => it.targetContract?.customer?.name || it.targetVehicle?.plateNo || '';
  const trends = data.trends;
  const billedDelta = collections.lastMonth.billed ? ((collections.thisMonth.billed - collections.lastMonth.billed) / collections.lastMonth.billed) * 100 : null;
  const choiceColor = { 연장: '#16a34a', 반납: '#b45309', 인수: '#7c3aed' };
  const kpis = [
    {
      icon: <Car size={21} />, label: '운용 차량', value: `${fleet.operatingCount}대`, basis: 'fleet',
      sub: <>장기 {fleet.longTerm.count} · 단기 {fleet.shortTerm.count}{fleet.accident.count ? ` · 사고대차 ${fleet.accident.count}` : ''} · 출고 대기 {fleet.waiting.count}</>
    },
    {
      icon: <TrendingUp size={21} />, label: '월 렌트 매출', value: krw(fleet.operatingMonthlyRent), basis: 'rent',
      sub: <>이번 달 신규 출고 {newDeliveries.thisMonth.count}대 (+{krw(newDeliveries.thisMonth.monthlyRent)}) · 지난달 같은 기간 {newDeliveries.lastMonthSamePeriod.count}대</>
    },
    {
      icon: <Wallet size={21} />, label: '이번 달 받을 렌트료', value: krw(collections.thisMonth.billed), basis: 'collect',
      sub: <>
        {billedDelta !== null && <span className={`db-delta ${billedDelta >= 0 ? 'up' : 'down'}`}>{billedDelta >= 0 ? '↑' : '↓'} {Math.abs(billedDelta).toFixed(1)}%</span>}
        지난달 대비 · {collections.thisMonth.dueCount ? `출금일 지난 ${collections.thisMonth.dueCount}회차 중 ${collections.thisMonth.dueDoneCount} 입금` : '아직 출금일 온 회차 없음'}
      </>
    },
    {
      icon: <AlertOctagon size={21} />, label: '미납', value: collections.unpaid.count ? krw(collections.unpaid.amount) : '없음', basis: 'unpaid',
      sub: <>미납 처리한 회차 {collections.unpaid.count}건 · 입금 기록 없는 지난 회차 {collections.unconfirmed.count}건</>
    }
  ];

  return (
    <div className="db">
      {/* 머리줄 */}
      <div className="db-head db-full">
        <span className="db-mut" style={{ fontSize: 13 }}>{ymd(data.asOf)} ({WEEKDAY[today.getDay()]}) · 입금 기록 기준일 {recordedUntil}</span>
        <span className="db-status" style={{ marginLeft: 'auto', background: todos.length ? '#fdeeee' : '#e7f6ee', color: todos.length ? '#e5484d' : '#2f9e6b' }}>
          {todos.length ? `챙길 일 ${todos.length}건` : '챙길 일 없음'}
        </span>
      </div>

      {/* 핵심 숫자 네 개. 누르면 근거 표 */}
      <div className="db-kpis db-full">
        {kpis.map((k) => (
          <div key={k.label} className="db-card db-kpi click" onClick={() => setBasis(k.basis)} title="눌러서 이 숫자가 나온 근거 보기">
            <div className="ic">{k.icon}</div>
            <div style={{ minWidth: 0 }}>
              <div className="lb">{k.label}</div>
              <div className="v">{k.value}</div>
              <div className="s">{k.sub}</div>
            </div>
          </div>
        ))}
      </div>

      {/* 왼쪽 넓은 칸 */}
      <div className="db-col">
        <div className="db-row2">
          <div className="db-card">
            <div className="db-ch"><h3>월별 청구액</h3><span className="db-chip">{trends?.year || today.getFullYear()}년 · 회차표 출금일 기준</span></div>
            <BillingLine rows={trends?.billingByMonth} />
          </div>
          <div className="db-card click" onClick={() => setBasis('fleet')} title="눌러서 차량 목록 보기">
            <div className="db-ch"><h3>차량 현황</h3><span className="db-chip">오늘</span></div>
            <Donut label="운용·대기 차량" parts={[
              ['장기렌트', fleet.longTerm.count, '#1f2a44'],
              ['단기렌트', fleet.shortTerm.count, '#e5484d'],
              ...(fleet.accident.count ? [['사고대차', fleet.accident.count, '#f0a35e']] : []),
              ['출고 대기', fleet.waiting.count, '#cfd6e4']
            ]} />
          </div>
        </div>

        <div className="db-row2">
          <div className="db-card">
            <div className="db-ch"><h3>월별 신규 출고</h3><span className="db-chip">{trends?.year || today.getFullYear()}년 · 차량 출고일 기준</span></div>
            <DeliveryBars rows={trends?.deliveriesByMonth} />
          </div>
          <div className="db-card">
            <div className="db-ch"><h3>챙길 일</h3><span className="db-mut">돈이 걸린 순</span></div>
            {todos.length === 0 ? (
              <div style={{ color: '#2f9e6b', fontSize: 13 }}>지금 확인할 위험 신호가 없습니다.</div>
            ) : todos.map((t) => (
              <div key={t.text} className="db-todo" onClick={() => setActiveTab(t.tab)} style={{ color: toneColor[t.tone] }}>
                <div className="ti">!</div>
                <div className="tx">{t.text}</div>
                <ChevronRight size={15} color="#8a93a7" />
              </div>
            ))}
          </div>
        </div>

        {/* 다가오는 만기 */}
        <div className="db-card">
          <div className="db-ch">
            <h3>다가오는 만기 <span className="db-mut" style={{ fontWeight: 500 }}>90일 · {expiring.count}건 · 월 {krw(expiring.monthlyRent)}</span></h3>
            <span className="db-mut">안내 {expiring.items.filter((it) => it.notice).length}/{expiring.items.length}건 · 고객을 누르면 만기 비교표 · <button type="button" className="db-link" onClick={() => setBasis('expiring')}>근거 보기 ›</button></span>
          </div>
          {expiring.items.length === 0 ? (
            <div className="db-mut" style={{ fontSize: 13 }}>90일 안에 끝나는 계약이 없습니다.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="db-table">
                <thead>
                  <tr><th>남은 날</th><th>고객</th><th>차량</th><th>만기일</th><th style={{ textAlign: 'right' }}>월 렌트료</th><th style={{ textAlign: 'right' }}>안내 · 고객 선택</th></tr>
                </thead>
                <tbody>
                  {expiring.items.slice(0, allExpiring ? undefined : 10).map((it) => (
                    <tr key={it._id}>
                      <td style={{ fontWeight: 800, whiteSpace: 'nowrap', color: it.dDay <= 7 ? '#e5484d' : it.dDay <= 30 ? '#b45309' : '#8a93a7' }}>D-{it.dDay}</td>
                      <td><button type="button" className="db-party" onClick={() => openMaturityQuote(it)} title="견적서 > 계약 만기 처리에서 이 차로 비교표를 만듭니다">{it.partyName}</button></td>
                      <td>
                        {/* 한 계약에 차가 여러 대면 모두 보인다. 차종이 같으면 한 번만 적고 번호판을 나란히 */}
                        {[...new Set((it.cars?.length ? it.cars : [it]).map((c) => c.carModel))].join(' · ')}
                        {(it.cars?.length ? it.cars : [it]).filter((c) => c.plateNo).map((c) => <span key={c.plateNo} className="db-plate">{c.plateNo}</span>)}
                        {it.cars?.length > 1 && <span className="db-mut" style={{ marginLeft: 4 }}>{it.cars.length}대</span>}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{ymd(it.endDate).replace(/-/g, '.')}</td>
                      <td className="num">{it.monthlyFee ? krw(it.monthlyFee) : '-'}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {/* 안내했는지: 누르면 표시·해제. 인수 안내 메일을 보내면 저절로 표시된다 */}
                        <button type="button" className="db-pill" disabled={marking === `${it._id}:notice`} onClick={() => markNotice(it)}
                          title={it.notice ? `${ymd(it.notice.at)} ${it.notice.by || ''} · ${it.notice.via || ''} (다시 누르면 지웁니다)` : '고객에게 만기 안내를 했으면 누르세요'}
                          style={{ borderColor: it.notice ? '#1f2a44' : '#cfd6e4', background: it.notice ? '#1f2a44' : '#fff', color: it.notice ? '#fff' : '#8a93a7', marginRight: 6 }}>
                          {it.notice ? `안내함 ${mmdd(it.notice.at)}` : '안내 전'}
                        </button>
                        {/* 고객이 고른 안: 하나만. 같은 것을 다시 누르면 지운다 */}
                        {['연장', '반납', '인수'].map((opt) => {
                          const on = it.choice?.option === opt;
                          const color = choiceColor[opt];
                          return (
                            <button key={opt} type="button" className="db-pill" disabled={marking === `${it._id}:${opt}`} onClick={() => markChoice(it, opt)}
                              title={on ? `${it.choice.label || opt}${it.choice.decidedAt ? ` · ${ymd(it.choice.decidedAt)}` : ''} (다시 누르면 지웁니다)` : `${opt}(으)로 표시`}
                              style={{ borderColor: color, color: on ? '#fff' : color, background: on ? color : '#fff', opacity: it.choice && !on ? 0.4 : 1 }}>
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
                <button type="button" className="db-link" style={{ marginTop: 8 }} onClick={() => setAllExpiring((v) => !v)}>
                  {allExpiring ? '10건만 보기' : `외 ${expiring.items.length - 10}건 모두 보기`}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 오른쪽 좁은 칸 */}
      <div className="db-col">
        <div className="db-card">
          <div className="db-ch"><h3>이번 달 영업</h3><button type="button" className="db-link" onClick={() => setBasis('sales')}>근거 보기 ›</button></div>
          <div className="db-funnel">
            {[['문의', f.inquiries, fs.inquiries], ['견적', f.quotes, fs.quotes], ['계약', f.contracts, fs.contracts]].map(([name, v, last]) => (
              <div key={name} className="db-fu"><span>{name}</span><b>{v}<small className="db-mut" style={{ fontWeight: 500 }}> / 지난달 같은 기간 {last}</small></b></div>
            ))}
            <div className="db-mut" style={{ padding: '0 4px' }}>지난달 전체 견적 {fl.quotes} → 계약 {fl.contracts} (전환 {conversion(fl)})</div>
            {funnel.pendingInquiries > 0 && (
              <button type="button" className="db-btn-red" onClick={() => setActiveTab('inquiries')}>답하지 않은 문의 {funnel.pendingInquiries}건 보기</button>
            )}
          </div>
        </div>

        <div className="db-card">
          <div className="db-ch"><h3>장기렌트 차종</h3><span className="db-mut">{fleet.longTerm.count}대</span></div>
          <CarFamilies rows={trends?.carFamilies} />
        </div>

        <div className="db-card">
          <div className="db-ch"><h3>다가오는 일정</h3><span className="db-mut">7일</span></div>
          {scheduleGroups.length === 0 ? (
            <div className="db-mut" style={{ fontSize: 13 }}>7일 안에 잡힌 일정이 없습니다.</div>
          ) : scheduleGroups.map((g) => (
            <div key={g.key} className="db-act" onClick={() => setActiveTab(g.type === '청구서발송' && canOpenBilling ? 'billing' : 'calendar')}>
              <div className="ic">{g.type === '청구서발송' ? <Wallet size={15} /> : <CalendarClock size={15} />}</div>
              <div style={{ minWidth: 0 }}>
                <b>{g.type} {g.items.length}건</b> <span className="db-mut">{g.dDay === 0 ? '오늘' : `D-${g.dDay}`}</span>
                <div className="db-mut">
                  {mmdd(g.date)} · {g.items.slice(0, 2).map(whoOf).filter(Boolean).join(', ')}{g.items.length > 2 ? ` 외 ${g.items.length - 2}` : ''}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 만기 일정판 */}
      {expiring.items.length > 0 && (
        <div className="db-card db-full">
          <div className="db-ch">
            <h3>만기 일정판</h3>
            <TimelineLegend />
          </div>
          <MaturityTimeline items={expiring.items} asOf={data.asOf} onPick={openMaturityQuote} />
        </div>
      )}

      {/* 입금 기록이 끊긴 계약 */}
      {collections.streaks.length > 0 && (
        <div className="db-card db-full">
          <div className="db-ch">
            <h3>입금 기록이 끊긴 계약 ({collections.streakCount}건) <button type="button" className="db-link" onClick={() => setBasis('streaks')}>근거 보기 ›</button></h3>
            <span className="db-mut">실제 미납이거나, 재계약 등으로 원장과 회차표가 연결되지 않은 경우입니다 · {recordedUntil}까지 기록 기준</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="db-table">
              <tbody>
                {collections.streaks.map((it) => (
                  <tr key={it.contractId} onClick={() => setBasis('streaks')} title="눌러서 근거 보기" style={{ cursor: 'pointer' }}>
                    <td style={{ fontWeight: 700 }}>{it.partyName}</td>
                    <td className="db-mut">{it.contractNo} · {it.carModel} {it.plateNo}</td>
                    <td style={{ whiteSpace: 'nowrap', color: '#b45309', fontWeight: 700 }}>{ymd(it.sinceDueDate)} 출금분부터 {it.months}회차 연속</td>
                    <td className="num">{krw(it.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {collections.streakCount > collections.streaks.length && (
              <div className="db-mut" style={{ marginTop: 6 }}>외 {collections.streakCount - collections.streaks.length}건</div>
            )}
          </div>
        </div>
      )}

      {/* 단기렌트 월 목표 달성 */}
      {st && st.rows.length > 0 && <div className="db-full"><ShortTermTargets st={st} onOpen={() => setActiveTab('ledgers')} /></div>}

      {/* 부서별 오늘 한 일 (활동 기록) */}
      <div className="db-card db-full">
        <div className="db-ch"><h3>부서별 오늘 한 일</h3><span className="db-mut">프로그램에서 처리한 일만 셉니다 · 18:30 일일 보고와 같은 집계</span></div>
        {(data.activityToday || []).length === 0 ? (
          <div className="db-mut" style={{ fontSize: 13 }}>오늘 프로그램에서 처리한 일이 아직 없습니다.</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            {data.activityToday.map((d) => (
              <div key={d.dept} style={{ background: '#f6f8fc', borderRadius: 10, padding: '10px 13px' }}>
                <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 3 }}>{d.dept}</div>
                <div className="db-mut" style={{ lineHeight: 1.6 }}>{d.actions.map((a) => `${a.action} ${a.count}건`).join(' · ')}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="db-full db-mut" style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
        <Info size={14} style={{ flexShrink: 0, marginTop: 1 }} />
        입금은 자금팀 원장(정산 리스트)에서 옮긴 기록과 프로그램의 입금 입력을 합친 것입니다({recordedUntil}까지). 월별 청구액은 회차표 청구 합계(범칙금·이자 포함)입니다.
      </div>

      {basis && <ExecBasis item={basis} data={data} onClose={() => setBasis(null)} go={setActiveTab} />}
    </div>
  );
}

export default ExecutiveSummary;
