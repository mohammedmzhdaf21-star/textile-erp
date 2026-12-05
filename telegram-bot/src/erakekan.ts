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

export type Branch = {
  id: string;
  name: string;
  works: WorkItem[];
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

/** Flatten legacy branch.types[].works into branch.works */
function migrateBranchWorks(entry: Record<string, unknown>): WorkItem[] {
  if (Array.isArray(entry.works)) {
    return parseWorks(entry.works);
  }

  if (!Array.isArray(entry.types)) return [];

  const works: WorkItem[] = [];
  for (const type of entry.types) {
    if (!type || typeof type !== 'object') continue;
    const typed = type as Record<string, unknown>;
    const typeName = normalizeName(String(typed.name || ''));
    for (const work of parseWorks(typed.works)) {
      works.push({
        ...work,
        // Keep title; if duplicate titles across types, prefix once during migration.
        title: work.title,
        note: work.note || (typeName ? `جۆر: ${typeName}` : ''),
      });
    }
    // Legacy type with no works becomes a work named after the type.
    if (parseWorks(typed.works).length === 0 && typeName) {
      works.push({
        id: String(typed.id || newId()),
        title: typeName,
        note: '',
        createdAt: String(typed.createdAt || new Date().toISOString()),
      });
    }
  }
  return works;
}

function readStore(): ErakekanStore {
  try {
    if (!fs.existsSync(storePath)) return { branches: [] };
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Record<string, unknown>;

    // Legacy { types: [...] } → one default branch with flattened works.
    if (!Array.isArray(parsed.branches) && Array.isArray(parsed.types)) {
      const works = migrateBranchWorks({ types: parsed.types });
      if (works.length === 0) return { branches: [] };
      return {
        branches: [
          {
            id: newId(),
            name: 'گشتی',
            works,
            createdAt: new Date().toISOString(),
          },
        ],
      };
    }

    if (!Array.isArray(parsed.branches)) return { branches: [] };

    return {
      branches: parsed.branches
        .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
        .map((entry) => ({
          id: String(entry.id || newId()),
          name: normalizeName(String(entry.name || '')),
          createdAt: String(entry.createdAt || new Date().toISOString()),
          works: migrateBranchWorks(entry),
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
    works: [],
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

export function addWork(
  branchNameOrId: string,
  title: string,
  note = ''
): { branch: Branch; work: WorkItem } {
  const cleanedTitle = normalizeName(title);
  if (!cleanedTitle) throw new Error('ناوی ئەرک پێویستە');
  const store = readStore();
  const branchIndex = findBranchIndex(store, branchNameOrId);
  if (branchIndex < 0) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە. سەرەتا لق زیاد بکە.`);
  const branch = store.branches[branchIndex]!;

  if (branch.works.some((work) => work.title.toLowerCase() === cleanedTitle.toLowerCase())) {
    throw new Error(`ئەرکی "${cleanedTitle}" لەم لقەدا پێشتر هەیە`);
  }

  const work: WorkItem = {
    id: newId(),
    title: cleanedTitle,
    note: note.trim(),
    createdAt: new Date().toISOString(),
  };
  branch.works.push(work);
  writeStore(store);
  return { branch, work };
}

export function removeWork(
  branchNameOrId: string,
  workTitleOrId: string
): { branch: Branch; work: WorkItem } {
  const store = readStore();
  const branchIndex = findBranchIndex(store, branchNameOrId);
  if (branchIndex < 0) throw new Error(`لقی "${branchNameOrId}" نەدۆزرایەوە`);
  const branch = store.branches[branchIndex]!;

  const index = branch.works.findIndex(
    (work) =>
      work.id === workTitleOrId ||
      work.title.toLowerCase() === normalizeName(workTitleOrId).toLowerCase()
  );
  if (index < 0) throw new Error(`ئەرکی "${workTitleOrId}" نەدۆزرایەوە`);
  const [work] = branch.works.splice(index, 1);
  writeStore(store);
  return { branch, work: work! };
}

export function formatBranchesSection(branches: Branch[] = listBranches()): string {
  if (branches.length === 0) {
    return 'بەشی لقەکان بەتاڵە.\nلە بۆتی زانیاری لق زیاد بکە.';
  }
  return [
    'لقەکان',
    '',
    ...branches.map((branch, index) => {
      return `${index + 1}) ${branch.name} — ${branch.works.length} ئەرک`;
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
      : 'بەشی ئەرکەکان بەتاڵە.\nسەرەتا لق زیاد بکە، پاشان ئەرک لەژێر ئەو لقە.';
  }

  const blocks = scoped.map((branch) => {
    const header = `لق: ${branch.name}`;
    if (branch.works.length === 0) {
      return `${header}\n   • هێشتا ئەرک نییە`;
    }
    const works = branch.works
      .map((work, workIndex) => {
        const note = work.note ? ` — ${work.note}` : '';
        return `   ${workIndex + 1}. ${work.title}${note}`;
      })
      .join('\n');
    return `${header}\n${works}`;
  });

  return `ئەرکەکان\n\n${blocks.join('\n\n')}`;
}

export function countStats(branches: Branch[] = listBranches()) {
  return {
    branches: branches.length,
    works: branches.reduce((sum, branch) => sum + branch.works.length, 0),
  };
}
