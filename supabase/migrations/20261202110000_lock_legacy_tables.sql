-- =====================================================================
-- DomusRent - Chiusura delle vecchie tabelle bookings / expenses
--
-- L'app usa ormai solo le tabelle isolate per licenza tramite RPC.
-- Le vecchie tabelle restano come copia di sicurezza ma non sono più
-- raggiungibili con la chiave pubblica né da utenti autenticati.
--
-- Per annullare (sconsigliato):
--   grant select, insert, update, delete on public.bookings, public.expenses to anon, authenticated;
--   e ricreare le policy rimosse qui sotto.
-- =====================================================================

drop policy if exists "Demo pubblica bookings" on public.bookings;
drop policy if exists "Demo pubblica expenses" on public.expenses;
drop policy if exists "Proprietario isolamento bookings" on public.bookings;
drop policy if exists "Proprietario isolamento expenses" on public.expenses;

revoke all on public.bookings, public.expenses from anon, authenticated;

alter table public.bookings enable row level security;
alter table public.expenses enable row level security;

comment on table public.bookings is 'LEGACY: sostituita da public.tenants. Accesso chiuso il 2026-12-02, conservata come backup.';
comment on table public.expenses is 'LEGACY: sostituita da public.payments, public.house_expenses e public.licenses. Accesso chiuso il 2026-12-02, conservata come backup.';
