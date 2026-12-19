import bcrypt from 'bcryptjs';
import { EmployeeApprovalStatus, Prisma, UserRole } from '@prisma/client';
import { prisma } from './prisma';
import {
  DEFAULT_EMPLOYEE_SECTIONS,
  EmployeeSectionKey,
  parseAllowedSections,
  roleHasFixedFullAccess,
  roleHasFullAccess,
  DEFAULT_OWNER_SECTIONS,
  DEFAULT_TAILOR_SECTIONS,
} from './employeeSections';
import { markRegistrationNotificationsRead } from './notifications';

const SALT_ROUNDS = 10;

export type EmployeePublic = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  isActive: boolean;
  approvalStatus: EmployeeApprovalStatus;
  assignedWork: string | null;
  isTailor: boolean;
  canEditInventory: boolean;
  registrationNote: string | null;
  allowedSections: EmployeeSectionKey[] | null;
  branchIds: string[];
  lastLoginAt: string | null;
  createdAt: string;
};

const formatEmployee = (employee: {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  isActive: boolean;
  approvalStatus: EmployeeApprovalStatus;
  assignedWork: string | null;
  isTailor: boolean;
  canEditInventory: boolean;
  registrationNote: string | null;
  allowedSections: unknown;
  lastLoginAt: Date | null;
  createdAt: Date;
  branches: Array<{ branchId: string; isActive: boolean }>;
}): EmployeePublic => ({
  id: employee.id,
  name: employee.name,
  email: employee.email,
  phone: employee.phone,
  role: employee.role,
  isActive: employee.isActive,
  approvalStatus: employee.approvalStatus,
  assignedWork: employee.assignedWork,
  isTailor: employee.isTailor,
  canEditInventory: roleHasFullAccess(employee.role) || employee.canEditInventory,
  registrationNote: employee.registrationNote,
  allowedSections: roleHasFixedFullAccess(employee.role)
    ? null
    : parseAllowedSections(employee.allowedSections),
  branchIds: employee.branches.filter((link) => link.isActive).map((link) => link.branchId),
  lastLoginAt: employee.lastLoginAt?.toISOString() ?? null,
  createdAt: employee.createdAt.toISOString(),
});

const employeeInclude = {
  branches: {
    where: { isActive: true },
    select: { branchId: true, isActive: true },
  },
} satisfies Prisma.EmployeeInclude;

export async function listEmployees() {
  const employees = await prisma.employee.findMany({
    where: { deletedAt: null },
    include: employeeInclude,
    orderBy: [{ role: 'asc' }, { name: 'asc' }],
  });
  return employees.map(formatEmployee);
}

export async function listPendingEmployees() {
  const employees = await prisma.employee.findMany({
    where: { deletedAt: null, approvalStatus: 'PENDING' },
    include: employeeInclude,
    orderBy: { createdAt: 'asc' },
  });
  return employees.map(formatEmployee);
}

export async function listBranches() {
  return prisma.branch.findMany({
    where: { isActive: true, deletedAt: null },
    select: { id: true, code: true, name: true },
    orderBy: { id: 'asc' },
  });
}

export async function getEmployeeById(id: string) {
  const employee = await prisma.employee.findFirst({
    where: { id, deletedAt: null },
    include: employeeInclude,
  });
  if (!employee) return null;
  return formatEmployee(employee);
}

