/**
 * Экземпляры циклов и бюджет по типам (docs/vault/Циклы.md,
 * docs/vault/Энергия.md, docs/vault/Состояние.md, docs/vault/Режим_дня.md;
 * задача 1). Шаблон (Cycle + CycleOp) отдельно от экземпляра дня
 * (CycleInstance) — операции экземпляра лежат в общей таблице
 * operations с cycleDayId = id экземпляра (см. CLAUDE.md: «операция
 * принадлежит ровно одному владельцу... не разделять на три таблицы»).
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { db, LIMITS } from './schema'
import type { Cycle, CycleOp, Day } from './schema'
import { WINDOWS } from './seed'
import {
  createCycle,
  createCycleOp,
  updateCycle,
  updateCycleOp,
  ensureInstances,
  overrideInstanceOp,
  overrideInstanceFields,
  markCycleInstanceSkipped,
  updateOperation,
} from './repo'
import { computeDayBudget, computeWindowCapacity, checkPlanCapacity, describeBudgetOverflow } from './computed'
import { seed } from './seed'
import { localToday } from './date'

beforeEach(async () => {
  await Promise.all([
    db.zones.clear(),
    db.cycles.clear(),
    db.cycleOps.clear(),
    db.cycleInstances.clear(),
    db.operations.clear(),
    db.days.clear(),
    db.windows.clear(),
  ])
  await db.windows.bulkPut(WINDOWS)
  // Зона по умолчанию для cycleInput() ниже — «улучшение», чтобы
  // существующие тесты размыкателя цепи (задача 9, п. 1.7) продолжали
  // проверять поведение по умолчанию без явного создания зоны в каждом.
  await db.zones.add({
    id: 'zone-test',
    directiveId: 4,
    name: 'Тестовая зона',
    influence: 'улучшение',
    norm: 'тест',
  })
})

function cycleInput(overrides: Partial<Cycle> = {}): Omit<Cycle, 'id'> {
  return {
    directiveId: 4,
    zoneId: 'zone-test',
    code: 'т',
    title: 'Тестовый цикл',
    periodicity: { kind: 'без_ограничения' },
    window: 'утро',
    dependsOnCycleId: null,
    tracked: true,
    placeId: null,
    paused: false,
    collapseOnToday: false,
    profiles: [],
    ...overrides,
  }
}

function cycleOpInput(cycleId: string, overrides: Partial<Omit<CycleOp, 'id' | 'cycleId'>> = {}) {
  return {
    cycleId,
    code: 'тA',
    title: 'Операция шаблона',
    energyCost: 1 as const,
    effort: false,
    microVersion: null,
    durationMin: null,
    idx: 0,
    window: null,
    placeId: null,
    ...overrides,
  }
}

describe('ensureInstances — генерация экземпляра из периодичности', () => {
  it('экземпляр наследует состав шаблона', async () => {
    const cycleId = await createCycle(cycleInput({ window: 'утро', placeId: 'дом' }))
    const opAId = await createCycleOp(cycleOpInput(cycleId, { code: 'тA', title: 'Разминка', energyCost: 1, idx: 0 }))
    const opBId = await createCycleOp(
      cycleOpInput(cycleId, { code: 'тB', title: 'Основной блок', energyCost: 2, effort: true, idx: 1 }),
    )

    const [instance] = await ensureInstances('2026-08-12')
    expect(instance.cycleId).toBe(cycleId)
    expect(instance.status).toBe('запланирован')

    const ops = await db.operations.where('cycleDayId').equals(instance.id).sortBy('code')
    expect(ops).toHaveLength(2)
    expect(ops[0].templateOpId).toBe(opAId)
    expect(ops[0].title).toBe('Разминка')
    expect(ops[0].energyCost).toBe(1)
    expect(ops[0].effort).toBe(false)
    expect(ops[1].templateOpId).toBe(opBId)
    expect(ops[1].title).toBe('Основной блок')
    expect(ops[1].energyCost).toBe(2)
    expect(ops[1].effort).toBe(true)
    expect(ops[1].window).toBe('утро')
    expect(ops[1].plannedFor).toBe('2026-08-12')
    expect(ops[1].overrideKind).toBe('нет')
  })

  it('повторный вызов на ту же дату не плодит дублей и не затирает перегрузки', async () => {
    const cycleId = await createCycle(cycleInput())
    await createCycleOp(cycleOpInput(cycleId))

    const [first] = await ensureInstances('2026-08-12')
    const [op] = await db.operations.where('cycleDayId').equals(first.id).toArray()
    await overrideInstanceOp(first.id, op.id, 'замена', 'Заменено на сегодня')

    const [second] = await ensureInstances('2026-08-12')
    expect(second.id).toBe(first.id)

    const allOps = await db.operations.where('cycleDayId').equals(first.id).toArray()
    expect(allOps).toHaveLength(1)
    expect(allOps[0].overrideKind).toBe('замена')
    expect(allOps[0].title).toBe('Заменено на сегодня')
  })

  it('цикл на паузе экземпляров не порождает', async () => {
    await createCycle(cycleInput({ paused: true }))

    const result = await ensureInstances('2026-08-12')
    expect(result).toHaveLength(0)
    expect(await db.cycleInstances.count()).toBe(0)
  })

  it('дни_недели: экземпляр создаётся только на совпадающий день', async () => {
    // 2026-08-12 — среда (3), 2026-08-13 — четверг (4); 0=вс…6=сб,
    // весь расчёт — целые числа из строки даты, без Date (см. п. 0.1).
    const cycleId = await createCycle(cycleInput({ periodicity: { kind: 'дни_недели', days: [3] } }))
    await createCycleOp(cycleOpInput(cycleId))

    const wednesday = await ensureInstances('2026-08-12')
    expect(wednesday).toHaveLength(1)

    const thursday = await ensureInstances('2026-08-13')
    expect(thursday).toHaveLength(0)
  })

  it('по_случаю: не порождается по расписанию вовсе', async () => {
    const cycleId = await createCycle(cycleInput({ periodicity: { kind: 'по_случаю' } }))
    await createCycleOp(cycleOpInput(cycleId))

    const result = await ensureInstances('2026-08-12')
    expect(result).toHaveLength(0)
  })
})

describe('interval — периодичность от факта, не от календаря (задача 3, часть 2)', () => {
  it('выполнений ещё не было — цикл доступен сразу', async () => {
    const cycleId = await createCycle(cycleInput({ periodicity: { kind: 'interval', minDays: 5 } }))
    await createCycleOp(cycleOpInput(cycleId))

    const result = await ensureInstances('2026-08-12')
    expect(result).toHaveLength(1)
  })

  it('выполнение сдвигает следующую доступность на minDays', async () => {
    const cycleId = await createCycle(cycleInput({ periodicity: { kind: 'interval', minDays: 3 } }))
    await createCycleOp(cycleOpInput(cycleId))

    const [instance] = await ensureInstances('2026-08-01')
    const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()
    await updateOperation(op.id, { status: 'выполнена' })

    // +1 и +2 дня — рано, минимум 3 дня ещё не прошло.
    expect(await ensureInstances('2026-08-02')).toHaveLength(0)
    expect(await ensureInstances('2026-08-03')).toHaveLength(0)

    // +3 дня — доступен снова.
    expect(await ensureInstances('2026-08-04')).toHaveLength(1)
  })

  it('пропуск не помечает цикл просроченным — отсчёт по-прежнему идёт от последнего выполнения', async () => {
    const cycleId = await createCycle(cycleInput({ periodicity: { kind: 'interval', minDays: 3 } }))
    await createCycleOp(cycleOpInput(cycleId))

    const [first] = await ensureInstances('2026-08-01')
    const [firstOp] = await db.operations.where('cycleDayId').equals(first.id).toArray()
    await updateOperation(firstOp.id, { status: 'выполнена' })

    // Ещё не пора (только +3) — но экземпляр на +3 создаётся и пропускается.
    const [due] = await ensureInstances('2026-08-04')
    await markCycleInstanceSkipped(due.id)

    // Пропуск не создал просрочки и не двинул отсчёт: цикл остаётся
    // «доступен» (не заблокирован, не помечен особо) на +4 — как и был
    // бы, если бы пропуска не было вовсе.
    const cycle = await db.cycles.get(cycleId)
    expect(cycle?.paused).toBe(false)
    expect(await ensureInstances('2026-08-05')).toHaveLength(1)
  })
})

describe('overrideInstanceOp — разовая замена меняет экземпляр, не шаблон', () => {
  it('замена операции в цикле меняет экземпляр дня, но не шаблон', async () => {
    const cycleId = await createCycle(cycleInput())
    const templateOpId = await createCycleOp(cycleOpInput(cycleId, { title: 'Стретчинг' }))

    const [instance] = await ensureInstances('2026-08-12')
    const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()

    await overrideInstanceOp(instance.id, op.id, 'замена', 'Китайская гимнастика')

    const updatedOp = await db.operations.get(op.id)
    expect(updatedOp?.title).toBe('Китайская гимнастика')
    expect(updatedOp?.overrideKind).toBe('замена')

    const template = await db.cycleOps.get(templateOpId)
    expect(template?.title).toBe('Стретчинг')
  })

  it('override «пропуск» помечает операцию пропущенной и не занимает бюджет', async () => {
    const cycleId = await createCycle(cycleInput({ window: 'утро' }))
    await createCycleOp(cycleOpInput(cycleId, { energyCost: 2 }))

    const day: Day = {
      onDate: '2026-08-12',
      profile: 'буднидома',
      state: 'обычное',
      energyPhysical: null,
      energyMental: null,
      budget: 0,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    }
    await db.days.put(day)

    const [instance] = await ensureInstances('2026-08-12')
    const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()

    const before = await computeDayBudget('2026-08-12')
    expect(before.find((t) => t.type === 'умственный')?.planned.byCycles).toBe(2)

    await overrideInstanceOp(instance.id, op.id, 'пропуск')

    const updated = await db.operations.get(op.id)
    expect(updated?.status).toBe('пропущена')

    const after = await computeDayBudget('2026-08-12')
    expect(after.find((t) => t.type === 'умственный')?.planned.byCycles).toBe(0)
  })

  it('три одинаковые замены подряд ставят флаг, шаблон остаётся прежним', async () => {
    const cycleId = await createCycle(cycleInput())
    const templateOpId = await createCycleOp(cycleOpInput(cycleId, { title: 'Стретчинг' }))

    const dates = ['2026-08-12', '2026-08-13', '2026-08-14']
    const flags: boolean[] = []
    for (const onDate of dates) {
      const [instance] = await ensureInstances(onDate)
      const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()
      await overrideInstanceOp(instance.id, op.id, 'замена', 'Китайская гимнастика')
      const refreshed = await db.cycleInstances.get(instance.id)
      flags.push(refreshed!.suggestTemplateChange)
    }

    expect(flags).toEqual([false, false, true])

    const template = await db.cycleOps.get(templateOpId)
    expect(template?.title).toBe('Стретчинг')
  })

  it('разные замены подряд не копят счётчик', async () => {
    const cycleId = await createCycle(cycleInput())
    await createCycleOp(cycleOpInput(cycleId, { title: 'Стретчинг' }))

    const titles = ['Замена А', 'Замена Б', 'Замена А']
    const dates = ['2026-08-12', '2026-08-13', '2026-08-14']
    for (let i = 0; i < dates.length; i++) {
      const [instance] = await ensureInstances(dates[i])
      const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()
      await overrideInstanceOp(instance.id, op.id, 'замена', titles[i])
    }

    const last = (await ensureInstances('2026-08-14'))[0]
    const refreshed = await db.cycleInstances.get(last.id)
    expect(refreshed?.suggestTemplateChange).toBe(false)
  })
})

describe('markCycleInstanceSkipped — размыкатель цепи', () => {
  async function skipStreak(cycleId: string, count: number): Promise<void> {
    for (let i = 0; i < count; i++) {
      const onDate = `2026-08-${String(10 + i).padStart(2, '0')}`
      const instance = {
        id: `inst-${cycleId}-${i}`,
        cycleId,
        onDate,
        status: 'запланирован' as const,
        suggestTemplateChange: false,
      }
      await db.cycleInstances.add(instance)
      await markCycleInstanceSkipped(instance.id)
    }
  }

  // periodicity «по_случаю» — createCycle всё равно синхронизирует
  // экземпляр на сегодня (задача 6, часть 1.1), но «по случаю» не
  // порождается по расписанию (cycleAppliesToDate), поэтому синхронизация
  // ничего не создаёт и не мешает вручную заведённым инстансам этого
  // теста, среди дат которых может оказаться реальное «сегодня».
  it('на 13 пропусках подряд пауза не наступает', async () => {
    const cycleId = await createCycle(cycleInput({ periodicity: { kind: 'по_случаю' } }))
    await skipStreak(cycleId, LIMITS.cycleChainBreakSkips - 1)
    const cycle = await db.cycles.get(cycleId)
    expect(cycle?.paused).toBe(false)
  })

  it('на 14 пропусках подряд цикл ставится на паузу', async () => {
    const cycleId = await createCycle(cycleInput({ periodicity: { kind: 'по_случаю' } }))
    await skipStreak(cycleId, LIMITS.cycleChainBreakSkips)
    const cycle = await db.cycles.get(cycleId)
    expect(cycle?.paused).toBe(true)
  })
})

describe('бюджет: циклы вычитаются первыми, tracked решает только баллы', () => {
  // Задача 3, п. 1.2/1.3: tracked больше не влияет на бюджет и видимость,
  // эту работу делает стоимость 0. Цикл со стоимостью 0 не должен менять
  // пулы энергии, но обязан занимать окно — иначе свободное время
  // завышается.
  it('цикл со стоимостью 0 не меняет ни один пул энергии, но уменьшает свободную вместимость своего окна', async () => {
    const cycleId = await createCycle(cycleInput({ tracked: false, window: 'утро' }))
    await createCycleOp(cycleOpInput(cycleId, { energyCost: 0, durationMin: 25 }))

    const [instance] = await ensureInstances('2026-08-12')
    const budget = await computeDayBudget('2026-08-12')
    for (const t of budget) {
      expect(t.planned.byCycles).toBe(0)
    }

    const windows = await computeWindowCapacity('2026-08-12')
    const morning = windows.find((w) => w.code === 'утро')!
    expect(morning.plannedKnownMin).toBe(25)

    const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()
    expect(op.window).toBe('утро')
  })

  it('цикл занимает пул и окно вне зависимости от tracked; циклы вычитаются раньше целей', async () => {
    const cycleId = await createCycle(cycleInput({ tracked: false, window: 'утро' }))
    await createCycleOp(cycleOpInput(cycleId, { energyCost: 2, effort: true }))
    await ensureInstances('2026-08-12')

    const budget = await computeDayBudget('2026-08-12')
    const physical = budget.find((t) => t.type === 'физический')!
    expect(physical.planned.byCycles).toBe(2)
    expect(physical.planned.byGoals).toBe(0)
    expect(physical.planned.free).toBe(physical.total - 2)
  })

  it('операции цикла не проходят через checkPlanCapacity — их нельзя заблокировать', async () => {
    // Окно «работа» блокировано по умолчанию, но у операции cycleDayId
    // задан — цикл не планируется, он идёт (см. Циклы.md).
    const result = await checkPlanCapacity(
      { energyCost: 3, durationMin: 500, kind: 'действие', effort: false, placeId: null, cycleDayId: 'instance-1' },
      '2026-08-12',
      'работа',
    )
    expect(result.ok).toBe(true)
  })
})

describe('пул по типам: переносимость × профиль × состояние', () => {
  it('порядок множителей: буднидома × обычное = carryOps × 2', async () => {
    const budget = await computeDayBudget('2026-08-12')
    const mental = budget.find((t) => t.type === 'умственный')!
    expect(mental.total).toBe(LIMITS.energyCarryOps.умственный * 2)
  })

  it('профиль и состояние умножаются поверх переносимости', async () => {
    const day: Day = {
      onDate: '2026-08-12',
      profile: 'выходные',
      state: 'сниженныйтонус',
      energyPhysical: null,
      energyMental: null,
      budget: 0,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    }
    await db.days.put(day)

    const budget = await computeDayBudget('2026-08-12')
    const physical = budget.find((t) => t.type === 'физический')!
    // physical: carryOps 1 × 2 × выходные 1.6 × сниженныйтонус 0.5 = round(1.6) = 2
    const expected = Math.round(
      LIMITS.energyCarryOps.физический *
        2 *
        LIMITS.dayProfileEnergyMultiplier.выходные *
        LIMITS.stateMultiplier.сниженныйтонус.физический,
    )
    expect(physical.total).toBe(expected)
  })

  it('дистанция3 обнуляет социальный пул при ненулевых остальных', async () => {
    const day: Day = {
      onDate: '2026-08-12',
      profile: 'дистанция3',
      state: 'обычное',
      energyPhysical: null,
      energyMental: null,
      budget: 0,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    }
    await db.days.put(day)

    const budget = await computeDayBudget('2026-08-12')
    const social = budget.find((t) => t.type === 'социальный')!
    expect(social.total).toBe(0)
    for (const t of budget.filter((b) => b.type !== 'социальный')) {
      expect(t.total).toBeGreaterThan(0)
    }
  })
})

describe('describeBudgetOverflow — переполнение видно, а не обрезано (задача 9, п. 4.4)', () => {
  it('цикл стоимостью 2 при физическом бюджете 1 показывает переполнение 2 из 1, не «свободно 0»', async () => {
    const day: Day = {
      onDate: '2026-08-12',
      profile: 'буднидома',
      // сниженный тонус: физический пул = round(1×2×1.0×0.5) = 1.
      state: 'сниженныйтонус',
      energyPhysical: null,
      energyMental: null,
      budget: 0,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    }
    await db.days.put(day)

    const cycleId = await createCycle(cycleInput({ window: 'вечер' }))
    await createCycleOp(cycleOpInput(cycleId, { energyCost: 2, effort: true }))
    await ensureInstances('2026-08-12')

    const budget = await computeDayBudget('2026-08-12')
    const physical = budget.find((t) => t.type === 'физический')!
    expect(physical.total).toBe(1)
    // byCycles остаётся сырым — 2, не обрезанным до вместимости пула:
    // обрезается снизу только free (Math.max(0, …)), иначе переполнение
    // увидеть было бы нечем (см. computed.ts#computeDayBudgetDetailed).
    expect(physical.planned.byCycles).toBe(2)
    expect(physical.planned.free).toBe(0)

    const overflow = await describeBudgetOverflow('2026-08-12')
    expect(overflow).not.toBeNull()
    expect(overflow?.type).toBe('физический')
    expect(overflow?.plannedTotal).toBe(2)
    expect(overflow?.total).toBe(1)
  })
})

describe('отказ называет виновника', () => {
  it('отказ называет тип, занявший его цикл, и остатки по другим типам', async () => {
    const cycleId = await createCycle(
      cycleInput({ title: 'Фитнес', tracked: true, window: 'утро' }),
    )
    await createCycleOp(cycleOpInput(cycleId, { energyCost: 2, effort: true }))
    await ensureInstances('2026-08-12')

    const result = await checkPlanCapacity(
      { energyCost: 1, durationMin: 10, kind: 'действие', effort: true, placeId: null, cycleDayId: null },
      '2026-08-12',
      'вечер',
    )
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/физическ.*занят/i)
    expect(result.reason).toMatch(/Фитнес/)
    expect(result.reason).toMatch(/умственн/i)
    expect(result.reason).toMatch(/социальн/i)
  })
})

describe('проверка на сиде (задача 1, «Данные для сида»)', () => {
  it('среда, буднидома, обычное → физический пул 2, «Фитнес» забирает 2, свободно 0, остальные три типа свободны', async () => {
    await seed()
    // 2026-08-12 — среда; профиль/состояние по умолчанию — буднидома/обычное.
    await ensureInstances('2026-08-12')

    const budget = await computeDayBudget('2026-08-12')
    const physical = budget.find((t) => t.type === 'физический')!
    expect(physical.total).toBe(2)
    expect(physical.planned.byCycles).toBe(2)
    expect(physical.planned.free).toBe(0)
    for (const t of budget.filter((b) => b.type !== 'физический')) {
      expect(t.planned.free).toBeGreaterThan(0)
    }

    // Физическая операция цели блокируется — свободно 0.
    const blocked = await checkPlanCapacity(
      { energyCost: 1, durationMin: 10, kind: 'действие', effort: true, placeId: null, cycleDayId: null },
      '2026-08-12',
      'вечер',
    )
    expect(blocked.ok).toBe(false)
    expect(blocked.reason).toMatch(/физическ.*занят/i)
    expect(blocked.reason).toMatch(/Фитнес/)
  })
})

describe('overrideInstanceFields — перегрузка длительности/стоимости/усилия/заметки (задача 4, часть 3)', () => {
  it('меняет экземпляр, не шаблон — то же защитное правило, что у замены операции (п. 3.2)', async () => {
    const cycleId = await createCycle(cycleInput())
    const templateOpId = await createCycleOp(
      cycleOpInput(cycleId, { title: 'Готовка', durationMin: 40, energyCost: 0, effort: false }),
    )

    const [instance] = await ensureInstances('2026-08-12')
    const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()

    await overrideInstanceFields(instance.id, op.id, {
      durationMin: 120,
      energyCost: 1,
      effort: true,
      instanceNote: 'рагу',
    })

    const updated = await db.operations.get(op.id)
    expect(updated?.durationMin).toBe(120)
    expect(updated?.energyCost).toBe(1)
    expect(updated?.effort).toBe(true)
    expect(updated?.instanceNote).toBe('рагу')
    expect(updated?.overrideKind).toBe('перегрузка')
    expect(updated?.title).toBe('Готовка') // название не меняется, только цифры и заметка

    const template = await db.cycleOps.get(templateOpId)
    expect(template?.title).toBe('Готовка')
    expect(template?.durationMin).toBe(40)
    expect(template?.energyCost).toBe(0)
    expect(template?.effort).toBe(false)
  })

  it('«вернуть как в шаблоне» откатывает перегрузку целиком (п. 3.3)', async () => {
    const cycleId = await createCycle(cycleInput())
    await createCycleOp(cycleOpInput(cycleId, { title: 'Готовка', durationMin: 40, energyCost: 0, effort: false }))

    const [instance] = await ensureInstances('2026-08-12')
    const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()

    await overrideInstanceFields(instance.id, op.id, {
      durationMin: 120,
      energyCost: 1,
      effort: true,
      instanceNote: 'рагу',
    })
    await overrideInstanceOp(instance.id, op.id, 'нет')

    const reverted = await db.operations.get(op.id)
    expect(reverted?.durationMin).toBe(40)
    expect(reverted?.energyCost).toBe(0)
    expect(reverted?.effort).toBe(false)
    expect(reverted?.instanceNote).toBeNull()
    expect(reverted?.overrideKind).toBe('нет')
  })

  it('три одинаковые перегрузки подряд ставят флаг, шаблон остаётся прежним (п. 3.5)', async () => {
    const cycleId = await createCycle(cycleInput())
    const templateOpId = await createCycleOp(
      cycleOpInput(cycleId, { title: 'Готовка', durationMin: 40, energyCost: 0, effort: false }),
    )

    const dates = ['2026-08-12', '2026-08-13', '2026-08-14']
    const flags: boolean[] = []
    for (const onDate of dates) {
      const [instance] = await ensureInstances(onDate)
      const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()
      await overrideInstanceFields(instance.id, op.id, { durationMin: 120, energyCost: 1, effort: true })
      const refreshed = await db.cycleInstances.get(instance.id)
      flags.push(refreshed!.suggestTemplateChange)
    }

    expect(flags).toEqual([false, false, true])

    const template = await db.cycleOps.get(templateOpId)
    expect(template?.durationMin).toBe(40)
    expect(template?.energyCost).toBe(0)
  })

  it('разные перегрузки подряд не копят счётчик', async () => {
    const cycleId = await createCycle(cycleInput())
    await createCycleOp(cycleOpInput(cycleId, { title: 'Готовка', durationMin: 40, energyCost: 0 }))

    const durations = [90, 60, 90]
    const dates = ['2026-08-12', '2026-08-13', '2026-08-14']
    for (let i = 0; i < dates.length; i++) {
      const [instance] = await ensureInstances(dates[i])
      const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()
      await overrideInstanceFields(instance.id, op.id, { durationMin: durations[i], energyCost: 1, effort: true })
    }

    const last = (await ensureInstances('2026-08-14'))[0]
    const refreshed = await db.cycleInstances.get(last.id)
    expect(refreshed?.suggestTemplateChange).toBe(false)
  })
})

/* ────────────────────────────────────────────────────────────
   syncCycleInstanceToday — задача 6, часть 1.1: цикл, созданный или
   изменённый сегодня, порождает (или дополняет) экземпляр на сегодня
   немедленно, без явного вызова ensureInstances со стороны экрана.
   ──────────────────────────────────────────────────────────── */

