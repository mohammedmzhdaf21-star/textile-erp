import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const envPath = path.join(rootDir, '.env');

export function loadEnvKey(key: string): string | null {
  // Prefer the on-disk .env so CAMERA_WEBAPP_URL tunnel rotations apply without restart.
  // (dotenv does not override existing process.env keys by default.)
  try {
    if (fs.existsSync(envPath)) {
      const pattern = new RegExp(`^\\s*${key}\\s*=\\s*(.*)$`, 'm');
      const match = fs.readFileSync(envPath, 'utf8').match(pattern);
      if (match) {
        const fromFile = match[1].trim().replace(/^['"]|['"]$/g, '');
        if (fromFile) {
          process.env[key] = fromFile;
          return fromFile;
        }
      }
    }
  } catch {
    // fall through
  }

  dotenv.config({ path: envPath, override: false });
  const fromProcess = process.env[key]?.trim();
  return fromProcess || null;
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
