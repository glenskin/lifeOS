import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import type { Day, Contact } from './schema'
import { seed } from './seed'
import { createGoal, createCheckpoint, createOperation } from './repo'
import { exportAll, importAll } from './backup'

async function clearDb(): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) {
      await table.clear()
    }
  })
}

beforeEach(clearDb)

/** Наполняет базу разнородными данными: справочники, цель с историей, день, контакт. */
async function populate(): Promise<void> {
  await seed()

  const goalId = await createGoal({
    directiveId: 1,
    zoneId: null,
    title: 'Выучить язык',
    essence: 'Свободно говорить',
    status: 'активна',
    phase: 'исполнение',
    influence: 'улучшение',
    horizon: 'зима 2026',
    startDeadline: null,
    reconStopRule: null,
    killCriteria: null,
    createdAt: '2026-01-01',
    closedAt: null,
    closeReason: null,
  })
  const cpId = await createCheckpoint({
    goalId,
    idx: 0,
    title: 'Первый чек-поинт',
    plannedAt: '2026-02-01',
    actualAt: null,
    replicantOf: null,
  })
  await createOperation({
    checkpointId: cpId,
    cycleDayId: null,
    procStepId: null,
    zoneId: null,
    placeId: 'дом',
    contactId: null,
    code: 'op-1',
    title: 'Позаниматься',
    kind: 'действие',
    status: 'сегодня',
    energyCost: 2,
    precision: false,
    effort: false,
    microVersion: null,
    afterId: null,
    notBeforeMin: null,
    overrideKind: 'нет',
    instanceNote: null,
    energyTypeOverride: null,
    tags: ['одна-поездка'],
    plannedFor: '2026-03-10',
    doneAt: null,
    doneAtTs: null,
    window: null,
    durationMin: null,
    durationActualMin: null,
  })

  const day: Day = {
    onDate: '2026-03-10',
    profile: 'буднидома',
    state: 'обычное',
    energyPhysical: 7,
    energyMental: 6,
    budget: 11,
    loadFactors: [{ name: 'очередь', category: 'неопределённость', value: 4 }],
    focusOperationId: null,
    blockedWindows: ['утро', 'день'],
  }
  await db.days.put(day)

  const contact: Contact = {
    id: 'contact-1',
    name: 'Аня',
    category: 'зелёная',
    goalId: null,
    valueNote: null,
    lastAt: null,
    nextAt: null,
    reviewAt: null,
    power: null,
    interest: null,
    supportMode: false,
  }
  await db.contacts.add(contact)
}

describe('backup', () => {
  it('exportAll возвращает номер версии схемы и все таблицы', async () => {
    await populate()
    const backup = await exportAll()

    expect(backup.schemaVersion).toBe(db.verno)
    expect(backup.tables.directives).toHaveLength(7)
    expect(backup.tables.funds).toHaveLength(4)
    expect(backup.tables.goals).toHaveLength(1)
    expect(backup.tables.checkpoints).toHaveLength(1)
    expect(backup.tables.operations).toHaveLength(1)
    expect(backup.tables.days).toHaveLength(1)
    expect(backup.tables.contacts).toHaveLength(1)
    // Задача 9.5 сняла CycleOp: наём (2+3) и уборка (5) разрезаны на
    // отдельные циклы вместо операций внутри одного (см. Циклы.md#ЦИКЛ_—_
    // ЭТО_ОДНО_ДЕЛО_С_РИТМОМ) — 15 циклов стало 22.
    expect(backup.tables.cycles).toHaveLength(22)
    // Пустые таблицы тоже присутствуют в бэкапе — просто пустым массивом.
    // populate() не вызывает ensureInstances, поэтому экземпляров ещё нет.
    expect(backup.tables.cycleInstances).toEqual([])
  })

  it('круговой прогон: экспорт → очистка → импорт → данные совпадают', async () => {
    await populate()
    const before = await exportAll()

    await clearDb()
    // Не выборочно: пустой должна быть каждая таблица, а не только пара.
    for (const table of db.tables) {
      expect(await table.count(), `таблица ${table.name} не очистилась`).toBe(0)
    }

    await importAll(before)

    const after = await exportAll()
    expect(after.tables).toEqual(before.tables)
  })

  it('nullable-поля возвращаются как null, а не пропадают', async () => {
    await populate()
    const backup = await exportAll()
    const json = JSON.parse(JSON.stringify(backup)) as typeof backup

    const goal = json.tables.goals[0] as Record<string, unknown>
    expect(goal).toHaveProperty('closedAt', null)
    expect(goal).toHaveProperty('closeReason', null)
    expect(goal).toHaveProperty('startDeadline', null)

    const operation = json.tables.operations[0] as Record<string, unknown>
    expect(operation).toHaveProperty('microVersion', null)
    expect(operation).toHaveProperty('contactId', null)
    expect(operation.tags).toEqual(['одна-поездка'])
  })

  it('отклоняет импорт бэкапа от чужой версии схемы', async () => {
    await populate()
    const before = await exportAll()
    const wrongVersion = { ...before, schemaVersion: before.schemaVersion + 1 }

    await expect(importAll(wrongVersion)).rejects.toThrow()

    // База не должна была измениться после отклонённого импорта.
    expect(await db.goals.count()).toBe(1)
  })

  it('importAll принимает и объект, и JSON-строку', async () => {
    await populate()
    const before = await exportAll()
    const json = JSON.stringify(before)

    await clearDb()
    await importAll(json)

    const after = await exportAll()
    expect(after.tables).toEqual(before.tables)
  })

  it('импорт полностью заменяет содержимое, а не добавляет к нему', async () => {
    await populate()
    const before = await exportAll()

    // После экспорта меняем базу в двух разных таблицах: не должно
    // остаться следов ни в одной из них после импорта. Проверка только
    // по goals не поймала бы забытый table.clear() для другой таблицы.
    await createGoal({
      directiveId: 2,
      zoneId: null,
      title: 'Лишняя цель',
      essence: '',
      status: 'планируется',
      phase: 'разведка',
      influence: 'улучшение',
      horizon: null,
      startDeadline: null,
      reconStopRule: null,
      killCriteria: null,
      createdAt: '2026-04-01',
      closedAt: null,
      closeReason: null,
    })
    await db.contacts.add({
      id: 'contact-2',
      name: 'Лишний контакт',
      category: 'жёлтая',
      goalId: null,
      valueNote: null,
      lastAt: null,
      nextAt: null,
      reviewAt: null,
      power: null,
      interest: null,
      supportMode: false,
    })
    expect(await db.goals.count()).toBe(2)
    expect(await db.contacts.count()).toBe(2)

    await importAll(before)

    const goals = await db.goals.toArray()
    const contacts = await db.contacts.toArray()
    expect(goals).toHaveLength(1)
    expect(goals[0]?.title).toBe('Выучить язык')
    expect(contacts).toHaveLength(1)
    expect(contacts[0]?.name).toBe('Аня')
  })
})