describe('синхронизация экземпляра на сегодня при создании/правке цикла', () => {
  it('создание ежедневного цикла немедленно даёт экземпляр на сегодня без явного ensureInstances', async () => {
    const cycleId = await createCycle(cycleInput())
    await createCycleOp(cycleOpInput(cycleId, { title: 'Разминка' }))

    const instance = await db.cycleInstances.get(`${cycleId}:${localToday()}`)
    expect(instance).toBeDefined()
    const ops = await db.operations.where('cycleDayId').equals(instance!.id).toArray()
    expect(ops).toHaveLength(1)
    expect(ops[0].title).toBe('Разминка')
  })

  it('операция, добавленная после того как экземпляр на сегодня уже создан, попадает в этот экземпляр', async () => {
    const cycleId = await createCycle(cycleInput())
    // На этом шаге у цикла ещё нет операций — экземпляр создаётся пустым.
    const instanceId = `${cycleId}:${localToday()}`
    expect(await db.operations.where('cycleDayId').equals(instanceId).count()).toBe(0)

    await createCycleOp(cycleOpInput(cycleId, { title: 'Стретчинг' }))

    const ops = await db.operations.where('cycleDayId').equals(instanceId).toArray()
    expect(ops).toHaveLength(1)
    expect(ops[0].title).toBe('Стретчинг')
  })

  it('ensureInstances чинит уже существующий пустой экземпляр — тот самый баг, найденный вживую', async () => {
    // Воспроизводит ровно то, что нашлось в реальном браузере: цикл
    // создан, операция шаблона добавлена мимо repo.ts (напрямую в базу —
    // так вела себя старая версия до этой задачи), экземпляр на сегодня
    // уже существует и пуст. ensureInstances (вызывается на каждом заходе
    // на «Сегодня») обязана докинуть операцию, а не оставить дыру навсегда.
    const cycleId = await createCycle(cycleInput())
    const instanceId = `${cycleId}:${localToday()}`
    expect(await db.operations.where('cycleDayId').equals(instanceId).count()).toBe(0)

    const templateOpId = crypto.randomUUID()
    await db.cycleOps.add({
      id: templateOpId,
      cycleId,
      code: 'тA',
      title: 'Duolingo',
      energyCost: 1,
      effort: false,
      microVersion: null,
      durationMin: 15,
      idx: 0,
      window: null,
      placeId: null,
    })

    await ensureInstances(localToday())

    const ops = await db.operations.where('cycleDayId').equals(instanceId).toArray()
    expect(ops).toHaveLength(1)
    expect(ops[0].title).toBe('Duolingo')
  })

  it('уже материализованная операция экземпляра не переписывается правкой шаблона', async () => {
    const cycleId = await createCycle(cycleInput())
    const opId = await createCycleOp(cycleOpInput(cycleId, { title: 'Стретчинг' }))
    const instanceId = `${cycleId}:${localToday()}`

    await updateCycleOp(opId, { title: 'Китайская гимнастика' })

    const [op] = await db.operations.where('cycleDayId').equals(instanceId).toArray()
    expect(op.title).toBe('Стретчинг')
  })

  it('цикл с непустым profiles не синхронизируется, если сегодняшний профиль не входит в список', async () => {
    await db.days.put({
      onDate: localToday(),
      profile: 'буднидома',
      state: 'обычное',
      energyPhysical: null,
      energyMental: null,
      budget: 0,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    })

    const cycleId = await createCycle(cycleInput({ profiles: ['будниофис'] }))
    await createCycleOp(cycleOpInput(cycleId))

    expect(await db.cycleInstances.get(`${cycleId}:${localToday()}`)).toBeUndefined()
  })

  it('цикл с пустым profiles синхронизируется независимо от сегодняшнего профиля', async () => {
    await db.days.put({
      onDate: localToday(),
      profile: 'будниофис',
      state: 'обычное',
      energyPhysical: null,
      energyMental: null,
      budget: 0,
      loadFactors: [],
      focusOperationId: null,
      blockedWindows: [],
    })

    const cycleId = await createCycle(cycleInput({ profiles: [] }))
    await createCycleOp(cycleOpInput(cycleId))

    expect(await db.cycleInstances.get(`${cycleId}:${localToday()}`)).toBeDefined()
  })
})

