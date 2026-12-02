// Servicio para envío de notificaciones e informes por Correo Electrónico (Email)
import { Albaran } from '../types/rcd';
import { compressImage } from '../utils/imageCompressor';

export const EMAIL_KEYS = {
  WEBHOOK_URL: 'rcd_email_webhook_url',
  API_KEY: 'rcd_email_api_key',
  FROM_ADDRESS: 'rcd_email_from_address',
  SIGNER_ADDRESS: 'rcd_email_signer_address',
  REPORT_RECIPIENT: 'rcd_email_report_recipient',
  DAILY_REPORT_ENABLED: 'rcd_email_daily_report_enabled',
  SMTP_HOST: 'rcd_email_smtp_host',
  SMTP_PORT: 'rcd_email_smtp_port',
  SMTP_USER: 'rcd_email_smtp_user',
  SMTP_PASS: 'rcd_email_smtp_pass',
  SMTP_SECURE: 'rcd_email_smtp_secure',
};

export interface EmailConfig {
  webhookUrl: string;
  apiKey: string;
  fromAddress: string;
  signerAddress: string;
  reportRecipient: string;
  dailyReportEnabled: boolean;
  smtpHost: string;
  smtpPort: string;
  smtpUser: string;
  smtpPass: string;
  smtpSecure: boolean;
}

export interface EmailServerStatus {
  serverConfigured: boolean;
  provider: string;
  defaultFrom: string;
  defaultSignerAddress: string;
  defaultReportRecipient: string;
}

export interface EmailAttachment {
  filename: string;
  content: string; // raw base64 (without data URI prefix)
  contentType?: string;
  cid?: string;
}

