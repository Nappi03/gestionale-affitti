import { useState, type FC } from 'react';
import { 
  CheckCircle2, 
  Clock, 
  ChevronLeft, 
  ChevronRight, 
  PlusCircle, 
  MessageSquare,
  Users,
  Search,
  Filter,
  Phone,
  BedDouble,
  UserPlus
} from 'lucide-react';
import type { Tenant, Payment, Room } from '../types';
import { whatsappUrl } from '../utils/phoneUtils';
import { formatDate } from '../utils/dateUtils';
import { tenantsForMonth, tenantMonth, isRentDue, formatEuro } from '../utils/rentStatus';

interface CurrentPaymentsViewProps {
  rooms: Room[];
  tenants: Tenant[];
  payments: Payment[];
  onOpenRecordPayment: (tenant: Tenant, monthKey: string, monthLabel: string) => void;
  onDeletePayment: (paymentId: string) => void;
  onOpenNewTenantModal?: () => void;
}

export const CurrentPaymentsView: FC<CurrentPaymentsViewProps> = ({
  rooms,
  tenants,
  payments,
  onOpenRecordPayment,
  onDeletePayment,
  onOpenNewTenantModal,
}) => {
  // Current month tracker
  const today = new Date();
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [currentMonthIndex, setCurrentMonthIndex] = useState(today.getMonth()); // 0-11
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const monthNames = [
    'Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno',
    'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'
  ];

  const monthKey = `${currentYear}-${String(currentMonthIndex + 1).padStart(2, '0')}`;
  const monthLabel = `${monthNames[currentMonthIndex]} ${currentYear}`;

  const prevMonth = () => {
    if (currentMonthIndex === 0) {
      setCurrentMonthIndex(11);
      setCurrentYear(currentYear - 1);
    } else {
      setCurrentMonthIndex(currentMonthIndex - 1);
    }
  };

  const nextMonth = () => {
    if (currentMonthIndex === 11) {
      setCurrentMonthIndex(0);
      setCurrentYear(currentYear + 1);
    } else {
      setCurrentMonthIndex(currentMonthIndex + 1);
    }
  };

  const goToToday = () => {
    const now = new Date();
    setCurrentYear(now.getFullYear());
    setCurrentMonthIndex(now.getMonth());
  };

  // Active tenants (persone)
  const activeTenants = tenants.filter(t => t.is_active);

  // Inquilini del mese selezionato: chi era in casa in quel periodo (anche se oggi archiviato)
  // e chiunque abbia comunque pagato qualcosa per quel mese.
  const monthRows = tenantsForMonth(tenants, monthKey, payments);

  // KPI del mese: atteso = canoni dovuti, incassato = somma dei pagamenti (anche acconti)
  const expectedTotal = monthRows.reduce((sum, r) => sum + r.expected, 0);
  const collectedTotal = monthRows.reduce((sum, r) => sum + r.paid, 0);
  const pendingTotal = monthRows.reduce((sum, r) => sum + r.remaining, 0);

  const paidTenantsThisMonth = monthRows.filter(r => r.status === 'paid');
  const pendingTenantsThisMonth = monthRows.filter(r => r.status !== 'paid');

  // Filtered tenants list
  const displayedTenants = monthRows.filter(row => {
    const t = row.tenant;
    const isPaid = row.status === 'paid';

    if (filterStatus === 'pending' && isPaid) return false;
    if (filterStatus === 'paid' && !isPaid) return false;
    if (filterStatus !== 'all' && filterStatus !== 'pending' && filterStatus !== 'paid') {
      if (t.room_id !== filterStatus) return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = t.name.toLowerCase().includes(q);
      const matchPhone = (t.phone || '').toLowerCase().includes(q);
      const matchNotes = (t.notes || '').toLowerCase().includes(q);
      if (!matchName && !matchPhone && !matchNotes) return false;
    }

    return true;
  });

  // Recent 5 months overview
  const recentMonths = [-2, -1, 0, 1, 2].map(offset => {
    const d = new Date(currentYear, currentMonthIndex + offset, 1);
    const y = d.getFullYear();
    const m = d.getMonth();
    const k = `${y}-${String(m + 1).padStart(2, '0')}`;
    const lbl = `${monthNames[m]} ${y}`;
    return { key: k, label: lbl, short: `${monthNames[m].slice(0, 3)} ${y}` };
  });

  // Righe della tabella: chi era in casa o ha pagato in almeno uno dei mesi mostrati
  const matrixTenants = tenants.filter(t =>
    recentMonths.some(m => isRentDue(t, m.key, payments) || payments.some(p => p.tenant_id === t.id && p.month_key === m.key))
  );

  // Helper for initials
  const getInitials = (name: string) => {
    const parts = name.trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return (name.slice(0, 2) || 'ST').toUpperCase();
  };

  return (
    <div>
      {/* Top Month Selector and Financial Summary */}
      <div className="glass-card month-overview-card">
        <div className="month-card-header">
          {/* Month Selector Buttons */}
          <div className="month-selector-group">
            <button id="btn-month-prev" className="btn btn-secondary btn-icon" onClick={prevMonth} title="Mese Precedente">
              <ChevronLeft size={20} />
            </button>

            <div className="month-title-wrapper">
              <span className="month-subtitle">Mese di Controllo Canoni</span>
              <h2 className="month-title-text">{monthLabel}</h2>
            </div>

            <button id="btn-month-next" className="btn btn-secondary btn-icon" onClick={nextMonth} title="Mese Successivo">
              <ChevronRight size={20} />
            </button>

            <button className="btn btn-secondary btn-sm btn-month-today" onClick={goToToday}>
              Oggi
            </button>
          </div>

          {/* Per-Person KPI Grid */}
          <div className="month-kpis-grid">
            {/* Studenti Totali */}
            <div className="month-kpi-item">
              <span className="kpi-label">Studenti</span>
              <strong className="kpi-val">{monthRows.length} ragazzi</strong>
            </div>

            {/* Quanti hanno pagato */}
            <div className={`month-kpi-item ${pendingTenantsThisMonth.length === 0 && monthRows.length > 0 ? 'kpi-success' : 'kpi-brand'}`}>
              <span className="kpi-label">Saldati</span>
              <strong className="kpi-val">
                {paidTenantsThisMonth.length} / {monthRows.length}
              </strong>
            </div>

            {/* Totale Canoni Attesi */}
            <div className="month-kpi-item">
              <span className="kpi-label">Totale Atteso</span>
              <strong className="kpi-val">€{formatEuro(expectedTotal)}</strong>
            </div>

            {/* Incassato */}
            <div className="month-kpi-item kpi-success">
              <span className="kpi-label">Incassato</span>
              <strong className="kpi-val text-success">€{formatEuro(collectedTotal)}</strong>
            </div>

            {/* Da Incassare */}
            <div className={`month-kpi-item kpi-full-width ${pendingTotal > 0 ? 'kpi-danger' : 'kpi-success-subtle'}`}>
              <span className="kpi-label">
                {pendingTotal > 0 ? 'Da Incassare' : 'Tutto Saldato ✓'}
              </span>
              <strong className={`kpi-val ${pendingTotal > 0 ? 'text-danger' : 'text-success'}`}>
                €{formatEuro(pendingTotal)}
              </strong>
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="glass-card filter-toolbar-card">
        <div className="filter-toolbar-inner">
          {/* Quick Filters */}
          <div className="filter-chips-scroll">
            <span className="filter-label-chip">
              <Filter size={13} />
            </span>

            <button
              className={`btn btn-sm ${filterStatus === 'all' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setFilterStatus('all')}
            >
              Tutti ({monthRows.length})
            </button>

            <button
              className={`btn btn-sm ${filterStatus === 'pending' ? 'btn-danger' : 'btn-secondary'}`}
              style={filterStatus === 'pending' ? { background: '#f43f5e', color: '#ffffff' } : {}}
              onClick={() => setFilterStatus('pending')}
            >
              Da Pagare ({pendingTenantsThisMonth.length})
            </button>

            <button
              className={`btn btn-sm ${filterStatus === 'paid' ? 'btn-success' : 'btn-secondary'}`}
              onClick={() => setFilterStatus('paid')}
            >
              Saldati ({paidTenantsThisMonth.length})
            </button>

            {rooms.map((r) => {
              const isSelected = filterStatus === r.id;
              return (
                <button
                  key={r.id}
                  className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-secondary'}`}
                  style={isSelected ? { background: r.accentHex, borderColor: r.accentHex, color: '#ffffff' } : {}}
                  onClick={() => setFilterStatus(r.id)}
                >
                  {r.name}
                </button>
              );
            })}
          </div>

          {/* Search Box */}
          <div className="filter-search-box">
            <Search size={14} className="search-icon" />
            <input
              type="text"
              className="form-input search-input"
              placeholder="Cerca studente..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Per-Person Cards Grid */}
      <div style={{ marginBottom: 28 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <h3 style={{ fontSize: '1.2rem', color: '#ffffff', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={20} color="var(--accent-primary)" />
            <span>Situazione Studenti per {monthLabel}</span>
          </h3>
          <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            Mostrando {displayedTenants.length} di {monthRows.length} studenti
          </span>
        </div>

        {activeTenants.length === 0 ? (
          <div className="glass-card" style={{ padding: 48, textAlign: 'center' }}>
            <div style={{ 
              width: 56, 
              height: 56, 
              borderRadius: '50%', 
              background: 'rgba(99, 102, 241, 0.1)', 
              color: '#818cf8', 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center',
              margin: '0 auto 16px auto'
            }}>
              <BedDouble size={28} />
            </div>
            <h4 style={{ fontSize: '1.15rem', color: '#ffffff', marginBottom: 6 }}>
              Nessuno studente ancora registrato
            </h4>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.86rem', maxWidth: 460, margin: '0 auto 20px auto' }}>
              Aggiungi i ragazzi che abitano nelle tue camere per tenere sotto controllo chi ha pagato mese per mese.
            </p>
            {onOpenNewTenantModal && (
              <button className="btn btn-primary" onClick={onOpenNewTenantModal}>
                <UserPlus size={16} />
                <span>+ Aggiungi il Primo Studente</span>
              </button>
            )}
          </div>
        ) : displayedTenants.length === 0 ? (
          <div className="glass-card" style={{ padding: 36, textAlign: 'center', color: 'var(--text-muted)' }}>
            {monthRows.length === 0
              ? `Nessuno studente in casa a ${monthLabel} secondo le date di permanenza.`
              : 'Nessuno studente corrisponde ai filtri selezionati.'}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(360px, 100%), 1fr))', gap: 20 }}>
            {displayedTenants.map((row) => {
              const tenant = row.tenant;
              const isPaid = row.status === 'paid';
              const isPartial = row.status === 'partial';
              const lastPayment = row.payments[row.payments.length - 1];
              const statusColor = isPaid ? '#10b981' : isPartial ? '#f59e0b' : '#f43f5e';
              const room = rooms.find(r => r.id === tenant.room_id);

              return (
                <div
                  key={tenant.id}
                  className="glass-card"
                  style={{
                    padding: 24,
                    borderLeft: `5px solid ${statusColor}`,
                    background: `linear-gradient(145deg, ${statusColor}0d 0%, var(--bg-card) 60%)`,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    {/* Header: Student Name + Room Badge + Paid/Pending Badge */}
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        {/* Avatar */}
                        <div style={{
                          width: 44,
                          height: 44,
                          borderRadius: '50%',
                          background: `${room?.accentHex || '#6366f1'}25`,
                          border: `1.5px solid ${room?.accentHex || '#6366f1'}50`,
                          color: room?.accentHex || '#a5b4fc',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700,
                          fontSize: '0.95rem'
                        }}>
                          {getInitials(tenant.name)}
                        </div>

                        <div>
                          <h4 style={{ fontSize: '1.25rem', color: '#ffffff', lineHeight: 1.2 }}>
                            {tenant.name}
                          </h4>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                            <span 
                              className="badge" 
                              style={{ 
                                background: `${room?.accentHex || '#6366f1'}20`, 
                                color: room?.accentHex || '#a5b4fc', 
                                border: `1px solid ${room?.accentHex || '#6366f1'}40`,
                                fontSize: '0.76rem', 
                                padding: '3px 10px' 
                              }}
                            >
                              {room ? room.name : 'Camera'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Payment Status Pill */}
                      <div>
                        {isPaid ? (
                          <div className="badge badge-paid" style={{ padding: '6px 12px', fontSize: '0.8rem' }}>
                            <CheckCircle2 size={15} />
                            <span>PAGATO</span>
                          </div>
                        ) : isPartial ? (
                          <div className="badge" style={{ padding: '6px 12px', fontSize: '0.8rem', background: 'rgba(245, 158, 11, 0.15)', color: '#fbbf24', border: '1px solid rgba(245, 158, 11, 0.4)' }}>
                            <Clock size={15} />
                            <span>ACCONTO</span>
                          </div>
                        ) : (
                          <div className="badge badge-pending" style={{ padding: '6px 12px', fontSize: '0.8rem' }}>
                            <Clock size={15} />
                            <span>DA PAGARE</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Financial & Status Box for this student */}
                    <div style={{
                      background: 'rgba(9, 14, 26, 0.55)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      padding: 14,
                      marginBottom: 16
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>Canone Mensile Individuale:</span>
                        <strong style={{ fontSize: '1.1rem', color: '#ffffff' }}>€{tenant.monthly_rent}</strong>
                      </div>

                      {row.payments.map((p) => (
                        <div
                          key={p.id}
                          style={{
                            marginTop: 8,
                            paddingTop: 8,
                            borderTop: '1px solid var(--border-subtle)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            fontSize: '0.8rem'
                          }}
                        >
                          <span style={{ color: '#34d399', display: 'flex', alignItems: 'center', gap: 4 }}>
                            ✓ Ricevuto il {formatDate(p.payment_date)} ({p.payment_method})
                          </span>
                          <strong style={{ color: '#ffffff' }}>€{formatEuro(Number(p.amount))}</strong>
                        </div>
                      ))}

                      {!isPaid && row.expected > 0 && (
                        <div style={{
                          marginTop: 8,
                          paddingTop: 8,
                          borderTop: '1px solid var(--border-subtle)',
                          color: isPartial ? '#fbbf24' : '#fb7185',
                          fontSize: '0.8rem'
                        }}>
                          {isPartial
                            ? `Mancano €${formatEuro(row.remaining)} per saldare ${monthLabel}`
                            : `✕ In attesa del pagamento per ${monthLabel}`}
                        </div>
                      )}
                    </div>

                    {/* Quick Contacts */}
                    {tenant.phone && (
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Phone size={13} color="var(--text-muted)" />
                        <a href={`tel:${tenant.phone}`} style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}>
                          {tenant.phone}
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Action Buttons for this student */}
                  <div className="student-card-actions" style={{ display: 'flex', gap: 10 }}>
                    {!isPaid && (
                      <button
                        className="btn btn-success"
                        style={{ flex: 1.5 }}
                        onClick={() => onOpenRecordPayment(tenant, monthKey, monthLabel)}
                      >
                        <PlusCircle size={15} />
                        <span>Registra Incasso (€{formatEuro(row.remaining)})</span>
                      </button>
                    )}
                    {lastPayment && (
                      <button
                        className="btn btn-secondary btn-sm"
                        style={{ flex: 1 }}
                        onClick={() => {
                          if (window.confirm(`Vuoi annullare il pagamento di €${formatEuro(Number(lastPayment.amount))} del ${formatDate(lastPayment.payment_date)} di ${tenant.name} per ${monthLabel}?`)) {
                            onDeletePayment(lastPayment.id);
                          }
                        }}
                      >
                        {row.payments.length > 1 ? 'Annulla Ultimo' : 'Annulla Pagamento'}
                      </button>
                    )}

                    {tenant.phone && (
                      <a
                        href={whatsappUrl(
                          tenant.phone,
                          isPaid 
                            ? `Ciao ${tenant.name.split(' ')[0]}, ti confermo che ho ricevuto regolarmente l'affitto di ${monthLabel} (€${formatEuro(row.paid)}). Grazie mille!`
                            : isPartial
                              ? `Ciao ${tenant.name.split(' ')[0]}, ho ricevuto €${formatEuro(row.paid)} per l'affitto di ${monthLabel}: mancano €${formatEuro(row.remaining)}. Fammi sapere appena effettui il bonifico, grazie!`
                              : `Ciao ${tenant.name.split(' ')[0]}, ti ricordo il pagamento dell'affitto di ${monthLabel} pari a €${formatEuro(row.remaining)}. Fammi sapere appena effettui il bonifico, grazie!`
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-secondary btn-sm"
                        style={{ color: '#25D366' }}
                        title="Invia messaggio WhatsApp"
                      >
                        <MessageSquare size={15} />
                        <span>WhatsApp</span>
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Multi-Month Status Matrix: PER PERSONA */}
      {matrixTenants.length > 0 && (
        <div className="glass-card" style={{ padding: 22 }}>
          <h4 style={{ fontSize: '1rem', color: '#ffffff', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>Storico Mensilità Rapido per Ogni Studente</span>
          </h4>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-medium)', color: 'var(--text-muted)', fontSize: '0.74rem', textTransform: 'uppercase' }}>
                  <th style={{ padding: '10px 14px' }}>Studente / Ragazzo</th>
                  <th style={{ padding: '10px 14px' }}>Camera</th>
                  <th style={{ padding: '10px 14px' }}>Canone</th>
                  {recentMonths.map(m => (
                    <th key={m.key} style={{ padding: '10px 12px', textAlign: 'center', color: m.key === monthKey ? '#a5b4fc' : 'var(--text-muted)' }}>
                      {m.short}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixTenants.map(tenant => (
                  <tr key={tenant.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: '12px 14px', fontWeight: 600, color: '#ffffff' }}>
                      {tenant.name}
                    </td>
                    <td style={{ padding: '12px 14px' }}>
                      {(() => {
                        const rObj = rooms.find(r => r.id === tenant.room_id);
                        return (
                          <span 
                            className="badge" 
                            style={{ 
                              background: `${rObj?.accentHex || '#6366f1'}20`, 
                              color: rObj?.accentHex || '#a5b4fc', 
                              border: `1px solid ${rObj?.accentHex || '#6366f1'}40`,
                              fontSize: '0.72rem' 
                            }}
                          >
                            {rObj ? rObj.name : 'Camera'}
                          </span>
                        );
                      })()}
                    </td>
                    <td style={{ padding: '12px 14px', color: 'var(--text-secondary)' }}>
                      €{tenant.monthly_rent}
                    </td>
                    {recentMonths.map(m => {
                      const cell = tenantMonth(tenant, m.key, payments);
                      const isCurrent = m.key === monthKey;

                      return (
                        <td 
                          key={m.key} 
                          style={{ 
                            padding: '10px 12px', 
                            textAlign: 'center',
                            background: isCurrent ? 'rgba(99, 102, 241, 0.05)' : undefined 
                          }}
                        >
                          {cell.status === 'paid' ? (
                            <span
                              style={{
                                color: '#10b981',
                                fontWeight: 600,
                                fontSize: '0.76rem',
                                background: 'rgba(16, 185, 129, 0.1)',
                                padding: '4px 8px',
                                borderRadius: 4,
                                display: 'inline-block'
                              }}
                              title={`Pagato €${formatEuro(cell.paid)}`}
                            >
                              ✓ Pagato
                            </span>
                          ) : !cell.isDue && cell.payments.length === 0 ? (
                            <span style={{ color: 'var(--text-muted)' }} title="Non in casa in questo mese">—</span>
                          ) : cell.status === 'partial' ? (
                            <button
                              className="btn btn-secondary btn-sm"
                              style={{ fontSize: '0.72rem', padding: '3px 7px', color: '#fbbf24', borderColor: 'rgba(245, 158, 11, 0.35)' }}
                              onClick={() => onOpenRecordPayment(tenant, m.key, m.label)}
                              title={`Acconto €${formatEuro(cell.paid)}: mancano €${formatEuro(cell.remaining)}`}
                            >
                              ◐ €{formatEuro(cell.paid)}
                            </button>
                          ) : (
                            <button
                              className="btn btn-secondary btn-sm"
                              style={{ 
                                fontSize: '0.72rem', 
                                padding: '3px 7px',
                                color: '#fb7185',
                                borderColor: 'rgba(244, 63, 94, 0.3)'
                              }}
                              onClick={() => onOpenRecordPayment(tenant, m.key, m.label)}
                              title={`Clicca per registrare il pagamento di ${m.label}`}
                            >
                              ✕ Incassa
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
