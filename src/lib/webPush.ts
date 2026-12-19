import * as webpush from 'web-push';
import { prisma } from './prisma';
import { getTailorCallSound } from './tailorCallSound';

export type PushPayload = {
  title: string;
  body: string;
  tag: string;
  url: string;
  callId?: string;
  sound?: string;
  web_push?: number;
  notification?: {
    title: string;
    body: string;
    navigate: string;
    silent: boolean;
    app_badge?: string;
  };
};

function shopOrigin() {
  return (process.env.ERP_PUBLIC_URL || 'https://43.224.33.201').replace(/\/$/, '');
}

type VapidKeys = {
  publicKey: string;
  privateKey: string;
};

const VAPID_SETTING_KEY = 'vapid_keys';

let cachedKeys: VapidKeys | null = null;

const readEnvKeys = (): VapidKeys | null => {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey };
};

export async function getVapidKeys(): Promise<VapidKeys> {
  if (cachedKeys) return cachedKeys;

  const fromEnv = readEnvKeys();
  if (fromEnv) {
    cachedKeys = fromEnv;
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@textile.com',
      fromEnv.publicKey,
      fromEnv.privateKey
    );
    return fromEnv;
  }

  const stored = await prisma.setting.findUnique({ where: { key: VAPID_SETTING_KEY } });
  const value = stored?.value;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (typeof record.publicKey === 'string' && typeof record.privateKey === 'string') {
      cachedKeys = { publicKey: record.publicKey, privateKey: record.privateKey };
      webpush.setVapidDetails(
        process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@textile.com',
        cachedKeys.publicKey,
        cachedKeys.privateKey
      );
      return cachedKeys;
    }
  }

  const generated = webpush.generateVAPIDKeys();
  await prisma.setting.upsert({
    where: { key: VAPID_SETTING_KEY },
    update: { value: generated },
    create: {
      key: VAPID_SETTING_KEY,
      value: generated,
      description: 'Web Push keys for closed-device shop notifications',
    },
  });
  cachedKeys = generated;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@textile.com',
    generated.publicKey,
    generated.privateKey
  );
  return generated;
}

export function parsePushSubscription(input: unknown): {
  endpoint: string;
  p256dh: string;
  auth: string;
} | null {
  if (!input || typeof input !== 'object') return null;
  const record = input as Record<string, unknown>;
  const endpoint = typeof record.endpoint === 'string' ? record.endpoint.trim() : '';
  const keys = record.keys && typeof record.keys === 'object' ? (record.keys as Record<string, unknown>) : null;
  const p256dh = typeof keys?.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = typeof keys?.auth === 'string' ? keys.auth.trim() : '';
  if (!endpoint.startsWith('https://') || !p256dh || !auth) return null;
  return { endpoint, p256dh, auth };
}

export async function savePushSubscription(input: {
  employeeId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
}) {
  return prisma.pushSubscription.upsert({
    where: { endpoint: input.endpoint },
    update: {
      employeeId: input.employeeId,
      p256dh: input.p256dh,
      auth: input.auth,
      userAgent: input.userAgent ?? null,
    },
    create: {
      employeeId: input.employeeId,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      userAgent: input.userAgent ?? null,
    },
  });
}

export async function deletePushSubscription(employeeId: string, endpoint: string) {
  await prisma.pushSubscription.deleteMany({
    where: { employeeId, endpoint },
  });
}

export function tailorCallPushPayload(
  call: { id: string; calledByName: string },
  sound = 'chime',
  ring = 1
): PushPayload {
  const title = 'پەیوەندی هاتوو';
  const body = `Sales is calling. Called by ${call.calledByName}`;
  return {
    title,
    body,
    tag: `tailor-call-${call.id}-${ring}`,
    url: '/incoming-call',
    callId: call.id,
    sound,
    web_push: 8030,
    notification: {
      title,
      body,
      navigate: `${shopOrigin()}/incoming-call`,
      silent: false,
      app_badge: '1',
    },
  };
}

export async function sendPushToEmployees(employeeIds: string[], payload: PushPayload) {
  if (employeeIds.length === 0) return { sent: 0, removed: 0 };
  await getVapidKeys();
  const subscriptions = await prisma.pushSubscription.findMany({
    where: { employeeId: { in: employeeIds } },
  });

  let sent = 0;
  let removed = 0;
  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          JSON.stringify(payload),
          { TTL: 20, urgency: 'high' }
        );
        sent += 1;
      } catch (error) {
        const status = typeof error === 'object' && error && 'statusCode' in error ? Number(error.statusCode) : 0;
        if (status === 404 || status === 410) {
          await prisma.pushSubscription.delete({ where: { id: subscription.id } }).catch(() => undefined);
          removed += 1;
          return;
        }
        console.error('Failed to send a shop notification', status || error);
      }
    })
  );
  return { sent, removed };
}

export async function sendTailorCallPush(call: { id: string; calledByName: string }, ring = 1) {
  const tailors = await prisma.employee.findMany({
    where: { isTailor: true, isActive: true, deletedAt: null },
    select: { id: true },
  });
  const sound = await getTailorCallSound();
  return sendPushToEmployees(
    tailors.map((tailor) => tailor.id),
    tailorCallPushPayload(call, sound, ring)
  );
}