export async function createEmployee(input: {
  name: string;
  email: string;
  password: string;
  phone?: string;
  role: UserRole;
  assignedWork?: string;
  isTailor?: boolean;
  canEditInventory?: boolean;
  allowedSections?: EmployeeSectionKey[];
  branchIds?: string[];
  performedById: string;
  performedByEmail: string;
}) {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.employee.findUnique({ where: { email } });
  if (existing && !existing.deletedAt) {
    throw new Error('An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);
  const sections = roleHasFixedFullAccess(input.role)
    ? null
    : [
        ...(input.allowedSections ??
          (input.role === 'TAILOR'
            ? DEFAULT_TAILOR_SECTIONS
            : input.role === 'OWNER'
              ? DEFAULT_OWNER_SECTIONS
              : DEFAULT_EMPLOYEE_SECTIONS)),
      ];
  if (input.role === 'TAILOR' && sections && !sections.includes('tailors')) {
    sections.push('tailors');
  }

  const employee = await prisma.employee.create({
    data: {
      name: input.name.trim(),
      email,
      phone: input.phone?.trim() || null,
      role: input.role,
      passwordHash,
      isActive: true,
      approvalStatus: 'APPROVED',
      assignedWork: input.assignedWork?.trim() || null,
      isTailor: input.role === 'TAILOR' || input.isTailor === true,
      canEditInventory: roleHasFullAccess(input.role) ? false : input.canEditInventory === true,
      allowedSections: sections === null ? Prisma.DbNull : sections,
      branches: input.branchIds?.length
        ? {
            create: input.branchIds.map((branchId) => ({ branchId })),
          }
        : undefined,
    },
    include: employeeInclude,
  });

  await prisma.auditLog.create({
    data: {
      entityType: 'Employee',
      entityId: employee.id,
      action: 'CREATE',
      performedById: input.performedById,
      performedByEmail: input.performedByEmail,
      changes: {
        email: employee.email,
        role: employee.role,
        allowedSections: sections,
        canEditInventory: employee.canEditInventory,
        approvalStatus: employee.approvalStatus,
      },
    },
  });

  return formatEmployee(employee);
}

export async function updateEmployee(
  id: string,
  input: {
    name?: string;
    phone?: string | null;
    role?: UserRole;
    assignedWork?: string | null;
    isTailor?: boolean;
    canEditInventory?: boolean;
    allowedSections?: EmployeeSectionKey[] | null;
    branchIds?: string[];
    isActive?: boolean;
    password?: string;
    performedById: string;
    performedByEmail: string;
  }
) {
  const existing = await prisma.employee.findFirst({
    where: { id, deletedAt: null },
    include: employeeInclude,
  });
  if (!existing) {
    throw new Error('Employee not found');
  }

  const nextRole = input.role ?? existing.role;
  let nextSections: EmployeeSectionKey[] | null = null;
  if (roleHasFixedFullAccess(nextRole)) {
    nextSections = null;
  } else if (input.allowedSections !== undefined) {
    nextSections =
      input.allowedSections ??
      (nextRole === 'OWNER' ? DEFAULT_OWNER_SECTIONS : DEFAULT_EMPLOYEE_SECTIONS);
  } else if (nextRole === 'OWNER') {
    nextSections = parseAllowedSections(existing.allowedSections) ?? DEFAULT_OWNER_SECTIONS;
  } else {
    nextSections = parseAllowedSections(existing.allowedSections) ?? DEFAULT_EMPLOYEE_SECTIONS;
  }
  if (nextRole === 'TAILOR' && nextSections && !nextSections.includes('tailors')) {
    nextSections = [...nextSections, 'tailors'];
  }

  const data: Prisma.EmployeeUpdateInput = {
    name: input.name?.trim() ?? undefined,
    phone: input.phone === undefined ? undefined : input.phone?.trim() || null,
    role: input.role,
    assignedWork: input.assignedWork === undefined ? undefined : input.assignedWork?.trim() || null,
    isTailor: nextRole === 'TAILOR' ? true : input.isTailor,
    ...(input.canEditInventory === undefined
      ? {}
      : { canEditInventory: roleHasFullAccess(nextRole) ? false : input.canEditInventory === true }),
    allowedSections: nextSections === null ? Prisma.DbNull : nextSections,
    isActive: input.isActive,
  };

  if (input.password) {
    data.passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);
  }

  const employee = await prisma.employee.update({
    where: { id },
    data,
    include: employeeInclude,
  });

  if (input.branchIds) {
    await prisma.branchEmployee.updateMany({
      where: { employeeId: id, isActive: true },
      data: { isActive: false, deactivatedAt: new Date() },
    });
    for (const branchId of input.branchIds) {
      await prisma.branchEmployee.upsert({
        where: { branchId_employeeId: { branchId, employeeId: id } },
        create: { branchId, employeeId: id },
        update: { isActive: true, deactivatedAt: null },
      });
    }
  }

  const refreshed = await prisma.employee.findFirstOrThrow({
    where: { id },
    include: employeeInclude,
  });

  await prisma.auditLog.create({
    data: {
      entityType: 'Employee',
      entityId: id,
      action: 'UPDATE',
      performedById: input.performedById,
      performedByEmail: input.performedByEmail,
      changes: {
        role: refreshed.role,
        isActive: refreshed.isActive,
        allowedSections: nextSections,
        canEditInventory: refreshed.canEditInventory,
      },
    },
  });

  return formatEmployee(refreshed);
}

export async function deleteEmployee(
  id: string,
  input: {
    performedById: string;
    performedByEmail: string;
  }
) {
  if (id === input.performedById) {
    throw new Error('You cannot delete your own account');
  }

  const existing = await prisma.employee.findFirst({
    where: { id, deletedAt: null },
    include: employeeInclude,
  });
  if (!existing) {
    throw new Error('Employee not found');
  }

  if (existing.role === 'ADMIN' || existing.role === 'OWNER') {
    const otherAccountAdmins = await prisma.employee.count({
      where: {
        role: { in: ['ADMIN', 'OWNER'] },
        deletedAt: null,
        isActive: true,
        id: { not: id },
      },
    });
    if (otherAccountAdmins === 0) {
      throw new Error('Cannot delete the last active admin account');
    }
  }

  const now = new Date();
  const tombstoneEmail = `deleted.${existing.id}.${now.getTime()}@removed.local`;

  await prisma.$transaction([
    prisma.session.updateMany({
      where: { employeeId: id, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.deviceSignInRequest.deleteMany({
      where: { employeeId: id },
    }),
    prisma.branchEmployee.updateMany({
      where: { employeeId: id, isActive: true },
      data: { isActive: false, deactivatedAt: now },
    }),
    prisma.employee.update({
      where: { id },
      data: {
        deletedAt: now,
        isActive: false,
        email: tombstoneEmail,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    }),
    prisma.auditLog.create({
      data: {
        entityType: 'Employee',
        entityId: id,
        action: 'DELETE',
        performedById: input.performedById,
        performedByEmail: input.performedByEmail,
        changes: {
          name: existing.name,
          email: existing.email,
          role: existing.role,
        },
      },
    }),
  ]);

  return { success: true };
}

export async function getEmployeeAuthProfile(employeeId: string) {
  const employee = await prisma.employee.findFirst({
    where: {
      id: employeeId,
      deletedAt: null,
      isActive: true,
    },
    include: employeeInclude,
  });
  if (!employee) return null;
  return formatEmployee(employee);
}

export async function approveEmployee(
  id: string,
  input: {
    branchIds?: string[];
    allowedSections?: EmployeeSectionKey[];
    assignedWork?: string;
    performedById: string;
    performedByEmail: string;
  }
) {
  const existing = await prisma.employee.findFirst({
    where: { id, deletedAt: null, approvalStatus: 'PENDING' },
    include: employeeInclude,
  });
  if (!existing) {
    throw new Error('Pending registration not found');
  }

  const sections = input.allowedSections ?? DEFAULT_EMPLOYEE_SECTIONS;

  await prisma.employee.update({
    where: { id },
    data: {
      approvalStatus: 'APPROVED',
      approvedAt: new Date(),
      approvedById: input.performedById,
      assignedWork: input.assignedWork?.trim() || existing.assignedWork,
      allowedSections: sections,
    },
  });

  if (input.branchIds?.length) {
    await prisma.branchEmployee.updateMany({
      where: { employeeId: id, isActive: true },
      data: { isActive: false, deactivatedAt: new Date() },
    });
    for (const branchId of input.branchIds) {
      await prisma.branchEmployee.upsert({
        where: { branchId_employeeId: { branchId, employeeId: id } },
        create: { branchId, employeeId: id },
        update: { isActive: true, deactivatedAt: null },
      });
    }
  }

  await markRegistrationNotificationsRead(id);

  await prisma.auditLog.create({
    data: {
      entityType: 'Employee',
      entityId: id,
      action: 'UPDATE',
      performedById: input.performedById,
      performedByEmail: input.performedByEmail,
      changes: { approvalStatus: 'APPROVED' },
    },
  });

  const refreshed = await prisma.employee.findFirstOrThrow({
    where: { id },
    include: employeeInclude,
  });
  return formatEmployee(refreshed);
}

export async function rejectEmployee(
  id: string,
  input: {
    performedById: string;
    performedByEmail: string;
    reason?: string;
  }
) {
  const existing = await prisma.employee.findFirst({
    where: { id, deletedAt: null, approvalStatus: 'PENDING' },
  });
  if (!existing) {
    throw new Error('Pending registration not found');
  }

  await prisma.employee.update({
    where: { id },
    data: {
      approvalStatus: 'REJECTED',
      approvedAt: new Date(),
      approvedById: input.performedById,
      registrationNote: input.reason?.trim()
        ? `${existing.registrationNote ?? ''}\nRejection: ${input.reason.trim()}`.trim()
        : existing.registrationNote,
    },
  });

  await markRegistrationNotificationsRead(id);

  await prisma.auditLog.create({
    data: {
      entityType: 'Employee',
      entityId: id,
      action: 'UPDATE',
      performedById: input.performedById,
      performedByEmail: input.performedByEmail,
      changes: { approvalStatus: 'REJECTED' },
    },
  });

  return { success: true };
}
