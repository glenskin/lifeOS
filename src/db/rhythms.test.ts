/**
 * Экран «Режим дня и циклы» (задача 4): переносимость, профили и их
 * окна, циклы — всё становится вводом пользователя, а не догадкой
 * автора спецификации в seed.ts/LIMITS.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import { WINDOWS, PROFILE_WINDOWS, CYCLES } from './seed'
import {
  createWindow,
  updateWindow,
  deleteWindow,
  listWindows,
  listProfileWindows,
  setProfileWindowCapacity,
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
    db.profileWindows.clear(),
    db.settings.clear(),
    db.cycles.clear(),
    db.cycleOps.clear(),
    db.cycleInstances.clear(),
    db.operations.clear(),
    db.directives.clear(),
  ])
  await db.windows.bulkPut(WINDOWS)
  await db.profileWindows.bulkPut(PROFILE_WINDOWS)
})

describe('окна: CRUD и порядок вывода (задача 4, п. 1.3, п. 2.1)', () => {
  it('окна выводятся строго по возрастанию порядка независимо от порядка создания', async () => {
    await db.windows.clear()
    await db.profileWindows.clear()
    // Порядок вставки намеренно перепутан относительно idx.
    await createWindow({ code: 'c', title: 'Третье', idx: 2, segments: [] })
    await createWindow({ code: 'a', title: 'Первое', idx: 0, segments: [] })
    await createWindow({ code: 'b', title: 'Второе', idx: 1, segments: [] })
    await setProfileWindowCapacity('буднидома', 'c', 10)
    await setProfileWindowCapacity('буднидома', 'a', 10)
    await setProfileWindowCapacity('буднидома', 'b', 10)

    const capacities = await computeWindowCapacity('2026-08-12')
    expect(capacities.map((c) => c.code)).toEqual(['a', 'b', 'c'])
  })

  it('окно с известным временем встаёт по времени начала, даже добавленное последним в середину дня (задача 5, п. 2.6)', async () => {
    await db.windows.clear()
    await db.profileWindows.clear()
    await createWindow({ code: 'утро', title: 'Утро', idx: 0, segments: [{ start: '07:00', end: '08:00' }] })
    await createWindow({ code: 'вечер', title: 'Вечер', idx: 1, segments: [{ start: '19:00', end: '22:00' }] })
    // Без времени — уходит в хвост по idx, даже если idx маленький.
    await createWindow({ code: 'гибкое', title: 'Гибкое', idx: -1, segments: [] })
    // Добавлено последним, но время ставит его в середину дня.
    await createWindow({ code: 'обед', title: 'Обед', idx: 5, segments: [{ start: '13:00', end: '13:45' }] })
    for (const code of ['утро', 'вечер', 'гибкое', 'обед']) {
      await setProfileWindowCapacity('буднидома', code, 10)
    }

    const capacities = await computeWindowCapacity('2026-08-12')
    expect(capacities.map((c) => c.code)).toEqual(['утро', 'обед', 'вечер', 'гибкое'])
  })

  it('создаёт, переименовывает и удаляет окно вместе с его вместимостью во всех профилях', async () => {
    await createWindow({ code: 'новое', title: 'Новое окно', idx: 99, segments: [] })
    await setProfileWindowCapacity('буднидома', 'новое', 15)
    await setProfileWindowCapacity('выходные', 'новое', 60)

    await updateWindow('новое', { title: 'Переименовано' })
    expect((await listWindows()).find((w) => w.code === 'новое')?.title).toBe('Переименовано')

    await deleteWindow('новое')
    expect((await listWindows()).find((w) => w.code === 'новое')).toBeUndefined()
    expect(await db.profileWindows.get(['буднидома', 'новое'])).toBeUndefined()
    expect(await db.profileWindows.get(['выходные', 'новое'])).toBeUndefined()
  })

  it('вместимость — свойство пары (профиль, окно): одно окно вмещает разное в разных профилях', async () => {
    await setProfileWindowCapacity('буднидома', 'работа', 0)
    await setProfileWindowCapacity('отпуск', 'работа', 250)

    const home = await listProfileWindows('буднидома')
    const vacation = await listProfileWindows('отпуск')
    expect(home.find((p) => p.window === 'работа')?.capacityMin).toBe(0)
    expect(vacation.find((p) => p.window === 'работа')?.capacityMin).toBe(250)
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
      code: 'т',
      title: 'Тест',
      periodicity: { kind: 'ежедневно' },
      window: null,
      dependsOnCycleId: null,
      tracked: false,
      placeId: null,
      physicalActivity: false,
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
      code: 'с',
      title: 'По случаю',
      periodicity: { kind: 'по_случаю' },
      window: null,
      dependsOnCycleId: null,
      tracked: false,
      placeId: null,
      physicalActivity: false,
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
      code: 'ф',
      title: 'Фоновый тест',
      periodicity: { kind: 'ежедневно' },
      window: null,
      dependsOnCycleId: null,
      tracked: false,
      placeId: null,
      physicalActivity: false,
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
