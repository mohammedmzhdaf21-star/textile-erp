import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LinkedGroup } from './types.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(rootDir, 'data');
const storePath = path.join(dataDir, 'linked-group.json');

function ensureDataDir() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

export function getStorePath() {
  return storePath;
}

export function readLinkedGroup(): LinkedGroup | null {
  try {
    if (!fs.existsSync(storePath)) return null;
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LinkedGroup>;
    if (!parsed.chatId || !parsed.title || !parsed.type || !parsed.linkedAt) return null;
    return {
      chatId: String(parsed.chatId),
      title: String(parsed.title),
      type: String(parsed.type),
      linkedAt: String(parsed.linkedAt),
    };
  } catch {
    return null;
  }
}

export function writeLinkedGroup(group: LinkedGroup): LinkedGroup {
  ensureDataDir();
  fs.writeFileSync(storePath, `${JSON.stringify(group, null, 2)}\n`, 'utf8');
  return group;
}

export function clearLinkedGroup(): void {
  if (fs.existsSync(storePath)) {
    fs.unlinkSync(storePath);
  }
}
