/**
 * Ресурсы цели, шаг 2 (ЗАДАЧА_ресурсы_цели_шаг2.md): потребность на
 * чек-поинте и минимальный «Инвентарь». Базовые тесты, не исчерпывающие —
 * обычная практика проекта (см. CLAUDE.md).
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { db, assertResourceNeedShape } from './schema'
import type { Goal } from './schema'
import {
  createGoal,
  createCheckpoint,
  createResourceNeed,
  getResourceNeed,
  listResourceNeedsByCheckpoint,
  updateResourceNeed,
  deleteResourceNeed,
  listInventoryItems,
} from './repo'
import { computeGoalEstimate, computeGoalInventorySupply } from './computed'
import { seed, INVENTORY_ITEMS } from './seed'

beforeEach(async () => {
  await Promise.all([
    db.goals.clear(),
    db.checkpoints.clear(),
    db.resourceNeeds.clear(),
    db.inventoryItems.clear(),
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

async function makeCheckpoint(goalId?: string): Promise<string> {
  const gid = goalId ?? (await createGoal(goalInput()))
  return createCheckpoint({
    goalId: gid,
    idx: 0,
    title: 'Тестовый чек-поинт',
    plannedAt: null,
    actualAt: null,
    replicantOf: null,
  })
}

describe('потребность в ресурсе — деньги', () => {
  it('создаёт и редактирует', async () => {
    const cpId = await makeCheckpoint()
    const id = await createResourceNeed({
      checkpointId: cpId,
      kind: 'деньги',
      label: 'взнос',
      amount: 5000,
      quantity: null,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
    let need = await getResourceNeed(id)
    expect(need?.amount).toBe(5000)
    expect(need?.label).toBe('взнос')

    await updateResourceNeed(id, { amount: 7000, label: 'пошлина' })
    need = await getResourceNeed(id)
    expect(need?.amount).toBe(7000)
    expect(need?.label).toBe('пошлина')
  })

  it('без суммы — падает', () => {
    expect(() =>
      assertResourceNeedShape({
        id: 'x',
        checkpointId: 'cp',
        kind: 'деньги',
        label: '',
        amount: null,
        quantity: null,
        inventoryResolution: null,
        inventoryItemId: null,
        rentCost: null,
      }),
    ).toThrow()
  })
})

describe('потребность в ресурсе — материал', () => {
  it('создаёт с ценой и без', async () => {
    const cpId = await makeCheckpoint()
    const priced = await createResourceNeed({
      checkpointId: cpId,
      kind: 'материал',
      label: 'ткань',
      amount: 300,
      quantity: 4,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
    const unpriced = await createResourceNeed({
      checkpointId: cpId,
      kind: 'материал',
      label: 'комплектующие',
      amount: null,
      quantity: 2,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
    const needs = await listResourceNeedsByCheckpoint(cpId)
    expect(needs).toHaveLength(2)
    expect(needs.find((n) => n.id === priced)?.amount).toBe(300)
    expect(needs.find((n) => n.id === unpriced)?.amount).toBeNull()
  })

  it('без количества — падает', () => {
    expect(() =>
      assertResourceNeedShape({
        id: 'x',
        checkpointId: 'cp',
        kind: 'материал',
        label: 'ткань',
        amount: null,
        quantity: null,
        inventoryResolution: null,
        inventoryItemId: null,
        rentCost: null,
      }),
    ).toThrow()
  })
})

describe('потребность в ресурсе — инвентарь, три резолюции', () => {
  it('уже есть — ссылается на реальную позицию', async () => {
    await seed()
    const items = await listInventoryItems()
    const item = items[0]
    const cpId = await makeCheckpoint()

    const id = await createResourceNeed({
      checkpointId: cpId,
      kind: 'инвентарь',
      label: '',
      amount: null,
      quantity: null,
      inventoryResolution: 'уже_есть',
      inventoryItemId: item.id,
      rentCost: null,
    })
    const need = await getResourceNeed(id)
    expect(need?.inventoryItemId).toBe(item.id)
  })

  it('уже есть без ссылки на позицию — падает', () => {
    expect(() =>
      assertResourceNeedShape({
        id: 'x',
        checkpointId: 'cp',
        kind: 'инвентарь',
        label: '',
        amount: null,
        quantity: null,
        inventoryResolution: 'уже_есть',
        inventoryItemId: null,
        rentCost: null,
      }),
    ).toThrow()
  })

  it('купить — не требует цены и не ссылается на позицию', async () => {
    const cpId = await makeCheckpoint()
    const id = await createResourceNeed({
      checkpointId: cpId,
      kind: 'инвентарь',
      label: 'Штатив',
      amount: null,
      quantity: null,
      inventoryResolution: 'купить',
      inventoryItemId: null,
      rentCost: null,
    })
    const need = await getResourceNeed(id)
    expect(need?.inventoryResolution).toBe('купить')
    expect(need?.inventoryItemId).toBeNull()
  })

  it('аренда — требует сумму за весь срок', async () => {
    const cpId = await makeCheckpoint()
    const id = await createResourceNeed({
      checkpointId: cpId,
      kind: 'инвентарь',
      label: 'Экскаватор',
      amount: null,
      quantity: null,
      inventoryResolution: 'аренда',
      inventoryItemId: null,
      rentCost: 15000,
    })
    const need = await getResourceNeed(id)
    expect(need?.rentCost).toBe(15000)
  })

  it('аренда без суммы — падает', () => {
    expect(() =>
      assertResourceNeedShape({
        id: 'x',
        checkpointId: 'cp',
        kind: 'инвентарь',
        label: 'Экскаватор',
        amount: null,
        quantity: null,
        inventoryResolution: 'аренда',
        inventoryItemId: null,
        rentCost: null,
      }),
    ).toThrow()
  })
})

describe('удаление потребности', () => {
  it('убирает запись', async () => {
    const cpId = await makeCheckpoint()
    const id = await createResourceNeed({
      checkpointId: cpId,
      kind: 'деньги',
      label: 'взнос',
      amount: 100,
      quantity: null,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
    await deleteResourceNeed(id)
    expect(await getResourceNeed(id)).toBeUndefined()
  })
})

describe('смета цели — агрегация', () => {
  it('складывает деньги, аренду и материалы с ценой; купленный инвентарь без цены — в счётчике, не в сумме', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await makeCheckpoint(goalId)

    await createResourceNeed({
      checkpointId: cpId,
      kind: 'деньги',
      label: 'взнос',
      amount: 1000,
      quantity: null,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
    await createResourceNeed({
      checkpointId: cpId,
      kind: 'материал',
      label: 'ткань',
      amount: 100,
      quantity: 3,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
    await createResourceNeed({
      checkpointId: cpId,
      kind: 'материал',
      label: 'комплектующие без цены',
      amount: null,
      quantity: 5,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
    await createResourceNeed({
      checkpointId: cpId,
      kind: 'инвентарь',
      label: 'Дрель напрокат',
      amount: null,
      quantity: null,
      inventoryResolution: 'аренда',
      inventoryItemId: null,
      rentCost: 2000,
    })
    await createResourceNeed({
      checkpointId: cpId,
      kind: 'инвентарь',
      label: 'Штатив',
      amount: null,
      quantity: null,
      inventoryResolution: 'купить',
      inventoryItemId: null,
      rentCost: null,
    })
    await createResourceNeed({
      checkpointId: cpId,
      kind: 'инвентарь',
      label: 'Ещё что-то купить',
      amount: null,
      quantity: null,
      inventoryResolution: 'купить',
      inventoryItemId: null,
      rentCost: null,
    })

    // 1000 (деньги) + 300 (3×100 материал) + 2000 (аренда) = 3300;
    // купить-позиции без цены не входят в сумму, только в счётчик.
    const estimate = await computeGoalEstimate(goalId)
    expect(estimate.moneyTotal).toBe(3300)
    expect(estimate.unpricedToBuyCount).toBe(2)

    const inventorySupply = await computeGoalInventorySupply(goalId)
    expect(inventorySupply.toBuy).toBe(2)
    expect(inventorySupply.rent).toBe(1)
    expect(inventorySupply.have).toBe(0)
  })

  it('цель без потребностей — пустая смета', async () => {
    const goalId = await createGoal(goalInput())
    await makeCheckpoint(goalId)
    const estimate = await computeGoalEstimate(goalId)
    expect(estimate.moneyTotal).toBe(0)
    expect(estimate.unpricedToBuyCount).toBe(0)
  })
})

describe('сид: инвентарь', () => {
  it('шесть заглушечных позиций шага 1 становятся реальными записями «Инвентарь»', async () => {
    await seed()
    const items = await listInventoryItems()
    expect(items).toHaveLength(6)
    expect(new Set(items.map((i) => i.name))).toEqual(new Set(INVENTORY_ITEMS.map((i) => i.name)))
    for (const item of items) {
      expect(item.designation).toBe('базовый')
    }
  })

  it('безопасно перезапускать: повторный seed не плодит дубликаты', async () => {
    await seed()
    await seed()
    const items = await listInventoryItems()
    expect(items).toHaveLength(INVENTORY_ITEMS.length)
  })
})
