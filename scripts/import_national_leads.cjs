const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUTREACH_DIR = path.join(__dirname, '..', 'whatsapp_outreach');
const XLSX_FILE = path.join(OUTREACH_DIR, 'affittacamere_italia_idealista.xlsx');
const UNPACKED_DIR = path.join(OUTREACH_DIR, 'xlsx_unpacked');
const XML_SHEET1 = path.join(UNPACKED_DIR, 'xl', 'worksheets', 'sheet1.xml');
const LEADS_FILE = path.join(OUTREACH_DIR, 'leads.json');
const PROGRESS_FILE = path.join(OUTREACH_DIR, 'progress.json');
const CSV_FILE = path.join(OUTREACH_DIR, 'scraping_italia.csv');

// Pulizia e standardizzazione del numero di telefono
function cleanPhone(rawPhone) {
  if (!rawPhone) return '';
  const trimmed = rawPhone.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('solo chat') ||
    lower.includes('non disponibile') ||
    lower.includes('non richiesto') ||
    lower.includes('n/d')
  ) {
    return '';
  }

  // Estrai solo cifre
  let digits = trimmed.replace(/\D/g, '');

  // I numeri fissi italiani iniziano con 0 (es. 02 Milano, 06 Roma, 081 Napoli, 055 Firenze, ecc.) -> non supportano WhatsApp
  if (digits.startsWith('0')) {
    return '';
  }

  // Se è un cellulare italiano a 10 cifre (es. 3471234567) -> aggiungi prefisso 39
  if (digits.startsWith('3') && digits.length === 10) {
    return `39${digits}`;
  }

  // Se ha già prefisso internazionale 39 e almeno 11 cifre
  if (digits.startsWith('39') && digits.length >= 11) {
    return digits;
  }

  // Se ha un prefisso internazionale estero (+...) ed è abbastanza lungo
  if (trimmed.startsWith('+') && digits.length >= 9) {
    return digits;
  }

  return '';
}

// Estrazione città e zona dalla colonna "Città / Zona / Indirizzo"
function extractCityAndZone(rawLocation) {
  if (!rawLocation) return { city: 'Italia', zone: '' };
  const parts = rawLocation.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) return { city: 'Italia', zone: '' };

  const city = parts[parts.length - 1];
  let zone = '';
  if (parts.length >= 2) {
    zone = parts[parts.length - 2];
    // Se la parte precedente è un numero civico o un indirizzo troppo specifico
    if (/^\d+/.test(zone) && parts.length >= 3) {
      zone = parts[parts.length - 3];
    }
  } else {
    zone = city;
  }
  return { city, zone };
}

// Assicura che i file XLSX siano estratti
function ensureUnpacked() {
  if (fs.existsSync(XML_SHEET1)) {
    return;
  }
  if (!fs.existsSync(XLSX_FILE)) {
    throw new Error(`File Excel non trovato in ${XLSX_FILE}`);
  }

  console.log('📦 Estrazione archivio Excel in corso...');
  const tempZip = path.join(OUTREACH_DIR, 'temp_unzip.zip');
  fs.copyFileSync(XLSX_FILE, tempZip);
  try {
    execSync(`powershell -NoProfile -Command "Expand-Archive -Path '${tempZip}' -DestinationPath '${UNPACKED_DIR}' -Force"`, {
      stdio: 'inherit'
    });
  } finally {
    if (fs.existsSync(tempZip)) {
      fs.unlinkSync(tempZip);
    }
  }
}

