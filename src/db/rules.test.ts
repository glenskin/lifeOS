/**
 * Правила домена из CLAUDE.md — раздел «Правила домена, которые нельзя
 * нарушать». Каждое правило либо проверяется по существу против уже
 * написанного кода, либо помечено test.todo, если механизм ещё не
 * реализован. Реализация внутри теста не выдумывается ради зелёного цвета.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import type { Goal, Checkpoint, Day } from './schema'
import { computeDayBudget } from './computed'
import {
  createGoal,
  createCheckpoint,
  createOperation,
  updateOperation,
  getOperation,
  createCycle,
  createCycleOp,
  ensureInstances,
  overrideInstanceOp,
} from './repo'

beforeEach(async () => {
  await Promise.all([
    db.goals.clear(),
    db.checkpoints.clear(),
    db.operations.clear(),
    db.days.clear(),
    db.cycles.clear(),
    db.cycleOps.clear(),
    db.cycleInstances.clear(),
  ])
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

/* ────────────────────────────────────────────────────────────
   Баллы. Таблицы и полей для баллов в schema.ts нет — механика
   не реализована. Тесты фиксируют ожидаемое поведение на будущее.
   ──────────────────────────────────────────────────────────── */

describe('баллы', () => {
  it.todo(
    'баланс баллов никогда не уходит ниже нуля — списание, доводящее баланс до отрицательного, обрезается нулём, а не уходит в минус',
  )

  it.todo(
    'пропуск еженедельного обзора не начисляет штраф — отсутствие обзора за период не списывает баллы и не создаёт долг',
  )

  it.todo(
    'день тишины начисляет баллы, а не списывает — день, отмеченный как день тишины, даёт положительное начисление, даже если операции не выполнялись',
  )

  it.todo(
    'питание не штрафуется ни при каких условиях — операции и события с содержанием «питание» никогда не порождают списание баллов, включая пропуск и срыв',
  )

  it.todo(
    'закрытие цели без достижения начисляет баллы, а не отнимает — closeGoal(id, "закрыта_без_достижения", ...) должен начислять баллы через тот же механизм, что и обычное завершение, а не списывать их',
  )
})

/* ────────────────────────────────────────────────────────────
   Здоровье цели и сигналы, завязанные на сдвиг директивы.
   computeGoalHealth() сегодня не читает directiveId и не смотрит
   на stateAt/stateNote родительской директивы — сравнения «был ли
   сдвиг» в коде нет вовсе, поэтому дифференциации по influence тоже нет.
   ──────────────────────────────────────────────────────────── */

describe('сигналы по типу влияния цели', () => {
  it.todo(
    'цель типа «поддержание» не даёт сигнала при отсутствии сдвига директивы — computeGoalHealth не должен помечать сигналом goal.influence === "поддержание", если родительская директива (directiveId → stateAt/stateNote) не менялась',
  )

  it.todo(
    'цель типа «предотвращение» не даёт сигнала при отсутствии сдвига директивы — тот же критерий для goal.influence === "предотвращение"',
  )

  it.todo(
    'сигнал об отсутствии сдвига директивы уместен только для «улучшения» — только goal.influence === "улучшение" может получить сигнал по этому критерию',
  )
})

/* ────────────────────────────────────────────────────────────
   Бюджет дня. computeDayBudget уже считает `over`, но ничего
   в repo.ts не блокирует планирование операции в день, где план
   уже превышает бюджет — такой проверки нет. Выполнение блокировать
   и не должно: это уже верно сегодня, потому что никакой проверки
   бюджета в updateOperation нет вовсе. Реальным тестом фиксируем
   именно эту половину; блокировку планирования — todo.
   ──────────────────────────────────────────────────────────── */

