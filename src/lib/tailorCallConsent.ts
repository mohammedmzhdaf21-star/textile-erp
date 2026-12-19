import { Prisma } from '@prisma/client';
import { prisma } from './prisma';

export const TAILOR_CALL_CONSENT_KEY = 'tailor_call_consent';

export function acceptedTailorIds(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>)
    .filter(([, acceptedAt]) => typeof acceptedAt === 'string' && acceptedAt.trim().length > 0)
    .map(([employeeId]) => employeeId);
}

export function hasAcceptedTailorCall(value: unknown, employeeId: string) {
  return acceptedTailorIds(value).includes(employeeId);
}

export function withAcceptedTailorCall(value: unknown, employeeId: string, acceptedAt: string) {
  const current =
    value && typeof value === 'object' && !Array.isArray(value)
      ? { ...(value as Record<string, unknown>) }
      : {};
  current[employeeId] = acceptedAt;
  return current;
}

export async function readTailorCallConsent() {
  const setting = await prisma.setting.findUnique({ where: { key: TAILOR_CALL_CONSENT_KEY } });
  return setting?.value ?? {};
}

export async function tailorHasAcceptedCall(employeeId: string) {
  return hasAcceptedTailorCall(await readTailorCallConsent(), employeeId);
}

export async function acceptTailorCall(employeeId: string) {
  const current = await readTailorCallConsent();
  const value = withAcceptedTailorCall(current, employeeId, new Date().toISOString());
  await prisma.setting.upsert({
    where: { key: TAILOR_CALL_CONSENT_KEY },
    create: {
      key: TAILOR_CALL_CONSENT_KEY,
      value: value as Prisma.InputJsonValue,
      description: 'Tailors who accepted the closed-phone incoming call procedure',
      updatedById: employeeId,
    },
    update: {
      value: value as Prisma.InputJsonValue,
      updatedById: employeeId,
    },
  });
  return true;
}
