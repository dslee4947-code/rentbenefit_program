import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getGraphAccessToken } from './graphAuth.js';
import { getOrCreateTemplate } from '../controllers/mailTemplateController.js';

/**
 * 청구서 메일.
 *
 * 제목·본문·서명은 화면(청구서 > 메일 양식)에서 고친 값을 쓴다.
 * 서명은 회사에서 쓰던 그림을 그대로 붙인다. 글자로 다시 짜면 줄 간격이나 로고가 어긋난다.
 * 그림은 첨부로 보내고 본문에서 cid로 부른다. 외부 링크로 걸면 수신함에서 막히는 일이 잦다.
 */
const SIGNATURE_CONTENT_ID = 'rentbenefit-signature';
const LOGO_CONTENT_ID = 'rentbenefit-logo';

/** HTML에 그대로 넣으면 안 되는 문자를 바꾼다. 본문은 사람이 적는 글이라 <, & 가 들어올 수 있다. */
const escapeHtml = (text) => String(text ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

/**
 * 치환 항목을 실제 값으로 바꾼다. {{계약자}} 처럼 쓴다.
 *
 * @param {string} text 원문
 * @param {object} values 치환할 값들
 * @returns {string} 바뀐 글
 */
export const applyPlaceholders = (text, values = {}) => {
  return String(text ?? '').replace(/\{\{\s*([^}]+?)\s*\}\}/g, (whole, name) => {
    const v = values[name];
    return v === undefined || v === null ? whole : String(v);
  });
};

/** 메일에 붙일 로고를 읽는다. 없으면 로고 없이 보낸다(발송 자체를 막지 않는다). */
const readLogo = () => {
  const candidates = [
    // 서버 안에 둔 메일 로고가 먼저다. 운영 서버(Fly)에는 화면(client) 폴더가 없어 아래 후보로는 로고가 빠졌다.
    fileURLToPath(new URL('../assets/mail-logo.png', import.meta.url)),
    path.resolve(process.cwd(), '../client/public/logo.png'),
    path.resolve(process.cwd(), 'client/public/logo.png'),
    path.resolve(process.cwd(), '../client/dist/logo.png')
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) return fs.readFileSync(file);
    } catch { /* 다음 후보로 */ }
  }
  return null;
};

/**
 * 본문 HTML을 만든다. 사람이 적은 줄바꿈을 그대로 살린다.
 *
 * @param {string} body 본문 (여러 줄)
 * @param {'signature'|'logo'|null} tail 아래에 붙일 그림
 * @returns {string} HTML
 */
/**
 * 글자 서명: 점선 사이에 회사·담당자·연락처, 아래 맺음말. 첫 줄(회사명)은 굵게, 'E-mail:' 줄은 주소를 링크로.
 * 대표님이 늘 보내던 메일 모양 그대로다(2026-10-20).
 * @param {string} text 서명 여러 줄
 * @param {string} closing 맺음말
 */
const buildSignatureHtml = (text, closing) => {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  const dash = '<div style="color:#444">-----------------------------------------------------------------------------------</div>';
  const rows = lines.map((line, i) => {
    const mail = line.match(/^(E-mail:)\s*(\S+@\S+)/i);
    if (mail) {
      return `<div><span style="color:#2a9fd6">${escapeHtml(mail[1])}</span> <a href="mailto:${escapeHtml(mail[2])}" style="color:#1a5fb4">${escapeHtml(mail[2])}</a></div>`;
    }
    return `<div${i === 0 ? ' style="font-weight:700"' : ''}>${escapeHtml(line)}</div>`;
  }).join('');
  return `<div style="margin-top:20px;line-height:1.75">${dash}${rows}${dash}${closing ? `<div>${escapeHtml(closing)}</div>` : ''}</div>`;
};

