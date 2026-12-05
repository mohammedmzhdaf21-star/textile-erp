import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type WorkItem = {
  id: string;
  title: string;
  note: string;
  createdAt: string;
};

export type WorkType = {
  id: string;
  name: string;
  works: WorkItem[];
  createdAt: string;
};

type ErakekanStore = {
  types: WorkType[];
};

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(rootDir, 'data');
const storePath = path.join(dataDir, 'erakekan.json');

function ensureDataDir() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

function newId() {
  return randomBytes(6).toString('hex');
}

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

function readStore(): ErakekanStore {
  try {
    if (!fs.existsSync(storePath)) return { types: [] };
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Partial<ErakekanStore>;
    if (!Array.isArray(parsed.types)) return { types: [] };
    return {
      types: parsed.types
        .filter((entry): entry is WorkType => Boolean(entry && typeof entry === 'object'))
        .map((entry) => ({
          id: String(entry.id || newId()),
          name: normalizeName(String(entry.name || '')),
          createdAt: String(entry.createdAt || new Date().toISOString()),
          works: Array.isArray(entry.works)
            ? entry.works
                .filter((work): work is WorkItem => Boolean(work && typeof work === 'object'))
                .map((work) => ({
                  id: String(work.id || newId()),
                  title: normalizeName(String(work.title || '')),
                  note: typeof work.note === 'string' ? work.note : '',
                  createdAt: String(work.createdAt || new Date().toISOString()),
                }))
                .filter((work) => work.title.length > 0)
            : [],
        }))
        .filter((entry) => entry.name.length > 0),
    };
  } catch {
    return { types: [] };
  }
}

function writeStore(store: ErakekanStore): ErakekanStore {
  ensureDataDir();
  fs.writeFileSync(storePath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  return store;
}

export function getErakekanPath() {
  return storePath;
}

export function listWorkTypes(): WorkType[] {
  return readStore().types.slice().sort((a, b) => a.name.localeCompare(b.name, 'ckb'));
}

export function findWorkType(nameOrId: string): WorkType | null {
  const key = normalizeName(nameOrId).toLowerCase();
  return (
    listWorkTypes().find(
      (type) => type.id === nameOrId || type.name.toLowerCase() === key
    ) || null
  );
}

export function addWorkType(name: string): WorkType {
  const cleaned = normalizeName(name);
  if (!cleaned) throw new Error('ناوی جۆر پێویستە');
  const store = readStore();
  if (store.types.some((type) => type.name.toLowerCase() === cleaned.toLowerCase())) {
    throw new Error(`جۆری "${cleaned}" پێشتر هەیە`);
  }
  const type: WorkType = {
    id: newId(),
    name: cleaned,
    works: [],
    createdAt: new Date().toISOString(),
  };
  store.types.push(type);
  writeStore(store);
  return type;
}

export function removeWorkType(nameOrId: string): WorkType {
  const store = readStore();
  const index = store.types.findIndex(
    (type) =>
      type.id === nameOrId || type.name.toLowerCase() === normalizeName(nameOrId).toLowerCase()
  );
  if (index < 0) throw new Error(`جۆری "${nameOrId}" نەدۆزرایەوە`);
  const [removed] = store.types.splice(index, 1);
  writeStore(store);
  return removed!;
}

export function addWork(typeNameOrId: string, title: string, note = ''): { type: WorkType; work: WorkItem } {
  const cleanedTitle = normalizeName(title);
  if (!cleanedTitle) throw new Error('ناوی ئەرک پێویستە');
  const store = readStore();
  const type = store.types.find(
    (entry) =>
      entry.id === typeNameOrId ||
      entry.name.toLowerCase() === normalizeName(typeNameOrId).toLowerCase()
  );
  if (!type) throw new Error(`جۆری "${typeNameOrId}" نەدۆزرایەوە. سەرەتا جۆر زیاد بکە.`);

  if (type.works.some((work) => work.title.toLowerCase() === cleanedTitle.toLowerCase())) {
    throw new Error(`ئەرکی "${cleanedTitle}" لەم جۆرەدا پێشتر هەیە`);
  }

  const work: WorkItem = {
    id: newId(),
    title: cleanedTitle,
    note: note.trim(),
    createdAt: new Date().toISOString(),
  };
  type.works.push(work);
  writeStore(store);
  return { type, work };
}

export function removeWork(typeNameOrId: string, workTitleOrId: string): { type: WorkType; work: WorkItem } {
  const store = readStore();
  const type = store.types.find(
    (entry) =>
      entry.id === typeNameOrId ||
      entry.name.toLowerCase() === normalizeName(typeNameOrId).toLowerCase()
  );
  if (!type) throw new Error(`جۆری "${typeNameOrId}" نەدۆزرایەوە`);

  const index = type.works.findIndex(
    (work) =>
      work.id === workTitleOrId ||
      work.title.toLowerCase() === normalizeName(workTitleOrId).toLowerCase()
  );
  if (index < 0) throw new Error(`ئەرکی "${workTitleOrId}" نەدۆزرایەوە`);
  const [work] = type.works.splice(index, 1);
  writeStore(store);
  return { type, work: work! };
}

export function formatErakekanSection(types: WorkType[] = listWorkTypes()): string {
  if (types.length === 0) {
    return 'بەشی ئەرکەکان بەتاڵە.\nلە بۆتی زانیاری جۆر و ئەرک زیاد بکە.';
  }

  const blocks = types.map((type, typeIndex) => {
    const header = `${typeIndex + 1}) ${type.name}`;
    if (type.works.length === 0) {
      return `${header}\n   • هێشتا ئەرکێکی تایبەت نییە`;
    }
    const works = type.works
      .map((work, workIndex) => {
        const note = work.note ? ` — ${work.note}` : '';
        return `   ${workIndex + 1}. ${work.title}${note}`;
      })
      .join('\n');
    return `${header}\n${works}`;
  });

  return `ئەرکەکان\n\n${blocks.join('\n\n')}`;
}
