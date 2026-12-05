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

export type Branch = {
  id: string;
  name: string;
  types: WorkType[];
  createdAt: string;
};

type ErakekanStore = {
  branches: Branch[];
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

function parseWorks(raw: unknown): WorkItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((work): work is WorkItem => Boolean(work && typeof work === 'object'))
    .map((work) => ({
      id: String(work.id || newId()),
      title: normalizeName(String(work.title || '')),
      note: typeof work.note === 'string' ? work.note : '',
      createdAt: String(work.createdAt || new Date().toISOString()),
    }))
    .filter((work) => work.title.length > 0);
}

function parseTypes(raw: unknown): WorkType[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is WorkType => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      id: String(entry.id || newId()),
      name: normalizeName(String(entry.name || '')),
      createdAt: String(entry.createdAt || new Date().toISOString()),
      works: parseWorks(entry.works),
    }))
    .filter((entry) => entry.name.length > 0);
}

function readStore(): ErakekanStore {
  try {
    if (!fs.existsSync(storePath)) return { branches: [] };
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Record<string, unknown>;

    // Migrate legacy { types: [...] } into one default branch.
    if (!Array.isArray(parsed.branches) && Array.isArray(parsed.types)) {
      const legacyTypes = parseTypes(parsed.types);
      if (legacyTypes.length === 0) return { branches: [] };
      return {
        branches: [
          {
            id: newId(),
            name: 'گشتی',
            types: legacyTypes,
            createdAt: new Date().toISOString(),
          },
        ],
      };
    }

    if (!Array.isArray(parsed.branches)) return { branches: [] };

    return {
      branches: parsed.branches
        .filter((entry): entry is Branch => Boolean(entry && typeof entry === 'object'))
        .map((entry) => ({
          id: String(entry.id || newId()),
          name: normalizeName(String(entry.name || '')),
          createdAt: String(entry.createdAt || new Date().toISOString()),
          types: parseTypes(entry.types),
        }))
        .filter((entry) => entry.name.length > 0),
    };
  } catch {
    return { branches: [] };
  }
}

function writeStore(store: ErakekanStore): ErakekanStore {
  ensureDataDir();
  fs.writeFileSync(storePath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  return store;
}

function findBranchIndex(store: ErakekanStore, nameOrId: string): number {
  const key = normalizeName(nameOrId).toLowerCase();
  return store.branches.findIndex(
    (branch) => branch.id === nameOrId || branch.name.toLowerCase() === key
  );
}

export function getErakekanPath() {
  return storePath;
}

export function listBranches(): Branch[] {
  return readStore().branches.slice().sort((a, b) => a.name.localeCompare(b.name, 'ckb'));
}

export function findBranch(nameOrId: string): Branch | null {
  const store = readStore();
  const index = findBranchIndex(store, nameOrId);
  return index >= 0 ? store.branches[index]! : null;
}

export function addBranch(name: string): Branch {
  const cleaned = normalizeName(name);
  if (!cleaned) throw new Error('ناوی لق پێویستە');
  const store = readStore();
  if (store.branches.some((branch) => branch.name.toLowerCase() === cleaned.toLowerCase())) {
    throw new Error(`لقی "${cleaned}" پێشتر هەیە`);
  }
  const branch: Branch = {
    id: newId(),
    name: cleaned,
    types: [],
    createdAt: new Date().toISOString(),
  };
  store.branches.push(branch);
  writeStore(store);
  return branch;
}

export function removeBranch(nameOrId: string): Branch {
  const store = readStore();
  const index = findBranchIndex(store, nameOrId);
  if (index < 0) throw new Error(`لقی "${nameOrId}" نەدۆزرایەوە`);
  const [removed] = store.branches.splice(index, 1);
  writeStore(store);
  return removed!;
}

export function listWorkTypes(branchNameOrId?: string): WorkType[] {
  if (!branchNameOrId) {
    return listBranches().flatMap((branch) =>
      branch.types.map((type) => ({ ...type, name: `${branch.name} / ${type.name}` }))
    );
  }
  const branch = findBranch(branchNameOrId);
  if (!branch) return [];
  return branch.types.slice().sort((a, b) => a.name.localeCompare(b.name, 'ckb'));
}

export function addWorkType(branchNameOrId: string, name: string): { branch: Branch; type: WorkType } {
  const cleaned = normalizeName(name);
  if (!cleaned) throw new Error('ناوی جۆر پێویستە');
  const store = readStore();
  const index = findBranchIndex(store, branchNameOrId);
  if (index < 0) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە. سەرەتا لق زیاد بکە.`);
  const branch = store.branches[index]!;
  if (branch.types.some((type) => type.name.toLowerCase() === cleaned.toLowerCase())) {
    throw new Error(`جۆری "${cleaned}" لە لقی "${branch.name}" پێشتر هەیە`);
  }
  const type: WorkType = {
    id: newId(),
    name: cleaned,
    works: [],
    createdAt: new Date().toISOString(),
  };
  branch.types.push(type);
  writeStore(store);
  return { branch, type };
}

export function removeWorkType(
  branchNameOrId: string,
  typeNameOrId: string
): { branch: Branch; type: WorkType } {
  const store = readStore();
  const branchIndex = findBranchIndex(store, branchNameOrId);
  if (branchIndex < 0) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە`);
  const branch = store.branches[branchIndex]!;
  const typeIndex = branch.types.findIndex(
    (type) =>
      type.id === typeNameOrId ||
      type.name.toLowerCase() === normalizeName(typeNameOrId).toLowerCase()
  );
  if (typeIndex < 0) throw new Error(`جۆری "${typeNameOrId}" نەدۆزرایەوە`);
  const [type] = branch.types.splice(typeIndex, 1);
  writeStore(store);
  return { branch, type: type! };
}

