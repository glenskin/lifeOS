import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Checkpoint } from '../db/schema'

/**
 * Шаг 1 (интерфейс на заглушках) — см. ЗАДАЧА_ресурсы_цели_шаг1.md.
 * Ничего здесь не сохраняется в БД: список записей живёт в состоянии
 * GoalPage и пропадает при перезагрузке. Схема — шаг 2.
 */

export type InventoryResolution = 'уже_есть' | 'купить' | 'аренда'

export type ResourceNeed =
  | { id: string; kind: 'деньги'; amount: number; reason: string }
  | { id: string; kind: 'инвентарь'; resolution: InventoryResolution; name: string; rentAmount: number | null }
  | { id: string; kind: 'материал'; name: string; qty: number; unitPrice: number | null }

export type NeedsByCheckpoint = Record<string, ResourceNeed[]>

const RESOLUTION_LABEL: Record<InventoryResolution, string> = {
  уже_есть: 'уже есть',
  купить: 'нужно купить',
  аренда: 'нужно взять в аренду',
}

/** Статичный набор-заглушка (в духе ZONES_PLAN из задачи 9) — не таблица «Инвентарь», та будет отдельной задачей. */
const STUB_INVENTORY = ['Рабочий ноутбук', 'Костюм представительский', 'Спортивная форма', 'Учебные материалы по языку', 'Обувь деловая', 'Инструменты бытовые']

function needSum(need: ResourceNeed): number {
  if (need.kind === 'деньги') return need.amount
  if (need.kind === 'инвентарь') return need.resolution === 'аренда' ? need.rentAmount ?? 0 : 0
  return need.unitPrice !== null ? need.qty * need.unitPrice : 0
}

function describeNeed(need: ResourceNeed): string {
  if (need.kind === 'деньги') return `${need.reason || 'без повода'} · ${need.amount} ₽`
  if (need.kind === 'инвентарь') {
    const suffix = need.resolution === 'аренда' && need.rentAmount !== null ? ` · ${need.rentAmount} ₽ аренда` : ''
    return `${need.name || 'без названия'} · ${RESOLUTION_LABEL[need.resolution]}${suffix}`
  }
  const price = need.unitPrice !== null ? ` · ${need.unitPrice} ₽/шт` : ''
  return `${need.name || 'без названия'} · ${need.qty} шт${price}`
}

type Availability = 'обеспечена' | 'частично' | 'не_обеспечена' | 'не_требуется'

const AVAILABILITY_LABEL: Record<Availability, string> = {
  обеспечена: 'обеспечена',
  частично: 'частично',
  не_обеспечена: 'не обеспечена',
  не_требуется: 'не требуется',
}

const AVAILABILITY_CHIP: Record<Availability, string> = {
  обеспечена: 'chip ok',
  частично: 'chip warn',
  не_обеспечена: 'chip bad',
  не_требуется: 'chip',
}

function inventoryAvailability(allNeeds: ResourceNeed[]): Availability {
  const inventory = allNeeds.filter((n): n is Extract<ResourceNeed, { kind: 'инвентарь' }> => n.kind === 'инвентарь')
  if (inventory.length === 0) return 'не_требуется'
  const covered = inventory.filter((n) => n.resolution !== 'купить').length
  if (covered === inventory.length) return 'обеспечена'
  if (covered === 0) return 'не_обеспечена'
  return 'частично'
}

/* ────────────────────────────────────────────────────────────
   Секция «Ресурсы» на чек-поинте — форма на заглушках, без БД
   ──────────────────────────────────────────────────────────── */

export function CheckpointResourcesSection({
  needs,
  onChange,
}: {
  needs: ResourceNeed[]
  onChange: (next: ResourceNeed[]) => void
}) {
  const [adding, setAdding] = useState<ResourceNeed['kind'] | null>(null)

  function remove(id: string) {
    onChange(needs.filter((n) => n.id !== id))
  }

  function add(need: ResourceNeed) {
    onChange([...needs, need])
    setAdding(null)
  }

  return (
    <div style={{ marginTop: 6 }}>
      <div className="f-l" style={{ marginBottom: 4 }}>
        Ресурсы
      </div>
      {needs.length > 0 ? (
        needs.map((n) => (
          <div className="row" key={n.id} style={{ padding: '4px 0' }}>
            <span className="chip">{n.kind}</span>
            {describeNeed(n)}
            <span className="r-end">
              <button type="button" className="btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => remove(n.id)}>
                убрать
              </button>
            </span>
          </div>
        ))
      ) : (
        <div className="empty" style={{ padding: '4px 0' }}>
          Ресурсов не заявлено
        </div>
      )}

      {adding === null ? (
        <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
          <button type="button" className="btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setAdding('деньги')}>
            + деньги
          </button>
          <button type="button" className="btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setAdding('инвентарь')}>
            + инвентарь
          </button>
          <button type="button" className="btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setAdding('материал')}>
            + материал
          </button>
        </div>
      ) : adding === 'деньги' ? (
        <MoneyForm onAdd={add} onCancel={() => setAdding(null)} />
      ) : adding === 'инвентарь' ? (
        <InventoryForm onAdd={add} onCancel={() => setAdding(null)} />
      ) : (
        <MaterialForm onAdd={add} onCancel={() => setAdding(null)} />
      )}
    </div>
  )
}

