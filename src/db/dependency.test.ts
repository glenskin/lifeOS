/**
 * Автономный интервал — второе поле у зависимости между операциями
 * (docs/vault/Время.md#АВТОНОМНЫЙ_ИНТЕРВАЛ, docs/vault/Операции.md#
 * Последовательные_операции; задача 3, часть 3). Время между двумя
 * действиями идёт само — стирка, духовка, срок изготовления во
 * внешней системе — расход энергии у обеих операций обычный, сам
 * интервал не стоит ничего и не занимает окно.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import type { Goal, Checkpoint, Operation } from './schema'
import { WINDOWS, PROFILE_WINDOWS } from './seed'
import { createGoal, createCheckpoint, createOperation, updateOperation } from './repo'
import { isOperationAvailable, listTodayOperations } from './computed'

beforeEach(async () => {
  await Promise.all([
    db.goals.clear(),
    db.checkpoints.clear(),
    db.operations.clear(),
    db.days.clear(),
    db.windows.clear(),
    db.profileWindows.clear(),
  ])
  await db.windows.bulkPut(WINDOWS)
  await db.profileWindows.bulkPut(PROFILE_WINDOWS)
})

function goalInput(overrides: Partial<Goal> = {}): Omit<Goal, 'id'> {
  return {
    directiveId: 1,
    title: 'Тестовая цель',
    essence: '',
    status: 'планируется',
    phase: 'разведка',
    influence: 'улучшение',
    horizon: null,
    startDeadline: null,
    reconStopRule: null,
    killCriteria: null,
    createdAt: '2026-01-01',
    closedAt: null,
    closeReason: null,
    ...overrides,
  }
}

function checkpointInput(goalId: string, overrides: Partial<Checkpoint> = {}): Omit<Checkpoint, 'id'> {
  return {
    goalId,
    idx: 0,
    title: 'Тестовый чек-поинт',
    plannedAt: null,
    actualAt: null,
    replicantOf: null,
    ...overrides,
  }
}

function operationInput(
  checkpointId: string,
  overrides: Partial<Omit<Operation, 'id'>> = {},
): Omit<Operation, 'id'> {
  return {
    checkpointId,
    cycleDayId: null,
    procStepId: null,
    placeId: null,
    contactId: null,
    code: 'op-1',
    title: 'Тестовая операция',
    kind: 'действие',
    status: 'не_начата',
    energyCost: 1,
    precision: false,
    effort: false,
    microVersion: null,
    afterId: null,
    notBeforeMin: null,
    templateOpId: null,
    overrideKind: 'нет',
    instanceNote: null,
    energyTypeOverride: null,
    tags: [],
    plannedFor: null,
    doneAt: null,
    doneAtTs: null,
    window: null,
    durationMin: null,
    durationActualMin: null,
    ...overrides,
  }
}

async function newCheckpointId(): Promise<string> {
  const goalId = await createGoal(goalInput())
  return createCheckpoint(checkpointInput(goalId))
}

describe('isOperationAvailable — ядро проверки, без обращения к БД', () => {
  it('операция без afterId доступна всегда', () => {
    expect(isOperationAvailable({ afterId: null, notBeforeMin: null }, undefined, new Date())).toBe(true)
  })

  it('ждёт выполнения предшественницы, даже если интервал не задан', () => {
    const pending = { status: 'не_начата' as const, doneAtTs: null }
    expect(
      isOperationAvailable({ afterId: 'pred-1', notBeforeMin: null }, pending, new Date()),
    ).toBe(false)
  })

  it('предшественница выполнена, интервала нет — доступна сразу', () => {
    const done = { status: 'выполнена' as const, doneAtTs: new Date().toISOString() }
    expect(
      isOperationAvailable({ afterId: 'pred-1', notBeforeMin: null }, done, new Date()),
    ).toBe(true)
  })

  it('не всплывает раньше срока и всплывает после (стирка → развесить, 180 минут)', () => {
    const finishedAt = new Date('2026-08-12T10:00:00Z').toISOString()
    const predecessor = { status: 'выполнена' as const, doneAtTs: finishedAt }
    const dependent = { afterId: 'pred-1', notBeforeMin: 180 }

    const tooEarly = new Date('2026-08-12T12:00:00Z') // +120 мин
    expect(isOperationAvailable(dependent, predecessor, tooEarly)).toBe(false)

    const exactlyOnTime = new Date('2026-08-12T13:00:00Z') // +180 мин
    expect(isOperationAvailable(dependent, predecessor, exactlyOnTime)).toBe(true)

    const later = new Date('2026-08-12T15:00:00Z') // +300 мин
    expect(isOperationAvailable(dependent, predecessor, later)).toBe(true)
  })
})

describe('listTodayOperations — недоступная операция показывается, а не скрывается (задача 4, п. 2.5)', () => {
  it('видна всегда; available и availableInMin отражают срок готовности', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-08-12'

    const loadId = await createOperation(
      operationInput(cpId, { code: 'load', title: 'Загрузить стирку', plannedFor: onDate, window: 'вечер' }),
    )
    const hangId = await createOperation(
      operationInput(cpId, {
        code: 'hang',
        title: 'Развесить',
        plannedFor: onDate,
        window: 'вечер',
        afterId: loadId,
        notBeforeMin: 180,
      }),
    )

    // Предшественница ещё не выполнена — «Развесить» видна, но недоступна,
    // срок неизвестен (не «скоро», а «пока неизвестно», см. п. 2.5).
    let rows = await listTodayOperations(onDate, new Date('2026-08-12T18:00:00Z'))
    expect(rows.map((r) => r.operation.id)).toContain(loadId)
    let hang = rows.find((r) => r.operation.id === hangId)!
    expect(hang.available).toBe(false)
    expect(hang.availableInMin).toBeNull()

    // Предшественница выполнена в 18:00 — до истечения интервала
    // «Развесить» видна, недоступна, но срок уже известен.
    await updateOperation(loadId, { status: 'выполнена', doneAtTs: '2026-08-12T18:00:00.000Z' })
    rows = await listTodayOperations(onDate, new Date('2026-08-12T20:00:00Z')) // +120 мин
    hang = rows.find((r) => r.operation.id === hangId)!
    expect(hang.available).toBe(false)
    expect(hang.availableInMin).toBe(60)

    // Прошло 180 минут — «Развесить» доступна.
    rows = await listTodayOperations(onDate, new Date('2026-08-12T21:00:00Z')) // +180 мин
    hang = rows.find((r) => r.operation.id === hangId)!
    expect(hang.available).toBe(true)
    expect(hang.availableInMin).toBeNull()
  })

  it('updateOperation сам проставляет doneAtTs при переходе в «выполнена»', async () => {
    const cpId = await newCheckpointId()
    const opId = await createOperation(operationInput(cpId, { code: 'op-x' }))
    await updateOperation(opId, { status: 'выполнена' })
    const op = await db.operations.get(opId)
    expect(op?.doneAtTs).not.toBeNull()

    await updateOperation(opId, { status: 'не_начата' })
    const reverted = await db.operations.get(opId)
    expect(reverted?.doneAtTs).toBeNull()
  })
})
