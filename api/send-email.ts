interface EmailAttachmentInput {
  filename: string;
  content: string; // base64 (with or without data:...;base64, prefix)
  contentType?: string;
  cid?: string;
}

interface SmtpConfigInput {
  host?: string;
  port?: number | string;
  secure?: boolean;
  user?: string;
  pass?: string;
}

function isBlockedWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return true;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      host.startsWith('169.254.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

function parseRecipientList(rawTo: string | string[]): string[] {
  const rawList = Array.isArray(rawTo) ? rawTo : String(rawTo).split(/[,;]+/);
  return rawList
    .map((item) => item.trim())
    .filter((item) => item.length > 3 && item.includes('@'));
}

function stripBase64Prefix(b64: string): string {
  if (!b64) return '';
  const idx = b64.indexOf('base64,');
  return idx !== -1 ? b64.slice(idx + 7).trim() : b64.trim();
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    let body = req.body;
    if (typeof Buffer !== 'undefined' && Buffer.isBuffer(body)) {
      body = body.toString('utf8');
    }
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        // ignore
      }
    }

    const {
      to: rawTo,
      from,
      subject,
      html,
      text,
      webhookUrl,
      apiKey,
      smtpConfig,
      attachments,
    } = (body || {}) as {
      to?: string | string[];
      from?: string;
      subject?: string;
      html?: string;
      text?: string;
      webhookUrl?: string;
      apiKey?: string;
      smtpConfig?: SmtpConfigInput;
      attachments?: EmailAttachmentInput[];
    };

    const smtpUser = (
      smtpConfig?.user ||
      process.env.SMTP_USER ||
      process.env.GMAIL_USER ||
      process.env.EMAIL_USER ||
      process.env.MAIL_USER ||
      ''
    ).trim();

    const smtpPass = (
      smtpConfig?.pass ||
      process.env.SMTP_PASS ||
      process.env.GMAIL_APP_PASSWORD ||
      process.env.GMAIL_PASS ||
      process.env.EMAIL_PASS ||
      process.env.MAIL_PASS ||
      ''
    ).trim();

    const rawHost = (
      smtpConfig?.host ||
      process.env.SMTP_HOST ||
      process.env.EMAIL_HOST ||
      process.env.MAIL_HOST ||
      ''
    ).trim();

    const smtpHost =
      rawHost ||
      (smtpUser.toLowerCase().includes('@gmail.com') || process.env.GMAIL_USER || process.env.GMAIL_APP_PASSWORD
        ? 'smtp.gmail.com'
        : '');

    const defaultPort = smtpHost.includes('gmail') ? 465 : 587;
    const smtpPort = Number(smtpConfig?.port || process.env.SMTP_PORT || process.env.EMAIL_PORT || process.env.MAIL_PORT || defaultPort) || defaultPort;
    const smtpSecure =
      smtpConfig?.secure !== undefined
        ? Boolean(smtpConfig.secure)
        : process.env.SMTP_SECURE !== undefined
        ? process.env.SMTP_SECURE === 'true'
        : smtpPort === 465;

    const fromAddress = (
      from ||
      process.env.EMAIL_FROM_ADDRESS ||
      smtpUser ||
      'administracion@marraque.es'
    ).trim();

    // Resolver destinatarios (incluye soporte para marcadores por defecto en servidor)
    let resolvedRawTo: string | string[] | undefined = rawTo;
    if (rawTo === '__DEFAULT_REPORT_RECIPIENT__') {
      resolvedRawTo =
        process.env.DAILY_REPORT_EMAIL ||
        process.env.EMAIL_REPORT_TO ||
        process.env.REPORT_EMAIL ||
        process.env.EMAIL_SIGNER_ADDRESS ||
        smtpUser ||
        fromAddress ||
        'administracion@marraque.es';
    } else if (rawTo === '__DEFAULT_SIGNER_RECIPIENT__') {
      resolvedRawTo =
        process.env.EMAIL_SIGNER_ADDRESS ||
        process.env.DAILY_REPORT_EMAIL ||
        smtpUser ||
        fromAddress ||
        'administracion@marraque.es';
    }

    const recipients = resolvedRawTo ? parseRecipientList(resolvedRawTo) : [];
    if (recipients.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'El campo "to" (destinatario válido) es obligatorio.',
      });
    }

    const targetApiKey = (
      apiKey ||
      process.env.EMAIL_API_KEY ||
      process.env.RESEND_API_KEY ||
      process.env.BREVO_API_KEY ||
      process.env.SENDGRID_API_KEY ||
      ''
    ).trim();

    const targetWebhook = (
      webhookUrl ||
      process.env.EMAIL_WEBHOOK_URL ||
      process.env.WEBHOOK_URL ||
      ''
    ).trim();

    const cleanAttachments = Array.isArray(attachments)
      ? attachments
          .filter((a) => a && a.filename && a.content)
          .map((a) => ({
            filename: String(a.filename).slice(0, 120),
            content: stripBase64Prefix(String(a.content)),
            contentType: a.contentType || 'image/jpeg',
            cid: a.cid ? String(a.cid) : undefined,
          }))
      : [];

    const hasExplicitClientSmtp = Boolean(smtpConfig?.user && smtpConfig?.pass);
    const hasServerSmtp = Boolean(smtpUser && smtpPass && smtpHost);

    const isResend = targetApiKey.startsWith('re_') || targetWebhook.includes('resend.com');
    const isBrevo = targetApiKey.startsWith('xkeysib-') || targetWebhook.includes('brevo.com') || targetWebhook.includes('sendinblue.com');
    const isSendGrid = targetApiKey.startsWith('SG.') || targetWebhook.includes('sendgrid.com');

    const useSmtp =
      hasExplicitClientSmtp ||
      (!isResend && !isBrevo && !isSendGrid && hasServerSmtp);

    if (useSmtp && smtpHost && smtpUser && smtpPass) {
      const nodemailerMod: any = await import('nodemailer');
      const createTransport = nodemailerMod.createTransport || nodemailerMod.default?.createTransport;
      if (typeof createTransport !== 'function') {
        throw new Error('No se pudo inicializar createTransport de nodemailer en el servidor.');
      }

      const transporter = createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
        connectionTimeout: 12000,
        greetingTimeout: 12000,
        socketTimeout: 20000,
      });

      const effectiveSmtpFrom =
        smtpHost.includes('gmail') || smtpUser.toLowerCase().includes('@gmail.com')
          ? `Áridos Marraque - Planta RCD <${smtpUser}>`
          : fromAddress.includes('<')
          ? fromAddress
          : `Áridos Marraque - Planta RCD <${fromAddress}>`;

      const mailOptions = {
        from: effectiveSmtpFrom,
        to: recipients.join(', '),
        replyTo: fromAddress !== smtpUser ? fromAddress : undefined,
        subject: subject || 'Notificación Planta RCD',
        text: text || '',
        html: html || `<pre>${text || ''}</pre>`,
        attachments: cleanAttachments.map((att) => ({
          filename: att.filename,
          content: Buffer.from(att.content, 'base64'),
          contentType: att.contentType,
          ...(att.cid
            ? {
                cid: att.cid,
                contentDisposition: 'inline' as const,
              }
            : {}),
        })),
      };

      const info = await transporter.sendMail(mailOptions);
      return res.status(200).json({
        success: true,
        provider: `SMTP (${smtpHost})`,
        messageId: info.messageId,
        message: `Correo enviado exitosamente a ${recipients.join(', ')} mediante SMTP (${smtpHost}).`,
      });
    }

    // Proveedores HTTP (Resend, Brevo, SendGrid, Webhook)
    let providerName = 'Desconocido';
    let requestUrl = '';
    const requestHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    let requestPayload: any = null;

    if (isResend) {
      providerName = 'Resend (resend.com)';
      requestUrl =
        targetWebhook && targetWebhook.startsWith('http') && !isBlockedWebhookUrl(targetWebhook)
          ? targetWebhook
          : 'https://api.resend.com/emails';
      requestHeaders['Authorization'] = `Bearer ${targetApiKey}`;
      const effectiveFrom = fromAddress.includes('@') ? fromAddress : 'onboarding@resend.dev';
      requestPayload = {
        from: effectiveFrom.includes('<') ? effectiveFrom : `Áridos Marraque <${effectiveFrom}>`,
        to: recipients,
        subject: subject || 'Notificación Planta RCD',
        html: html || '',
        text: text || '',
        ...(cleanAttachments.length > 0
          ? {
              attachments: cleanAttachments.map((a) => ({
                filename: a.filename,
                content: a.content,
                ...(a.cid ? { content_id: a.cid } : {}),
              })),
            }
          : {}),
      };
    } else if (isBrevo) {
      providerName = 'Brevo / Sendinblue (api.brevo.com)';
      requestUrl =
        targetWebhook && targetWebhook.startsWith('http') && !isBlockedWebhookUrl(targetWebhook)
          ? targetWebhook
          : 'https://api.brevo.com/v3/smtp/email';
      requestHeaders['api-key'] = targetApiKey;
      requestPayload = {
        sender: {
          name: 'Áridos Marraque - Planta RCD',
          email: fromAddress,
        },
        to: recipients.map((email) => ({
          email,
          name: email.split('@')[0],
        })),
        subject: subject || 'Notificación Planta RCD',
        htmlContent: html || `<pre>${text || ''}</pre>`,
        textContent: text || '',
        ...(cleanAttachments.length > 0
          ? {
              attachment: cleanAttachments.map((a) => ({
                name: a.filename,
                content: a.content,
              })),
            }
          : {}),
      };
    } else if (isSendGrid) {
      providerName = 'SendGrid (api.sendgrid.com)';
      requestUrl =
        targetWebhook && targetWebhook.startsWith('http') && !isBlockedWebhookUrl(targetWebhook)
          ? targetWebhook
          : 'https://api.sendgrid.com/v3/mail/send';
      requestHeaders['Authorization'] = `Bearer ${targetApiKey}`;
      requestPayload = {
        personalizations: [{ to: recipients.map((email) => ({ email })) }],
        from: { email: fromAddress, name: 'Áridos Marraque - Planta RCD' },
        subject: subject || 'Notificación Planta RCD',
        content: [
          {
            type: 'text/html',
            value: html || text || 'Notificación Planta RCD',
          },
        ],
        ...(cleanAttachments.length > 0
          ? {
              attachments: cleanAttachments.map((a) => ({
                content: a.content,
                filename: a.filename,
                type: a.contentType,
                disposition: a.cid ? 'inline' : 'attachment',
                ...(a.cid ? { content_id: a.cid } : {}),
              })),
            }
          : {}),
      };
    } else if (targetWebhook && targetWebhook.startsWith('http')) {
      if (isBlockedWebhookUrl(targetWebhook)) {
        return res.status(400).json({
          success: false,
          error: 'La URL de webhook proporcionada no está permitida (solo endpoints públicos http/https).',
        });
      }
      providerName = 'Webhook Personalizado / Make / Zapier / n8n / Apps Script';
      requestUrl = targetWebhook;
      if (targetApiKey) {
        requestHeaders['Authorization'] = `Bearer ${targetApiKey}`;
        requestHeaders['api-key'] = targetApiKey;
        requestHeaders['x-api-key'] = targetApiKey;
      }
      requestPayload = {
        to: recipients.join(', '),
        recipients,
        email: recipients[0],
        recipient: recipients[0],
        from: fromAddress,
        subject: subject || 'Notificación Planta RCD',
        html: html || '',
        text: text || '',
        message: text || '',
        content: html || text || '',
        attachments: cleanAttachments,
        timestamp: new Date().toISOString(),
      };
    }

    if (!requestUrl) {
      return res.status(400).json({
        success: false,
        isConfigured: false,
        error:
          'No hay ningún servicio de correo configurado ni en el navegador ni en las variables del servidor (SMTP/Gmail, Resend, Brevo, SendGrid o Webhook). Configúrelo en Ajustes -> Correo o en Vercel Environment Variables.',
      });
    }

    const fetchResponse = await fetch(requestUrl, {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify(requestPayload),
    });

    const responseText = await fetchResponse.text();
    let parsedResponseBody: any = null;
    try {
      parsedResponseBody = JSON.parse(responseText);
    } catch {
      parsedResponseBody = responseText;
    }

    if (fetchResponse.ok) {
      return res.status(200).json({
        success: true,
        provider: providerName,
        status: fetchResponse.status,
        message: `Correo enviado exitosamente a ${recipients.join(', ')} a través de ${providerName}.`,
        responseBody: parsedResponseBody,
      });
    } else {
      let helpfulTip = '';
      if (isResend && (responseText.includes('domain') || responseText.includes('verified') || fetchResponse.status === 403)) {
        helpfulTip =
          ' [Aviso Resend: Si aún no ha verificado el dominio en resend.com, use onboarding@resend.dev como remitente o use Gmail SMTP / Brevo].';
      } else if (isBrevo && (fetchResponse.status === 401 || fetchResponse.status === 403)) {
        helpfulTip =
          ' [Aviso Brevo: Compruebe que la API Key (xkeysib-...) es válida y que el email remitente está autorizado en Brevo].';
      }

      return res.status(fetchResponse.status || 500).json({
        success: false,
        provider: providerName,
        status: fetchResponse.status,
        error: `Error de ${providerName} (${fetchResponse.status}): ${responseText}${helpfulTip}`,
        rawResponse: parsedResponseBody,
      });
    }
  } catch (err: any) {
    console.error('❌ [Vercel /api/send-email] Error al enviar correo:', err);
    return res.status(500).json({
      success: false,
      error: `Error al enviar correo: ${err?.message || 'Error interno del servidor'}`,
    });
  }
}
