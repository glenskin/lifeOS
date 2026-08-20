/**
 * Время как второй ресурс планирования (docs/vault/patch-time.md,
 * обоснование — docs/vault/Время.md). Длительность и энергия не
 * выводятся друг из друга: операция без durationMin считается
 * неизвестной по времени, а не «занимает 30 минут» — этот дефолт
 * (LIMITS.defaultDurationMin) участвует только в оценке риска
 * (warning), не в отказе.
 *
 * С задачи 7 вместимость окна — его длина (end − start), одна и та же
 * во всех профилях: профили расходятся не вместимостью окна, а тем,
 * какие циклы в него попадают (см. Время.md, часть 1).
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { db, LIMITS } from './schema'
import type { Goal, Checkpoint, Operation, Day } from './schema'
import { WINDOWS } from './seed'
import {
  createGoal,
  createCheckpoint,
  createOperation,
  updateOperation,
  getOperation,
  createCycle,
  createCycleOp,
  ensureInstances,
} from './repo'
import { computeWindowCapacity, computeDayBudget, canPlanOperation, shouldCheckPlanning } from './computed'

beforeEach(async () => {
  await Promise.all([
    db.goals.clear(),
    db.checkpoints.clear(),
    db.operations.clear(),
    db.days.clear(),
    db.windows.clear(),
    db.cycles.clear(),
    db.cycleOps.clear(),
    db.cycleInstances.clear(),
  ])
  await db.windows.bulkPut(WINDOWS)
})

function goalInput(overrides: Partial<Goal> = {}): Omit<Goal, 'id'> {
  return {
    directiveId: 1,
    zoneId: null,
    title: 'Тестовая цель',
    essence: '',
    status: 'планируется',
    phase: 'разведка',
    influence: 'улучшение',
    horizon: null,
    startDeadline: null,
    reconStopRule: null,
    killCriteria: null,
    createdAt: '2026-01-01',
    closedAt: null,
    closeReason: null,
    ...overrides,
  }
}

function checkpointInput(goalId: string, overrides: Partial<Checkpoint> = {}): Omit<Checkpoint, 'id'> {
  return {
    goalId,
    idx: 0,
    title: 'Тестовый чек-поинт',
    plannedAt: null,
    actualAt: null,
    replicantOf: null,
    ...overrides,
  }
}

function operationInput(
  checkpointId: string | null,
  overrides: Partial<Omit<Operation, 'id'>> = {},
): Omit<Operation, 'id'> {
  return {
    checkpointId,
    cycleDayId: null,
    procStepId: null,
    zoneId: null,
    placeId: null,
    contactId: null,
    code: 'op-1',
    title: 'Тестовая операция',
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
    window: null,
    durationMin: null,
    durationActualMin: null,
    ...overrides,
  }
}

async function newCheckpointId(): Promise<string> {
  const goalId = await createGoal(goalInput())
  return createCheckpoint(checkpointInput(goalId))
}

describe('вместимость окна — фиксированная длина, одна и та же во всех профилях', () => {
  it('утро 240, день 360, вечер 240, ночь 600 — вне зависимости от профиля дня', async () => {
    const capacities = await computeWindowCapacity('2026-03-11')
    const byCode = new Map(capacities.map((c) => [c.code, c.totalMin]))
    expect(byCode.get('утро')).toBe(240)
    expect(byCode.get('день')).toBe(360)
    expect(byCode.get('вечер')).toBe(240)
    expect(byCode.get('ночь')).toBe(600)
  })

  it('известные и неизвестные операции считаются раздельно', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-03-09'

    // Профиль «отпуск» — пять операций default-типа (умственный)
    // стоимостью 1 не должны упереться в энергобюджет: тест проверяет
    // раздельный счёт по времени, а не отказ по энергии.
    await db.days.put({
      onDate,
      profile: 'отпуск',
      state: 'обычное',
      energyPhysical: null,
      energyMental: null,
      budget: 18,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    })

    await createOperation(
      operationInput(cpId, { code: 'k1', plannedFor: onDate, window: 'вечер', durationMin: 40 }),
    )
    await createOperation(
      operationInput(cpId, { code: 'k2', plannedFor: onDate, window: 'вечер', durationMin: 20 }),
    )
    for (const code of ['u1', 'u2', 'u3']) {
      await createOperation(
        operationInput(cpId, { code, plannedFor: onDate, window: 'вечер', durationMin: null }),
      )
    }

    const capacities = await computeWindowCapacity(onDate)
    const evening = capacities.find((c) => c.code === 'вечер')
    expect(evening?.plannedKnownMin).toBe(60)
    expect(evening?.unestimatedCount).toBe(3)
    expect(evening?.plannedUnknownMin).toBe(3 * LIMITS.defaultDurationMin)
  })

  it('вместимость окна одинакова в разных профилях — расходятся циклы, не длина окна', async () => {
    const before = (await computeWindowCapacity('2026-03-11')).find((c) => c.code === 'вечер')

    await db.days.put({
      onDate: '2026-03-12',
      profile: 'отпуск',
      state: 'обычное',
      energyPhysical: null,
      energyMental: null,
      budget: 0,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    })
    const after = (await computeWindowCapacity('2026-03-12')).find((c) => c.code === 'вечер')

    expect(after?.totalMin).toBe(before?.totalMin)
  })

  it('окна возвращаются в порядке времени начала: утро, день, вечер, ночь', async () => {
    const capacities = await computeWindowCapacity('2026-04-07')
    expect(capacities.map((c) => c.code)).toEqual(['утро', 'день', 'вечер', 'ночь'])
  })
})

describe('canPlanOperation — обе проверки: энергия и время', () => {
  it('операция цели не планируется в окно, уже полностью занятое операцией цикла (задача 7)', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-03-13'

    const cycleId = await createCycle({
      directiveId: 3,
      zoneId: 'zone-test',
      code: 'н',
      title: 'Наём',
      periodicity: { kind: 'без_ограничения' },
      window: 'день',
      dependsOnCycleId: null,
      tracked: false,
      placeId: null,
      paused: false,
      collapseOnToday: false,
      profiles: [],
    })
    await createCycleOp({
      cycleId,
      code: 'нA',
      title: 'Рабочий день',
      energyCost: 2,
      effort: false,
      microVersion: null,
      durationMin: 360,
      idx: 0,
      window: null,
      placeId: null,
    })

    // Экземпляр цикла найма на сегодня занимает всю вместимость окна
    // «день» (360 мин) — остатка для операции цели уже нет.
    await ensureInstances(onDate)
    const opId = await createOperation(operationInput(cpId, { energyCost: 1, durationMin: 10 }))

    const result = await canPlanOperation(opId, onDate, 'день')
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/минут/)
  })

  it('планирование при превышении известного отклоняется', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-03-14'

    // «Вечер» — 240 минут, 230 уже точно заняты другой операцией.
    await createOperation(
      operationInput(cpId, { code: 'op-busy', plannedFor: onDate, window: 'вечер', durationMin: 230 }),
    )
    const opId = await createOperation(
      operationInput(cpId, { code: 'op-new', energyCost: 1, durationMin: 20 }),
    )

    const result = await canPlanOperation(opId, onDate, 'вечер')
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/минут/)
  })

  it('планирование при возможном превышении за счёт неоценённых даёт предупреждение и проходит', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-03-17'

    // Профиль «отпуск» — умственный бюджет шире, чтобы восемь операций
    // стоимостью 1 не упёрлись в него раньше времени: тест проверяет
    // предупреждение по времени, а не отказ по энергии.
    await db.days.put({
      onDate,
      profile: 'отпуск',
      state: 'обычное',
      energyPhysical: null,
      energyMental: null,
      budget: 18,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    })

    // «Вечер» — 240 минут. Семь операций без оценки «съедают» 7×30=210
    // по грубой прикидке, но это не факт. Стоимость 0 — тест проверяет
    // только время, энергобюджет тут не при чём.
    for (const code of ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7']) {
      await createOperation(
        operationInput(cpId, { code, energyCost: 0, plannedFor: onDate, window: 'вечер', durationMin: null }),
      )
    }
    // Известно точно: 40 минут — само по себе укладывается в 240,
    // превышение не гарантировано.
    const opId = await createOperation(
      operationInput(cpId, { code: 'op-new', energyCost: 0, durationMin: 40 }),
    )

    const result = await canPlanOperation(opId, onDate, 'вечер')
    expect(result.ok).toBe(true)
    expect(result.warning).toMatch(/оценки/)
  })

  it('операция не планируется, если не хватает энергии, даже когда минут хватает', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-03-15'

    const day: Day = {
      onDate,
      profile: 'буднидома',
      // «болезнь» — состояние, не профиль (см. Состояние.md).
      state: 'болезнь',
      energyPhysical: null,
      energyMental: null,
      budget: 4,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    }
    await db.days.put(day)

    // Обе операции без вида «контакт» и без места — тип по умолчанию
    // умственный. Умственный бюджет буднидома×болезнь = round(2×2×1.0×0.4) = 2,
    // op-busy уже занимает его целиком — свободно 0.
    await createOperation(
      operationInput(cpId, {
        code: 'op-busy',
        energyCost: 2,
        plannedFor: onDate,
        window: 'утро',
        durationMin: 20,
      }),
    )
    const opId = await createOperation(
      operationInput(cpId, { code: 'op-new', energyCost: 1, durationMin: 20 }),
    )

    // «Вечер» не занят по времени — отказ должен быть по энергии.
    const result = await canPlanOperation(opId, onDate, 'вечер')
    expect(result.ok).toBe(false)
    // Формулировка задаётся спецификацией (Энергия.md), не подгоняется
    // под тест: «Тип занят ...» (см. задача 3, п. 0.3).
    expect(result.reason).toMatch(/умственн.*занят/i)
  })
})

describe('операции от процедур требуют длительность', () => {
  it('операция от шага процедуры без длительности отклоняется', async () => {
    await expect(
      createOperation(
        operationInput(null, {
          procStepId: 'step-1',
          durationMin: null,
        }),
      ),
    ).rejects.toThrow()
  })

  it('операция от шага процедуры с указанной длительностью создаётся', async () => {
    const id = await createOperation(
      operationInput(null, { procStepId: 'step-1', durationMin: 120 }),
    )
    expect(await getOperation(id)).toBeDefined()
  })
})

describe('shouldCheckPlanning — когда проверять при обновлении', () => {
  function baseOp(overrides: Partial<Operation> = {}): Operation {
    return {
      id: 'op-1',
      checkpointId: 'cp-1',
      cycleDayId: null,
      procStepId: null,
      zoneId: null,
      placeId: null,
      contactId: null,
      code: 'op-1',
      title: 'Операция',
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
      instanceNote: null,
      energyTypeOverride: null,
      tags: [],
      plannedFor: '2026-03-20',
      doneAt: null,
      doneAtTs: null,
      window: 'вечер',
      durationMin: 30,
      durationActualMin: null,
      ...overrides,
    }
  }

  it('не проверяет смену только статуса', () => {
    expect(shouldCheckPlanning(baseOp(), { status: 'выполнена' })).toBe(false)
  })

  it('не проверяет снятие с дня (plannedFor → null)', () => {
    expect(shouldCheckPlanning(baseOp(), { plannedFor: null })).toBe(false)
  })

  it('не проверяет уменьшение стоимости', () => {
    expect(shouldCheckPlanning(baseOp({ energyCost: 3 }), { energyCost: 2 })).toBe(false)
  })

  it('не проверяет уменьшение длительности', () => {
    expect(shouldCheckPlanning(baseOp({ durationMin: 60 }), { durationMin: 30 })).toBe(false)
  })

  it('не проверяет правку title/tags/microVersion/afterId', () => {
    expect(
      shouldCheckPlanning(baseOp(), { title: 'Другое название', tags: ['x'], microVersion: 'мин.' }),
    ).toBe(false)
  })

  it('проверяет постановку в день (plannedFor: null → дата) при выбранном окне', () => {
    expect(
      shouldCheckPlanning(baseOp({ plannedFor: null }), { plannedFor: '2026-03-20' }),
    ).toBe(true)
  })

  it('проверяет перенос на другой день', () => {
    expect(shouldCheckPlanning(baseOp(), { plannedFor: '2026-03-21' })).toBe(true)
  })

  it('проверяет смену окна при непустом plannedFor', () => {
    expect(shouldCheckPlanning(baseOp(), { window: 'ночь' })).toBe(true)
  })

  it('проверяет увеличение стоимости у уже запланированной операции', () => {
    expect(shouldCheckPlanning(baseOp(), { energyCost: 3 })).toBe(true)
  })

  it('проверяет увеличение длительности у уже запланированной операции', () => {
    expect(shouldCheckPlanning(baseOp(), { durationMin: 60 })).toBe(true)
  })
})

describe('repo.updateOperation — проверка планирования вызывается по правилам shouldCheckPlanning', () => {
  it('отметка «выполнена» при превышенном бюджете проходит', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-03-22'
    await db.days.put({
      onDate,
      profile: 'буднидома',
      state: 'обычное',
      energyPhysical: null,
      energyMental: null,
      budget: 11,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    })

    // Умственный бюджет буднидома×обычное = round(2×2×1×1) = 4. Оба
    // окна оставлены пустыми (window: null) — createOperation тогда
    // не запускает checkPlanCapacity вовсе, план может превысить пул
    // ещё на этапе планирования, не только задним числом.
    const opId = await createOperation(operationInput(cpId, { energyCost: 3, plannedFor: onDate }))
    await createOperation(
      operationInput(cpId, { code: 'op-2', energyCost: 2, plannedFor: onDate }),
    )

    const budget = await computeDayBudget(onDate)
    const mental = budget.find((t) => t.type === 'умственный')!
    expect(mental.planned.byGoals).toBeGreaterThan(mental.total)

    await expect(updateOperation(opId, { status: 'выполнена' })).resolves.toBeUndefined()
    expect((await getOperation(opId))?.status).toBe('выполнена')
  })

  it('снятие операции с дня проходит', async () => {
    const cpId = await newCheckpointId()
    const opId = await createOperation(
      // Снятие с дня не проверяется вовсе (shouldCheckPlanning) — окно
      // и его вместимость здесь не имеют значения.
      operationInput(cpId, { energyCost: 3, plannedFor: '2026-03-23', window: 'вечер', durationMin: 35 }),
    )

    await expect(updateOperation(opId, { plannedFor: null })).resolves.toBeUndefined()
    expect((await getOperation(opId))?.plannedFor).toBeNull()
  })

  it('повышение стоимости у запланированной операции при исчерпанном бюджете отклоняется', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-03-24'
    await db.days.put({
      onDate,
      profile: 'буднидома', // умственный бюджет типа round(2×2×1×1) = 4
      state: 'обычное',
      energyPhysical: null,
      energyMental: null,
      budget: 11,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    })

    // Обе операции без вида «контакт» и без места — тип умственный.
    // Каждая стоит 2, план типа = 4 из бюджета 4 — уже полностью занят.
    const opId = await createOperation(
      operationInput(cpId, { energyCost: 2, plannedFor: onDate, window: 'вечер', durationMin: 20 }),
    )
    await createOperation(
      operationInput(cpId, { code: 'op-2', energyCost: 2, plannedFor: onDate, window: 'ночь', durationMin: 10 }),
    )

    // Собственный текущий след opId (2) исключается из базы — но даже
    // без него свободно только 4 − 2(op-2) = 2, а претендует на 3.
    await expect(updateOperation(opId, { energyCost: 3 })).rejects.toThrow()
  })

  it('понижение стоимости проходит', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-03-25'
    await db.days.put({
      onDate,
      profile: 'буднидома',
      state: 'болезнь',
      energyPhysical: null,
      energyMental: null,
      budget: 4,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    })

    const opId = await createOperation(
      operationInput(cpId, { energyCost: 2, plannedFor: onDate, window: 'вечер', durationMin: 20 }),
    )

    await expect(updateOperation(opId, { energyCost: 1 })).resolves.toBeUndefined()
    expect((await getOperation(opId))?.energyCost).toBe(1)
  })

  it('перенос на другой день проверяется заново', async () => {
    const cpId = await newCheckpointId()
    const day2 = '2026-03-28'

    // «Вечер» — 240 минут, на day2 уже точно заняты все 240 другой операцией.
    await createOperation(
      operationInput(cpId, {
        code: 'op-busy-day2',
        energyCost: 1,
        plannedFor: day2,
        window: 'вечер',
        durationMin: 240,
      }),
    )

    const opId = await createOperation(
      operationInput(cpId, { energyCost: 1, plannedFor: '2026-03-27', window: 'вечер', durationMin: 30 }),
    )

    // На новый день «вечер» уже занят другой операцией — перенос должен отклониться.
    await expect(updateOperation(opId, { plannedFor: day2 })).rejects.toThrow()
  })
})
