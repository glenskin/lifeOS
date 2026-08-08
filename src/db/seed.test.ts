import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import type { DirectiveKind } from './schema'
import { DIRECTIVES, FUNDS, PLACES, seed } from './seed'

beforeEach(async () => {
  await Promise.all([db.directives.clear(), db.funds.clear(), db.places.clear()])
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

    const office = PLACES.find((p) => p.id === 'офис')
    expect(office?.loadBonus).toBeGreaterThan(0)

    const home = PLACES.find((p) => p.id === 'дом')
    expect(home?.loadBonus).toBe(0)
  })

  it('место с очередью называется «учреждение», а не «внешняя система»', async () => {
    await seed()
    const institution = PLACES.find((p) => p.id === 'учреждение')
    expect(institution).toBeDefined()
    expect(institution?.loadBonus).toBe(2)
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
