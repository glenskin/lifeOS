import { useState } from 'react'
import type { FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import type { Checkpoint, InventoryItem, ResourceNeed, ResourceNeedKind, InventoryResolution } from '../db/schema'
import {
  listResourceNeedsByCheckpoint,
  createResourceNeed,
  updateResourceNeed,
  deleteResourceNeed,
  listInventoryItems,
} from '../db/repo'
import { computeGoalEstimate, computeGoalInventorySupply } from '../db/computed'

/**
 * Шаг 2 (см. ЗАДАЧА_ресурсы_цели_шаг2.md) — потребность в ресурсе на
 * чек-поинте и минимальный «Инвентарь» живут в Dexie, не в состоянии
 * React. Шаг 1 держал их как заглушку (ЗАДАЧА_ресурсы_цели_шаг1.md).
 */

const RESOLUTION_LABEL: Record<InventoryResolution, string> = {
  уже_есть: 'уже есть',
  купить: 'нужно купить',
  аренда: 'нужно взять в аренду',
}

/** Форма записи, которую пишет каждый из трёх Form-компонентов — id и checkpointId добавляются вызывающей стороной. */
type NeedFields = Omit<ResourceNeed, 'id' | 'checkpointId'>

function describeNeed(n: ResourceNeed, itemById: Map<string, InventoryItem>): string {
  if (n.kind === 'деньги') return `${n.label || 'без повода'} · ${n.amount} ₽`
  if (n.kind === 'инвентарь') {
    if (n.inventoryResolution === 'уже_есть') {
      const item = n.inventoryItemId ? itemById.get(n.inventoryItemId) : undefined
      return `${item?.name ?? 'позиция не найдена'} · уже есть`
    }
    const suffix = n.inventoryResolution === 'аренда' ? ` · ${n.rentCost ?? 0} ₽ аренда` : ''
    return `${n.label || 'без названия'} · ${RESOLUTION_LABEL[n.inventoryResolution ?? 'купить']}${suffix}`
  }
  const price = n.amount !== null ? ` · ${n.amount} ₽/шт` : ''
  return `${n.label || 'без названия'} · ${n.quantity ?? 0} шт${price}`
}

async function saveNeed(checkpointId: string, existingId: string | null, fields: NeedFields): Promise<void> {
  if (existingId) await updateResourceNeed(existingId, fields)
  else await createResourceNeed({ checkpointId, ...fields })
}

/* ────────────────────────────────────────────────────────────
   Секция «Ресурсы» на чек-поинте — создание, редактирование, удаление
   ──────────────────────────────────────────────────────────── */

export function CheckpointResourcesSection({ checkpointId }: { checkpointId: string }) {
  const needs = useLiveQuery(() => listResourceNeedsByCheckpoint(checkpointId), [checkpointId])
  const inventoryItems = useLiveQuery(() => listInventoryItems(), [])
  const itemById = new Map((inventoryItems ?? []).map((i) => [i.id, i]))

  const [adding, setAdding] = useState<ResourceNeedKind | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)

  const editingNeed = (needs ?? []).find((n) => n.id === editingId) ?? null

  function startEdit(id: string) {
    setEditingId(id)
    setAdding(null)
  }

  function startAdd(kind: ResourceNeedKind) {
    setAdding(kind)
    setEditingId(null)
  }

  async function remove(id: string) {
    await deleteResourceNeed(id)
    if (editingId === id) setEditingId(null)
  }

  return (
    <div style={{ marginTop: 6 }}>
      <div className="f-l" style={{ marginBottom: 4 }}>
        Ресурсы
      </div>
      {needs && needs.length > 0 ? (
        needs.map((n) =>
          editingId === n.id ? null : (
            <div className="row" key={n.id} style={{ padding: '4px 0' }}>
              <span className="chip">{n.kind}</span>
              {describeNeed(n, itemById)}
              <span className="r-end">
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '2px 8px', fontSize: 11 }}
                  onClick={() => startEdit(n.id)}
                >
                  редактировать
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '2px 8px', fontSize: 11 }}
                  onClick={() => remove(n.id)}
                >
                  убрать
                </button>
              </span>
            </div>
          ),
        )
      ) : (
        <div className="empty" style={{ padding: '4px 0' }}>
          Ресурсов не заявлено
        </div>
      )}

      {editingNeed ? (
        <NeedFormByKind
          kind={editingNeed.kind}
          initial={editingNeed}
          inventoryItems={inventoryItems ?? []}
          onSave={(fields) => saveNeed(checkpointId, editingNeed.id, fields).then(() => setEditingId(null))}
          onCancel={() => setEditingId(null)}
        />
      ) : adding === null ? (
        <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
          <button type="button" className="btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => startAdd('деньги')}>
            + деньги
          </button>
          <button type="button" className="btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => startAdd('инвентарь')}>
            + инвентарь
          </button>
          <button type="button" className="btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => startAdd('материал')}>
            + материал
          </button>
        </div>
      ) : (
        <NeedFormByKind
          kind={adding}
          initial={null}
          inventoryItems={inventoryItems ?? []}
          onSave={(fields) => saveNeed(checkpointId, null, fields).then(() => setAdding(null))}
          onCancel={() => setAdding(null)}
        />
      )}
    </div>
  )
}

