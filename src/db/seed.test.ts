import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import type { DirectiveKind } from './schema'
import { DIRECTIVES, FUNDS, PLACES, CYCLES, CYCLE_OPS, seed } from './seed'
import { placeFactorBonus } from './computed'

beforeEach(async () => {
  await Promise.all([
    db.directives.clear(),
    db.funds.clear(),
    db.places.clear(),
    db.cycles.clear(),
    db.cycleOps.clear(),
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
 * Наём и дорога — задача 6, часть 5: наём входит циклом, а не целью и
 * не директивой (Циклы.md#РАБОТА_ПО_НАЙМУ_—_ЦИКЛ). Два цикла найма
 * вместо одного (дом/офис отличаются местом), дорога — отдельный цикл
 * с окном на уровне операций, а не цикла (см. диалог по задаче 6).
 */
describe('сид: наём и дорога', () => {
  it('два цикла найма привязаны к своим профилям и не пересекаются', () => {
    const home = CYCLES.find((c) => c.id === 'cycle-work-home')
    const office = CYCLES.find((c) => c.id === 'cycle-work-office')
    expect(home?.profiles).toEqual(['буднидома'])
    expect(office?.profiles).toEqual(['будниофис'])
    expect(office?.placeId).toBe('офис')
  })

  it('дорога не задаёт окно на цикле — окно раздельно на каждой операции', () => {
    const commute = CYCLES.find((c) => c.id === 'cycle-commute')
    expect(commute?.window).toBeNull()
    expect(commute?.profiles).toEqual(['будниофис'])

    const ops = CYCLE_OPS.filter((op) => op.cycleId === 'cycle-commute')
    expect(ops).toHaveLength(2)
    expect(ops.map((op) => op.window).sort()).toEqual(['дорога_обратно', 'дорога_туда'])
  })

  it('метро — место с сенсорной перегрузкой', () => {
    const metro = PLACES.find((p) => p.id === 'метро')
    expect(placeFactorBonus(metro ?? null).total).toBeGreaterThan(0)
  })
})
