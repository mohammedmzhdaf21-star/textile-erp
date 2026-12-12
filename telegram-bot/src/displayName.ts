/** True when a stored/Telegram name is a useless placeholder we must never publish. */
export function isGenericPlaceholderName(name: string | null | undefined): boolean {
  const raw = String(name || '').trim();
  if (!raw) return true;

  const n = raw.toLowerCase().replace(/^@/, '');
  if (
    n === 'user' ||
    n === 'employee' ||
    n === 'unknown' ||
    n === 'کارمەند' ||
    n === 'بێ ناو' ||
    n === 'null' ||
    n === 'undefined'
  ) {
    return true;
  }

  // Telegram privacy / hidden profiles often send "." or ". ." as first/last.
  // Also reject punctuation-only names with no real letters/digits.
  const lettersOrDigits = raw.replace(/[^\p{L}\p{N}]+/gu, '');
  if (!lettersOrDigits) return true;

  // Synthetic fallbacks we generate ourselves — treat as missing for upgrade paths.
  if (/^id[\s_-]*\d+$/i.test(n)) return true;
  if (/^بێ\s*ناو\b/i.test(raw)) return true;

  return false;
}

/**
 * Prefer registered employee name → Telegram first+last → @username →
 * clear "بێ ناو" label with id (never blank / "user" / "..").
 */
export function resolvePersonDisplayName(input: {
  registeredName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  username?: string | null;
  fallbackId?: number | null;
}): string {
  const registered = String(input.registeredName || '').trim();
  if (registered && !isGenericPlaceholderName(registered)) return registered;

  const full = [input.firstName, input.lastName]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(' ')
    .trim();
  if (full && !isGenericPlaceholderName(full)) return full;

  const username = String(input.username || '')
    .trim()
    .replace(/^@/, '');
  if (username && !isGenericPlaceholderName(username)) return `@${username}`;

  if (input.fallbackId != null && Number.isFinite(Number(input.fallbackId))) {
    return `بێ ناو · ${input.fallbackId}`;
  }
  return 'بێ ناو';
}

/** Label safe for Telegram buttons / owner notifications (never blank). */
export function formatMemberListLabel(input: {
  name?: string | null;
  username?: string | null;
  userId: number;
}): string {
  const name = resolvePersonDisplayName({
    registeredName: input.name,
    username: input.username,
    fallbackId: input.userId,
  });
  const username = String(input.username || '')
    .trim()
    .replace(/^@/, '');
  if (username && !name.includes(`@${username}`)) {
    return `${name} (@${username})`;
  }
  return name;
}
