import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { prisma } from '../src/lib/prisma';
import { cutPieceForSale } from '../src/lib/pieceCut';
import { cutRollToPiece } from '../src/lib/rollCut';

const branchId = 'ZTST';
const colorName = 'CutSellArchiveBlack';

async function cleanup() {
  await prisma.inventoryItem.deleteMany({ where: { branchId } });
  await prisma.branch.deleteMany({ where: { id: branchId } });
  await prisma.color.deleteMany({ where: { name: colorName } });
}

describe('cut and sell after an archived piece', () => {
  before(cleanup);
  after(async () => {
    await cleanup();
    await prisma.$disconnect();
  });

  it('uses the next free piece and remnant ids when earlier ids are archived', async () => {
    await prisma.branch.create({ data: { id: branchId, code: 'ZTST', name: 'Cut sell archive' } });
    const color = await prisma.color.create({ data: { name: colorName } });
    const roll = await prisma.inventoryItem.create({
      data: {
        id: 'ZTST-001-A-15000-CUTR',
        branchId,
        code: 1,
        designCode: 'a',
        subCode: 15000,
        colorId: color.id,
        type: 'ROLL',
        meters: 10,
        pieceLength: 0,
        quantity: 1,
        costPrice: 15000,
        packageKey: '',
      },
    });

    const first = await cutRollToPiece({
      rollId: roll.id,
      version: roll.version,
      cutMeters: 2.25,
      uniquePiece: true,
    });
    assert.equal(first.pieceItemId, 'ZTST-001-A-15000-CUTP0225-P01');

    await prisma.inventoryItem.update({
      where: { id: first.pieceItemId },
      data: { isArchived: true },
    });
    const rollAfterFirst = await prisma.inventoryItem.findUniqueOrThrow({ where: { id: roll.id } });

    const second = await cutRollToPiece({
      rollId: roll.id,
      version: rollAfterFirst.version,
      cutMeters: 2.25,
      uniquePiece: true,
    });
    assert.equal(second.pieceItemId, 'ZTST-001-A-15000-CUTP0225-P02');

    const piece = await prisma.inventoryItem.findUniqueOrThrow({ where: { id: second.pieceItemId } });
    const firstSplit = await cutPieceForSale({
      pieceId: piece.id,
      version: piece.version,
      soldMeters: 1.5,
    });
    assert.equal(firstSplit.split, true);
    assert.ok(firstSplit.remnantPieceItemId);

    await prisma.inventoryItem.update({
      where: { id: firstSplit.soldPieceItemId },
      data: { isArchived: true },
    });
    await prisma.inventoryItem.update({
      where: { id: firstSplit.remnantPieceItemId! },
      data: { isArchived: true },
    });

    const rollAfterSecond = await prisma.inventoryItem.findUniqueOrThrow({ where: { id: roll.id } });
    const third = await cutRollToPiece({
      rollId: roll.id,
      version: rollAfterSecond.version,
      cutMeters: 2.25,
      uniquePiece: true,
    });
    assert.equal(third.pieceItemId, 'ZTST-001-A-15000-CUTP0225-P03');

    const secondSplit = await cutPieceForSale({
      pieceId: third.pieceItemId,
      version: 0,
      soldMeters: 1.5,
    });
    assert.equal(secondSplit.split, true);
    assert.notEqual(secondSplit.soldPieceItemId, firstSplit.soldPieceItemId);
    assert.notEqual(secondSplit.remnantPieceItemId, firstSplit.remnantPieceItemId);

    const archived = await prisma.inventoryItem.findUniqueOrThrow({ where: { id: first.pieceItemId } });
    assert.equal(archived.isArchived, true);
  });
});