const buildHtmlBody = (body, tail, { signatureHtml = '' } = {}) => {
  const paragraphs = String(body || '')
    .split(/\n{2,}/)
    .map((block) => `<p style="margin:0 0 16px">${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');

  let image = '';
  if (tail === 'signature') {
    image = `<div style="margin-top:24px"><img src="cid:${SIGNATURE_CONTENT_ID}" alt="" style="max-width:100%"></div>`;
  } else if (tail === 'logo') {
    image = `<p style="margin-top:12px"><img src="cid:${LOGO_CONTENT_ID}" alt="BENefit" style="width:420px;max-width:100%"></p>`;
  }

  return `
  <div style="font-family:'Malgun Gothic',sans-serif;font-size:14px;color:#222;line-height:1.7">
    ${paragraphs}
    ${signatureHtml}
    ${image}
  </div>
`;
};

/**
 * 청구서를 메일로 보낸다.
 *
 * Microsoft Graph의 앱 전용 토큰을 쓴다(아웃룩 동기화와 같은 Azure 앱).
 * 보내려면 그 앱에 Mail.Send 응용 프로그램 권한과 관리자 동의가 있어야 한다.
 * 없으면 Graph가 403을 주는데, 무엇이 부족한지 알 수 있게 그대로 알려 준다.
 *
 * @param {object} params
 * @param {string} params.to 받는 사람
 * @param {string} [params.subject] 제목. 주지 않으면 저장된 양식을 쓴다
 * @param {string} params.fileName 청구서 파일명
 * @param {Buffer} params.fileBuffer 청구서 파일
 * @param {Array<{fileName: string, buffer: Buffer}>} [params.extraFiles] 함께 보낼 서류(범칙금 고지서 등)
 * @param {object} [params.values] 제목·본문의 치환 값 ({{계약자}} 등)
 * @param {string} [params.cc] 참조
 * @param {string} [params.leadLine] 본문 맨 위에 붙일 안내 한 줄(예: 연장 계약 첫 청구 안내). 양식은 그대로 둔다
 * @param {string} [params.infoText] 본문 첫 문단 다음에 넣을 안내(비고·선납금·세금계산서). 양식은 그대로 둔다
 * @param {string} [params.mailSubject] 담당자가 발송 창에서 고친 제목. 주면 양식 대신 그대로 쓴다
 * @param {string} [params.mailBody] 담당자가 발송 창에서 고친 본문(인사말 포함, 서명 제외). 주면 양식 대신 그대로 쓴다
 */
export const sendInvoiceMail = async ({ to, subject, fileName, fileBuffer, extraFiles = [], values = {}, cc, leadLine, infoText, mailSubject, mailBody }) => {
  return sendTemplateMail({
    to,
    cc,
    subject,
    mailSubject,
    mailBody,
    values,
    leadLine,
    infoText,
    files: [{ fileName, buffer: fileBuffer, contentType: 'application/pdf' }, ...extraFiles],
    missingToMessage: '받는 사람 이메일이 없습니다. 법인 관리에서 청구 이메일을 먼저 등록해 주세요.'
  });
};

/**
 * 고지서 안내 메일.
 *
 * 고지서가 오면 먼저 고객에게 알린다. 기한 안에 직접 내면 청구하지 않고,
 * 안 내면 다음 달 렌트료에 얹어 청구한다. 그 순서가 실제 업무다.
 * 받는 곳은 계약에 적어 둔 범칙금 전용 메일(finesEmail)이다.
 *
 * @param {object} params
 * @param {string} params.to 받는 사람 (계약의 범칙금 메일)
 * @param {string} [params.cc] 참조 (범칙금 메일 2)
 * @param {string} params.fileName 고지서 파일명
 * @param {Buffer} params.fileBuffer 고지서 파일
 * @param {object} params.values 치환 값 ({{계약자}} {{차량번호}} {{종류}} {{위반일}} {{금액}} {{납부기한}})
 * @param {string} [params.templateKey] 처리 방식에 맞는 양식
 *   ('fine-notice' 대납 · 'fine-notice-driver' 고객납부 · 'fine-notice-transfer' 명의변경)
 * @param {Array<{fileName: string, buffer: Buffer}>} [params.extraFiles] 함께 붙일 서류(명의변경은 계약서)
 */
export const sendFineNoticeMail = async ({ to, cc, fileName, fileBuffer, values = {}, templateKey = 'fine-notice', extraFiles = [] }) => {
  return sendTemplateMail({
    to,
    cc,
    values,
    templateKey,
    files: [...(fileBuffer ? [{ fileName, buffer: fileBuffer }] : []), ...extraFiles],
    missingToMessage: '받는 사람 이메일이 없습니다. 계약서의 범칙금 E-MAIL을 먼저 등록해 주세요.'
  });
};

/**
 * 서류 메일 (계약종료 확인서 · 중도해지 정산서 · 계약사실 증명원 · 보증금·선수금 안내문). 담당자가 화면에서 버튼을 눌렀을 때만 나간다.
 *
 * @param {object} params
 * @param {string} params.to 받는 사람
 * @param {'contract-end'|'early-settlement'|'contract-fact'|'deposit-notice'} params.templateKey 양식 종류
 * @param {string} params.fileName PDF 파일명
 * @param {Buffer} params.fileBuffer PDF
 * @param {object} [params.values] 치환 값 (양식에 적힌 {{계약자}} {{계약번호}} {{차량번호}} 등)
 */
export const sendEndDocMail = async ({ to, templateKey, fileName, fileBuffer, values = {}, mailSubject, mailBody }) => {
  return sendTemplateMail({
    to,
    values,
    templateKey,
    mailSubject,
    mailBody,
    files: [{ fileName, buffer: fileBuffer, contentType: 'application/pdf' }],
    missingToMessage: '받는 사람 이메일이 없습니다. 법인 관리에서 청구 이메일을 먼저 등록해 주세요.'
  });
};

/**
 * 대폐차 신고서 메일 (증차·감차 공문 > 대폐차 신고). 제목·본문은 화면에서 적은 그대로, 서명은 회사 서명을 붙인다.
 * @param {{to: string, cc?: string, mailSubject: string, mailBody: string, files: Array<{fileName: string, buffer: Buffer, contentType?: string}>}} params
 */
/**
 * 연대보증서 메일(전자계약서 > 연대보증서). 제목·본문은 화면 발송 창에서 고친 그대로, 서명은 회사 서명을 붙인다.
 * @param {{to: string, cc?: string, mailSubject: string, mailBody: string, files: Array<{fileName: string, buffer: Buffer, contentType?: string}>}} params
 */
export const sendGuarantyMail = async ({ to, cc, mailSubject, mailBody, files }) => sendTemplateMail({ to, cc, mailSubject, mailBody, files });

export const sendScrapFilingMail = async ({ to, cc, mailSubject, mailBody, files }) => sendTemplateMail({ to, cc, mailSubject, mailBody, files });

/** 차량 인수 안내 메일(자금팀 > 인수 시 안내사항). 안내문 PDF와 자동차양도증명서를 붙인다. 화면 [메일 보내기]로만 나간다 */
export const sendTakeoverGuideMail = async ({ to, cc, mailSubject, mailBody, files }) => sendTemplateMail({ to, cc, mailSubject, mailBody, files });

/** 반납 후 손상 확인서 메일(자금팀 > 반납 시 안내사항). 화면 [보내기]로만 나간다(대표님 2026-12-16) */
export const sendDamageReportMail = async ({ to, cc, mailSubject, mailBody, files }) => sendTemplateMail({ to, cc, mailSubject, mailBody, files });

/** 견적서 메일. 견적서 화면 [메일 보내기] 창에서 [보내기]를 눌렀을 때만 나간다(대표님 2026-12-15) */
export const sendQuoteMail = async ({ to, cc, mailSubject, mailBody, files }) => sendTemplateMail({ to, cc, mailSubject, mailBody, files });

/** 미납 고객 안내 메일(1차 안내·2차 최종 통보·3차 해지 통보). 화면 [보내기]로만 나간다 */
export const sendUnpaidNoticeMail = async ({ to, cc, mailSubject, mailBody }) => sendTemplateMail({ to, cc, mailSubject, mailBody });

/**
 * 청구서·안내 메일을 보내는 계정. 고객이 받는 메일의 보내는 사람이다(대표님 지정 2026-10-19: rent@sdibenefit.com).
 * 예전에는 설정이 없으면 연락처 동기화 계정(as@)으로 보냈는데, 고객에게 엉뚱한 주소로 나가므로 rent@로 고정한다.
 */
const invoiceSender = () => process.env.INVOICE_SENDER_EMAIL || 'rent@sdibenefit.com';

/** 본문 첫 문단('청구서 보내드립니다') 다음에 안내를 끼운다. 맺음말 뒤에 붙으면 어색하다. */
export const insertAfterFirstParagraph = (body, info) => {
  if (!info) return body;
  const [first, ...rest] = String(body || '').replace(/\r\n/g, '\n').split(/\n{2,}/);
  return [first, info, ...rest].filter((x) => x.trim()).join('\n\n');
};

/**
 * 저장된 양식으로 제목과 본문(인사말 포함, 서명 제외)을 만든다. 발송 창의 미리보기와 실제 발송이 같은 글을 쓴다.
 * @returns {Promise<{subject: string, body: string, signatureSource: object}>}
 */
const composeTemplateMail = async ({ subject, values = {}, templateKey = 'invoice', leadLine, infoText }) => {
  const template = await getOrCreateTemplate(templateKey);
  // 서명은 종류가 달라도 같은 회사 서명이다. 청구서 양식에 올려 둔 것을 함께 쓴다.
  const signatureSource = templateKey === 'invoice' ? template : await getOrCreateTemplate('invoice');
  const templated = insertAfterFirstParagraph(applyPlaceholders(template.body, values), infoText);
  const main = leadLine ? [leadLine, '', templated].join('\n') : templated;
  return {
    subject: applyPlaceholders(subject || template.subject, values),
    body: [applyPlaceholders(signatureSource.greeting || '', values), main].filter(Boolean).join('\n\n'),
    signatureSource
  };
};

/**
 * 서류 메일(보증금 안내 등)을 보내기 전에 보여 줄 제목·본문. 담당자가 확인·수정한 글이 그대로 나간다.
 * @returns {Promise<{subject: string, body: string, signature: string}>}
 */
export const draftDocMail = async ({ templateKey, values }) => {
  const { subject, body, signatureSource } = await composeTemplateMail({ templateKey, values });
  const signature = signatureSource.signature?.data?.length
    ? '(등록한 서명 그림이 붙습니다)'
    : [signatureSource.signatureText, signatureSource.closingLine].filter(Boolean).join('\n');
  return { subject, body, signature };
};

/**
 * 청구 메일을 보내기 전에 보여 줄 제목·본문. 서명은 고치지 않고 아래에 그대로 붙으므로 따로 준다.
 * @returns {Promise<{subject: string, body: string, signature: string}>}
 */
export const draftInvoiceMail = async ({ values, leadLine, infoText }) => {
  const { subject, body, signatureSource } = await composeTemplateMail({ values, leadLine, infoText });
  const signature = signatureSource.signature?.data?.length
    ? '(등록한 서명 그림이 붙습니다)'
    : [signatureSource.signatureText, signatureSource.closingLine].filter(Boolean).join('\n');
  return { subject, body, signature };
};

/**
 * 저장된 양식으로 메일을 보낸다. 청구서와 고지서 안내가 같은 길을 쓴다.
 *
 * Microsoft Graph의 앱 전용 토큰을 쓴다(아웃룩 동기화와 같은 Azure 앱).
 * 보내려면 그 앱에 Mail.Send 응용 프로그램 권한과 관리자 동의가 있어야 한다.
 *
 * @param {object} params
 * @param {string} params.to 받는 사람
 * @param {string} [params.cc] 참조
 * @param {string} [params.subject] 제목. 주지 않으면 저장된 양식을 쓴다
 * @param {object} [params.values] 치환 값
 * @param {string} [params.templateKey] 양식 종류
 * @param {Array<{fileName: string, buffer: Buffer, contentType?: string}>} [params.files] 붙일 파일
 * @param {string} [params.missingToMessage] 받는 사람이 없을 때 알릴 말
 * @param {string} [params.leadLine] 본문 맨 위에 붙일 안내 한 줄
 */
const sendTemplateMail = async ({ to, cc, subject, values = {}, templateKey = 'invoice', files = [], missingToMessage, leadLine, infoText, mailSubject, mailBody }) => {
  if (!to) throw new Error(missingToMessage || '받는 사람 이메일이 없습니다.');

  const sender = invoiceSender();

  const composed = await composeTemplateMail({ subject, values, templateKey, leadLine, infoText });
  const { signatureSource } = composed;
  // 제목에 줄바꿈이 들어가면 메일 제목이 깨진다
  const finalSubject = (mailSubject || '').replace(/[\r\n]+/g, ' ').trim() || composed.subject;
  const finalBody = (mailBody || '').trim() ? mailBody.replace(/\r\n/g, '\n').trim() : composed.body;

  const token = await getGraphAccessToken();

  const attachments = files.map((f) => ({
    '@odata.type': '#microsoft.graph.fileAttachment',
    name: f.fileName,
    ...(f.contentType ? { contentType: f.contentType } : {}),
    contentBytes: f.buffer.toString('base64')
  }));

  // 서명 이미지를 올려 두었으면 그것만 붙인다(그 안에 이미 로고가 들어 있다).
  // 없을 때만 예전처럼 로고를 붙인다.
  let tail = null;
  const signature = signatureSource.signature;
  if (signature?.data?.length) {
    attachments.push({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name: signature.fileName || 'signature.png',
      contentType: signature.contentType || 'image/png',
      contentBytes: Buffer.from(signature.data).toString('base64'),
      isInline: true,
      contentId: SIGNATURE_CONTENT_ID
    });
    tail = 'signature';
  } else {
    const logo = readLogo();
    if (logo) {
      attachments.push({
        '@odata.type': '#microsoft.graph.fileAttachment',
        name: 'logo.png',
        contentType: 'image/png',
        contentBytes: logo.toString('base64'),
        isInline: true,
        contentId: LOGO_CONTENT_ID
      });
      tail = 'logo';
    }
  }

  const message = {
    message: {
      subject: finalSubject,
      // 서명 이미지를 올렸으면 그 이미지가 서명이다. 없으면 인사말·글자 서명·로고로 늘 보내던 모양을 만든다.
      body: {
        contentType: 'HTML',
        content: buildHtmlBody(finalBody, tail, {
          signatureHtml: tail === 'signature' ? '' : buildSignatureHtml(signatureSource.signatureText, signatureSource.closingLine)
        })
      },
      toRecipients: [{ emailAddress: { address: to } }],
      ...(cc ? { ccRecipients: [{ emailAddress: { address: cc } }] } : {}),
      attachments
    },
    saveToSentItems: true
  };

  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(message)
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    if (res.status === 403) {
      throw new Error('메일 발송 권한이 없습니다. Azure 앱에 Mail.Send 응용 프로그램 권한과 관리자 동의가 필요합니다.');
    }
    throw new Error(`메일 발송에 실패했습니다. (Graph ${res.status}) ${detail.slice(0, 300)}`);
  }

  return { sender, to, subject: finalSubject };
};

/**
 * 우리 직원에게 보내는 알림 메일(양식·서명 없이 본문만).
 *
 * 받는 곳은 청구서를 보내는 회사 메일함 자신이다. 담당자가 이미 매일 보는 메일함이라
 * 따로 받는 사람을 설정하지 않아도 되고, 담당자가 바뀌어도 알림이 끊기지 않는다.
 * INTERNAL_NOTICE_EMAIL을 두면 그 주소로 보낸다(쉼표로 여럿).
 *
 * @param {object} params
 * @param {string} params.subject 제목
 * @param {string} params.html 본문 HTML
 */
export const sendInternalMail = async ({ subject, html }) => {
  // 담당자 알림 메일은 보내지 않는다(2026-10-30, 2026-11-03 대표님 — 프로그램 자동 메일 모두 끔).
  // 예전 코드가 다시 부르더라도 나가지 않게 여기서 막는다.
  console.log(`[알림 메일] 보내지 않음: ${subject}`);
  return { to: [], skipped: true };
  // eslint-disable-next-line no-unreachable
  const sender = invoiceSender();
  const toList = String(process.env.INTERNAL_NOTICE_EMAIL || sender).split(',').map((x) => x.trim()).filter(Boolean);

  const token = await getGraphAccessToken();
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject,
        body: { contentType: 'HTML', content: html },
        toRecipients: toList.map((address) => ({ emailAddress: { address } }))
      },
      saveToSentItems: false
    })
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`알림 메일을 보내지 못했습니다. (Graph ${res.status}) ${detail.slice(0, 200)}`);
  }
  return { to: toList };
};

/**
 * 비밀번호 찾기 인증번호 메일. 사용자가 로그인 화면에서 [인증번호 받기]를 눌렀을 때만 나간다.
 * 청구서와 같은 보내는 계정(rent@)을 쓰고, 보낸편지함에는 남기지 않는다.
 *
 * @param {object} params
 * @param {string} params.to 받는 사람(계정 이메일)
 * @param {string} params.name 사용자 이름
 * @param {string} params.code 6자리 인증번호
 */
export const sendPasswordResetMail = async ({ to, name, code }) => {
  const sender = invoiceSender();
  const token = await getGraphAccessToken();
  const html = [
    `<p>${escapeHtml(name)} 님, 렌트베네핏 프로그램 비밀번호 찾기 인증번호입니다.</p>`,
    `<p style="font-size:22px;font-weight:700;letter-spacing:4px">${escapeHtml(code)}</p>`,
    '<p>10분 안에 로그인 화면에 입력해 주세요. 직접 요청하지 않으셨다면 이 메일은 무시하셔도 됩니다.</p>',
    '<p>㈜렌트베네핏</p>'
  ].join('');
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject: '[렌트베네핏] 비밀번호 찾기 인증번호',
        body: { contentType: 'HTML', content: html },
        toRecipients: [{ emailAddress: { address: to } }]
      },
      saveToSentItems: false
    })
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`인증번호 메일을 보내지 못했습니다. (Graph ${res.status}) ${detail.slice(0, 200)}`);
  }
};
