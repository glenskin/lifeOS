/**
 * Миграция схемы v1 → v2 (docs/vault/patch-time.md).
 * Аддитивная: новая таблица windows, у операции window/durationMin/
 * durationActualMin, у дня blockedWindows. Открывается напрямую через
 * raw Dexie на версии 1 — до того, как базу увидит текущий SusDb,
 * уже задекларировавший version(2) с .upgrade().
 */

import { describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { db } from './schema'
import type { Day, Operation } from './schema'

describe('миграция v1 → v2', () => {
  it('не теряет существующие операции', async () => {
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
    await legacy.open()

    // Операция в форме версии 1 — полей window/durationMin/durationActualMin ещё нет.
    await legacy.table('operations').add({
      id: 'op-legacy',
      checkpointId: 'cp-legacy',
      cycleDayId: null,
      procStepId: null,
      placeId: null,
      contactId: null,
      code: 'op-1',
      title: 'Старая операция',
      kind: 'работа',
      status: 'не_начата',
      energyCost: 1,
      microVersion: null,
      afterId: null,
      tags: [],
      plannedFor: '2026-03-10',
      doneAt: null,
    })
    await legacy.table('days').add({
      onDate: '2026-03-10',
      profile: 'будни',
      energyPhysical: null,
      energyMental: null,
      budget: 11,
      loadFactors: [],
      focusOperationId: null,
    })
    legacy.close()

    // Первое обращение к текущей SusDb открывает уже существующую базу
    // версии 1 и молча прогоняет .upgrade() до версии 2.
    const ops = await db.operations.toArray()
    expect(ops).toHaveLength(1)

    const op = ops[0] as Operation
    expect(op.id).toBe('op-legacy')
    expect(op.title).toBe('Старая операция')
    expect(op.window).toBeNull()
    expect(op.durationMin).toBeNull()
    expect(op.durationActualMin).toBeNull()

    const day = (await db.days.get('2026-03-10')) as Day
    expect(day.blockedWindows).toEqual(['дорога_туда', 'работа', 'дорога_обратно'])
  })
})
