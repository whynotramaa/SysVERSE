import 'server-only';

/** Magic link email. Without SMTP_URL the link goes to the server log, which is fine for local dev only. */
export async function sendMagicLink(to: string, url: string) {
  if (!process.env.SMTP_URL) {
    console.log(`[auth] magic link for ${to}: ${url}`);
    return { delivered: false };
  }
  const nodemailer = await import('nodemailer');
  const t = nodemailer.createTransport(process.env.SMTP_URL);
  await t.sendMail({
    from: process.env.MAIL_FROM ?? 'SysSim <login@localhost>',
    to,
    subject: 'Your SysSim sign-in link',
    text: `Sign in to SysSim:\n\n${url}\n\nThe link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.`,
  });
  return { delivered: true };
}

export async function sendMail(to: string, subject: string, text: string) {
  if (!process.env.SMTP_URL) {
    console.log(`[mail] to ${to}: ${subject}\n${text}`);
    return { delivered: false };
  }
  const nodemailer = await import('nodemailer');
  const t = nodemailer.createTransport(process.env.SMTP_URL);
  await t.sendMail({ from: process.env.MAIL_FROM ?? 'SysSim <login@localhost>', to, subject, text });
  return { delivered: true };
}
