/**
 * Финансовый прогноз, шаг 2 (ЗАДАЧА_финансовый_прогноз_шаг2.md): реальный
 * гроссбух + связь с ресурсами целей. Базовые тесты, не исчерпывающие —
 * обычная практика проекта (см. CLAUDE.md).
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import type { Goal } from './schema'
import {
  createGoal,
  createCheckpoint,
  updateCheckpoint,
  createResourceNeed,
  updateResourceNeed,
  deleteResourceNeed,
  listControlDateEntries,
  createControlDateEntry,
  updateControlDateEntry,
  deleteControlDateEntry,
  listFunds,
  applyMonthlyFundAccrual,
  updateFinanceStartBalance,
} from './repo'
import { computeGoalLedgerRows, getFinanceStartBalance } from './computed'
import { seed } from './seed'

beforeEach(async () => {
  await Promise.all([
    db.goals.clear(),
    db.checkpoints.clear(),
    db.resourceNeeds.clear(),
    db.controlDateEntries.clear(),
    db.financeState.clear(),
    db.funds.clear(),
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

async function makeCheckpoint(goalId?: string, plannedAt: string | null = null): Promise<{ goalId: string; cpId: string }> {
  const gid = goalId ?? (await createGoal(goalInput()))
  const cpId = await createCheckpoint({
    goalId: gid,
    idx: 0,
    title: 'Тестовый чек-поинт',
    plannedAt,
    actualAt: null,
    replicantOf: null,
  })
  return { goalId: gid, cpId }
}

describe('гроссбух — ручные строки CRUD', () => {
  it('создаёт, читает, редактирует и переживает повторный запрос (персист, не React-состояние)', async () => {
    const id = await createControlDateEntry({
      label: 'Зарплата',
      kind: 'доход',
      occurrence: 'Е',
      date: '2026-08-05',
      dateFrom: null,
      dateTo: null,
      amount: 240000,
    })

    let entries = await listControlDateEntries()
    expect(entries).toHaveLength(1)
    expect(entries[0].amount).toBe(240000)

    await updateControlDateEntry(id, { amount: 250000, label: 'Зарплата (индексация)' })
    entries = await listControlDateEntries()
    expect(entries[0].amount).toBe(250000)
    expect(entries[0].label).toBe('Зарплата (индексация)')
  })

  it('удаляет строку', async () => {
    const id = await createControlDateEntry({
      label: 'Каршеринг',
      kind: 'β-пассив',
      occurrence: 'П',
      date: null,
      dateFrom: '2026-08-01',
      dateTo: '2026-09-01',
      amount: 10000,
    })
    await deleteControlDateEntry(id)
    expect(await listControlDateEntries()).toHaveLength(0)
  })
})

describe('гроссбух — строки из ресурсов целей', () => {
  it('денежная потребность на незавершённом чек-поинте появляется как строка гроссбуха', async () => {
    const { cpId } = await makeCheckpoint(undefined, '2026-09-01')
    await createResourceNeed({
      checkpointId: cpId,
      kind: 'деньги',
      label: 'взнос',
      amount: 5000,
      quantity: null,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })

    const { rows } = await computeGoalLedgerRows()
    expect(rows).toHaveLength(1)
    expect(rows[0].amount).toBe(5000)
    expect(rows[0].date).toBe('2026-09-01')
    expect(rows[0].label).toContain('Тестовый чек-поинт')
  })

  it('изменение суммы потребности сразу меняет строку гроссбуха', async () => {
    const { cpId } = await makeCheckpoint()
    const needId = await createResourceNeed({
      checkpointId: cpId,
      kind: 'деньги',
      label: 'взнос',
      amount: 5000,
      quantity: null,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })

    await updateResourceNeed(needId, { amount: 8000 })
    const { rows } = await computeGoalLedgerRows()
    expect(rows).toHaveLength(1)
    expect(rows[0].amount).toBe(8000)
  })

  it('удаление потребности убирает строку гроссбуха', async () => {
    const { cpId } = await makeCheckpoint()
    const needId = await createResourceNeed({
      checkpointId: cpId,
      kind: 'деньги',
      label: 'взнос',
      amount: 5000,
      quantity: null,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
    await deleteResourceNeed(needId)
    expect((await computeGoalLedgerRows()).rows).toHaveLength(0)
  })

  it('отметка чек-поинта достигнутым убирает его строку, отмена возвращает', async () => {
    const { cpId } = await makeCheckpoint()
    await createResourceNeed({
      checkpointId: cpId,
      kind: 'деньги',
      label: 'взнос',
      amount: 5000,
      quantity: null,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
    expect((await computeGoalLedgerRows()).rows).toHaveLength(1)

    await updateCheckpoint(cpId, { actualAt: '2026-08-25' })
    expect((await computeGoalLedgerRows()).rows).toHaveLength(0)

    await updateCheckpoint(cpId, { actualAt: null })
    expect((await computeGoalLedgerRows()).rows).toHaveLength(1)
  })

  it('чек-поинт без плановой даты — строка без date, но всё равно в rows', async () => {
    const { cpId } = await makeCheckpoint(undefined, null)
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
    const { rows } = await computeGoalLedgerRows()
    expect(rows).toHaveLength(1)
    expect(rows[0].date).toBeNull()
  })

  it('аренда инвентаря и материал с ценой тоже становятся строками; «купить» без цены — только в счётчике', async () => {
    const { cpId } = await makeCheckpoint()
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
      kind: 'инвентарь',
      label: 'Штатив',
      amount: null,
      quantity: null,
      inventoryResolution: 'купить',
      inventoryItemId: null,
      rentCost: null,
    })

    const { rows, unpricedToBuyCount } = await computeGoalLedgerRows()
    expect(rows).toHaveLength(2)
    expect(rows.map((r) => r.amount).sort((a, b) => a - b)).toEqual([300, 2000])
    expect(unpricedToBuyCount).toBe(1)
  })

  it('выполненная цель (несколько незавершённых чек-поинтов у разных целей) не путает строки между целями', async () => {
    const { cpId: cp1 } = await makeCheckpoint()
    const { cpId: cp2 } = await makeCheckpoint()
    await createResourceNeed({
      checkpointId: cp1,
      kind: 'деньги',
      label: 'A',
      amount: 1000,
      quantity: null,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
    await createResourceNeed({
      checkpointId: cp2,
      kind: 'деньги',
      label: 'B',
      amount: 2000,
      quantity: null,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
    const { rows } = await computeGoalLedgerRows()
    expect(rows).toHaveLength(2)
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(3000)
  })
})

describe('фонды — накопление по кнопке пересчёта', () => {
  it('прибавляет долю прибыли к balance каждого фонда', async () => {
    await seed()
    const before = await listFunds()
    const strategic = before.find((f) => f.code === 'С')!
    expect(strategic.balance).toBe(0)

    await applyMonthlyFundAccrual(10000)
    const after = await listFunds()
    // 71% от 10000 = 7100
    expect(after.find((f) => f.code === 'С')?.balance).toBe(7100)
    expect(after.find((f) => f.code === 'Т')?.balance).toBe(1900)
    expect(after.find((f) => f.code === 'Р')?.balance).toBe(500)
    expect(after.find((f) => f.code === 'Б')?.balance).toBe(500)
  })

  it('фиксирует накопление по месяцам — повторный пересчёт складывается, а не перезаписывает', async () => {
    await seed()
    await applyMonthlyFundAccrual(10000)
    await applyMonthlyFundAccrual(5000)
    const funds = await listFunds()
    // 71% от (10000 + 5000) = 10650
    expect(funds.find((f) => f.code === 'С')?.balance).toBe(10650)
  })
})

describe('стартовый баланс месяца', () => {
  it('сид даёт 250 000, не пример из макета', async () => {
    await seed()
    expect(await getFinanceStartBalance()).toBe(250000)
  })

  it('редактируется и переживает повторное чтение', async () => {
    await seed()
    await updateFinanceStartBalance(300000)
    expect(await getFinanceStartBalance()).toBe(300000)
  })

  it('без записи в таблице — защитный дефолт 250 000', async () => {
    expect(await getFinanceStartBalance()).toBe(250000)
  })
})
