/**
 * Миграция схемы v2 → v3 (docs/vault/Прецизионность.md, docs/vault/Энергия.md).
 * Аддитивная по индексам: Goal теряет depth, Operation получает
 * precision/effort. Открывается напрямую через raw Dexie на версии 2 —
 * до того, как базу увидит текущий SusDb, уже задекларировавший
 * version(3) с .upgrade(). Отдельный файл от миграции v1 → v2: обе
 * миграции открывают одноимённую базу 'sus' через модульный синглтон
 * db, и в одном тестовом файле они бы делили состояние друг с другом.
 */

import { describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { db } from './schema'
import type { Goal, Operation } from './schema'

describe('миграция v2 → v3', () => {
  it('не теряет существующие цели и операции', async () => {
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
    await legacy.open()

    // Цель в форме версии 2 — с полем depth, которого в версии 3 больше нет.
    await legacy.table('goals').add({
      id: 'goal-legacy',
      directiveId: 1,
      title: 'Старая цель',
      essence: '',
      status: 'активна',
      phase: 'исполнение',
      depth: 2,
      influence: 'улучшение',
      horizon: null,
      startDeadline: null,
      reconStopRule: null,
      killCriteria: null,
      createdAt: '2026-01-01',
      closedAt: null,
      closeReason: null,
    })

    // Операция в форме версии 2 — полей precision/effort ещё нет.
    await legacy.table('operations').add({
      id: 'op-legacy-v2',
      checkpointId: 'cp-legacy',
      cycleDayId: null,
      procStepId: null,
      placeId: null,
      contactId: null,
      code: 'op-1',
      title: 'Операция версии 2',
      kind: 'работа',
      status: 'не_начата',
      energyCost: 2,
      microVersion: null,
      afterId: null,
      tags: [],
      plannedFor: null,
      doneAt: null,
      window: null,
      durationMin: null,
      durationActualMin: null,
    })
    legacy.close()

    // Первое обращение к текущей SusDb открывает уже существующую базу
    // версии 2 и молча прогоняет .upgrade() до версии 3.
    const goal = (await db.goals.get('goal-legacy')) as Goal
    expect(goal).toBeDefined()
    expect(goal.title).toBe('Старая цель')
    expect((goal as unknown as { depth?: unknown }).depth).toBeUndefined()

    const op = (await db.operations.get('op-legacy-v2')) as Operation
    expect(op).toBeDefined()
    expect(op.title).toBe('Операция версии 2')
    expect(op.precision).toBe(false)
    expect(op.effort).toBe(false)
  })
})
