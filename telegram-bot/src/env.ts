import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const envPath = path.join(rootDir, '.env');

export function loadEnvKey(key: string): string | null {
  dotenv.config({ path: envPath });
  const fromProcess = process.env[key]?.trim();
  if (fromProcess) return fromProcess;

  // Some runtimes scrub secret-looking keys from dotenv; fall back to a direct read.
  try {
    if (!fs.existsSync(envPath)) return null;
    const pattern = new RegExp(`^\\s*${key}\\s*=\\s*(.*)$`, 'm');
    const match = fs.readFileSync(envPath, 'utf8').match(pattern);
    if (!match) return null;
    return match[1].trim().replace(/^['"]|['"]$/g, '') || null;
  } catch {
    return null;
  }
}

export function upsertEnvKey(key: string, value: string): void {
  const line = `${key}="${value.replace(/"/g, '\\"')}"`;
  let text = '';
  if (fs.existsSync(envPath)) {
    text = fs.readFileSync(envPath, 'utf8');
    const pattern = new RegExp(`^\\s*${key}\\s*=.*$`, 'm');
    if (pattern.test(text)) {
      text = text.replace(pattern, line);
    } else {
      text = `${text.replace(/\s*$/, '')}\n${line}\n`;
    }
  } else {
    text = `${line}\n`;
  }
  fs.writeFileSync(envPath, text, { mode: 0o600 });
}
