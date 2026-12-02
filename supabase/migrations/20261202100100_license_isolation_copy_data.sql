-- =====================================================================
-- DomusRent - Copia dei dati dalle vecchie tabelle (bookings/expenses)
-- alle nuove tabelle isolate per licenza.
--
-- Idempotente (on conflict do nothing) e NON modifica le tabelle vecchie.
-- Gli id vengono preservati, così le cache locali restano coerenti.
-- =====================================================================

-- 1. Licenze (oggi salvate in expenses con category = 'system_license')
insert into public.licenses (id, license_key, client_name, property_name, rooms_count, custom_rooms, is_active, expires_at, contact_phone, notes, created_at)
select
  e.id,
  upper(trim(m->>'license_key')),
  coalesce(nullif(m->>'client_name', ''), e.title),
  coalesce(m->>'property_name', ''),
  coalesce(nullif(m->>'rooms_count', '')::integer, 2),
  case when jsonb_typeof(m->'custom_rooms') = 'array' then m->'custom_rooms' end,
  coalesce((m->>'is_active')::boolean, true),
  nullif(m->>'expires_at', '')::date,
  coalesce(m->>'contact_phone', ''),
  coalesce(m->>'notes', ''),
  e.created_at
from public.expenses e
cross join lateral (select e.notes::jsonb as m) x
where e.category = 'system_license'
on conflict do nothing;

-- 2. Inquilini (bookings.platform = chiave licenza)
insert into public.tenants (id, license_id, name, phone, email, room_id, monthly_rent, deposit_amount, start_date, end_date, is_active, notes, created_at)
select
  b.id, l.id, b.guest_name, coalesce(b.guest_phone, ''), coalesce(b.guest_email, ''),
  coalesce(b.room_id, 'room-1'), coalesce(b.total_price, 0), coalesce(b.deposit_paid, 0),
  b.check_in, b.check_out, b.booking_status = 'confirmed', coalesce(b.notes, ''), b.created_at
from public.bookings b
join public.licenses l on l.license_key = upper(trim(b.platform))
on conflict do nothing;

-- 3. Pagamenti (expenses con category = 'canone_affitto', metadati JSON in notes)
insert into public.payments (id, license_id, tenant_id, tenant_name, room_id, month_key, month_label, year, amount, payment_date, payment_method, notes, created_at)
select
  e.id, l.id,
  (select t.id from public.tenants t where t.id = public._try_uuid(m->>'tenant_id') and t.license_id = l.id),
  coalesce(m->>'tenant_name', ''), coalesce(m->>'room_id', ''),
  m->>'month_key', coalesce(m->>'month_label', ''),
  coalesce(nullif(m->>'year', '')::integer, extract(year from e.date)::integer),
  e.amount, e.date,
  case when m->>'payment_method' in ('bonifico','contanti','altro') then m->>'payment_method' else 'altro' end,
  coalesce(m->>'notes', ''), e.created_at
from public.expenses e
cross join lateral (select e.notes::jsonb as m) x
join public.licenses l on l.license_key = upper(trim(m->>'license_key'))
where e.category = 'canone_affitto' and e.notes like '{%'
on conflict do nothing;

-- 4. Spese casa (tutte le altre categorie)
insert into public.house_expenses (id, license_id, title, category, amount, date, notes, splits, created_at)
select
  e.id, l.id, e.title,
  case when e.category in ('luce','gas','internet','condominio','tari','manutenzione','altro') then e.category else 'altro' end,
  e.amount, e.date,
  coalesce(m->>'text', ''),
  case when jsonb_typeof(m->'splits') = 'array' then m->'splits' else '[]'::jsonb end,
  e.created_at
from public.expenses e
cross join lateral (select e.notes::jsonb as m) x
join public.licenses l on l.license_key = upper(trim(m->>'license_key'))
where e.category not in ('canone_affitto', 'system_license') and e.notes like '{%'
on conflict do nothing;
