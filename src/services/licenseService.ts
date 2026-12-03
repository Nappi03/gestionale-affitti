import { getSupabase } from '../lib/supabase';
import type { AppLicense } from '../types';

export type LicenseStatus = 'active' | 'suspended' | 'expired' | 'not_found';

export type LicenseVerifyResult = {
  valid: boolean;
  status: LicenseStatus;
  license?: AppLicense;
  message?: string;
};

/** Genera una chiave casuale non indovinabile: DOMUS-XXXX-XXXX-XXXX-XXXX (64 bit). */
export function generateLicenseKey(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `DOMUS-${hex.match(/.{4}/g)!.join('-')}`;
}

// Copia locale dell'ultima licenza verificata: serve ad aprire l'app in sola lettura
// quando il database non risponde. Il database resta l'unico a decidere sulle scritture.
const LICENSE_CACHE_PREFIX = 'domus_license_cache_v1_';

function readCachedLicense(key: string): AppLicense | null {
  try {
    const raw = localStorage.getItem(LICENSE_CACHE_PREFIX + key);
    if (!raw) return null;
    const license = JSON.parse(raw) as AppLicense;
    const today = new Date().toISOString().split('T')[0];
    if (license.expires_at && license.expires_at < today) return null;
    return license;
  } catch {
    return null;
  }
}

function writeCachedLicense(key: string, license: AppLicense | null): void {
  try {
    if (license) localStorage.setItem(LICENSE_CACHE_PREFIX + key, JSON.stringify(license));
    else localStorage.removeItem(LICENSE_CACHE_PREFIX + key);
  } catch {
    // storage non disponibile: la cache è solo una comodità
  }
}

function client() {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Database non configurato.');
  return supabase;
}

function toLicense(row: any): AppLicense {
  return {
    id: row.id,
    license_key: row.license_key,
    client_name: row.client_name,
    property_name: row.property_name || '',
    rooms_count: Number(row.rooms_count) || 2,
    custom_rooms: Array.isArray(row.custom_rooms) && row.custom_rooms.length > 0 ? row.custom_rooms : undefined,
    is_active: !!row.is_active,
    is_read_only: !!row.is_read_only,
    expires_at: row.expires_at || null,
    contact_phone: row.contact_phone || '',
    notes: row.notes || '',
    created_at: row.created_at,
  };
}

function toRow(data: Partial<Omit<AppLicense, 'id' | 'created_at'>>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (data.license_key !== undefined) row.license_key = data.license_key.trim().toUpperCase();
  if (data.client_name !== undefined) row.client_name = data.client_name.trim();
  if (data.property_name !== undefined) row.property_name = data.property_name || '';
  if (data.rooms_count !== undefined) row.rooms_count = Number(data.rooms_count) || 2;
  if (data.custom_rooms !== undefined) row.custom_rooms = data.custom_rooms || null;
  if (data.is_active !== undefined) row.is_active = data.is_active;
  if (data.is_read_only !== undefined) row.is_read_only = data.is_read_only;
  if (data.expires_at !== undefined) row.expires_at = data.expires_at || null;
  if (data.contact_phone !== undefined) row.contact_phone = data.contact_phone || '';
  if (data.notes !== undefined) row.notes = data.notes || '';
  return row;
}

function adminError(error: { message?: string; code?: string }, fallback: string): Error {
  if (error.code === '23505') return new Error('Esiste già una licenza con questa chiave.');
  return new Error(`${fallback}: ${error.message || 'errore sconosciuto'}`);
}

export class LicenseService {
  // -------------------------------------------------------------------
  // Lato cliente: verifica della chiave (funzione RPC pubblica)
  // -------------------------------------------------------------------
  static async verifyLicense(rawKey: string): Promise<LicenseVerifyResult> {
    const key = (rawKey || '').trim().toUpperCase();
    if (!key) {
      return { valid: false, status: 'not_found', message: 'Nessuna chiave licenza specificata.' };
    }

    const { data, error } = await client().rpc('verify_license', { p_key: key });
    if (error) {
      const cached = readCachedLicense(key);
      if (cached) return { valid: true, status: 'active', license: cached };
      throw new Error(`Impossibile verificare la licenza: ${error.message}`);
    }

    const status = (data?.status || 'not_found') as LicenseStatus;
    const license = data?.license ? toLicense(data.license) : undefined;
    // solo le licenze attive restano disponibili offline (sospese/scadute vengono rimosse)
    writeCachedLicense(key, status === 'active' && license ? license : null);

    switch (status) {
      case 'active':
        return { valid: true, status, license };
      case 'suspended':
        return { valid: false, status, license, message: 'Licenza momentaneamente sospesa. Contatta l\'amministratore per rinnovare il piano.' };
      case 'expired':
        return { valid: false, status, license, message: `Licenza scaduta in data ${license?.expires_at}. Contatta l'amministratore per il rinnovo.` };
      default:
        return { valid: false, status: 'not_found', message: 'Chiave licenza non riconosciuta. Controlla il codice o contatta il supporto.' };
    }
  }

  // -------------------------------------------------------------------
  // Lato amministratore: richiede login Supabase Auth + riga in `admins`
  // -------------------------------------------------------------------
  static async getAdminSession(): Promise<{ email: string | null; isAdmin: boolean }> {
    const supabase = client();
    const { data } = await supabase.auth.getSession();
    const session = data.session;
    if (!session) return { email: null, isAdmin: false };
    const { data: isAdmin, error } = await supabase.rpc('is_admin');
    return { email: session.user.email ?? null, isAdmin: !error && isAdmin === true };
  }

  static async adminSignIn(email: string, password: string): Promise<{ error: string | null }> {
    const supabase = client();
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      if (error.message.includes('Invalid login credentials')) return { error: 'Email o password errati.' };
      return { error: error.message };
    }
    const { isAdmin } = await this.getAdminSession();
    if (!isAdmin) {
      await supabase.auth.signOut();
      return { error: 'Questo account non ha i permessi di amministratore.' };
    }
    return { error: null };
  }

  static async adminSignOut(): Promise<void> {
    await client().auth.signOut();
  }

  static async getLicenses(): Promise<AppLicense[]> {
    const { data, error } = await client().from('licenses').select('*').order('created_at', { ascending: false });
    if (error) throw adminError(error, 'Errore caricamento licenze');
    return (data || []).map(toLicense);
  }

  static async createLicense(licenseData: Omit<AppLicense, 'id' | 'created_at'>): Promise<AppLicense> {
    const { data, error } = await client().from('licenses').insert(toRow(licenseData)).select().single();
    if (error) throw adminError(error, 'Errore creazione licenza');
    return toLicense(data);
  }

  static async updateLicense(licenseId: string, updates: Partial<Omit<AppLicense, 'id' | 'created_at'>>): Promise<void> {
    const { error } = await client().from('licenses').update(toRow(updates)).eq('id', licenseId);
    if (error) throw adminError(error, 'Errore aggiornamento licenza');
  }

  static async toggleLicenseActive(licenseId: string, isActive: boolean): Promise<void> {
    await this.updateLicense(licenseId, { is_active: isActive });
  }

  /** Elimina la licenza e, a cascata, tutti i suoi inquilini, pagamenti e spese. */
  static async deleteLicense(licenseId: string): Promise<void> {
    const { error } = await client().from('licenses').delete().eq('id', licenseId);
    if (error) throw adminError(error, 'Errore eliminazione licenza');
  }
}
