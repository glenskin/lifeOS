/**
 * Время как второй ресурс планирования (docs/vault/patch-time.md,
 * обоснование — docs/vault/Время.md). Длительность и энергия не
 * выводятся друг из друга: операция без durationMin считается
 * неизвестной по времени, а не «занимает 30 минут» — этот дефолт
 * (LIMITS.defaultDurationMin) участвует только в оценке риска
 * (warning), не в отказе.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { db, LIMITS } from './schema'
import type { Goal, Checkpoint, Operation, Day } from './schema'
import { WINDOWS, PROFILE_WINDOWS } from './seed'
import {
  createGoal,
  createCheckpoint,
  createOperation,
  updateOperation,
  getOperation,
  setDayWindowCapacityOverride,
  clearDayWindowCapacityOverride,
  createCycle,
  createCycleOp,
  ensureInstances,
} from './repo'
import {
  computeWindowCapacity,
  computeDayBudget,
  canPlanOperation,
  shouldCheckPlanning,
  flattenWindowSegments,
} from './computed'
import type { WindowCapacity } from './computed'

beforeEach(async () => {
  await Promise.all([
    db.goals.clear(),
    db.checkpoints.clear(),
    db.operations.clear(),
    db.days.clear(),
    db.windows.clear(),
    db.profileWindows.clear(),
  ])
  await db.windows.bulkPut(WINDOWS)
  await db.profileWindows.bulkPut(PROFILE_WINDOWS)
})

function goalInput(overrides: Partial<Goal> = {}): Omit<Goal, 'id'> {
  return {
    directiveId: 1,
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

describe('вместимость окна', () => {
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
      windowCapacityOverrides: [],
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

  it('рабочее окно вмещает ровно восьмичасовой рабочий день в профиле «буднидома»', async () => {
    // Дня нет — вместимость выводится из профиля «буднидома» (см. п. 1.2).
    // С задачи 6 наём вошёл циклом с операцией 480 мин внутри этого окна —
    // вместимость больше не 0 («занято» как флаг), а точно 480: свободное
    // считается как остаток окна за вычетом операции (см. Время.md,
    // задача 6, часть 5.3).
    const capacities = await computeWindowCapacity('2026-03-11')
    const work = capacities.find((c) => c.code === 'работа')
    expect(work?.totalMin).toBe(480)
  })

  it('окно «дорога_туда» отсутствует (вместимость 0) в профиле «буднидома» — дома дороги нет', async () => {
    const capacities = await computeWindowCapacity('2026-03-11')
    const commute = capacities.find((c) => c.code === 'дорога_туда')
    expect(commute?.totalMin).toBe(0)
  })

  it('профиль «отпуск» освобождает рабочее окно', async () => {
    const day: Day = {
      onDate: '2026-03-12',
      profile: 'отпуск',
      state: 'обычное',
      energyPhysical: null,
      energyMental: null,
      budget: 18,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
      windowCapacityOverrides: [],
    }
    await db.days.put(day)

    const capacities = await computeWindowCapacity('2026-03-12')
    const work = capacities.find((c) => c.code === 'работа')
    expect(work?.totalMin).toBeGreaterThan(0)
  })
})

describe('canPlanOperation — обе проверки: энергия и время', () => {
  it('операция не планируется в окно с нулевой вместимостью в сегодняшнем профиле', async () => {
    const cpId = await newCheckpointId()
    const opId = await createOperation(operationInput(cpId, { energyCost: 1, durationMin: 10 }))

    // «Дорога туда» отсутствует в профиле буднидома (дома дороги нет) —
    // вместимость 0 (см. задача 4, п. 1.2/2.3), а не отдельный флаг
    // «занято»: capacity=0 сама по себе и есть отказ.
    const result = await canPlanOperation(opId, '2026-03-13', 'дорога_туда')
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/нет в сегодняшнем профиле/)
  })

  it('операция цели не планируется в «работа», уже полностью занятое операцией найма (задача 6, часть 5.3)', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-03-13'

    const cycleId = await createCycle({
      directiveId: 3,
      code: 'н',
      title: 'Наём',
      periodicity: { kind: 'ежедневно' },
      window: 'работа',
      dependsOnCycleId: null,
      tracked: false,
      placeId: null,
      physicalActivity: false,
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
      durationMin: 480,
      idx: 0,
      window: null,
    })

    // Экземпляр цикла найма на сегодня занимает всю вместимость окна
    // «работа» (480 мин) — остатка для операции цели уже нет.
    await ensureInstances(onDate)
    const opId = await createOperation(operationInput(cpId, { energyCost: 1, durationMin: 10 }))

    const result = await canPlanOperation(opId, onDate, 'работа')
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/минут/)
  })

  it('планирование при превышении известного отклоняется', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-03-14'

    // Окно «поздний_вечер» — свободная вместимость 40 минут (задаётся
    // настройкой окна, не длиной интервала — см. задача 3, п. 4.2), 30
    // уже точно заняты другой операцией. «Обед» с задачи 5 (п. 1.4) не
    // отслеживается вовсе — для проверки блокировки по минутам нужно
    // отслеживаемое окно.
    await createOperation(
      operationInput(cpId, { code: 'op-busy', plannedFor: onDate, window: 'поздний_вечер', durationMin: 30 }),
    )
    const opId = await createOperation(
      operationInput(cpId, { code: 'op-new', energyCost: 1, durationMin: 20 }),
    )

    const result = await canPlanOperation(opId, onDate, 'поздний_вечер')
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/минут/)
  })

  it('планирование при возможном превышении за счёт неоценённых даёт предупреждение и проходит', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-03-17'

    // Профиль «отпуск» — умственный бюджет типа шире (round(2×2×1.8×1.0)=7),
    // чтобы пять операций стоимостью 1 не упёрлись в него раньше времени:
    // тест проверяет предупреждение по времени, а не отказ по энергии.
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
      windowCapacityOverrides: [],
    })

    // Окно «вечер» — 150 минут. Четыре операции без оценки уже
    // «съедают» 4×30=120 по грубой прикидке, но это не факт.
    for (const code of ['u1', 'u2', 'u3', 'u4']) {
      await createOperation(
        operationInput(cpId, { code, plannedFor: onDate, window: 'вечер', durationMin: null }),
      )
    }
    // Известно точно: 40 минут. 40 + 120 (оценка) = 160 > 150, но
    // 40 само по себе в 150 укладывается — превышение не гарантировано.
    const opId = await createOperation(
      operationInput(cpId, { code: 'op-new', energyCost: 1, durationMin: 40 }),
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
      blockedWindows: ['дорога_туда', 'работа', 'обед', 'дорога_обратно', 'поздний_вечер'],
      windowCapacityOverrides: [],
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

    // «Вечер» не заблокирован при болезни и не занят по времени.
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
    expect(shouldCheckPlanning(baseOp(), { window: 'обед' })).toBe(true)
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
      windowCapacityOverrides: [],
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
    expect(mental.byGoals).toBeGreaterThan(mental.total)

    await expect(updateOperation(opId, { status: 'выполнена' })).resolves.toBeUndefined()
    expect((await getOperation(opId))?.status).toBe('выполнена')
  })

  it('снятие операции с дня проходит', async () => {
    const cpId = await newCheckpointId()
    const opId = await createOperation(
      // Снятие с дня не проверяется вовсе (shouldCheckPlanning) — окно
      // и его вместимость здесь не имеют значения.
      operationInput(cpId, { energyCost: 3, plannedFor: '2026-03-23', window: 'обед', durationMin: 35 }),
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
      windowCapacityOverrides: [],
    })

    // Обе операции без вида «контакт» и без места — тип умственный.
    // Каждая стоит 2, план типа = 4 из бюджета 4 — уже полностью занят.
    const opId = await createOperation(
      operationInput(cpId, { energyCost: 2, plannedFor: onDate, window: 'вечер', durationMin: 20 }),
    )
    await createOperation(
      operationInput(cpId, { code: 'op-2', energyCost: 2, plannedFor: onDate, window: 'обед', durationMin: 10 }),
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
      windowCapacityOverrides: [],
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

    // «Вечер» буднидома вмещает 100 минут — на day2 уже точно заняты
    // все 100 другой операцией.
    await createOperation(
      operationInput(cpId, {
        code: 'op-busy-day2',
        energyCost: 1,
        plannedFor: day2,
        window: 'вечер',
        durationMin: 100,
      }),
    )

    const opId = await createOperation(
      operationInput(cpId, { energyCost: 1, plannedFor: '2026-03-27', window: 'вечер', durationMin: 30 }),
    )

    // На новый день «вечер» уже занят другой операцией — перенос должен отклониться.
    await expect(updateOperation(opId, { plannedFor: day2 })).rejects.toThrow()
  })
})

describe('вместимость не отслеживается (задача 5, п. 1.4)', () => {
  it('окно без отслеживаемой вместимости никогда не блокирует по времени', async () => {
    const cpId = await newCheckpointId()
    const onDate = '2026-04-01'

    // «Обед» в буднидома — null (см. seed.ts PROFILE_CAPACITY): время
    // целиком твоё, урывать нечего. Любая длительность укладывается.
    await createOperation(
      operationInput(cpId, { code: 'op-busy', plannedFor: onDate, window: 'обед', durationMin: 1000 }),
    )
    const opId = await createOperation(
      operationInput(cpId, { code: 'op-new', energyCost: 1, durationMin: 500 }),
    )

    const result = await canPlanOperation(opId, onDate, 'обед')
    expect(result.ok).toBe(true)
    expect(result.warning).toBeUndefined()
  })

  it('computeWindowCapacity отдаёт totalMin = null для нетрекаемого окна', async () => {
    const capacities = await computeWindowCapacity('2026-04-02')
    const lunch = capacities.find((c) => c.code === 'обед')
    expect(lunch?.totalMin).toBeNull()
  })

  /**
   * Живой баг из отчёта (задача 6, п. 1.4): «Подъём 0 из 21, ПРЕВЫШЕНО»
   * при единственной операции «Зарядка» на 25 минут. Обнаружено при
   * проверке в браузере — day.windowCapacityOverrides хранит
   * устаревшую перегрузку (21) для «утро», окно при этом нетрекаемое
   * на уровне профиля. Перегрузка не может вернуть вместимость тому,
   * чего не существует — untracked побеждает даже настоящий override.
   */
  it('устаревшая перегрузка дня не возвращает вместимость нетрекаемому окну', async () => {
    const onDate = '2026-04-08'
    await setDayWindowCapacityOverride(onDate, 'утро', 21)

    const capacities = await computeWindowCapacity(onDate)
    const morning = capacities.find((c) => c.code === 'утро')
    expect(morning?.totalMin).toBeNull()
    expect(morning?.overridden).toBe(false)
  })
})

