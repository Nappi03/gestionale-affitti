import { getSupabase } from '../lib/supabase';
import type { Tenant, Payment, HouseExpense, Room } from '../types';

export const DEFAULT_ROOM_PALETTES = [
  { color: 'emerald', accentHex: '#10b981', defaultRent: 300 },
  { color: 'indigo', accentHex: '#6366f1', defaultRent: 300 },
  { color: 'amber', accentHex: '#f59e0b', defaultRent: 300 },
  { color: 'rose', accentHex: '#f43f5e', defaultRent: 300 },
  { color: 'cyan', accentHex: '#06b6d4', defaultRent: 300 },
  { color: 'purple', accentHex: '#a855f7', defaultRent: 300 },
  { color: 'orange', accentHex: '#f97316', defaultRent: 300 },
  { color: 'teal', accentHex: '#14b8a6', defaultRent: 300 },
  { color: 'blue', accentHex: '#3b82f6', defaultRent: 300 },
  { color: 'pink', accentHex: '#ec4899', defaultRent: 300 },
];

export function generateRooms(count: number = 2, customRooms?: Room[]): Room[] {
  if (customRooms && customRooms.length > 0) {
    return customRooms;
  }
  const safeCount = Math.max(1, Math.min(20, Number(count) || 2));
  const rooms: Room[] = [];
  for (let i = 0; i < safeCount; i++) {
    const pal = DEFAULT_ROOM_PALETTES[i % DEFAULT_ROOM_PALETTES.length];
    const letter = String.fromCharCode(65 + i);
    rooms.push({
      id: `room-${i + 1}`,
      name: `Camera ${letter}`,
      defaultRent: pal.defaultRent,
      color: pal.color,
      accentHex: pal.accentHex,
    });
  }
  return rooms;
}

export const ROOMS: Room[] = generateRooms(2);

export function getRoomName(roomId?: string, rooms?: Room[]): string {
  if (!roomId) return 'Camera';
  if (rooms && rooms.length > 0) {
    const found = rooms.find(r => r.id === roomId);
    if (found) return found.name;
  }
  if (roomId.startsWith('room-')) {
    const num = parseInt(roomId.replace('room-', ''), 10);
    if (!isNaN(num)) {
      return `Camera ${String.fromCharCode(64 + num)}`;
    }
  }
  return roomId;
}

export function getRoomColor(roomId?: string, rooms?: Room[]): string {
  if (!roomId) return '#818cf8';
  if (rooms && rooms.length > 0) {
    const found = rooms.find(r => r.id === roomId);
    if (found) return found.accentHex;
  }
  if (roomId === 'room-1') return '#10b981';
  if (roomId === 'room-2') return '#6366f1';
  if (roomId === 'room-3') return '#f59e0b';
  if (roomId === 'room-4') return '#f43f5e';
  if (roomId === 'room-5') return '#06b6d4';
  if (roomId === 'room-6') return '#a855f7';
  return '#818cf8';
}

// ---------------------------------------------------------------------
// Accesso ai dati: SOLO tramite funzioni RPC su Supabase.
// Ogni chiamata passa la chiave di licenza; il database verifica che sia
// attiva e lavora esclusivamente sulle righe di quella licenza.
// ---------------------------------------------------------------------

export function getCurrentLicenseKey(): string | null {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const urlLic = params.get('licenza') || params.get('key') || params.get('license');
    if (urlLic) return urlLic.trim().toUpperCase();
  }
  return null;
}

export interface DashboardData {
  tenants: Tenant[];
  payments: Payment[];
  expenses: HouseExpense[];
  /** true se i dati arrivano dalla copia locale perché il database non risponde */
  fromCache: boolean;
}

const CACHE_PREFIX = 'domus_dashboard_cache_v4_';

function requireKey(): string {
  const key = getCurrentLicenseKey();
  if (!key) throw new Error('Operazione non autorizzata: nessuna licenza attiva.');
  return key;
}

function friendlyError(error: { message?: string } | null | undefined, fallback: string): Error {
  const msg = error?.message || '';
  if (msg.includes('LICENSE_READ_ONLY')) {
    return new Error('Questa è una demo in sola lettura: puoi esplorare tutte le schermate, ma le modifiche non vengono salvate.');
  }
  if (msg.includes('LICENSE_INVALID')) {
    return new Error('Licenza non valida, sospesa o scaduta. Ricarica la pagina o contatta l\'amministratore.');
  }
  return new Error(msg ? `${fallback}: ${msg}` : fallback);
}

