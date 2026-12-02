-- =====================================================================
-- DomusRent - Isolamento dati per licenza (schema + funzioni RPC)
--
-- Nuove tabelle dedicate, chiuse al ruolo anon. I clienti accedono
-- SOLO tramite funzioni security definer che ricevono la chiave di
-- licenza e operano esclusivamente sulle righe di quella licenza.
-- L'admin accede alle tabelle tramite Supabase Auth + tabella admins.
--
-- Le vecchie tabelle (bookings, expenses) NON vengono toccate qui.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tabelle
-- ---------------------------------------------------------------------
create table if not exists public.licenses (
  id            uuid primary key default gen_random_uuid(),
  license_key   text not null unique check (license_key = upper(trim(license_key)) and length(license_key) >= 8),
  client_name   text not null,
  property_name text not null default '',
  rooms_count   integer not null default 2 check (rooms_count between 1 and 20),
  custom_rooms  jsonb,
  is_active     boolean not null default true,
  expires_at    date,
  contact_phone text not null default '',
  notes         text not null default '',
  created_at    timestamptz not null default now()
);

create table if not exists public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.tenants (
  id             uuid primary key default gen_random_uuid(),
  license_id     uuid not null references public.licenses(id) on delete cascade,
  name           text not null,
  phone          text not null default '',
  email          text not null default '',
  room_id        text not null,
  monthly_rent   numeric(10,2) not null default 0,
  deposit_amount numeric(10,2) not null default 0,
  start_date     date,
  end_date       date,
  is_active      boolean not null default true,
  notes          text not null default '',
  created_at     timestamptz not null default now()
);
create index if not exists tenants_license_id_idx on public.tenants(license_id);

create table if not exists public.payments (
  id             uuid primary key default gen_random_uuid(),
  license_id     uuid not null references public.licenses(id) on delete cascade,
  tenant_id      uuid references public.tenants(id) on delete set null,
  tenant_name    text not null default '',
  room_id        text not null default '',
  month_key      text not null check (month_key ~ '^\d{4}-\d{2}$'),
  month_label    text not null default '',
  year           integer not null,
  amount         numeric(10,2) not null default 0,
  payment_date   date not null,
  payment_method text not null default 'bonifico' check (payment_method in ('bonifico','contanti','altro')),
  notes          text not null default '',
  created_at     timestamptz not null default now()
);
create index if not exists payments_license_id_idx on public.payments(license_id);
create index if not exists payments_tenant_id_idx on public.payments(tenant_id);

create table if not exists public.house_expenses (
  id         uuid primary key default gen_random_uuid(),
  license_id uuid not null references public.licenses(id) on delete cascade,
  title      text not null,
  category   text not null check (category in ('luce','gas','internet','condominio','tari','manutenzione','altro')),
  amount     numeric(10,2) not null default 0,
  date       date not null,
  notes      text not null default '',
  splits     jsonb not null default '[]'::jsonb check (jsonb_typeof(splits) = 'array'),
  created_at timestamptz not null default now()
);
create index if not exists house_expenses_license_id_idx on public.house_expenses(license_id);

-- ---------------------------------------------------------------------
-- 2. Permessi: niente accesso diretto per anon, solo admin autenticato
-- ---------------------------------------------------------------------
alter table public.licenses       enable row level security;
alter table public.admins         enable row level security;
alter table public.tenants        enable row level security;
alter table public.payments       enable row level security;
alter table public.house_expenses enable row level security;

revoke all on public.licenses, public.admins, public.tenants, public.payments, public.house_expenses from anon, authenticated;
grant select, insert, update, delete on public.licenses, public.tenants, public.payments, public.house_expenses to authenticated;
grant select on public.admins to authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create policy "admin_all_licenses"       on public.licenses       for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin_all_tenants"        on public.tenants        for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin_all_payments"       on public.payments       for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin_all_house_expenses" on public.house_expenses for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin_self_read"          on public.admins         for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- 3. Generatore chiavi casuali: DOMUS-XXXX-XXXX-XXXX-XXXX (64 bit)
-- ---------------------------------------------------------------------
create or replace function public.new_license_key()
returns text
language sql
volatile
set search_path = ''
as $$
  select 'DOMUS-' || array_to_string(array(
    select upper(substr(h, i, 4)) from (select encode(extensions.gen_random_bytes(8), 'hex') h) x, generate_series(1, 13, 4) i
  ), '-');
