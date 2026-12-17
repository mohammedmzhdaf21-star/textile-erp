import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';

export type DesignStockRow = {
  id: string;
  type: string;
  designCode?: string | null;
  quantity?: number | null;
  meters?: number | string | null;
  isPiecePackage?: boolean | null;
};

export function normalizeDesignCode(value: string | null | undefined) {
  return (value ?? '').trim().toLowerCase();
}

/** The fullest roll to cut when this design has no shelf pieces left. */
export function rollToCutWhenPiecesAreGone(rows: DesignStockRow[], designCode: string | null | undefined) {
  const design = normalizeDesignCode(designCode);
  const sameDesign = rows.filter((row) => normalizeDesignCode(row.designCode) === design);
  const piecesLeft = sameDesign
    .filter((row) => row.type === 'PIECE' && !row.isPiecePackage)
    .reduce((sum, row) => sum + Math.max(0, Number(row.quantity ?? 0)), 0);
  if (piecesLeft > 0) return null;

  const rolls = sameDesign
    .filter((row) => row.type === 'ROLL' && Number(row.meters ?? 0) > 0)
    .sort((left, right) => Number(right.meters ?? 0) - Number(left.meters ?? 0));
  return rolls[0] ?? null;
}

export function rollCutMarker(input: { code: number; designCode: string | null | undefined; colorId: string }) {
  return `auto-roll-cut:${input.code}:${normalizeDesignCode(input.designCode)}:${input.colorId};`;
}

/** Kurdish title with the code, design, and color kept together in right-to-left text. */
export function rollCutWorkTitle(input: { code: number; designCode: string | null | undefined; colorName?: string | null }) {
  const design = normalizeDesignCode(input.designCode);
  const colorName = input.colorName?.trim();
  const codeText = `${String(input.code).padStart(3, '0')}${design ? `-${design.toUpperCase()}` : ''}`;
  const detail = colorName ? `${codeText} · ${colorName}` : codeText;
  return `بڕینی تۆپ بۆ پارچە \u2066${detail}\u2069`;
}

const OPEN_WORK = ['listed', 'open', 'taken', 'before', 'done_checked'];

type StockItem = {
  id: string;
  branchId: string;
  code: number;
  designCode: string;
  colorId: string;
  type: string;
  quantity: number;
  meters: { toString(): string } | null;
  isPiecePackage: boolean;
  color?: { name: string } | null;
};

export function noteWithoutRollCutMarker(note: string) {
  return note
    .split('\n')
    .filter((line) => !line.trim().startsWith('auto-roll-cut:'))
    .join('\n')
    .trim();
}

export function parseRollCutMarker(note: string): { code: number; designCode: string; colorId: string } | null {
  const line = note
    .split('\n')
    .map((part) => part.trim())
    .find((part) => part.startsWith('auto-roll-cut:'));
  if (!line) return null;
  const match = /^auto-roll-cut:(\d+):([^:]*):([^;]+);?$/.exec(line);
  if (!match) return null;
  return {
    code: Number(match[1]),
    designCode: normalizeDesignCode(match[2]),
    colorId: match[3],
  };
}

export type ShelfPieceCandidate = {
  id: string;
  pieceLength: number;
  quantity: number;
  isPiecePackage?: boolean | null;
};

/** Piece of this family, design, and color. Quantity 0 still counts. Same length is preferred. */
export function pickShelfPiece(pieces: ShelfPieceCandidate[], cutMeters: number) {
  const shelf = pieces.filter((piece) => !piece.isPiecePackage);
  const sameLength = (piece: ShelfPieceCandidate) => Math.abs(piece.pieceLength - cutMeters) < 0.001;
  return (
    shelf.find((piece) => sameLength(piece) && piece.quantity > 0) ??
    shelf.find((piece) => sameLength(piece) && piece.quantity <= 0) ??
    shelf.find((piece) => piece.quantity <= 0) ??
    null
  );
}

type RollCutWorkResult = {
  id: string;
  created: boolean;
};

