/**
 * Миграция схемы v5 → v6 (задача 5 — расписание дня, сенсорный как
 * модификатор, режимы плана и выполнения). Аддитивная: новых таблиц
 * нет, только новые/удалённые поля на существующих:
 *   - windows: segments — новое поле, [] у всех существующих окон;
 *   - cycles: collapseOnToday — переносится со старой директивы цикла,
 *     не сбрасывается в false;
 *   - directives: collapseOnToday удаляется;
 *   - days: windowCapacityOverrides — новое поле, [];
 *   - places: loadBonus удаляется — нагрузка считается из factors;
 *   - operations: energyTypeOverride = 'сенсорный' → 'умственный';
 *   - settings: energyCarryOps лишается ключа 'сенсорный'.
 *
 * Открывается напрямую через raw Dexie на версии 5 — до того, как базу
 * увидит текущий SusDb, уже задекларировавший version(6) с .upgrade().
 * Отдельный файл от миграций v1→v5 по той же причине, что и у них: все
 * они делят одноимённую базу 'sus' через модульный синглтон db.
 */

import { describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { db } from './schema'
import type { Cycle, Directive, Operation, Place, Settings } from './schema'

describe('миграция v5 → v6', () => {
  it('добавляет segments окнам, переносит collapseOnToday с директивы на цикл, добавляет windowCapacityOverrides, убирает loadBonus, пересчитывает сенсорный override, чистит settings', async () => {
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
    legacy.version(4).stores({
      cycleInstances: 'id, cycleId, onDate, [cycleId+onDate]',
    })
    legacy.version(5).stores({
      profileWindows: '[profile+window], profile, window',
      settings: 'id',
    })
    await legacy.open()

    await legacy.table('directives').bulkAdd([
      {
        id: 1,
        name: 'Раскрытие потенциала',
        kind: 'целевая',
        rank: 1,
        stateNote: null,
        stateAt: null,
        collapseOnToday: false,
      },
      {
        id: 6,
        name: 'Обеспечение комфорта',
        kind: 'поддерживающая',
        rank: null,
        stateNote: null,
        stateAt: null,
        collapseOnToday: true,
      },
    ])

    await legacy.table('windows').add({ code: 'утро', title: 'Подъём', idx: 0 })

    await legacy.table('cycles').add({
      id: 'cycle-household',
      directiveId: 6,
      code: 'б',
      title: 'Быт',
      periodicity: { kind: 'дни_недели', days: [6] },
      window: 'вечер',
      dependsOnCycleId: null,
      tracked: false,
      placeId: 'дом',
      physicalActivity: false,
      paused: false,
    })
    await legacy.table('cycles').add({
      id: 'cycle-fitness',
      directiveId: 1,
      code: 'ф',
      title: 'Фитнес',
      periodicity: { kind: 'ежедневно' },
      window: null,
      dependsOnCycleId: null,
      tracked: true,
      placeId: null,
      physicalActivity: true,
      paused: false,
    })

    await legacy.table('places').bulkAdd([
      { id: 'дом', name: 'Дом', loadBonus: 0, factors: [] },
      { id: 'офис', name: 'Офис', loadBonus: 1, factors: ['сенсорная перегрузка'] },
    ])

    await legacy.table('days').add({
      onDate: '2026-08-12',
      profile: 'буднидома',
      state: 'обычное',
      energyPhysical: null,
      energyMental: null,
      budget: 0,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    })

    await legacy.table('operations').add({
      id: 'op-legacy-v5',
      checkpointId: 'cp-legacy',
      cycleDayId: null,
      procStepId: null,
      placeId: null,
      contactId: null,
      code: 'op-1',
      title: 'Операция версии 5',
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
      energyTypeOverride: 'сенсорный',
      tags: [],
      plannedFor: null,
      doneAt: null,
      doneAtTs: null,
      window: null,
      durationMin: null,
      durationActualMin: null,
    })

    await legacy.table('settings').put({
      id: 'singleton',
      energyCarryOps: { физический: 1, умственный: 2, социальный: 1, сенсорный: 1 },
    })

    legacy.close()

    // Первое обращение к текущей SusDb открывает существующую базу
    // версии 5 и молча прогоняет .upgrade() до версии 6 — и, поскольку
    // db общий синглтон, дальше до текущей версии. v8 (задача 7, п. 1.1)
    // заменяет windows целиком четырьмя фиксированными окнами и снимает
    // поле segments из типа — v6-специфичная проверка «segments = []»
    // на этой записи больше не наблюдаема, окно 'утро' здесь уже новое.
    const window = await db.windows.get('утро')
    expect(window).toBeDefined()

    const household = (await db.cycles.get('cycle-household')) as Cycle
    expect(household.collapseOnToday).toBe(true)
    const fitness = (await db.cycles.get('cycle-fitness')) as Cycle
    expect(fitness.collapseOnToday).toBe(false)

    const directive1 = (await db.directives.get(1)) as Directive
    expect(directive1).not.toHaveProperty('collapseOnToday')

    // windowCapacityOverrides — поле версий 6–7, удалено миграцией v8
    // (задача 7, п. 1.1): вместимость окна фиксирована его границами,
    // перегружать больше нечего.
    const day = await db.days.get('2026-08-12')
    expect(day).not.toHaveProperty('windowCapacityOverrides')

    const office = (await db.places.get('офис')) as Place
    expect(office).not.toHaveProperty('loadBonus')
    expect(office.factors).toEqual(['сенсорная перегрузка'])

    const op = (await db.operations.get('op-legacy-v5')) as Operation
    expect(op.energyTypeOverride).toBe('умственный')
    expect(op.energyCost).toBe(1)

    const settings = (await db.settings.get('singleton')) as Settings
    expect(settings.energyCarryOps).toEqual({ физический: 1, умственный: 2, социальный: 1 })
    expect(settings.energyCarryOps).not.toHaveProperty('сенсорный')
  })
})