/* ────────────────────────────────────────────────────────────
   CycleOp.window — задача 6, часть 5.1: окно операции шаблона
   побеждает над окном цикла; пусто — наследует окно цикла.
   ──────────────────────────────────────────────────────────── */

describe('CycleOp.window — окно операции против окна цикла', () => {
  it('операция с собственным окном попадает в него, а не в окно цикла', async () => {
    const cycleId = await createCycle(cycleInput({ window: 'вечер' }))
    await createCycleOp(cycleOpInput(cycleId, { code: 'тA', window: 'утро' }))

    const [instance] = await ensureInstances('2026-09-01')
    const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()
    expect(op.window).toBe('утро')
  })

  it('операция без собственного окна наследует окно цикла', async () => {
    const cycleId = await createCycle(cycleInput({ window: 'вечер' }))
    await createCycleOp(cycleOpInput(cycleId, { code: 'тB', window: null }))

    const [instance] = await ensureInstances('2026-09-02')
    const [op] = await db.operations.where('cycleDayId').equals(instance.id).toArray()
    expect(op.window).toBe('вечер')
  })

  it('изменение окна цикла не задевает операции, у которых окно задано явно', async () => {
    const cycleId = await createCycle(cycleInput({ window: 'вечер' }))
    await createCycleOp(cycleOpInput(cycleId, { code: 'тA', window: 'утро' }))
    await createCycleOp(cycleOpInput(cycleId, { code: 'тB', window: null }))

    await updateCycle(cycleId, { window: 'ночь' })

    const [instance] = await ensureInstances('2026-09-03')
    const ops = await db.operations.where('cycleDayId').equals(instance.id).toArray()
    const withOwnWindow = ops.find((o) => o.code === 'тA')
    const inheriting = ops.find((o) => o.code === 'тB')
    expect(withOwnWindow?.window).toBe('утро')
    expect(inheriting?.window).toBe('ночь')
  })
})