export function addWork(
  branchNameOrId: string,
  typeNameOrId: string,
  title: string,
  note = ''
): { branch: Branch; type: WorkType; work: WorkItem } {
  const cleanedTitle = normalizeName(title);
  if (!cleanedTitle) throw new Error('ناوی ئەرک پێویستە');
  const store = readStore();
  const branchIndex = findBranchIndex(store, branchNameOrId);
  if (branchIndex < 0) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە`);
  const branch = store.branches[branchIndex]!;
  const type = branch.types.find(
    (entry) =>
      entry.id === typeNameOrId ||
      entry.name.toLowerCase() === normalizeName(typeNameOrId).toLowerCase()
  );
  if (!type) throw new Error(`جۆری "${typeNameOrId}" لەم لقەدا نەدۆزرایەوە`);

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
  return { branch, type, work };
}

export function removeWork(
  branchNameOrId: string,
  typeNameOrId: string,
  workTitleOrId: string
): { branch: Branch; type: WorkType; work: WorkItem } {
  const store = readStore();
  const branchIndex = findBranchIndex(store, branchNameOrId);
  if (branchIndex < 0) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە`);
  const branch = store.branches[branchIndex]!;
  const type = branch.types.find(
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
  return { branch, type, work: work! };
}

export function formatBranchesSection(branches: Branch[] = listBranches()): string {
  if (branches.length === 0) {
    return 'بەشی لقەکان بەتاڵە.\nلە بۆتی زانیاری لق زیاد بکە.';
  }
  return [
    'لقەکان',
    '',
    ...branches.map((branch, index) => {
      const typeCount = branch.types.length;
      const workCount = branch.types.reduce((sum, type) => sum + type.works.length, 0);
      return `${index + 1}) ${branch.name} — ${typeCount} جۆر، ${workCount} ئەرک`;
    }),
  ].join('\n');
}

export function formatErakekanSection(
  branches: Branch[] = listBranches(),
  branchFilter?: string
): string {
  const scoped = branchFilter
    ? branches.filter(
        (branch) =>
          branch.id === branchFilter ||
          branch.name.toLowerCase() === normalizeName(branchFilter).toLowerCase()
      )
    : branches;

  if (scoped.length === 0) {
    return branchFilter
      ? `هیچ ئەرکێک بۆ لقی "${branchFilter}" نییە.`
      : 'بەشی ئەرکەکان بەتاڵە.\nسەرەتا لق زیاد بکە، پاشان جۆر و ئەرک لەژێر ئەو لقە.';
  }

  const blocks = scoped.map((branch) => {
    const header = `لق: ${branch.name}`;
    if (branch.types.length === 0) {
      return `${header}\n   • هێشتا جۆر/ئەرک نییە`;
    }
    const types = branch.types
      .map((type, typeIndex) => {
        const typeHeader = `   ${typeIndex + 1}) ${type.name}`;
        if (type.works.length === 0) {
          return `${typeHeader}\n      • هێشتا ئەرکێکی تایبەت نییە`;
        }
        const works = type.works
          .map((work, workIndex) => {
            const note = work.note ? ` — ${work.note}` : '';
            return `      ${workIndex + 1}. ${work.title}${note}`;
          })
          .join('\n');
        return `${typeHeader}\n${works}`;
      })
      .join('\n');
    return `${header}\n${types}`;
  });

  return `ئەرکەکان\n\n${blocks.join('\n\n')}`;
}

export function countStats(branches: Branch[] = listBranches()) {
  return {
    branches: branches.length,
    types: branches.reduce((sum, branch) => sum + branch.types.length, 0),
    works: branches.reduce(
      (sum, branch) => sum + branch.types.reduce((inner, type) => inner + type.works.length, 0),
      0
    ),
  };
}
