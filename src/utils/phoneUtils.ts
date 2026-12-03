/**
 * Costruisce un link wa.me valido. WhatsApp richiede il prefisso internazionale:
 * ai cellulari italiani scritti senza prefisso (es. 340 1234567) viene aggiunto il 39.
 * I numeri scritti con "+" o "00" sono già internazionali e restano invariati.
 */
export function whatsappUrl(phone: string, text?: string): string {
  const raw = phone.trim();
  let digits = raw.replace(/\D/g, '');

  if (!raw.startsWith('+')) {
    if (digits.startsWith('00')) {
      digits = digits.slice(2);
    } else if (/^3\d{8,9}$/.test(digits)) {
      digits = `39${digits}`;
    }
  }

  const url = `https://wa.me/${digits}`;
  return text ? `${url}?text=${encodeURIComponent(text)}` : url;
}
