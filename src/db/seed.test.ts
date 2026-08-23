import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import type { DirectiveKind } from './schema'
import { DIRECTIVES, FUNDS, PLACES, ZONES, CYCLES, seed } from './seed'
import { placeFactorBonus } from './computed'

beforeEach(async () => {
  await Promise.all([
    db.directives.clear(),
    db.funds.clear(),
    db.places.clear(),
    db.zones.clear(),
    db.cycles.clear(),
  ])
})

describe('seed', () => {
  it('заполняет семь директив', async () => {
    await seed()
    const rows = await db.directives.toArray()
    expect(rows).toHaveLength(7)
  })

  it('покрывает все четыре типа директив', async () => {
    const kinds = new Set(DIRECTIVES.map((d) => d.kind))
    const expected: DirectiveKind[] = ['целевая', 'программная', 'мониторная', 'поддерживающая']
    for (const kind of expected) {
      expect(kinds.has(kind)).toBe(true)
    }
  })

  it('заполняет четыре фонда с уникальными метками', async () => {
    await seed()
    const rows = await db.funds.toArray()
    expect(rows).toHaveLength(4)
    const codes = new Set(FUNDS.map((f) => f.code))
    expect(codes).toEqual(new Set(['С', 'Т', 'Р', 'Б']))
  })

  /**
   * Фонды.md даёт нижние границы текущего периода по приоритету
   * директив (75/20/5/5), а не итоговую разбивку — сама методология
   * отмечает, что в сумме они превышают 100%. Владелец проекта решил
   * нормализовать их пропорционально к 100%, а не оставить как есть.
   */
  it('доли фондов в сумме дают 100%', async () => {
    const sum = FUNDS.reduce((s, f) => s + f.sharePct, 0)
    expect(sum).toBe(100)
  })

  it('заполняет базовые места с профилем нагрузки', async () => {
    await seed()
    const rows = await db.places.toArray()
    expect(rows.length).toBeGreaterThan(0)

    // Нагрузка места считается из factors, не хранится отдельным числом
    // (см. computed.ts#placeFactorBonus, задача 5, часть 4).
    const office = PLACES.find((p) => p.id === 'офис')
    expect(placeFactorBonus(office ?? null).total).toBeGreaterThan(0)

    const home = PLACES.find((p) => p.id === 'дом')
    expect(placeFactorBonus(home ?? null).total).toBe(0)
  })

  it('место с очередью называется «учреждение», а не «внешняя система»', async () => {
    await seed()
    const institution = PLACES.find((p) => p.id === 'учреждение')
    expect(institution).toBeDefined()
    // Три фактора нагрузки (сенсорная перегрузка, социальное напряжение,
    // неопределённость) → модификатор 3, а не хранимое число 2 из
    // версии до задачи 5 — см. отчёт по задаче 5, расхождение office/учреждение.
    expect(placeFactorBonus(institution ?? null).total).toBe(3)
    expect(PLACES.some((p) => p.id === 'внешняя_система')).toBe(false)
  })

  it('безопасно перезапускать: повторный seed не плодит дубликаты', async () => {
    await seed()
    await seed()
    const directives = await db.directives.toArray()
    const funds = await db.funds.toArray()
    const places = await db.places.toArray()
    expect(directives).toHaveLength(DIRECTIVES.length)
    expect(funds).toHaveLength(FUNDS.length)
    expect(places).toHaveLength(PLACES.length)
  })
})

/**
 * Наём и дорога — задача 6, часть 5, дорога переработана задачей 9,
 * правка «Перед началом» п. 1 (Циклы.md#РАБОТА_ПО_НАЙМУ_—_ЦИКЛ): наём
 * входит циклом, а не целью и не директивой. Задача 9.5 сняла CycleOp —
 * наём режется границами окон на отдельные циклы (утро/день/вечер),
 * не операции внутри одного цикла (см. Циклы.md#ЦИКЛ_—_ЭТО_ОДНО_ДЕЛО_С_
 * РИТМОМ): дом — два цикла, офис — три. Дорога — два отдельных цикла
 * («в офис» и «домой»), как и была.
 */
describe('сид: наём и дорога', () => {
  it('наём из дома — два цикла своего профиля, наём в офисе — три, места не пересекаются', () => {
    const home = CYCLES.filter((c) => c.id.startsWith('cycle-work-home-'))
    const office = CYCLES.filter((c) => c.id.startsWith('cycle-work-office-'))
    expect(home).toHaveLength(2)
    expect(office).toHaveLength(3)
    for (const c of home) expect(c.profiles).toEqual(['буднидома'])
    for (const c of office) {
      expect(c.profiles).toEqual(['будниофис'])
      expect(c.placeId).toBe('офис')
    }
  })

  it('дорога — два цикла, «в офис» и «домой»', () => {
    expect(CYCLES.some((c) => c.id === 'cycle-commute')).toBe(false)

    const toOffice = CYCLES.find((c) => c.id === 'cycle-commute-office')
    const toHome = CYCLES.find((c) => c.id === 'cycle-commute-home')
    expect(toOffice).toBeDefined()
    expect(toHome).toBeDefined()
    expect(toOffice?.profiles).toEqual(['будниофис'])
    expect(toHome?.profiles).toEqual(['будниофис'])
    expect(toOffice?.window).toBe('утро')
    expect(toHome?.window).toBe('вечер')
    expect(toOffice?.placeId).toBe('метро')
    expect(toHome?.placeId).toBe('метро')
  })

  it('метро — место с сенсорной перегрузкой', () => {
    const metro = PLACES.find((p) => p.id === 'метро')
    expect(placeFactorBonus(metro ?? null).total).toBeGreaterThan(0)
  })
})

/**
 * Зоны (задача 9, часть 1) — уровень между директивой и циклом. Каждый
 * цикл сида обязан ссылаться на существующую зону той же директивы —
 * иначе привязка «цикл — зона обязательно» (§1.6) держится только в
 * типах, а не на реальных данных.
 */
describe('сид: зоны', () => {
  it('одиннадцать зон — пять «Раскрытия потенциала», четыре «Здоровья», по одной для труда и быта', async () => {
    await seed()
    const rows = await db.zones.toArray()
    expect(rows).toHaveLength(11)
  })

  it('каждый цикл сида ссылается на зону той же директивы', () => {
    const zoneById = new Map(ZONES.map((z) => [z.id, z]))
    for (const cycle of CYCLES) {
      const zone = zoneById.get(cycle.zoneId)
      expect(zone, `цикл «${cycle.title}» ссылается на неизвестную зону ${cycle.zoneId}`).toBeDefined()
      expect(zone?.directiveId).toBe(cycle.directiveId)
    }
  })

  it('фитнес — в улучшающей зоне «Улучшение физической силы и выносливости», не в поддерживающей', () => {
    const fitness = CYCLES.find((c) => c.id === 'cycle-fitness')
    const zone = ZONES.find((z) => z.id === fitness?.zoneId)
    expect(zone?.name).toBe('Улучшение физической силы и выносливости')
    expect(zone?.influence).toBe('улучшение')
  })
})