function escapeHtml(value: unknown): string {
  const str = String(value ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateES(isoDate: string): string {
  if (!isoDate) return '';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return isoDate;
}

function sanitizeFilePart(str: string): string {
  return (str || 'SIN_NUM').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32);
}

function extractRawBase64(dataUrl: string): string {
  if (!dataUrl) return '';
  const idx = dataUrl.indexOf('base64,');
  return idx !== -1 ? dataUrl.slice(idx + 7).trim() : dataUrl.trim();
}

export class EmailService {
  private static _serverStatus: EmailServerStatus | null = null;

  static getConfig(): EmailConfig {
    const webhookUrl =
      localStorage.getItem(EMAIL_KEYS.WEBHOOK_URL) ||
      (import.meta as any).env?.VITE_EMAIL_WEBHOOK_URL ||
      '';
    const apiKey =
      localStorage.getItem(EMAIL_KEYS.API_KEY) ||
      (import.meta as any).env?.VITE_EMAIL_API_KEY ||
      '';
    const fromAddress =
      localStorage.getItem(EMAIL_KEYS.FROM_ADDRESS) ||
      this._serverStatus?.defaultFrom ||
      'administracion@marraque.es';
    const signerAddress =
      localStorage.getItem(EMAIL_KEYS.SIGNER_ADDRESS) ||
      this._serverStatus?.defaultSignerAddress ||
      'administracion@marraque.es';
    const reportRecipient =
      localStorage.getItem(EMAIL_KEYS.REPORT_RECIPIENT) ||
      this._serverStatus?.defaultReportRecipient ||
      '';
    const dailyRaw = localStorage.getItem(EMAIL_KEYS.DAILY_REPORT_ENABLED);
    const dailyReportEnabled = dailyRaw === null ? true : dailyRaw !== 'false';

    const smtpHost = localStorage.getItem(EMAIL_KEYS.SMTP_HOST) || '';
    const smtpPort = localStorage.getItem(EMAIL_KEYS.SMTP_PORT) || '465';
    const smtpUser = localStorage.getItem(EMAIL_KEYS.SMTP_USER) || '';
    const smtpPass = localStorage.getItem(EMAIL_KEYS.SMTP_PASS) || '';
    const smtpSecureRaw = localStorage.getItem(EMAIL_KEYS.SMTP_SECURE);
    const smtpSecure = smtpSecureRaw === null ? smtpPort === '465' : smtpSecureRaw === 'true';

    return {
      webhookUrl,
      apiKey,
      fromAddress,
      signerAddress,
      reportRecipient,
      dailyReportEnabled,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPass,
      smtpSecure,
    };
  }

  static saveConfig(
    webhookUrl: string,
    apiKey: string,
    fromAddress: string,
    signerAddress?: string,
    extra?: {
      reportRecipient?: string;
      dailyReportEnabled?: boolean;
      smtpHost?: string;
      smtpPort?: string;
      smtpUser?: string;
      smtpPass?: string;
      smtpSecure?: boolean;
    }
  ): void {
    localStorage.setItem(EMAIL_KEYS.WEBHOOK_URL, webhookUrl.trim());
    localStorage.setItem(EMAIL_KEYS.API_KEY, apiKey.trim());
    localStorage.setItem(EMAIL_KEYS.FROM_ADDRESS, fromAddress.trim() || 'administracion@marraque.es');
    if (signerAddress !== undefined) {
      localStorage.setItem(EMAIL_KEYS.SIGNER_ADDRESS, signerAddress.trim() || 'administracion@marraque.es');
    }
    if (extra) {
      if (extra.reportRecipient !== undefined) {
        localStorage.setItem(EMAIL_KEYS.REPORT_RECIPIENT, extra.reportRecipient.trim());
      }
      if (extra.dailyReportEnabled !== undefined) {
        localStorage.setItem(EMAIL_KEYS.DAILY_REPORT_ENABLED, extra.dailyReportEnabled ? 'true' : 'false');
      }
      if (extra.smtpHost !== undefined) {
        localStorage.setItem(EMAIL_KEYS.SMTP_HOST, extra.smtpHost.trim());
      }
      if (extra.smtpPort !== undefined) {
        localStorage.setItem(EMAIL_KEYS.SMTP_PORT, extra.smtpPort.trim() || '465');
      }
      if (extra.smtpUser !== undefined) {
        localStorage.setItem(EMAIL_KEYS.SMTP_USER, extra.smtpUser.trim());
      }
      if (extra.smtpPass !== undefined) {
        localStorage.setItem(EMAIL_KEYS.SMTP_PASS, extra.smtpPass.trim());
      }
      if (extra.smtpSecure !== undefined) {
        localStorage.setItem(EMAIL_KEYS.SMTP_SECURE, extra.smtpSecure ? 'true' : 'false');
      }
    }
  }

  static async fetchServerStatus(force = false): Promise<EmailServerStatus> {
    if (this._serverStatus && !force) {
      return this._serverStatus;
    }
    try {
      const res = await fetch('/api/email-status');
      if (res.ok) {
        const data = await res.json();
        this._serverStatus = {
          serverConfigured: Boolean(data.serverConfigured),
          provider: String(data.provider || 'Sin configurar en servidor'),
          defaultFrom: String(data.defaultFrom || 'administracion@marraque.es'),
          defaultSignerAddress: String(data.defaultSignerAddress || 'administracion@marraque.es'),
          defaultReportRecipient: String(data.defaultReportRecipient || 'administracion@marraque.es'),
        };
        return this._serverStatus;
      }
    } catch {
      // ignore network error
    }
    return {
      serverConfigured: false,
      provider: 'No detectado',
      defaultFrom: 'administracion@marraque.es',
      defaultSignerAddress: 'administracion@marraque.es',
      defaultReportRecipient: 'administracion@marraque.es',
    };
  }

  static getCachedServerStatus(): EmailServerStatus | null {
    return this._serverStatus;
  }

  static isConfigured(): boolean {
    const { webhookUrl, apiKey, smtpUser, smtpPass } = this.getConfig();
    return Boolean(
      webhookUrl ||
        apiKey ||
        (smtpUser && smtpPass) ||
        this._serverStatus?.serverConfigured
    );
  }

  /**
   * Imprime un diagnóstico completo del servicio de correo en la consola del navegador (F12)
   */
  static printDiagnosticToConsole(): void {
    const config = this.getConfig();
    const serverStatus = this._serverStatus;

    let provider = serverStatus?.serverConfigured
      ? serverStatus.provider
      : 'Sin configurar en navegador (se usará configuración del servidor si existe)';
    if (config.smtpUser && config.smtpPass) {
      provider = `SMTP (${config.smtpHost || 'smtp.gmail.com'})`;
    } else if (config.apiKey.startsWith('re_') || config.webhookUrl.includes('resend.com')) {
      provider = 'Resend (resend.com)';
    } else if (config.apiKey.startsWith('xkeysib-') || config.webhookUrl.includes('brevo.com')) {
      provider = 'Brevo / Sendinblue';
    } else if (config.apiKey.startsWith('SG.') || config.webhookUrl.includes('sendgrid.com')) {
      provider = 'SendGrid';
    } else if (config.webhookUrl.startsWith('http')) {
      provider = 'Webhook Personalizado / Make / Zapier / Apps Script';
    }

    console.group('%c📧 [Diagnóstico del Servicio de Correo RCD]', 'color: #10b981; font-weight: bold; font-size: 13px;');
    console.log('• Proveedor Detectado:', provider);
    console.log('• Estado Servidor (/api/email-status):', serverStatus || 'Pendiente de consultar');
    console.log('• Correo Remitente (From):', config.fromAddress);
    console.log('• Correo Responsable Firma:', config.signerAddress);
    console.log('• Destinatario Informe Diario:', config.reportRecipient || '(Por defecto del servidor)');
    console.log('• Informe Diario Automático:', config.dailyReportEnabled ? 'Activado' : 'Desactivado');
    console.groupEnd();
  }

  static async sendEmail(options: {
    to: string;
    subject: string;
    htmlBody: string;
    textBody: string;
    attachments?: EmailAttachment[];
  }): Promise<{ success: boolean; error?: string; message?: string; provider?: string }> {
    const config = this.getConfig();
    const { webhookUrl, apiKey, fromAddress, smtpHost, smtpPort, smtpUser, smtpPass, smtpSecure } = config;

    console.group(`%c📧 [Email RCD] Enviando Correo a: ${options.to}`, 'color: #38bdf8; font-weight: bold;');
    console.log('• Asunto:', options.subject);
    console.log('• Remitente:', fromAddress);
    console.log('• Adjuntos:', options.attachments?.length || 0);

    const isServerSentinel =
      options.to === '__DEFAULT_REPORT_RECIPIENT__' ||
      options.to === '__DEFAULT_SIGNER_RECIPIENT__';

    if (!options.to || (!isServerSentinel && !options.to.includes('@'))) {
      const err = 'Dirección de correo electrónico del destinatario no válida o vacía.';
      console.error('❌ Error de validación:', err);
      console.groupEnd();
      return { success: false, error: err };
    }

    const smtpConfig =
      smtpUser && smtpPass
        ? {
            host: smtpHost || (smtpUser.toLowerCase().includes('@gmail.com') ? 'smtp.gmail.com' : ''),
            port: Number(smtpPort) || 465,
            secure: smtpSecure,
            user: smtpUser,
            pass: smtpPass,
          }
        : undefined;

    try {
      const serverResponse = await fetch('/api/send-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: options.to,
          from: fromAddress,
          subject: options.subject,
          html: options.htmlBody,
          text: options.textBody,
          webhookUrl,
          apiKey,
          smtpConfig,
          attachments: options.attachments,
        }),
      });

      const rawText = await serverResponse.text().catch(() => '');
      let data: any = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = { rawText };
        }
      }

      if (serverResponse.ok && data.success) {
        console.log('%c✅ [Email RCD] Correo entregado con éxito:', 'color: #10b981; font-weight: bold;', data);
        console.groupEnd();
        return {
          success: true,
          provider: data.provider,
          message: data.message || `Correo enviado correctamente a ${options.to}`,
        };
      } else {
        const errorMsg =
          data.error ||
          (rawText ? `Error ${serverResponse.status}: ${rawText.slice(0, 300)}` : `Error ${serverResponse.status} al procesar el correo en el servidor`);
        console.error('%c❌ [Email RCD] Error devuelto por el servidor:', 'color: #ef4444; font-weight: bold;', {
          status: serverResponse.status,
          error: errorMsg,
          raw: data,
        });
        console.groupEnd();
        return {
          success: false,
          error: errorMsg,
        };
      }
    } catch (fetchErr: any) {
      console.error('❌ [Email RCD] Error de red conectando con /api/send-email:', fetchErr);
      console.groupEnd();
      return {
        success: false,
        error: `Error de red al conectar con el servidor: ${fetchErr.message || 'Sin conexión'}`,
      };
    }
  }

  static async sendAlbaranEmail(
    toEmail: string,
    clientName: string,
    albaran: {
      numAlbaran: string;
      wasteTypeName: string;
      wasteTypeCode: string;
      quantityTons: number;
      licensePlate: string;
      plantZone?: string;
      date: string;
      time: string;
      driverName?: string;
      truckPhotoUrl?: string;
      unloadPhotoUrl?: string;
    }
  ): Promise<{ success: boolean; error?: string }> {
    const subject = `[Planta RCD] Notificación de Albarán Nº ${albaran.numAlbaran}`;

    const textBody = `
PLANTA DE RESIDUOS RCD
----------------------------------------
Estimado cliente ${clientName},

Se ha registrado en planta un nuevo albarán de entrega de residuos:

• Nº Albarán: ${albaran.numAlbaran}
• Residuo: ${albaran.wasteTypeName} (${albaran.wasteTypeCode})
• Peso Neto: ${albaran.quantityTons} toneladas
• Matrícula: ${albaran.licensePlate}
• Transportista: ${albaran.driverName || 'No especificado'}
• Zona de Planta: ${albaran.plantZone || 'Zona A'}
• Fecha y Hora: ${albaran.date} a las ${albaran.time}

Puede acceder a su Portal de Clientes para revisar el albarán y descargar sus certificados de valorización.

Atentamente,
Planta de Residuos RCD
Gestión Sostenible conforme a Ley 7/2022 y RD 105/2008
`;

    const htmlBody = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; background-color: #0f172a; color: #f8fafc; margin: 0; padding: 20px; }
    .card { background-color: #1e293b; border-radius: 16px; padding: 24px; max-width: 600px; margin: 0 auto; border: 1px solid #334155; }
    .header { font-size: 20px; font-weight: bold; color: #10b981; border-bottom: 2px solid #10b981; padding-bottom: 12px; margin-bottom: 20px; }
    .footer { margin-top: 24px; font-size: 12px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">🏗️ Planta de Residuos RCD</div>
    <p>Estimado cliente <strong>${escapeHtml(clientName)}</strong>,</p>
    <p>Se ha registrado un nuevo albarán de entrega en la planta:</p>
    <table style="width:100%; border-collapse:collapse; font-size:14px;">
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Nº Albarán</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${escapeHtml(albaran.numAlbaran)}</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Residuo</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${escapeHtml(albaran.wasteTypeName)} (${escapeHtml(albaran.wasteTypeCode)})</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Peso Neto</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${Number(albaran.quantityTons || 0).toFixed(2)} Toneladas</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Matrícula</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${escapeHtml(albaran.licensePlate)}</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Zona Planta</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${escapeHtml(albaran.plantZone || 'Zona A')}</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Fecha / Hora</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${escapeHtml(albaran.date)} ${escapeHtml(albaran.time)}</td></tr>
    </table>
    <p style="margin-top:20px; font-size:13px; color:#cbd5e1;">Información del certificado disponible en el Portal del Cliente.</p>
    <div class="footer">Planta de Residuos RCD — Conforme a Ley 7/2022 y RD 105/2008</div>
  </div>
</body>
</html>
`;

    return this.sendEmail({
      to: toEmail,
      subject,
      textBody,
      htmlBody,
    });
  }

  static async sendPendingSignatureEmail(cert: {
    certificateNumber: string;
    clientName: string;
    thirdPartyName: string;
    constructionSiteName: string;
    totalTons: number;
    issueDate: string;
  }): Promise<{ success: boolean; error?: string }> {
    const config = this.getConfig();
    const toTarget = config.signerAddress?.includes('@')
      ? config.signerAddress
      : '__DEFAULT_SIGNER_RECIPIENT__';
    const subject = `⚠️ [Planta RCD] Solicitud de Firma Digital: Certificado ${cert.certificateNumber}`;

    const textBody = `
PLANTA DE RESIDUOS RCD - AVISO AL RESPONSABLE DE FIRMA
--------------------------------------------------
Se ha emitido una nueva solicitud de Certificado de Valorización RCD que requiere su Firma Digital:

• Nº Certificado: ${cert.certificateNumber}
• Cliente Solicitante: ${cert.clientName}
• Promotor / Beneficiario: ${cert.thirdPartyName}
• Obra: ${cert.constructionSiteName}
• Toneladas Certificadas: ${cert.totalTons.toFixed(2)} t
• Fecha de Emisión: ${cert.issueDate}

Por favor, acceda a la Aplicación en el Panel de Administración para revisar y firmar digitalmente el certificado.
`;

    const htmlBody = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; background-color: #0f172a; color: #f8fafc; padding: 20px; }
    .card { background-color: #1e293b; border-radius: 16px; padding: 24px; max-width: 600px; margin: 0 auto; border: 1px solid #f59e0b; }
    .header { font-size: 20px; font-weight: bold; color: #f59e0b; border-bottom: 2px solid #f59e0b; padding-bottom: 12px; margin-bottom: 20px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">✍️ Firma Digital Pendiente - Certificado RCD</div>
    <p>Estimado Responsable de Firma,</p>
    <p>Se ha generado una solicitud de certificado de gestión de residuos RCD que requiere su firma digital autorizada:</p>
    <table style="width:100%; border-collapse:collapse; font-size:14px;">
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Nº Certificado</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${escapeHtml(cert.certificateNumber)}</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Cliente</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${escapeHtml(cert.clientName)}</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Promotor / Obra</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${escapeHtml(cert.thirdPartyName)} - ${escapeHtml(cert.constructionSiteName)}</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Toneladas RCD</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${cert.totalTons.toFixed(2)} Toneladas</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Fecha</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${escapeHtml(cert.issueDate)}</td></tr>
    </table>
    <p style="margin-top:20px; font-size:13px; color:#fcd34d;">
      Por favor, acceda al Panel de Administración de la Planta RCD para estampillar la firma digital autorizada.
    </p>
  </div>
</body>
</html>
`;

    return this.sendEmail({
      to: toTarget,
      subject,
      textBody,
      htmlBody,
    });
  }

  static async sendSignedCertificateEmail(
    toEmail: string,
    cert: {
      certificateNumber: string;
      clientName: string;
      thirdPartyName: string;
      totalTons: number;
      signedAt?: string;
      signerName?: string;
    }
  ): Promise<{ success: boolean; error?: string }> {
    const subject = `✅ [Planta RCD] Certificado ${cert.certificateNumber} Firmado Digitalmente`;

    const textBody = `
PLANTA DE RESIDUOS RCD
--------------------------------------------------
Estimado cliente ${cert.clientName},

Nos complace informarle que su Certificado de Valorización y Gestión de Residuos RCD ha sido FIRMADO DIGITALMENTE por la empresa y se encuentra listo y plenamente válido:

• Nº Certificado: ${cert.certificateNumber}
• Promotor / Obra: ${cert.thirdPartyName}
• Total Valorizado: ${cert.totalTons.toFixed(2)} toneladas
• Firmante Autorizado: ${cert.signerName || 'Director Técnico Planta RCD'}
• Fecha de Firma: ${cert.signedAt || new Date().toLocaleDateString('es-ES')}

Ya puede acceder a su Portal de Cliente para consultar y descargar el certificado oficial en formato impreso / PDF.
`;

    const htmlBody = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; background-color: #0f172a; color: #f8fafc; padding: 20px; }
    .card { background-color: #1e293b; border-radius: 16px; padding: 24px; max-width: 600px; margin: 0 auto; border: 1px solid #10b981; }
    .header { font-size: 20px; font-weight: bold; color: #10b981; border-bottom: 2px solid #10b981; padding-bottom: 12px; margin-bottom: 20px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">✅ Certificado RCD Firmado Digitalmente</div>
    <p>Estimado cliente <strong>${escapeHtml(cert.clientName)}</strong>,</p>
    <p>Su Certificado de Valorización de Residuos RCD ha sido validado y <strong>firmado digitalmente</strong> por la dirección técnica de la planta:</p>
    <table style="width:100%; border-collapse:collapse; font-size:14px;">
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Nº Certificado</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${escapeHtml(cert.certificateNumber)}</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Promotor / Tercero</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${escapeHtml(cert.thirdPartyName)}</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Total Residuos</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${cert.totalTons.toFixed(2)} Toneladas</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Firmado Por</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#ffffff;">${escapeHtml(cert.signerName || 'Dirección Técnica RCD')}</td></tr>
      <tr><td style="padding:8px 0; border-bottom:1px solid #334155; color:#94a3b8;">Estado</td><td style="padding:8px 0; border-bottom:1px solid #334155; text-align:right; font-weight:bold; color:#10b981;">✓ Firmado y Válido</td></tr>
    </table>
    <p style="margin-top:20px; font-size:13px; color:#cbd5e1;">
      El documento oficial ya está disponible para su descarga en el Portal de Cliente.
    </p>
  </div>
</body>
</html>
`;

    return this.sendEmail({
      to: toEmail,
      subject,
      textBody,
      htmlBody,
    });
  }

  /**
   * Envía el Informe Diario completo de todas las entradas de la última jornada activa,
   * incluyendo todos los datos de cada albarán y sus 3 fotografías (Albarán, Camión y Descarga)
   * embebidas con CID y adjuntas. Divide automáticamente en partes si el tamaño supera el límite serverless.
   */
  static async sendDailyEntriesReport(params: {
    reportDate: string; // YYYY-MM-DD (último día con entradas)
    todayDate: string; // YYYY-MM-DD (hoy)
    triggeredByAlbaranNum?: string;
    entries: Albaran[];
    recipientOverride?: string;
    isManual?: boolean;
  }): Promise<{
    success: boolean;
    partsSent: number;
    totalEntries: number;
    totalPhotos: number;
    provider?: string;
    error?: string;
  }> {
    const config = this.getConfig();
    const recipient = (
      params.recipientOverride ||
      config.reportRecipient ||
      localStorage.getItem(EMAIL_KEYS.REPORT_RECIPIENT) ||
      this._serverStatus?.defaultReportRecipient ||
      (config.signerAddress && config.signerAddress.includes('@') ? config.signerAddress : '') ||
      '__DEFAULT_REPORT_RECIPIENT__'
    ).trim();

    const entries = [...params.entries].sort((a, b) => {
      const timeCmp = (a.time || '').localeCompare(b.time || '');
      if (timeCmp !== 0) return timeCmp;
      return (a.numAlbaran || '').localeCompare(b.numAlbaran || '');
    });

    if (entries.length === 0) {
      return {
        success: false,
        partsSent: 0,
        totalEntries: 0,
        totalPhotos: 0,
        error: 'No hay entradas disponibles para generar el informe.',
      };
    }

    // 1. Preparar fotos comprimidas (< ~45 KB cada una) y metadatos por entrada
    type PhotoSlot = {
      label: string;
      attachment?: EmailAttachment;
      cid?: string;
      externalUrl?: string;
    };

    type PreparedEntry = {
      albaran: Albaran;
      photos: PhotoSlot[];
      totalBase64Bytes: number;
    };

    const prepareImageAttachment = async (
      rawUrl: string | undefined,
      numAlbaran: string,
      slotIdx: number,
      slotSlug: string,
      slotLabel: string,
      entryIndex: number
    ): Promise<PhotoSlot> => {
      if (!rawUrl || !rawUrl.trim()) {
        return { label: slotLabel };
      }
      const trimmed = rawUrl.trim();
      if (trimmed.startsWith('data:image')) {
        try {
          const compressedDataUrl = await compressImage(trimmed, {
            maxDimension: 680,
            quality: 0.62,
            mimeType: 'image/jpeg',
          });
          const rawB64 = extractRawBase64(compressedDataUrl);
          if (rawB64) {
            const safeNum = sanitizeFilePart(numAlbaran);
            const cid = `rcd_${entryIndex}_${slotSlug}_${safeNum}@marraque`;
            const filename = `Alb_${safeNum}_${slotIdx}_${slotSlug}.jpg`;
            return {
              label: slotLabel,
              cid,
              attachment: {
                filename,
                content: rawB64,
                contentType: 'image/jpeg',
                cid,
              },
            };
          }
        } catch (err) {
          console.warn(`Error comprimiendo foto ${slotLabel} de albarán ${numAlbaran}:`, err);
        }
      } else if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        return { label: slotLabel, externalUrl: trimmed };
      }
      return { label: slotLabel };
    };

    const preparedEntries: PreparedEntry[] = [];
    let totalPhotosCount = 0;

    for (let i = 0; i < entries.length; i++) {
      const alb = entries[i];
      const [p1, p2, p3] = await Promise.all([
        prepareImageAttachment(alb.albaranPhotoUrl, alb.numAlbaran, 1, 'albaran', '1. Albarán / Ticket', i),
        prepareImageAttachment(alb.truckPhotoUrl, alb.numAlbaran, 2, 'camion', '2. Camión en Báscula', i),
        prepareImageAttachment(alb.unloadPhotoUrl, alb.numAlbaran, 3, 'descarga', '3. Zona de Descarga', i),
      ]);

      const photos = [p1, p2, p3];
      let bytes = 0;
      for (const p of photos) {
        if (p.attachment?.content) {
          bytes += p.attachment.content.length;
          totalPhotosCount += 1;
        } else if (p.externalUrl) {
          totalPhotosCount += 1;
        }
      }

      preparedEntries.push({
        albaran: alb,
        photos,
        totalBase64Bytes: bytes,
      });
    }

    // 2. Agrupar en partes respetando el límite seguro de payload (~2.6 MB de adjuntos base64 por email)
    const MAX_CHUNK_B64_BYTES = 2_600_000;
    const chunks: PreparedEntry[][] = [];
    let currentChunk: PreparedEntry[] = [];
    let currentChunkBytes = 0;

    for (const item of preparedEntries) {
      if (
        currentChunk.length > 0 &&
        (currentChunkBytes + item.totalBase64Bytes > MAX_CHUNK_B64_BYTES || currentChunk.length >= 25)
      ) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentChunkBytes = 0;
      }
      currentChunk.push(item);
      currentChunkBytes += item.totalBase64Bytes;
    }
    if (currentChunk.length > 0) {
      chunks.push(currentChunk);
    }

    // 3. Calcular métricas globales del día reportado
    const reportDateES = formatDateES(params.reportDate);
    const todayDateES = formatDateES(params.todayDate);
    const totalTons = entries.reduce((sum, a) => sum + (Number(a.quantityTons) || 0), 0);
    const distinctClients = new Set(entries.map((a) => (a.clientName || a.clientCode || '').trim()).filter(Boolean)).size;

    const lerStatsMap = new Map<string, { code: string; name: string; count: number; tons: number }>();
    for (const a of entries) {
      const code = (a.wasteTypeCode || 'SIN-LER').trim();
      const prev = lerStatsMap.get(code) || {
        code,
        name: a.wasteTypeName || 'Residuo RCD',
        count: 0,
        tons: 0,
      };
      prev.count += 1;
      prev.tons += Number(a.quantityTons) || 0;
      lerStatsMap.set(code, prev);
    }
    const lerStats = Array.from(lerStatsMap.values()).sort((a, b) => b.tons - a.tons);

    const lerRowsHtml = lerStats
      .map(
        (l) => `
      <tr>
        <td style="padding:7px 10px; border-bottom:1px solid #e2e8f0; font-family:monospace; font-weight:bold; color:#0f172a;">${escapeHtml(l.code)}</td>
        <td style="padding:7px 10px; border-bottom:1px solid #e2e8f0; color:#334155;">${escapeHtml(l.name)}</td>
        <td style="padding:7px 10px; border-bottom:1px solid #e2e8f0; text-align:center; color:#0f172a;">${l.count}</td>
        <td style="padding:7px 10px; border-bottom:1px solid #e2e8f0; text-align:right; font-weight:bold; color:#059669;">${l.tons.toFixed(2)} t</td>
      </tr>`
      )
      .join('');

    let partsSent = 0;
    let lastProvider: string | undefined;

    for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
      const chunk = chunks[chunkIdx];
      const partSuffix = chunks.length > 1 ? ` (Parte ${chunkIdx + 1}/${chunks.length})` : '';
      const subject = `[Planta RCD Marraque] Informe Entradas del ${reportDateES}${partSuffix} — ${entries.length} entradas (${totalTons.toFixed(2)} t)`;

      const chunkAttachments: EmailAttachment[] = [];
      for (const item of chunk) {
        for (const p of item.photos) {
          if (p.attachment) {
            chunkAttachments.push(p.attachment);
          }
        }
      }

      const summaryRowsHtml = chunk
        .map((item) => {
          const a = item.albaran;
          const photoCount = item.photos.filter((p) => p.attachment || p.externalUrl).length;
          return `
          <tr>
            <td style="padding:6px 8px; border-bottom:1px solid #e2e8f0; font-family:monospace; font-weight:bold; color:#0f172a;">${escapeHtml(a.numAlbaran)}</td>
            <td style="padding:6px 8px; border-bottom:1px solid #e2e8f0; color:#475569;">${escapeHtml(a.time || '--:--')}</td>
            <td style="padding:6px 8px; border-bottom:1px solid #e2e8f0; color:#0f172a;">${escapeHtml(a.clientName)} <span style="color:#64748b; font-size:11px;">(${escapeHtml(a.clientCode)})</span></td>
            <td style="padding:6px 8px; border-bottom:1px solid #e2e8f0; font-family:monospace; color:#334155;">${escapeHtml(a.licensePlate)}</td>
            <td style="padding:6px 8px; border-bottom:1px solid #e2e8f0; color:#334155;">${escapeHtml(a.wasteTypeCode)} - ${escapeHtml(a.wasteTypeName)}</td>
            <td style="padding:6px 8px; border-bottom:1px solid #e2e8f0; text-align:right; font-weight:bold; color:#059669;">${Number(a.quantityTons || 0).toFixed(2)} t</td>
            <td style="padding:6px 8px; border-bottom:1px solid #e2e8f0; text-align:center; color:${photoCount > 0 ? '#059669' : '#dc2626'}; font-weight:bold;">${photoCount}/3</td>
          </tr>`;
        })
        .join('');

      const cardsHtml = chunk
        .map((item, idxInChunk) => {
          const a = item.albaran;
          const photoCellsHtml = item.photos
            .map((p) => {
              if (p.cid) {
                return `
                <td style="width:33.33%; vertical-align:top; padding:6px;">
                  <div style="border:1px solid #cbd5e1; border-radius:8px; padding:6px; background:#f8fafc; text-align:center;">
                    <div style="font-size:11px; font-weight:bold; color:#334155; margin-bottom:5px;">${escapeHtml(p.label)}</div>
                    <img src="cid:${escapeHtml(p.cid)}" alt="${escapeHtml(p.label)}" style="width:100%; max-width:200px; height:auto; border-radius:4px; display:block; margin:0 auto;" />
                  </div>
                </td>`;
              }
              if (p.externalUrl) {
                return `
                <td style="width:33.33%; vertical-align:top; padding:6px;">
                  <div style="border:1px solid #cbd5e1; border-radius:8px; padding:6px; background:#f8fafc; text-align:center;">
                    <div style="font-size:11px; font-weight:bold; color:#334155; margin-bottom:5px;">${escapeHtml(p.label)}</div>
                    <a href="${escapeHtml(p.externalUrl)}" target="_blank" style="font-size:11px; color:#0284c7;">Ver imagen</a>
                  </div>
                </td>`;
              }
              return `
              <td style="width:33.33%; vertical-align:top; padding:6px;">
                <div style="border:1px dashed #cbd5e1; border-radius:8px; padding:18px 6px; background:#f8fafc; text-align:center; color:#94a3b8; font-size:11px;">
                  ${escapeHtml(p.label)}<br/><em>Sin foto</em>
                </div>
              </td>`;
            })
            .join('');

          const extraInfo = [
            a.origin ? `<strong>Origen/Obra:</strong> ${escapeHtml(a.origin)}` : '',
            a.plantZone ? `<strong>Zona:</strong> ${escapeHtml(a.plantZone)}` : '',
            a.driverName ? `<strong>Transportista:</strong> ${escapeHtml(a.driverName)}` : '',
            a.sapNotes ? `<strong>Notas SAP:</strong> ${escapeHtml(a.sapNotes)}` : '',
            a.certified ? `<strong>Certificado:</strong> ${escapeHtml(a.certificateNumber || 'Sí')}` : '',
            a.sapChecked ? `<strong>SAP:</strong> Punteado` : '',
          ]
            .filter(Boolean)
            .join(' &nbsp;|&nbsp; ');

          return `
          <div style="border:1px solid #cbd5e1; border-radius:10px; margin-bottom:18px; overflow:hidden; background:#ffffff;">
            <div style="background:#0f172a; color:#ffffff; padding:10px 14px; font-size:13px;">
              <table style="width:100%; border-collapse:collapse;">
                <tr>
                  <td style="color:#10b981; font-weight:bold; font-size:14px;">Albarán Nº ${escapeHtml(a.numAlbaran)}</td>
                  <td style="text-align:right; color:#cbd5e1; font-size:12px;">${escapeHtml(formatDateES(a.date))} · ${escapeHtml(a.time || '--:--')} &nbsp;|&nbsp; <strong style="color:#34d399; font-size:14px;">${Number(a.quantityTons || 0).toFixed(2)} t</strong></td>
                </tr>
              </table>
            </div>
            <div style="padding:12px 14px; font-size:12px; color:#1e293b;">
              <table style="width:100%; border-collapse:collapse; margin-bottom:8px;">
                <tr>
                  <td style="padding:3px 0; width:50%;"><strong>Cliente:</strong> ${escapeHtml(a.clientName)} (${escapeHtml(a.clientCode)})</td>
                  <td style="padding:3px 0; width:50%;"><strong>Matrícula:</strong> ${escapeHtml(a.licensePlate || 'No indicada')}</td>
                </tr>
                <tr>
                  <td style="padding:3px 0;"><strong>Código LER:</strong> ${escapeHtml(a.wasteTypeCode || '-')}</td>
                  <td style="padding:3px 0;"><strong>Residuo:</strong> ${escapeHtml(a.wasteTypeName || '-')}</td>
                </tr>
              </table>
              ${extraInfo ? `<div style="background:#f1f5f9; padding:7px 10px; border-radius:6px; font-size:11px; color:#334155; margin-bottom:8px;">${extraInfo}</div>` : ''}
              <table style="width:100%; border-collapse:collapse;">
                <tr>${photoCellsHtml}</tr>
              </table>
            </div>
          </div>
          ${idxInChunk >= 0 ? '' : ''}`;
        })
        .join('');

      const triggerNote = params.isManual
        ? `Informe solicitado manualmente desde Administración el ${todayDateES}.`
        : `Disparo automático al registrar el primer albarán del día ${todayDateES} (Nº ${escapeHtml(params.triggeredByAlbaranNum || '')}).`;

      const htmlBody = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
</head>
<body style="font-family:Arial,Helvetica,sans-serif; background-color:#f1f5f9; color:#0f172a; margin:0; padding:18px;">
  <div style="max-width:780px; margin:0 auto; background:#ffffff; border-radius:12px; border:1px solid #cbd5e1; overflow:hidden;">
    <div style="background:#0f172a; color:#ffffff; padding:20px 24px; border-bottom:4px solid #10b981;">
      <div style="font-size:11px; text-transform:uppercase; letter-spacing:1px; color:#34d399; font-weight:bold;">Áridos Marraque S.L. — Planta de Valorización RCD</div>
      <h1 style="margin:6px 0 4px 0; font-size:20px; color:#ffffff;">Informe Completo de Entradas — Jornada ${escapeHtml(reportDateES)}${escapeHtml(partSuffix)}</h1>
      <div style="font-size:12px; color:#cbd5e1;">${triggerNote}</div>
    </div>

    <div style="padding:20px 24px;">
      <table style="width:100%; border-collapse:collapse; margin-bottom:18px;">
        <tr>
          <td style="width:25%; padding:6px;">
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
              <div style="font-size:11px; color:#64748b;">Total Entradas</div>
              <div style="font-size:20px; font-weight:bold; color:#0f172a;">${entries.length}</div>
            </div>
          </td>
          <td style="width:25%; padding:6px;">
            <div style="background:#ecfdf5; border:1px solid #a7f3d0; border-radius:8px; padding:10px; text-align:center;">
              <div style="font-size:11px; color:#047857;">Toneladas Netas</div>
              <div style="font-size:20px; font-weight:bold; color:#059669;">${totalTons.toFixed(2)} t</div>
            </div>
          </td>
          <td style="width:25%; padding:6px;">
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
              <div style="font-size:11px; color:#64748b;">Clientes Distintos</div>
              <div style="font-size:20px; font-weight:bold; color:#0f172a;">${distinctClients}</div>
            </div>
          </td>
          <td style="width:25%; padding:6px;">
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
              <div style="font-size:11px; color:#64748b;">Fotos Adjuntas</div>
              <div style="font-size:20px; font-weight:bold; color:#0284c7;">${totalPhotosCount}</div>
            </div>
          </td>
        </tr>
      </table>

      <h3 style="font-size:14px; color:#0f172a; margin:16px 0 8px 0; border-bottom:1px solid #e2e8f0; padding-bottom:4px;">Desglose por Código LER (${escapeHtml(reportDateES)})</h3>
      <table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:20px;">
        <thead>
          <tr style="background:#f1f5f9; color:#475569; text-align:left;">
            <th style="padding:7px 10px;">Código LER</th>
            <th style="padding:7px 10px;">Residuo</th>
            <th style="padding:7px 10px; text-align:center;">Entradas</th>
            <th style="padding:7px 10px; text-align:right;">Toneladas</th>
          </tr>
        </thead>
        <tbody>${lerRowsHtml}</tbody>
      </table>

      <h3 style="font-size:14px; color:#0f172a; margin:16px 0 8px 0; border-bottom:1px solid #e2e8f0; padding-bottom:4px;">Listado de Entradas incluidas en este envío (${chunk.length} de ${entries.length})</h3>
      <table style="width:100%; border-collapse:collapse; font-size:11px; margin-bottom:22px;">
        <thead>
          <tr style="background:#f1f5f9; color:#475569; text-align:left;">
            <th style="padding:6px 8px;">Albarán</th>
            <th style="padding:6px 8px;">Hora</th>
            <th style="padding:6px 8px;">Cliente</th>
            <th style="padding:6px 8px;">Matrícula</th>
            <th style="padding:6px 8px;">Residuo</th>
            <th style="padding:6px 8px; text-align:right;">Neto</th>
            <th style="padding:6px 8px; text-align:center;">Fotos</th>
          </tr>
        </thead>
        <tbody>${summaryRowsHtml}</tbody>
      </table>

      <h3 style="font-size:14px; color:#0f172a; margin:16px 0 12px 0; border-bottom:1px solid #e2e8f0; padding-bottom:4px;">Detalle Completo y Evidencias Fotográficas</h3>
      ${cardsHtml}

      <div style="margin-top:20px; padding-top:12px; border-top:1px solid #e2e8f0; font-size:11px; color:#64748b; text-align:center;">
        Áridos Marraque S.L. — Sistema de Trazabilidad y Gestión de Planta RCD · Ley 7/2022 y RD 105/2008
      </div>
    </div>
  </div>
</body>
</html>`;

      const textBody = [
        `ARIDOS MARRAQUE S.L. - INFORME DE ENTRADAS RCD (${reportDateES})${partSuffix}`,
        triggerNote,
        `Total Entradas: ${entries.length} | Total Toneladas: ${totalTons.toFixed(2)} t | Fotos: ${totalPhotosCount}`,
        '',
        ...chunk.map((item) => {
          const a = item.albaran;
          const pCount = item.photos.filter((p) => p.attachment || p.externalUrl).length;
          return `• Albarán ${a.numAlbaran} | ${a.date} ${a.time || ''} | ${a.clientName} (${a.clientCode}) | ${a.licensePlate} | ${a.wasteTypeCode} ${a.wasteTypeName} | ${Number(a.quantityTons || 0).toFixed(2)} t | Fotos: ${pCount}/3`;
        }),
      ].join('\n');

      const res = await this.sendEmail({
        to: recipient,
        subject,
        htmlBody,
        textBody,
        attachments: chunkAttachments,
      });

      if (!res.success) {
        return {
          success: false,
          partsSent,
          totalEntries: entries.length,
          totalPhotos: totalPhotosCount,
          provider: lastProvider,
          error: res.error || 'Error enviando informe diario',
        };
      }

      partsSent += 1;
      lastProvider = res.provider;
    }

    return {
      success: true,
      partsSent,
      totalEntries: entries.length,
      totalPhotos: totalPhotosCount,
      provider: lastProvider,
    };
  }
}
