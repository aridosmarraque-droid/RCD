import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { createTransport as createSmtpTransport } from 'nodemailer';

const ALBARAN_PROMPT = `Actúa como un sistema experto de OCR y visión artificial de máxima precisión especializado en los albaranes de entrega y pesaje de la empresa "ÁRIDOS MARRAQUE S.L." (y plantas de valorización de RCD / canteras de áridos).

Todos los albaranes siguen una estructura visual estándar idéntica dividida en las siguientes zonas:

1. ENCABEZADO SUPERIOR:
   - "ARIDOS MARRAQUE S.L." (B04117818, Avda. Federico Garcia Lorca s/n 04260 Rioja).
   - Puede figurar la palabra "Original" en la esquina superior derecha.

2. BLOQUE SUPERIOR IZQUIERDO (Bajo el título "Albaran de Entrega"):
   - "Fecha : DD/MM/YY" o "DD/MM/YYYY" (ejemplo: "Fecha : 02/09/26" significa 02 de Septiembre de 2026 -> convertir a formato ISO "2026-09-02").
   - "Nº Albaran : XXXXXXX" -> Número de 7 dígitos (ej: "2607873", "2607584").
   - "Cód. Cliente : CXXXX" -> Letra C seguida de 4 dígitos (ej: "C0096", "C0048", "C0012", "C0100").

3. BLOQUE SUPERIOR DERECHO (Datos del Cliente / Empresa):
   - Primera línea en negrita: Razón social del Cliente (ej: "MATERIALES DE CONSTRUCCION NEGI", "ANGEL ARTES SANCHEZ S.L.").
   - Líneas intermedias: Dirección de la empresa (ej: "C/RAMON Y CAJAL, Nº6 \n 04250 PECHINA \n ALMERIA").
   - Última línea: "ID fiscal : ESBXXXXXXXX" o "BXXXXXXXX" (ej: "ESB04435194", "B04221487").

4. TABLA CENTRAL DE MATERIAL / PESAJE:
   - Cabeceras de columnas: | Núm | Descripción | Bruto | Tara | Cantidad |
   - Fila de datos del residuo:
     • "Núm": Código interno (ej: "GRVA2", "HORM1", "ESCO1", "RCD01").
     • "Descripción": Nombre del residuo con su código LER entre paréntesis.
       Ejemplo: "TN DE ESCOMBRO SUCIO (LER 17 09 04)" o "TN DE HORMIGON (LER 17 01 01)" o "TIERRAS Y PIEDRAS (LER 17 05 04)".
       -> Extrae el Código LER exacto de dentro del paréntesis: "17 09 04", "17 01 01", "17 01 02", "17 01 07", "17 05 04", "17 02 01", etc.
       -> Extrae la denominación limpia: "TN DE ESCOMBRO SUCIO" (o el texto que figure antes de LER).
     • "Bruto": Peso bruto en toneladas (ej: 37,62).
     • "Tara": Peso tara del camión en toneladas (ej: 13,6).
     • "Cantidad": PESO NETO / TONELADAS NETAS (ej: "24,02" -> 24.02). En estos albaranes la columna "Cantidad" es SIEMPRE el peso neto en toneladas.

5. BLOQUE "Datos Transporte" (Debajo de la tabla):
   - "Matricula : XXXX-XXX / RXXXX-XXX" (ej: "1885HGF/R0549BDR", "1885HGF", "9523HTN"). Puede ser tractora y remolque separados por barra.
   - "Transportista : [CIF] [NOMBRE EMPRESA O CONDUCTOR]" (ej: "B04221487 ANGEL ARTES SANCHEZ S.L.").
   - "Tara camion : 13,600 TONELADAS".

6. BLOQUE "Datos Destino" / "Origen del Destino":
   - En el papel puede figurar rotulado como "Datos Destino" o como "Origen del Destino" (u "Origen del Residuo").
   - A continuación figura la población, obra, calle o municipio (ej: "PECHINA", "ALMERIA", "RIOJA", "OBRA RESIDENCIAL").
   - En el contexto de la planta de reciclaje RCD, este dato corresponde al ORIGEN / PROCEDENCIA DEL RESIDUO.

Extrae la información con absoluta fidelidad y devuélvela ÚNICAMENTE en este formato JSON estricto:
{
  "numAlbaran": "Número de 7 dígitos del albarán (ej: 2607873)",
  "clientCode": "Código de cliente (ej: C0096)",
  "clientName": "Razón social del cliente (ej: MATERIALES DE CONSTRUCCION NEGI)",
  "clientCif": "ID fiscal / NIF / CIF del cliente si figura (ej: ESB04435194)",
  "wasteTypeCode": "Código LER con espacios (ej: 17 09 04, 17 01 01, 17 01 07, 17 05 04)",
  "wasteTypeName": "Nombre o descripción del residuo impreso (ej: TN DE ESCOMBRO SUCIO)",
  "quantityTons": 24.02,
  "licensePlate": "Matrícula completa del vehículo (ej: 1885HGF/R0549BDR)",
  "date": "2026-09-02",
  "time": "HH:MM si figura, o string vacío",
  "origin": "Texto exacto que figura tras 'Datos Destino' u 'Origen del Destino' (población, obra o municipio, ej: PECHINA). Se almacena como origen del residuo",
  "destination": "Mismo texto exacto que origin",
  "notes": "Transportista o notas adicionales si figuran (ej: Transportista: ANGEL ARTES SANCHEZ S.L.)"
}`;

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '25mb' }));

  // API Route: Estado y Diagnóstico de la Clave Gemini API
  app.get('/api/gemini-status', async (_req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
      if (!apiKey) {
        return res.json({
          configured: false,
          valid: false,
          message: 'No hay ninguna clave GEMINI_API_KEY configurada en Secrets.',
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });

      // Petición de comprobación rápida con fallback
      let checkSuccess = false;
      let checkError: any = null;

      for (const m of ['gemini-3.8-flash', 'gemini-flash-latest']) {
        try {
          await ai.models.generateContent({
            model: m,
            contents: 'ping',
          });
          checkSuccess = true;
          break;
        } catch (e: any) {
          checkError = e;
          const msg = e?.message || String(e);
          if (
            msg.includes('leaked') ||
            msg.includes('PERMISSION_DENIED') ||
            msg.includes('API_KEY_INVALID') ||
            msg.includes('403') ||
            msg.includes('401')
          ) {
            break;
          }
        }
      }

      if (checkSuccess) {
        return res.json({
          configured: true,
          valid: true,
          message: 'Clave Gemini API activa y funcionando correctamente.',
        });
      }

      const errMsg = checkError?.message || String(checkError);
      const isLeakedOrRevoked =
        errMsg.includes('leaked') ||
        errMsg.includes('PERMISSION_DENIED') ||
        errMsg.includes('API_KEY_INVALID') ||
        errMsg.includes('403') ||
        errMsg.includes('401');

      const isSaturated =
        errMsg.includes('503') ||
        errMsg.includes('UNAVAILABLE') ||
        errMsg.includes('high demand') ||
        errMsg.includes('429') ||
        errMsg.includes('RESOURCE_EXHAUSTED');

      return res.json({
        configured: true,
        valid: !isLeakedOrRevoked,
        isLeakedOrRevoked,
        isSaturated,
        message: isLeakedOrRevoked
          ? 'La clave de Gemini API actual está revocada o no autorizada. Cámbiala en Secrets.'
          : isSaturated
          ? 'La clave es válida, pero el servicio gratuito de Gemini está saturado en este momento (error 503/429 por alta demanda global de Google).'
          : `Error al verificar la clave: ${errMsg}`,
      });
    } catch (err: any) {
      return res.status(500).json({
        configured: true,
        valid: false,
        message: `Error interno de servidor: ${err.message || String(err)}`,
      });
    }
  });

  // API Route: OCR Albarán con Gemini Vision
  app.post('/api/scan-albaran', async (req, res) => {
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body);
        } catch (e) {
          // ignore
        }
      }

      const { imageBase64, mimeType } = body || {};
      if (!imageBase64) {
        return res.status(400).json({ error: 'No imageBase64 provided in request body' });
      }

      const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
      if (!apiKey) {
        console.warn('GEMINI_API_KEY no configurada en las variables de entorno del servidor.');
        return res.status(500).json({
          error: 'Falta la variable de entorno GEMINI_API_KEY en el servidor.'
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      let detectedMimeType = mimeType || 'image/jpeg';
      if (imageBase64.startsWith('data:')) {
        const header = imageBase64.split(';')[0];
        if (header.includes(':')) {
          detectedMimeType = header.split(':')[1] || detectedMimeType;
        }
      }

      const base64Data = imageBase64.includes(',')
        ? imageBase64.split(',')[1]
        : imageBase64;

      // Modelos estándar de Gemini Vision con reintento automático ante saturación
      const modelsToTry = ['gemini-3.8-flash', 'gemini-flash-latest'];
      let lastError: any = null;
      let rawResponseText = '';

      const isTransientSaturation = (msg: string) => {
        const m = msg.toLowerCase();
        return (
          m.includes('overloaded') ||
          m.includes('unavailable') ||
          m.includes('resource_exhausted') ||
          m.includes('429') ||
          m.includes('503') ||
          m.includes('timeout') ||
          m.includes('deadline') ||
          m.includes('temporarily')
        );
      };

      for (const modelName of modelsToTry) {
        // Permitir hasta 2 intentos por modelo si hay saturación temporal
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            const generatePromise = ai.models.generateContent({
              model: modelName,
              contents: {
                parts: [
                  {
                    inlineData: {
                      data: base64Data,
                      mimeType: detectedMimeType,
                    },
                  },
                  { text: ALBARAN_PROMPT },
                ],
              },
              config: {
                responseMimeType: 'application/json',
                temperature: 0.1,
              },
            });

            const timeoutPromise = new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`Timeout de OCR con ${modelName} (22s)`)), 22000)
            );

            const response = await Promise.race([generatePromise, timeoutPromise]);
            if (response && response.text) {
              rawResponseText = response.text;
              break; // Exito con este modelo
            }
          } catch (mErr: any) {
            const errMsg = mErr?.message || String(mErr);
            console.warn(`Intento ${attempt}/2 de OCR con ${modelName}:`, errMsg);
            lastError = mErr;

            // Si el error es de autenticación o API Key revocada/filtrada, fallar rápido sin esperar a probar otros modelos
            if (
              errMsg.includes('leaked') ||
              errMsg.includes('API key') ||
              errMsg.includes('PERMISSION_DENIED') ||
              errMsg.includes('API_KEY_INVALID') ||
              errMsg.includes('403') ||
              errMsg.includes('401')
            ) {
              return res.status(403).json({
                error: 'AVISA A LA OFICINA: La Clave API de Gemini actual fue reportada como revocada o no válida ("leaked"). Por favor, la oficina debe actualizar la clave GEMINI_API_KEY en Ajustes (Settings > Secrets) de Google AI Studio.',
                isApiKeyError: true,
                detail: errMsg,
              });
            }

            // Si es saturación o sobrecarga temporal y queda intento, esperar antes de reintentar
            if (attempt === 1 && isTransientSaturation(errMsg)) {
              await new Promise((res) => setTimeout(res, 1500));
              continue;
            }
          }
        }

        if (rawResponseText) {
          break; // Salir del bucle de modelos
        }
      }

      if (rawResponseText) {
        try {
          let cleanText = rawResponseText.trim();
          if (cleanText.startsWith('```')) {
            cleanText = cleanText.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
          }
          const jsonMatch = cleanText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            cleanText = jsonMatch[0];
          }
          const parsed = JSON.parse(cleanText);
          if (!parsed.origin && (parsed.destination || parsed.origen || parsed.datosDestino || parsed.origenDelDestino)) {
            parsed.origin = parsed.destination || parsed.origen || parsed.datosDestino || parsed.origenDelDestino;
          }
          if (!parsed.destination && parsed.origin) {
            parsed.destination = parsed.origin;
          }
          return res.json(parsed);
        } catch (pErr) {
          console.error('JSON parse error from Gemini:', pErr);
          return res.json({ notes: rawResponseText });
        }
      } else {
        return res.status(500).json({ error: lastError?.message || 'Sin respuesta de los modelos Gemini Vision' });
      }
    } catch (err: any) {
      console.error('Error in /api/scan-albaran:', err);
      return res.status(500).json({ error: err.message || 'Error procesando el albarán' });
    }
  });

  const isBlockedWebhookUrl = (rawUrl: string): boolean => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true;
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
  };

  // API Route: Estado de configuración de correo en el servidor (sin exponer secretos)
  app.get('/api/email-status', (_req, res) => {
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

    const defaultFrom = (process.env.EMAIL_FROM_ADDRESS || smtpUser || 'administracion@marraque.es').trim();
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

    res.json({
      serverConfigured,
      provider,
      defaultFrom,
      defaultSignerAddress,
      defaultReportRecipient,
    });
  });

  // API Route: Envío de Correo Electrónico (SMTP Nodemailer / Resend / Brevo / SendGrid / Webhook)
  app.post('/api/send-email', async (req, res) => {
    try {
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
      } = req.body || {};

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
      const smtpPort =
        Number(smtpConfig?.port || process.env.SMTP_PORT || process.env.EMAIL_PORT || process.env.MAIL_PORT || defaultPort) ||
        defaultPort;
      const smtpSecure =
        smtpConfig?.secure !== undefined
          ? Boolean(smtpConfig.secure)
          : process.env.SMTP_SECURE !== undefined
          ? process.env.SMTP_SECURE === 'true'
          : smtpPort === 465;

      const fromAddress = (from || process.env.EMAIL_FROM_ADDRESS || smtpUser || 'administracion@marraque.es').trim();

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

      const recipients = (
        Array.isArray(resolvedRawTo) ? resolvedRawTo : typeof resolvedRawTo === 'string' ? resolvedRawTo.split(/[,;]+/) : []
      )
        .map((r) => r.trim())
        .filter((r) => r.length > 3 && r.includes('@'));

      if (recipients.length === 0) {
        return res.status(400).json({ success: false, error: 'El campo "to" (destinatario válido) es obligatorio.' });
      }

      const targetApiKey = (
        apiKey ||
        process.env.EMAIL_API_KEY ||
        process.env.RESEND_API_KEY ||
        process.env.BREVO_API_KEY ||
        process.env.SENDGRID_API_KEY ||
        ''
      ).trim();
      const targetWebhook = (webhookUrl || process.env.EMAIL_WEBHOOK_URL || process.env.WEBHOOK_URL || '').trim();

      const cleanAttachments = Array.isArray(attachments)
        ? attachments
            .filter((a: any) => a && a.filename && a.content)
            .map((a: any) => {
              const raw = String(a.content);
              const idx = raw.indexOf('base64,');
              return {
                filename: String(a.filename).slice(0, 120),
                content: idx !== -1 ? raw.slice(idx + 7).trim() : raw.trim(),
                contentType: a.contentType || 'image/jpeg',
                cid: a.cid ? String(a.cid) : undefined,
              };
            })
        : [];

      const hasExplicitClientSmtp = Boolean(smtpConfig?.user && smtpConfig?.pass);
      const hasServerSmtp = Boolean(smtpUser && smtpPass && smtpHost);
      const isResend = targetApiKey.startsWith('re_') || targetWebhook.includes('resend.com');
      const isBrevo = targetApiKey.startsWith('xkeysib-') || targetWebhook.includes('brevo.com') || targetWebhook.includes('sendinblue.com');
      const isSendGrid = targetApiKey.startsWith('SG.') || targetWebhook.includes('sendgrid.com');

      const useSmtp = hasExplicitClientSmtp || (!isResend && !isBrevo && !isSendGrid && hasServerSmtp);

      console.log('\n==================================================');
      console.log(`📧 [Servidor /api/send-email] Destinatarios: ${recipients.join(', ')} | Asunto: ${subject}`);
      console.log(`• Adjuntos: ${cleanAttachments.length} | SMTP: ${useSmtp ? smtpHost : 'No'}`);

      if (useSmtp && smtpHost && smtpUser && smtpPass) {
        const transporter = createSmtpTransport({
          host: smtpHost,
          port: smtpPort,
          secure: smtpSecure,
          auth: { user: smtpUser, pass: smtpPass },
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

        const info = await transporter.sendMail({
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
            ...(att.cid ? { cid: att.cid, contentDisposition: 'inline' as const } : {}),
          })),
        });

        console.log(`✅ [Servidor SMTP] Enviado (${info.messageId})`);
        console.log('==================================================\n');
        return res.json({
          success: true,
          provider: `SMTP (${smtpHost})`,
          messageId: info.messageId,
          message: `Correo enviado exitosamente a ${recipients.join(', ')} mediante SMTP (${smtpHost}).`,
        });
      }

      let providerName = 'Desconocido';
      let requestUrl = '';
      const requestHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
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
          sender: { name: 'Áridos Marraque - Planta RCD', email: fromAddress },
          to: recipients.map((email) => ({ email, name: email.split('@')[0] })),
          subject: subject || 'Notificación Planta RCD',
          htmlContent: html || `<pre>${text || ''}</pre>`,
          textContent: text || '',
          ...(cleanAttachments.length > 0
            ? {
                attachment: cleanAttachments.map((a) => ({ name: a.filename, content: a.content })),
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
          content: [{ type: 'text/html', value: html || text || 'Notificación Planta RCD' }],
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
            error: 'La URL de webhook proporcionada no está permitida.',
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
        console.warn('⚠️ [Servidor /api/send-email] Sin servicio de correo configurado.');
        console.log('==================================================\n');
        return res.status(400).json({
          success: false,
          isConfigured: false,
          error:
            'No hay ningún servicio de correo configurado. Introduzca SMTP/Gmail, Clave API (Resend/Brevo/SendGrid) o Webhook en Ajustes -> Correo o en las variables de entorno del servidor.',
        });
      }

      const fetchResponse = await fetch(requestUrl, {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify(requestPayload),
      });

      const responseText = await fetchResponse.text();
      console.log(`• Respuesta (${providerName}): ${fetchResponse.status}`);
      console.log('==================================================\n');

      let parsedResponseBody: any = null;
      try {
        parsedResponseBody = JSON.parse(responseText);
      } catch {
        parsedResponseBody = responseText;
      }

      if (fetchResponse.ok) {
        return res.json({
          success: true,
          provider: providerName,
          status: fetchResponse.status,
          message: `Correo enviado exitosamente a ${recipients.join(', ')} a través de ${providerName}.`,
          responseBody: parsedResponseBody,
        });
      } else {
        let helpfulTip = '';
        if (isResend && (responseText.includes('domain') || responseText.includes('verified') || fetchResponse.status === 403)) {
          helpfulTip = ' [Aviso Resend: Si aún no ha verificado el dominio, use onboarding@resend.dev o SMTP/Brevo].';
        } else if (isBrevo && (fetchResponse.status === 401 || fetchResponse.status === 403)) {
          helpfulTip = ' [Aviso Brevo: Compruebe API Key y remitente autorizado].';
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
      console.error('❌ [Servidor /api/send-email] Error fatal:', err);
      return res.status(500).json({
        success: false,
        error: `Error al enviar correo: ${err?.message || 'Error de red en el servidor'}`,
      });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
