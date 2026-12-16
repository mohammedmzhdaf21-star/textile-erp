/** Stored task length. Null means the owner has not set a duration yet. */
export type TaskDurationSeconds = number;

const MAX_DURATION_SECONDS = 7 * 24 * 60 * 60;

const EASTERN_DIGITS: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

export const TASK_DURATION_PROMPT = [
  'ماوەی ئەرک بنووسە (چەند دەخایەنێت).',
  'نموونە:',
  '• 10  → ١٠ خولەک',
  '• 2:30  → ٢ کاتژمێر و ٣٠ خولەک',
  '• 2:30:00  → ٢ کاتژمێر و ٣٠ خولەک',
].join('\n');

export function normalizeDurationInput(raw: string): string {
  return raw
    .trim()
    .replace(/[۰-۹٠-٩]/g, (ch) => EASTERN_DIGITS[ch] || ch)
    .replace(/[٫،]/g, ':')
    .replace(/\s+/g, '');
}

/**
 * Accepted input:
 * - minutes alone: `10` means 10 minutes
 * - H:MM: `2:30` means 2 hours 30 minutes
 * - H:MM:SS: `2:30:00`
 * Eastern Arabic / Persian digits are accepted.
 */
export function parseTaskDuration(raw: string): TaskDurationSeconds | null {
  const text = normalizeDurationInput(raw);
  if (!text) return null;

  if (/^\d+$/.test(text)) {
    const minutes = Number(text);
    if (!Number.isInteger(minutes) || minutes < 1) return null;
    const seconds = minutes * 60;
    return seconds <= MAX_DURATION_SECONDS ? seconds : null;
  }

  const parts = text.split(':');
  if (parts.length !== 2 && parts.length !== 3) return null;
  if (!parts.every((part) => /^\d+$/.test(part))) return null;

  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  const seconds = parts.length === 3 ? Number(parts[2]) : 0;
  if (hours < 0 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) return null;
  const total = hours * 3600 + minutes * 60 + seconds;
  if (total < 1 || total > MAX_DURATION_SECONDS) return null;
  return total;
}

export function formatTaskDuration(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  if (total < 3600 && total % 60 === 0) return `${total / 60} خولەک`;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${hours}:${pad(minutes)}:${pad(secs)}`;
}

export function formatTaskDurationLabel(seconds: number | null | undefined): string | null {
  const formatted = formatTaskDuration(seconds);
  return formatted ? `ماوە: ${formatted}` : null;
}

/** Short suffix for inline buttons. */
export function formatTaskDurationButton(seconds: number | null | undefined): string {
  const formatted = formatTaskDuration(seconds);
  if (!formatted) return '';
  if (formatted.endsWith(' خولەک')) return ` · ${formatted.replace(' خولەک', 'خ')}`;
  return ` · ${formatted}`;
}

export function parseStoredDurationSeconds(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value) || value < 1 || value > MAX_DURATION_SECONDS) return null;
  return Math.round(value);
}
