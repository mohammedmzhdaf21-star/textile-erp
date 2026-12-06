import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LinkedGroup } from './types.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(rootDir, 'data');
const storePath = path.join(dataDir, 'linked-group.json');
const attendanceGroupPath = path.join(dataDir, 'attendance-group.json');

function ensureDataDir() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

export function getStorePath() {
  return storePath;
}

export function getAttendanceGroupStorePath() {
  return attendanceGroupPath;
}

/**
 * Completion-album / report destination.
 * Prefer the live `/link` binding in linked-group.json.
 * Optional fallback: TELEGRAM_REPORT_GROUP_CHAT_ID (+ optional TELEGRAM_REPORT_GROUP_TITLE).
 */
export function readLinkedGroup(): LinkedGroup | null {
  try {
    if (fs.existsSync(storePath)) {
      const raw = fs.readFileSync(storePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LinkedGroup>;
      if (parsed.chatId && parsed.title && parsed.type && parsed.linkedAt) {
        return {
          chatId: String(parsed.chatId),
          title: String(parsed.title),
          type: String(parsed.type),
          linkedAt: String(parsed.linkedAt),
        };
      }
    }
  } catch {
    // fall through to env
  }

  const chatId = process.env.TELEGRAM_REPORT_GROUP_CHAT_ID?.trim();
  if (!chatId) return null;
  return {
    chatId,
    title: process.env.TELEGRAM_REPORT_GROUP_TITLE?.trim() || 'Report group',
    type: process.env.TELEGRAM_REPORT_GROUP_TYPE?.trim() || 'supergroup',
    linkedAt: process.env.TELEGRAM_REPORT_GROUP_LINKED_AT?.trim() || new Date(0).toISOString(),
  };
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

/**
 * Private attendance selfie destination (NOT the report album group).
 * Prefer live `/attendance_link` binding in attendance-group.json.
 * Optional fallback: ATTENDANCE_CHAT_ID.
 */
export function readAttendanceGroup(): LinkedGroup | null {
  try {
    if (fs.existsSync(attendanceGroupPath)) {
      const raw = fs.readFileSync(attendanceGroupPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LinkedGroup>;
      if (parsed.chatId && parsed.title && parsed.type && parsed.linkedAt) {
        return {
          chatId: String(parsed.chatId),
          title: String(parsed.title),
          type: String(parsed.type),
          linkedAt: String(parsed.linkedAt),
        };
      }
    }
  } catch {
    // fall through to env
  }

  const chatId =
    process.env.ATTENDANCE_CHAT_ID?.trim() ||
    process.env.TELEGRAM_ATTENDANCE_CHAT_ID?.trim();
  if (!chatId) return null;
  return {
    chatId,
    title: process.env.ATTENDANCE_CHAT_TITLE?.trim() || 'Attendance group',
    type: process.env.ATTENDANCE_CHAT_TYPE?.trim() || 'supergroup',
    linkedAt: process.env.ATTENDANCE_CHAT_LINKED_AT?.trim() || new Date(0).toISOString(),
  };
}

export function writeAttendanceGroup(group: LinkedGroup): LinkedGroup {
  ensureDataDir();
  fs.writeFileSync(attendanceGroupPath, `${JSON.stringify(group, null, 2)}\n`, 'utf8');
  return group;
}

export function clearAttendanceGroup(): void {
  if (fs.existsSync(attendanceGroupPath)) {
    fs.unlinkSync(attendanceGroupPath);
  }
}
