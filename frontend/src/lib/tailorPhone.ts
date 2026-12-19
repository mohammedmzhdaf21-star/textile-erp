const TAILOR_PHONE_KEY = 'textile-erp-tailor-phones';

export type TailorPhoneTarget = {
  id: string;
  name: string;
  phone: string;
  dialUrl: string;
};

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

export function readCachedTailorPhones(): TailorPhoneTarget[] {
  try {
    const raw = localStorage.getItem(TAILOR_PHONE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TailorPhoneTarget[];
    return Array.isArray(parsed) ? parsed.filter((item) => item?.dialUrl) : [];
  } catch {
    return [];
  }
}

export function cacheTailorPhones(phones: TailorPhoneTarget[]) {
  localStorage.setItem(TAILOR_PHONE_KEY, JSON.stringify(phones));
}

export function ringTailorPhone(dialUrl: string) {
  const link = document.createElement('a');
  link.href = dialUrl;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
}
