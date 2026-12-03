import React, { useState, useEffect } from 'react';
import { X, Database, MessageSquare, Check, Copy, AlertTriangle, Save, Send, Sparkles, Server, Mail, RefreshCw, Terminal, Info, HelpCircle, ShieldCheck, Calendar } from 'lucide-react';
import { SupabaseService } from '../services/supabaseClient';
import { UltramsgService } from '../services/ultramsgService';
import { EmailService, EmailServerStatus } from '../services/emailService';
import { RCDService } from '../services/rcdStorage';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDataChanged: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, onDataChanged }) => {
  const [activeTab, setActiveTab] = useState<'supabase' | 'ultramsg' | 'email'>('supabase');

  // Supabase state
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseAnonKey, setSupabaseAnonKey] = useState('');
  const [supabaseSaved, setSupabaseSaved] = useState(false);
  const [sqlCopied, setSqlCopied] = useState(false);
  const [migrationCopied, setMigrationCopied] = useState(false);

  // Ultramsg state
  const [instanceId, setInstanceId] = useState('');
  const [token, setToken] = useState('');
  const [ultramsgSaved, setUltramsgSaved] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [testStatus, setTestStatus] = useState<{ loading: boolean; message?: string; success?: boolean }>({ loading: false });

  // Email Service state
  const [emailWebhookUrl, setEmailWebhookUrl] = useState('');
  const [emailApiKey, setEmailApiKey] = useState('');
  const [emailFromAddress, setEmailFromAddress] = useState('');
  const [emailSignerAddress, setEmailSignerAddress] = useState('');
  const [emailReportRecipient, setEmailReportRecipient] = useState('');
  const [emailDailyReportEnabled, setEmailDailyReportEnabled] = useState(true);
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('465');
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpSecure, setSmtpSecure] = useState(true);
  const [showSmtpSection, setShowSmtpSection] = useState(false);
  const [serverEmailStatus, setServerEmailStatus] = useState<EmailServerStatus | null>(null);

  const [emailSaved, setEmailSaved] = useState(false);
  const [testEmailAddress, setTestEmailAddress] = useState('');
  const [testEmailStatus, setTestEmailStatus] = useState<{ loading: boolean; message?: string; success?: boolean }>({ loading: false });
  const [testReportStatus, setTestReportStatus] = useState<{ loading: boolean; message?: string; success?: boolean }>({ loading: false });
  const [diagMessage, setDiagMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      const supCreds = SupabaseService.getCredentials();
      setSupabaseUrl(supCreds.url);
      setSupabaseAnonKey(supCreds.anonKey);

      const ultraConfig = UltramsgService.getConfig();
      setInstanceId(ultraConfig.instanceId);
      setToken(ultraConfig.token);

      const emailConfig = EmailService.getConfig();
      setEmailWebhookUrl(emailConfig.webhookUrl);
      setEmailApiKey(emailConfig.apiKey);
      setEmailFromAddress(emailConfig.fromAddress);
      setEmailSignerAddress(emailConfig.signerAddress);
      setEmailReportRecipient(emailConfig.reportRecipient);
      setEmailDailyReportEnabled(emailConfig.dailyReportEnabled);
      setSmtpHost(emailConfig.smtpHost);
      setSmtpPort(emailConfig.smtpPort || '465');
      setSmtpUser(emailConfig.smtpUser);
      setSmtpPass(emailConfig.smtpPass);
      setSmtpSecure(emailConfig.smtpSecure);
      if (emailConfig.smtpUser || emailConfig.smtpHost) {
        setShowSmtpSection(true);
      }

      EmailService.fetchServerStatus(true).then((status) => {
        setServerEmailStatus(status);
        if (!emailConfig.reportRecipient && status.defaultReportRecipient) {
          setEmailReportRecipient(status.defaultReportRecipient);
        }
        EmailService.printDiagnosticToConsole();
      });
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveSupabase = (e: React.FormEvent) => {
    e.preventDefault();
    SupabaseService.saveCredentials(supabaseUrl, supabaseAnonKey);
    setSupabaseSaved(true);
    setTimeout(() => setSupabaseSaved(false), 3000);
    onDataChanged();
  };

  const handlePurgeAndResync = () => {
    RCDService.clearAllData();
    onDataChanged();
    setSupabaseSaved(true);
    setTimeout(() => setSupabaseSaved(false), 3000);
  };

  const handleSaveUltramsg = (e: React.FormEvent) => {
    e.preventDefault();
    UltramsgService.saveConfig(instanceId, token);
    setUltramsgSaved(true);
    setTimeout(() => setUltramsgSaved(false), 3000);
  };

  const handleSaveEmail = (e: React.FormEvent) => {
    e.preventDefault();
    EmailService.saveConfig(emailWebhookUrl, emailApiKey, emailFromAddress, emailSignerAddress, {
      reportRecipient: emailReportRecipient,
      dailyReportEnabled: emailDailyReportEnabled,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPass,
      smtpSecure,
    });
    setEmailSaved(true);
    setTimeout(() => setEmailSaved(false), 3000);
    EmailService.printDiagnosticToConsole();
  };

  const handleTriggerConsoleDiag = () => {
    EmailService.printDiagnosticToConsole();
    const config = EmailService.getConfig();
    const srv = serverEmailStatus?.serverConfigured ? serverEmailStatus.provider : 'No configurado';
    setDiagMessage(
      `Diagnóstico en consola F12. Servidor: ${srv} | Remitente: ${config.fromAddress} | Destinatario Informe: ${config.reportRecipient || 'Por defecto'}`
    );
    setTimeout(() => setDiagMessage(null), 8000);
  };

  const handleApplyPreset = (preset: 'gmail_smtp' | 'brevo' | 'resend' | 'sendgrid' | 'webhook') => {
    if (preset === 'gmail_smtp') {
      setShowSmtpSection(true);
      setSmtpHost('smtp.gmail.com');
      setSmtpPort('465');
      setSmtpSecure(true);
      setEmailWebhookUrl('');
      setEmailApiKey('');
    } else if (preset === 'brevo') {
      setShowSmtpSection(false);
      setEmailWebhookUrl('');
      if (!emailFromAddress) setEmailFromAddress('administracion@marraque.es');
    } else if (preset === 'resend') {
      setShowSmtpSection(false);
      setEmailWebhookUrl('https://api.resend.com/emails');
      if (!emailFromAddress) setEmailFromAddress('onboarding@resend.dev');
    } else if (preset === 'sendgrid') {
      setShowSmtpSection(false);
      setEmailWebhookUrl('');
      if (!emailFromAddress) setEmailFromAddress('administracion@marraque.es');
    } else if (preset === 'webhook') {
      setShowSmtpSection(false);
      setEmailWebhookUrl('https://hook.eu1.make.com/tu-webhook-o-zapier');
    }
  };

  const handleSendTestWhatsApp = async () => {
    if (!testPhone) return;
    setTestStatus({ loading: true });
    const res = await UltramsgService.sendWhatsApp(
      testPhone,
      '🧪 *Planta de Residuos RCD*\n\nPrueba de integración con Ultramsg completada con éxito. ¡Los avisos de descarga RCD y certificados están listos!'
    );
    if (res.success) {
      setTestStatus({ loading: false, success: true, message: '¡WhatsApp de prueba enviado correctamente!' });
    } else {
      setTestStatus({ loading: false, success: false, message: `Error: ${res.error}` });
    }
  };

  const handleSendTestEmail = async () => {
    const target = (testEmailAddress || emailReportRecipient || emailSignerAddress || '').trim();
    if (!target) return;
    setTestEmailStatus({ loading: true, message: 'Enviando petición a través del servidor (/api/send-email)...' });
    const res = await EmailService.sendEmail({
      to: target,
      subject: '🧪 [Planta RCD] Prueba de Notificación por Correo Electrónico',
      textBody: 'Prueba de integración con el servicio de Correo Electrónico RCD completada con éxito.',
      htmlBody:
        '<h3>🧪 Áridos Marraque - Planta RCD</h3><p>Prueba de integración con el servicio de Correo Electrónico RCD completada con éxito. ¡Las notificaciones automáticas de albaranes, certificados e informes diarios están operativas!</p>',
    });
    if (res.success) {
      setTestEmailStatus({
        loading: false,
        success: true,
        message: res.message || `¡Correo de prueba enviado con éxito a ${target}!`,
      });
    } else {
      setTestEmailStatus({ loading: false, success: false, message: `Error: ${res.error}` });
    }
  };

  const handleSendManualDailyReport = async () => {
    const target = (testEmailAddress || emailReportRecipient || '').trim() || undefined;
    setTestReportStatus({
      loading: true,
      message: 'Recopilando albaranes e hidratando fotografías del último día con entradas...',
    });
    try {
      const res = await RCDService.sendLastDayEntriesReportManual(target);
      if (res.success) {
        setTestReportStatus({
          loading: false,
          success: true,
          message: `¡Informe enviado (${res.provider || 'Servidor'})! Jornada: ${res.reportDate} · ${res.totalEntries} entradas · ${res.totalPhotos} fotos adjuntas (${res.partsSent} correo/s).`,
        });
      } else {
        setTestReportStatus({
          loading: false,
          success: false,
          message: `Error al enviar informe: ${res.error}`,
        });
      }
    } catch (err: any) {
      setTestReportStatus({
        loading: false,
        success: false,
        message: `Error inesperado al generar el informe: ${err?.message || String(err)}`,
      });
    }
  };

  const sqlMigrationCode = `-- ========================================================
-- SCRIPT DE ACTUALIZACIÓN / MIGRACIÓN RÁPIDA PARA SUPABASE
-- (Ejecute esto en el SQL Editor de Supabase)
-- ========================================================

-- 1. Campos de Punteo y Conciliación SAP en Albaranes
ALTER TABLE IF EXISTS public.rcd_albaranes
    ADD COLUMN IF NOT EXISTS rcd_sap_checked BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS rcd_sap_checked_at TEXT,
    ADD COLUMN IF NOT EXISTS rcd_sap_checked_by TEXT,
    ADD COLUMN IF NOT EXISTS rcd_sap_notes TEXT;

-- 2. Campos de Firma Digital y Certificados
ALTER TABLE IF EXISTS public.rcd_certificates
    ADD COLUMN IF NOT EXISTS rcd_status TEXT DEFAULT 'Pendiente de Firma',
    ADD COLUMN IF NOT EXISTS rcd_signature_data TEXT,
    ADD COLUMN IF NOT EXISTS rcd_signed_at TEXT,
    ADD COLUMN IF NOT EXISTS rcd_signer_name TEXT,
    ADD COLUMN IF NOT EXISTS rcd_signer_nif TEXT,
    ADD COLUMN IF NOT EXISTS rcd_fnmt_cert_issuer TEXT,
    ADD COLUMN IF NOT EXISTS rcd_fnmt_cert_serial TEXT,
    ADD COLUMN IF NOT EXISTS rcd_fnmt_hash TEXT,
    ADD COLUMN IF NOT EXISTS rcd_signature_type TEXT,
    ADD COLUMN IF NOT EXISTS rcd_signed_pdf_data TEXT,
    ADD COLUMN IF NOT EXISTS rcd_signed_pdf_filename TEXT;`;

  const sqlDDLCode = `-- ========================================================
-- SQL COMPLETO PARA CREAR LAS TABLAS RCD DESDE CERO
-- ========================================================
CREATE TABLE IF NOT EXISTS public.rcd_clients (
    rcd_id TEXT PRIMARY KEY,
    rcd_code TEXT NOT NULL UNIQUE,
    rcd_name TEXT NOT NULL,
    rcd_cif TEXT NOT NULL,
    rcd_email TEXT,
    rcd_mobile TEXT,
    rcd_notify_email BOOLEAN DEFAULT TRUE,
    rcd_notify_mobile BOOLEAN DEFAULT TRUE,
    rcd_address TEXT,
    rcd_contact_person TEXT,
    rcd_created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.rcd_albaranes (
    rcd_id TEXT PRIMARY KEY,
    rcd_num_albaran TEXT NOT NULL UNIQUE,
    rcd_client_id TEXT REFERENCES public.rcd_clients(rcd_id) ON DELETE SET NULL,
    rcd_client_name TEXT NOT NULL,
    rcd_client_code TEXT NOT NULL,
    rcd_date TEXT NOT NULL,
    rcd_time TEXT NOT NULL,
    rcd_waste_type_code TEXT NOT NULL,
    rcd_waste_type_name TEXT NOT NULL,
    rcd_quantity_tons NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    rcd_license_plate TEXT NOT NULL,
    rcd_driver_name TEXT,
    rcd_albaran_photo_url TEXT,
    rcd_truck_photo_url TEXT,
    rcd_unload_photo_url TEXT,
    rcd_plant_zone TEXT,
    rcd_gps_coords TEXT,
    rcd_certified BOOLEAN DEFAULT FALSE,
    rcd_certificate_id TEXT,
    rcd_certificate_number TEXT,
    rcd_notifications_sent JSONB DEFAULT '{"mobileSent": false, "emailSent": false}'::jsonb,
    rcd_sap_checked BOOLEAN DEFAULT FALSE,
    rcd_sap_checked_at TEXT,
    rcd_sap_checked_by TEXT,
    rcd_sap_notes TEXT,
    rcd_created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.rcd_certificates (
    rcd_id TEXT PRIMARY KEY,
    rcd_certificate_number TEXT NOT NULL UNIQUE,
    rcd_issue_date TEXT NOT NULL,
    rcd_client_id TEXT REFERENCES public.rcd_clients(rcd_id) ON DELETE SET NULL,
    rcd_client_name TEXT NOT NULL,
    rcd_client_cif TEXT NOT NULL,
    rcd_third_party_name TEXT,
    rcd_third_party_cif TEXT,
    rcd_construction_site_name TEXT,
    rcd_construction_site_address TEXT,
    rcd_albaran_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    rcd_waste_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
    rcd_total_tons NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    rcd_issuer_name TEXT,
    rcd_verification_code TEXT NOT NULL,
    rcd_status TEXT DEFAULT 'Pendiente de Firma',
    rcd_signature_data TEXT,
    rcd_signed_at TEXT,
    rcd_signer_name TEXT,
    rcd_signer_nif TEXT,
    rcd_fnmt_cert_issuer TEXT,
    rcd_fnmt_cert_serial TEXT,
    rcd_fnmt_hash TEXT,
    rcd_signature_type TEXT,
    rcd_signed_pdf_data TEXT,
    rcd_signed_pdf_filename TEXT,
    rcd_created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.rcd_users (
    rcd_id TEXT PRIMARY KEY,
    rcd_name TEXT NOT NULL,
    rcd_username_nif_cif TEXT NOT NULL UNIQUE,
    rcd_code TEXT NOT NULL,
    rcd_user_type TEXT NOT NULL,
    rcd_client_code TEXT,
    rcd_created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.rcd_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rcd_albaranes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rcd_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rcd_users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Acceso rcd_clients" ON public.rcd_clients FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso rcd_albaranes" ON public.rcd_albaranes FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso rcd_certificates" ON public.rcd_certificates FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso rcd_users" ON public.rcd_users FOR ALL USING (true) WITH CHECK (true);`;

  const copySqlToClipboard = () => {
    navigator.clipboard.writeText(sqlDDLCode);
    setSqlCopied(true);
    setTimeout(() => setSqlCopied(false), 3000);
  };

  const copyMigrationToClipboard = () => {
    navigator.clipboard.writeText(sqlMigrationCode);
    setMigrationCopied(true);
    setTimeout(() => setMigrationCopied(false), 3000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden my-auto">
        
        {/* Header */}
        <div className="bg-slate-950 px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="bg-emerald-500/20 text-emerald-400 p-2 rounded-lg border border-emerald-500/30">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">Configuración de Base de Datos y WhatsApp</h2>
              <p className="text-xs text-slate-400">Conexión con Supabase y Ultramsg API</p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-800 bg-slate-950/50 px-6 pt-2">
          <button
            onClick={() => setActiveTab('supabase')}
            className={`flex items-center space-x-2 px-4 py-2.5 font-bold text-xs sm:text-sm border-b-2 transition ${
              activeTab === 'supabase'
                ? 'border-emerald-500 text-emerald-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Database className="w-4 h-4" />
            <span>1. Supabase BBDD (Campos RCD_)</span>
          </button>

          <button
            onClick={() => setActiveTab('ultramsg')}
            className={`flex items-center space-x-2 px-4 py-2.5 font-bold text-xs sm:text-sm border-b-2 transition ${
              activeTab === 'ultramsg'
                ? 'border-emerald-500 text-emerald-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span>2. WhatsApp Ultramsg</span>
          </button>

          <button
            onClick={() => setActiveTab('email')}
            className={`flex items-center space-x-2 px-4 py-2.5 font-bold text-xs sm:text-sm border-b-2 transition ${
              activeTab === 'email'
                ? 'border-emerald-500 text-emerald-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Mail className="w-4 h-4" />
            <span>3. Correo Electrónico</span>
          </button>
        </div>

        <div className="p-6 max-h-[75vh] overflow-y-auto space-y-6">

          {/* TAB 1: SUPABASE */}
          {activeTab === 'supabase' && (
            <div className="space-y-6">
              
              <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-4 text-xs text-emerald-300 space-y-2">
                <div className="flex items-center space-x-2 font-bold text-sm text-emerald-400">
                  <Sparkles className="w-4 h-4" />
                  <span>Compatibilidad garantizada con su BBDD de Mantenimientos</span>
                </div>
                <p>
                  Todos los campos de la aplicación RCD están prefijados con <code className="bg-slate-950 px-1.5 py-0.5 rounded text-emerald-400 font-mono">rcd_</code> y las tablas son <code className="bg-slate-950 px-1.5 py-0.5 rounded text-emerald-400 font-mono">rcd_clients</code>, <code className="bg-slate-950 px-1.5 py-0.5 rounded text-emerald-400 font-mono">rcd_albaranes</code> y <code className="bg-slate-950 px-1.5 py-0.5 rounded text-emerald-400 font-mono">rcd_certificates</code> para evitar cualquier interferencia con las tablas existentes de mantenimientos.
                </p>
              </div>

              {/* Supabase Form */}
              <form onSubmit={handleSaveSupabase} className="bg-slate-950 p-4 border border-slate-800 rounded-xl space-y-4">
                <h3 className="text-sm font-bold text-white flex items-center justify-between">
                  <span>Credenciales de Supabase Project</span>
                  {SupabaseService.isConfigured() ? (
                    <span className="text-xs bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                      ● Conectado a Supabase
                    </span>
                  ) : (
                    <span className="text-xs bg-amber-500/20 text-amber-400 border border-amber-500/30 px-2 py-0.5 rounded-full">
                      ⚠️ Sin Configurar
                    </span>
                  )}
                </h3>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    URL del proyecto Supabase (Project URL)
                  </label>
                  <input
                    type="url"
                    placeholder="https://xyzcompany.supabase.co"
                    value={supabaseUrl}
                    onChange={(e) => setSupabaseUrl(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Clave pública / Anon Key (API Key)
                  </label>
                  <input
                    type="password"
                    placeholder="eyJhbGciOiJIUzI1NiIsInR..."
                    value={supabaseAnonKey}
                    onChange={(e) => setSupabaseAnonKey(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="flex items-center space-x-2">
                    <button
                      type="submit"
                      className="flex items-center space-x-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 py-2 rounded-lg text-xs transition shadow-md shadow-emerald-500/20"
                    >
                      <Save className="w-4 h-4" />
                      <span>Guardar y Conectar Supabase</span>
                    </button>

                    <button
                      type="button"
                      onClick={handlePurgeAndResync}
                      title="Limpia la caché del navegador y recarga los datos directamente desde Supabase"
                      className="flex items-center space-x-1.5 bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 font-semibold px-3 py-2 rounded-lg text-xs transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
                      <span>Limpiar Caché y Resincronizar</span>
                    </button>
                  </div>

                  {supabaseSaved && (
                    <span className="text-xs text-emerald-400 font-bold flex items-center space-x-1">
                      <Check className="w-4 h-4" />
                      <span>¡Sincronizado con Supabase!</span>
                    </span>
                  )}
                </div>
              </form>

              {/* SQL Migration Box */}
              <div className="bg-slate-950 border border-emerald-500/30 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center space-x-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Script de Actualización / Migración Rápida</span>
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Ejecute este comando en Supabase si ya tenía tablas creadas para añadir las nuevas columnas de <strong>Punteo / Conciliación SAP</strong> y <strong>Firma Digital FNMT</strong> sin perder ningún dato.
                    </p>
                  </div>
                  <button
                    onClick={copyMigrationToClipboard}
                    className="flex items-center space-x-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-xs text-emerald-300 border border-emerald-500/40 px-3 py-1.5 rounded-lg transition shrink-0"
                  >
                    {migrationCopied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    <span>{migrationCopied ? '¡Copiado!' : 'Copiar Migración'}</span>
                  </button>
                </div>

                <pre className="bg-slate-900 border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-emerald-300 max-h-36 overflow-y-auto whitespace-pre-wrap select-all">
                  {sqlMigrationCode}
                </pre>
              </div>

              {/* SQL DDL Box */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider">Código SQL Completo (Creación desde cero)</h4>
                    <p className="text-[11px] text-slate-400">Copie este código y ejecútelo en el <strong>SQL Editor</strong> de Supabase si instala la BBDD por primera vez.</p>
                  </div>
                  <button
                    onClick={copySqlToClipboard}
                    className="flex items-center space-x-1.5 bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 border border-slate-700 px-3 py-1.5 rounded-lg transition shrink-0"
                  >
                    {sqlCopied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    <span>{sqlCopied ? '¡Copiado!' : 'Copiar SQL'}</span>
                  </button>
                </div>

                <pre className="bg-slate-900 border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-slate-300 max-h-48 overflow-y-auto whitespace-pre-wrap select-all">
                  {sqlDDLCode}
                </pre>
              </div>

            </div>
          )}

          {/* TAB 2: ULTRAMSG */}
          {activeTab === 'ultramsg' && (
            <div className="space-y-6">

              <div className="bg-sky-500/10 border border-sky-500/20 rounded-xl p-4 text-xs text-sky-300 space-y-2">
                <div className="flex items-center space-x-2 font-bold text-sm text-sky-400">
                  <MessageSquare className="w-4 h-4" />
                  <span>Notificaciones WhatsApp Automatizadas con Ultramsg</span>
                </div>
                <p>
                  Al registrar albaranes de entrada o emitir certificados, la aplicación enviará automáticamente los detalles del ticket o certificado al WhatsApp del cliente si la opción de móvil está activada.
                </p>
              </div>

              <form onSubmit={handleSaveUltramsg} className="bg-slate-950 p-4 border border-slate-800 rounded-xl space-y-4">
                <h3 className="text-sm font-bold text-white flex items-center justify-between">
                  <span>Configuración de la API Ultramsg</span>
                  {UltramsgService.isConfigured() ? (
                    <span className="text-xs bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                      ● Ultramsg Activo
                    </span>
                  ) : (
                    <span className="text-xs bg-slate-800 text-slate-400 border border-slate-700 px-2 py-0.5 rounded-full">
                      Sin Configurar
                    </span>
                  )}
                </h3>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Ultramsg Instance ID
                  </label>
                  <input
                    type="text"
                    placeholder="instance12345"
                    value={instanceId}
                    onChange={(e) => setInstanceId(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Ultramsg Token
                  </label>
                  <input
                    type="password"
                    placeholder="abc123xyztoken"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500 font-mono"
                  />
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="submit"
                    className="flex items-center space-x-2 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold px-4 py-2 rounded-lg text-xs transition"
                  >
                    <Save className="w-4 h-4" />
                    <span>Guardar Ultramsg</span>
                  </button>

                  {ultramsgSaved && (
                    <span className="text-xs text-sky-400 font-bold flex items-center space-x-1">
                      <Check className="w-4 h-4" />
                      <span>¡Configuración de Ultramsg guardada!</span>
                    </span>
                  )}
                </div>
              </form>

              {/* Test Phone Box */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider">Probar Envío de WhatsApp</h4>
                <div className="flex gap-2">
                  <input
                    type="tel"
                    placeholder="+34600000000"
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="button"
                    disabled={testStatus.loading || !testPhone}
                    onClick={handleSendTestWhatsApp}
                    className="flex items-center space-x-2 bg-slate-800 hover:bg-slate-700 text-sky-400 font-bold px-4 py-2 rounded-lg text-xs transition border border-slate-700 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{testStatus.loading ? 'Enviando...' : 'Probar Envío'}</span>
                  </button>
                </div>

                {testStatus.message && (
                  <p className={`text-xs font-medium mt-1 ${testStatus.success ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {testStatus.message}
                  </p>
                )}
              </div>

            </div>
          )}

          {/* TAB 3: EMAIL */}
          {activeTab === 'email' && (
            <div className="space-y-6">

              {/* Estado del servidor Vercel / Node.js */}
              <div className={`rounded-xl p-4 text-xs border space-y-2 ${
                serverEmailStatus?.serverConfigured
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              }`}>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center space-x-2 font-bold text-sm">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>
                      {serverEmailStatus?.serverConfigured
                        ? `Servidor de Correo Activo: ${serverEmailStatus.provider}`
                        : 'Variables de Correo en Servidor (Vercel): No detectadas'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleTriggerConsoleDiag}
                    className="flex items-center space-x-1.5 bg-slate-900 hover:bg-slate-800 text-emerald-400 border border-emerald-500/30 px-2.5 py-1 rounded text-[11px] font-mono transition"
                  >
                    <Terminal className="w-3.5 h-3.5" />
                    <span>Diagnóstico (F12)</span>
                  </button>
                </div>
                <p className="text-[11px] opacity-90">
                  {serverEmailStatus?.serverConfigured
                    ? 'El envío funciona automáticamente desde cualquier dispositivo (ordenador de oficina o móviles de operarios) usando las credenciales del servidor.'
                    : 'Para que funcione desde cualquier móvil sin configurar cada dispositivo, añade en Vercel Environment Variables: GMAIL_USER + GMAIL_APP_PASSWORD (o SMTP_HOST/SMTP_USER/SMTP_PASS, o RESEND_API_KEY / BREVO_API_KEY) y DAILY_REPORT_EMAIL.'}
                </p>
                {diagMessage && (
                  <p className="text-[11px] text-amber-300 bg-slate-950/60 border border-amber-500/20 p-2 rounded">
                    {diagMessage}
                  </p>
                )}
              </div>

              {/* Informe Diario Automático */}
              <div className="bg-sky-500/10 border border-sky-500/30 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center space-x-2 text-sky-400 font-bold text-sm">
                    <Calendar className="w-4 h-4 shrink-0" />
                    <span>Informe Automático del Último Día con Entradas (con Fotos)</span>
                  </div>
                  <label className="flex items-center space-x-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={emailDailyReportEnabled}
                      onChange={(e) => setEmailDailyReportEnabled(e.target.checked)}
                      className="w-4 h-4 rounded accent-emerald-500"
                    />
                    <span className="text-xs font-bold text-white">
                      {emailDailyReportEnabled ? 'Activado' : 'Desactivado'}
                    </span>
                  </label>
                </div>
                <p className="text-xs text-slate-300">
                  Al registrar el <strong>primer albarán del día</strong>, la aplicación enviará automáticamente por correo todas las entradas del <strong>último día en que hubo movimientos</strong>, incluyendo todos los datos de los albaranes y sus fotos adjuntas.
                </p>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Destinatario(s) del Informe Diario (separados por coma si son varios)
                  </label>
                  <input
                    type="text"
                    placeholder="aridosmarraque@gmail.com, administracion@marraque.es"
                    value={emailReportRecipient}
                    onChange={(e) => setEmailReportRecipient(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500 font-mono"
                  />
                </div>
              </div>

              {/* Quick Presets Selector */}
              <div className="bg-slate-950 p-3 border border-slate-800 rounded-xl space-y-2">
                <span className="text-xs font-semibold text-slate-300 flex items-center space-x-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>Configuración Rápida por Proveedor:</span>
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => handleApplyPreset('gmail_smtp')}
                    className="bg-slate-900 hover:bg-slate-800 text-left p-2 rounded-lg border border-emerald-500/40 hover:border-emerald-400 transition group"
                  >
                    <div className="font-bold text-emerald-400 flex items-center justify-between">
                      <span>Gmail SMTP</span>
                      <span className="text-[9px] bg-emerald-500/20 text-emerald-300 px-1 rounded">Recomendado</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">smtp.gmail.com + Contraseña App</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleApplyPreset('brevo')}
                    className="bg-slate-900 hover:bg-slate-800 text-left p-2 rounded-lg border border-slate-700 hover:border-emerald-500/50 transition group"
                  >
                    <div className="font-bold text-white group-hover:text-emerald-400">Brevo</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">300/día gratis (xkeysib-...)</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleApplyPreset('resend')}
                    className="bg-slate-900 hover:bg-slate-800 text-left p-2 rounded-lg border border-slate-700 hover:border-emerald-500/50 transition group"
                  >
                    <div className="font-bold text-white group-hover:text-emerald-400">Resend</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">API Key (re_...)</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleApplyPreset('sendgrid')}
                    className="bg-slate-900 hover:bg-slate-800 text-left p-2 rounded-lg border border-slate-700 hover:border-emerald-500/50 transition group"
                  >
                    <div className="font-bold text-white group-hover:text-emerald-400">SendGrid</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">API Key (SG....)</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleApplyPreset('webhook')}
                    className="bg-slate-900 hover:bg-slate-800 text-left p-2 rounded-lg border border-slate-700 hover:border-emerald-500/50 transition group"
                  >
                    <div className="font-bold text-white group-hover:text-emerald-400">Webhook</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">Make / Zapier / n8n</div>
                  </button>
                </div>
              </div>

              <form onSubmit={handleSaveEmail} className="bg-slate-950 p-4 border border-slate-800 rounded-xl space-y-4">
                <h3 className="text-sm font-bold text-white flex items-center justify-between">
                  <span>Parámetros del Servicio de Correo</span>
                  <button
                    type="button"
                    onClick={() => setShowSmtpSection((v) => !v)}
                    className="text-xs text-sky-400 hover:text-sky-300 underline"
                  >
                    {showSmtpSection ? 'Ocultar Ajustes SMTP / Gmail' : 'Configurar SMTP / Gmail manual'}
                  </button>
                </h3>

                {showSmtpSection && (
                  <div className="bg-slate-900/70 border border-slate-700 rounded-xl p-3 space-y-3">
                    <div className="text-xs font-bold text-emerald-400">Credenciales SMTP / Gmail (Nodemailer)</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-300 mb-1">Servidor SMTP (Host)</label>
                        <input
                          type="text"
                          placeholder="smtp.gmail.com"
                          value={smtpHost}
                          onChange={(e) => setSmtpHost(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-300 mb-1">Puerto</label>
                        <input
                          type="text"
                          placeholder="465"
                          value={smtpPort}
                          onChange={(e) => {
                            setSmtpPort(e.target.value);
                            setSmtpSecure(e.target.value.trim() === '465');
                          }}
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-300 mb-1">Usuario / Cuenta Gmail</label>
                        <input
                          type="email"
                          placeholder="tuempresa@gmail.com"
                          value={smtpUser}
                          onChange={(e) => setSmtpUser(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-300 mb-1">Contraseña de Aplicación (16 letras)</label>
                        <input
                          type="password"
                          placeholder="xxxx xxxx xxxx xxxx"
                          value={smtpPass}
                          onChange={(e) => setSmtpPass(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                        />
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-400">
                      Si usas Gmail, crea una <strong>Contraseña de aplicación</strong> en Cuenta de Google → Seguridad → Verificación en 2 pasos → Contraseñas de aplicaciones.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Correo Emisor de la Planta (From)
                    </label>
                    <input
                      type="email"
                      placeholder="administracion@marraque.es"
                      value={emailFromAddress}
                      onChange={(e) => setEmailFromAddress(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Responsable de Firma de Certificados
                    </label>
                    <input
                      type="email"
                      placeholder="administracion@marraque.es"
                      value={emailSignerAddress}
                      onChange={(e) => setEmailSignerAddress(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Clave de API (Opcional si ya usas SMTP o Variables de Vercel)
                  </label>
                  <input
                    type="password"
                    placeholder="xkeysib-... (Brevo) o re_... (Resend) o SG.... (SendGrid)"
                    value={emailApiKey}
                    onChange={(e) => setEmailApiKey(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    URL Webhook / Servidor Personalizado (Opcional)
                  </label>
                  <input
                    type="url"
                    placeholder="https://api.resend.com/emails o webhook de Make/Zapier/n8n"
                    value={emailWebhookUrl}
                    onChange={(e) => setEmailWebhookUrl(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                  />
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="submit"
                    className="flex items-center space-x-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 py-2 rounded-lg text-xs transition"
                  >
                    <Save className="w-4 h-4" />
                    <span>Guardar Configuración de Correo</span>
                  </button>

                  {emailSaved && (
                    <span className="text-xs text-emerald-400 font-bold flex items-center space-x-1">
                      <Check className="w-4 h-4" />
                      <span>¡Configuración de correo guardada!</span>
                    </span>
                  )}
                </div>
              </form>

              {/* Test Email & Manual Report Box */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center justify-between">
                  <span>Probar Envío de Correo e Informe Diario</span>
                  <span className="text-[10px] text-slate-400 normal-case">Usa el campo inferior o el destinatario del informe</span>
                </h4>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="email"
                    placeholder={emailReportRecipient || 'aridosmarraque@gmail.com'}
                    value={testEmailAddress}
                    onChange={(e) => setTestEmailAddress(e.target.value)}
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    disabled={testEmailStatus.loading || (!testEmailAddress && !emailReportRecipient && !emailSignerAddress)}
                    onClick={handleSendTestEmail}
                    className="flex items-center justify-center space-x-2 bg-slate-800 hover:bg-slate-700 text-emerald-400 font-bold px-4 py-2 rounded-lg text-xs transition border border-slate-700 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{testEmailStatus.loading ? 'Enviando...' : 'Probar Email Simple'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={testReportStatus.loading}
                  onClick={handleSendManualDailyReport}
                  className="w-full flex items-center justify-center space-x-2 bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 font-bold px-4 py-2.5 rounded-lg text-xs transition disabled:opacity-50"
                >
                  <Mail className="w-4 h-4" />
                  <span>
                    {testReportStatus.loading
                      ? 'Generando y enviando informe con fotos...'
                      : 'Enviar Ahora Informe del Último Día con Entradas y Fotos'}
                  </span>
                </button>

                {testEmailStatus.message && (
                  <div className={`text-xs p-3 rounded-lg border ${testEmailStatus.success ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300' : 'bg-rose-500/10 border-rose-500/20 text-rose-300'}`}>
                    <p className="font-semibold">{testEmailStatus.message}</p>
                  </div>
                )}

                {testReportStatus.message && (
                  <div className={`text-xs p-3 rounded-lg border ${testReportStatus.success ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300' : testReportStatus.loading ? 'bg-sky-500/10 border-sky-500/20 text-sky-300' : 'bg-rose-500/10 border-rose-500/20 text-rose-300'}`}>
                    <p className="font-semibold">{testReportStatus.message}</p>
                  </div>
                )}
              </div>

            </div>
          )}

        </div>

        {/* Footer */}
        <div className="bg-slate-950 px-6 py-3 border-t border-slate-800 flex justify-end">
          <button
            onClick={onClose}
            className="bg-slate-800 hover:bg-slate-700 text-white font-bold px-5 py-2 rounded-lg text-xs transition"
          >
            Cerrar
          </button>
        </div>

      </div>
    </div>
  );
};
