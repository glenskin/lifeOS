/**
 * CRUD по целям, чек-поинтам и операциям.
 *
 * Запись операции проходит независимые проверки на каждом
 * create/update, потому что Dexie схему не валидирует (см. schema.ts):
 * assertSingleOwner, assertProcStepDuration и assertPrecisionDuration —
 * структурные инварианты; shouldCheckPlanning решает, нужна ли ещё
 * проверка вместимости дня
 * (энергия + время) — только когда операция встаёт в день или
 * дорожает в нём, не когда освобождает место или снижает нагрузку.
 */

import { db, assertSingleOwner, assertProcStepDuration, assertPrecisionDuration } from './schema'
import type { Goal, Checkpoint, Operation } from './schema'
import { canAddGoal, checkPlanCapacity, shouldCheckPlanning } from './computed'

/* ────────────────────────────────────────────────────────────
   Цели
   ──────────────────────────────────────────────────────────── */

export type NewGoal = Omit<Goal, 'id'> & { id?: string }

/** Лимит целей относится к активным: черновик или спящая его не задевают. */
export async function createGoal(input: NewGoal): Promise<string> {
  const goal: Goal = { ...input, id: input.id ?? crypto.randomUUID() }
  if (goal.status === 'активна') {
    const check = await canAddGoal(goal.influence)
    if (!check.ok) throw new Error(check.reason)
  }
  await db.goals.add(goal)
  return goal.id
}

export async function getGoal(id: string): Promise<Goal | undefined> {
  return db.goals.get(id)
}

export async function listGoals(): Promise<Goal[]> {
  return db.goals.toArray()
}

export async function updateGoal(id: string, changes: Partial<Omit<Goal, 'id'>>): Promise<void> {
  const count = await db.goals.update(id, changes)
  if (count === 0) throw new Error(`Цель ${id} не найдена`)
}

export type CloseOutcome = 'завершена' | 'закрыта_без_достижения' | 'спящая'

/** Закрытие — штатный способ уйти от цели. Чек-поинты и операции не трогает. */
export async function closeGoal(id: string, outcome: CloseOutcome, reason: string | null): Promise<void> {
  const count = await db.goals.update(id, {
    status: outcome,
    closedAt: new Date().toISOString().slice(0, 10),
    closeReason: reason,
  })
  if (count === 0) throw new Error(`Цель ${id} не найдена`)
}

/**
 * Удаляет цель вместе с её чек-поинтами и их операциями.
 * Разрешено только для черновика: у остальных статусов уже есть история,
 * из которой при закрытии рождаются инструкции для следующего прохождения.
 * Уходить от цели — через closeGoal, не через удаление.
 */
export async function deleteGoal(id: string): Promise<void> {
  const goal = await db.goals.get(id)
  if (!goal) throw new Error(`Цель ${id} не найдена`)
  if (goal.status !== 'планируется') {
    throw new Error(
      `Цель ${id} в статусе «${goal.status}»: удалять нельзя, нужно закрыть через closeGoal`,
    )
  }
  await db.transaction('rw', db.goals, db.checkpoints, db.operations, async () => {
    const cps = await db.checkpoints.where('goalId').equals(id).toArray()
    const cpIds = cps.map((c) => c.id)
    if (cpIds.length) {
      await db.operations.where('checkpointId').anyOf(cpIds).delete()
      await db.checkpoints.bulkDelete(cpIds)
    }
    await db.goals.delete(id)
  })
}

/* ────────────────────────────────────────────────────────────
   Чек-поинты
   ──────────────────────────────────────────────────────────── */

export type NewCheckpoint = Omit<Checkpoint, 'id'> & { id?: string }

export async function createCheckpoint(input: NewCheckpoint): Promise<string> {
  const checkpoint: Checkpoint = { ...input, id: input.id ?? crypto.randomUUID() }
  await db.checkpoints.add(checkpoint)
  return checkpoint.id
}

export async function getCheckpoint(id: string): Promise<Checkpoint | undefined> {
  return db.checkpoints.get(id)
}

export async function listCheckpointsByGoal(goalId: string): Promise<Checkpoint[]> {
  return db.checkpoints.where('goalId').equals(goalId).sortBy('idx')
}

export async function updateCheckpoint(
  id: string,
  changes: Partial<Omit<Checkpoint, 'id'>>,
): Promise<void> {
  const count = await db.checkpoints.update(id, changes)
  if (count === 0) throw new Error(`Чек-поинт ${id} не найден`)
}

/** Удаляет чек-поинт вместе с принадлежащими ему операциями. */
export async function deleteCheckpoint(id: string): Promise<void> {
  await db.transaction('rw', db.checkpoints, db.operations, async () => {
    await db.operations.where('checkpointId').equals(id).delete()
    await db.checkpoints.delete(id)
  })
}

/* ────────────────────────────────────────────────────────────
   Операции. Владелец — ровно один из checkpointId/cycleDayId/procStepId.
   ──────────────────────────────────────────────────────────── */

export type NewOperation = Omit<Operation, 'id'> & { id?: string }

export async function createOperation(input: NewOperation): Promise<string> {
  const op: Operation = { ...input, id: input.id ?? crypto.randomUUID() }
  assertSingleOwner(op)
  assertProcStepDuration(op)
  assertPrecisionDuration(op)
  if (op.plannedFor !== null && op.window !== null) {
    const check = await checkPlanCapacity(op, op.plannedFor, op.window)
    if (!check.ok) throw new Error(check.reason)
  }
  await db.operations.add(op)
  return op.id
}

export async function getOperation(id: string): Promise<Operation | undefined> {
  return db.operations.get(id)
}

export async function listOperationsByCheckpoint(checkpointId: string): Promise<Operation[]> {
  return db.operations.where('checkpointId').equals(checkpointId).toArray()
}

export async function listOperationsByCycleDay(cycleDayId: string): Promise<Operation[]> {
  return db.operations.where('cycleDayId').equals(cycleDayId).toArray()
}

export async function listOperationsByPlannedDate(plannedFor: string): Promise<Operation[]> {
  return db.operations.where('plannedFor').equals(plannedFor).toArray()
}

export async function updateOperation(
  id: string,
  changes: Partial<Omit<Operation, 'id'>>,
): Promise<void> {
  const existing = await db.operations.get(id)
  if (!existing) throw new Error(`Операция ${id} не найдена`)
  const merged: Operation = { ...existing, ...changes }
  assertSingleOwner(merged)
  assertProcStepDuration(merged)
  assertPrecisionDuration(merged)
  if (shouldCheckPlanning(existing, changes) && merged.plannedFor !== null && merged.window !== null) {
    const check = await checkPlanCapacity(merged, merged.plannedFor, merged.window)
    if (!check.ok) throw new Error(check.reason)
  }
  await db.operations.update(id, changes)
}

export async function deleteOperation(id: string): Promise<void> {
  await db.operations.delete(id)
}
