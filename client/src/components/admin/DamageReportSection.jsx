import { useLayoutEffect, useRef, useState } from 'react';
import { Printer, Copy, X, Mail, Camera, Plus, Trash2 } from 'lucide-react';
import { DAMAGE_POSITIONS, MAX_DAMAGES, damageLacking, damageReportText, defaultDamageBasis } from '../../utils/damageReport.js';
import { printFitted, makeFittedPdf } from '../../utils/printFit.js';
import DamageReportSheet, { MarkedPhoto } from './DamageReportSheet.jsx';

const API_HOST = import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? '' : `http://${window.location.hostname}:5000`);
const todayYmd = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
// 첫 쪽에 글이 들어갈 수 있는 높이(A4 1120px에서 위 여백과 아래 회사명 자리를 뺀 것)
const FIRST_PAGE_H = 1025;
let seq = 0;
const newDamage = () => ({ id: ++seq, pos: '앞_운전석', part: '', state: '', photos: [] });

/** 핸드폰 사진은 한 장에 5MB가 넘고 옆으로 누워 있기도 하다. 바로 세워 긴 변 1,600px로 줄인다 */
const readPhoto = async (file) => {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return { id: ++seq, src: c.toDataURL('image/jpeg', 0.88), ratio: c.width / c.height, when: '반납', mark: null, size: '보통' };
};

/**
 * 반납 후 손상 확인서 만들기(대표님 2026-12-16). 반납 시 안내사항 화면 맨 아래에 붙는다.
 * 고객·차량·담당자는 위 안내문 칸의 값을 쓴다. 계약에 없는 단기렌트 차도 손으로 적어 만들 수 있다.
 * 메일은 창에서 [보내기]를 눌렀을 때만 나간다.
 * @param {{ base: object, car?: object, contract?: object, showToast?: Function }} props
 */
