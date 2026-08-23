/**
 * Миграция схемы v7 → v8 (задача 7 — четыре окна суток, распределённая
 * вместимость, мелкие правки части 6). Аддитивная, кроме одного явного
 * сноса таблицы:
 *   - windows: заменяются целиком четырьмя фиксированными записями
 *     (утро/день/вечер/ночь) — старые окна, как бы они ни назывались,
 *     не переносятся;
 *   - profileWindows: таблица удаляется целиком (п. 1.1);
 *   - days: windowCapacityOverrides удаляется;
 *   - cycles: physicalActivity удаляется, periodicity.kind 'ежедневно' →
 *     'без_ограничения';
 *   - cycleOps: placeId — новое поле, null у существующих;
 *   - operations/cycleOps/cycles: window на снятый код (не один из
 *     четырёх новых) обнуляется.
 *
 * Открывается напрямую через raw Dexie на версии 7 — до того, как базу
 * увидит текущий SusDb, уже задекларировавший version(8) с .upgrade().
 */

import { describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { db } from './schema'
import type { Cycle, Operation } from './schema'

describe('миграция v7 → v8', () => {
  it('заменяет окна четырьмя фиксированными, сносит profileWindows, обнуляет снятые коды окон, снимает physicalActivity, переименовывает периодичность', async () => {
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
    legacy.version(6).stores({})
    legacy.version(7).stores({})
    await legacy.open()

    await legacy.table('windows').bulkAdd([
      { code: 'утро', title: 'Подъём', idx: 0, segments: [] },
      { code: 'обед', title: 'Обед', idx: 1, segments: [] },
      { code: 'работа', title: 'Рабочее', idx: 2, segments: [] },
    ])

    await legacy.table('profileWindows').put({ profile: 'буднидома', window: 'утро', capacityMin: null })

    await legacy.table('cycles').add({
      id: 'cycle-legacy',
      directiveId: 3,
      code: 'т',
      title: 'Тестовый цикл',
      periodicity: { kind: 'ежедневно' },
      window: 'обед', // снятый код — станет null
      dependsOnCycleId: null,
      tracked: true,
      placeId: null,
      physicalActivity: true,
      paused: false,
      collapseOnToday: false,
      profiles: [],
    })
    await legacy.table('cycleOps').add({
      id: 'op-legacy',
      cycleId: 'cycle-legacy',
      code: 'тA',
      title: 'Операция шаблона',
      energyCost: 1,
      effort: false,
      microVersion: null,
      durationMin: null,
      idx: 0,
      window: 'работа', // не снятый код — 'работа' не входит в новую четвёрку, тоже null
    })

    await legacy.table('operations').add({
      id: 'op-goal-legacy',
      checkpointId: 'cp-legacy',
      cycleDayId: null,
      procStepId: null,
      placeId: null,
      contactId: null,
      code: 'op-1',
      title: 'Операция цели версии 7',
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
      window: 'утро', // 'утро' переиспользован новой четвёркой — переживает как есть
      durationMin: null,
      durationActualMin: null,
    })
    await legacy.table('operations').add({
      id: 'op-goal-legacy-2',
      checkpointId: 'cp-legacy',
      cycleDayId: null,
      procStepId: null,
      placeId: null,
      contactId: null,
      code: 'op-2',
      title: 'Операция цели в снятом окне',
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
      window: 'обед', // снятый код — станет null
      durationMin: null,
      durationActualMin: null,
    })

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
      windowCapacityOverrides: [{ window: 'работа', capacityMin: 30 }],
    })

    legacy.close()

    // Первое обращение к текущей SusDb открывает существующую базу
    // версии 7 и молча прогоняет .upgrade() до версии 8.
    const windows = await db.windows.toArray()
    expect(windows.map((w) => w.code).sort()).toEqual(['вечер', 'день', 'ночь', 'утро'])
    const morning = windows.find((w) => w.code === 'утро')!
    expect(morning.start).toBe('08:00')
    expect(morning.end).toBe('12:00')
    for (const w of windows) {
      expect(w).not.toHaveProperty('idx')
      expect(w).not.toHaveProperty('segments')
    }

    expect((db as unknown as Record<string, unknown>).profileWindows).toBeUndefined()

    const cycle = (await db.cycles.get('cycle-legacy')) as Cycle
    expect(cycle.window).toBeNull()
    expect(cycle.periodicity).toEqual({ kind: 'без_ограничения' })
    expect(cycle).not.toHaveProperty('physicalActivity')
    // CycleOp снята целиком миграцией v10 (задача 9.5): у 'cycle-legacy'
    // был ровно один CycleOp ('op-legacy') — его поля переносятся сюда.
    expect(cycle.energyCost).toBe(1)
    expect(cycle.effort).toBe(false)
    expect(cycle.durationMin).toBeNull()

    const goalOp = (await db.operations.get('op-goal-legacy')) as Operation
    expect(goalOp.window).toBe('утро')

    const goalOp2 = (await db.operations.get('op-goal-legacy-2')) as Operation
    expect(goalOp2.window).toBeNull()

    const day = await db.days.get('2026-08-12')
    expect(day).not.toHaveProperty('windowCapacityOverrides')
  })
})
