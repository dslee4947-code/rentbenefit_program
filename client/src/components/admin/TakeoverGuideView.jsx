import { useLayoutEffect, useRef, useState } from 'react';
import { Search, Printer, Copy, FileText, X, CheckSquare, Mail } from 'lucide-react';
import { korDate, PAGE_W, LINE, NAVY, NOTE_BG, RED, labelCell, moneyCell, tableStyle, won } from '../../utils/endDocStyle.js';
import {
  defaultTakeoverDocs, needsPowerOfAttorney, POWER_OF_ATTORNEY_NOTE, SEND_TO, TAKEOVER_CHECKLIST, TRANSFER_FORM_NOTE, rentStatusOf, takeoverAmounts, takeoverDocLines, takeoverGuideText, takeoverNotes, takeoverSteps, transferFormItems, powerOfAttorneyItems
} from '../../utils/takeoverGuide.js';
import { printFitted, makeFittedPdf, makeA4PagesPdf } from '../../utils/printFit.js';
import { A4Page, Band, DocHead, PairTable } from './EndDocParts.jsx';
import { DEPOSIT_ACCOUNT } from './InvoiceSheet.jsx';

const API_HOST = import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? '' : `http://${window.location.hostname}:5000`);
// 안내문만 A4에 찍는다(반납 시 안내사항과 같은 방식). 길면 2장(쪽 사이 화면용 간격은 인쇄 때 없앤다)
const PRINT_CSS = `@media print {
  @page { size: A4 portrait; margin: 0 !important; }
  body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
  aside, header, nav, footer, button, .no-print, body .desktop-sidebar, body .mobile-header { display: none !important; }
  main, body .main-content, body .admin-container { padding: 0 !important; margin: 0 !important; overflow: visible !important; background: #fff !important; }
  .takeover-guide-preview { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; overflow: visible !important;
    background: #fff !important; padding: 0 !important; margin: 0 !important; border: none !important; border-radius: 0 !important; }
  .takeover-page + .takeover-page { margin-top: 0 !important; }
}`;
const todayYmd = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const ACCOUNT = DEPOSIT_ACCOUNT;

const EMPTY = {
  party: '', plateNo: '', carModel: '', endDate: '', personal: false,
  unpaidRounds: '', unpaidRent: '', unpaidDetail: '', lastRound: '', lastRent: '', lastDetail: '', fines: '', takeoverPrice: '', deposit: '',
  payDue: '', cmsSkip: '', docsDue: '', registerDate: '',
  manager: '이두식 팀장', sendTo: SEND_TO, issueDate: todayYmd(), docs: null
};

// A4Page(1120px)에서 위아래 여백 40px씩과 아래 회사명 자리를 빼면 본문이 쓸 수 있는 높이
const BODY_H = 1120 - 80 - 44;

/** 2장일 때 PDF·인쇄에 쓰는 쪽(A4 크기 그대로). 한 장이면 빈 배열 */
const takeoverPagesOf = (root) => [...(root?.querySelectorAll('.takeover-page') || [])];

/**
 * 고객에게 보내는 인수 안내문.
 * 보통은 A4 한 장이다. 위임장 안내·미납·서류가 늘어 한 장을 넘으면 넘친 내용이 잘려 아래 회사명과 겹쳤다(2026-12-08).
 * 그래서 덩어리마다 높이를 재서 1장에 들어가는 만큼 두고 나머지는 2장으로 넘긴다(표·항목 중간에서 자르지 않는다).
 */
