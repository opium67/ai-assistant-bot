export type PendingDeleteEntity = "task" | "reminder" | "note";

export interface PendingDeleteAction {
  entity: PendingDeleteEntity;
  userId: number;
  chatId: number;
  /** Resolved target id (task/reminder/note). */
  targetId: number;
  preview: string;
  expiresAt: number;
}

const PENDING_TTL_MS = 5 * 60 * 1000;
const pendingByUser = new Map<number, PendingDeleteAction>();

function purgeExpired(): void {
  const now = Date.now();
  for (const [userId, action] of pendingByUser) {
    if (action.expiresAt <= now) pendingByUser.delete(userId);
  }
}

export function needsDeleteConfirmation(opts: {
  id?: number | "last";
  query?: string;
}): boolean {
  if (opts.id !== undefined) return false;
  return Boolean(opts.query?.trim());
}

export function setPendingDelete(
  userId: number,
  action: Omit<PendingDeleteAction, "expiresAt">
): PendingDeleteAction {
  purgeExpired();
  const full: PendingDeleteAction = {
    ...action,
    expiresAt: Date.now() + PENDING_TTL_MS,
  };
  pendingByUser.set(userId, full);
  return full;
}

export function getPendingDelete(userId: number): PendingDeleteAction | null {
  purgeExpired();
  const action = pendingByUser.get(userId);
  if (!action) return null;
  if (action.expiresAt <= Date.now()) {
    pendingByUser.delete(userId);
    return null;
  }
  return action;
}

export function clearPendingDelete(userId: number): void {
  pendingByUser.delete(userId);
}

export function hasPendingDelete(userId: number): boolean {
  return getPendingDelete(userId) !== null;
}

export interface PendingClarify {
  transcript: string;
  chatId: number;
  expiresAt: number;
}

const clarifyByUser = new Map<number, PendingClarify>();

export function setPendingClarify(
  userId: number,
  transcript: string,
  chatId: number
): void {
  clarifyByUser.set(userId, {
    transcript,
    chatId,
    expiresAt: Date.now() + PENDING_TTL_MS,
  });
}

export function getPendingClarify(userId: number): PendingClarify | null {
  const item = clarifyByUser.get(userId);
  if (!item) return null;
  if (item.expiresAt <= Date.now()) {
    clarifyByUser.delete(userId);
    return null;
  }
  return item;
}

export function clearPendingClarify(userId: number): void {
  clarifyByUser.delete(userId);
}