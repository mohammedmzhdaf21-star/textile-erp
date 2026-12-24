import crypto from 'crypto';
import { prisma } from './prisma';
import { notifyAdminsOfDeviceSignIn } from './notifications';

export type DeviceSignInPublic = {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  employeeRole: string;
  deviceLabel: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
};

export type SignedInDevicePublic = {
  id: string;
  requestId: string | null;
  sessionId: string | null;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  employeeRole: string;
  deviceKey: string | null;
  deviceLabel: string;
  userAgent: string | null;
  ipAddress: string | null;
  signedIn: boolean;
  approved: boolean;
  lastSeenAt: string;
  canRemove: boolean;
};

export const roleRequiresDeviceSignInApproval = (role: string) => role !== 'ADMIN';

export function hashDeviceKey(deviceId: string) {
  return crypto.createHash('sha256').update(deviceId.trim()).digest('hex');
}

export function readDeviceId(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function summarizeUserAgent(userAgent?: string | null) {
  if (!userAgent?.trim()) return 'Unknown device';
  const ua = userAgent.trim();
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Linux/i.test(ua)) return 'Linux computer';
  if (ua.length <= 80) return ua;
  return `${ua.slice(0, 77)}...`;
}

const formatRequest = (request: {
  id: string;
  employeeId: string;
  deviceLabel: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: Date;
  employee: { name: string; email: string; role: string };
}): DeviceSignInPublic => ({
  id: request.id,
  employeeId: request.employeeId,
  employeeName: request.employee.name,
  employeeEmail: request.employee.email,
  employeeRole: request.employee.role,
  deviceLabel: request.deviceLabel,
  userAgent: request.userAgent,
  ipAddress: request.ipAddress,
  status: request.status,
  createdAt: request.createdAt.toISOString(),
});

export async function ensureDeviceSignInApproved(input: {
  employeeId: string;
  role: string;
  name: string;
  email: string;
  deviceId?: string;
  userAgent?: string;
  ipAddress?: string;
}) {
  if (!roleRequiresDeviceSignInApproval(input.role)) {
    return { approved: true as const };
  }

  if (!input.deviceId?.trim()) {
    throw new Error('Device identification is required to sign in');
  }

  const deviceKey = hashDeviceKey(input.deviceId);
  const existing = await prisma.deviceSignInRequest.findUnique({
    where: {
      employeeId_deviceKey: {
        employeeId: input.employeeId,
        deviceKey,
      },
    },
  });

  if (existing?.status === 'APPROVED') {
    return { approved: true as const };
  }

  if (existing?.status === 'PENDING') {
    return {
      approved: false as const,
      error: 'Sign-in on this device is waiting for administrator approval',
      code: 'DEVICE_SIGN_IN_PENDING',
    };
  }

  const deviceLabel = summarizeUserAgent(input.userAgent);
  const request = await prisma.deviceSignInRequest.upsert({
    where: {
      employeeId_deviceKey: {
        employeeId: input.employeeId,
        deviceKey,
      },
    },
    create: {
      employeeId: input.employeeId,
      deviceKey,
      deviceLabel,
      userAgent: input.userAgent || null,
      ipAddress: input.ipAddress || null,
      status: 'PENDING',
    },
    update: {
      status: 'PENDING',
      deviceLabel,
      userAgent: input.userAgent || null,
      ipAddress: input.ipAddress || null,
      approvedAt: null,
      approvedById: null,
    },
    include: {
      employee: { select: { name: true, email: true, role: true } },
    },
  });

  await notifyAdminsOfDeviceSignIn({
    id: request.id,
    employeeName: input.name,
    employeeEmail: input.email,
    deviceLabel,
  });

  return {
    approved: false as const,
    error:
      'Sign-in request sent to your administrator for this device. Try again after approval.',
    code: 'DEVICE_SIGN_IN_PENDING',
  };
}

