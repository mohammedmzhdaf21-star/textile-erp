import { Prisma } from '@prisma/client';
import QRCode from 'qrcode';
import { prisma } from './prisma';
import {
  buildInventoryItemId,
  resolveMeteredInstanceKey,
  resolvePieceInstanceKey,
} from './inventoryCodes';
import { isBelowRemnantThreshold, meterStockUpdateAfterDeduction } from './inventoryRules';
import { completeOpenRollCutWork, pickShelfPiece } from './rollCutTask';

export interface CutRollInput {
  rollId: string;
  version: number;
  cutMeters: number;
  uniquePiece?: boolean;
  qrCodeDataUrl?: string;
  /** Roll-cut task: add to the shelf piece of this family, design, and color, including quantity 0. */
  matchShelfPiece?: boolean;
  /** When set, the cut is stored on this task in the same transaction. */
  taskWorkId?: string;
}

export interface CutRollResult {
  pieceItemId: string;
  qrCodeValue: string;
  qrCodeDataUrl: string | null;
  addedToExisting: boolean;
  createAsRemnant: boolean;
  cutMeters: number;
  pieceLength?: number;
  subCode: number;
  roll: {
    id: string;
    version: number;
    meters: number;
    type: string;
  };
}

const toMoney = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

export async function cutRollToPiece(
  input: CutRollInput,
  performedById?: string,
  performedByEmail?: string
): Promise<CutRollResult> {
  const cutMeters = Number(input.cutMeters.toFixed(2));
  const uniquePiece = input.uniquePiece ?? false;

  if (!Number.isFinite(cutMeters) || cutMeters <= 0) {
    throw new Error('Cut meters must be positive');
  }

  return prisma.$transaction(async (tx) => {
    const roll = await tx.inventoryItem.findUnique({
      where: { id: input.rollId },
      include: { color: true },
    });

    if (!roll) throw new Error('Roll not found');
    if (roll.isArchived) throw new Error('Roll is archived');
    if (roll.type !== 'ROLL' && roll.type !== 'REMANENT') {
      throw new Error('Only rolls and remnants can be cut');
    }
    if (roll.version !== input.version) {
      throw new Error('Roll was modified by another user. Please refresh and try again.');
    }

    const currentMeters = roll.meters ? parseFloat(roll.meters.toString()) : 0;
    if (cutMeters > currentMeters + 0.001) {
      throw new Error(`Cut exceeds available meters. Available: ${currentMeters}m`);
    }

    const subCode = roll.costPrice
      ? parseFloat(roll.costPrice.toString())
      : parseFloat(roll.subCode.toString());
    const createAsRemnant = isBelowRemnantThreshold(cutMeters);

    let existingPiece: {
      id: string;
      version: number;
      quantity: number;
      qrCodeValue: string | null;
      qrCodeDataUrl: string | null;
    } | null = null;
    let matchedPieceLength: number | undefined;

    if (!createAsRemnant && !uniquePiece) {
      const familyPieces = await tx.inventoryItem.findMany({
        where: {
          branchId: roll.branchId,
          colorId: roll.colorId,
          type: 'PIECE',
          code: roll.code,
          designCode: roll.designCode || '',
          isArchived: false,
          isPiecePackage: false,
        },
      });

      if (input.matchShelfPiece) {
        const picked = pickShelfPiece(
          familyPieces.map((item) => ({
            id: item.id,
            pieceLength: parseFloat(item.pieceLength.toString()),
            quantity: item.quantity,
            isPiecePackage: item.isPiecePackage,
          })),
          cutMeters
        );
        const row = picked ? familyPieces.find((item) => item.id === picked.id) : undefined;
        if (row) {
          existingPiece = {
            id: row.id,
            version: row.version,
            quantity: row.quantity,
            qrCodeValue: row.qrCodeValue,
            qrCodeDataUrl: row.qrCodeDataUrl,
          };
          matchedPieceLength = parseFloat(row.pieceLength.toString());
        }
      } else {
        const sameLength = (item: (typeof familyPieces)[number]) => {
          const packageKey = item.packageKey ?? '';
          if (packageKey.startsWith('piece-')) return false;
          return Math.abs(parseFloat(item.pieceLength.toString()) - cutMeters) < 0.001;
        };

        existingPiece =
          familyPieces.filter(sameLength).find((item) => item.quantity === 0) ??
          familyPieces.find(sameLength) ??
          familyPieces
            .filter(
              (item) =>
                Math.abs(parseFloat(item.pieceLength.toString()) - cutMeters) < 0.001 &&
                item.quantity === 0
            )
            .find((item) => !(item.packageKey ?? '').startsWith('piece-')) ??
          familyPieces.find(
            (item) =>
              Math.abs(parseFloat(item.pieceLength.toString()) - cutMeters) < 0.001 &&
              item.quantity === 0
          ) ??
          null;
      }
    }

    let pieceItemId: string;
    let pieceInstanceKey: string | undefined;
    let addedToExisting = false;

    if (existingPiece) {
      pieceItemId = existingPiece.id;
      addedToExisting = true;
    } else {
      if (uniquePiece && !createAsRemnant) {
        const familyPieces = await tx.inventoryItem.findMany({
          where: {
            branchId: roll.branchId,
            colorId: roll.colorId,
            type: 'PIECE',
            code: roll.code,
            designCode: roll.designCode || '',
          },
        });
        pieceInstanceKey = resolvePieceInstanceKey({
          items: familyPieces.map((item) => ({
            id: item.id,
            branchId: item.branchId,
            code: item.code,
            subCode: parseFloat(item.subCode.toString()),
            costPrice: item.costPrice ? parseFloat(item.costPrice.toString()) : undefined,
            colorId: item.colorId,
            type: item.type,
            pieceLength: parseFloat(item.pieceLength.toString()),
            packageKey: item.packageKey,
            isPiecePackage: item.isPiecePackage,
          })),
          branchId: roll.branchId,
          familyCode: roll.code,
          subCode,
          colorId: roll.colorId,
          pieceLength: cutMeters,
        });
      } else if (createAsRemnant) {
        const familyRemnants = await tx.inventoryItem.findMany({
          where: {
            branchId: roll.branchId,
            colorId: roll.colorId,
            type: 'REMANENT',
            code: roll.code,
            designCode: roll.designCode || '',
          },
        });
        const remnantKey = resolveMeteredInstanceKey({
          type: 'REMANENT',
          items: familyRemnants.map((item) => ({
            id: item.id,
            branchId: item.branchId,
            code: item.code,
            subCode: item.subCode,
            costPrice: item.costPrice ?? undefined,
            colorId: item.colorId,
            type: item.type,
            packageKey: item.packageKey,
            designCode: item.designCode,
          })),
          branchId: roll.branchId,
          familyCode: roll.code,
          subCode,
          colorId: roll.colorId,
          designCode: roll.designCode || '',
        });
        pieceInstanceKey = remnantKey || undefined;
      }

      pieceItemId = buildInventoryItemId({
        branchId: roll.branchId,
        familyCode: roll.code,
        subCode,
        colorName: roll.color.name,
        colorId: roll.colorId,
        type: createAsRemnant ? 'REMANENT' : 'PIECE',
        pieceLength: createAsRemnant ? undefined : cutMeters,
        instanceKey: pieceInstanceKey,
        designCode: roll.designCode,
      });

      if ((uniquePiece && !createAsRemnant) || createAsRemnant) {
        let attempt = 0;
        while (attempt < 50) {
          const taken = await tx.inventoryItem.findUnique({ where: { id: pieceItemId } });
          if (!taken) break;
          attempt += 1;
          if (createAsRemnant) {
            const current = pieceInstanceKey?.match(/^remnant-(\d+)$/)?.[1];
            const nextInstance = (current ? Number(current) : 1) + 1;
            pieceInstanceKey = `remnant-${nextInstance}`;
          } else {
            const nextInstance = (pieceInstanceKey?.match(/^piece-(\d+)$/)?.[1]
              ? Number(pieceInstanceKey.match(/^piece-(\d+)$/)![1])
              : 0) + 1;
            pieceInstanceKey = `piece-${nextInstance}`;
          }
          pieceItemId = buildInventoryItemId({
            branchId: roll.branchId,
            familyCode: roll.code,
            subCode,
            colorName: roll.color.name,
            colorId: roll.colorId,
            type: createAsRemnant ? 'REMANENT' : 'PIECE',
            pieceLength: createAsRemnant ? undefined : cutMeters,
            instanceKey: pieceInstanceKey,
            designCode: roll.designCode,
          });
        }
      }
    }

    const remainingMeters = currentMeters - cutMeters;
    const meterUpdate = meterStockUpdateAfterDeduction(roll.type, remainingMeters);
    const rollUpdate = await tx.inventoryItem.updateMany({
      where: {
        id: roll.id,
        version: roll.version,
        isArchived: false,
        meters: { gte: new Prisma.Decimal(cutMeters.toFixed(2)) },
      },
      data: {
        meters: new Prisma.Decimal(meterUpdate.meters.toFixed(2)),
        ...(meterUpdate.type ? { type: meterUpdate.type } : {}),
        version: { increment: 1 },
      },
    });

    if (rollUpdate.count === 0) {
      throw new Error('Roll was modified by another user. Please refresh and try again.');
    }

    const qrCodeValue = pieceItemId;
    const qrCodeDataUrl =
      input.qrCodeDataUrl ??
      (await QRCode.toDataURL(pieceItemId, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 220,
      }));

    if (addedToExisting && existingPiece) {
      const pieceUpdate = await tx.inventoryItem.updateMany({
        where: {
          id: existingPiece.id,
          version: existingPiece.version,
          isArchived: false,
        },
        data: {
          quantity: { increment: 1 },
          ...(input.matchShelfPiece &&
          matchedPieceLength != null &&
          Math.abs(matchedPieceLength - cutMeters) >= 0.001
            ? { pieceLength: new Prisma.Decimal(cutMeters.toFixed(2)) }
            : {}),
          ...(qrCodeDataUrl && !existingPiece.qrCodeDataUrl
            ? { qrCodeValue, qrCodeDataUrl }
            : {}),
          version: { increment: 1 },
        },
      });
      if (pieceUpdate.count === 0) {
        throw new Error('Piece stock was modified by another user. Please refresh and try again.');
      }
    } else {
      const existingId = await tx.inventoryItem.findUnique({ where: { id: pieceItemId } });
      if (existingId) {
        throw new Error(`Inventory item ${pieceItemId} already exists`);
      }

      await tx.inventoryItem.create({
        data: {
          id: pieceItemId,
          branchId: roll.branchId,
          code: roll.code,
          designCode: roll.designCode || '',
          subCode: roll.subCode,
          colorId: roll.colorId,
          type: createAsRemnant ? 'REMANENT' : 'PIECE',
          meters: createAsRemnant ? new Prisma.Decimal(cutMeters.toFixed(2)) : null,
          pieceLength: createAsRemnant
            ? new Prisma.Decimal(0)
            : new Prisma.Decimal(cutMeters.toFixed(2)),
          quantity: 1,
          costPrice: roll.costPrice ?? roll.subCode,
          qrCodeValue,
          qrCodeDataUrl,
          pictureName: roll.id,
          pictureDataUrl: roll.qrCodeDataUrl,
          sourceItemId: roll.id,
          conversionType: createAsRemnant ? 'ROLL_TO_REMANENT' : 'ROLL_TO_PIECE',
          packageKey: pieceInstanceKey ?? '',
        },
      });
    }

    const updatedRoll = await tx.inventoryItem.findUnique({ where: { id: roll.id } });
    if (!updatedRoll) throw new Error('Roll not found after cut');

    if (input.taskWorkId) {
      const saved = await tx.branchWork.updateMany({
        where: { id: input.taskWorkId, rollCutPieceId: null },
        data: { rollCutPieceId: pieceItemId },
      });
      if (saved.count !== 1) {
        throw new Error('This task already saved a cut');
      }
    }

    if (!createAsRemnant) {
      await completeOpenRollCutWork(tx, {
        id: pieceItemId,
        branchId: roll.branchId,
        code: roll.code,
        designCode: roll.designCode || '',
        colorId: roll.colorId,
        type: 'PIECE',
        quantity: 1,
        meters: null,
        isPiecePackage: false,
      });
    }

    await tx.auditLog.create({
      data: {
        entityType: 'InventoryItem',
        entityId: roll.id,
        action: 'UPDATE',
        performedById: performedById || null,
        performedByEmail: performedByEmail || null,
        branchId: roll.branchId,
        changes: {
          rollCut: true,
          cutMeters,
          pieceItemId,
          createAsRemnant,
          addedToExisting,
        } as Prisma.InputJsonValue,
      },
    });

    return {
      pieceItemId,
      qrCodeValue,
      qrCodeDataUrl,
      addedToExisting,
      createAsRemnant,
      cutMeters,
      pieceLength: createAsRemnant ? undefined : cutMeters,
      subCode,
      roll: {
        id: updatedRoll.id,
        version: updatedRoll.version,
        meters: updatedRoll.meters ? parseFloat(updatedRoll.meters.toString()) : 0,
        type: updatedRoll.type,
      },
    };
  });
}