export default function DamageReportSection({ base, car, contract, showToast }) {
  const [f, setF] = useState({ returnDate: '', deliveryDate: null, mileage: '', amount: '', basis: null });
  const [damages, setDamages] = useState(() => [newDamage()]);
  const [mail, setMail] = useState(null);
  const [busy, setBusy] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const sheetRef = useRef(null);
  const bodyRef = useRef(null);

  const deductible = car?.insurance?.deductible || '';
  const doc = {
    ...f,
    party: base.party,
    plateNo: base.plateNo,
    carModel: base.carModel,
    manager: base.manager,
    issueDate: todayYmd(),
    deliveryDate: f.deliveryDate ?? (car?.deliveryDate || ''),
    deductible,
    damages
  };
  const lacking = damageLacking(doc);

  // 글이 길어 첫 쪽을 넘으면 종이에서 잘린다. 잘린 채 나가지 않게 막는다
  useLayoutEffect(() => {
    setOverflow((bodyRef.current?.offsetHeight || 0) > FIRST_PAGE_H);
  }, [f, damages, base, deductible]);

  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const setNumber = (k) => (e) => {
    const n = e.target.value.replace(/[^\d]/g, '');
    setF((v) => ({ ...v, [k]: n ? Number(n).toLocaleString('ko-KR') : '' }));
  };
  const patch = (id, p) => setDamages((ds) => ds.map((d) => (d.id === id ? { ...d, ...p } : d)));
  const editPhotos = (id, fn) => setDamages((ds) => ds.map((d) => (d.id === id ? { ...d, photos: fn(d.photos) } : d)));
  const patchPhoto = (id, pid, p) => editPhotos(id, (list) => list.map((x) => (x.id === pid ? { ...x, ...p } : x)));
  const addPhotos = async (id, files) => {
    const added = [];
    for (const file of files) {
      try {
        added.push(await readPhoto(file));
      } catch {
        showToast?.(`${file.name}: 열 수 없는 사진입니다. JPG나 PNG로 바꿔 올려 주세요.`, 'error');
      }
    }
    if (added.length) editPhotos(id, (list) => [...list, ...added]);
  };

  const ready = () => {
    if (lacking.length) { showToast?.(`먼저 채워 주세요: ${lacking.join(', ')}`, 'error'); return false; }
    if (overflow) { showToast?.('글이 길어 첫 쪽을 넘습니다. 손상 상태나 청구 근거를 줄여 주세요.', 'error'); return false; }
    return true;
  };
  const name = `반납손상확인서_${doc.party || '고객'}_${doc.plateNo || ''}`.replace(/\s+/g, '');
  const fileName = `${name}_${todayYmd()}.pdf`;
  const makePdf = () => makeFittedPdf(sheetRef.current, { orientation: 'portrait', marginMm: 0, imageType: 'jpeg' });

  const print = async () => {
    if (!ready()) return;
    // 이 화면에는 반납 안내문도 있다. 인쇄하는 동안만 안내문을 숨기고 확인서를 찍는다(ReturnGuideView의 PRINT_CSS)
    const done = () => {
      document.body.classList.remove('print-damage');
      window.removeEventListener('afterprint', done);
    };
    document.body.classList.add('print-damage');
    window.addEventListener('afterprint', done);
    printFitted(sheetRef.current, { orientation: 'portrait', marginMm: 0, onePage: false, title: name });
    // 인쇄한 확인서도 안내문과 같은 폴더(08.계약만료시준비서류 > 차량번호)에 남긴다. 저장이 안 돼도 인쇄는 그대로다
    try {
      const fd = new FormData();
      fd.append('file', await makePdf(), 'damage.pdf');
      fd.append('kind', 'expiry');
      fd.append('partyName', doc.party.trim());
      fd.append('subFolder', doc.plateNo.trim());
      fd.append('fileName', fileName);
      const data = await fetch(`${API_HOST}/api/documents/save`, { method: 'POST', body: fd }).then((r) => r.json());
      showToast?.(data.message || (data.success ? '확인서를 폴더에 저장했습니다.' : '확인서 파일을 남기지 못했습니다.'), data.success ? 'success' : 'warning');
    } catch {
      showToast?.('확인서 파일을 폴더에 남기지 못했습니다.', 'warning');
    }
  };

  const copyText = async () => {
    if (!ready()) return;
    try {
      await navigator.clipboard.writeText(damageReportText(doc, false));
      showToast?.('문자·카카오톡에 붙여 넣을 문구를 복사했습니다.', 'success');
    } catch {
      showToast?.('복사하지 못했습니다. 브라우저가 클립보드를 막았는지 확인해 주세요.', 'error');
    }
  };

  const openMail = () => {
    if (!ready()) return;
    setMail({
      to: contract?.ending?.mailTo || contract?.to || '',
      cc: '',
      subject: `[㈜렌트베네핏] ${doc.carModel ? `${doc.carModel} ` : ''}${doc.plateNo} 반납 차량 손상 확인서`,
      body: damageReportText(doc)
    });
  };
  const sendMail = async () => {
    if (!isEmail(mail.to)) { showToast?.('받는 사람 이메일을 확인해 주세요.', 'error'); return; }
    if (mail.cc.trim() && !isEmail(mail.cc)) { showToast?.('참조 이메일을 확인해 주세요. 한 주소만 적을 수 있습니다.', 'error'); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', new File([await makePdf()], fileName, { type: 'application/pdf' }));
      ['to', 'cc', 'subject', 'body'].forEach((k) => fd.append(k, mail[k].trim()));
      fd.append('partyName', doc.party.trim());
      fd.append('plateNo', doc.plateNo.trim());
      if (contract?.contractId) fd.append('contractId', contract.contractId);
      const data = await fetch(`${API_HOST}/api/delivery-docs/damage-report/send`, { method: 'POST', body: fd }).then((r) => r.json()).catch(() => null);
      if (!data?.success) { showToast?.(data?.message || '메일을 보내지 못했습니다.', 'error'); return; }
      showToast?.(data.message, 'success');
      setMail(null);
    } catch (e) {
      showToast?.(`메일을 보내지 못했습니다: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const btn = (bg, color = '#fff') => ({ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem', background: bg, color, border: bg === '#fff' ? '1px solid var(--border-color)' : 'none', borderRadius: '6px', padding: '0.5rem 0.8rem', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer' });
  const input = { width: '100%', padding: '0.45rem 0.55rem', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.88rem', boxSizing: 'border-box' };
  const card = { background: '#fff', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.9rem 1.2rem' };
  const label = { fontWeight: 700, marginBottom: '0.2rem', fontSize: '0.88rem' };
  const link = { border: 'none', background: 'none', color: '#2563eb', cursor: 'pointer', fontWeight: 700, padding: 0, fontSize: '0.85rem' };
  const danger = { ...link, color: '#b91c1c' };

  return (
    <div id="damage-report" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div className="no-print" style={card}>
        <div style={{ fontWeight: 800, fontSize: '1rem', marginBottom: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Camera size={18} /> 반납 후 손상 확인서
        </div>
        <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.6 }}>
          차를 돌려받고 손상이 있을 때 고객에게 보내는 서류입니다. 고객·차량·담당자는 <b>맨 위에서 찾은 계약</b>(또는 안내문 칸에 적은 값)을 씁니다.
          올린 사진은 이 화면에만 있으므로 <b>나가기 전에 인쇄·PDF나 메일로 마무리</b>해 주세요.
        </div>
      </div>

      <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div className="no-print" style={{ ...card, width: '340px', maxWidth: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '0.7rem', fontSize: '0.88rem' }}>
          <div><b>{doc.party || '임차인명 없음'}</b> <span style={{ color: 'var(--text-muted)' }}>{[doc.plateNo, doc.carModel].filter(Boolean).join(' · ') || '차량 없음'}</span></div>
          <label><div style={label}>실제 반납일</div><input type="date" value={f.returnDate} onChange={set('returnDate')} style={input} /></label>
          <label><div style={label}>출고일</div><input type="date" value={doc.deliveryDate} onChange={set('deliveryDate')} style={input} /></label>
          <label><div style={label}>반납 때 주행거리(km)</div><input inputMode="numeric" value={f.mileage} onChange={setNumber('mileage')} style={input} /></label>

          {damages.map((d, i) => (
            <div key={d.id} style={{ border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.7rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <b>손상 {i + 1}</b>
                {damages.length > 1 && <button type="button" onClick={() => setDamages((ds) => ds.filter((x) => x.id !== d.id))} style={danger}><Trash2 size={13} /> 빼기</button>}
              </div>
              <label>
                <div style={label}>위치</div>
                <select value={d.pos} onChange={(e) => patch(d.id, { pos: e.target.value })} style={input}>
                  {Object.entries(DAMAGE_POSITIONS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
                </select>
              </label>
              <label>
                <div style={label}>손상 부위</div>
                <input value={d.part} maxLength={40} placeholder="예: 앞 범퍼 조수석 쪽 몰딩" onChange={(e) => patch(d.id, { part: e.target.value })} style={input} />
              </label>
              <label>
                <div style={label}>손상 상태</div>
                <textarea value={d.state} maxLength={120} rows={2} placeholder="예: 가로로 길게 깨져 끝부분이 벌어져 있음" onChange={(e) => patch(d.id, { state: e.target.value })} style={{ ...input, resize: 'vertical', fontFamily: 'inherit' }} />
              </label>
              <label style={{ ...btn('#fff', 'var(--text-main)'), position: 'relative' }}>
                <Camera size={14} /> 사진 올리기 (여러 장)
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  aria-label={`손상 ${i + 1} 사진`}
                  onChange={(e) => { const files = [...e.target.files]; e.target.value = ''; addPhotos(d.id, files); }}
                  style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%' }}
                />
              </label>
              {d.photos.length > 0 && <div style={{ color: 'var(--text-muted)' }}>사진에서 손상된 곳을 누르면 빨간 동그라미가 찍힙니다.</div>}
              {d.photos.map((ph) => (
                <div key={ph.id}>
                  <MarkedPhoto photo={ph} w={270} h={270} onPick={(mark) => patchPhoto(d.id, ph.id, { mark })} />
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.3rem', flexWrap: 'wrap' }}>
                    <select aria-label="찍은 때" value={ph.when} onChange={(e) => patchPhoto(d.id, ph.id, { when: e.target.value })} style={{ ...input, width: 'auto' }}>
                      <option value="반납">반납 때</option>
                      <option value="출고">출고 때</option>
                    </select>
                    {ph.mark && (
                      <>
                        <select aria-label="동그라미 크기" value={ph.size} onChange={(e) => patchPhoto(d.id, ph.id, { size: e.target.value })} style={{ ...input, width: 'auto' }}>
                          {['작게', '보통', '크게'].map((k) => <option key={k}>{k}</option>)}
                        </select>
                        <button type="button" onClick={() => patchPhoto(d.id, ph.id, { mark: null })} style={link}>표시 지우기</button>
                      </>
                    )}
                    <button type="button" onClick={() => editPhotos(d.id, (list) => list.filter((x) => x.id !== ph.id))} style={danger}>사진 빼기</button>
                  </div>
                </div>
              ))}
            </div>
          ))}
          {damages.length < MAX_DAMAGES && (
            <button type="button" onClick={() => setDamages((ds) => [...ds, newDamage()])} style={btn('#fff', 'var(--text-main)')}><Plus size={14} /> 손상 부위 추가</button>
          )}

          <label><div style={label}>청구 금액(원)</div><input inputMode="numeric" value={f.amount} placeholder="비우면 '수리 견적 확인 후 안내'" onChange={setNumber('amount')} style={input} /></label>
          <div style={{ color: '#4b5563', lineHeight: 1.5 }}>
            {deductible ? `이 계약의 고객부담금은 사고 1건당 ${deductible}입니다. ` : '계약서의 면책금(고객부담금)을 확인해 주세요. '}
            손상 부위 수가 아니라 사고 건수로 세고, 수리비가 더 적으면 실제 수리비를 적습니다.
          </div>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={label}>청구 근거</span>
              {typeof f.basis === 'string' && <button type="button" onClick={() => setF((v) => ({ ...v, basis: null }))} style={link}>기본 문구로</button>}
            </div>
            <textarea aria-label="청구 근거" value={typeof f.basis === 'string' ? f.basis : defaultDamageBasis(deductible).join('\n')} onChange={set('basis')} rows={7} style={{ ...input, resize: 'vertical', lineHeight: 1.5, fontFamily: 'inherit' }} />
          </div>

          {lacking.length > 0 && <div style={{ background: '#fef3c7', color: '#78350f', borderRadius: '6px', padding: '0.5rem 0.7rem', lineHeight: 1.5 }}>채울 것: {lacking.join(', ')}</div>}
          {overflow && <div style={{ background: '#fee2e2', color: '#991b1b', borderRadius: '6px', padding: '0.5rem 0.7rem' }}>글이 길어 첫 쪽을 넘습니다. 줄여 주세요.</div>}
          <button type="button" onClick={openMail} style={btn('#047857')}><Mail size={14} /> 메일 보내기</button>
          <button type="button" onClick={print} style={btn('var(--primary)')}><Printer size={14} /> 확인서 인쇄·PDF</button>
          <button type="button" onClick={copyText} style={btn('#fff', 'var(--text-main)')}><Copy size={14} /> 문자용 문구 복사</button>
        </div>

        <div className="damage-report-preview" style={{ flex: 1, minWidth: '300px', background: '#e5e7eb', borderRadius: '8px', padding: '0.8rem', overflowX: 'auto' }}>
          <DamageReportSheet doc={doc} innerRef={sheetRef} bodyRef={bodyRef} />
        </div>
      </div>

      {mail && (
        <div className="no-print" role="dialog" aria-modal="true" aria-label="손상 확인서 메일" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div style={{ ...card, width: '640px', maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.6rem', fontSize: '0.88rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <b style={{ fontSize: '1rem' }}>손상 확인서 메일</b>
              <button type="button" onClick={() => !busy && setMail(null)} aria-label="닫기" style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
            </div>
            {[['to', '받는 사람'], ['cc', '참조 (선택, 한 주소)'], ['subject', '제목']].map(([k, t]) => (
              <label key={k}>
                <div style={label}>{t}</div>
                <input value={mail[k]} onChange={(e) => setMail((m) => ({ ...m, [k]: e.target.value }))} style={input} />
              </label>
            ))}
            <label>
              <div style={label}>본문 <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>(아래에 회사 서명이 붙습니다)</span></div>
              <textarea value={mail.body} onChange={(e) => setMail((m) => ({ ...m, body: e.target.value }))} rows={14} style={{ ...input, resize: 'vertical', lineHeight: 1.5, fontFamily: 'inherit' }} />
            </label>
            <div style={{ background: '#f3f4f6', borderRadius: '6px', padding: '0.5rem 0.7rem' }}><b>첨부</b> {fileName}</div>
            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setMail(null)} disabled={busy} style={btn('#fff', 'var(--text-muted)')}>취소</button>
              <button type="button" onClick={sendMail} disabled={busy} style={{ ...btn('#047857'), opacity: busy ? 0.6 : 1 }}><Mail size={14} /> {busy ? '보내는 중…' : '보내기'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
