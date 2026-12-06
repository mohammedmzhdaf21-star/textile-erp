/** True when a stored/Telegram name is a useless placeholder we must never publish. */
export function isGenericPlaceholderName(name: string | null | undefined): boolean {
  const n = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/^@/, '');
  return !n || n === 'user' || n === 'employee' || n === 'unknown' || n === 'کارمەند';
}

/**
 * Prefer registered employee name → Telegram first+last → @username → stable id label.
 * Never returns the generic English placeholder "user".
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
    return `ID ${input.fallbackId}`;
  }
  return 'کارمەند';
}
