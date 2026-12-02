-- =====================================================================
-- DomusRent - Licenze in sola lettura (es. DOMUS-DEMO pubblica)
--
-- Un trigger su tenants / payments / house_expenses blocca qualsiasi
-- scrittura sulle righe di una licenza con is_read_only = true, a meno
-- che la richiesta arrivi da un amministratore autenticato.
-- Così la demo resta consultabile da tutti ma modificabile solo dall'admin
-- (es. con scripts/update_demo_tenants.cjs).
-- =====================================================================

alter table public.licenses add column if not exists is_read_only boolean not null default false;

update public.licenses set is_read_only = true where license_key = 'DOMUS-DEMO';

create or replace function public._enforce_license_writable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_license uuid := case when tg_op = 'DELETE' then old.license_id else new.license_id end;
  v_read_only boolean;
begin
  if public.is_admin() then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  select l.is_read_only into v_read_only from public.licenses l where l.id = v_license;
  -- anche lo spostamento di una riga verso un'altra licenza va controllato
  if not coalesce(v_read_only, false) and tg_op = 'UPDATE' and old.license_id <> new.license_id then
    select l.is_read_only into v_read_only from public.licenses l where l.id = old.license_id;
  end if;

  if coalesce(v_read_only, false) then
    raise exception 'LICENSE_READ_ONLY' using errcode = '42501';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function public._enforce_license_writable() from public, anon, authenticated;

drop trigger if exists enforce_license_writable on public.tenants;
create trigger enforce_license_writable
  before insert or update or delete on public.tenants
  for each row execute function public._enforce_license_writable();

drop trigger if exists enforce_license_writable on public.payments;
create trigger enforce_license_writable
  before insert or update or delete on public.payments
  for each row execute function public._enforce_license_writable();

drop trigger if exists enforce_license_writable on public.house_expenses;
create trigger enforce_license_writable
  before insert or update or delete on public.house_expenses
  for each row execute function public._enforce_license_writable();

-- verify_license espone il flag all'app, che mostra l'avviso "demo"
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
      'is_read_only', l.is_read_only,
      'expires_at', l.expires_at
    )
  );
end;
$$;
