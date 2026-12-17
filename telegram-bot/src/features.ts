import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type Feature = {
  name: string;
  enabled: boolean;
  info: string;
  updatedAt: string;
};

type FeatureStore = {
  features: Feature[];
  /** Telegram user IDs that still get Point tasks while tasks_enabled is off. */
  tasksTesters: number[];
};

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(rootDir, 'data');
const defaultStorePath = path.join(dataDir, 'features.json');

/** Feature name: employee Point-bot task UI + global points settlement. Default OFF. */
export const TASKS_FEATURE_NAME = 'tasks_enabled';

/**
 * Feature name: accept attendance selfie as a normal chat Photo/Document.
 * Default OFF — owner requires live camera / Mini App capture only.
 */
export const ATTENDANCE_CHAT_PHOTO_FEATURE_NAME = 'attendance_chat_photo';

/** Owner / QA allowlist default (Mohammed Mzhda). */
export const DEFAULT_TASKS_TESTERS = [8122970338] as const;

let storePathOverride: string | null = null;

export function setFeaturesStorePathForTests(next: string | null): void {
  storePathOverride = next;
}

function storePath(): string {
  return storePathOverride || defaultStorePath;
}

function ensureDataDir() {
  const dir = path.dirname(storePath());
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, '_');
}

function normalizeTesterIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [...DEFAULT_TASKS_TESTERS];
  const ids = raw
    .map((value) => Number(value))
    .filter((id) => Number.isFinite(id) && id > 0)
    .map((id) => Math.trunc(id));
  return [...new Set(ids)];
}

function readStore(): FeatureStore {
  try {
    if (!fs.existsSync(storePath())) {
      return { features: [], tasksTesters: [...DEFAULT_TASKS_TESTERS] };
    }
    const parsed = JSON.parse(fs.readFileSync(storePath(), 'utf8')) as Partial<FeatureStore>;
    const features = Array.isArray(parsed.features)
      ? parsed.features
          .filter((entry): entry is Feature => Boolean(entry && typeof entry === 'object'))
          .map((entry) => ({
            name: normalizeName(String(entry.name || '')),
            enabled: Boolean(entry.enabled),
            info: typeof entry.info === 'string' ? entry.info : '',
            updatedAt:
              typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date().toISOString(),
          }))
          .filter((entry) => entry.name.length > 0)
      : [];
    const tasksTesters =
      parsed.tasksTesters === undefined
        ? [...DEFAULT_TASKS_TESTERS]
        : normalizeTesterIds(parsed.tasksTesters);
    return { features, tasksTesters };
  } catch {
    return { features: [], tasksTesters: [...DEFAULT_TASKS_TESTERS] };
  }
}

