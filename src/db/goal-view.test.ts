/**
 * Цели: разделить чтение и правку (ЗАДАЧА_UI_цели_чтение_и_правка.md).
 * Базовые тесты, не исчерпывающие — обычная практика проекта (см. CLAUDE.md).
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { db, LIMITS } from './schema'
import type { Goal, Operation } from './schema'
import {
  createGoal,
  createCheckpoint,
  createOperation,
  createResourceNeed,
  deleteCheckpoint,
  listOperationsByCheckpoint,
  listResourceNeedsByCheckpoint,
} from './repo'
import {
  computeCheckpointDivergence,
  computeGoalNextStep,
  countActiveImprovementGoals,
  goalStatusTransitions,
  groupGoalsByBucket,
  sortGoalsForList,
  toggleAccordion,
} from './computed'

beforeEach(async () => {
  await Promise.all([
    db.goals.clear(),
    db.checkpoints.clear(),
    db.operations.clear(),
    db.resourceNeeds.clear(),
  ])
})

function goalInput(overrides: Partial<Goal> = {}): Omit<Goal, 'id'> {
  return {
    directiveId: 1,
    zoneId: null,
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

function operationInput(checkpointId: string, overrides: Partial<Operation> = {}): Omit<Operation, 'id'> {
  return {
    checkpointId,
    cycleDayId: null,
    procStepId: null,
    zoneId: null,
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

describe('расхождение план/факт чек-поинта', () => {
  it('позже плана — положительное число со знаком', () => {
    expect(computeCheckpointDivergence({ plannedAt: '2026-01-01', actualAt: '2026-01-08' })).toBe(7)
  })

  it('раньше плана — отрицательное число', () => {
    expect(computeCheckpointDivergence({ plannedAt: '2026-01-08', actualAt: '2026-01-06' })).toBe(-2)
  })

  it('нет плана — пусто', () => {
    expect(computeCheckpointDivergence({ plannedAt: null, actualAt: '2026-01-06' })).toBeNull()
  })

  it('нет факта — пусто', () => {
    expect(computeCheckpointDivergence({ plannedAt: '2026-01-06', actualAt: null })).toBeNull()
  })
})

describe('следующий шаг цели', () => {
  it('берёт ближайшую по дате операцию вида «действие» из незавершённого чек-поинта', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint({
      goalId,
      idx: 0,
      title: 'ЧП',
      plannedAt: null,
      actualAt: null,
      replicantOf: null,
    })
    await createOperation(operationInput(cpId, { title: 'Дальняя', plannedFor: '2026-02-01' }))
    const near = await createOperation(operationInput(cpId, { title: 'Ближняя', plannedFor: '2026-01-10' }))

    const result = await computeGoalNextStep(goalId)
    expect(result.operation?.id).toBe(near)
    expect(result.operation?.title).toBe('Ближняя')
  })

  it('операции достигнутого чек-поинта не считаются', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint({
      goalId,
      idx: 0,
      title: 'ЧП',
      plannedAt: null,
      actualAt: '2026-01-01',
      replicantOf: null,
    })
    await createOperation(operationInput(cpId, { title: 'Осталась в прошлом', plannedFor: '2026-01-10' }))

    const result = await computeGoalNextStep(goalId)
    expect(result.operation).toBeNull()
  })

  it('заблокированная и невыполненная операции не выбираются следующим шагом', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint({
      goalId,
      idx: 0,
      title: 'ЧП',
      plannedAt: null,
      actualAt: null,
      replicantOf: null,
    })
    await createOperation(
      operationInput(cpId, { title: 'Заблокирована', plannedFor: '2026-01-05', status: 'заблокирована' }),
    )
    await createOperation(operationInput(cpId, { title: 'Выполнена', plannedFor: '2026-01-06', status: 'выполнена' }))

    const result = await computeGoalNextStep(goalId)
    expect(result.operation).toBeNull()
    expect(result.blocked).toHaveLength(1)
  })

  it('нет ни одной подходящей операции — следующий шаг пуст', async () => {
    const goalId = await createGoal(goalInput())
    await createCheckpoint({ goalId, idx: 0, title: 'ЧП', plannedAt: null, actualAt: null, replicantOf: null })

    const result = await computeGoalNextStep(goalId)
    expect(result.operation).toBeNull()
    expect(result.waiting).toHaveLength(0)
    expect(result.blocked).toHaveLength(0)
  })

  it('операции вида «ожидание» попадают в список ожидания, а не в следующий шаг', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint({
      goalId,
      idx: 0,
      title: 'ЧП',
      plannedAt: null,
      actualAt: null,
      replicantOf: null,
    })
    await createOperation(operationInput(cpId, { title: 'Жду ответа', kind: 'ожидание' }))

    const result = await computeGoalNextStep(goalId)
    expect(result.operation).toBeNull()
    expect(result.waiting).toHaveLength(1)
  })
})

describe('группировка целей по вкладкам', () => {
  const g = (overrides: Partial<Goal>): Goal => ({ id: 'x', ...goalInput(overrides), ...overrides }) as Goal

  it('«планируется» и «активна» — разные вкладки, не склеены', () => {
    const buckets = groupGoalsByBucket([g({ status: 'планируется' }), g({ status: 'активна' })])
    expect(buckets.планируется).toHaveLength(1)
    expect(buckets.активные).toHaveLength(1)
    expect(buckets.спящие).toHaveLength(0)
    expect(buckets.закрытые).toHaveLength(0)
  })

  it('«спящая» — отдельная вкладка', () => {
    const buckets = groupGoalsByBucket([g({ status: 'спящая' })])
    expect(buckets.спящие).toHaveLength(1)
  })

  it('«завершена» и «закрыта_без_достижения» объединяются в «закрытые»', () => {
    const buckets = groupGoalsByBucket([g({ status: 'завершена' }), g({ status: 'закрыта_без_достижения' })])
    expect(buckets.закрытые).toHaveLength(2)
  })
})

describe('сортировка списка целей: «предотвращение» первым', () => {
  const g = (overrides: Partial<Goal>): Goal => ({ id: 'x', ...goalInput(overrides), ...overrides }) as Goal

  it('предотвращение выносится в начало, остальной порядок не меняется', () => {
    const improvement1 = g({ title: 'A', influence: 'улучшение' })
    const maintenance = g({ title: 'B', influence: 'поддержание' })
    const prevention = g({ title: 'C', influence: 'предотвращение' })
    const improvement2 = g({ title: 'D', influence: 'улучшение' })

    const sorted = sortGoalsForList([improvement1, maintenance, prevention, improvement2])

    expect(sorted.map((x) => x.title)).toEqual(['C', 'A', 'B', 'D'])
  })

  it('без предотвращения порядок остаётся исходным', () => {
    const a = g({ title: 'A', influence: 'улучшение' })
    const b = g({ title: 'B', influence: 'поддержание' })
    expect(sortGoalsForList([a, b]).map((x) => x.title)).toEqual(['A', 'B'])
  })
})

describe('переходы статуса цели', () => {
  it('«планируется» — взять в работу или усыпить', () => {
    const statuses = goalStatusTransitions('планируется').map((t) => t.status)
    expect(statuses).toEqual(['активна', 'спящая'])
  })

  it('«активна» — только усыпить', () => {
    const statuses = goalStatusTransitions('активна').map((t) => t.status)
    expect(statuses).toEqual(['спящая'])
  })

  it('«спящая» — только вернуть в работу', () => {
    const statuses = goalStatusTransitions('спящая').map((t) => t.status)
    expect(statuses).toEqual(['активна'])
  })

  it('терминальные статусы не дают кнопок', () => {
    expect(goalStatusTransitions('завершена')).toHaveLength(0)
    expect(goalStatusTransitions('закрыта_без_достижения')).toHaveLength(0)
  })
})

describe('счётчик лимита целей роста', () => {
  it('считает только статус «активна» и влияние «улучшение»', () => {
    const g = (overrides: Partial<Goal>): Goal => ({ id: 'x', ...goalInput(overrides), ...overrides }) as Goal
    const goals = [
      g({ status: 'активна', influence: 'улучшение' }),
      g({ status: 'активна', influence: 'улучшение' }),
      g({ status: 'активна', influence: 'поддержание' }),
      g({ status: 'планируется', influence: 'улучшение' }),
      g({ status: 'спящая', influence: 'улучшение' }),
    ]
    expect(countActiveImprovementGoals(goals)).toBe(2)
    expect(countActiveImprovementGoals(goals)).toBeLessThan(LIMITS.activeGoals)
  })
})

describe('аккордеон чек-поинтов', () => {
  it('клик по свёрнутой строке открывает её', () => {
    expect(toggleAccordion(null, 'a')).toBe('a')
  })

  it('повторный клик по открытой строке сворачивает', () => {
    expect(toggleAccordion('a', 'a')).toBeNull()
  })

  it('клик по другой строке переключает — открыт максимум один', () => {
    expect(toggleAccordion('a', 'b')).toBe('b')
  })
})

describe('удаление чек-поинта', () => {
  it('уносит с собой операции и потребности ресурсов этого чек-поинта', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint({
      goalId,
      idx: 0,
      title: 'Удаляемый',
      plannedAt: null,
      actualAt: null,
      replicantOf: null,
    })
    const opId = await createOperation(operationInput(cpId))
    const needId = await createResourceNeed({
      checkpointId: cpId,
      kind: 'деньги',
      label: 'взнос',
      amount: 100,
      quantity: null,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })

    await deleteCheckpoint(cpId)

    expect(await db.checkpoints.get(cpId)).toBeUndefined()
    expect(await db.operations.get(opId)).toBeUndefined()
    expect(await db.resourceNeeds.get(needId)).toBeUndefined()
  })

  it('не трогает операции и потребности соседних чек-поинтов', async () => {
    const goalId = await createGoal(goalInput())
    const keepId = await createCheckpoint({
      goalId,
      idx: 0,
      title: 'Остаётся',
      plannedAt: null,
      actualAt: null,
      replicantOf: null,
    })
    const removeId = await createCheckpoint({
      goalId,
      idx: 1,
      title: 'Удаляется',
      plannedAt: null,
      actualAt: null,
      replicantOf: null,
    })
    const keptOpId = await createOperation(operationInput(keepId))
    await createOperation(operationInput(removeId))

    await deleteCheckpoint(removeId)

    expect(await db.checkpoints.get(keepId)).not.toBeUndefined()
    expect(await db.operations.get(keptOpId)).not.toBeUndefined()
    expect((await listOperationsByCheckpoint(keepId)).length).toBe(1)
    expect((await listResourceNeedsByCheckpoint(removeId)).length).toBe(0)
  })
})