$$;
revoke all on function public.new_license_key() from public, anon;
grant execute on function public.new_license_key() to authenticated;

-- ---------------------------------------------------------------------
-- 4. Funzioni per i clienti (chiave licenza = credenziale)
-- ---------------------------------------------------------------------

-- Interna: restituisce l'id licenza se attiva e non scaduta, altrimenti errore.
create or replace function public._license_id(p_key text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select l.id into v_id
  from public.licenses l
  where l.license_key = upper(trim(coalesce(p_key, '')))
    and l.is_active
    and (l.expires_at is null or l.expires_at >= current_date);
  if v_id is null then
    raise exception 'LICENSE_INVALID' using errcode = '28000';
  end if;
  return v_id;
end;
$$;
revoke all on function public._license_id(text) from public, anon, authenticated;

create or replace function public.verify_license(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l public.licenses;
begin
  select * into l from public.licenses where license_key = upper(trim(coalesce(p_key, '')));
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  return jsonb_build_object(
    'status', case
      when not l.is_active then 'suspended'
      when l.expires_at is not null and l.expires_at < current_date then 'expired'
      else 'active' end,
    'license', jsonb_build_object(
      'id', l.id,
      'license_key', l.license_key,
      'client_name', l.client_name,
      'property_name', l.property_name,
      'rooms_count', l.rooms_count,
      'custom_rooms', l.custom_rooms,
      'is_active', l.is_active,
      'expires_at', l.expires_at
    )
  );
end;
$$;

create or replace function public.get_dashboard(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lic uuid := public._license_id(p_key);
begin
  return jsonb_build_object(
    'tenants',  coalesce((select jsonb_agg(to_jsonb(t) - 'license_id' order by t.created_at) from public.tenants t where t.license_id = v_lic), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) - 'license_id' order by p.payment_date desc, p.created_at desc) from public.payments p where p.license_id = v_lic), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(to_jsonb(e) - 'license_id' order by e.date desc, e.created_at desc) from public.house_expenses e where e.license_id = v_lic), '[]'::jsonb)
  );
end;
$$;