function NeedFormByKind({
  kind,
  initial,
  inventoryItems,
  onSave,
  onCancel,
}: {
  kind: ResourceNeedKind
  initial: ResourceNeed | null
  inventoryItems: InventoryItem[]
  onSave: (fields: NeedFields) => void
  onCancel: () => void
}) {
  if (kind === 'деньги') return <MoneyForm initial={initial} onSave={onSave} onCancel={onCancel} />
  if (kind === 'инвентарь')
    return <InventoryForm initial={initial} inventoryItems={inventoryItems} onSave={onSave} onCancel={onCancel} />
  return <MaterialForm initial={initial} onSave={onSave} onCancel={onCancel} />
}

function MoneyForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: ResourceNeed | null
  onSave: (fields: NeedFields) => void
  onCancel: () => void
}) {
  const [amount, setAmount] = useState(initial?.amount !== null && initial?.amount !== undefined ? String(initial.amount) : '')
  const [reason, setReason] = useState(initial?.label ?? '')

  function submit(e: FormEvent) {
    e.preventDefault()
    const n = Number(amount)
    if (!n || n <= 0) return
    onSave({
      kind: 'деньги',
      label: reason.trim(),
      amount: n,
      quantity: null,
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 6, maxWidth: 420 }}>
      <div className="field-row">
        <div>
          <label className="f-l">Сумма</label>
          <input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div>
          <label className="f-l">Повод</label>
          <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="взнос, пошлина, курс…" />
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button className="btn p" type="submit" disabled={!amount}>
          {initial ? 'Сохранить' : 'Добавить'}
        </button>
        <button className="btn" type="button" onClick={onCancel}>
          отмена
        </button>
      </div>
    </form>
  )
}

function InventoryForm({
  initial,
  inventoryItems,
  onSave,
  onCancel,
}: {
  initial: ResourceNeed | null
  inventoryItems: InventoryItem[]
  onSave: (fields: NeedFields) => void
  onCancel: () => void
}) {
  const [resolution, setResolution] = useState<InventoryResolution>(initial?.inventoryResolution ?? 'уже_есть')
  const [existingId, setExistingId] = useState(initial?.inventoryItemId ?? inventoryItems[0]?.id ?? '')
  const [name, setName] = useState(initial && initial.inventoryResolution !== 'уже_есть' ? initial.label : '')
  const [rentCost, setRentCost] = useState(
    initial?.rentCost !== null && initial?.rentCost !== undefined ? String(initial.rentCost) : '',
  )

  function submit(e: FormEvent) {
    e.preventDefault()
    if (resolution === 'уже_есть') {
      if (!existingId) return
    } else {
      if (!name.trim()) return
      if (resolution === 'аренда' && (!rentCost || Number(rentCost) <= 0)) return
    }
    onSave({
      kind: 'инвентарь',
      label: resolution === 'уже_есть' ? '' : name.trim(),
      amount: null,
      quantity: null,
      inventoryResolution: resolution,
      inventoryItemId: resolution === 'уже_есть' ? existingId : null,
      rentCost: resolution === 'аренда' ? Number(rentCost) : null,
    })
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 6, maxWidth: 420 }}>
      <div className="field">
        <span className="f-l">Резолюция</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(['уже_есть', 'купить', 'аренда'] as const).map((r) => (
            <button
              key={r}
              type="button"
              className={`btn${resolution === r ? ' p' : ''}`}
              onClick={() => setResolution(r)}
            >
              {RESOLUTION_LABEL[r]}
            </button>
          ))}
        </div>
      </div>

      {resolution === 'уже_есть' ? (
        <div className="field">
          <label className="f-l">Позиция инвентаря</label>
          {inventoryItems.length > 0 ? (
            <select value={existingId} onChange={(e) => setExistingId(e.target.value)}>
              {inventoryItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          ) : (
            <div className="empty">Позиций инвентаря пока нет</div>
          )}
        </div>
      ) : (
        <div className="field">
          <label className="f-l">Название</label>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
      )}

      {resolution === 'аренда' && (
        <div className="field">
          <label className="f-l">Сумма аренды за весь срок</label>
          <input type="number" min={1} value={rentCost} onChange={(e) => setRentCost(e.target.value)} />
        </div>
      )}

      <div style={{ display: 'flex', gap: 6 }}>
        <button className="btn p" type="submit">
          {initial ? 'Сохранить' : 'Добавить'}
        </button>
        <button className="btn" type="button" onClick={onCancel}>
          отмена
        </button>
      </div>
    </form>
  )
}

function MaterialForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: ResourceNeed | null
  onSave: (fields: NeedFields) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(initial?.label ?? '')
  const [qty, setQty] = useState(initial?.quantity !== null && initial?.quantity !== undefined ? String(initial.quantity) : '1')
  const [unitPrice, setUnitPrice] = useState(
    initial?.amount !== null && initial?.amount !== undefined ? String(initial.amount) : '',
  )

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim() || !qty || Number(qty) <= 0) return
    onSave({
      kind: 'материал',
      label: name.trim(),
      amount: unitPrice ? Number(unitPrice) : null,
      quantity: Number(qty),
      inventoryResolution: null,
      inventoryItemId: null,
      rentCost: null,
    })
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 6, maxWidth: 420 }}>
      <div className="field">
        <label className="f-l">Название</label>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="ткань, комплектующие…" />
      </div>
      <div className="field-row">
        <div>
          <label className="f-l">Количество</label>
          <input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        <div>
          <label className="f-l">Цена за единицу (необязательно)</label>
          <input type="number" min={0} value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} />
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button className="btn p" type="submit" disabled={!name.trim()}>
          {initial ? 'Сохранить' : 'Добавить'}
        </button>
        <button className="btn" type="button" onClick={onCancel}>
          отмена
        </button>
      </div>
    </form>
  )
}

/* ────────────────────────────────────────────────────────────
   Обеспеченность цели — деньги нейтральной суммой (вердикт требует
   реального баланса фонда — не эта задача, см. ЗАДАЧА_ресурсы_цели_шаг2.md),
   инвентарь — счёт по трём резолюциям.
   ──────────────────────────────────────────────────────────── */

export function AvailabilityCard({ goalId }: { goalId: string }) {
  const estimate = useLiveQuery(() => computeGoalEstimate(goalId), [goalId])
  const inventorySupply = useLiveQuery(() => computeGoalInventorySupply(goalId), [goalId])

  const moneyTotal = estimate?.moneyTotal ?? 0
  const unpriced = estimate?.unpricedToBuyCount ?? 0
  const inv = inventorySupply ?? { toBuy: 0, rent: 0, have: 0 }
  const hasInventory = inv.toBuy + inv.rent + inv.have > 0
  const inventoryParts = [
    inv.toBuy > 0 ? `${inv.toBuy} нужно купить` : null,
    inv.rent > 0 ? `${inv.rent} в аренду` : null,
    inv.have > 0 ? `${inv.have} уже есть` : null,
  ].filter((p): p is string => p !== null)

  return (
    <div className="card">
      <div className="card-h">
        <h3>Обеспеченность</h3>
        <span className="mono" style={{ fontSize: 11, color: 'var(--dim-2)' }}>
          по смете чек-поинтов, без реального фонда
        </span>
      </div>
      <div className="row">
        Деньги
        <span className="r-end">
          <span className="mono">
            {moneyTotal} ₽ по смете{unpriced > 0 ? ` · +${unpriced} к покупке, цена не оценена` : ''}
          </span>
          <span className="chip">{moneyTotal > 0 ? 'без сверки с фондом' : 'не требуется'}</span>
        </span>
      </div>
      <div className="row">
        Инвентарь
        <span className="r-end">
          {hasInventory ? <span className="mono">{inventoryParts.join(' · ')}</span> : <span className="chip">не требуется</span>}
        </span>
      </div>
      <div className="hint">
        Три остальные строки обеспеченности (навык, люди, время) в этот заход не строятся — см. задачу про ресурсы, шаг 1.
      </div>
    </div>
  )
}

/* ────────────────────────────────────────────────────────────
   Вкладка «Ресурсы» — свод по чек-поинтам, только для чтения
   ──────────────────────────────────────────────────────────── */

export function ResourcesSummaryCard({ checkpoints }: { checkpoints: Checkpoint[] }) {
  const cpIds = checkpoints.map((cp) => cp.id)
  const needs = useLiveQuery(
    () => (cpIds.length ? db.resourceNeeds.where('checkpointId').anyOf(cpIds).toArray() : Promise.resolve([])),
    [cpIds.join(',')],
  )
  const inventoryItems = useLiveQuery(() => listInventoryItems(), [])
  const itemById = new Map((inventoryItems ?? []).map((i) => [i.id, i]))

  const byCheckpoint = new Map<string, ResourceNeed[]>()
  for (const n of needs ?? []) {
    byCheckpoint.set(n.checkpointId, [...(byCheckpoint.get(n.checkpointId) ?? []), n])
  }
  const withNeeds = checkpoints.filter((cp) => (byCheckpoint.get(cp.id)?.length ?? 0) > 0)

  return (
    <div className="card">
      <div className="card-h">
        <h3>Ресурсы</h3>
      </div>
      {withNeeds.length > 0 ? (
        withNeeds.map((cp) => (
          <div key={cp.id} style={{ marginBottom: 10 }}>
            <div className="f-l" style={{ margin: '6px 0 2px' }}>
              {cp.title}
              {cp.plannedAt && (
                <span className="mono" style={{ marginLeft: 6, color: 'var(--dim-2)' }}>
                  {cp.plannedAt}
                </span>
              )}
            </div>
            {(byCheckpoint.get(cp.id) ?? []).map((n) => (
              <div className="row" key={n.id} style={{ border: 'none', padding: '2px 0' }}>
                <span className="chip">{n.kind}</span>
                {describeNeed(n, itemById)}
              </div>
            ))}
          </div>
        ))
      ) : (
        <div className="empty">Ресурсы пока не заявлены ни на одном чек-поинте</div>
      )}
    </div>
  )
}
