// Ripristina i dati dimostrativi della licenza DOMUS-DEMO.
// Usa le stesse funzioni RPC dell'app: può toccare SOLO i dati della licenza demo.
// La demo è in sola lettura per il pubblico, quindi lo script accede come admin.
//
// Uso: node scripts/update_demo_tenants.cjs
// Legge da .env (mai committato):
//   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (o VITE_SUPABASE_PUBLISHABLE_KEY)
//   DOMUS_ADMIN_EMAIL, DOMUS_ADMIN_PASSWORD  (account presente nella tabella admins)

const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

function loadEnv() {
  const envFile = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envFile)) return;
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

loadEnv();
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('❌ Mancano VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY nel file .env');
  process.exit(1);
}

const DEMO_KEY = 'DOMUS-DEMO';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, { p_key: DEMO_KEY, ...args });
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

const DEMO_TENANTS = [
  { name: 'Rosita', phone: '3401234567', email: 'rosita@email.it', room_id: 'room-1', monthly_rent: 350, notes: 'Camera A Singola' },
  { name: 'Nimra 1', phone: '3489876543', email: 'nimra1@email.it', room_id: 'room-2', monthly_rent: 350, notes: 'Camera B Singola' },
  { name: 'Dr Nimra 2', phone: '3334567890', email: 'dr.nimra2@email.it', room_id: 'room-3', monthly_rent: 350, notes: 'Camera C Singola' },
  { name: 'Barbara', phone: '3471122334', email: 'barbara@email.it', room_id: 'room-4', monthly_rent: 350, notes: 'Camera D Singola' },
  { name: 'Erum', phone: '3395566778', email: 'erum@email.it', room_id: 'room-5', monthly_rent: 300, notes: 'Camera E Doppia Condivisa (con Mahmoor)' },
  { name: 'Mahmoor', phone: '3312233445', email: 'mahmoor@email.it', room_id: 'room-5', monthly_rent: 300, notes: 'Camera E Doppia Condivisa (con Erum)' },
];

async function run() {
  const email = process.env.DOMUS_ADMIN_EMAIL;
  const password = process.env.DOMUS_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error('Mancano DOMUS_ADMIN_EMAIL / DOMUS_ADMIN_PASSWORD nel file .env (la demo è in sola lettura per il pubblico).');
  }
  const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
  if (authError) throw new Error(`Login admin fallito: ${authError.message}`);

  console.log(`🔄 Ripristino dati demo ${DEMO_KEY}...`);

  // 1. Svuota i dati demo esistenti
  const current = await call('get_dashboard', {});
  for (const p of current.payments) await call('delete_payment', { p_id: p.id });
  for (const e of current.expenses) await call('delete_expense', { p_id: e.id });
  for (const t of current.tenants) await call('delete_tenant', { p_id: t.id });
  console.log(`✅ Rimossi ${current.tenants.length} inquilini, ${current.payments.length} pagamenti, ${current.expenses.length} spese.`);

  // 2. Inquilini
  const tenants = [];
  for (const t of DEMO_TENANTS) {
    tenants.push(await call('upsert_tenant', {
      p_tenant: {
        ...t,
        deposit_amount: t.monthly_rent,
        start_date: '2026-09-01',
        end_date: '2027-07-31',
        is_active: true,
      },
    }));
  }
  console.log(`✅ Inseriti ${tenants.length} inquilini.`);
  const byName = Object.fromEntries(tenants.map((t) => [t.name, t]));

  // 3. Canoni: ottobre tutti saldati, novembre 4 su 6 (per mostrare i solleciti)
  const payment = (t, monthKey, monthLabel, date, method, notes) => ({
    tenant_id: t.id,
    tenant_name: t.name,
    room_id: t.room_id,
    month_key: monthKey,
    month_label: monthLabel,
    year: 2026,
    amount: t.monthly_rent,
    payment_date: date,
    payment_method: method,
    notes,
  });

  let count = 0;
  for (const [idx, t] of tenants.entries()) {
    const day = String(idx + 1).padStart(2, '0');
    await call('upsert_payment', {
      p_payment: payment(t, '2026-10', 'Ottobre 2026', `2026-10-${day}`,
        idx === 5 ? 'contanti' : 'bonifico', idx === 5 ? 'Consegnati a mano' : `Bonifico CRO: 9481${idx}27`),
    });
    count++;
  }
  for (const [idx, name] of ['Rosita', 'Nimra 1', 'Dr Nimra 2', 'Erum'].entries()) {
    const day = String(idx + 2).padStart(2, '0');
    await call('upsert_payment', {
      p_payment: payment(byName[name], '2026-11', 'Novembre 2026', `2026-11-${day}`,
        'bonifico', `Bonifico ricevuto in data ${day}/11/2026`),
    });
    count++;
  }
  console.log(`✅ Inseriti ${count} canoni.`);

  // 4. Bollette e spese
  const splitsLuce = tenants.map((t, idx) => ({
    tenant_id: t.id, tenant_name: t.name, amount: 20, is_paid: idx < 4, ...(idx < 4 ? { paid_date: '2026-10-04' } : {}),
  }));
  const splitsFibra = tenants.map((t) => ({
    tenant_id: t.id, tenant_name: t.name, amount: 5, is_paid: true, paid_date: '2026-10-22',
  }));

  const bills = [
    { category: 'luce', title: 'Bolletta Energia Elettrica Enel Bimestre Ago-Set', amount: 120, date: '2026-10-01',
      notes: 'Bolletta consumi condizionatori estate. Divisa tra i 6 ragazzi.', splits: splitsLuce },
    { category: 'internet', title: 'Fibra Ottica Wi-Fi Fastweb 1Gbps - Ottobre', amount: 30, date: '2026-10-20',
      notes: 'Abbonamento mensile linea internet casa fibra veloce.', splits: splitsFibra },
    { category: 'condominio', title: 'Spese Ordinarie Condominio III Trimestre', amount: 150, date: '2026-09-15',
      notes: 'Quota ordinaria pulizia scale e ascensore a carico della proprietà.', splits: [] },
    { category: 'manutenzione', title: 'Revisione Biennale Caldaia a Gas e Bollino', amount: 110, date: '2026-09-10',
      notes: 'Tecnico manutentore certificato con rilascio libretto d impianto.', splits: [] },
  ];
  for (const b of bills) await call('upsert_expense', { p_expense: b });
  console.log(`✅ Inserite ${bills.length} spese.`);

  console.log('\n🎉 Dati demo ripristinati.');
  await supabase.auth.signOut();
}

run().catch((e) => {
  console.error('❌', e.message);
  process.exit(1);
});