describe('перегрузка вместимости окна на сегодня (задача 5, п. 2.7)', () => {
  it('setDayWindowCapacityOverride перекрывает профильное значение и помечает overridden', async () => {
    const before = (await computeWindowCapacity('2026-04-03')).find((c) => c.code === 'работа')
    expect(before?.totalMin).toBe(480)
    expect(before?.overridden).toBe(false)

    await setDayWindowCapacityOverride('2026-04-03', 'работа', 20)

    const after = (await computeWindowCapacity('2026-04-03')).find((c) => c.code === 'работа')
    expect(after?.totalMin).toBe(20)
    expect(after?.overridden).toBe(true)
  })

  it('clearDayWindowCapacityOverride возвращает значение профиля, не трогая другие окна', async () => {
    await setDayWindowCapacityOverride('2026-04-04', 'работа', 20)
    await setDayWindowCapacityOverride('2026-04-04', 'вечер', 15)

    await clearDayWindowCapacityOverride('2026-04-04', 'работа')

    const capacities = await computeWindowCapacity('2026-04-04')
    const work = capacities.find((c) => c.code === 'работа')
    const evening = capacities.find((c) => c.code === 'вечер')
    expect(work?.totalMin).toBe(480)
    expect(work?.overridden).toBe(false)
    expect(evening?.totalMin).toBe(15)
    expect(evening?.overridden).toBe(true)
  })

  it('перегрузка не меняет вместимость профиля для других дней', async () => {
    await setDayWindowCapacityOverride('2026-04-05', 'работа', 90)

    const otherDay = (await computeWindowCapacity('2026-04-06')).find((c) => c.code === 'работа')
    expect(otherDay?.totalMin).toBe(480)
    expect(otherDay?.overridden).toBe(false)
  })
})

