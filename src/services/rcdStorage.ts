import { Albaran, Certificate, Client, RCDUser, WasteType } from '../types/rcd';
import { SupabaseService } from './supabaseClient';
import { UltramsgService } from './ultramsgService';
import { EmailService } from './emailService';
import { compressImage } from '../utils/imageCompressor';
import {
  saveAlbaranesToIndexedDB,
  loadAlbaranesFromIndexedDB,
  saveCertificatesToIndexedDB,
  loadCertificatesFromIndexedDB,
} from './rcdIndexedDB';

export const OFFICIAL_WASTE_TYPES: WasteType[] = [];

const STORAGE_KEYS = {
  CLIENTS: 'rcd_app_clients_v5',
  ALBARANES: 'rcd_app_albaranes_v5',
  CERTIFICATES: 'rcd_app_certificates_v5',
  WASTE_TYPES: 'rcd_app_waste_types_v5',
  USERS: 'rcd_app_users_v5',
  CURRENT_USER: 'rcd_app_current_user_v5',
};

// Purge all legacy demo or older cache versions from localStorage
try {
  const activeKeys = new Set([
    STORAGE_KEYS.CLIENTS,
    STORAGE_KEYS.ALBARANES,
    STORAGE_KEYS.CERTIFICATES,
    STORAGE_KEYS.WASTE_TYPES,
    STORAGE_KEYS.USERS,
    STORAGE_KEYS.CURRENT_USER,
    'rcd_supabase_url',
    'rcd_supabase_anon_key',
    'rcd_ultramsg_instance_id',
    'rcd_ultramsg_token',
    'rcd_email_webhook_url',
    'rcd_email_api_key',
    'rcd_email_from_address',
    'rcd_email_signer_address',
    'rcd_email_report_recipient',
    'rcd_email_daily_report_enabled',
    'rcd_email_smtp_host',
    'rcd_email_smtp_port',
    'rcd_email_smtp_user',
    'rcd_email_smtp_pass',
    'rcd_email_smtp_secure',
    'rcd_daily_report_sent_date',
  ]);
  
  const toDelete: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && (key.startsWith('rcd_') || key.includes('albaran') || key.includes('client') || key.includes('cert')) && !activeKeys.has(key)) {
      toDelete.push(key);
    }
  }
  for (const k of toDelete) {
    localStorage.removeItem(k);
  }

  // Descomprimir y liberar espacio si el usuario tenía certificados con PDFs pesados en localStorage
  const rawCerts = localStorage.getItem(STORAGE_KEYS.CERTIFICATES);
  if (rawCerts && rawCerts.length > 50_000) {
    try {
      const parsedCerts = JSON.parse(rawCerts);
      if (Array.isArray(parsedCerts)) {
        saveCertificatesToIndexedDB(parsedCerts).catch(() => {});
        const light = parsedCerts.map((c: any) => ({
          ...c,
          signedPdfData: c.signedPdfData && c.signedPdfData.length > 10_000 ? '' : c.signedPdfData,
          signatureData: c.signatureData && c.signatureData.length > 50_000 ? '' : c.signatureData,
        }));
        localStorage.setItem(STORAGE_KEYS.CERTIFICATES, JSON.stringify(light));
      }
    } catch {
      // ignore
    }
  }
} catch {
  // ignore in non-browser environments
}

// INITIAL DATA IS EMPTY - DATA MUST COME FROM SUPABASE OR BE CREATED IN APP
const INITIAL_CLIENTS: Client[] = [];
const INITIAL_ALBARANES: Albaran[] = [];
const INITIAL_CERTIFICATES: Certificate[] = [];

const INITIAL_USERS: RCDUser[] = [
  {
    id: 'user-admin-01',
    name: 'Dirección / Administración Planta',
    nifCif: 'ADMIN',
    code: '1234',
    userType: 'admin',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'user-worker-01',
    name: 'Carlos Gómez (Báscula)',
    nifCif: '12345678A',
    code: 'OPER123',
    userType: 'trabajador',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'user-empresa-01',
    name: 'Construcciones Marraque S.L.',
    nifCif: 'B98765432',
    code: 'C-00100',
    userType: 'empresa',
    clientCode: 'C-00100',
    createdAt: new Date().toISOString(),
  },
];

