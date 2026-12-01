import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Copy, Mail, RefreshCw, RotateCcw } from 'lucide-react';
import {
  STAGES, buildUnpaidMail, lateInterest, addDays, koDate, ymd, dailyRentOf
} from '../../../../shared/unpaidNotice.js';

const API_HOST = import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? '' : `http://${window.location.hostname}:5000`);

/**
 * 미납 고객 (자금팀 > 장기렌트 청구서 아래, 대표님 2026-12-01).
 *
 * 청구서 화면에서 회차를 '미납'으로 바꾸면 여기에 올라온다. 고객마다 밀린 회차·금액과 보낼 단계(1·2·3차)를 보여 주고,
 * 단계별 안내 메일을 만들어 고친 뒤 [메일 보내기]를 두 번(확인) 눌러야 나간다. 자동 발송은 없다.
 *   1차 미납 안내 · 2차 미납 최종 통보 · 3차 계약 해지·차량 회수 통보 (「렌트료 미납 조치 절차」 2026-11-12)
 */

const comma = (n) => Math.round(Number(n) || 0).toLocaleString('ko-KR');
const daysBetween = (a, b) => Math.round((new Date(`${ymd(b)}T00:00:00Z`) - new Date(`${ymd(a)}T00:00:00Z`)) / 86400000);

const STAGE_COLOR = { 1: '#2563eb', 2: '#d97706', 3: '#dc2626' };

/** 단계를 고르거나 고객을 바꿀 때 칸의 처음 값 */
const initialForm = (item, stage, today) => {
  const lastFinal = [...(item.notices || [])].filter((n) => n.stage === 2).pop();
  const def = STAGES.find((s) => s.stage === stage);
  return {
    to: item.to || '',
    cc: '',
    deadline: addDays(today, def.defaultDays),
    // 1차는 '기한 안에 내면 추가 이자 없음'이라 기한까지 이자를 넣지 않는다
    // 이자를 마지막 회차에 모아 받는 계약(interestHold)은 기본으로 넣지 않는다
    withExtra: stage >= 2 && item.rate > 0 && !item.interestHold,
    withPast: item.summary.pendingPastInterest > 0,
    finalNoticeDate: lastFinal ? ymd(lastFinal.sentAt) : '',
    finalDeadline: lastFinal?.deadline || ''
  };
};

