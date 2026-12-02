export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const smtpUser = (
    process.env.SMTP_USER ||
    process.env.GMAIL_USER ||
    process.env.EMAIL_USER ||
    process.env.MAIL_USER ||
    ''
  ).trim();

  const smtpPass = (
    process.env.SMTP_PASS ||
    process.env.GMAIL_APP_PASSWORD ||
    process.env.GMAIL_PASS ||
    process.env.EMAIL_PASS ||
    process.env.MAIL_PASS ||
    ''
  ).trim();

  const smtpHost = (
    process.env.SMTP_HOST ||
    process.env.EMAIL_HOST ||
    process.env.MAIL_HOST ||
    (smtpUser.toLowerCase().includes('@gmail.com') || process.env.GMAIL_USER || process.env.GMAIL_APP_PASSWORD
      ? 'smtp.gmail.com'
      : '')
  ).trim();

  const apiKey = (
    process.env.EMAIL_API_KEY ||
    process.env.RESEND_API_KEY ||
    process.env.BREVO_API_KEY ||
    process.env.SENDGRID_API_KEY ||
    ''
  ).trim();

  const webhook = (process.env.EMAIL_WEBHOOK_URL || process.env.WEBHOOK_URL || '').trim();

  let provider = 'Sin configurar en servidor';
  let serverConfigured = false;

  if (apiKey.startsWith('re_') || process.env.RESEND_API_KEY) {
    provider = 'Resend (Variables de Servidor)';
    serverConfigured = true;
  } else if (apiKey.startsWith('xkeysib-') || process.env.BREVO_API_KEY) {
    provider = 'Brevo (Variables de Servidor)';
    serverConfigured = true;
  } else if (apiKey.startsWith('SG.') || process.env.SENDGRID_API_KEY) {
    provider = 'SendGrid (Variables de Servidor)';
    serverConfigured = true;
  } else if (smtpUser && smtpPass && smtpHost) {
    provider = `SMTP (${smtpHost})`;
    serverConfigured = true;
  } else if (webhook) {
    provider = 'Webhook (Variables de Servidor)';
    serverConfigured = true;
  }

  const defaultFrom = (
    process.env.EMAIL_FROM_ADDRESS ||
    smtpUser ||
    'administracion@marraque.es'
  ).trim();

  const defaultSignerAddress = (
    process.env.EMAIL_SIGNER_ADDRESS ||
    smtpUser ||
    defaultFrom ||
    'administracion@marraque.es'
  ).trim();

  const defaultReportRecipient = (
    process.env.DAILY_REPORT_EMAIL ||
    process.env.EMAIL_REPORT_TO ||
    process.env.REPORT_EMAIL ||
    defaultSignerAddress ||
    smtpUser ||
    defaultFrom ||
    'administracion@marraque.es'
  ).trim();

  return res.status(200).json({
    serverConfigured,
    provider,
    defaultFrom,
    defaultSignerAddress,
    defaultReportRecipient,
  });
}