describe('порядок окон по времени с idx-фолбэком (задача 5, п. 2.6)', () => {
  it('окна с сегментами идут по времени начала, окна без сегментов — в хвосте по idx', async () => {
    const capacities = await computeWindowCapacity('2026-04-07')
    const timed = capacities.filter((c) => c.segments.length > 0)
    const untimed = capacities.filter((c) => c.segments.length === 0)

    const minutes = timed.map((c) => {
      const [h, m] = c.segments[0].start.split(':').map(Number)
      return h * 60 + m
    })
    expect(minutes).toEqual([...minutes].sort((a, b) => a - b))

    // «День» — без сегментов в сиде, должен оказаться в хвосте.
    const lastTimedIdx = capacities.indexOf(timed[timed.length - 1])
    const dayWindowIdx = capacities.findIndex((c) => c.code === 'день')
    expect(dayWindowIdx).toBeGreaterThan(lastTimedIdx)
    expect(untimed.map((c) => c.idx)).toEqual([...untimed.map((c) => c.idx)].sort((a, b) => a - b))
  })
})

describe('flattenWindowSegments — порядок отрезков по собственному времени (задача 6, часть 1.2)', () => {
  function windowCapacity(overrides: Partial<WindowCapacity> & Pick<WindowCapacity, 'code' | 'title'>): WindowCapacity {
    return {
      idx: 0,
      totalMin: null,
      plannedKnownMin: 0,
      plannedUnknownMin: 0,
      unestimatedCount: 0,
      segments: [],
      overridden: false,
      ...overrides,
    }
  }

  it('прерванное окно выводится в порядке Рабочее · Обед · Рабочее продолжение', () => {
    // Точное воспроизведение бага из отчёта: «Рабочее» 11:00–13:00 и
    // 14:00–19:00, «Обед» 13:00–14:00 между ними. Раньше продолжение
    // окна наследовало место в списке от первого отрезка того же окна
    // (11:00) и оказывалось перед «Обедом» — правильный порядок
    // сортирует каждый отрезок по его собственному времени начала.
    const work = windowCapacity({
      code: 'работа',
      title: 'Рабочее',
      idx: 0,
      segments: [
        { start: '11:00', end: '13:00' },
        { start: '14:00', end: '19:00' },
      ],
    })
    const lunch = windowCapacity({
      code: 'обед',
      title: 'Обед',
      idx: 1,
      segments: [{ start: '13:00', end: '14:00' }],
    })

    const slots = flattenWindowSegments([work, lunch])

    expect(slots.map((s) => `${s.window.code}#${s.segmentIndex}`)).toEqual([
      'работа#0',
      'обед#0',
      'работа#1',
    ])
    expect(slots[0].isFirst).toBe(true)
    expect(slots[1].isFirst).toBe(true)
    expect(slots[2].isFirst).toBe(false)
  })

  it('окна без сегментов уходят в хвост по idx, как и раньше', () => {
    const timed = windowCapacity({ code: 'утро', title: 'Подъём', idx: 0, segments: [{ start: '07:00', end: '07:45' }] })
    const untimed = windowCapacity({ code: 'день', title: 'День', idx: 1, segments: [] })

    const slots = flattenWindowSegments([untimed, timed])

    expect(slots.map((s) => s.window.code)).toEqual(['утро', 'день'])
  })
})