describe('бюджет дня', () => {
  it.todo(
    'превышение бюджета блокирует планирование — попытка запланировать операцию (plannedFor) на день, где план уже превышает бюджет, должна отклоняться; сейчас createOperation/updateOperation бюджет не проверяют вовсе',
  )

  it('превышение бюджета не блокирует выполнение уже запланированной операции', async () => {
    const onDate = '2026-03-10'
    const day: Day = {
      onDate,
      profile: 'буднидома',
      // состояние «болезнь» отдельно от профиля (см. Состояние.md):
      // умственный пул буднидома×болезнь = round(2×2×1.0×0.4) = 2.
      state: 'болезнь',
      energyPhysical: null,
      energyMental: null,
      budget: 0,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    }
    await db.days.put(day)

    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint(checkpointInput(goalId))

    const heavyId = await createOperation({
      checkpointId: cpId,
      cycleDayId: null,
      procStepId: null,
      zoneId: null,
      placeId: null,
      contactId: null,
      code: 'op-1',
      title: 'Тяжёлая операция',
      kind: 'действие',
      status: 'сегодня',
      energyCost: 3,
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
      plannedFor: onDate,
      doneAt: null,
      doneAtTs: null,
      window: null,
      durationMin: null,
      durationActualMin: null,
    })
    await createOperation({
      checkpointId: cpId,
      cycleDayId: null,
      procStepId: null,
      zoneId: null,
      placeId: null,
      contactId: null,
      code: 'op-2',
      title: 'Ещё одна операция',
      kind: 'действие',
      status: 'сегодня',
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
      plannedFor: onDate,
      doneAt: null,
      doneAtTs: null,
      window: null,
      durationMin: null,
      durationActualMin: null,
    })

    // Обе операции без вида «контакт» и без места — тип умственный.
    // Умственный пул при состоянии «болезнь» = 2, план = 3 + 2 = 5 —
    // план уже превышает пул.
    const budget = await computeDayBudget(onDate)
    const mental = budget.find((t) => t.type === 'умственный')!
    expect(mental.planned.byGoals).toBeGreaterThan(mental.total)

    // Несмотря на превышение, отметить уже запланированную операцию
    // выполненной ничто не мешает — правило запрещает блокировать
    // именно выполнение, а не планирование.
    await expect(updateOperation(heavyId, { status: 'выполнена' })).resolves.toBeUndefined()
    const op = await getOperation(heavyId)
    expect(op?.status).toBe('выполнена')
  })
})

/* ────────────────────────────────────────────────────────────
   Циклы: шаблон (Cycle + CycleOp) отдельно от экземпляра дня
   (CycleInstance). Реализовано в repo.ts: ensureInstances,
   overrideInstanceOp (см. также подробное покрытие в cycles.test.ts).
   ──────────────────────────────────────────────────────────── */

describe('циклы: шаблон и экземпляр дня', () => {
  // Цитата правила (CLAUDE.md): «замена операции в цикле меняет
  // экземпляр дня, но не шаблон».
  it('замена операции в цикле меняет экземпляр дня, но не шаблон', async () => {
    const cycleId = await createCycle({
      directiveId: 1,
      zoneId: 'zone-test',
      code: 'т',
      title: 'Тестовый цикл',
      periodicity: { kind: 'без_ограничения' },
      window: null,
      dependsOnCycleId: null,
      tracked: true,
      placeId: null,
      paused: false,
      collapseOnToday: false,
      profiles: [],
    })
    const templateOpId = await createCycleOp({
      cycleId,
      code: 'тA',
      title: 'Стретчинг',
      energyCost: 1,
      effort: false,
      microVersion: null,
      durationMin: null,
      idx: 0,
      window: null,
      placeId: null,
    })

    const [instance] = await ensureInstances('2026-05-01')
    const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()

    await overrideInstanceOp(instance.id, op.id, 'замена', 'Китайская гимнастика')

    expect((await getOperation(op.id))?.title).toBe('Китайская гимнастика')
    expect((await db.cycleOps.get(templateOpId))?.title).toBe('Стретчинг')
  })
})

