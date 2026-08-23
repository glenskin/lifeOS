/**
 * Миграция схемы v3 → v4 (docs/vault/Циклы.md, задача 1 — экземпляры
 * циклов и бюджет по типам; поправлена задачей 3, п. 0.2). Аддитивная:
 * новая таблица cycleInstances, существующие индексы не меняются.
 * Переносит данные, а не стирает:
 *   - Day.profile: будни→буднидома, дистанция→дистанция3, болезнь как
 *     профиль исчезает — переезжает в новое поле state;
 *   - Cycle.periodicity: строка → { kind }. Раскладываются все формы,
 *     кроме «N раз в неделю» — только она не строится в расписание и
 *     переводится в дни_недели с пустым списком и паузой (задача 3,
 *     п. 0.2 сузила это правило: раньше схлопывались ещё «раз в
 *     период» и «по случаю», это было ошибкой);
 *   - Operation: templateOpId/overrideKind/notBeforeMin/doneAtTs —
 *     новых полей раньше не было;
 *   - CycleOp: durationMin — новое поле, null у существующих.
 *
 * Версия(4) правится этой же миграцией второй раз (не version(5)) —
 * схема ещё не покидала разработку, реального v4-состояния в дикой
 * природе нет (см. schema.ts, комментарий у version(4)).
 *
 * Открывается напрямую через raw Dexie на версии 3 — до того, как базу
 * увидит текущий SusDb, уже задекларировавший version(4) с .upgrade().
 * Отдельный файл от миграций v1→v2 и v2→v3 по той же причине, что и у
 * них: все они делят одноимённую базу 'sus' через модульный синглтон db.
 */

import { describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { db } from './schema'
import type { Day, Operation, Cycle } from './schema'

describe('миграция v3 → v4', () => {
  it('переносит profile/periodicity/operations в новую форму', async () => {
    const legacy = new Dexie('sus')
    legacy.version(1).stores({
      directives: 'id, kind',
      places: 'id',
      goals: 'id, directiveId, status, phase, influence',
      checkpoints: 'id, goalId, idx',
      operations:
        'id, checkpointId, cycleDayId, procStepId, contactId, status, plannedFor, *tags',
      cycles: 'id, directiveId, tracked',
      cycleOps: 'id, cycleId, idx',
      cycleDays: 'id, cycleId, onDate, [cycleId+onDate]',
      contacts: 'id, category, goalId, reviewAt, nextAt',
      interactions: 'id, contactId, onDate',
      extSystems: 'id, status',
      procedures: 'id, systemId',
      procSteps: 'id, procedureId, idx',
      failurePoints: 'id, procStepId',
      procedureLinks: 'id, procedureId, checkpointId',
      funds: 'id, code',
      finEntries: 'id, fundId, onDate, forecastMonth, kind',
      estimates: 'id, goalId, fundId, neededBy',
      days: 'onDate, profile',
      events: 'id, goalId, capturedAt, processedAt, source',
    })
    legacy.version(2).stores({
      windows: 'code, idx',
      operations:
        'id, checkpointId, cycleDayId, procStepId, contactId, status, plannedFor, window, *tags',
    })
    legacy.version(3).stores({})
    await legacy.open()

    await legacy.table('days').bulkAdd([
      {
        onDate: '2026-05-04',
        profile: 'будни',
        energyPhysical: null,
        energyMental: null,
        budget: 11,
        loadFactors: [],
        focusOperationId: null,
        blockedWindows: ['дорога_туда', 'работа', 'дорога_обратно'],
      },
      {
        onDate: '2026-05-05',
        profile: 'болезнь',
        energyPhysical: null,
        energyMental: null,
        budget: 4,
        loadFactors: [],
        focusOperationId: null,
        blockedWindows: [],
      },
      {
        onDate: '2026-05-06',
        profile: 'дистанция',
        energyPhysical: null,
        energyMental: null,
        budget: 5,
        loadFactors: [],
        focusOperationId: null,
        blockedWindows: [],
      },
    ] satisfies Array<Record<string, unknown>>)

    await legacy.table('operations').add({
      id: 'op-legacy-v3',
      checkpointId: 'cp-legacy',
      cycleDayId: null,
      procStepId: null,
      placeId: null,
      contactId: null,
      code: 'op-1',
      title: 'Операция версии 3',
      kind: 'работа',
      status: 'не_начата',
      energyCost: 2,
      precision: false,
      effort: false,
      microVersion: null,
      afterId: null,
      tags: [],
      plannedFor: null,
      doneAt: null,
      window: null,
      durationMin: null,
      durationActualMin: null,
    })

    await legacy.table('cycles').bulkAdd([
      {
        id: 'cycle-daily',
        directiveId: 1,
        code: 'a',
        title: 'Ежедневный',
        periodicity: 'ежедневно',
        periodicityValue: null,
        window: null,
        dependsOnCycleId: null,
        tracked: true,
        placeId: null,
      },
      {
        id: 'cycle-weekdays',
        directiveId: 1,
        code: 'b',
        title: 'По дням недели',
        periodicity: 'дни_недели',
        periodicityValue: '2,5',
        window: null,
        dependsOnCycleId: null,
        tracked: true,
        placeId: null,
      },
      {
        id: 'cycle-n-times',
        directiveId: 1,
        code: 'c',
        title: 'N раз в неделю',
        periodicity: 'n_раз_в_неделю',
        periodicityValue: '3',
        window: null,
        dependsOnCycleId: null,
        tracked: true,
        placeId: null,
      },
      {
        id: 'cycle-interval',
        directiveId: 1,
        code: 'd',
        title: 'Сезонное обслуживание',
        periodicity: 'раз_в_период',
        periodicityValue: '90',
        window: null,
        dependsOnCycleId: null,
        tracked: true,
        placeId: null,
      },
      {
        id: 'cycle-occasion',
        directiveId: 1,
        code: 'e',
        title: 'По случаю',
        periodicity: 'по_событию',
        periodicityValue: null,
        window: null,
        dependsOnCycleId: null,
        tracked: true,
        placeId: null,
      },
    ] satisfies Array<Record<string, unknown>>)

    await legacy.table('cycleOps').add({
      id: 'cycle-op-legacy',
      cycleId: 'cycle-daily',
      code: 'aA',
      title: 'Операция шаблона версии 3',
      energyCost: 1,
      effort: false,
      microVersion: null,
      idx: 0,
    })
    legacy.close()

    // Первое обращение к текущей SusDb открывает существующую базу
    // версии 3 и молча прогоняет .upgrade() до версии 4.
    const budni = (await db.days.get('2026-05-04')) as Day
    expect(budni.profile).toBe('буднидома')
    expect(budni.state).toBe('обычное')

    const bolezn = (await db.days.get('2026-05-05')) as Day
    expect(bolezn.profile).toBe('буднидома')
    expect(bolezn.state).toBe('болезнь')

    const distance = (await db.days.get('2026-05-06')) as Day
    expect(distance.profile).toBe('дистанция3')
    expect(distance.state).toBe('обычное')

    const op = (await db.operations.get('op-legacy-v3')) as Operation
    expect(op.title).toBe('Операция версии 3')
    expect(op).not.toHaveProperty('templateOpId')
    expect(op.overrideKind).toBe('нет')
    expect(op.notBeforeMin).toBeNull()
    expect(op.doneAtTs).toBeNull()

    const daily = (await db.cycles.get('cycle-daily')) as Cycle
    // v8 переименовывает 'ежедневно' → 'без_ограничения' (задача 7, п.
    // 6.3) и снимает physicalActivity (п. 6.5) — открытие через db
    // прогоняет и это, наблюдается «из вторых рук» (см. migration-v8.test.ts).
    // v10 (задача 9.5) снимает CycleOp целиком: у 'cycle-daily' был ровно
    // один CycleOp ('cycle-op-legacy') — его поля (обнулённый v4→v5
    // durationMin включительно) переносятся на цикл.
    expect(daily.periodicity).toEqual({ kind: 'без_ограничения' })
    expect(daily.paused).toBe(false)
    expect(daily).not.toHaveProperty('physicalActivity')
    expect(daily.durationMin).toBeNull()
    expect(daily.energyCost).toBe(1)
    expect(daily.effort).toBe(false)
    expect(daily.microVersion).toBeNull()

    const weekdays = (await db.cycles.get('cycle-weekdays')) as Cycle
    expect(weekdays.periodicity).toEqual({ kind: 'дни_недели', days: [2, 5] })
    expect(weekdays.paused).toBe(false)

    // Форма «N раз в неделю» — единственная, которая не раскладывается
    // в расписание: переводится в дни_недели с пустым списком и на
    // паузу (см. Циклы.md#Периодичность, задача 3 п. 0.2).
    const nTimes = (await db.cycles.get('cycle-n-times')) as Cycle
    expect(nTimes.periodicity).toEqual({ kind: 'дни_недели', days: [] })
    expect(nTimes.paused).toBe(true)

    // «Раз в период» и «по случаю» — валидные формы (задача 3, п. 0.2):
    // раньше миграция схлопывала и их в паузу, это было ошибкой.
    const interval = (await db.cycles.get('cycle-interval')) as Cycle
    expect(interval.periodicity).toEqual({ kind: 'interval', minDays: 90 })
    expect(interval.paused).toBe(false)

    const occasion = (await db.cycles.get('cycle-occasion')) as Cycle
    expect(occasion.periodicity).toEqual({ kind: 'по_случаю' })
    expect(occasion.paused).toBe(false)
  })
})