/** Open an employee task to cut a shelf piece from the roll when that design has none left. */
export async function ensureRollToPieceWork(
  tx: Prisma.TransactionClient,
  soldItemId: string
): Promise<RollCutWorkResult | null> {
  const sold = await tx.inventoryItem.findUnique({
    where: { id: soldItemId },
    include: { color: { select: { name: true } } },
  });
  if (!sold || sold.isPiecePackage) return null;
  if (sold.type !== 'PIECE' && sold.type !== 'REMANENT') return null;

  const family = await tx.inventoryItem.findMany({
    where: {
      branchId: sold.branchId,
      code: sold.code,
      colorId: sold.colorId,
      isArchived: false,
    },
  });
  const roll = rollToCutWhenPiecesAreGone(
    family.map((row) => ({
      id: row.id,
      type: row.type,
      designCode: row.designCode,
      quantity: row.quantity,
      meters: row.meters ? row.meters.toString() : 0,
      isPiecePackage: row.isPiecePackage,
    })),
    sold.designCode
  );
  if (!roll) return null;

  const marker = rollCutMarker(sold);
  const existing = await tx.branchWork.findFirst({
    where: {
      branchId: sold.branchId,
      status: { in: OPEN_WORK },
      note: { contains: marker },
    },
  });
  if (existing) return { id: existing.id, created: false };

  const base = rollCutWorkTitle({
    code: sold.code,
    designCode: sold.designCode,
    colorName: sold.color?.name,
  });
  const titles = await tx.branchWork.findMany({
    where: { branchId: sold.branchId },
    select: { title: true },
  });
  const used = new Set(titles.map((row) => row.title.toLowerCase()));
  let title = base;
  if (used.has(title.toLowerCase())) title = `${base} · ${roll.id}`;
  if (used.has(title.toLowerCase())) title = `${base} · ${roll.id} · ${randomUUID().slice(0, 8)}`;

  const now = new Date();
  const created = await tx.branchWork.create({
    data: {
      branchId: sold.branchId,
      title,
      note: `پارچە لەسەر ڕەف نەماوە. لە تۆپی ${roll.id} پارچە ببڕە.\n${marker}`,
      requirement: 'required',
      status: 'open',
      assignedAt: now,
      allowedSeconds: 15 * 60,
      timerAccumulatedSeconds: 0,
      timerEvents: [],
    },
  });
  return { id: created.id, created: true };
}

/** Drop an unstarted cut task once this design has a shelf piece again, or no roll left. */
export async function closeRollCutIfShelfHasPieces(tx: Prisma.TransactionClient, itemId: string) {
  const item = await tx.inventoryItem.findUnique({ where: { id: itemId } });
  if (!item || item.isPiecePackage) return;
  if (item.type !== 'PIECE' && item.type !== 'REMANENT') return;

  const family = await tx.inventoryItem.findMany({
    where: {
      branchId: item.branchId,
      code: item.code,
      colorId: item.colorId,
      isArchived: false,
    },
  });
  const stillNeedsCut = rollToCutWhenPiecesAreGone(
    family.map((row) => ({
      id: row.id,
      type: row.type,
      designCode: row.designCode,
      quantity: row.quantity,
      meters: row.meters ? row.meters.toString() : 0,
      isPiecePackage: row.isPiecePackage,
    })),
    item.designCode
  );
  if (stillNeedsCut) return;

  await completeOpenRollCutWork(tx, {
    id: item.id,
    branchId: item.branchId,
    code: item.code,
    designCode: item.designCode,
    colorId: item.colorId,
    type: 'PIECE',
    quantity: item.quantity,
    meters: item.meters,
    isPiecePackage: false,
  });
}

/** Close an unstarted cut task once a shelf piece exists again. */
export async function completeOpenRollCutWork(tx: Prisma.TransactionClient, piece: StockItem) {
  if (piece.type !== 'PIECE' || piece.isPiecePackage) return;
  const marker = rollCutMarker(piece);
  const now = new Date();
  await tx.branchWork.updateMany({
    where: {
      branchId: piece.branchId,
      status: { in: ['listed', 'open'] },
      note: { contains: marker },
    },
    data: {
      status: 'completed',
      completedAt: now,
    },
  });
}