/* ────────────────────────────────────────────────────────────
   Операция принадлежит ровно одному владельцу — уже реализовано
   в assertSingleOwner (schema.ts) и вызывается в repo.ts на
   каждой записи операции.
   ──────────────────────────────────────────────────────────── */

describe('операция принадлежит ровно одному владельцу', () => {
  it('создание операции без владельца отклоняется', async () => {
    await expect(
      createOperation({
        checkpointId: null,
        cycleDayId: null,
        procStepId: null,
        zoneId: null,
        placeId: null,
        contactId: null,
        code: 'op-x',
        title: 'Без владельца',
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
      }),
    ).rejects.toThrow()
  })

  it('создание операции с двумя владельцами отклоняется', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint(checkpointInput(goalId))
    await expect(
      createOperation({
        checkpointId: cpId,
        cycleDayId: 'день-1',
        procStepId: null,
        zoneId: null,
        placeId: null,
        contactId: null,
        code: 'op-y',
        title: 'Два владельца',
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
      }),
    ).rejects.toThrow()
  })

  it('зона — четвёртый владелец: операция только с zoneId создаётся (задача 9, часть 3)', async () => {
    const opId = await createOperation({
      checkpointId: null,
      cycleDayId: null,
      procStepId: null,
      zoneId: 'zone-test',
      placeId: null,
      contactId: null,
      code: 'op-zone',
      title: 'Разовая операция',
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
    })
    expect((await getOperation(opId))?.zoneId).toBe('zone-test')
  })

  it('зона вместе с чек-поинтом — тоже два владельца, отклоняется', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint(checkpointInput(goalId))
    await expect(
      createOperation({
        checkpointId: cpId,
        cycleDayId: null,
        procStepId: null,
        zoneId: 'zone-test',
        placeId: null,
        contactId: null,
        code: 'op-both',
        title: 'Два владельца через зону',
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
      }),
    ).rejects.toThrow()
  })

  it('обновление, добавляющее второго владельца, отклоняется', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint(checkpointInput(goalId))
    const opId = await createOperation({
      checkpointId: cpId,
      cycleDayId: null,
      procStepId: null,
      zoneId: null,
      placeId: null,
      contactId: null,
      code: 'op-z',
      title: 'Один владелец',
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
    })

    await expect(updateOperation(opId, { procStepId: 'шаг-1' })).rejects.toThrow()
    const op = await getOperation(opId)
    expect(op?.procStepId).toBeNull()
  })
})

/* ────────────────────────────────────────────────────────────
   Прецизионная операция не может стоить 0 (задача 4, п. 6.2):
   EnergyCost расширен до 0–3 глобально (задача 3), но прецизионная
   операция по определению режим mk1 — ноль там означает ошибочно
   поставленный признак, а не «время без энергии».
   ──────────────────────────────────────────────────────────── */

describe('прецизионная операция не может стоить 0', () => {
  it('создание с energyCost=0 отклоняется', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint(checkpointInput(goalId))

    await expect(
      createOperation({
        checkpointId: cpId,
        cycleDayId: null,
        procStepId: null,
        zoneId: null,
        placeId: null,
        contactId: null,
        code: 'op-prec',
        title: 'Прецизионная',
        kind: 'действие',
        status: 'не_начата',
        energyCost: 0,
        precision: true,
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
        durationMin: 30,
        durationActualMin: null,
      }),
    ).rejects.toThrow()
  })

  it('понижение стоимости прецизионной операции до 0 отклоняется', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint(checkpointInput(goalId))
    const opId = await createOperation({
      checkpointId: cpId,
      cycleDayId: null,
      procStepId: null,
      zoneId: null,
      placeId: null,
      contactId: null,
      code: 'op-prec-2',
      title: 'Прецизионная',
      kind: 'действие',
      status: 'не_начата',
      energyCost: 3,
      precision: true,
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
      durationMin: 30,
      durationActualMin: null,
    })

    await expect(updateOperation(opId, { energyCost: 0 })).rejects.toThrow()
    expect((await getOperation(opId))?.energyCost).toBe(3)
  })
})