export function TakeoverGuideSheet({ form, innerRef }) {
  const { rows, total } = takeoverAmounts(form);
  const notes = takeoverNotes(form);
  const text = { fontSize: '13px', lineHeight: 1.55 };
  const box = { border: LINE, borderTop: 'none', padding: '10px 16px', ...text };
  const poa = needsPowerOfAttorney(form);

  const head = (
    <>
      <DocHead title="차량 인수 절차 안내" sub="장기렌트 계약 만기에 따른 차량 인수 절차를 안내해 드립니다." issueDate={form.issueDate} />
      <Band top={6}>1.  인수 차량</Band>
      <PairTable label="16%" value="34%" rows={[
        ['임차인명', form.party, '차량번호', form.plateNo],
        ['차종', form.carModel, '계약 종료일', korDate(form.endDate) || '']
      ]} />

      <Band top={16}>2.  진행 순서</Band>
      <div style={box}>
        {takeoverSteps(form).map((t, i) => <div key={i}>{i + 1}. {t}</div>)}
      </div>

      <Band top={16}>3.  납부 금액</Band>
      <table style={tableStyle}>
        <colgroup><col style={{ width: '50%' }} /><col style={{ width: '50%' }} /></colgroup>
        <tbody>
          {rows.map(([k, v, d]) => (
            <tr key={k}>
              <td style={labelCell}>{k}{d && <div style={{ fontSize: '11px', fontWeight: 400, color: '#555', marginTop: '2px' }}>{d}</div>}</td>
              <td style={moneyCell}>{v < 0 ? `- ${won(-v)}` : won(v)}</td>
            </tr>
          ))}
          <tr>
            <td style={{ ...labelCell, background: NOTE_BG }}>합계{form.payDue ? ` (납부 기한 ${korDate(form.payDue)})` : ''}</td>
            <td style={{ ...moneyCell, background: NOTE_BG, color: RED, fontWeight: 800 }}>{won(total)}</td>
          </tr>
        </tbody>
      </table>
      <div style={{ ...text, fontSize: '12px', marginTop: '5px', color: '#333' }}>
        {notes.pay.map((t) => <div key={t}>※ {t}</div>)}
        <div style={{ marginTop: '3px' }}>입금 계좌 : <b>{ACCOUNT.bankName} {ACCOUNT.accountNo}</b> (예금주 {ACCOUNT.holder})</div>
      </div>
    </>
  );

  // 4번부터는 덩어리로 나눠 1장에 들어가는 만큼 1장에 두고, 나머지를 2장으로 넘긴다
  const blocks = [
    (first) => (
      <>
        <Band top={first ? 6 : 16}>4.  자동차양도증명서 작성 방법 (첨부 파일의 V 표시 세 곳)</Band>
        <div style={box}>
          {transferFormItems(form).map((t, i) => <div key={t}>{i + 1}. {t}</div>)}
          <div style={{ fontSize: '12px', color: '#333', marginTop: '3px' }}>※ {TRANSFER_FORM_NOTE}</div>
        </div>
      </>
    ),
    poa && ((first) => (
      <>
        <Band top={first ? 6 : 16}>5.  위임장 작성 방법 (첨부 파일의 형광펜 표시 부분)</Band>
        <div style={box}>
          {powerOfAttorneyItems(form).map((t, i) => <div key={t}>{i + 1}. {t}</div>)}
          <div style={{ fontSize: '12px', color: '#333', marginTop: '3px' }}>※ {POWER_OF_ATTORNEY_NOTE}</div>
        </div>
      </>
    )),
    (first) => (
      <>
        <Band top={first ? 6 : 16}>{poa ? 6 : 5}.  요청 서류</Band>
        <div style={box}>
          {takeoverDocLines(form).map((t) => <div key={t}>• {t}</div>)}
        </div>
        <div style={{ ...text, fontSize: '12px', marginTop: '5px' }}>서류 보내실 곳 : <b>{form.sendTo || SEND_TO}</b></div>
      </>
    ),
    // 기한 안내와 인사말은 떼지 않고 함께 둔다
    () => (
      <>
        {notes.deadline.map((t) => (
          <div key={t} style={{ marginTop: '12px', padding: '8px 12px', background: NOTE_BG, border: LINE, color: NAVY, fontWeight: 700, ...text }}>※ {t}</div>
        ))}
        <div style={{ marginTop: '14px', ...text, color: '#333' }}>
          문의사항은 담당자{form.manager ? `(${form.manager})` : ''} 또는 렌트베네핏(☎ 02-547-0303)으로 연락 주시기 바랍니다. 오랜 기간 이용해 주셔서 감사합니다.
        </div>
      </>
    )
  ].filter(Boolean);
  const wrap = (node, key) => <div key={key} style={{ display: 'flow-root' }}>{node}</div>;

  // 한 장에 다 넣었을 때 덩어리마다 높이를 화면 밖에서 재고, 1장에 몇 덩어리까지 들어가는지 정한다
  const measureRef = useRef(null);
  const [firstCount, setFirstCount] = useState(blocks.length);
  useLayoutEffect(() => {
    const parts = [...(measureRef.current?.children || [])].map((el) => el.offsetHeight);
    if (!parts.length) return;
    let used = parts[0];
    let n = 0;
    while (n < blocks.length && used + parts[n + 1] <= BODY_H) { used += parts[n + 1]; n += 1; }
    setFirstCount(n);
  }, [form, blocks.length]);
  const split = firstCount < blocks.length;

  return (
    <>
      <div aria-hidden style={{ position: 'absolute', left: '-10000px', top: 0, visibility: 'hidden', pointerEvents: 'none' }}>
        <div ref={measureRef} style={{ width: `${PAGE_W - 100}px`, fontFamily: "'Malgun Gothic', sans-serif" }}>
          {wrap(head, 'h')}
          {blocks.map((f, i) => wrap(f(false), i))}
        </div>
      </div>
      <div ref={innerRef} className="print-fit" data-pages={split ? 2 : 1} style={{ width: `${PAGE_W}px`, background: '#fff' }}>
        {split ? (
          <>
            <div className="takeover-page">
              <A4Page padding="40px 50px" last={false}>
                {head}
                {blocks.slice(0, firstCount).map((f, i) => wrap(f(false), i))}
              </A4Page>
            </div>
            <div className="takeover-page" style={{ marginTop: '12px' }}>
              <A4Page padding="40px 50px">
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#808080', fontSize: '12px', marginBottom: '10px' }}>
                  <span>차량 인수 절차 안내 · {form.party} {form.plateNo}</span><span>2 / 2</span>
                </div>
                {blocks.slice(firstCount).map((f, i) => wrap(f(i === 0), i))}
              </A4Page>
            </div>
          </>
        ) : (
          <A4Page padding="40px 50px">{head}{blocks.map((f, i) => wrap(f(false), i))}</A4Page>
        )}
      </div>
    </>
  );
}