function MoneyForm({ onAdd, onCancel }: { onAdd: (n: ResourceNeed) => void; onCancel: () => void }) {
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    const n = Number(amount)
    if (!n || n <= 0) return
    onAdd({ id: crypto.randomUUID(), kind: 'деньги', amount: n, reason: reason.trim() })
    setAmount('')
    setReason('')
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
          Добавить
        </button>
        <button className="btn" type="button" onClick={onCancel}>
          отмена
        </button>
      </div>
    </form>
  )
}

function InventoryForm({ onAdd, onCancel }: { onAdd: (n: ResourceNeed) => void; onCancel: () => void }) {
  const [resolution, setResolution] = useState<InventoryResolution>('уже_есть')
  const [existing, setExisting] = useState(STUB_INVENTORY[0])
  const [name, setName] = useState('')
  const [rentAmount, setRentAmount] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    const finalName = resolution === 'уже_есть' ? existing : name.trim()
    if (!finalName) return
    if (resolution === 'аренда' && (!rentAmount || Number(rentAmount) <= 0)) return
    onAdd({
      id: crypto.randomUUID(),
      kind: 'инвентарь',
      resolution,
      name: finalName,
      rentAmount: resolution === 'аренда' ? Number(rentAmount) : null,
    })
    setName('')
    setRentAmount('')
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
          <select value={existing} onChange={(e) => setExisting(e.target.value)}>
            {STUB_INVENTORY.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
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
          <input type="number" min={1} value={rentAmount} onChange={(e) => setRentAmount(e.target.value)} />
        </div>
      )}

      <div style={{ display: 'flex', gap: 6 }}>
        <button className="btn p" type="submit">
          Добавить
        </button>
        <button className="btn" type="button" onClick={onCancel}>
          отмена
        </button>
      </div>
    </form>
  )
}

function MaterialForm({ onAdd, onCancel }: { onAdd: (n: ResourceNeed) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [qty, setQty] = useState('1')
  const [unitPrice, setUnitPrice] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim() || !qty || Number(qty) <= 0) return
    onAdd({
      id: crypto.randomUUID(),
      kind: 'материал',
      name: name.trim(),
      qty: Number(qty),
      unitPrice: unitPrice ? Number(unitPrice) : null,
    })
    setName('')
    setQty('1')
    setUnitPrice('')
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
          Добавить
        </button>
        <button className="btn" type="button" onClick={onCancel}>
          отмена
        </button>
      </div>
    </form>
  )
}

/* ────────────────────────────────────────────────────────────
   Обеспеченность цели — две строки, агрегат снизу вверх по стубу
   ──────────────────────────────────────────────────────────── */

export function AvailabilityCard({ needsByCheckpoint }: { needsByCheckpoint: NeedsByCheckpoint }) {
  const allNeeds = Object.values(needsByCheckpoint).flat()
  const money = allNeeds.reduce((sum, n) => sum + needSum(n), 0)
  const inventory = inventoryAvailability(allNeeds)

  return (
    <div className="card">
      <div className="card-h">
        <h3>Обеспеченность</h3>
        <span className="mono" style={{ fontSize: 11, color: 'var(--dim-2)' }}>
          по стубу, без реального фонда
        </span>
      </div>
      <div className="row">
        Деньги
        <span className="r-end">
          <span className="mono">{money} ₽ по смете</span>
          <span className="chip">{money > 0 ? 'без сверки с фондом' : 'не требуется'}</span>
        </span>
      </div>
      <div className="row">
        Инвентарь
        <span className="r-end">
          <span className={AVAILABILITY_CHIP[inventory]}>{AVAILABILITY_LABEL[inventory]}</span>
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

export function ResourcesSummaryCard({
  checkpoints,
  needsByCheckpoint,
}: {
  checkpoints: Checkpoint[]
  needsByCheckpoint: NeedsByCheckpoint
}) {
  const withNeeds = checkpoints.filter((cp) => (needsByCheckpoint[cp.id]?.length ?? 0) > 0)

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
            </div>
            {(needsByCheckpoint[cp.id] ?? []).map((n) => (
              <div className="row" key={n.id} style={{ border: 'none', padding: '2px 0' }}>
                <span className="chip">{n.kind}</span>
                {describeNeed(n)}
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
