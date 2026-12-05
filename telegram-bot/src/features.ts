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
};

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(rootDir, 'data');
const storePath = path.join(dataDir, 'features.json');

function ensureDataDir() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, '_');
}

function readStore(): FeatureStore {
  try {
    if (!fs.existsSync(storePath)) return { features: [] };
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Partial<FeatureStore>;
    if (!Array.isArray(parsed.features)) return { features: [] };
    return {
      features: parsed.features
        .filter((entry): entry is Feature => Boolean(entry && typeof entry === 'object'))
        .map((entry) => ({
          name: normalizeName(String(entry.name || '')),
          enabled: Boolean(entry.enabled),
          info: typeof entry.info === 'string' ? entry.info : '',
          updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date().toISOString(),
        }))
        .filter((entry) => entry.name.length > 0),
    };
  } catch {
    return { features: [] };
  }
}

function writeStore(store: FeatureStore): FeatureStore {
  ensureDataDir();
  fs.writeFileSync(storePath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  return store;
}

export function getFeaturesPath() {
  return storePath;
}

export function listFeatures(): Feature[] {
  return readStore().features.slice().sort((a, b) => a.name.localeCompare(b.name));
}

export function getFeature(name: string): Feature | null {
  const key = normalizeName(name);
  return listFeatures().find((feature) => feature.name === key) || null;
}

export function addFeature(name: string, info = ''): Feature {
  const key = normalizeName(name);
  if (!key) throw new Error('Feature name is required');
  const store = readStore();
  if (store.features.some((feature) => feature.name === key)) {
    throw new Error(`Feature "${key}" already exists`);
  }
  const feature: Feature = {
    name: key,
    enabled: true,
    info: info.trim(),
    updatedAt: new Date().toISOString(),
  };
  store.features.push(feature);
  writeStore(store);
  return feature;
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