function writeStore(store: FeatureStore): FeatureStore {
  ensureDataDir();
  const payload: FeatureStore = {
    features: store.features,
    tasksTesters: normalizeTesterIds(store.tasksTesters),
  };
  fs.writeFileSync(storePath(), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return payload;
}

export function getFeaturesPath() {
  return storePath();
}

export function listFeatures(): Feature[] {
  return readStore().features.slice().sort((a, b) => a.name.localeCompare(b.name));
}

export function getFeature(name: string): Feature | null {
  const key = normalizeName(name);
  return listFeatures().find((feature) => feature.name === key) || null;
}

export function addFeature(
  name: string,
  info = '',
  opts?: { enabled?: boolean }
): Feature {
  const key = normalizeName(name);
  if (!key) throw new Error('Feature name is required');
  const store = readStore();
  if (store.features.some((feature) => feature.name === key)) {
    throw new Error(`Feature "${key}" already exists`);
  }
  const feature: Feature = {
    name: key,
    enabled:
      opts && Object.prototype.hasOwnProperty.call(opts, 'enabled')
        ? Boolean(opts.enabled)
        : true,
    info: info.trim(),
    updatedAt: new Date().toISOString(),
  };
  store.features.push(feature);
  writeStore(store);
  return feature;
}

/** Global employee Point tasks. Missing flag ⇒ OFF. */
export function isTasksEnabled(): boolean {
  const feature = getFeature(TASKS_FEATURE_NAME);
  return Boolean(feature?.enabled);
}

export function ensureTasksFeature(): Feature {
  const existing = getFeature(TASKS_FEATURE_NAME);
  if (existing) return existing;
  return addFeature(
    TASKS_FEATURE_NAME,
    'ئەرکەکانی بۆتی پۆینت بۆ کارمەندان (هەڵبژاردنی ئەرک، وێنە، خاڵ). کوژاوە = تەنها ئامادەبوون+لق؛ تێستەرەکان هێشتا ئەرک دەبینن.',
    { enabled: false }
  );
}

export function setTasksEnabled(enabled: boolean): Feature {
  ensureTasksFeature();
  return setFeatureEnabled(TASKS_FEATURE_NAME, enabled);
}

/** Missing flag ⇒ OFF (chat Photo / Document cannot check in). */
export function isAttendanceChatPhotoEnabled(): boolean {
  const feature = getFeature(ATTENDANCE_CHAT_PHOTO_FEATURE_NAME);
  return Boolean(feature?.enabled);
}

export function ensureAttendanceChatPhotoFeature(): Feature {
  const existing = getFeature(ATTENDANCE_CHAT_PHOTO_FEATURE_NAME);
  if (existing) return existing;
  return addFeature(
    ATTENDANCE_CHAT_PHOTO_FEATURE_NAME,
    'قبوڵکردنی سێڵفی ئامادەبوون وەک وێنەی ئاسایی لە چات (Photo/Document). کوژاوە = تەنها کامێرای Mini App / کامێرای ئایفۆن.',
    { enabled: false }
  );
}

export function setAttendanceChatPhotoEnabled(enabled: boolean): Feature {
  ensureAttendanceChatPhotoFeature();
  return setFeatureEnabled(ATTENDANCE_CHAT_PHOTO_FEATURE_NAME, enabled);
}

export function attendanceChatPhotoDisabledMessage(): string {
  return [
    '❌ سێڵفی ئامادەبوون لە چات (Photo/Document) قبوڵ نییە.',
    'تەنها لە ڕێگەی دوگمەی کامێرا / Mini App — یان «کردنەوەی کامێرای ئایفۆن» ناو پەڕەکە.',
    'گەلەری و وێنەی کۆن قبوڵ نین.',
  ].join('\n');
}

export function listTasksTesters(): number[] {
  return readStore().tasksTesters.slice();
}

export function isTasksTester(userId: number): boolean {
  if (!Number.isFinite(userId) || userId <= 0) return false;
  return listTasksTesters().includes(Math.trunc(userId));
}

/**
 * Whether this user may use Point task UI (take/photos/pickers).
 * Global flag OR allowlisted tester (e.g. owner Mohammed).
 */
export function canUseTasks(userId: number | null | undefined): boolean {
  if (isTasksEnabled()) return true;
  if (userId == null || !Number.isFinite(userId)) return false;
  return isTasksTester(userId);
}

export function setTasksTesters(userIds: number[]): number[] {
  const store = readStore();
  store.tasksTesters = normalizeTesterIds(userIds);
  writeStore(store);
  return store.tasksTesters.slice();
}

export function ensureTasksTestersDefaults(): number[] {
  const store = readStore();
  let changed = false;
  for (const id of DEFAULT_TASKS_TESTERS) {
    if (!store.tasksTesters.includes(id)) {
      store.tasksTesters.push(id);
      changed = true;
    }
  }
  if (changed) writeStore(store);
  return store.tasksTesters.slice();
}

export function tasksDisabledEmployeeMessage(): string {
  return [
    'ℹ️ ئەرکەکانی پۆینت ئێستا کوژاونەتەوە لەلایەن بەڕێوەبەرەوە.',
    'تەنها ئامادەبوون (سێڵفی) و هەڵبژاردنی لقی کار کار دەکات.',
    'کاتێک ئامادە بێت، ئەرکەکان دەگەڕێنەوە.',
  ].join('\n');
}

export function removeFeature(name: string): Feature {
  const key = normalizeName(name);
  const store = readStore();
  const index = store.features.findIndex((feature) => feature.name === key);
  if (index < 0) throw new Error(`Feature "${key}" not found`);
  const [removed] = store.features.splice(index, 1);
  writeStore(store);
  return removed!;
}

export function setFeatureEnabled(name: string, enabled: boolean): Feature {
  const key = normalizeName(name);
  const store = readStore();
  const feature = store.features.find((entry) => entry.name === key);
  if (!feature) throw new Error(`Feature "${key}" not found`);
  feature.enabled = enabled;
  feature.updatedAt = new Date().toISOString();
  writeStore(store);
  return feature;
}

export function setFeatureInfo(name: string, info: string): Feature {
  const key = normalizeName(name);
  const store = readStore();
  const feature = store.features.find((entry) => entry.name === key);
  if (!feature) throw new Error(`Feature "${key}" not found`);
  feature.info = info.trim();
  feature.updatedAt = new Date().toISOString();
  writeStore(store);
  return feature;
}

export function formatFeatures(features: Feature[]): string {
  if (features.length === 0) return 'No features yet.';
  return features
    .map((feature) => {
      const state = feature.enabled ? 'ON' : 'OFF';
      const info = feature.info ? feature.info : '(no info yet)';
      return `• ${feature.name} [${state}]\n  ${info}`;
    })
    .join('\n\n');
}

export function formatTasksFeatureStatus(): string {
  ensureTasksFeature();
  ensureTasksTestersDefaults();
  const enabled = isTasksEnabled();
  const testers = listTasksTesters();
  return [
    `ئەرکەکانی پۆینت بۆ کارمەندان: ${enabled ? '🟢 هەڵکراو (ON)' : '🔴 کوژاوە (OFF)'}`,
    enabled
      ? 'هەموو کارمەندێک ئەرک و خاڵ دەبینێت.'
      : 'کارمەندان: تەنها ئامادەبوون + هەڵبژاردنی لق. ئەرک/خاڵی گشتی کوژاوە.',
    testers.length
      ? `تێستەرەکان (هێشتا ئەرک دەبینن): ${testers.join(', ')}`
      : 'تێستەر نییە.',
    '',
    'تێبینی: بڕینی خاڵی ڕۆژانە (mandatory cutoff) تەنها کاتێک کار دەکات کە ئاڵای سەرەکی ON بێت — بۆ پاراستنی حسابی کارمەندان.',
  ].join('\n');
}
