import { BRANCH_CODE_BY_ID } from './inventoryCodes';
import type { BranchCode } from './taskSettings';
import { completeCuttingTasksApi, notifyTasksUpdated } from './tasksApi';

export const completeCuttingTasksAfterRollToPiece = async (input: {
  rollItemId: string;
  branchId: string;
  code: number;
  colorName?: string;
  newPieceId: string;
}) => {
  const branch = BRANCH_CODE_BY_ID[input.branchId] as BranchCode | undefined;
  if (!branch) return [];

  const tasks = await completeCuttingTasksApi({
    branch,
    rollItemId: input.rollItemId,
    code: input.code,
    colorName: input.colorName,
  });

  notifyTasksUpdated();
  return tasks;
};
