import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const envPath = path.join(rootDir, '.env');

/** Pull a public https camera URL out of a possibly polluted env value. */
export function httpsUrlFromEnvValue(raw: string | null | undefined): string | null {
  const text = String(raw || '');
  const match = text.match(/https:\/\/[^\s"'\\]+/);
  if (!match) return null;
  return match[0].replace(/\/$/, '');
}

function cameraUrlFromEnvFile(text: string, key: string): string | null {
  const start = text.search(new RegExp(`^\\s*${key}\\s*=`, 'm'));
  if (start < 0) return null;
  const rest = text.slice(start);
  const next = rest.slice(1).search(/\n\s*[A-Z][A-Z0-9_]*\s*=/);
  const block = next >= 0 ? rest.slice(0, next + 1) : rest;
  return httpsUrlFromEnvValue(block);
}

export function loadEnvKey(key: string): string | null {
  // Prefer the on-disk .env so CAMERA_WEBAPP_URL tunnel rotations apply without restart.
  // (dotenv does not override existing process.env keys by default.)
  try {
    if (fs.existsSync(envPath)) {
      const text = fs.readFileSync(envPath, 'utf8');
      if (
        (key === 'CAMERA_WEBAPP_URL' || key === 'TELEGRAM_CAMERA_WEBAPP_URL') &&
        new RegExp(`^\\s*${key}\\s*=`, 'm').test(text)
      ) {
        const cameraUrl = cameraUrlFromEnvFile(text, key);
        if (cameraUrl) {
          process.env[key] = cameraUrl;
          return cameraUrl;
        }
        // A log line or other non-URL must not be handed to Telegram as the Mini App address.
        return httpsUrlFromEnvValue(process.env[key]);
      }
      const pattern = new RegExp(`^\\s*${key}\\s*=\\s*(.*)$`, 'm');
      const match = text.match(pattern);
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
