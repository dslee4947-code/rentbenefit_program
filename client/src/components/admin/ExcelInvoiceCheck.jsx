import { useState, useEffect, useCallback, Fragment } from 'react';
import { RefreshCw, X, FileSpreadsheet } from 'lucide-react';

const API_HOST = import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? '' : `http://${window.location.hostname}:5000`);

// 상태별 이름과 색. 위에 있을수록 먼저 봐야 한다
const STATES = {
  fineDiff: { label: '범칙금 다름', color: '#b91c1c', bg: '#fee2e2', order: 0 },
  noProgram: { label: '프로그램에 계약 없음', color: '#b91c1c', bg: '#fee2e2', order: 1 },
  noRound: { label: '프로그램에 이번 달 회차 없음', color: '#c2410c', bg: '#ffedd5', order: 2 },
  classDiff: { label: '합계 같음 · 항목만 다름', color: '#a16207', bg: '#fef9c3', order: 3 },
  otherDiff: { label: '기타청구 다름', color: '#a16207', bg: '#fef9c3', order: 4 },
  noExcelRow: { label: '엑셀에 이번 달 줄 없음', color: '#475569', bg: '#f1f5f9', order: 5 },
  ok: { label: '일치', color: '#15803d', bg: '#dcfce7', order: 9 },
  inactive: { label: '끝난 계약', color: '#94a3b8', bg: '#f8fafc', order: 10 }
};
const won = (n) => `${Number(n || 0).toLocaleString()}원`;
const md = (ymd) => (ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : '');

/**
 * 청구서 엑셀(OneDrive '0 장기렌트 청구서 갑지'의 결제일별 5개)과 프로그램 회차의 범칙금을 나란히 본다.
 * 엑셀에 적은 미납통행료·범칙금이 프로그램에 빠지는 일이 있어, 청구서를 보내기 전에 다른 것만 골라 보여 준다.
 * 보기만 한다. 고치는 것은 줄을 눌러 그 회차를 열어 한다.
 */
