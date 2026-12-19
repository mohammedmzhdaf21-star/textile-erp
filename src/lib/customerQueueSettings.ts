import { Prisma } from '@prisma/client';
import { prisma } from './prisma';

export const CUSTOMER_QUEUE_BRANCH_BAR_KEY = 'customer_queue_branch_bar';

export async function getCustomerQueueBranchBarVisible(): Promise<boolean> {
  const setting = await prisma.setting.findUnique({
    where: { key: CUSTOMER_QUEUE_BRANCH_BAR_KEY },
  });
  if (!setting?.value || typeof setting.value !== 'object') return true;
  const visible = (setting.value as Record<string, unknown>).visible;
  return visible !== false;
}

export async function saveCustomerQueueBranchBarVisible(
  visible: boolean,
  updatedById?: string
): Promise<boolean> {
  const value = { visible };
  await prisma.setting.upsert({
    where: { key: CUSTOMER_QUEUE_BRANCH_BAR_KEY },
    create: {
      key: CUSTOMER_QUEUE_BRANCH_BAR_KEY,
      value: value as unknown as Prisma.InputJsonValue,
      description: 'Whether the customer queue shows the branch selector',
      updatedById: updatedById || null,
    },
    update: {
      value: value as unknown as Prisma.InputJsonValue,
      updatedById: updatedById || null,
    },
  });
  return visible;
}
