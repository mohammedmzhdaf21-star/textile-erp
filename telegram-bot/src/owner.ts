import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(rootDir, 'data');
const storePath = path.join(dataDir, 'control-owner.json');

type OwnerStore = {
  telegramUserId: string;
  username: string | null;
  claimedAt: string;
};

function ensureDataDir() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

export function readControlOwner(): OwnerStore | null {
  try {
    if (!fs.existsSync(storePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Partial<OwnerStore>;
    if (!parsed.telegramUserId) return null;
    return {
      telegramUserId: String(parsed.telegramUserId),
      username: parsed.username ? String(parsed.username) : null,
      claimedAt: String(parsed.claimedAt || new Date().toISOString()),
    };
  } catch {
    return null;
  }
}

export function claimControlOwner(userId: number | string, username?: string | null): OwnerStore {
  ensureDataDir();
  const owner: OwnerStore = {
    telegramUserId: String(userId),
    username: username || null,
    claimedAt: new Date().toISOString(),
  };
  fs.writeFileSync(storePath, `${JSON.stringify(owner, null, 2)}\n`, 'utf8');
  return owner;
}

export function isControlOwner(userId: number | string | undefined | null): boolean {
  if (userId == null) return false;
  const configured = process.env.TELEGRAM_CONTROL_OWNER_ID?.trim();
  if (configured) return String(userId) === configured;
  const owner = readControlOwner();
  if (!owner) return true; // first private user can claim
  return owner.telegramUserId === String(userId);
}

export function ensureControlOwner(
  userId: number | string,
  username?: string | null
): { allowed: boolean; claimedNow: boolean } {
  const configured = process.env.TELEGRAM_CONTROL_OWNER_ID?.trim();
  if (configured) {
    return { allowed: String(userId) === configured, claimedNow: false };
  }

  const owner = readControlOwner();
  if (!owner) {
    claimControlOwner(userId, username);
    return { allowed: true, claimedNow: true };
  }

  return { allowed: owner.telegramUserId === String(userId), claimedNow: false };
}