function MailPanel({ item, today, showToast, onSent }) {
  const [stage, setStage] = useState(item.suggestedStage);
  const [form, setForm] = useState(() => initialForm(item, item.suggestedStage, today));
  const [edited, setEdited] = useState(null); // 사람이 고친 제목·본문. null이면 양식대로
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);

  const s = item.summary;
  const interestUntil = stage === 3 ? today : form.deadline;
  const extraInterest = form.withExtra ? lateInterest(s.principal, item.rate, daysBetween(s.lastDue, interestUntil)) : 0;
  const draft = useMemo(() => buildUnpaidMail(stage, {
    customerName: item.customerName,
    contactName: item.contactName,
    contractNo: item.contractNo,
    carText: item.carText,
    rounds: s.rounds,
    principal: s.principal,
    interest: s.interest,
    pastInterest: form.withPast ? s.pendingPastInterest : 0,
    extraInterest,
    interestUntil,
    rate: item.rate,
    deadline: form.deadline,
    returnBy: form.deadline,
    finalNoticeDate: form.finalNoticeDate,
    finalDeadline: form.finalDeadline,
    monthlyRent: item.monthlyRent,
    today
  }), [stage, item, s, form, extraInterest, interestUntil, today]);
  const subject = edited?.subject ?? draft.subject;
  const body = edited?.body ?? draft.body;

  const pickStage = (n) => {
    setStage(n);
    setForm(initialForm(item, n, today));
    setEdited(null);
    setConfirming(false);
  };
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setConfirming(false); };
  const edit = (k, v) => { setEdited((e) => ({ subject, body, ...e, [k]: v })); setConfirming(false); };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(body);
      showToast?.('본문을 복사했습니다. 문자·카카오톡에 붙여 넣으세요.', 'success');
    } catch {
      showToast?.('복사하지 못했습니다. 본문을 직접 골라 복사해 주세요.', 'error');
    }
  };

  const send = async () => {
    if (!confirming) { setConfirming(true); return; }
    setConfirming(false);
    setSending(true);
    try {
      const res = await fetch(`${API_HOST}/api/billing-schedules/${item._id}/unpaid-notice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage, to: form.to, cc: form.cc, subject, body, amount: draft.total, deadline: form.deadline, roundNos: s.rounds.map((r) => r.no) })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.message || '메일을 보내지 못했습니다.');
      showToast?.(`${STAGES.find((x) => x.stage === stage).name} 메일을 ${data.to}로 보냈습니다.`, 'success');
      onSent?.();
    } catch (e) {
      showToast?.(e.message, 'error');
    } finally {
      setSending(false);
    }
  };

  const field = { width: '100%', padding: '0.4rem 0.5rem', border: '1px solid var(--border-color)', borderRadius: 6, fontSize: '0.85rem', boxSizing: 'border-box' };
  const label = { display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.15rem' };

  return (
    <div style={{ background: '#fff', border: '1px solid var(--border-color)', borderRadius: 10, padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
        <b style={{ fontSize: '1rem', marginRight: '0.5rem' }}>{item.customerName}</b>
        {STAGES.map((x) => (
          <button
            key={x.stage}
            type="button"
            onClick={() => pickStage(x.stage)}
            style={{
              padding: '0.35rem 0.8rem', borderRadius: 999, fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
              border: `1.5px solid ${STAGE_COLOR[x.stage]}`,
              background: stage === x.stage ? STAGE_COLOR[x.stage] : '#fff',
              color: stage === x.stage ? '#fff' : STAGE_COLOR[x.stage]
            }}
          >
            {x.short}{item.suggestedStage === x.stage ? ' · 추천' : ''}
          </button>
        ))}
      </div>

      {stage === 3 && !form.finalNoticeDate && (
        <div style={{ fontSize: '0.8rem', color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, padding: '0.45rem 0.6rem' }}>
          2차 최종 통보를 보낸 기록이 없습니다. 해지 통보 전에 최종 통보(문자·메일·내용증명)를 보냈는지 확인하고, 보낸 날과 기한을 아래에 적어 주세요.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.5rem 0.7rem' }}>
        <div>
          <label style={label}>받는 사람</label>
          <input style={field} value={form.to} onChange={(e) => set('to', e.target.value)} placeholder="메일 주소 1개" />
        </div>
        <div>
          <label style={label}>참조 (선택)</label>
          <input style={field} value={form.cc} onChange={(e) => set('cc', e.target.value)} placeholder="메일 주소 1개" />
        </div>
        <div>
          <label style={label}>{stage === 3 ? '차량 반환 기한' : stage === 2 ? '최종 입금 기한' : '입금 기한'}</label>
          <input type="date" style={field} value={form.deadline} onChange={(e) => set('deadline', e.target.value)} />
          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>{koDate(form.deadline)}</div>
        </div>
        {stage === 3 && (
          <>
            <div>
              <label style={label}>2차 최종 통보 보낸 날</label>
              <input type="date" style={field} value={form.finalNoticeDate} onChange={(e) => set('finalNoticeDate', e.target.value)} />
            </div>
            <div>
              <label style={label}>2차 최종 통보의 입금 기한</label>
              <input type="date" style={field} value={form.finalDeadline} onChange={(e) => set('finalDeadline', e.target.value)} />
            </div>
          </>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem 1.2rem', fontSize: '0.82rem' }}>
        {s.pendingPastInterest > 0 && (
          <label style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', cursor: 'pointer' }}>
            <input type="checkbox" checked={form.withPast} onChange={(e) => set('withPast', e.target.checked)} />
            지난 연체 이자 {comma(s.pendingPastInterest)}원 넣기 ({s.pendingPastInterestNo}회차 청구서에 넣어 둔 돈)
          </label>
        )}
        {item.rate > 0 && (
          <label style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', cursor: 'pointer' }}>
            <input type="checkbox" checked={form.withExtra} onChange={(e) => set('withExtra', e.target.checked)} />
            {s.lastDue} 이후 {stage === 3 ? '해지일' : '기한'}까지 이자 넣기 (연 {item.rate}%{form.withExtra ? `, ${comma(extraInterest)}원` : ''})
            {item.interestHold && <span style={{ color: '#b45309' }}>· 이 계약은 연체 이자를 마지막 회차에 모아 받기로 했습니다</span>}
          </label>
        )}
      </div>

      <div>
        <label style={label}>제목</label>
        <input style={field} value={subject} onChange={(e) => edit('subject', e.target.value)} />
      </div>
      <div>
        <label style={{ ...label, display: 'flex', alignItems: 'center' }}>
          <span style={{ flex: 1 }}>본문 (보내기 전에 고칠 수 있습니다 · 서명은 아래에 자동으로 붙습니다)</span>
          {edited && (
            <button type="button" onClick={() => setEdited(null)} style={{ border: 'none', background: 'none', color: 'var(--primary)', cursor: 'pointer', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
              <RotateCcw size={12} /> 양식대로 다시 만들기
            </button>
          )}
        </label>
        <textarea style={{ ...field, minHeight: 380, lineHeight: 1.55, fontFamily: 'inherit' }} value={body} onChange={(e) => edit('body', e.target.value)} />
        {edited && <div style={{ fontSize: '0.72rem', color: '#b45309' }}>직접 고친 글입니다. 위 기한·이자 칸을 바꿔도 본문은 그대로입니다. 다시 맞추려면 [양식대로 다시 만들기]를 누르세요.</div>}
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          onClick={send}
          disabled={sending}
          style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', background: confirming ? '#dc2626' : STAGE_COLOR[stage], color: '#fff', border: 'none', padding: '0.55rem 1.1rem', borderRadius: 8, fontWeight: 800, cursor: sending ? 'wait' : 'pointer' }}
        >
          <Mail size={15} /> {sending ? '보내는 중…' : confirming ? `정말 ${form.to || '(받는 사람 없음)'}로 보낼까요? 한 번 더 누르세요` : `${STAGES.find((x) => x.stage === stage).name} 메일 보내기`}
        </button>
        {confirming && <button type="button" onClick={() => setConfirming(false)} style={{ border: '1px solid var(--border-color)', background: '#fff', borderRadius: 8, padding: '0.5rem 0.9rem', cursor: 'pointer' }}>취소</button>}
        <button type="button" onClick={copy} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', border: '1px solid var(--border-color)', background: '#fff', borderRadius: 8, padding: '0.5rem 0.9rem', cursor: 'pointer', fontSize: '0.85rem' }}>
          <Copy size={14} /> 본문 복사 (문자·카톡용)
        </button>
        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>보내는 사람: rent@sdibenefit.com · 보낸 메일은 아래 기록에 남습니다.</span>
      </div>
      {stage === 3 && <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>해지 통보 뒤 하루 대여료 {comma(dailyRentOf(item.monthlyRent))}원 · 내용증명은 같은 본문을 출력해 우체국에서 따로 보내야 합니다.</div>}
    </div>
  );
}

export default function UnpaidCustomersView({ showToast }) {
  const [data, setData] = useState({ items: [], today: ymd(new Date()) });
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState(null);

  // 목록을 불러온다. [새로고침]과 메일을 보낸 뒤에도 부른다
  const fetchList = useCallback(() => fetch(`${API_HOST}/api/billing-schedules/unpaid-customers`)
    .then(async (res) => {
      const d = await res.json();
      if (!res.ok || !d.success) throw new Error(d.message || '미납 고객을 불러오지 못했습니다.');
      setData({ items: d.items, today: d.today });
      setSelectedId((id) => (d.items.some((x) => x._id === id) ? id : d.items[0]?._id || null));
    })
    .catch((e) => showToast?.(e.message, 'error'))
    .finally(() => setLoading(false)), [showToast]);
  const load = () => { setLoading(true); fetchList(); };

  useEffect(() => { fetchList(); }, [fetchList]);

  const selected = data.items.find((x) => x._id === selectedId);
  const th = { padding: '0.5rem 0.6rem', textAlign: 'left', fontSize: '0.78rem', color: 'var(--text-muted)', borderBottom: '1px solid var(--border-color)', whiteSpace: 'nowrap' };
  const td = { padding: '0.55rem 0.6rem', fontSize: '0.83rem', borderBottom: '1px solid var(--border-color)', verticalAlign: 'top' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ background: '#fff', border: '1px solid var(--border-color)', borderRadius: 10, padding: '0.8rem 1rem', fontSize: '0.83rem', lineHeight: 1.6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.3rem' }}>
          <AlertTriangle size={16} color="#d97706" />
          <b>청구서 화면에서 회차를 '미납'으로 바꾸면 여기에 올라옵니다.</b>
          <button type="button" onClick={load} style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.3rem', border: '1px solid var(--border-color)', background: '#fff', borderRadius: 6, padding: '0.3rem 0.7rem', cursor: 'pointer', fontSize: '0.8rem' }}>
            <RefreshCw size={13} /> 새로고침
          </button>
        </div>
        <div style={{ color: 'var(--text-muted)' }}>
          <b style={{ color: STAGE_COLOR[1] }}>1차 미납 안내</b>: 7일 안에 입금하면 추가 이자 없음, 넘으면 다음 청구서에 미납분 + 연체 이자 ·{' '}
          <b style={{ color: STAGE_COLOR[2] }}>2차 최종 통보</b>: 2회 이상 미납(해지 사유), 기한 안에 안 내면 별도 통보 없이 해지·회수 ·{' '}
          <b style={{ color: STAGE_COLOR[3] }}>3차 해지·회수 통보</b>: 계약 해지와 차량 반환 요청, 내용증명 함께.
          {' '}추천 단계는 밀린 회차 수와 지난 안내의 기한으로 정합니다. 메일은 버튼을 두 번 눌러야 나갑니다.
        </div>
      </div>

      <div style={{ background: '#fff', border: '1px solid var(--border-color)', borderRadius: 10, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
          <thead>
            <tr>
              <th style={th}>고객 · 계약</th>
              <th style={th}>차량</th>
              <th style={th}>밀린 회차</th>
              <th style={{ ...th, textAlign: 'right' }}>미납 금액</th>
              <th style={th}>추천</th>
              <th style={th}>지난 안내</th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td style={td} colSpan={6}>불러오는 중…</td></tr>}
            {!loading && !data.items.length && <tr><td style={td} colSpan={6}>미납 고객이 없습니다.</td></tr>}
            {data.items.map((it) => {
              const last = it.notices[it.notices.length - 1];
              const on = it._id === selectedId;
              return (
                <tr key={it._id} onClick={() => setSelectedId(it._id)} style={{ cursor: 'pointer', background: on ? '#eff6ff' : undefined }}>
                  <td style={td}>
                    <b>{it.customerName}</b>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{it.contractNo}{it.to ? ` · ${it.to}` : ' · 메일 주소 없음'}</div>
                  </td>
                  <td style={td}>{it.carText}</td>
                  <td style={td}>
                    <b>{it.summary.count}회</b>{' '}
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      ({it.summary.rounds.map((r) => `${r.no}회${r.status === '청구됨' ? '·입금확인 안 됨' : ''}`).join(', ')})
                    </span>
                    {it.episodes >= 2 && <div style={{ fontSize: '0.72rem', color: '#dc2626' }}>6개월 안 2회 미납 {it.episodes}번 → 바로 해지 대상</div>}
                  </td>
                  <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <b>{comma(it.summary.outstanding)}원</b>
                    {it.summary.interest > 0 && <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>이자 {comma(it.summary.interest)}원 포함</div>}
                    {it.summary.pendingPastInterest > 0 && <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>+ 지난 이자 {comma(it.summary.pendingPastInterest)}원</div>}
                  </td>
                  <td style={td}>
                    <span style={{ color: '#fff', background: STAGE_COLOR[it.suggestedStage], borderRadius: 999, padding: '0.15rem 0.55rem', fontSize: '0.75rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
                      {STAGES.find((x) => x.stage === it.suggestedStage).short}
                    </span>
                  </td>
                  <td style={{ ...td, fontSize: '0.78rem' }}>
                    {last ? <>{STAGES.find((x) => x.stage === last.stage)?.short} · {ymd(last.sentAt)}{last.deadline ? <div style={{ color: 'var(--text-muted)' }}>기한 {last.deadline}</div> : null}</> : <span style={{ color: 'var(--text-muted)' }}>없음</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {selected && (
        <>
          <MailPanel key={selected._id} item={selected} today={data.today} showToast={showToast} onSent={load} />
          {selected.notices.length > 0 && (
            <div style={{ background: '#fff', border: '1px solid var(--border-color)', borderRadius: 10, padding: '0.8rem 1rem' }}>
              <b style={{ fontSize: '0.9rem' }}>보낸 미납 안내</b>
              {[...selected.notices].reverse().map((n, i) => (
                <details key={i} style={{ marginTop: '0.4rem', fontSize: '0.82rem' }}>
                  <summary style={{ cursor: 'pointer' }}>
                    <b style={{ color: STAGE_COLOR[n.stage] }}>{STAGES.find((x) => x.stage === n.stage)?.name}</b>
                    {' '}· {new Date(n.sentAt).toLocaleString('ko-KR')} · {n.to} · {comma(n.amount)}원{n.deadline ? ` · 기한 ${n.deadline}` : ''}{n.by ? ` · ${n.by}` : ''}
                  </summary>
                  <div style={{ margin: '0.4rem 0 0 1rem', color: 'var(--text-muted)' }}>{n.subject}</div>
                  <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', background: 'var(--bg-main)', borderRadius: 6, padding: '0.5rem 0.7rem', margin: '0.3rem 0 0 1rem' }}>{n.body}</pre>
                </details>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
