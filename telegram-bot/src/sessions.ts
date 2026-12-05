export type ControlSession =
  | { kind: 'idle' }
  | { kind: 'await_branch_name' }
  | { kind: 'await_remove_branch_name' }
  | { kind: 'await_work_branch' }
  | { kind: 'await_work_title'; branchName: string }
  | { kind: 'await_remove_work_branch' }
  | { kind: 'await_remove_work_title'; branchName: string };

const sessions = new Map<string, ControlSession>();

export function getControlSession(userId: number | string): ControlSession {
  return sessions.get(String(userId)) || { kind: 'idle' };
}

export function setControlSession(userId: number | string, session: ControlSession): void {
  if (session.kind === 'idle') {
    sessions.delete(String(userId));
    return;
  }
  sessions.set(String(userId), session);
}

export function clearControlSession(userId: number | string): void {
  sessions.delete(String(userId));
}
