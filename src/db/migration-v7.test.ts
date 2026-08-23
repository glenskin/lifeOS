/**
 * Миграция схемы v6 → v7 (задача 6 — профили циклов, окно у операции
 * шаблона, починка артефакта миграции v4→v5). Аддитивная: новых таблиц
 * нет, только новые поля и одна целевая правка данных:
 *   - cycles: profiles — новое поле, [] у всех существующих циклов;
 *   - cycleOps: window — новое поле, null у всех существующих операций
 *     шаблона (наследуют окно цикла, как и раньше);
 *   - profileWindows: запись, где capacityMin — одно и то же число во
 *     всех пяти профилях сразу (сигнатура артефакта v4→v5, см. задача 6,
 *     часть 1.3/1.4), обнуляется в null; запись с разными числами по
 *     профилям (обычный пользовательский ввод через ProfileWindowsEditor)
 *     не трогается.
 *
 * Открывается напрямую через raw Dexie на версии 6 — до того, как базу
 * увидит текущий SusDb, уже задекларировавший version(7) с .upgrade().
 */

import { describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { db } from './schema'
import type { Cycle } from './schema'

describe('миграция v6 → v7', () => {
  it('добавляет profiles циклам, window операциям шаблона, обнуляет артефакт вместимости', async () => {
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
    await legacy.open()

    await legacy.table('windows').bulkAdd([
      { code: 'утро', title: 'Подъём', idx: 0, segments: [] },
      { code: 'работа', title: 'Рабочее', idx: 1, segments: [] },
    ])

    await legacy.table('cycles').add({
      id: 'cycle-legacy',
      directiveId: 3,
      code: 'т',
      title: 'Тестовый цикл',
      periodicity: { kind: 'ежедневно' },
      window: 'утро',
      dependsOnCycleId: null,
      tracked: true,
      placeId: null,
      physicalActivity: false,
      paused: false,
      collapseOnToday: false,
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
    })

    legacy.close()

    // Первое обращение к текущей SusDb открывает существующую базу
    // версии 6 и молча прогоняет .upgrade() до версии 7 — и, поскольку db
    // общий синглтон, дальше до текущей версии. profileWindows — таблица
    // версий 5–7, удалена целиком миграцией v8 (задача 7, п. 1.1): её
    // артефакт-проверка здесь больше не наблюдаема через db, table сама
    // по себе больше не существует (см. migration-v8.test.ts). CycleOp
    // снята целиком миграцией v10 (задача 9.5): у 'cycle-legacy' был ровно
    // один CycleOp ('op-legacy') — его поля переносятся на цикл.
    const cycle = (await db.cycles.get('cycle-legacy')) as Cycle
    expect(cycle.profiles).toEqual([])
    expect(cycle.energyCost).toBe(1)
    expect(cycle.effort).toBe(false)
    expect(cycle.durationMin).toBeNull()
  })
})
