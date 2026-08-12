/**
 * Четыре типа расхода энергии (docs/vault/Энергия.md). Три выводятся из
 * уже заполненных полей — умственный и социальный из операции, сенсорный
 * из места; физический выводить не из чего, поэтому он единственный
 * вводится явно через Operation.effort (см. schema.ts, комментарий
 * у deriveEnergyType).
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import type { Goal, Checkpoint, Operation, Place } from './schema'
import { WINDOWS, PROFILE_WINDOWS } from './seed'
import { createGoal, createCheckpoint, createOperation } from './repo'
import { deriveEnergyType, canPlanOperation } from './computed'

beforeEach(async () => {
  await Promise.all([
    db.goals.clear(),
    db.checkpoints.clear(),
    db.operations.clear(),
    db.days.clear(),
    db.windows.clear(),
    db.profileWindows.clear(),
    db.places.clear(),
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
  checkpointId: string | null,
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

const SENSORY_PLACE: Place = { id: 'зал-шумный', name: 'Шумный зал', loadBonus: 1, factors: ['сенсорная перегрузка'] }
const SOCIAL_PLACE: Place = { id: 'приёмная', name: 'Приёмная', loadBonus: 1, factors: ['социальное напряжение'] }

describe('deriveEnergyType — тип выводится, а не вводится', () => {
  it('операция вида «контакт» даёт социальный', () => {
    const type = deriveEnergyType({ kind: 'контакт', effort: false }, null)
    expect(type).toBe('социальный')
  })

  it('место с фактором «социальное напряжение» тоже даёт социальный', () => {
    const type = deriveEnergyType({ kind: 'действие', effort: false }, SOCIAL_PLACE)
    expect(type).toBe('социальный')
  })

  it('место с сенсорной перегрузкой даёт сенсорный', () => {
    const type = deriveEnergyType({ kind: 'действие', effort: false }, SENSORY_PLACE)
    expect(type).toBe('сенсорный')
  })

  it('прецизионная операция без вида «контакт» и без места — умственный', () => {
    // precision не входит в сигнатуру deriveEnergyType: у прецизионной
    // операции нет других отличительных обстоятельств, она попадает
    // под общий дефолт умственного (см. Энергия.md).
    const type = deriveEnergyType({ kind: 'действие', effort: false }, null)
    expect(type).toBe('умственный')
  })

  it('явное усилие даёт физический — единственный тип, который вводится', () => {
    const type = deriveEnergyType({ kind: 'действие', effort: true }, null)
    expect(type).toBe('физический')
  })

  it('обычная операция без особых признаков — умственный по умолчанию', () => {
    const type = deriveEnergyType({ kind: 'ожидание', effort: false }, null)
    expect(type).toBe('умственный')
  })
})

describe('типы не заменяют друг друга', () => {
  it('исчерпание одного типа не блокирует операцию другого типа в тот же день', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-04-06'

    // Будни: социальный бюджет round(4×0.6)=2. Одна операция «контакт»
    // стоимостью 2 занимает его полностью.
    await createOperation(
      operationInput(cpId, {
        code: 'contact-1',
        kind: 'контакт',
        energyCost: 2,
        plannedFor: onDate,
        window: 'вечер',
        durationMin: 10,
      }),
    )

    const anotherContact = await createOperation(
      operationInput(cpId, { code: 'contact-2', kind: 'контакт', energyCost: 1, durationMin: 10 }),
    )
    const blocked = await canPlanOperation(anotherContact, onDate, 'вечер')
    expect(blocked.ok).toBe(false)
    // Формулировка задаётся спецификацией (Энергия.md), не подгоняется
    // под тест: «Тип занят ...» (см. задача 3, п. 0.3).
    expect(blocked.reason).toMatch(/социальн.*занят/i)

    // Физический бюджет в этот день ещё нетронут — операция с effort проходит.
    const physicalOp = await createOperation(
      operationInput(cpId, { code: 'physical-1', kind: 'действие', effort: true, energyCost: 1, durationMin: 10 }),
    )
    const allowed = await canPlanOperation(physicalOp, onDate, 'вечер')
    expect(allowed.ok).toBe(true)
  })

  it('отказ называет исчерпанный тип и перечисляет доступные', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-04-07'

    await createOperation(
      operationInput(cpId, {
        code: 'contact-1',
        kind: 'контакт',
        energyCost: 2,
        plannedFor: onDate,
        window: 'вечер',
        durationMin: 10,
      }),
    )
    const anotherContact = await createOperation(
      operationInput(cpId, { code: 'contact-2', kind: 'контакт', energyCost: 1, durationMin: 10 }),
    )

    const result = await canPlanOperation(anotherContact, onDate, 'вечер')
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/социальн/i)
    expect(result.reason).toMatch(/физическ/i)
    expect(result.reason).toMatch(/умственн/i)
    expect(result.reason).toMatch(/сенсорн/i)
  })
})