export class RCDService {
  // ===============================================
  // CLIENTS MANAGEMENT
  // ===============================================
  static getClients(): Client[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CLIENTS);
      if (!data) {
        return INITIAL_CLIENTS;
      }
      return JSON.parse(data);
    } catch {
      return INITIAL_CLIENTS;
    }
  }

  static async loadClientsFromRemote(): Promise<Client[]> {
    if (SupabaseService.isConfigured()) {
      try {
        const remoteClients = await SupabaseService.fetchClients();
        if (remoteClients !== null && Array.isArray(remoteClients)) {
          this.saveClientsLocal(remoteClients);
          return remoteClients;
        }
      } catch (err) {
        console.warn('Notice loading clients from Supabase:', err);
      }
    }
    return this.getClients();
  }

  static saveClientsLocal(clients: Client[]): void {
    localStorage.setItem(STORAGE_KEYS.CLIENTS, JSON.stringify(clients));
  }

  static async saveClients(clients: Client[]): Promise<void> {
    this.saveClientsLocal(clients);
    if (SupabaseService.isConfigured()) {
      for (const client of clients) {
        try {
          await SupabaseService.upsertClient(client);
        } catch (e) {
          console.warn('Notice syncing client to Supabase:', e);
        }
      }
    }
  }

  static getClientById(id: string): Client | undefined {
    return this.getClients().find((c) => c.id === id);
  }

  static async updateClientNotificationSettings(
    id: string,
    notifyEmail: boolean,
    notifyMobile: boolean,
    email?: string,
    mobile?: string,
    name?: string,
    code?: string,
    cif?: string
  ): Promise<Client | null> {
    const clients = this.getClients();
    const index = clients.findIndex((c) => c.id === id);
    if (index === -1) return null;

    const updated: Client = {
      ...clients[index],
      notifyEmail,
      notifyMobile,
      ...(email !== undefined ? { email } : {}),
      ...(mobile !== undefined ? { mobile } : {}),
      ...(name !== undefined && name.trim() !== '' ? { name: name.trim() } : {}),
      ...(code !== undefined && code.trim() !== '' ? { code: code.trim() } : {}),
      ...(cif !== undefined && cif.trim() !== '' ? { cif: cif.trim().toUpperCase() } : {}),
    };

    clients[index] = updated;
    await this.saveClients(clients);
    return updated;
  }

  static async updateClient(id: string, clientData: Partial<Client>): Promise<Client> {
    const clients = this.getClients();
    const index = clients.findIndex((c) => c.id === id);
    if (index === -1) {
      throw new Error(`Cliente con ID ${id} no encontrado.`);
    }

    const updated: Client = {
      ...clients[index],
      ...clientData,
      id, // Preserve ID
    };

    clients[index] = updated;
    await this.saveClients(clients);
    return updated;
  }

  static isClientRegistered(clientName: string, clientCode?: string, clientCif?: string): boolean {
    return this.findMatchingClient(clientName, clientCode, clientCif) !== null;
  }

  static findMatchingClient(clientName?: string, clientCode?: string, clientCif?: string): Client | null {
    const clients = this.getClients();
    let cleanName = (clientName || '').trim().replace(/^\[[A-Z0-9\-]+\]\s*/i, '').replace(/^[\-:\.]\s*/, '').toLowerCase();
    let cleanCode = (clientCode || '').trim().replace(/^\[|\]$/g, '').toLowerCase();
    let cleanCif = (clientCif || '').trim().toUpperCase().replace(/^ES/, '');

    // 1. Match by exact CIF
    if (cleanCif) {
      const matchCif = clients.find((c) => c.cif && c.cif.toUpperCase().replace(/^ES/, '').replace(/[^A-Z0-9]/g, '') === cleanCif.replace(/[^A-Z0-9]/g, ''));
      if (matchCif) return matchCif;
    }

    // 2. Match by exact Code (ej: C0096, C0048)
    if (cleanCode) {
      const matchCode = clients.find((c) => c.code.toLowerCase() === cleanCode || c.code.toLowerCase().replace(/[^a-z0-9]/g, '') === cleanCode.replace(/[^a-z0-9]/g, ''));
      if (matchCode) return matchCode;
    }

    // 3. Match by Name
    if (cleanName && cleanName.length >= 3) {
      const matchName = clients.find((c) => {
        const n = c.name.toLowerCase();
        return n === cleanName || n.includes(cleanName) || cleanName.includes(n);
      });
      if (matchName) return matchName;
    }

    return null;
  }

  static async upsertClientFromScan(clientCode: string, clientName: string): Promise<Client> {
    const clients = this.getClients();

    let cleanName = (clientName || '').trim().replace(/^\[[A-Z0-9\-]+\]\s*/i, '').replace(/^[\-:\.]\s*/, '').trim();
    let cleanCode = (clientCode || '').trim().replace(/^\[|\]$/g, '');

    let existing = clients.find(
      (c) =>
        (cleanCode && c.code.toLowerCase() === cleanCode.toLowerCase()) ||
        (cleanName && c.name.toLowerCase() === cleanName.toLowerCase())
    );

    if (existing) {
      return existing;
    }

    const newClient: Client = {
      id: `cli-${Date.now()}`,
      code: cleanCode || `C-${Math.floor(1000 + Math.random() * 9000)}`,
      name: cleanName || 'Cliente No Identificado',
      cif: 'B-' + Math.floor(10000000 + Math.random() * 90000000),
      email: '',
      mobile: '',
      notifyEmail: true,
      notifyMobile: true,
      createdAt: new Date().toISOString(),
    };

    clients.push(newClient);
    await this.saveClients(clients);
    return newClient;
  }

  // ===============================================
  // ALBARANES MANAGEMENT
  // ===============================================
  private static _cachedAlbaranes: Albaran[] | null = null;

  static getAlbaranes(): Albaran[] {
    if (this._cachedAlbaranes && this._cachedAlbaranes.length > 0) {
      return this._cachedAlbaranes;
    }

    try {
      const data = localStorage.getItem(STORAGE_KEYS.ALBARANES);
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this._cachedAlbaranes = parsed;
          return this._cachedAlbaranes;
        }
      }
    } catch {
      // Ignorar error de parsing
    }

    return this._cachedAlbaranes || INITIAL_ALBARANES;
  }

  static async loadAlbaranesFromRemote(): Promise<Albaran[]> {
    // Si la caché en memoria está vacía, intentar precargar desde IndexedDB donde están las fotos completas
    if (!this._cachedAlbaranes || this._cachedAlbaranes.length === 0) {
      try {
        const idbAlbaranes = await loadAlbaranesFromIndexedDB();
        if (idbAlbaranes && idbAlbaranes.length > 0) {
          this._cachedAlbaranes = idbAlbaranes;
        }
      } catch (e) {
        // Ignorar
      }
    }

    if (SupabaseService.isConfigured()) {
      try {
        const remoteAlbaranes = await SupabaseService.fetchAlbaranes();
        if (remoteAlbaranes !== null && Array.isArray(remoteAlbaranes)) {
          // Fusión Inteligente (Smart Merge) para proteger fotos y punteo SAP contra sobreescrituras
          const localAlbaranes = this.getAlbaranes();
          const localMap = new Map<string, Albaran>(localAlbaranes.map((a) => [a.id, a]));

          const mergedAlbaranes = remoteAlbaranes.map((remote) => {
            const local = localMap.get(remote.id);
            if (!local) return remote;

            // 1. Fotos: Si el registro local ya tiene una foto válida y el remoto viene vacío o nulo
            // (por ejemplo por latencia de subida o payload pendiente), conservar SIEMPRE la foto local
            const albaranPhotoUrl =
              local.albaranPhotoUrl && local.albaranPhotoUrl.trim().length > 0 && !local.albaranPhotoUrl.includes('[Foto Guardada]')
                ? local.albaranPhotoUrl
                : remote.albaranPhotoUrl || '';

            const truckPhotoUrl =
              local.truckPhotoUrl && local.truckPhotoUrl.trim().length > 0 && !local.truckPhotoUrl.includes('[Foto Guardada]')
                ? local.truckPhotoUrl
                : remote.truckPhotoUrl || '';

            const unloadPhotoUrl =
              local.unloadPhotoUrl && local.unloadPhotoUrl.trim().length > 0 && !local.unloadPhotoUrl.includes('[Foto Guardada]')
                ? local.unloadPhotoUrl
                : remote.unloadPhotoUrl || '';

            // 2. Punteo SAP: Si en local está marcado como punteado (sapChecked: true) y en remoto viene false
            // (por ejemplo, porque las columnas aún no se han migrado en la BBDD de Supabase), PRESERVAR el punteo local
            const sapChecked = Boolean(remote.sapChecked || local.sapChecked);
            const sapCheckedAt = remote.sapCheckedAt || (sapChecked ? local.sapCheckedAt : undefined);
            const sapCheckedBy = remote.sapCheckedBy || (sapChecked ? local.sapCheckedBy : undefined);
            const sapNotes = remote.sapNotes || local.sapNotes;

            // 3. Certificación: Si en local se ha desmarcado/desbloqueado (certified: false), respetar el desbloqueo
            const isCertified =
              local.certified === false
                ? false
                : remote.certified !== undefined
                ? Boolean(remote.certified)
                : Boolean(local.certified);

            const certificateId = isCertified ? (remote.certificateId || local.certificateId) : undefined;
            const certificateNumber = isCertified ? (remote.certificateNumber || local.certificateNumber) : undefined;
            const origin = remote.origin !== undefined && remote.origin !== '' ? remote.origin : (local.origin || '');

            return {
              ...remote,
              ...local,
              albaranPhotoUrl,
              truckPhotoUrl,
              unloadPhotoUrl,
              sapChecked,
              sapCheckedAt,
              sapCheckedBy,
              sapNotes,
              origin,
              certified: isCertified,
              certificateId,
              certificateNumber,
            };
          });

          // Agregar albaranes locales que aún no existan en remote (por si se crearon offline o están en vuelo)
          const remoteIdSet = new Set(remoteAlbaranes.map((r) => r.id));
          for (const local of localAlbaranes) {
            if (!remoteIdSet.has(local.id)) {
              mergedAlbaranes.push(local);
            }
          }

          this.saveAlbaranesLocal(mergedAlbaranes);
          // Hidratar en segundo plano las fotos de albaranes antiguos sin bloquear la UI
          this.hydrateMissingPhotosInBackground(mergedAlbaranes);
          return mergedAlbaranes;
        }
      } catch (err) {
        console.warn('Notice loading albaranes from Supabase:', err);
      }
    }
    return this.getAlbaranes();
  }

  private static _isHydratingPhotos = false;

  /**
   * Hidrata en segundo plano y en lotes pequeños (10 en 10) las fotos de albaranes
   * que aún no estén en memoria o IndexedDB, evitando cualquier saturación de Supabase.
   */
  static async hydrateMissingPhotosInBackground(albaranes: Albaran[]): Promise<void> {
    if (this._isHydratingPhotos || !SupabaseService.isConfigured() || !Array.isArray(albaranes)) return;

    const needPhotos = albaranes.filter(
      (a) => !a.albaranPhotoUrl && !a.truckPhotoUrl && !a.unloadPhotoUrl
    );

    if (needPhotos.length === 0) return;

    this._isHydratingPhotos = true;

    // Ejecutar con retardo para permitir que toda la interfaz y tablas se muestren al instante
    setTimeout(async () => {
      try {
        const BATCH_SIZE = 4;
        for (let i = 0; i < needPhotos.length; i += BATCH_SIZE) {
          const chunk = needPhotos.slice(i, i + BATCH_SIZE);
          const ids = chunk.map((a) => a.id);

          const batchRes = await SupabaseService.fetchPhotosBatchSafe(ids);
          if (!batchRes.ok) {
            console.warn('Pausando hidratación en segundo plano por latencia/error temporal de Supabase.');
            break;
          }
          const photoMap = batchRes.photos;
          let updatedAny = false;

          const currentList = this.getAlbaranes();
          const currentMap = new Map(currentList.map((a) => [a.id, a]));

          for (const id of ids) {
            const p = photoMap[id];
            if (p && (p.albaranPhotoUrl || p.truckPhotoUrl || p.unloadPhotoUrl)) {
              const target = currentMap.get(id);
              if (target) {
                if (p.albaranPhotoUrl) target.albaranPhotoUrl = p.albaranPhotoUrl;
                if (p.truckPhotoUrl) target.truckPhotoUrl = p.truckPhotoUrl;
                if (p.unloadPhotoUrl) target.unloadPhotoUrl = p.unloadPhotoUrl;
                updatedAny = true;
              }
            }
          }

          if (updatedAny) {
            saveAlbaranesToIndexedDB(currentList).catch(() => {});
          }

          // Pausa entre lotes para mantener el uso de CPU de Supabase en 0%
          await new Promise((res) => setTimeout(res, 1500));
        }
      } catch (e) {
        console.warn('Notice en hidratación de fotos en segundo plano:', e);
      } finally {
        this._isHydratingPhotos = false;
      }
    }, 1200);
  }

  /**
   * Garantiza que un albarán disponga de sus fotografías cuando se abre en un modal
   * (Visor de Fotos, Enviar WhatsApp o Punteo SAP). Primero busca en IndexedDB local
   * y si falta, consulta Supabase por ID directo en ~15ms.
   */
  static async ensureAlbaranPhotos(albaran: Albaran): Promise<Albaran> {
    if (!albaran || !albaran.id) return albaran;

    if (albaran.albaranPhotoUrl || albaran.truckPhotoUrl || albaran.unloadPhotoUrl) {
      return albaran;
    }

    try {
      const idbAlbaranes = await loadAlbaranesFromIndexedDB();
      const local = idbAlbaranes?.find((a) => a.id === albaran.id);
      if (local && (local.albaranPhotoUrl || local.truckPhotoUrl || local.unloadPhotoUrl)) {
        albaran.albaranPhotoUrl = local.albaranPhotoUrl || '';
        albaran.truckPhotoUrl = local.truckPhotoUrl || '';
        albaran.unloadPhotoUrl = local.unloadPhotoUrl || '';
        return albaran;
      }
    } catch {
      // Continuar a Supabase
    }

    if (SupabaseService.isConfigured()) {
      try {
        const photos = await SupabaseService.fetchAlbaranPhotos(albaran.id);
        if (photos) {
          if (photos.albaranPhotoUrl) albaran.albaranPhotoUrl = photos.albaranPhotoUrl;
          if (photos.truckPhotoUrl) albaran.truckPhotoUrl = photos.truckPhotoUrl;
          if (photos.unloadPhotoUrl) albaran.unloadPhotoUrl = photos.unloadPhotoUrl;

          // Guardar en la caché en memoria y en IndexedDB
          const all = this.getAlbaranes();
          const idx = all.findIndex((a) => a.id === albaran.id);
          if (idx !== -1) {
            all[idx] = { ...all[idx], ...photos };
            this.saveAlbaranesLocal(all);
          }
        }
      } catch (err) {
        console.warn('Notice asegurando fotos del albarán:', err);
      }
    }

    return albaran;
  }

  static saveAlbaranesLocal(albaranes: Albaran[]): void {
    // 1. SIEMPRE mantener la caché en memoria actualizada para búsquedas síncronas instantáneas
    this._cachedAlbaranes = albaranes;

    // 2. Persistir copia completa sin límite de cuota en IndexedDB (con todas las fotos)
    saveAlbaranesToIndexedDB(albaranes).catch(() => {});

    // 3. Persistir en localStorage versión ligera (sin fotos pesadas base64) para garantizar 0 errores de cuota
    try {
      const lightAlbaranes = albaranes.map((alb) => {
        const isPhoto1Heavy = alb.albaranPhotoUrl && alb.albaranPhotoUrl.startsWith('data:image');
        const isPhoto2Heavy = alb.truckPhotoUrl && alb.truckPhotoUrl.startsWith('data:image');
        const isPhoto3Heavy = alb.unloadPhotoUrl && alb.unloadPhotoUrl.startsWith('data:image');
        if (isPhoto1Heavy || isPhoto2Heavy || isPhoto3Heavy) {
          return {
            ...alb,
            albaranPhotoUrl: isPhoto1Heavy ? '' : alb.albaranPhotoUrl,
            truckPhotoUrl: isPhoto2Heavy ? '' : alb.truckPhotoUrl,
            unloadPhotoUrl: isPhoto3Heavy ? '' : alb.unloadPhotoUrl,
          };
        }
        return alb;
      });

      localStorage.setItem(STORAGE_KEYS.ALBARANES, JSON.stringify(lightAlbaranes));
    } catch {
      // Silenciar limpiamente cualquier error de cuota ajeno
    }
  }

  static isAlbaranNumDuplicate(numAlbaran: string): boolean {
    if (!numAlbaran || !numAlbaran.trim()) return false;
    const clean = numAlbaran.trim().toLowerCase();
    const albaranes = this.getAlbaranes();
    return albaranes.some((a) => a.numAlbaran.trim().toLowerCase() === clean);
  }

  static async createAlbaran(
    newAlbaran: Omit<Albaran, 'id' | 'certified' | 'createdAt'>
  ): Promise<Albaran> {
    if (this.isAlbaranNumDuplicate(newAlbaran.numAlbaran)) {
      throw new Error('Pongase en contacto con la oficina, albaran SAP ya registrado.');
    }

    // Ensure photos are safely compressed (under 300KB) if raw camera strings were passed
    let albaranPhotoUrl = newAlbaran.albaranPhotoUrl;
    let truckPhotoUrl = newAlbaran.truckPhotoUrl;
    let unloadPhotoUrl = newAlbaran.unloadPhotoUrl;

    if (albaranPhotoUrl && albaranPhotoUrl.length > 500_000) {
      try {
        albaranPhotoUrl = await compressImage(albaranPhotoUrl, { maxDimension: 1200, quality: 0.78 });
      } catch (e) {
        console.warn('Fallback albaran photo compression:', e);
      }
    }

    if (truckPhotoUrl && truckPhotoUrl.length > 500_000) {
      try {
        truckPhotoUrl = await compressImage(truckPhotoUrl, { maxDimension: 1200, quality: 0.78 });
      } catch (e) {
        console.warn('Fallback truck photo compression:', e);
      }
    }

    if (unloadPhotoUrl && unloadPhotoUrl.length > 500_000) {
      try {
        unloadPhotoUrl = await compressImage(unloadPhotoUrl, { maxDimension: 1200, quality: 0.78 });
      } catch (e) {
        console.warn('Fallback unload photo compression:', e);
      }
    }

    const albaranes = this.getAlbaranes();
    const todayStr = this.getLocalISODate(new Date());
    const previousAlbaranesSnapshot = [...albaranes];
    const hadEntriesTodayLocal = previousAlbaranesSnapshot.some((a) => this.isAlbaranOnDate(a, todayStr));

    // Ensure client exists
    const client = await this.upsertClientFromScan(newAlbaran.clientCode, newAlbaran.clientName);

    const created: Albaran = {
      ...newAlbaran,
      albaranPhotoUrl,
      truckPhotoUrl,
      unloadPhotoUrl,
      id: `alb-${Date.now()}`,
      clientId: client.id,
      certified: false,
      createdAt: new Date().toISOString(),
      notificationsSent: {
        mobileSent: false,
        emailSent: false,
        timestamp: new Date().toISOString(),
      },
    };

    // Save immediately to local storage so operator gets instant confirmation
    albaranes.unshift(created);
    this.saveAlbaranesLocal(albaranes);

    // 1. Sync to Supabase first so loadAlbaranesFromRemote immediately has the new record
    if (SupabaseService.isConfigured()) {
      try {
        await Promise.race([
          SupabaseService.insertAlbaran(created),
          new Promise<void>((_, reject) =>
            setTimeout(() => reject(new Error('Timeout de sincronización con Supabase (5s)')), 5000)
          ),
        ]);
      } catch (err) {
        console.warn('Notice saving albaran to Supabase:', err);
      }
    }

    // 2. Ejecutar notificaciones de WhatsApp y Correo para la entrada del albarán
    (async () => {
      let mobileSent = false;
      let emailSent = false;

      // Diagnóstico en consola para avisos automáticos
      console.group(`🔔 [Notificaciones de Entrada RCD] Albarán Nº ${created.numAlbaran}`);
      console.log('• Cliente:', client.name);
      console.log('• Configuración Cliente Móvil:', { notifyMobile: client.notifyMobile, mobile: client.mobile });
      console.log('• Configuración Cliente Email:', { notifyEmail: client.notifyEmail, email: client.email });

      // WhatsApp notification via Ultramsg if client has mobile notification enabled
      if (client.notifyMobile && client.mobile) {
        if (UltramsgService.isConfigured()) {
          try {
            const messageText = `🏭 *Planta de Residuos RCD*\n\nEstimado cliente *${client.name}*,\n\nSe ha registrado en planta un nuevo albarán de entrega:\n📜 *Nº Albarán:* ${created.numAlbaran}\n📦 *Residuo:* ${created.wasteTypeName} (${created.wasteTypeCode})\n⚖️ *Peso Neto:* ${created.quantityTons} toneladas\n🚚 *Matrícula:* ${created.licensePlate}\n📍 *Zona:* ${created.plantZone}\n📅 *Fecha/Hora:* ${created.date} ${created.time}\n\nGracias por su compromiso con la gestión sostenible de RCD.`;

            const sendResult = await Promise.race([
              UltramsgService.sendWhatsApp(client.mobile, messageText),
              new Promise<{ success: boolean; error: string }>((resolve) =>
                setTimeout(() => resolve({ success: false, error: 'Timeout de red Ultramsg' }), 6000)
              ),
            ]);
            if (sendResult.success) {
              mobileSent = true;
              console.log('✅ WhatsApp enviado con éxito al cliente:', client.mobile);
            } else {
              console.warn('⚠️ No se pudo entregar WhatsApp:', sendResult.error);
            }
          } catch (e) {
            console.warn('⚠️ Error al enviar WhatsApp:', e);
          }
        } else {
          console.info('ℹ️ Cliente tiene WhatsApp activado, pero Ultramsg no está configurado en Ajustes.');
        }
      }

      // Email notification via EmailService if client has notifyEmail enabled and an email address
      if (client.notifyEmail && client.email) {
        try {
          const emailResult = await Promise.race([
            EmailService.sendAlbaranEmail(client.email, client.name, created),
            new Promise<{ success: boolean; error?: string }>((resolve) =>
              setTimeout(() => resolve({ success: false, error: 'Timeout de red Email (10s)' }), 10000)
            ),
          ]);
          if (emailResult.success) {
            emailSent = true;
            console.log('✅ Correo de albarán entregado con éxito a:', client.email);
          } else {
            console.warn('⚠️ Fallo en el envío de correo de albarán:', emailResult.error);
          }
        } catch (e) {
          console.warn('⚠️ Error enviando correo de albarán:', e);
        }
      }

      console.groupEnd();

      created.notificationsSent = {
        mobileSent,
        emailSent,
        timestamp: new Date().toISOString(),
      };

      // Actualizar el estado de la notificación en el almacenamiento local y remoto
      const currentAlbs = this.getAlbaranes();
      const idx = currentAlbs.findIndex((a) => a.id === created.id);
      if (idx !== -1) {
        currentAlbs[idx].notificationsSent = created.notificationsSent;
        this.saveAlbaranesLocal(currentAlbs);
        if (SupabaseService.isConfigured()) {
          SupabaseService.insertAlbaran(currentAlbs[idx]).catch(() => {});
        }
      }

      // 3. Si es el PRIMER albarán del día, disparar informe automático del último día con entradas (datos + fotos)
      this.dispatchLastDayEntriesReportIfFirstOfDay(
        todayStr,
        created,
        previousAlbaranesSnapshot,
        hadEntriesTodayLocal
      ).catch((repErr) => {
        console.warn('Notice en informe diario automático:', repErr);
      });
    })();

    return created;
  }

  static async updateAlbaran(id: string, updates: Partial<Albaran>): Promise<Albaran> {
    const albaranes = this.getAlbaranes();
    let index = albaranes.findIndex((a) => a.id === id);

    // Si no está en el listado activo y Supabase está configurado, recuperar desde remoto
    if (index === -1 && SupabaseService.isConfigured()) {
      try {
        const remotes = await SupabaseService.fetchAlbaranes();
        const remoteAlb = remotes?.find((r) => r.id === id);
        if (remoteAlb) {
          albaranes.push(remoteAlb);
          index = albaranes.length - 1;
        }
      } catch (err) {
        console.warn('Notice checking remote albaran in updateAlbaran:', err);
      }
    }

    if (index === -1) {
      throw new Error(`Albarán con ID ${id} no encontrado.`);
    }

    const currentAlbaran = albaranes[index];

    // Restricción estricta: Si un albarán ya se ha adjuntado a un certificado ya no puede ser modificado en pesaje/LER
    // (A menos que sea solo punteo SAP o actualización de fotos como subsanación administrativa)
    const isOnlyMetaOrPhotos = Object.keys(updates).every((key) =>
      ['sapChecked', 'sapCheckedAt', 'sapCheckedBy', 'sapNotes', 'albaranPhotoUrl', 'truckPhotoUrl', 'unloadPhotoUrl'].includes(key)
    );

    if (currentAlbaran.certified && !isOnlyMetaOrPhotos) {
      throw new Error(
        `El albarán Nº ${currentAlbaran.numAlbaran} ya está certificado (${currentAlbaran.certificateNumber || 'en certificado'}) y no puede ser modificado.`
      );
    }

    // Check for duplicate albaran number if changed
    if (updates.numAlbaran && updates.numAlbaran.trim().toLowerCase() !== currentAlbaran.numAlbaran.trim().toLowerCase()) {
      const isDup = albaranes.some(
        (a) => a.id !== id && a.numAlbaran.trim().toLowerCase() === updates.numAlbaran!.trim().toLowerCase()
      );
      if (isDup) {
        throw new Error(`El número de albarán "${updates.numAlbaran}" ya existe en el sistema.`);
      }
    }

    // Compresión y reducción de fotos si vienen imágenes nuevas pesadas
    let albaranPhotoUrl = updates.albaranPhotoUrl !== undefined ? updates.albaranPhotoUrl : currentAlbaran.albaranPhotoUrl;
    let truckPhotoUrl = updates.truckPhotoUrl !== undefined ? updates.truckPhotoUrl : currentAlbaran.truckPhotoUrl;
    let unloadPhotoUrl = updates.unloadPhotoUrl !== undefined ? updates.unloadPhotoUrl : currentAlbaran.unloadPhotoUrl;

    // Protección de integridad: Si una actualización no trae foto o viene vacía, pero el albarán ya tenía una foto
    // previa y no se solicitó expresamente su eliminación, conservamos la foto original
    if (updates.truckPhotoUrl === '' && currentAlbaran.truckPhotoUrl && !(updates as any)._deleteTruckPhoto) {
      truckPhotoUrl = currentAlbaran.truckPhotoUrl;
    }
    if (updates.unloadPhotoUrl === '' && currentAlbaran.unloadPhotoUrl && !(updates as any)._deleteUnloadPhoto) {
      unloadPhotoUrl = currentAlbaran.unloadPhotoUrl;
    }
    if (updates.albaranPhotoUrl === '' && currentAlbaran.albaranPhotoUrl && !(updates as any)._deleteAlbaranPhoto) {
      albaranPhotoUrl = currentAlbaran.albaranPhotoUrl;
    }

    if (albaranPhotoUrl && albaranPhotoUrl.startsWith('data:image') && albaranPhotoUrl.length > 500_000) {
      try {
        albaranPhotoUrl = await compressImage(albaranPhotoUrl, { maxDimension: 1200, quality: 0.78 });
      } catch (e) {
        console.warn('Fallback albaran photo compression:', e);
      }
    }

    if (truckPhotoUrl && truckPhotoUrl.startsWith('data:image') && truckPhotoUrl.length > 500_000) {
      try {
        truckPhotoUrl = await compressImage(truckPhotoUrl, { maxDimension: 1200, quality: 0.78 });
      } catch (e) {
        console.warn('Fallback truck photo compression:', e);
      }
    }

    if (unloadPhotoUrl && unloadPhotoUrl.startsWith('data:image') && unloadPhotoUrl.length > 500_000) {
      try {
        unloadPhotoUrl = await compressImage(unloadPhotoUrl, { maxDimension: 1200, quality: 0.78 });
      } catch (e) {
        console.warn('Fallback unload photo compression:', e);
      }
    }

    const updated: Albaran = {
      ...currentAlbaran,
      ...updates,
      albaranPhotoUrl,
      truckPhotoUrl,
      unloadPhotoUrl,
      id, // Preserve original ID
      certified: currentAlbaran.certified, // Preserve certification status
    };

    albaranes[index] = updated;
    this.saveAlbaranesLocal(albaranes);

    if (SupabaseService.isConfigured()) {
      try {
        await SupabaseService.upsertAlbaran(updated);
      } catch (err) {
        console.warn('Notice updating albaran in Supabase:', err);
      }
    }

    return updated;
  }

  /**
   * Actualiza o subsana fotos de un albarán desde Modo Administrador
   * Aplica compresión automática para reducir tamaño a ~100-150KB sin perder nitidez
   */
  static async updateAlbaranPhotos(
    id: string,
    photos: {
      albaranPhotoUrl?: string;
      truckPhotoUrl?: string;
      unloadPhotoUrl?: string;
    }
  ): Promise<Albaran> {
    return this.updateAlbaran(id, photos);
  }

  /**
   * Punteo y Verificación individual de un albarán con SAP
   */
  static async toggleSapChecked(
    id: string,
    checked?: boolean,
    notes?: string,
    userName = 'Administrador',
    fallbackAlbaran?: Albaran
  ): Promise<Albaran> {
    const albaranes = this.getAlbaranes();
    let alb = albaranes.find((a) => a.id === id);

    // 1. Si no está en memoria pero recibimos fallbackAlbaran desde la interfaz
    if (!alb && fallbackAlbaran && fallbackAlbaran.id === id) {
      alb = fallbackAlbaran;
      albaranes.push(alb);
    }

    // 2. Si sigue sin encontrarse, comprobar si está en remoto en Supabase
    if (!alb && SupabaseService.isConfigured()) {
      try {
        const remotes = await SupabaseService.fetchAlbaranes();
        const found = remotes?.find((r) => r.id === id);
        if (found) {
          alb = found;
          albaranes.push(alb);
        }
      } catch (err) {
        console.warn('Notice checking remote albaran in toggleSapChecked:', err);
      }
    }

    if (!alb) throw new Error(`Albarán ${id} no encontrado.`);

    const newChecked = checked !== undefined ? checked : !alb.sapChecked;
    const nowStr = new Date().toLocaleString('es-ES', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    const updates: Partial<Albaran> = {
      sapChecked: newChecked,
      sapCheckedAt: newChecked ? nowStr : undefined,
      sapCheckedBy: newChecked ? userName : undefined,
      sapNotes: notes !== undefined ? notes : alb.sapNotes,
    };

    return this.updateAlbaran(id, updates);
  }

  /**
   * Punteo en lote de múltiples albaranes con SAP
   */
  static async bulkSetSapChecked(
    ids: string[],
    checked: boolean,
    notes?: string,
    userName = 'Administrador',
    fallbackList?: Albaran[]
  ): Promise<Albaran[]> {
    const nowStr = new Date().toLocaleString('es-ES', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    const albaranes = this.getAlbaranes();

    // Incorporar cualquier albarán visible que faltase en el almacenamiento local
    if (fallbackList && Array.isArray(fallbackList)) {
      const existingIds = new Set(albaranes.map((a) => a.id));
      for (const item of fallbackList) {
        if (ids.includes(item.id) && !existingIds.has(item.id)) {
          albaranes.push(item);
          existingIds.add(item.id);
        }
      }
    }

    const updatedList: Albaran[] = [];

    for (let i = 0; i < albaranes.length; i++) {
      if (ids.includes(albaranes[i].id)) {
        albaranes[i] = {
          ...albaranes[i],
          sapChecked: checked,
          sapCheckedAt: checked ? nowStr : undefined,
          sapCheckedBy: checked ? userName : undefined,
          sapNotes: notes !== undefined ? notes : albaranes[i].sapNotes,
        };
        updatedList.push(albaranes[i]);
      }
    }

    this.saveAlbaranesLocal(albaranes);

    if (SupabaseService.isConfigured()) {
      try {
        await Promise.allSettled(updatedList.map((alb) => SupabaseService.upsertAlbaran(alb)));
      } catch (err) {
        console.warn('Notice syncing bulk SAP punteo with Supabase:', err);
      }
    }

    return updatedList;
  }

  static async deleteAlbaran(id: string): Promise<void> {
    const albaranes = this.getAlbaranes().filter((a) => a.id !== id);
    this.saveAlbaranesLocal(albaranes);

    if (SupabaseService.isConfigured()) {
      try {
        await SupabaseService.deleteAlbaran(id);
      } catch (err) {
        console.warn('Notice deleting albaran from Supabase:', err);
      }
    }
  }

  // ===============================================
  // CERTIFICATES MANAGEMENT
  // ===============================================
  private static _cachedCertificates: Certificate[] | null = null;

  static getCertificates(): Certificate[] {
    if (this._cachedCertificates && this._cachedCertificates.length > 0) {
      return this._cachedCertificates;
    }

    try {
      const data = localStorage.getItem(STORAGE_KEYS.CERTIFICATES);
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this._cachedCertificates = parsed;
          return this._cachedCertificates;
        }
      }
    } catch {
      // Ignorar error de parsing
    }

    return this._cachedCertificates || INITIAL_CERTIFICATES;
  }

  static async loadCertificatesFromRemote(): Promise<Certificate[]> {
    // Si la caché en memoria está vacía, precargar desde IndexedDB (donde están los PDFs y firmas completas)
    if (!this._cachedCertificates || this._cachedCertificates.length === 0) {
      try {
        const idbCerts = await loadCertificatesFromIndexedDB();
        if (idbCerts && idbCerts.length > 0) {
          this._cachedCertificates = idbCerts;
        }
      } catch (e) {
        // Ignorar
      }
    }

    if (SupabaseService.isConfigured()) {
      try {
        const remoteCerts = await SupabaseService.fetchCertificates();
        if (remoteCerts !== null && Array.isArray(remoteCerts)) {
          // Smart merge: preservar signedPdfData y signatureData locales si el remoto aún no los tiene
          const localCerts = this.getCertificates();
          const localMap = new Map<string, Certificate>(localCerts.map((c) => [c.id, c]));

          const mergedCerts = remoteCerts.map((remote) => {
            const local = localMap.get(remote.id);
            if (!local) return remote;

            const signedPdfData =
              local.signedPdfData && local.signedPdfData.length > 100
                ? local.signedPdfData
                : remote.signedPdfData || undefined;

            const signatureData =
              local.signatureData && local.signatureData.length > 50
                ? local.signatureData
                : remote.signatureData || undefined;

            return {
              ...remote,
              signedPdfData,
              signatureData,
            };
          });

          this.saveCertificatesLocal(mergedCerts);
          return mergedCerts;
        }
      } catch (err) {
        console.warn('Notice loading certificates from Supabase:', err);
      }
    }
    return this.getCertificates();
  }

  static saveCertificatesLocal(certs: Certificate[]): void {
    // 1. SIEMPRE mantener la caché en memoria actualizada para búsquedas síncronas instantáneas
    this._cachedCertificates = certs;

    // 2. Persistir copia completa sin límite de cuota en IndexedDB (con signedPdfData y firmas)
    saveCertificatesToIndexedDB(certs).catch(() => {});

    // 3. Persistir en localStorage versión ligera (sin PDFs pesados en base64) para evitar QuotaExceededError
    try {
      const lightCerts = certs.map((cert) => {
        const hasHeavyPdf = cert.signedPdfData && cert.signedPdfData.length > 10_000;
        const hasHeavySig = cert.signatureData && cert.signatureData.length > 50_000;
        if (hasHeavyPdf || hasHeavySig) {
          return {
            ...cert,
            signedPdfData: hasHeavyPdf ? '' : cert.signedPdfData,
            signatureData: hasHeavySig ? '' : cert.signatureData,
          };
        }
        return cert;
      });

      localStorage.setItem(STORAGE_KEYS.CERTIFICATES, JSON.stringify(lightCerts));
    } catch {
      // Si la cuota de localStorage aún está saturada por claves antiguas, intentar versión ultra-ligera
      try {
        const ultraLight = certs.map((c) => ({
          ...c,
          signedPdfData: '',
          signatureData: '',
        }));
        localStorage.setItem(STORAGE_KEYS.CERTIFICATES, JSON.stringify(ultraLight));
      } catch {
        // Silenciar limpiamente cualquier error de cuota: los datos están completamente a salvo en memoria e IndexedDB
      }
    }
  }

  /**
   * Garantiza que el PDF firmado o firma digital del certificado esté cargado en memoria,
   * recuperándolo desde IndexedDB o Supabase si se almacenó la versión ligera en localStorage.
   */
  static async ensureCertificatePdf(certificate: Certificate): Promise<Certificate> {
    if (!certificate || !certificate.id) return certificate;
    if (certificate.signedPdfData && certificate.signedPdfData.length > 100) return certificate;

    try {
      const idbCerts = await loadCertificatesFromIndexedDB();
      const local = idbCerts?.find((c) => c.id === certificate.id);
      if (local && local.signedPdfData && local.signedPdfData.length > 100) {
        certificate.signedPdfData = local.signedPdfData;
        if (local.signedPdfFileName) certificate.signedPdfFileName = local.signedPdfFileName;
        return certificate;
      }
    } catch {
      // Ignorar y continuar a Supabase
    }

    if (SupabaseService.isConfigured()) {
      try {
        const remotes = await SupabaseService.fetchCertificates();
        const found = remotes?.find((c) => c.id === certificate.id);
        if (found && found.signedPdfData) {
          certificate.signedPdfData = found.signedPdfData;
          if (found.signedPdfFileName) certificate.signedPdfFileName = found.signedPdfFileName;
        }
      } catch {
        // Ignorar
      }
    }

    return certificate;
  }

  /**
   * CRITICAL FEATURE: Issue a Waste Certificate for third party
   * - Locks all included albaranes (certified = true)
   * - Prevents any future certificate from using the same albaranes
   * - Saves to Supabase and sends WhatsApp via Ultramsg if configured
   */
  static async issueCertificate(payload: {
    clientId: string;
    clientName: string;
    clientCif: string;
    thirdPartyName: string;
    thirdPartyCif: string;
    constructionSiteName: string;
    constructionSiteAddress: string;
    selectedAlbaranIds: string[];
    issuerName: string;
    includePhotos?: boolean;
  }): Promise<Certificate> {
    const allAlbaranes = this.getAlbaranes();

    // Filter valid, uncertified albaranes
    const albaranesToCertify = allAlbaranes.filter(
      (a) => payload.selectedAlbaranIds.includes(a.id) && !a.certified
    );

    if (albaranesToCertify.length === 0) {
      throw new Error('Los albaranes seleccionados ya han sido certificados previamente o no son válidos.');
    }

    const certId = `cert-${Date.now()}`;
    const certNumber = `CERT-RCD-2026-${Math.floor(1000 + Math.random() * 9000)}`;

    // Build breakdown by waste code
    const breakdownMap: Record<string, { code: string; name: string; tons: number; count: number }> = {};
    let totalTons = 0;

    for (const alb of albaranesToCertify) {
      totalTons += alb.quantityTons;
      if (!breakdownMap[alb.wasteTypeCode]) {
        breakdownMap[alb.wasteTypeCode] = {
          code: alb.wasteTypeCode,
          name: alb.wasteTypeName,
          tons: 0,
          count: 0,
        };
      }
      breakdownMap[alb.wasteTypeCode].tons += alb.quantityTons;
      breakdownMap[alb.wasteTypeCode].count += 1;
    }

    const wasteBreakdown = Object.values(breakdownMap).map((item) => ({
      wasteTypeCode: item.code,
      wasteTypeName: item.name,
      totalTons: Number(item.tons.toFixed(2)),
      albaranesCount: item.count,
    }));

    const newCertificate: Certificate = {
      id: certId,
      certificateNumber: certNumber,
      issueDate: new Date().toISOString().split('T')[0],
      clientId: payload.clientId,
      clientName: payload.clientName,
      clientCif: payload.clientCif,
      thirdPartyName: payload.thirdPartyName,
      thirdPartyCif: payload.thirdPartyCif,
      constructionSiteName: payload.constructionSiteName,
      constructionSiteAddress: payload.constructionSiteAddress,
      albaranIds: albaranesToCertify.map((a) => a.id),
      wasteBreakdown,
      totalTons: Number(totalTons.toFixed(2)),
      issuerName: payload.issuerName || 'Administrador Planta RCD',
      verificationCode: `VERIF-2026-RCD-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
      status: 'Pendiente de Firma',
      includePhotos: payload.includePhotos !== undefined ? payload.includePhotos : true,
    };

    // LOCK the albaranes in local state
    const updatedAlbaranes = allAlbaranes.map((alb) => {
      if (payload.selectedAlbaranIds.includes(alb.id)) {
        return {
          ...alb,
          certified: true,
          certificateId: certId,
          certificateNumber: certNumber,
        };
      }
      return alb;
    });

    this.saveAlbaranesLocal(updatedAlbaranes);

    const certificates = this.getCertificates();
    certificates.unshift(newCertificate);
    this.saveCertificatesLocal(certificates);

    // Sync to Supabase
    if (SupabaseService.isConfigured()) {
      try {
        await SupabaseService.insertCertificate(newCertificate);
        await SupabaseService.updateAlbaranesLockStatus(
          payload.selectedAlbaranIds,
          certId,
          certNumber
        );
      } catch (err) {
        console.warn('Notice syncing certificate with Supabase:', err);
      }
    }

    // When client creates/requests certificate: DO NOT notify client (notification only upon admin digital signature)
    // Send pending signature notification to director/manager
    try {
      await EmailService.sendPendingSignatureEmail({
        certificateNumber: newCertificate.certificateNumber,
        clientName: newCertificate.clientName,
        thirdPartyName: newCertificate.thirdPartyName,
        constructionSiteName: newCertificate.constructionSiteName,
        totalTons: newCertificate.totalTons,
        issueDate: newCertificate.issueDate,
      });
    } catch (err) {
      console.warn('Notice sending pending signature notice to admin:', err);
    }

    return newCertificate;
  }

  static async signCertificate(
    certId: string,
    signatureData: string,
    signerName: string,
    signerNif: string,
    fnmtDetails?: {
      fnmtCertIssuer?: string;
      fnmtCertSerial?: string;
      fnmtHash?: string;
      signatureType?: 'fnmt' | 'manual' | 'both' | 'acrobat_pades';
      signedPdfData?: string;
      signedPdfFileName?: string;
    }
  ): Promise<Certificate> {
    const certs = this.getCertificates();
    const certIndex = certs.findIndex((c) => c.id === certId);
    if (certIndex === -1) {
      throw new Error('Certificado no encontrado');
    }

    const now = new Date();
    const signedDateStr = `${now.toLocaleDateString('es-ES')} ${now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })} (UTC+1)`;

    const updatedCert: Certificate = {
      ...certs[certIndex],
      status: 'Emitido',
      signatureData,
      signerName: signerName.trim() || 'Áridos Marraque S.L. - Dirección Técnica',
      signerNif: signerNif.trim() || 'B04117818',
      signedAt: signedDateStr,
      fnmtCertIssuer: fnmtDetails?.fnmtCertIssuer || 'FNMT-RCM / AC Representación',
      fnmtCertSerial: fnmtDetails?.fnmtCertSerial || '4B:A1:88:C2:9F:D5:E0:18',
      fnmtHash: fnmtDetails?.fnmtHash,
      signatureType: fnmtDetails?.signatureType || (fnmtDetails?.signedPdfData ? 'acrobat_pades' : 'fnmt'),
      signedPdfData: fnmtDetails?.signedPdfData,
      signedPdfFileName: fnmtDetails?.signedPdfFileName,
    };

    certs[certIndex] = updatedCert;
    this.saveCertificatesLocal(certs);

    if (SupabaseService.isConfigured()) {
      try {
        await SupabaseService.insertCertificate(updatedCert);
      } catch (err) {
        console.warn('Notice updating signed certificate in Supabase:', err);
      }
    }

    // Client notification upon signing according to client preferences (WhatsApp, Email, or none)
    const client = this.getClientById(updatedCert.clientId);
    if (client) {
      // 1. WhatsApp notification if client enabled mobile notification
      if (client.notifyMobile && client.mobile && UltramsgService.isConfigured()) {
        try {
          const msg = `📜 *Planta de Residuos RCD*\n\nEstimado cliente *${client.name}*,\n\nSu *Certificado de Valorización de RCD* ha sido *FIRMADO DIGITALMENTE* por la dirección técnica y ya está disponible:\n\n📑 *Nº Certificado:* ${updatedCert.certificateNumber}\n🏗️ *Obra / Promotor:* ${updatedCert.thirdPartyName || updatedCert.constructionSiteName}\n⚖️ *Total Certificado:* ${updatedCert.totalTons.toFixed(2)} toneladas\n✍️ *Firmante:* ${updatedCert.signerName}\n🔐 *Código CSV:* ${updatedCert.verificationCode}\n📅 *Fecha de Firma:* ${updatedCert.signedAt}\n\nPuede consultar y descargar su certificado oficial firmado desde el Portal de Clientes.`;
          await UltramsgService.sendWhatsApp(client.mobile, msg);
        } catch (err) {
          console.warn('Notice sending signed cert WhatsApp:', err);
        }
      }

      // 2. Email notification if client enabled email notification
      if (client.notifyEmail && client.email) {
        try {
          await EmailService.sendSignedCertificateEmail(client.email, {
            certificateNumber: updatedCert.certificateNumber,
            clientName: updatedCert.clientName,
            thirdPartyName: updatedCert.thirdPartyName,
            totalTons: updatedCert.totalTons,
            signedAt: updatedCert.signedAt,
            signerName: updatedCert.signerName,
          });
        } catch (err) {
          console.warn('Notice sending signed cert Email:', err);
        }
      }
    }

    return updatedCert;
  }

  static async uploadSignedPdfCertificate(
    certId: string,
    signedPdfData: string,
    signedPdfFileName: string,
    signerName?: string,
    signerNif?: string
  ): Promise<Certificate> {
    return this.signCertificate(
      certId,
      '',
      signerName || 'Áridos Marraque S.L. - Dirección Técnica (Firma Digital FNMT Acrobat)',
      signerNif || 'B04117818',
      {
        fnmtCertIssuer: 'Fábrica Nacional de Moneda y Timbre (FNMT-RCM) - Documento PAdES',
        fnmtCertSerial: 'Firma Acrobat / AutoFirma',
        signatureType: 'acrobat_pades',
        signedPdfData,
        signedPdfFileName,
      }
    );
  }

  static async updateCertificate(
    certId: string,
    payload: {
      thirdPartyName: string;
      thirdPartyCif: string;
      constructionSiteName: string;
      constructionSiteAddress?: string;
      selectedAlbaranIds: string[];
      issuerName?: string;
      resetSignatureIfSigned?: boolean;
      includePhotos?: boolean;
    }
  ): Promise<Certificate> {
    const certs = this.getCertificates();
    const certIndex = certs.findIndex((c) => c.id === certId);
    if (certIndex === -1) {
      throw new Error('Certificado no encontrado');
    }

    const currentCert = certs[certIndex];
    const allAlbaranes = this.getAlbaranes();

    if (!payload.selectedAlbaranIds || payload.selectedAlbaranIds.length === 0) {
      throw new Error('Debe seleccionar al menos un albarán para incluir en el certificado.');
    }

    const previousAlbaranIds = currentCert.albaranIds || [];
    const newSelectedIds = payload.selectedAlbaranIds;

    // Obtener los albaranes seleccionados (por id o por numAlbaran)
    const selectedAlbaranes = allAlbaranes.filter(
      (a) => newSelectedIds.includes(a.id) || newSelectedIds.includes(a.numAlbaran)
    );
    if (selectedAlbaranes.length === 0) {
      throw new Error('No se han encontrado albaranes válidos para el certificado.');
    }

    const removedIdsAndNumbers: string[] = [];
    const addedIdsAndNumbers: string[] = [];

    // Recalcular desglose de residuos y tonelaje total
    const breakdownMap: Record<string, { code: string; name: string; tons: number; count: number }> = {};
    let totalTons = 0;

    for (const alb of selectedAlbaranes) {
      totalTons += alb.quantityTons;
      if (!breakdownMap[alb.wasteTypeCode]) {
        breakdownMap[alb.wasteTypeCode] = {
          code: alb.wasteTypeCode,
          name: alb.wasteTypeName,
          tons: 0,
          count: 0,
        };
      }
      breakdownMap[alb.wasteTypeCode].tons += alb.quantityTons;
      breakdownMap[alb.wasteTypeCode].count += 1;
    }

    const wasteBreakdown = Object.values(breakdownMap).map((item) => ({
      wasteTypeCode: item.code,
      wasteTypeName: item.name,
      totalTons: Number(item.tons.toFixed(2)),
      albaranesCount: item.count,
    }));

    // Actualizar estado de bloqueo de los albaranes
    const updatedAlbaranes = allAlbaranes.map((alb) => {
      const isSelected = newSelectedIds.includes(alb.id) || newSelectedIds.includes(alb.numAlbaran);
      const wasInCert =
        previousAlbaranIds.includes(alb.id) ||
        previousAlbaranIds.includes(alb.numAlbaran) ||
        alb.certificateId === currentCert.id ||
        alb.certificateNumber === currentCert.certificateNumber;

      if (!isSelected && wasInCert) {
        // Albarán quitado: cambiar inmediatamente su estado a DISPONIBLE (no certificado)
        if (alb.id) removedIdsAndNumbers.push(alb.id);
        if (alb.numAlbaran) removedIdsAndNumbers.push(alb.numAlbaran);
        return {
          ...alb,
          certified: false,
          certificateId: undefined,
          certificateNumber: undefined,
        };
      }

      if (isSelected) {
        if (!wasInCert) {
          if (alb.id) addedIdsAndNumbers.push(alb.id);
          if (alb.numAlbaran) addedIdsAndNumbers.push(alb.numAlbaran);
        }
        return {
          ...alb,
          certified: true,
          certificateId: currentCert.id,
          certificateNumber: currentCert.certificateNumber,
        };
      }

      return alb;
    });

    // Guardar inmediatamente en almacenamiento local (IndexedDB + localStorage)
    this.saveAlbaranesLocal(updatedAlbaranes);

    const shouldResetSignature = payload.resetSignatureIfSigned || Boolean(
      (removedIdsAndNumbers.length > 0 || addedIdsAndNumbers.length > 0) && currentCert.signedAt
    );

    const updatedCert: Certificate = {
      ...currentCert,
      thirdPartyName: payload.thirdPartyName.trim(),
      thirdPartyCif: payload.thirdPartyCif.trim().toUpperCase(),
      constructionSiteName: payload.constructionSiteName.trim(),
      constructionSiteAddress: (payload.constructionSiteAddress || '').trim(),
      issuerName: payload.issuerName?.trim() || currentCert.issuerName,
      includePhotos: payload.includePhotos !== undefined ? payload.includePhotos : (currentCert.includePhotos !== false),
      albaranIds: selectedAlbaranes.map((a) => a.id),
      wasteBreakdown,
      totalTons: Number(totalTons.toFixed(2)),
      ...(shouldResetSignature ? {
        status: 'Pendiente de Firma',
        signatureData: undefined,
        signedAt: undefined,
        signerName: undefined,
        signerNif: undefined,
        fnmtCertIssuer: undefined,
        fnmtCertSerial: undefined,
        fnmtHash: undefined,
        signatureType: undefined,
        signedPdfData: undefined,
        signedPdfFileName: undefined,
      } : {}),
    };

    certs[certIndex] = updatedCert;
    this.saveCertificatesLocal(certs);

    // Sincronizar con Supabase
    if (SupabaseService.isConfigured()) {
      try {
        await SupabaseService.insertCertificate(updatedCert);

        // 1. Desbloquear los albaranes explícitamente desmarcados (por ID y por número SAP)
        if (removedIdsAndNumbers.length > 0) {
          await SupabaseService.unlockAlbaranes(removedIdsAndNumbers);
        }

        // 2. Desbloquear en Supabase cualquier otro albarán que tuviera este número de certificado
        // pero que ya no figure en la selección actual
        const validSelectedKeys = [
          ...newSelectedIds,
          ...selectedAlbaranes.map((a) => a.numAlbaran),
        ];
        await SupabaseService.unlockAlbaranesByCertificateNumber(
          currentCert.certificateNumber,
          validSelectedKeys
        );

        // 3. Bloquear los albaranes nuevos añadidos
        if (addedIdsAndNumbers.length > 0) {
          await SupabaseService.updateAlbaranesLockStatus(
            addedIdsAndNumbers,
            updatedCert.id,
            updatedCert.certificateNumber
          );
        }
      } catch (err) {
        console.warn('Notice syncing updated certificate with Supabase:', err);
      }
    }

    return updatedCert;
  }

  static async deleteCertificate(certificateId: string): Promise<void> {
    const certs = this.getCertificates();
    const cert = certs.find((c) => c.id === certificateId);
    if (!cert) return;

    // Desbloquear todos los albaranes vinculados a este certificado
    const allAlbaranes = this.getAlbaranes();
    const removedKeys: string[] = [];
    const updatedAlbaranes = allAlbaranes.map((alb) => {
      const isLinked =
        (cert.albaranIds && (cert.albaranIds.includes(alb.id) || cert.albaranIds.includes(alb.numAlbaran))) ||
        alb.certificateId === certificateId ||
        alb.certificateNumber === cert.certificateNumber;

      if (isLinked) {
        if (alb.id) removedKeys.push(alb.id);
        if (alb.numAlbaran) removedKeys.push(alb.numAlbaran);
        return {
          ...alb,
          certified: false,
          certificateId: undefined,
          certificateNumber: undefined,
        };
      }
      return alb;
    });

    this.saveAlbaranesLocal(updatedAlbaranes);

    const remainingCerts = certs.filter((c) => c.id !== certificateId);
    this.saveCertificatesLocal(remainingCerts);

    if (SupabaseService.isConfigured()) {
      try {
        await SupabaseService.deleteCertificate(certificateId);
        if (removedKeys.length > 0) {
          await SupabaseService.unlockAlbaranes(removedKeys);
        }
        await SupabaseService.unlockAlbaranesByCertificateNumber(cert.certificateNumber);
      } catch (err) {
        console.warn('Notice deleting certificate from Supabase:', err);
      }
    }
  }

  /**
   * Reconcilia automáticamente el estado de certificación de los albaranes
   * contra la lista real de certificados existentes. Si un albarán aparece marcado
   * como certificado pero ningún certificado activo lo contiene en sus albaranes,
   * se restablece de inmediato a estado DISPONIBLE (certified: false).
   */
  static reconcileAlbaranesWithCertificates(
    albaranes: Albaran[],
    certificates: Certificate[]
  ): { albaranes: Albaran[]; hasChanges: boolean } {
    let hasChanges = false;

    // Mapear albarán ID y número SAP hacia su certificado activo correspondiente
    const certByAlbaran = new Map<string, Certificate>();
    for (const cert of certificates) {
      if (Array.isArray(cert.albaranIds)) {
        for (const idOrNum of cert.albaranIds) {
          if (idOrNum) {
            certByAlbaran.set(idOrNum.trim().toLowerCase(), cert);
          }
        }
      }
    }

    const reconciled = albaranes.map((alb) => {
      const idKey = (alb.id || '').trim().toLowerCase();
      const numKey = (alb.numAlbaran || '').trim().toLowerCase();
      const activeCert = certByAlbaran.get(idKey) || certByAlbaran.get(numKey);

      if (activeCert) {
        if (
          !alb.certified ||
          alb.certificateId !== activeCert.id ||
          alb.certificateNumber !== activeCert.certificateNumber
        ) {
          hasChanges = true;
          return {
            ...alb,
            certified: true,
            certificateId: activeCert.id,
            certificateNumber: activeCert.certificateNumber,
          };
        }
        return alb;
      } else {
        // No está en ningún certificado activo: debe estar disponible
        if (alb.certified || alb.certificateId || alb.certificateNumber) {
          hasChanges = true;
          return {
            ...alb,
            certified: false,
            certificateId: undefined,
            certificateNumber: undefined,
          };
        }
        return alb;
      }
    });

    return { albaranes: reconciled, hasChanges };
  }
  // ===============================================
  static async loadWasteTypesFromRemote(): Promise<WasteType[]> {
    if (SupabaseService.isConfigured()) {
      try {
        const remote = await SupabaseService.fetchWasteTypes();
        if (remote !== null && Array.isArray(remote)) {
          this.saveWasteTypesLocal(remote);
          return remote;
        }
      } catch (err) {
        console.warn('Notice loading waste types from Supabase:', err);
      }
    }
    return this.getWasteTypes();
  }

  static getWasteTypes(): WasteType[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.WASTE_TYPES);
      if (!data) {
        return [];
      }
      const parsed = JSON.parse(data);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed;
    } catch {
      return [];
    }
  }

  static saveWasteTypesLocal(types: WasteType[]): void {
    localStorage.setItem(STORAGE_KEYS.WASTE_TYPES, JSON.stringify(types));
  }

  static async saveWasteTypes(types: WasteType[]): Promise<{ success: boolean; error?: string }> {
    this.saveWasteTypesLocal(types);
    return await SupabaseService.upsertWasteTypes(types);
  }

  static async addOrUpdateWasteType(wasteType: WasteType): Promise<{ success: boolean; error?: string }> {
    const current = this.getWasteTypes();
    const idx = current.findIndex((w) => w.code.trim() === wasteType.code.trim());
    if (idx >= 0) {
      current[idx] = { ...current[idx], ...wasteType };
    } else {
      current.push(wasteType);
    }
    return await this.saveWasteTypes(current);
  }

  static async deleteWasteType(code: string): Promise<{ success: boolean; error?: string }> {
    const filtered = this.getWasteTypes().filter((w) => w.code.trim() !== code.trim());
    this.saveWasteTypesLocal(filtered);
    return await SupabaseService.deleteWasteType(code);
  }

  static clearAllData(): void {
    try {
      const configKeys = new Set([
        'rcd_supabase_url',
        'rcd_supabase_anon_key',
        'rcd_ultramsg_instance_id',
        'rcd_ultramsg_token',
        'rcd_email_webhook_url',
        'rcd_email_api_key',
        'rcd_email_from_address',
        'rcd_email_signer_address',
      ]);

      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && !configKeys.has(key)) {
          toRemove.push(key);
        }
      }
      for (const k of toRemove) {
        localStorage.removeItem(k);
      }
    } catch (e) {
      console.warn('Notice clearing local storage cache:', e);
    }
  }

  // ===============================================
  // USER ACCOUNTS & SECURITY MANAGEMENT
  // ===============================================

  static getUsers(): RCDUser[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.USERS);
      if (!data) {
        this.saveUsersLocal(INITIAL_USERS);
        return INITIAL_USERS;
      }
      const parsed = JSON.parse(data);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        this.saveUsersLocal(INITIAL_USERS);
        return INITIAL_USERS;
      }
      return parsed;
    } catch {
      return INITIAL_USERS;
    }
  }

  static saveUsersLocal(users: RCDUser[]): void {
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
  }

  static async loadUsersFromRemote(): Promise<RCDUser[]> {
    if (SupabaseService.isConfigured()) {
      try {
        const remoteUsers = await SupabaseService.fetchUsers();
        if (remoteUsers && remoteUsers.length > 0) {
          this.saveUsersLocal(remoteUsers);
          return remoteUsers;
        } else if (remoteUsers && remoteUsers.length === 0) {
          // Push initial seed users to Supabase if empty
          for (const u of INITIAL_USERS) {
            await SupabaseService.upsertUser(u);
          }
          this.saveUsersLocal(INITIAL_USERS);
          return INITIAL_USERS;
        }
      } catch (err) {
        console.warn('Notice loading users from remote Supabase:', err);
      }
    }
    return this.getUsers();
  }

  static async upsertUser(user: RCDUser): Promise<void> {
    const current = this.getUsers();
    const idx = current.findIndex((u) => u.id === user.id || u.nifCif.toUpperCase() === user.nifCif.toUpperCase());

    if (idx >= 0) {
      current[idx] = { ...current[idx], ...user };
    } else {
      current.push(user);
    }

    this.saveUsersLocal(current);

    if (SupabaseService.isConfigured()) {
      try {
        await SupabaseService.upsertUser(user);
      } catch (err) {
        console.warn('Notice syncing user upsert to Supabase:', err);
      }
    }
  }

  static async deleteUser(id: string): Promise<void> {
    const current = this.getUsers().filter((u) => u.id !== id);
    this.saveUsersLocal(current);

    if (SupabaseService.isConfigured()) {
      try {
        await SupabaseService.deleteUser(id);
      } catch (err) {
        console.warn('Notice syncing user deletion to Supabase:', err);
      }
    }
  }

  static getCurrentUser(): RCDUser | null {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
      if (!data) return null;
      return JSON.parse(data);
    } catch {
      return null;
    }
  }

  static setCurrentUser(user: RCDUser | null): void {
    if (user) {
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
    }
  }

  static logout(): void {
    localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
  }

  // ===============================================
  // DAILY ENTRIES EMAIL REPORT (FIRST ALBARÁN OF DAY)
  // ===============================================
  private static _dailyReportInFlightDate: string | null = null;

  static getLocalISODate(date: Date = new Date()): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  static normalizeAlbaranDate(rawDate?: string, fallbackIsoTimestamp?: string): string {
    if (rawDate) {
      const trimmed = rawDate.trim();
      const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (isoMatch) {
        return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
      }
      const esMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
      if (esMatch) {
        const day = esMatch[1].padStart(2, '0');
        const month = esMatch[2].padStart(2, '0');
        const year = esMatch[3].length === 2 ? `20${esMatch[3]}` : esMatch[3];
        return `${year}-${month}-${day}`;
      }
    }
    if (fallbackIsoTimestamp) {
      const d = new Date(fallbackIsoTimestamp);
      if (!isNaN(d.getTime())) {
        return this.getLocalISODate(d);
      }
    }
    return '';
  }

  static isAlbaranOnDate(alb: Albaran, targetDate: string): boolean {
    const albDate = this.normalizeAlbaranDate(alb.date);
    if (albDate === targetDate) return true;
    if (alb.createdAt) {
      const createdD = new Date(alb.createdAt);
      if (!isNaN(createdD.getTime()) && this.getLocalISODate(createdD) === targetDate) {
        return true;
      }
    }
    return false;
  }

  private static async hydrateAlbaranesPhotos(entries: Albaran[]): Promise<Albaran[]> {
    const cloned = entries.map((e) => ({ ...e }));

    // 1. Buscar fotos primero en caché en memoria e IndexedDB local (0 llamadas de red)
    const memMap = new Map(this.getAlbaranes().map((a) => [a.id, a]));
    for (const item of cloned) {
      const mem = memMap.get(item.id);
      if (mem) {
        if (!item.albaranPhotoUrl && mem.albaranPhotoUrl) item.albaranPhotoUrl = mem.albaranPhotoUrl;
        if (!item.truckPhotoUrl && mem.truckPhotoUrl) item.truckPhotoUrl = mem.truckPhotoUrl;
        if (!item.unloadPhotoUrl && mem.unloadPhotoUrl) item.unloadPhotoUrl = mem.unloadPhotoUrl;
      }
    }

    try {
      const idbList = await loadAlbaranesFromIndexedDB();
      if (idbList && idbList.length > 0) {
        const idbMap = new Map(idbList.map((a) => [a.id, a]));
        for (const item of cloned) {
          const local = idbMap.get(item.id);
          if (local) {
            if (!item.albaranPhotoUrl && local.albaranPhotoUrl) item.albaranPhotoUrl = local.albaranPhotoUrl;
            if (!item.truckPhotoUrl && local.truckPhotoUrl) item.truckPhotoUrl = local.truckPhotoUrl;
            if (!item.unloadPhotoUrl && local.unloadPhotoUrl) item.unloadPhotoUrl = local.unloadPhotoUrl;
          }
        }
      }
    } catch {
      // ignore
    }

    // 2. Solo para los albaranes que aún no tengan fotos locales, consultar Supabase en micro-lotes de 3 con timeout corto
    if (SupabaseService.isConfigured()) {
      const missingIds = cloned
        .filter((a) => !a.albaranPhotoUrl && !a.truckPhotoUrl && !a.unloadPhotoUrl)
        .map((a) => a.id);

      const BATCH_SIZE = 3;
      for (let i = 0; i < missingIds.length; i += BATCH_SIZE) {
        const batchIds = missingIds.slice(i, i + BATCH_SIZE);
        try {
          const batchRes = await Promise.race([
            SupabaseService.fetchPhotosBatchSafe(batchIds),
            new Promise<{ ok: false; photos: Record<string, any> }>((resolve) =>
              setTimeout(() => resolve({ ok: false, photos: {} }), 5000)
            ),
          ]);
          if (!batchRes.ok) {
            console.warn('⚠️ Supabase no respondió a tiempo al descargar fotos (522/timeout); continuando informe con datos disponibles.');
            break;
          }
          const photoMap = batchRes.photos;
          for (const item of cloned) {
            const p = photoMap[item.id];
            if (p) {
              if (!item.albaranPhotoUrl && p.albaranPhotoUrl) item.albaranPhotoUrl = p.albaranPhotoUrl;
              if (!item.truckPhotoUrl && p.truckPhotoUrl) item.truckPhotoUrl = p.truckPhotoUrl;
              if (!item.unloadPhotoUrl && p.unloadPhotoUrl) item.unloadPhotoUrl = p.unloadPhotoUrl;
            }
          }
        } catch (err) {
          console.warn('Notice hidratando fotos para informe diario:', err);
          break;
        }
      }
    }

    return cloned;
  }

  private static mergeAlbaranLists(localList: Albaran[], remoteList: Albaran[] | null): Albaran[] {
    const byId = new Map<string, Albaran>();
    for (const r of remoteList || []) {
      byId.set(r.id, r);
    }
    for (const l of localList) {
      const prev = byId.get(l.id);
      if (!prev) {
        byId.set(l.id, l);
      } else {
        byId.set(l.id, {
          ...prev,
          albaranPhotoUrl: prev.albaranPhotoUrl || l.albaranPhotoUrl,
          truckPhotoUrl: prev.truckPhotoUrl || l.truckPhotoUrl,
          unloadPhotoUrl: prev.unloadPhotoUrl || l.unloadPhotoUrl,
        });
      }
    }
    return Array.from(byId.values());
  }

  static async dispatchLastDayEntriesReportIfFirstOfDay(
    todayStr: string,
    created: Albaran,
    localSnapshotBeforeInsert: Albaran[],
    hadEntriesTodayLocal: boolean
  ): Promise<void> {
    const config = EmailService.getConfig();
    if (!config.dailyReportEnabled) return;
    if (hadEntriesTodayLocal) return;

    const alreadySentDate = localStorage.getItem('rcd_daily_report_sent_date');
    if (alreadySentDate === todayStr || this._dailyReportInFlightDate === todayStr) {
      return;
    }

    this._dailyReportInFlightDate = todayStr;
    try {
      let remoteList: Albaran[] | null = null;
      if (SupabaseService.isConfigured()) {
        try {
          remoteList = await Promise.race([
            SupabaseService.fetchAlbaranesMetadataOnly(),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
          ]);
        } catch {
          remoteList = null;
        }
      }

      const combinedOthers = this.mergeAlbaranLists(localSnapshotBeforeInsert, remoteList).filter(
        (a) => a.id !== created.id
      );

      // Comprobar en remoto (multi-dispositivo) si otro operario ya registró albarán hoy
      const alreadyHadTodayRemote = combinedOthers.some((a) => this.isAlbaranOnDate(a, todayStr));
      if (alreadyHadTodayRemote) {
        localStorage.setItem('rcd_daily_report_sent_date', todayStr);
        return;
      }

      // Buscar el último día estrictamente anterior a todayStr en el que haya habido entradas
      const previousDates = new Set<string>();
      for (const alb of combinedOthers) {
        const dKey = this.normalizeAlbaranDate(alb.date, alb.createdAt);
        if (dKey && dKey < todayStr) {
          previousDates.add(dKey);
        }
      }

      if (previousDates.size === 0) {
        console.info('ℹ️ [Informe Diario] Primer albarán del día, pero no hay días previos con entradas.');
        localStorage.setItem('rcd_daily_report_sent_date', todayStr);
        return;
      }

      const lastActiveDate = Array.from(previousDates).sort().pop()!;
      const lastDayEntries = combinedOthers.filter(
        (alb) => this.normalizeAlbaranDate(alb.date, alb.createdAt) === lastActiveDate
      );

      if (lastDayEntries.length === 0) return;

      console.log(
        `📊 [Informe Diario Automático] Primer albarán del día (${created.numAlbaran}). Preparando informe del último día activo (${lastActiveDate}) con ${lastDayEntries.length} entradas y sus fotos...`
      );

      const hydratedEntries = await this.hydrateAlbaranesPhotos(lastDayEntries);
      const result = await EmailService.sendDailyEntriesReport({
        reportDate: lastActiveDate,
        todayDate: todayStr,
        triggeredByAlbaranNum: created.numAlbaran,
        entries: hydratedEntries,
        isManual: false,
      });

      if (result.success) {
        localStorage.setItem('rcd_daily_report_sent_date', todayStr);
        console.log(
          `✅ [Informe Diario Automático] Enviado con éxito (${result.totalEntries} entradas, ${result.totalPhotos} fotos, ${result.partsSent} envío/s).`
        );
      } else {
        console.warn('⚠️ [Informe Diario Automático] No se pudo enviar:', result.error);
      }
    } finally {
      if (this._dailyReportInFlightDate === todayStr) {
        this._dailyReportInFlightDate = null;
      }
    }
  }

  /**
   * Permite lanzar manualmente desde Ajustes -> Correo el informe del último día con entradas y fotos.
   */
  static async sendLastDayEntriesReportManual(recipientOverride?: string): Promise<{
    success: boolean;
    reportDate?: string;
    partsSent: number;
    totalEntries: number;
    totalPhotos: number;
    provider?: string;
    error?: string;
  }> {
    const todayStr = this.getLocalISODate(new Date());
    let localList = this.getAlbaranes();
    try {
      const idbList = await loadAlbaranesFromIndexedDB();
      if (idbList && idbList.length > 0) {
        localList = this.mergeAlbaranLists(localList, idbList);
      }
    } catch {
      // ignore
    }

    let remoteList: Albaran[] | null = null;

    if (SupabaseService.isConfigured()) {
      try {
        remoteList = await Promise.race([
          SupabaseService.fetchAlbaranesMetadataOnly(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
        ]);
      } catch {
        remoteList = null;
      }
    }

    const allAlbaranes = this.mergeAlbaranLists(localList, remoteList);
    if (allAlbaranes.length === 0) {
      return {
        success: false,
        partsSent: 0,
        totalEntries: 0,
        totalPhotos: 0,
        error: 'No hay albaranes disponibles (y Supabase no respondió a tiempo en este momento). Inténtelo de nuevo en unos segundos.',
      };
    }

    const previousDates = new Set<string>();
    const allDates = new Set<string>();
    for (const alb of allAlbaranes) {
      const dKey = this.normalizeAlbaranDate(alb.date, alb.createdAt);
      if (dKey) {
        allDates.add(dKey);
        if (dKey < todayStr) {
          previousDates.add(dKey);
        }
      }
    }

    const targetDate =
      previousDates.size > 0
        ? Array.from(previousDates).sort().pop()!
        : Array.from(allDates).sort().pop()!;

    const targetEntries = allAlbaranes.filter(
      (alb) => this.normalizeAlbaranDate(alb.date, alb.createdAt) === targetDate
    );

    const hydrated = await this.hydrateAlbaranesPhotos(targetEntries);
    const res = await EmailService.sendDailyEntriesReport({
      reportDate: targetDate,
      todayDate: todayStr,
      entries: hydrated,
      recipientOverride,
      isManual: true,
    });

    return {
      ...res,
      reportDate: targetDate,
    };
  }
}