export async function assertDeviceStillApproved(input: {
  employeeId: string;
  role: string;
  deviceId?: string;
  deviceKey?: string | null;
}) {
  if (!roleRequiresDeviceSignInApproval(input.role)) {
    return { ok: true as const };
  }

  const deviceKey = input.deviceId?.trim()
    ? hashDeviceKey(input.deviceId)
    : input.deviceKey?.trim() || '';

  if (!deviceKey) {
    return {
      ok: false as const,
      error: 'This device was removed. Sign in again and wait for approval.',
    };
  }

  const existing = await prisma.deviceSignInRequest.findUnique({
    where: {
      employeeId_deviceKey: {
        employeeId: input.employeeId,
        deviceKey,
      },
    },
  });

  if (existing?.status === 'APPROVED') {
    return { ok: true as const };
  }

  return {
    ok: false as const,
    error: 'This device was removed. Sign in again and wait for approval.',
  };
}

export async function listPendingDeviceSignIns() {
  const requests = await prisma.deviceSignInRequest.findMany({
    where: { status: 'PENDING' },
    include: {
      employee: { select: { name: true, email: true, role: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
  return requests.map(formatRequest);
}

export async function listSignedInDevices() {
  const now = new Date();
  const [approved, sessions] = await Promise.all([
    prisma.deviceSignInRequest.findMany({
      where: {
        status: 'APPROVED',
        employee: { deletedAt: null },
      },
      include: {
        employee: { select: { id: true, name: true, email: true, role: true } },
      },
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.session.findMany({
      where: {
        revokedAt: null,
        expiresAt: { gt: now },
        employee: { deletedAt: null },
      },
      include: {
        employee: { select: { id: true, name: true, email: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const devices = new Map<string, SignedInDevicePublic>();

  for (const request of approved) {
    const key = `${request.employeeId}:${request.deviceKey}`;
    devices.set(key, {
      id: request.id,
      requestId: request.id,
      sessionId: null,
      employeeId: request.employeeId,
      employeeName: request.employee.name,
      employeeEmail: request.employee.email,
      employeeRole: request.employee.role,
      deviceKey: request.deviceKey,
      deviceLabel: request.deviceLabel || summarizeUserAgent(request.userAgent),
      userAgent: request.userAgent,
      ipAddress: request.ipAddress,
      signedIn: false,
      approved: true,
      lastSeenAt: (request.approvedAt || request.updatedAt).toISOString(),
      canRemove: request.employee.role !== 'ADMIN',
    });
  }

  for (const session of sessions) {
    const key = session.deviceKey
      ? `${session.employeeId}:${session.deviceKey}`
      : `${session.employeeId}:label:${summarizeUserAgent(session.userAgent)}`;
    const existing = devices.get(key);
    if (existing) {
      existing.signedIn = true;
      existing.sessionId = existing.sessionId || session.id;
      existing.ipAddress = session.ipAddress || existing.ipAddress;
      existing.userAgent = session.userAgent || existing.userAgent;
      if (session.createdAt.toISOString() > existing.lastSeenAt) {
        existing.lastSeenAt = session.createdAt.toISOString();
      }
      continue;
    }

    devices.set(key, {
      id: session.deviceKey
        ? `${session.employeeId}:${session.deviceKey}`
        : `session:${session.id}`,
      requestId: null,
      sessionId: session.id,
      employeeId: session.employeeId,
      employeeName: session.employee.name,
      employeeEmail: session.employee.email,
      employeeRole: session.employee.role,
      deviceKey: session.deviceKey,
      deviceLabel: summarizeUserAgent(session.userAgent),
      userAgent: session.userAgent,
      ipAddress: session.ipAddress,
      signedIn: true,
      approved: session.employee.role === 'ADMIN',
      lastSeenAt: session.createdAt.toISOString(),
      canRemove: session.employee.role !== 'ADMIN',
    });
  }

  return [...devices.values()].sort((left, right) => {
    if (left.signedIn !== right.signedIn) return left.signedIn ? -1 : 1;
    return right.lastSeenAt.localeCompare(left.lastSeenAt);
  });
}

export async function approveDeviceSignIn(id: string, approvedById: string) {
  const existing = await prisma.deviceSignInRequest.findFirst({
    where: { id, status: 'PENDING' },
    include: {
      employee: { select: { name: true, email: true, role: true } },
    },
  });
  if (!existing) {
    throw new Error('Pending sign-in request not found');
  }

  const updated = await prisma.deviceSignInRequest.update({
    where: { id },
    data: {
      status: 'APPROVED',
      approvedAt: new Date(),
      approvedById,
    },
    include: {
      employee: { select: { name: true, email: true, role: true } },
    },
  });

  await prisma.auditLog.create({
    data: {
      entityType: 'DeviceSignInRequest',
      entityId: id,
      action: 'UPDATE',
      performedById: approvedById,
      changes: {
        employeeId: existing.employeeId,
        deviceLabel: existing.deviceLabel,
        status: 'APPROVED',
      },
    },
  });

  return formatRequest(updated);
}

export async function rejectDeviceSignIn(id: string, approvedById: string) {
  const existing = await prisma.deviceSignInRequest.findFirst({
    where: { id, status: 'PENDING' },
  });
  if (!existing) {
    throw new Error('Pending sign-in request not found');
  }

  await prisma.deviceSignInRequest.update({
    where: { id },
    data: {
      status: 'REJECTED',
      approvedAt: new Date(),
      approvedById,
    },
  });

  await prisma.auditLog.create({
    data: {
      entityType: 'DeviceSignInRequest',
      entityId: id,
      action: 'UPDATE',
      performedById: approvedById,
      changes: {
        employeeId: existing.employeeId,
        deviceLabel: existing.deviceLabel,
        status: 'REJECTED',
      },
    },
  });

  return { success: true };
}

export async function removeSignedInDevice(input: {
  id: string;
  removedById: string;
}) {
  const now = new Date();
  const request = await prisma.deviceSignInRequest.findFirst({
    where: { id: input.id },
    include: {
      employee: { select: { id: true, name: true, email: true, role: true } },
    },
  });

  if (request) {
    if (request.employee.role === 'ADMIN') {
      throw new Error('The system admin device stays signed in');
    }

    await prisma.deviceSignInRequest.update({
      where: { id: request.id },
      data: {
        status: 'REJECTED',
        approvedAt: null,
        approvedById: null,
      },
    });
    await prisma.session.updateMany({
      where: {
        employeeId: request.employeeId,
        revokedAt: null,
        OR: [
          { deviceKey: request.deviceKey },
          {
            deviceKey: null,
            userAgent: request.userAgent,
            ipAddress: request.ipAddress,
          },
        ],
      },
      data: { revokedAt: now },
    });

    await prisma.auditLog.create({
      data: {
        entityType: 'DeviceSignInRequest',
        entityId: request.id,
        action: 'UPDATE',
        performedById: input.removedById,
        changes: {
          employeeId: request.employeeId,
          deviceLabel: request.deviceLabel,
          status: 'REMOVED',
        },
      },
    });

    return { success: true };
  }

  const sessionId = input.id.startsWith('session:') ? input.id.slice('session:'.length) : input.id;
  const session = await prisma.session.findFirst({
    where: { id: sessionId, revokedAt: null },
    include: {
      employee: { select: { id: true, role: true } },
    },
  });

  if (!session) {
    throw new Error('Device not found');
  }
  if (session.employee.role === 'ADMIN') {
    throw new Error('The system admin device stays signed in');
  }

  await prisma.session.updateMany({
    where: {
      employeeId: session.employeeId,
      revokedAt: null,
      OR: [
        { id: session.id },
        ...(session.deviceKey
          ? [{ deviceKey: session.deviceKey }]
          : [{ userAgent: session.userAgent }]),
      ],
    },
    data: { revokedAt: now },
  });

  if (session.deviceKey) {
    await prisma.deviceSignInRequest.updateMany({
      where: {
        employeeId: session.employeeId,
        deviceKey: session.deviceKey,
      },
      data: {
        status: 'REJECTED',
        approvedAt: null,
        approvedById: null,
      },
    });
  }

  await prisma.auditLog.create({
    data: {
      entityType: 'DeviceSignInRequest',
      entityId: session.id,
      action: 'UPDATE',
      performedById: input.removedById,
      changes: {
        employeeId: session.employeeId,
        deviceLabel: summarizeUserAgent(session.userAgent),
        status: 'REMOVED',
      },
    },
  });

  return { success: true };
}
