import { Prisma } from '@prisma/client';
import { prisma } from './prisma';

export const TAILOR_CALL_SOUNDS = ['chime', 'bell', 'alert', 'knock', 'voice'] as const;
export type TailorCallSound = (typeof TAILOR_CALL_SOUNDS)[number];

export const DEFAULT_TAILOR_CALL_SOUND: TailorCallSound = 'chime';
export const TAILOR_CALL_SOUND_KEY = 'tailor_call_sound';

export function parseTailorCallSound(input: unknown): TailorCallSound | null {
  return typeof input === 'string' && (TAILOR_CALL_SOUNDS as readonly string[]).includes(input)
    ? (input as TailorCallSound)
    : null;
}

export async function getTailorCallSound(): Promise<TailorCallSound> {
  const setting = await prisma.setting.findUnique({ where: { key: TAILOR_CALL_SOUND_KEY } });
  const value = setting?.value;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const parsed = parseTailorCallSound((value as Record<string, unknown>).sound);
    if (parsed) return parsed;
  }
  return DEFAULT_TAILOR_CALL_SOUND;
}

export async function saveTailorCallSound(sound: TailorCallSound, updatedById?: string) {
  const value = { sound };
  await prisma.setting.upsert({
    where: { key: TAILOR_CALL_SOUND_KEY },
    create: {
      key: TAILOR_CALL_SOUND_KEY,
      value: value as unknown as Prisma.InputJsonValue,
      description: 'Sound played when sales calls a tailor',
      updatedById: updatedById || null,
    },
    update: {
      value: value as unknown as Prisma.InputJsonValue,
      updatedById: updatedById || null,
    },
  });
  return sound;
}