-- Helper: uuid valido o null
create or replace function public._try_uuid(p text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid end;
$$;
revoke all on function public._try_uuid(text) from public, anon, authenticated;

-- ---- Inquilini ----
create or replace function public.upsert_tenant(p_key text, p_tenant jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lic uuid := public._license_id(p_key);
  v_id  uuid := public._try_uuid(p_tenant->>'id');
  r     public.tenants;
begin
  if v_id is not null then
    update public.tenants set
      name           = coalesce(p_tenant->>'name', name),
      phone          = coalesce(p_tenant->>'phone', ''),
      email          = coalesce(p_tenant->>'email', ''),
      room_id        = coalesce(p_tenant->>'room_id', room_id),
      monthly_rent   = coalesce((p_tenant->>'monthly_rent')::numeric, 0),
      deposit_amount = coalesce((p_tenant->>'deposit_amount')::numeric, 0),
      start_date     = nullif(p_tenant->>'start_date', '')::date,
      end_date       = nullif(p_tenant->>'end_date', '')::date,
      is_active      = coalesce((p_tenant->>'is_active')::boolean, true),
      notes          = coalesce(p_tenant->>'notes', '')
    where id = v_id and license_id = v_lic
    returning * into r;
  end if;

  if r.id is null then
    insert into public.tenants (license_id, name, phone, email, room_id, monthly_rent, deposit_amount, start_date, end_date, is_active, notes)
    values (
      v_lic,
      coalesce(p_tenant->>'name', ''),
      coalesce(p_tenant->>'phone', ''),
      coalesce(p_tenant->>'email', ''),
      coalesce(p_tenant->>'room_id', 'room-1'),
      coalesce((p_tenant->>'monthly_rent')::numeric, 0),
      coalesce((p_tenant->>'deposit_amount')::numeric, 0),
      nullif(p_tenant->>'start_date', '')::date,
      nullif(p_tenant->>'end_date', '')::date,
      coalesce((p_tenant->>'is_active')::boolean, true),
      coalesce(p_tenant->>'notes', '')
    )
    returning * into r;
  end if;

  return to_jsonb(r) - 'license_id';
end;
$$;

create or replace function public.delete_tenant(p_key text, p_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lic uuid := public._license_id(p_key);
begin
  delete from public.tenants where id = p_id and license_id = v_lic;
  return found;
end;
$$;

-- ---- Pagamenti ----
create or replace function public.upsert_payment(p_key text, p_payment jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lic    uuid := public._license_id(p_key);
  v_id     uuid := public._try_uuid(p_payment->>'id');
  v_tenant uuid;
  r        public.payments;
begin
  -- l'inquilino deve appartenere alla stessa licenza
  select t.id into v_tenant from public.tenants t
  where t.id = public._try_uuid(p_payment->>'tenant_id') and t.license_id = v_lic;

  if v_id is not null then
    update public.payments set
      tenant_id      = v_tenant,
      tenant_name    = coalesce(p_payment->>'tenant_name', ''),
      room_id        = coalesce(p_payment->>'room_id', ''),
      month_key      = p_payment->>'month_key',
      month_label    = coalesce(p_payment->>'month_label', ''),
      year           = (p_payment->>'year')::integer,
      amount         = coalesce((p_payment->>'amount')::numeric, 0),
      payment_date   = (p_payment->>'payment_date')::date,
      payment_method = coalesce(p_payment->>'payment_method', 'bonifico'),
      notes          = coalesce(p_payment->>'notes', '')
    where id = v_id and license_id = v_lic
    returning * into r;
  end if;

  if r.id is null then
    insert into public.payments (license_id, tenant_id, tenant_name, room_id, month_key, month_label, year, amount, payment_date, payment_method, notes)
    values (
      v_lic,
      v_tenant,
      coalesce(p_payment->>'tenant_name', ''),
      coalesce(p_payment->>'room_id', ''),
      p_payment->>'month_key',
      coalesce(p_payment->>'month_label', ''),
      (p_payment->>'year')::integer,
      coalesce((p_payment->>'amount')::numeric, 0),
      (p_payment->>'payment_date')::date,
      coalesce(p_payment->>'payment_method', 'bonifico'),
      coalesce(p_payment->>'notes', '')
    )
    returning * into r;
  end if;

  return to_jsonb(r) - 'license_id';
end;
$$;

create or replace function public.delete_payment(p_key text, p_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lic uuid := public._license_id(p_key);
begin
  delete from public.payments where id = p_id and license_id = v_lic;
  return found;
end;
$$;

-- ---- Spese ----
create or replace function public.upsert_expense(p_key text, p_expense jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lic    uuid := public._license_id(p_key);
  v_id     uuid := public._try_uuid(p_expense->>'id');
  v_splits jsonb := case when jsonb_typeof(p_expense->'splits') = 'array' then p_expense->'splits' else '[]'::jsonb end;
  r        public.house_expenses;
begin
  if v_id is not null then
    update public.house_expenses set
      title    = coalesce(p_expense->>'title', title),
      category = coalesce(p_expense->>'category', 'altro'),
      amount   = coalesce((p_expense->>'amount')::numeric, 0),
      date     = (p_expense->>'date')::date,
      notes    = coalesce(p_expense->>'notes', ''),
      splits   = v_splits
    where id = v_id and license_id = v_lic
    returning * into r;
  end if;

  if r.id is null then
    insert into public.house_expenses (license_id, title, category, amount, date, notes, splits)
    values (
      v_lic,
      coalesce(p_expense->>'title', ''),
      coalesce(p_expense->>'category', 'altro'),
      coalesce((p_expense->>'amount')::numeric, 0),
      (p_expense->>'date')::date,
      coalesce(p_expense->>'notes', ''),
      v_splits
    )
    returning * into r;
  end if;

  return to_jsonb(r) - 'license_id';
end;
$$;

create or replace function public.delete_expense(p_key text, p_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lic uuid := public._license_id(p_key);
begin
  delete from public.house_expenses where id = p_id and license_id = v_lic;
  return found;
end;
$$;

-- Esecuzione consentita solo per le funzioni pubbliche
revoke all on function
  public.verify_license(text),
  public.get_dashboard(text),
  public.upsert_tenant(text, jsonb),  public.delete_tenant(text, uuid),
  public.upsert_payment(text, jsonb), public.delete_payment(text, uuid),
  public.upsert_expense(text, jsonb), public.delete_expense(text, uuid)
from public;

grant execute on function
  public.verify_license(text),
  public.get_dashboard(text),
  public.upsert_tenant(text, jsonb),  public.delete_tenant(text, uuid),
  public.upsert_payment(text, jsonb), public.delete_payment(text, uuid),
  public.upsert_expense(text, jsonb), public.delete_expense(text, uuid)
to anon, authenticated;
