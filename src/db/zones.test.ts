/**
 * Зоны (задача 9, часть 1) — уровень между директивой и циклом: тип
 * влияния и размыкатель цепи берутся у зоны, не хранятся на цикле
 * (см. Зоны_развития.md, Сохранение_здоровья.md). Не исчерпывающее
 * покрытие — базовые тесты на новую логику, полный прогон в задаче 10
 * (см. ЗАДАЧА_9.md, «Чего в этой задаче нет»).
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { db, LIMITS } from './schema'
import type { Zone, Cycle } from './schema'
import { WINDOWS } from './seed'
import { createZone, createCycle, markCycleInstanceSkipped, createOperation } from './repo'
import { computeDayBudget } from './computed'

beforeEach(async () => {
  await Promise.all([
    db.zones.clear(),
    db.cycles.clear(),
    db.cycleInstances.clear(),
    db.operations.clear(),
    db.days.clear(),
    db.windows.clear(),
  ])
  await db.windows.bulkPut(WINDOWS)
})

function zoneInput(overrides: Partial<Zone> = {}): Omit<Zone, 'id'> {
  return {
    directiveId: 1,
    name: 'Тестовая зона',
    influence: 'улучшение',
    norm: 'потому что так решено в тесте',
    ...overrides,
  }
}

function cycleInput(zoneId: string, overrides: Partial<Omit<Cycle, 'id'>> = {}): Omit<Cycle, 'id'> {
  return {
    directiveId: 1,
    zoneId,
    code: 'т',
    title: 'Тестовый цикл',
    // «по случаю» не порождается по расписанию — синхронизация при
    // createCycle ничего не создаёт и не мешает вручную заведённым
    // инстансам в тестах размыкателя (тот же приём, что в cycles.test.ts).
    periodicity: { kind: 'по_случаю' as const },
    window: null,
    dependsOnCycleId: null,
    tracked: false,
    placeId: null,
    paused: false,
    collapseOnToday: false,
    profiles: [],
    durationMin: null,
    energyCost: 0,
    effort: false,
    microVersion: null,
    ...overrides,
  }
}

describe('зона — обязательный владелец цикла (задача 9, п. 1.6)', () => {
  it('createCycle без zoneId отклоняется', async () => {
    await expect(
      createCycle({ ...cycleInput('zone-x'), zoneId: '' }),
    ).rejects.toThrow()
  })

  it('updateCycle, обнуляющий zoneId, отклоняется', async () => {
    const zoneId = await createZone(zoneInput())
    const cycleId = await createCycle(cycleInput(zoneId))
    const { updateCycle } = await import('./repo')
    await expect(updateCycle(cycleId, { zoneId: '' })).rejects.toThrow()
  })
})

describe('размыкатель цепи работает только для улучшающих зон (задача 9, п. 1.7)', () => {
  async function skipStreak(cycleId: string, count: number): Promise<void> {
    for (let i = 0; i < count; i++) {
      const onDate = `2026-08-${String(10 + i).padStart(2, '0')}`
      const instance = {
        id: `inst-${cycleId}-${i}`,
        cycleId,
        onDate,
        status: 'запланирован' as const,
        suggestTemplateChange: false,
      }
      await db.cycleInstances.add(instance)
      await markCycleInstanceSkipped(instance.id)
    }
  }

  it('улучшающая зона — 14 пропусков подряд ставят цикл на паузу', async () => {
    const zoneId = await createZone(zoneInput({ influence: 'улучшение' }))
    const cycleId = await createCycle(cycleInput(zoneId))
    await skipStreak(cycleId, LIMITS.cycleChainBreakSkips)
    expect((await db.cycles.get(cycleId))?.paused).toBe(true)
  })

  it('поддерживающая зона — 14 пропусков подряд цикл не ставят на паузу', async () => {
    const zoneId = await createZone(zoneInput({ influence: 'поддержание' }))
    const cycleId = await createCycle(cycleInput(zoneId))
    await skipStreak(cycleId, LIMITS.cycleChainBreakSkips)
    expect((await db.cycles.get(cycleId))?.paused).toBe(false)
  })

  it('предотвращающая зона — 14 пропусков подряд цикл не ставят на паузу', async () => {
    const zoneId = await createZone(zoneInput({ influence: 'предотвращение' }))
    const cycleId = await createCycle(cycleInput(zoneId))
    await skipStreak(cycleId, LIMITS.cycleChainBreakSkips)
    expect((await db.cycles.get(cycleId))?.paused).toBe(false)
  })
})

describe('разовая операция — владелец «зона» ведёт себя как обычная операция (задача 9, часть 3)', () => {
  it('занимает окно и тратит бюджет так же, как операция цели', async () => {
    const zoneId = await createZone(zoneInput())
    const onDate = '2026-08-12'

    await createOperation({
      checkpointId: null,
      cycleDayId: null,
      procStepId: null,
      zoneId,
      placeId: null,
      contactId: null,
      code: 'op-oo',
      title: 'Разовая операция',
      kind: 'действие',
      status: 'не_начата',
      energyCost: 2,
      precision: false,
      effort: false,
      microVersion: null,
      afterId: null,
      notBeforeMin: null,
      overrideKind: 'нет',
      instanceNote: null,
      energyTypeOverride: null,
      tags: [],
      plannedFor: onDate,
      doneAt: null,
      doneAtTs: null,
      window: 'вечер',
      durationMin: 30,
      durationActualMin: null,
    })

    const budget = await computeDayBudget(onDate)
    const mental = budget.find((t) => t.type === 'умственный')!
    // Разовая операция без checkpointId и cycleDayId учитывается как
    // и любая операция цели — свободное место в умственном пуле падает.
    expect(mental.planned.byGoals).toBe(2)
  })
})