async function rpc<T>(fn: string, args: Record<string, unknown>, fallback: string): Promise<T> {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Database non configurato.');
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw friendlyError(error, fallback);
  return data as T;
}

function toTenant(row: any): Tenant {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone || '',
    email: row.email || '',
    room_id: row.room_id,
    monthly_rent: Number(row.monthly_rent) || 0,
    deposit_amount: Number(row.deposit_amount) || 0,
    start_date: row.start_date || '',
    end_date: row.end_date || '',
    is_active: !!row.is_active,
    notes: row.notes || '',
    created_at: row.created_at,
  };
}

function toPayment(row: any): Payment {
  return {
    id: row.id,
    tenant_id: row.tenant_id || '',
    tenant_name: row.tenant_name || '',
    room_id: row.room_id || '',
    month_key: row.month_key,
    month_label: row.month_label || '',
    year: Number(row.year),
    amount: Number(row.amount) || 0,
    payment_date: row.payment_date,
    payment_method: row.payment_method,
    notes: row.notes || '',
    created_at: row.created_at,
  };
}

function toExpense(row: any): HouseExpense {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    amount: Number(row.amount) || 0,
    date: row.date,
    notes: row.notes || '',
    splits: Array.isArray(row.splits) && row.splits.length > 0 ? row.splits : undefined,
    created_at: row.created_at,
  };
}

function readCache(key: string): DashboardData | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return { tenants: parsed.tenants || [], payments: parsed.payments || [], expenses: parsed.expenses || [], fromCache: true };
  } catch {
    return null;
  }
}

function writeCache(key: string, data: Omit<DashboardData, 'fromCache'>): void {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(data));
  } catch {
    // storage pieno o non disponibile: la cache è solo una comodità
  }
}

export class StorageService {
  /**
   * Carica inquilini, pagamenti e spese della licenza corrente.
   * Se il database non risponde (rete assente) mostra l'ultima copia locale in sola lettura.
   * Se la licenza non è valida l'errore viene propagato.
   */
  static async getDashboard(): Promise<DashboardData> {
    const key = requireKey();
    try {
      const data = await rpc<any>('get_dashboard', { p_key: key }, 'Errore caricamento dati');
      const result = {
        tenants: (data?.tenants || []).map(toTenant),
        payments: (data?.payments || []).map(toPayment),
        expenses: (data?.expenses || []).map(toExpense),
      };
      writeCache(key, result);
      return { ...result, fromCache: false };
    } catch (e: any) {
      if (String(e?.message || '').includes('Licenza non valida')) throw e;
      const cached = readCache(key);
      if (cached) return cached;
      throw e;
    }
  }

  // --- Inquilini ---
  static async saveTenant(tenant: Tenant): Promise<Tenant> {
    const row = await rpc<any>('upsert_tenant', { p_key: requireKey(), p_tenant: tenant }, 'Errore salvataggio inquilino');
    return toTenant(row);
  }

  static async archiveTenant(tenant: Tenant): Promise<Tenant> {
    return this.saveTenant({ ...tenant, is_active: false });
  }

  static async deleteTenant(tenantId: string): Promise<void> {
    await rpc<boolean>('delete_tenant', { p_key: requireKey(), p_id: tenantId }, 'Errore eliminazione inquilino');
  }

  // --- Pagamenti ---
  static async recordPayment(payment: Payment): Promise<Payment> {
    const row = await rpc<any>('upsert_payment', { p_key: requireKey(), p_payment: payment }, 'Errore salvataggio pagamento');
    return toPayment(row);
  }

  static async deletePayment(paymentId: string): Promise<void> {
    await rpc<boolean>('delete_payment', { p_key: requireKey(), p_id: paymentId }, 'Errore eliminazione pagamento');
  }

  // --- Spese ---
  static async saveExpense(expense: HouseExpense): Promise<HouseExpense> {
    const payload = { ...expense, splits: expense.splits || [] };
    const row = await rpc<any>('upsert_expense', { p_key: requireKey(), p_expense: payload }, 'Errore salvataggio spesa');
    return toExpense(row);
  }

  static async deleteExpense(expenseId: string): Promise<void> {
    await rpc<boolean>('delete_expense', { p_key: requireKey(), p_id: expenseId }, 'Errore eliminazione spesa');
  }
}
