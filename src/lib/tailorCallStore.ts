import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import {
  restoreOpenTailorCalls,
  snapshotOpenTailorCalls,
  type TailorCall,
} from './tailorCall';
import { startTailorCallRinging } from './tailorCallRing';

export const OPEN_TAILOR_CALLS_KEY = 'open_tailor_calls';

export function parseOpenTailorCalls(value: unknown): TailorCall[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const calls = (value as { calls?: unknown }).calls;
  if (!Array.isArray(calls)) return [];
  return calls.flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id.trim() : '';
    const branchId = typeof record.branchId === 'string' ? record.branchId.trim() : '';
    const calledById = typeof record.calledById === 'string' ? record.calledById.trim() : '';
    const calledByName = typeof record.calledByName === 'string' ? record.calledByName.trim() : '';
    const createdAt = typeof record.createdAt === 'string' ? record.createdAt.trim() : '';
    if (!id || !branchId || !calledById || !createdAt) return [];
    return [
      {
        id,
        branchId,
        saleId: typeof record.saleId === 'string' && record.saleId.trim() ? record.saleId.trim() : null,
        calledById,
        calledByName: calledByName || 'Sales',
        createdAt,
      },
    ];
  });
}

export async function persistOpenTailorCalls() {
  const value = { calls: snapshotOpenTailorCalls() };
  await prisma.setting.upsert({
    where: { key: OPEN_TAILOR_CALLS_KEY },
    create: {
      key: OPEN_TAILOR_CALLS_KEY,
      value: value as unknown as Prisma.InputJsonValue,
      description: 'Unanswered tailor calls that should keep ringing',
    },
    update: {
      value: value as unknown as Prisma.InputJsonValue,
    },
  });
}

export async function loadOpenTailorCalls() {
  const setting = await prisma.setting.findUnique({ where: { key: OPEN_TAILOR_CALLS_KEY } });
  const saved = parseOpenTailorCalls(setting?.value ?? {});
  restoreOpenTailorCalls(saved);
  return snapshotOpenTailorCalls();
}

export async function resumeOpenTailorCallRinging() {
  const openCalls = await loadOpenTailorCalls();
  for (const call of openCalls) startTailorCallRinging(call);
  if (openCalls.length > 0) {
    console.log(`Resumed ringing for ${openCalls.length} unanswered tailor call(s).`);
  }
  return openCalls;
}