export default function ExcelInvoiceCheck({ month, onClose, onOpen }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_HOST}/api/billing-schedules/excel-check?month=${month}`, { cache: 'no-store' });
      const json = await res.json();
      if (!json.success) throw new Error(json.message || '대조하지 못했습니다.');
      setData(json);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [month]);

  // 화면을 연 다음 차례에 읽는다(효과 안에서 바로 상태를 바꾸지 않게)
  useEffect(() => { Promise.resolve().then(load); }, [load]);

  const rows = (data?.rows || [])
    .filter((r) => showAll || !['ok', 'inactive'].includes(r.state))
    .sort((a, b) => (STATES[a.state]?.order ?? 8) - (STATES[b.state]?.order ?? 8) || a.payDay.localeCompare(b.payDay, 'ko', { numeric: true }));
  const s = data?.summary;
  const problems = s ? s.fineDiff + s.noProgram + s.noRound + (data.missingSheets?.length || 0) : 0;

  const cell = { padding: '0.4rem 0.5rem', borderBottom: '1px solid var(--border-color)', verticalAlign: 'top' };
  const th = { ...cell, background: '#f8fafc', fontWeight: 700, textAlign: 'left', whiteSpace: 'nowrap' };
  const right = { ...cell, textAlign: 'right', whiteSpace: 'nowrap' };

  return (
    <div style={{ border: '1px solid var(--primary)', borderRadius: '8px', background: '#fff', padding: '0.9rem 1rem', margin: '0.6rem 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <FileSpreadsheet size={18} color="var(--primary)" />
        <strong>엑셀 청구서와 대조 · {month}</strong>
        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          엑셀 5개(5일·10일·15일·25일·말일)의 이번 달 범칙금·미납통행료를 프로그램 회차와 맞춰 봅니다. 엑셀이 기준이고, 프로그램은 고치지 않습니다.
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: '0.4rem' }}>
          <button type="button" onClick={load} disabled={loading} style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', border: '1px solid var(--border-color)', background: '#fff', borderRadius: '6px', padding: '0.3rem 0.7rem', fontSize: '0.8rem', cursor: 'pointer' }}>
            <RefreshCw size={13} /> {loading ? '읽는 중…' : '다시 대조'}
          </button>
          <button type="button" onClick={onClose} style={{ display: 'flex', alignItems: 'center', border: '1px solid var(--border-color)', background: '#fff', borderRadius: '6px', padding: '0.3rem 0.5rem', cursor: 'pointer' }} aria-label="닫기">
            <X size={14} />
          </button>
        </span>
      </div>

      {error && <div style={{ marginTop: '0.6rem', color: '#b91c1c', fontSize: '0.85rem' }}>{error}</div>}
      {loading && !data && <div style={{ marginTop: '0.6rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>OneDrive에서 엑셀을 읽는 중입니다…</div>}

      {data && (
        <>
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', margin: '0.7rem 0 0.5rem', fontSize: '0.8rem' }}>
            {Object.entries(STATES).map(([k, v]) => (s?.[k] ? (
              <span key={k} style={{ background: v.bg, color: v.color, borderRadius: '999px', padding: '0.15rem 0.6rem', fontWeight: 700 }}>{v.label} {s[k]}</span>
            ) : null))}
            {data.missingSheets?.length > 0 && (
              <span style={{ background: '#fee2e2', color: '#b91c1c', borderRadius: '999px', padding: '0.15rem 0.6rem', fontWeight: 700 }}>엑셀에 시트 없음 {data.missingSheets.length}</span>
            )}
            <label style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-muted)' }}>
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> 일치·끝난 계약도 보기
            </label>
          </div>
          <div style={{ fontSize: '0.78rem', color: problems ? '#b91c1c' : '#15803d', fontWeight: 700, marginBottom: '0.4rem' }}>
            {problems ? `확인할 곳 ${problems}건. 줄을 누르면 그 회차가 열립니다.` : '범칙금·미납통행료가 빠진 곳은 없습니다.'}
            <span style={{ fontWeight: 400, color: 'var(--text-muted)', marginLeft: '0.5rem' }}>
              엑셀 저장 시각: {(data.files || []).map((f) => `${f.name.replace('_청구서.xlsx', '')} ${f.modifiedAt ? new Date(f.modifiedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}`).join(' · ')}
            </span>
          </div>

          {rows.length > 0 && (
            <div style={{ maxHeight: '420px', overflow: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead style={{ position: 'sticky', top: 0 }}>
                  <tr>
                    <th style={th}>상태</th>
                    <th style={th}>결제일</th>
                    <th style={th}>엑셀 시트</th>
                    <th style={{ ...th, textAlign: 'right' }}>엑셀 범칙금</th>
                    <th style={{ ...th, textAlign: 'right' }}>프로그램 범칙금</th>
                    <th style={{ ...th, textAlign: 'right' }}>엑셀 기타청구</th>
                    <th style={{ ...th, textAlign: 'right' }}>프로그램 기타</th>
                    <th style={th}>프로그램 회차</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const st = STATES[r.state] || STATES.ok;
                    const p = r.program;
                    const clickable = Boolean(p?.scheduleId && onOpen);
                    const fineBad = r.state === 'fineDiff' || r.state === 'classDiff';
                    return (
                      <tr key={`${r.file}-${r.sheet}`} onClick={clickable ? () => onOpen(p.scheduleId, p.roundNo) : undefined} style={{ cursor: clickable ? 'pointer' : 'default' }}>
                        <td style={cell}><span style={{ background: st.bg, color: st.color, borderRadius: '4px', padding: '0.1rem 0.4rem', fontWeight: 700, whiteSpace: 'nowrap' }}>{st.label}</span></td>
                        <td style={{ ...cell, whiteSpace: 'nowrap' }}>{r.payDay}{r.excel ? ` (${md(r.excel.date)})` : ''}</td>
                        <td style={cell}>{r.sheet}{p?.party ? <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>{p.party}</div> : null}</td>
                        <td style={{ ...right, color: fineBad ? '#b91c1c' : undefined, fontWeight: fineBad ? 700 : 400 }}>
                          {r.excel ? won(r.excel.fine) : '-'}
                          {r.excel?.fineItems?.length > 1 && <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 400 }}>{r.excel.fineItems.map((v) => v.toLocaleString()).join(' + ')}</div>}
                        </td>
                        <td style={{ ...right, color: fineBad ? '#b91c1c' : undefined, fontWeight: fineBad ? 700 : 400 }}>
                          {p ? won(p.fine) : '-'}
                          {p?.notices?.length > 0 && (
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 400 }}>
                              {p.notices.map((n, i) => (
                                <Fragment key={i}>{i > 0 && <br />}{n.kind} {Number(n.amount).toLocaleString()}{n.billed ? '' : ` (${n.status}·청구 안 함)`}</Fragment>
                              ))}
                            </div>
                          )}
                        </td>
                        <td style={right}>
                          {r.excel ? won(r.excel.other) : '-'}
                          {r.excel?.otherLabel && r.excel.other ? <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{r.excel.otherLabel}</div> : null}
                        </td>
                        <td style={right}>
                          {p ? won(p.other) : '-'}
                          {p?.extras?.length > 0 && <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{p.extras.map((e) => e.label).join(', ')}</div>}
                        </td>
                        <td style={{ ...cell, whiteSpace: 'nowrap' }}>
                          {p ? `${p.contractNo} · ${p.roundNo}회차 · ${md(p.date)}${p.issued ? ' · 발행함' : ''}` : '-'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {data.missingSheets?.length > 0 && (
            <div style={{ marginTop: '0.7rem', fontSize: '0.8rem' }}>
              <strong style={{ color: '#b91c1c' }}>프로그램에는 이번 달 범칙금이 있는데 엑셀 시트가 없는 계약</strong>
              <ul style={{ margin: '0.3rem 0 0 1.1rem', padding: 0 }}>
                {data.missingSheets.map((m) => (
                  <li key={`${m.scheduleId}-${m.roundNo}`} onClick={onOpen ? () => onOpen(m.scheduleId, m.roundNo) : undefined} style={{ cursor: onOpen ? 'pointer' : 'default' }}>
                    {m.party} · {m.plates.join(', ')} · {m.contractNo} {m.roundNo}회차({md(m.date)}) · 범칙금 {won(m.fine)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
