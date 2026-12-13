import 'server-only';

const FROM = () => process.env.MAIL_FROM ?? 'SysSim <login@localhost>';

/** Sends through Resend. Without RESEND_API_KEY nothing leaves the server; the caller decides what dev does. */
async function send(to: string, subject: string, text: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log(`[mail] to ${to}: ${subject}\n${text}`);
    return { delivered: false };
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: FROM(), to: [to], subject, text }),
  });
  if (!r.ok) throw new Error(`Email provider refused the message (${r.status}).`);
  return { delivered: true };
}

export const sendMail = send;

export const sendLoginCode = (to: string, code: string) =>
  send(to, `${code} is your SysSim sign-in code`, `Your SysSim sign-in code is ${code}\n\nIt works once and expires in 10 minutes. If you didn't ask for it, ignore this email.`);
