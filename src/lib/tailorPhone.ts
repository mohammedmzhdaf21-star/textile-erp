/** Turn a saved tailor phone into a number the phone app can ring. */
export function normalizeTailorPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8) return null;
  if (hasPlus) return `+${digits}`;
  if (digits.startsWith('964')) return `+${digits}`;
  if (digits.startsWith('0')) return `+964${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith('7')) return `+964${digits}`;
  return `+${digits}`;
}

export function tailorPhoneDialUrl(phone: string | null | undefined): string | null {
  const normalized = normalizeTailorPhone(phone);
  return normalized ? `tel:${normalized}` : null;
}
