import type { Payment, Tenant } from '../types';

export type RentStatus = 'paid' | 'partial' | 'pending';

export interface TenantMonth {
  tenant: Tenant;
  /** true se nel mese l'inquilino deve pagare il canone */
  isDue: boolean;
  payments: Payment[];
  paid: number;
  /** canone atteso nel mese (0 se non dovuto) */
  expected: number;
  remaining: number;
  status: RentStatus;
}

/** Mese corrente in formato "YYYY-MM" secondo l'ora locale (non UTC). */
export function currentMonthKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function monthBounds(monthKey: string): { start: string; end: string } {
  const [y, m] = monthKey.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return { start: `${monthKey}-01`, end: `${monthKey}-${String(lastDay).padStart(2, '0')}` };
}

export function paymentsFor(payments: Payment[], tenantId: string, monthKey: string): Payment[] {
  return payments
    .filter((p) => p.tenant_id === tenantId && p.month_key === monthKey)
    .sort((a, b) => a.payment_date.localeCompare(b.payment_date));
}

/**
 * Un inquilino deve il canone in un mese se il mese cade nel suo periodo di permanenza.
 * Gli inquilini archiviati (non più attivi) contano solo fino all'ultimo mese che hanno pagato:
 * non conosciamo la data esatta di uscita, quindi non li mostriamo come "da pagare" dopo.
 */
export function isRentDue(tenant: Tenant, monthKey: string, payments: Payment[]): boolean {
  const { start, end } = monthBounds(monthKey);
  if (tenant.start_date && tenant.start_date > end) return false;
  if (tenant.end_date && tenant.end_date < start) return false;
  if (!tenant.is_active) {
    const lastPaid = payments
      .filter((p) => p.tenant_id === tenant.id)
      .reduce((max, p) => (p.month_key > max ? p.month_key : max), '');
    return lastPaid !== '' && monthKey <= lastPaid;
  }
  return true;
}

export function tenantMonth(tenant: Tenant, monthKey: string, payments: Payment[]): TenantMonth {
  const monthPayments = paymentsFor(payments, tenant.id, monthKey);
  const paid = monthPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const isDue = isRentDue(tenant, monthKey, payments);
  const expected = isDue ? Number(tenant.monthly_rent) || 0 : 0;
  const remaining = Math.max(0, Number((expected - paid).toFixed(2)));

  let status: RentStatus;
  if (paid > 0 && remaining === 0) status = 'paid';
  else if (paid > 0) status = 'partial';
  else status = 'pending';

  return { tenant, isDue, payments: monthPayments, paid, expected, remaining, status };
}

/** Inquilini da mostrare in un mese: chi deve il canone e chi ha comunque pagato qualcosa. */
export function tenantsForMonth(tenants: Tenant[], monthKey: string, payments: Payment[]): TenantMonth[] {
  return tenants
    .map((t) => tenantMonth(t, monthKey, payments))
    .filter((tm) => tm.isDue || tm.payments.length > 0);
}

export function formatEuro(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}
