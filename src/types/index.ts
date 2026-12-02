export type RoomId = string;

export interface Room {
  id: RoomId;
  name: string;
  defaultRent: number; // canone indicativo base a studente
  color: string;
  accentHex: string;
}

export interface Tenant {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  room_id: RoomId;
  monthly_rent: number; // canone individuale al mese a persona (€)
  deposit_amount: number; // cauzione individuale versata (€)
  start_date: string; // inizio permanenza (YYYY-MM-DD)
  end_date: string; // fine prevista (YYYY-MM-DD)
  is_active: boolean; // true = abita attualmente; false = ex-inquilino archiviato
  notes?: string; // facoltà, genitore, note personali
  created_at?: string;
}

export interface Payment {
  id: string;
  tenant_id: string;
  tenant_name: string;
  room_id: RoomId;
  month_key: string; // "2026-10"
  month_label: string; // "Ottobre 2026"
  year: number; // 2026
  amount: number; // importo pagato dal singolo studente (€)
  payment_date: string; // data effettivo incasso (YYYY-MM-DD)
  payment_method: 'bonifico' | 'contanti' | 'altro';
  notes?: string;
  created_at?: string;
}

export interface ExpenseSplit {
  tenant_id: string;
  tenant_name: string;
  amount: number; // quota da pagare a testa (€)
  is_paid: boolean; // se lo studente ha rimborsato/pagato
  paid_date?: string; // data effettivo incasso quota (YYYY-MM-DD)
  notes?: string;
}

export interface HouseExpense {
  id: string;
  title: string;
  category: 'luce' | 'gas' | 'internet' | 'condominio' | 'tari' | 'manutenzione' | 'altro';
  amount: number;
  date: string; // YYYY-MM-DD
  notes?: string;
  splits?: ExpenseSplit[]; // ripartizione sui ragazzi
  created_at?: string;
}

export interface AppLicense {
  id: string;
  license_key: string; // es. "DOMUS-ROSSI", "CLIENTE-A", "DEMO"
  client_name: string; // es. "Mario Rossi"
  property_name?: string; // es. "Appartamento Via Roma"
  rooms_count?: number; // numero di camere (es. 1, 2, 3, 4, 5...)
  custom_rooms?: Room[]; // opzionale lista stanze personalizzate
  is_active: boolean; // true = ATTIVO, false = BLOCCATO (Kill Switch)
  is_read_only?: boolean; // true = consultabile ma non modificabile (es. demo pubblica)
  expires_at?: string | null; // YYYY-MM-DD
  contact_phone?: string;
  notes?: string;
  created_at?: string;
}

