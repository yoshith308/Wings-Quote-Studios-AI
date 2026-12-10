import {
  clearCachedGmailAccessToken,
  getCachedGmailAccessToken,
  requestGmailAccessToken,
} from './firebase';

function toBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function toBase64Url(input: string): string {
  return toBase64Utf8(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function wrapBase64(b64: string, lineLength = 76): string {
  const chunks: string[] = [];
  for (let i = 0; i < b64.length; i += lineLength) {
    chunks.push(b64.slice(i, i + lineLength));
  }
  return chunks.join('\r\n');
}

function encodeRfc2047Utf8(text: string): string {
  const clean = text.replace(/[\r\n]+/g, ' ').trim();
  return `=?UTF-8?B?${toBase64Utf8(clean)}?=`;
}

async function postGmailMessage(raw: string, token: string): Promise<Response> {
  return fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });
}

export async function sendQuotationViaGmail(params: {
  to: string;
  subject: string;
  bodyText: string;
  pdfBase64?: string;
  pdfFilename?: string;
}): Promise<{ id: string }> {
  let token = getCachedGmailAccessToken();
  if (!token) {
    token = await requestGmailAccessToken();
  }
  if (!token) {
    throw new Error('Gmail authorization is required to send emails directly.');
  }

  const boundary = `wings_boundary_${Date.now()}`;
  const encodedBody = wrapBase64(toBase64Utf8(params.bodyText));
  const lines: string[] = [
    `To: ${params.to.replace(/[\r\n]+/g, ' ').trim()}`,
    `Subject: ${encodeRfc2047Utf8(params.subject)}`,
    'MIME-Version: 1.0',
  ];

  if (params.pdfBase64 && params.pdfFilename) {
    const safeFilename = params.pdfFilename.replace(/["\r\n]/g, '');
    lines.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
    lines.push('');
    lines.push(`--${boundary}`);
    lines.push('Content-Type: text/plain; charset="UTF-8"');
    lines.push('Content-Transfer-Encoding: base64');
    lines.push('');
    lines.push(encodedBody);
    lines.push('');
    lines.push(`--${boundary}`);
    lines.push(`Content-Type: application/pdf; name="${safeFilename}"`);
    lines.push('Content-Transfer-Encoding: base64');
    lines.push(`Content-Disposition: attachment; filename="${safeFilename}"`);
    lines.push('');
    lines.push(params.pdfBase64);
    lines.push(`--${boundary}--`);
  } else {
    lines.push('Content-Type: text/plain; charset="UTF-8"');
    lines.push('Content-Transfer-Encoding: base64');
    lines.push('');
    lines.push(encodedBody);
  }

  const raw = toBase64Url(lines.join('\r\n'));

  let res = await postGmailMessage(raw, token);

  // On HTTP 401 (expired/revoked OAuth token), clear cache, refresh once, and retry
  if (res.status === 401) {
    clearCachedGmailAccessToken();
    const freshToken = await requestGmailAccessToken();
    if (!freshToken) {
      throw new Error('Gmail session expired. Please re-authorize Gmail to send this quotation.');
    }
    res = await postGmailMessage(raw, freshToken);
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gmail send failed (${res.status}): ${errText}`);
  }

  return (await res.json()) as { id: string };
}