// Decodifica entità XML basilari
function decodeXml(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function parseXMLRows() {
  const xml = fs.readFileSync(XML_SHEET1, 'utf8');
  const rows = [];
  const rowRegex = /<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g;
  let match;

  while ((match = rowRegex.exec(xml)) !== null) {
    const rowNum = parseInt(match[1], 10);
    const cellRegex = /<c r="([A-Z]+)\d+"[^>]*>(?:<is><t>([\s\S]*?)<\/t><\/is>|<v>([\s\S]*?)<\/v>)?<\/c>/g;
    const cells = {};
    let cellMatch;
    while ((cellMatch = cellRegex.exec(match[2])) !== null) {
      const col = cellMatch[1];
      const val = cellMatch[2] !== undefined ? cellMatch[2] : (cellMatch[3] !== undefined ? cellMatch[3] : '');
      cells[col] = decodeXml(val.trim());
    }
    rows.push({ rowNum, cells });
  }
  return rows;
}

function run() {
  console.log('==================================================================');
  console.log('   IMPORTAZIONE NAZIONALE LEAD WHATSAPP - TUTTA ITALIA');
  console.log('==================================================================\n');

  ensureUnpacked();

  const allRows = parseXMLRows();
  console.log(`📄 Righe totali lette dal foglio di calcolo: ${allRows.length}`);

  // Intestazione
  const dataRows = allRows.filter(r => r.rowNum > 1);

  // Scrivi/aggiorna scraping_italia.csv completo
  const csvLines = [
    'Data Rilevamento,Prezzo,Città / Zona / Indirizzo,Telefono,Inserzionista,Titolo Annuncio,Link Annuncio'
  ];
  for (const r of dataRows) {
    const d = (r.cells.A || '').replace(/"/g, '""');
    const p = (r.cells.B || '').replace(/"/g, '""');
    const l = (r.cells.C || '').replace(/"/g, '""');
    const t = (r.cells.D || '').replace(/"/g, '""');
    const i = (r.cells.E || '').replace(/"/g, '""');
    const title = (r.cells.F || '').replace(/"/g, '""');
    const link = (r.cells.G || '').replace(/"/g, '""');
    csvLines.push(`"${d}","${p}","${l}","${t}","${i}","${title}","${link}"`);
  }
  fs.writeFileSync(CSV_FILE, csvLines.join('\n'), 'utf8');
  console.log(`💾 File CSV completo salvato: ${CSV_FILE} (${csvLines.length} righe)`);

  // Carica progress.json per escludere RIGIDAMENTE chi è già stato contattato
  const progress = fs.existsSync(PROGRESS_FILE)
    ? JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8'))
    : { sent: {}, failed: {}, skipped: {} };

  const alreadyContacted = new Set([
    ...Object.keys(progress.sent || {}),
    ...Object.keys(progress.failed || {}),
    ...Object.keys(progress.skipped || {})
  ]);
  console.log(`🛡️ Numeri già contattati o processati da ESCLUDERE: ${alreadyContacted.size}`);

  let excludedAgencies = 0;
  let excludedInvalidPhone = 0;
  let excludedAlreadyContacted = 0;

  const phoneMap = new Map();

  for (const r of dataRows) {
    const rawPrice = r.cells.B || '';
    const rawLoc = r.cells.C || '';
    const rawPhone = r.cells.D || '';
    const inserzionista = r.cells.E || '';
    const title = r.cells.F || '';
    const link = r.cells.G || '';

    // Filtra agenzie, professionisti, agenzie immobiliari o società
    const insLower = inserzionista.toLowerCase();
    if (
      insLower.includes('professionista') ||
      insLower.includes('immobiliare') ||
      insLower.includes('agenzia') ||
      insLower.includes('realty') ||
      insLower.includes('studio') ||
      insLower.includes('gestioni') ||
      insLower.includes('servizi') ||
      insLower.includes('srl') ||
      insLower.includes('spa') ||
      insLower.includes('snc') ||
      insLower.includes('sas')
    ) {
      excludedAgencies++;
      continue;
    }

    const phone = cleanPhone(rawPhone);
    if (!phone) {
      excludedInvalidPhone++;
      continue;
    }

    // Esclusione rigida di chi è già stato contattato
    if (alreadyContacted.has(phone)) {
      excludedAlreadyContacted++;
      continue;
    }

    const { city, zone } = extractCityAndZone(rawLoc);

    // Pulizia del nome inserzionista
    let name = inserzionista.replace(/^Privato\s*-\s*/i, '').trim();
    if (!name || name.toLowerCase() === 'privato' || name.toLowerCase() === 'inserzionista' || name.toLowerCase() === 'n/d') {
      name = 'Proprietario';
    }

    if (!phoneMap.has(phone)) {
      phoneMap.set(phone, {
        id: `lead-nat-${phoneMap.size + 1}`,
        name,
        rawPhone,
        phone,
        isPrivate: true,
        price: rawPrice,
        city,
        zone,
        fullZone: rawLoc,
        title,
        link,
        numListings: 1
      });
    } else {
      const existing = phoneMap.get(phone);
      existing.numListings += 1;
      // Se il primo nome era generico 'Proprietario' e poi ne troviamo uno specifico
      if (existing.name === 'Proprietario' && name !== 'Proprietario') {
        existing.name = name;
      }
    }
  }

  const newLeads = Array.from(phoneMap.values());
  // Ordina: chi ha più stanze/annunci in cima (hanno maggiore bisogno del gestionale)
  newLeads.sort((a, b) => b.numListings - a.numListings);

  console.log('\n------------------------------------------------------------------');
  console.log(`📊 RIEPILOGO FILTRI:`);
  console.log(`   - Annunci di agenzie/società scartati:    ${excludedAgencies}`);
  console.log(`   - Numeri fissi o non validi scartati:     ${excludedInvalidPhone}`);
  console.log(`   - Numeri già presenti nello storico:      ${excludedAlreadyContacted}`);
  console.log(`   - NUOVI PROPRIETARI PRIVATI UNICI:        ${newLeads.length}`);
  console.log('------------------------------------------------------------------\n');

  // Salva leads.json
  fs.writeFileSync(LEADS_FILE, JSON.stringify(newLeads, null, 2), 'utf8');
  console.log(`✅ File leads.json generato con successo: ${LEADS_FILE}`);

  // Statistiche per città
  const cityCount = {};
  newLeads.forEach(l => {
    cityCount[l.city] = (cityCount[l.city] || 0) + 1;
  });

  console.log('\n📍 Distribuzione per le prime 20 città:');
  Object.entries(cityCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .forEach(([c, cnt]) => console.log(`   - ${c}: ${cnt} proprietari`));

  console.log('\nTop 5 proprietari con più annunci (alta priorità):');
  newLeads.slice(0, 5).forEach((l, i) => {
    console.log(`   ${i + 1}. ${l.name} (+${l.phone}) - ${l.city} (${l.zone}) - ${l.numListings} stanze - Prezzo: ${l.price}`);
  });
}

run();
