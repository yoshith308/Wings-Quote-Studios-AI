import { getCachedGmailAccessToken, requestGmailAccessToken } from './firebase';

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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
  const lines: string[] = [
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    'MIME-Version: 1.0',
  ];

  if (params.pdfBase64 && params.pdfFilename) {
    lines.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
    lines.push('');
    lines.push(`--${boundary}`);
    lines.push('Content-Type: text/plain; charset="UTF-8"');
    lines.push('Content-Transfer-Encoding: 7bit');
    lines.push('');
    lines.push(params.bodyText);
    lines.push('');
    lines.push(`--${boundary}`);
    lines.push(`Content-Type: application/pdf; name="${params.pdfFilename}"`);
    lines.push('Content-Transfer-Encoding: base64');
    lines.push(`Content-Disposition: attachment; filename="${params.pdfFilename}"`);
    lines.push('');
    lines.push(params.pdfBase64);
    lines.push(`--${boundary}--`);
  } else {
    lines.push('Content-Type: text/plain; charset="UTF-8"');
    lines.push('');
    lines.push(params.bodyText);
  }

  const raw = toBase64Url(lines.join('\r\n'));

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gmail send failed (${res.status}): ${errText}`);
  }

  return (await res.json()) as { id: string };
}
