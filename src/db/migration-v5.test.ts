/**
 * Миграция схемы v4 → v5 (задача 4 — вертикальный срез становится
 * вводимым, а не только отображаемым). Аддитивная: новые таблицы
 * profileWindows и settings, существующие индексы не меняются.
 * Переносит данные, а не стирает:
 *   - windows: startsAt/endsAt/blockedByDefault/capacityMin удаляются
 *     из записей — окно обещает только idx (п. 1.3). Старое глобальное
 *     capacityMin переносится в profileWindows для всех пяти профилей
 *     как отправная точка — seed() перезапишет её осмысленными
 *     per-профильными значениями сразу после открытия базы;
 *   - settings: одна запись-синглтон с energyCarryOps, засеянная из
 *     LIMITS.energyCarryOps (п. 1.1);
 *   - operations: instanceNote/energyTypeOverride — новые поля, null
 *     у всех существующих операций.
 *
 * Открывается напрямую через raw Dexie на версии 4 — до того, как базу
 * увидит текущий SusDb, уже задекларировавший version(5) с .upgrade().
 * Отдельный файл от миграций v1→v4 по той же причине, что и у них: все
 * они делят одноимённую базу 'sus' через модульный синглтон db.
 */

import { describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { db } from './schema'
import type { Operation, ProfileWindow, Settings } from './schema'

describe('миграция v4 → v5', () => {
  it('переносит вместимость окон в profileWindows, засевает settings, добавляет поля операции', async () => {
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
    await legacy.open()

    await legacy.table('windows').bulkAdd([
      {
        code: 'утро',
        title: 'Подъём',
        startsAt: '07:30',
        endsAt: '08:30',
        idx: 0,
        blockedByDefault: false,
        capacityMin: 25,
      },
      {
        code: 'работа',
        title: 'Рабочее',
        startsAt: '09:00',
        endsAt: '19:00',
        idx: 1,
        blockedByDefault: true,
        capacityMin: 0,
      },
    ])

    await legacy.table('operations').add({
      id: 'op-legacy-v4',
      checkpointId: 'cp-legacy',
      cycleDayId: null,
      procStepId: null,
      placeId: null,
      contactId: null,
      code: 'op-1',
      title: 'Операция версии 4',
      kind: 'действие',
      status: 'не_начата',
      energyCost: 2,
      precision: false,
      effort: false,
      microVersion: null,
      afterId: null,
      notBeforeMin: null,
      templateOpId: null,
      overrideKind: 'нет',
      tags: [],
      plannedFor: null,
      doneAt: null,
      doneAtTs: null,
      window: null,
      durationMin: null,
      durationActualMin: null,
    })
    legacy.close()

    // Первое обращение к текущей SusDb открывает существующую базу
    // версии 4 и молча прогоняет .upgrade() до версии 5.
    const window = await db.windows.get('утро')
    expect(window).toBeDefined()
    expect(window).not.toHaveProperty('startsAt')
    expect(window).not.toHaveProperty('endsAt')
    expect(window).not.toHaveProperty('blockedByDefault')
    expect(window).not.toHaveProperty('capacityMin')

    const profiles: Array<ProfileWindow['profile']> = ['буднидома', 'будниофис', 'выходные', 'отпуск', 'дистанция3']
    for (const profile of profiles) {
      const pw = (await db.profileWindows.get([profile, 'утро'])) as ProfileWindow
      expect(pw?.capacityMin).toBe(25)
      const pwWork = (await db.profileWindows.get([profile, 'работа'])) as ProfileWindow
      expect(pwWork?.capacityMin).toBe(0)
    }

    const settings = (await db.settings.get('singleton')) as Settings
    expect(settings.energyCarryOps).toEqual({ физический: 1, умственный: 2, социальный: 1, сенсорный: 1 })

    const op = (await db.operations.get('op-legacy-v4')) as Operation
    expect(op.title).toBe('Операция версии 4')
    expect(op.instanceNote).toBeNull()
    expect(op.energyTypeOverride).toBeNull()
  })
})