/**
 * 만기 인수 고객에게 보내는 안내문과 직원 체크리스트(대표님 2026-12-02, 청담건설 101호2198 인수 안내를 본뜸).
 * 계약을 찾으면 고객·차량·종료일·인수가·보증금·월 렌트료를 채운다. 메일은 [메일 보내기] 창에서 [보내기]를 눌렀을 때만 나가며, 안내문 PDF와 자동차양도증명서(V 표시본)를 붙인다.
 */
export default function TakeoverGuideView({ showToast }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [contract, setContract] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [checked, setChecked] = useState({});
  const sheetRef = useRef(null);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const search = async (e) => {
    e?.preventDefault();
    const q = query.trim();
    if (q.length < 2) { showToast?.('두 글자 이상 넣어 주세요.', 'error'); return; }
    const data = await fetch(`${API_HOST}/api/delivery-docs/search?q=${encodeURIComponent(q)}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (!data?.success) { showToast?.(data?.message || '찾지 못했습니다.', 'error'); return; }
    setFound(data.items || []);
  };

  const pickCar = (d, car) => {
    setChecked({});
    // 마지막 회차가 이미 입금완료면 마지막 렌트료를 넣지 않는다(이미 낸 고객이 또 내야 하는지 묻지 않게)
    // 청구서에 렌트료와 함께 나간 범칙금·연체 이자·기타청구까지 넣는다(대표님 2026-12-09)
    const rs = rentStatusOf(d.ending?.rounds, car?.schedule, todayYmd(), { plateNo: car?.plateNo || '', single: (d.docs?.length || 0) <= 1 });
    const lastRent = rs.last ? (rs.lastPaid ? '' : String(rs.lastAmount || car?.monthlyFee || '')) : (car?.monthlyFee ? String(car.monthlyFee) : '');
    setForm((f) => ({
      ...EMPTY,
      manager: f.manager,
      sendTo: f.sendTo,
      issueDate: todayYmd(),
      party: d.party?.name || '',
      personal: !!d.party?.personal,
      plateNo: car?.plateNo || '',
      carModel: car?.carModel || '',
      endDate: car?.endDate || '',
      lastRound: rs.last ? String(rs.last.no) : '',
      lastRent,
      lastDetail: rs.last && !rs.lastPaid ? rs.lastDetail : '',
      takeoverPrice: car?.takeoverPrice ? String(car.takeoverPrice) : '',
      deposit: car?.deposit ? String(car.deposit) : ''
    }));
  };
  const openOne = async (contractId) => {
    const data = await fetch(`${API_HOST}/api/delivery-docs/${contractId}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (!data?.success) { showToast?.(data?.message || '계약을 불러오지 못했습니다.', 'error'); return; }
    setContract(data.data);
    setFound(null);
    pickCar(data.data, data.data.docs?.[0]);
  };

  const fileName = () => `차량인수안내_${form.party || '고객'}_${form.plateNo || ''}`.replace(/\s+/g, '');
  // 2장이면 쪽마다 A4 그대로 찍고, 한 장이면 예전처럼 한 장에 맞춘다
  const sheetPdf = () => {
    const pages = takeoverPagesOf(sheetRef.current);
    return pages.length > 1 ? makeA4PagesPdf(pages) : makeFittedPdf(sheetRef.current, { orientation: 'portrait', marginMm: 0, onePage: true });
  };
  const print = async () => {
    const twoPages = takeoverPagesOf(sheetRef.current).length > 1;
    printFitted(sheetRef.current, { orientation: 'portrait', marginMm: 0, onePage: !twoPages, title: fileName() });
    // 인쇄한 안내문을 08.계약만료시준비서류 > 차량번호 폴더에도 남긴다(반납 안내와 같은 곳). 저장이 안 돼도 인쇄는 그대로다
    if (!form.party.trim() || !form.plateNo.trim()) { showToast?.('임차인명·차량번호가 없어 안내문 파일은 남기지 않았습니다.', 'warning'); return; }
    try {
      const blob = await sheetPdf();
      const fd = new FormData();
      fd.append('file', blob, 'takeover-guide.pdf');
      fd.append('kind', 'expiry');
      fd.append('partyName', form.party.trim());
      fd.append('subFolder', form.plateNo.trim());
      fd.append('fileName', `${fileName()}_${todayYmd()}.pdf`);
      const res = await fetch(`${API_HOST}/api/documents/save`, { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!data.success) showToast?.(data.message || '안내문 파일을 남기지 못했습니다.', 'warning');
    } catch {
      showToast?.('안내문 파일을 남기지 못했습니다. 인쇄는 그대로 진행됩니다.', 'warning');
    }
  };
  // 메일 보내기: 안내문 PDF, 자동차양도증명서(V 표시본), 위임장(형광펜 표시본)을 함께 붙인다. 버튼을 눌러 창에서 [보내기]를 눌렀을 때만 나간다
  const [mail, setMail] = useState(null);
  const [sending, setSending] = useState(false);
  const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
  const openMail = () => {
    if (!form.party.trim() || !form.plateNo.trim()) { showToast?.('임차인명과 차량번호를 먼저 채워 주세요.', 'error'); return; }
    setMail({
      to: contract?.ending?.mailTo || contract?.to || '',
      cc: '',
      subject: `[㈜렌트베네핏] ${form.carModel ? `${form.carModel} ` : ''}${form.plateNo} 차량 인수 절차 안내`,
      body: takeoverGuideText(form, ACCOUNT)
    });
  };
  const sendMail = async () => {
    if (!isEmail(mail.to)) { showToast?.('받는 사람 이메일을 확인해 주세요.', 'error'); return; }
    if (mail.cc.trim() && !isEmail(mail.cc)) { showToast?.('참조 이메일을 확인해 주세요. 한 주소만 적을 수 있습니다.', 'error'); return; }
    setSending(true);
    try {
      const blob = await sheetPdf();
      const fd = new FormData();
      fd.append('file', new File([blob], `${fileName()}_${todayYmd()}.pdf`, { type: 'application/pdf' }));
      fd.append('to', mail.to.trim());
      fd.append('cc', mail.cc.trim());
      fd.append('subject', mail.subject);
      fd.append('body', mail.body);
      fd.append('partyName', form.party.trim());
      fd.append('plateNo', form.plateNo.trim());
      fd.append('withPoa', needsPowerOfAttorney(form) ? '1' : '0');
      if (contract?.contractId) fd.append('contractId', contract.contractId);
      const data = await fetch(`${API_HOST}/api/delivery-docs/takeover-guide/send`, { method: 'POST', body: fd }).then((r) => r.json()).catch(() => null);
      if (!data?.success) { showToast?.(data?.message || '메일을 보내지 못했습니다.', 'error'); return; }
      showToast?.(data.message, 'success');
      setMail(null);
    } catch (e) {
      showToast?.(`메일을 보내지 못했습니다: ${e.message}`, 'error');
    } finally {
      setSending(false);
    }
  };
  const openTransferForm = async (kind = '') => {
    const res = await fetch(`${API_HOST}/api/delivery-docs/takeover-form${kind ? `?kind=${kind}` : ''}`).catch(() => null);
    if (!res?.ok) { showToast?.(`${kind ? '위임장' : '양도증명서'} 양식을 열지 못했습니다.`, 'error'); return; }
    window.open(URL.createObjectURL(await res.blob()), '_blank');
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(takeoverGuideText(form, ACCOUNT));
      showToast?.('메일·문자에 붙여 넣을 안내 문구를 복사했습니다.', 'success');
    } catch {
      showToast?.('복사하지 못했습니다. 브라우저가 클립보드를 막았는지 확인해 주세요.', 'error');
    }
  };

  const btn = (bg, color = '#fff') => ({ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem', background: bg, color, border: bg === '#fff' ? '1px solid var(--border-color)' : 'none', borderRadius: '6px', padding: '0.5rem 0.8rem', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer' });
  const input = { width: '100%', padding: '0.45rem 0.55rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.88rem', boxSizing: 'border-box' };
  const card = { background: '#fff', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.9rem 1.2rem' };
  const label = { fontWeight: 700, marginBottom: '0.2rem', fontSize: '0.88rem' };
  const group = { fontWeight: 800, color: 'var(--primary)', marginTop: '0.3rem' };

  const fieldGroups = [
    ['인수 차량', [
      ['party', '임차인명', 'text'], ['plateNo', '차량번호', 'text'], ['carModel', '차종', 'text'], ['endDate', '계약 종료일', 'date']
    ]],
    ['납부 금액', [
      ['unpaidRounds', '미납 회차', 'text', '예: 34·35. 없으면 비워 둠'], ['unpaidRent', '미납 청구액(원)', 'text', '청구서 금액(범칙금 포함). 없으면 비워 둠'],
      ['unpaidDetail', '미납 청구액 내역', 'text', '렌트료만이면 비워 둠'],
      ['lastRound', '마지막 회차', 'text', '예: 36'], ['lastRent', '마지막 회차 청구액(원)', 'text', '렌트료 + 그 청구서의 범칙금·이자'],
      ['lastDetail', '마지막 회차 내역', 'text', '렌트료만이면 비워 둠'],
      ['fines', '청구서에 없는 통행료·과태료(원)', 'text', '아직 어느 청구서에도 안 들어간 것만'], ['takeoverPrice', '인수가(원)', 'text'],
      ['deposit', '보증금 상계(원)', 'text', '인수가에서 뺄 보증금. 없으면 비워 둠']
    ]],
    ['일정', [
      ['payDue', '납부 기한', 'date'], ['cmsSkip', 'CMS 출금 중지일', 'date', '합계를 받으면 출금하지 않을 날'],
      ['docsDue', '서류 회신 기한', 'date'], ['registerDate', '이전 등록일', 'date']
    ]],
    ['보내는 사람', [
      ['manager', '담당자', 'text'], ['sendTo', '서류 보내실 곳', 'text'], ['issueDate', '발행일', 'date']
    ]]
  ];
  const { total } = takeoverAmounts(form);
  // 고른 차의 렌트료 상태(청구 회차표 기준)
  const curCar = contract?.docs?.find((x) => x.plateNo === form.plateNo) || contract?.docs?.[0];
  const rent = contract ? rentStatusOf(contract.ending?.rounds, curCar?.schedule, todayYmd(), { plateNo: curCar?.plateNo || '', single: (contract.docs?.length || 0) <= 1 }) : null;
  const unpaidSum = rent ? rent.unpaidSum : 0;
  const putUnpaid = () => setForm((f) => ({ ...f, unpaidRounds: rent.unpaid.map((r) => r.no).join('·'), unpaidRent: String(unpaidSum), unpaidDetail: rent.unpaidDetail }));
  const partsText = (r) => (r.parts.length || r.paid ? ` (${[`렌트료 ${won(r.rent)}`, ...r.parts.map(([k, v]) => `${k} ${won(v)}`), ...(r.paid ? [`일부 입금 −${won(r.paid)}`] : [])].join(' · ')})` : '');
  const statusColor = (st) => (st === '입금완료' ? '#059669' : st === '미납' ? '#dc2626' : st === '청구됨' ? '#d97706' : '#4b5563');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <style>{PRINT_CSS}</style>

      <div className="no-print" style={card}>
        <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '0.6rem' }}>
          만기에 차를 인수하는 고객에게 보내는 <b>차량 인수 절차 안내</b>와 직원용 <b>인수 체크리스트</b>입니다.
          계약을 찾으면 고객·차량·종료일·인수가·보증금·월 렌트료가 채워집니다. <b>[메일 보내기]</b>를 누르면 안내문 PDF, <b>자동차양도증명서(작성할 곳 V 표시)</b>, <b>위임장(작성할 곳 형광펜 표시)</b>이 함께 붙은 메일 창이 열리고, 창에서 [보내기]를 눌러야 나갑니다. [인쇄·PDF]나 [문구 복사]로 보내도 됩니다.
        </div>
        <form onSubmit={search} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="계약자(법인·고객) 이름 · 계약번호 · 차량번호" style={{ ...input, width: '320px', maxWidth: '100%' }} />
          <button type="submit" style={btn('var(--primary)')}><Search size={14} /> 찾기</button>
          {found && <button type="button" onClick={() => { setFound(null); setQuery(''); }} style={btn('#fff', 'var(--text-muted)')}>닫기</button>}
        </form>
        {found && (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem', marginTop: '0.7rem' }}>
            <tbody>
              {found.length === 0 && <tr><td style={{ padding: '0.8rem', color: 'var(--text-muted)' }}>찾은 계약이 없습니다.</td></tr>}
              {found.map((f) => (
                <tr key={f.contractId} style={{ borderTop: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '0.5rem' }}><b>{f.partyName}</b> <span style={{ color: 'var(--text-muted)' }}>{f.contractNo} · {f.contractStatus}</span></td>
                  <td style={{ padding: '0.5rem' }}>{(f.vehicles || []).map((v) => `${v.plateNo || '(번호 없음)'} ${v.carModel}`).join(', ') || '-'}</td>
                  <td style={{ padding: '0.5rem', textAlign: 'right' }}>
                    <button type="button" onClick={() => openOne(f.contractId)} style={btn('var(--primary)')}><FileText size={14} /> 열기</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div className="no-print" style={{ ...card, width: '340px', maxWidth: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '0.6rem', fontSize: '0.88rem' }}>
          {contract && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontWeight: 800 }}>{contract.party?.name}</div>
                <div style={{ color: 'var(--text-muted)' }}>{contract.contractNo}</div>
              </div>
              <button type="button" onClick={() => { setContract(null); setForm(EMPTY); setChecked({}); }} aria-label="닫기" style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
            </div>
          )}
          {contract?.docs?.length > 1 && (
            <label>
              <div style={label}>차량</div>
              <select value={form.plateNo} onChange={(e) => pickCar(contract, contract.docs.find((d) => d.plateNo === e.target.value))} style={input}>
                {contract.docs.map((d) => <option key={d.vehicleId} value={d.plateNo}>{d.plateNo || '(번호 없음)'} · {d.carModel}</option>)}
              </select>
            </label>
          )}

          {fieldGroups.map(([name, fields]) => (
            <div key={name} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={group}>{name}</div>
              {name === '납부 금액' && rent && (
                <div style={{ background: '#f9fafb', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '0.5rem 0.6rem', lineHeight: 1.6 }}>
                  <div style={{ fontWeight: 700, marginBottom: '0.2rem' }}>렌트료 입금 상태 (청구 회차표)</div>
                  {!rent.last && <div style={{ color: 'var(--text-muted)' }}>청구 회차표가 없어 확인하지 못했습니다. 청구 화면에서 확인해 주세요.</div>}
                  {rent.last && (
                    <div>
                      마지막 {rent.last.no}회차 · 결제일 {rent.last.dueDate} · {won(rent.last.own)}{rent.last.issued ? '' : ' (청구서 발행 전)'} ·{' '}
                      <b style={{ color: statusColor(rent.last.status) }}>{rent.last.status}</b>
                      {rent.lastPaid && rent.last.paidAt && <span style={{ color: 'var(--text-muted)' }}> ({rent.last.paidAt} 입금)</span>}
                      {!rent.lastPaid && partsText(rent.last) && <div style={{ color: '#4b5563' }}>청구서 내역{partsText(rent.last)}</div>}
                      {rent.lastPaid && <div style={{ color: '#059669' }}>이미 입금되어 마지막 회차 금액은 납부 금액에서 뺐습니다.</div>}
                    </div>
                  )}
                  {rent.unpaid.length > 0 ? (
                    <div style={{ color: '#dc2626', marginTop: '0.2rem' }}>
                      ⚠ 결제일이 지났는데 입금되지 않은 회차 · 합계 {won(unpaidSum)}
                      {rent.unpaid.map((r) => <div key={r.no} style={{ fontSize: '0.8rem' }}>{r.no}회차({r.status}) {won(r.amount)}{partsText(r)}</div>)}
                      <div>
                        <button type="button" onClick={putUnpaid} style={{ marginTop: '0.25rem', border: '1px solid #dc2626', background: '#fff', color: '#dc2626', borderRadius: '5px', padding: '0.2rem 0.5rem', fontWeight: 700, cursor: 'pointer' }}>미납 렌트료로 넣기</button>
                      </div>
                    </div>
                  ) : rent.last && <div style={{ color: '#059669' }}>그 전 회차 미납 없음</div>}
                  {rent.pending.length > 0 && (
                    <div style={{ color: '#d97706', marginTop: '0.2rem' }}>
                      아직 청구서를 내지 않은 회차: {rent.pending.map((r) => `${r.no}회차 ${won(r.amount)}${r.parts.length ? '(범칙금 등 포함)' : ''}`).join(', ')} — 만기 전에 인수하면 납부 금액에 넣을지 확인해 주세요.
                    </div>
                  )}
                  {rent.paidFines.length > 0 && (
                    <div style={{ color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                      이미 청구해서 입금된 범칙금·통행료 {rent.paidFines.length}건 · 합계 {won(rent.paidFines.reduce((t, x) => t + x.fine, 0))}
                      (최근: {rent.paidFines.slice(-3).reverse().map((x) => `${x.no}회차 ${won(x.fine)}`).join(', ')}) — 다시 넣지 마세요.
                    </div>
                  )}
                  <div style={{ color: 'var(--text-muted)', marginTop: '0.2rem', fontSize: '0.78rem' }}>
                    미납·마지막 회차 금액은 청구서 금액(범칙금·연체 이자·기타청구 포함)입니다. '청구서에 없는 통행료·과태료'에는 어느 청구서에도 안 들어간 고지서만 적어 주세요.
                  </div>
                </div>
              )}
              {fields.map(([k, title, type, ph]) => (
                <label key={k}>
                  <div style={label}>{title}</div>
                  <input type={type} value={form[k] || ''} placeholder={ph} onChange={set(k)} style={input} />
                </label>
              ))}
              {name === '납부 금액' && <div style={{ fontWeight: 800 }}>합계 {won(total)}</div>}
            </div>
          ))}

          <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
            <input type="checkbox" checked={!!form.personal} onChange={set('personal')} /> 개인 고객 (서류: 주민등록등본·주민등록증 사본, 위임장 없음)
          </label>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.2rem' }}>
              <span style={{ fontWeight: 700 }}>요청 서류</span>
              {typeof form.docs === 'string' && (
                <button type="button" onClick={() => setForm((f) => ({ ...f, docs: null }))} style={{ border: 'none', background: 'none', color: '#2563eb', cursor: 'pointer', fontWeight: 700, padding: 0 }}>기본 목록으로</button>
              )}
            </div>
            <textarea
              value={typeof form.docs === 'string' ? form.docs : defaultTakeoverDocs(form).join('\n')}
              onChange={(e) => setForm((f) => ({ ...f, docs: e.target.value }))}
              rows={8}
              style={{ ...input, resize: 'vertical', lineHeight: 1.5, fontFamily: 'inherit' }}
            />
            <div style={{ color: '#4b5563', marginTop: '0.2rem' }}>한 줄이 한 항목입니다. {form.personal ? '개인 고객 기본 목록입니다 (주민등록등본·주민등록증 사본, 위임장 없음).' : '법인 고객 기본 목록입니다.'}</div>
          </div>

          <button type="button" onClick={openMail} style={btn('#059669')}><Mail size={14} /> 메일 보내기 (안내문 + 양도증명서{needsPowerOfAttorney(form) ? ' + 위임장' : ''})</button>
          <button type="button" onClick={() => openTransferForm()} style={btn('#fff', 'var(--text-main)')}><FileText size={14} /> 자동차양도증명서(V 표시) 보기</button>
          <button type="button" onClick={() => openTransferForm('poa')} style={btn('#fff', 'var(--text-main)')}><FileText size={14} /> 위임장(형광펜 표시) 보기</button>
          <button type="button" onClick={print} style={btn('var(--primary)')}><Printer size={14} /> 안내문 인쇄·PDF</button>
          <button type="button" onClick={copyText} style={btn('#fff', 'var(--text-main)')}><Copy size={14} /> 메일·문자용 문구 복사</button>
        </div>

        <div className="takeover-guide-preview" style={{ flex: 1, minWidth: '300px', background: '#e5e7eb', borderRadius: '8px', padding: '0.8rem', overflowX: 'auto' }}>
          <TakeoverGuideSheet form={form} innerRef={sheetRef} />
        </div>
      </div>

      {mail && (
        <div className="no-print" role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div style={{ ...card, width: '640px', maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.6rem', fontSize: '0.88rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <b style={{ fontSize: '1rem' }}>차량 인수 안내 메일</b>
              <button type="button" onClick={() => !sending && setMail(null)} aria-label="닫기" style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
            </div>
            {[['to', '받는 사람'], ['cc', '참조 (선택, 한 주소)'], ['subject', '제목']].map(([k, title]) => (
              <label key={k}>
                <div style={label}>{title}</div>
                <input value={mail[k]} onChange={(e) => setMail((m) => ({ ...m, [k]: e.target.value }))} style={input} />
              </label>
            ))}
            <label>
              <div style={label}>본문 <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>(아래에 회사 서명이 붙습니다)</span></div>
              <textarea value={mail.body} onChange={(e) => setMail((m) => ({ ...m, body: e.target.value }))} rows={16} style={{ ...input, resize: 'vertical', lineHeight: 1.5, fontFamily: 'inherit' }} />
            </label>
            <div style={{ background: '#f3f4f6', borderRadius: '6px', padding: '0.5rem 0.7rem', lineHeight: 1.6 }}>
              <b>첨부 {needsPowerOfAttorney(form) ? 3 : 2}개</b><br />
              • {fileName()}_{todayYmd()}.pdf (지금 화면의 안내문)<br />
              • 자동차양도증명서(작성할 곳 V 표시).pdf — 양수인 정보 · 주행거리 · 서명란
              {needsPowerOfAttorney(form) && <><br />• 위임장(작성할 곳 형광펜 표시).pdf — 날짜 · 위임자(법인인감) · 사업자 번호 · 주소 · 전화번호</>}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setMail(null)} disabled={sending} style={btn('#fff', 'var(--text-muted)')}>취소</button>
              <button type="button" onClick={sendMail} disabled={sending} style={{ ...btn('#059669'), opacity: sending ? 0.6 : 1 }}><Mail size={14} /> {sending ? '보내는 중…' : '보내기'}</button>
            </div>
          </div>
        </div>
      )}

      <div className="no-print" style={card}>
        <div style={{ fontWeight: 800, fontSize: '1rem', marginBottom: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <CheckSquare size={18} /> 직원 인수 체크리스트 <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: '0.85rem' }}>(화면에만 보이고 안내문에는 들어가지 않습니다)</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
          {TAKEOVER_CHECKLIST.map((g) => (
            <div key={g.title}>
              <div style={{ fontWeight: 800, marginBottom: '0.4rem', color: 'var(--primary)' }}>{g.title}</div>
              {g.items.map((t) => {
                const key = `${g.title}|${t}`;
                return (
                  <label key={key} style={{ display: 'flex', gap: '0.45rem', alignItems: 'flex-start', marginBottom: '0.4rem', fontSize: '0.9rem', lineHeight: 1.5, cursor: 'pointer' }}>
                    <input type="checkbox" checked={!!checked[key]} onChange={() => setChecked((c) => ({ ...c, [key]: !c[key] }))} style={{ marginTop: '0.25rem' }} />
                    <span style={{ textDecoration: checked[key] ? 'line-through' : 'none', color: checked[key] ? 'var(--text-muted)' : 'inherit' }}>{t}</span>
                  </label>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
