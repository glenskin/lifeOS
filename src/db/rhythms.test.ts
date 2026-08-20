/**
 * Экран «Режим дня и циклы» (задача 4, дополнено задачей 7): переносимость
 * и циклы — ввод пользователя, а не догадка автора спецификации в
 * seed.ts/LIMITS. Окна с задачи 7 фиксированы (четыре штуки, без CRUD в
 * интерфейсе) — здесь проверяются оставшиеся операции: правка title и
 * согласованных границ.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import { WINDOWS, CYCLES } from './seed'
import {
  updateWindow,
  setWindowBoundary,
  listWindows,
  updateEnergyCarryOps,
  createCycle,
  updateCycle,
  deleteCycle,
  createCycleOp,
  updateCycleOp,
  deleteCycleOp,
  triggerOccasionInstance,
  ensureInstances,
} from './repo'
import { computeWindowCapacity, getEnergyCarryOps } from './computed'

beforeEach(async () => {
  await Promise.all([
    db.windows.clear(),
    db.settings.clear(),
    db.cycles.clear(),
    db.cycleOps.clear(),
    db.cycleInstances.clear(),
    db.operations.clear(),
    db.directives.clear(),
  ])
  await db.windows.bulkPut(WINDOWS)
})

describe('окна: фиксированная четвёрка, порядок по времени начала (задача 7, часть 1)', () => {
  it('окна выводятся в порядке времени начала независимо от порядка вставки', async () => {
    await db.windows.clear()
    await db.windows.bulkPut([
      { code: 'вечер', title: 'Вечер', start: '18:00', end: '22:00' },
      { code: 'утро', title: 'Утро', start: '08:00', end: '12:00' },
      { code: 'ночь', title: 'Ночь', start: '22:00', end: '08:00' },
      { code: 'день', title: 'День', start: '12:00', end: '18:00' },
    ])

    const capacities = await computeWindowCapacity('2026-08-12')
    expect(capacities.map((c) => c.code)).toEqual(['утро', 'день', 'вечер', 'ночь'])
  })

  it('updateWindow переименовывает окно, не трогая границы', async () => {
    await updateWindow('утро', { title: 'Раннее утро' })
    const windows = await listWindows()
    const morning = windows.find((w) => w.code === 'утро')
    expect(morning?.title).toBe('Раннее утро')
    expect(morning?.start).toBe('08:00')
  })

  it('setWindowBoundary двигает и соседнее окно — сутки остаются без дыр', async () => {
    // Конец «Утра» и начало «Дня» — одна и та же граница (12:00).
    // Правка одной обязана сдвинуть обе.
    await setWindowBoundary('утро', 'end', '11:00')

    const windows = await listWindows()
    const morning = windows.find((w) => w.code === 'утро')!
    const day = windows.find((w) => w.code === 'день')!
    expect(morning.end).toBe('11:00')
    expect(day.start).toBe('11:00')
  })

  it('setWindowBoundary не трогает окна, чья граница не совпадала со старым значением', async () => {
    await setWindowBoundary('утро', 'end', '11:00')

    const windows = await listWindows()
    const evening = windows.find((w) => w.code === 'вечер')!
    const night = windows.find((w) => w.code === 'ночь')!
    expect(evening.start).toBe('18:00')
    expect(night.start).toBe('22:00')
  })
})

describe('переносимость — ввод пользователя, не LIMITS (задача 4, п. 1.1)', () => {
  it('updateEnergyCarryOps меняет значение, которое читает computeDayBudget', async () => {
    await updateEnergyCarryOps({ физический: 5, умственный: 5, социальный: 5 })
    const carry = await getEnergyCarryOps()
    expect(carry.физический).toBe(5)
  })
})

describe('циклы: CRUD (задача 4, п. 1.4)', () => {
  it('updateCycle меняет цикл, deleteCycle удаляет цикл с шаблонными операциями', async () => {
    const cycleId = await createCycle({
      directiveId: 1,
      zoneId: 'zone-test',
      code: 'т',
      title: 'Тест',
      periodicity: { kind: 'без_ограничения' },
      window: null,
      dependsOnCycleId: null,
      tracked: false,
      placeId: null,
      paused: false,
      collapseOnToday: false,
      profiles: [],
    })
    const opId = await createCycleOp({
      cycleId,
      code: 'тA',
      title: 'Операция',
      energyCost: 0,
      effort: false,
      microVersion: null,
      durationMin: null,
      idx: 0,
      window: null,
      placeId: null,
    })

    await updateCycle(cycleId, { title: 'Переименован' })
    expect((await db.cycles.get(cycleId))?.title).toBe('Переименован')

    await updateCycleOp(opId, { title: 'Другое название', durationMin: 15 })
    const op = await db.cycleOps.get(opId)
    expect(op?.title).toBe('Другое название')
    expect(op?.durationMin).toBe(15)

    await deleteCycleOp(opId)
    expect(await db.cycleOps.get(opId)).toBeUndefined()

    await deleteCycle(cycleId)
    expect(await db.cycles.get(cycleId)).toBeUndefined()
  })

  it('«по случаю» создаёт экземпляр только по явному вызову (задача 4, п. 6.3)', async () => {
    const cycleId = await createCycle({
      directiveId: 1,
      zoneId: 'zone-test',
      code: 'с',
      title: 'По случаю',
      periodicity: { kind: 'по_случаю' },
      window: null,
      dependsOnCycleId: null,
      tracked: false,
      placeId: null,
      paused: false,
      collapseOnToday: false,
      profiles: [],
    })

    // ensureInstances её не трогает — форма не порождается по расписанию.
    await ensureInstances('2026-08-12')
    expect(await db.cycleInstances.where('cycleId').equals(cycleId).count()).toBe(0)

    // Явный вызов — создаёт.
    await triggerOccasionInstance(cycleId, '2026-08-12')
    expect(await db.cycleInstances.where('cycleId').equals(cycleId).count()).toBe(1)
  })
})

describe('циклы: флаг свёртки «фоновое дело» (задача 5, п. 5.3)', () => {
  it('updateCycle меняет collapseOnToday — флаг переехал с директивы на цикл', async () => {
    const cycleId = await createCycle({
      directiveId: 1,
      zoneId: 'zone-test',
      code: 'ф',
      title: 'Фоновый тест',
      periodicity: { kind: 'без_ограничения' },
      window: null,
      dependsOnCycleId: null,
      tracked: false,
      placeId: null,
      paused: false,
      collapseOnToday: false,
      profiles: [],
    })
    await updateCycle(cycleId, { collapseOnToday: true })
    expect((await db.cycles.get(cycleId))?.collapseOnToday).toBe(true)
  })
})

describe('сид: Зарядка принадлежит директиве здоровья (задача 4, п. 2.6)', () => {
  it('cycle-charge.directiveId === 4', () => {
    const charge = CYCLES.find((c) => c.id === 'cycle-charge')
    expect(charge?.directiveId).toBe(4)
  })
})
