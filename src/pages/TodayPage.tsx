import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { updateOperation, ensureInstances, overrideInstanceOp, overrideInstanceFields } from '../db/repo'
import {
  computeDayBudget,
  computeWindowCapacity,
  describeBudgetRefusal,
  deriveEnergyType,
  listTodayOperations,
} from '../db/computed'
import type { TodayOperation } from '../db/computed'
import { db } from '../db/schema'
import type { Directive, EnergyCost, EnergyType, Operation, Place, State } from '../db/schema'

/** Локальная календарная дата — не toISOString(): та смещается на разницу с UTC (см. задача 3, п. 0.1). */
const today = () => {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/** Порядок типов фиксирован — позиция запоминается, полоса читается без подписи (см. Энергия.md). */
const TYPE_ORDER: EnergyType[] = ['умственный', 'физический', 'социальный', 'сенсорный']

const DOT_COLOR: Record<EnergyType, string> = {
  физический: 'var(--ok)',
  умственный: 'var(--brass)',
  социальный: 'var(--warn)',
  сенсорный: '#7a8fa6',
}

const STATE_LABEL: Record<State, string> = {
  обычное: 'обычное',
  сниженныйтонус: 'сниженный тонус',
  болезнь: 'болезнь',
  напределе: 'на пределе',
}
const STATES: State[] = ['обычное', 'сниженныйтонус', 'болезнь', 'напределе']

const COST_LABELS: { cost: EnergyCost; label: string }[] = [
  { cost: 1, label: 'легко' },
  { cost: 2, label: 'обычно' },
  { cost: 3, label: 'тяжело' },
  { cost: 0, label: 'ноль' },
]

function pluralDela(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'дело'
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return 'дела'
  return 'дел'
}

/** «доступно через 2 ч 40 мин» — по минутам из TodayOperation.availableInMin. */
function formatWait(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h === 0) return `${m} мин`
  if (m === 0) return `${h} ч`
  return `${h} ч ${m} мин`
}

interface DirectiveGroup {
  directiveId: number
  title: string
  ops: TodayOperation[]
  totalMin: number
}

/**
 * Операции цели не сворачиваются никогда, независимо от директивы
 * (см. задача 3, п. 4.4). Группа из одной операции не сворачивает —
 * выводится обычной строкой: свёртка ради одной строки добавляет
 * строку вместо того, чтобы убрать (см. задача 4, п. 2.4).
 */
function groupByDirective(rows: TodayOperation[], directiveById: Map<number, Directive>) {
  const individual: TodayOperation[] = []
  const groups = new Map<number, DirectiveGroup>()
  for (const row of rows) {
    const directive = row.source === 'цикл' && row.cycleDirectiveId !== null
      ? directiveById.get(row.cycleDirectiveId)
      : undefined
    if (directive?.collapseOnToday) {
      const g = groups.get(directive.id) ?? { directiveId: directive.id, title: directive.name, ops: [], totalMin: 0 }
      g.ops.push(row)
      g.totalMin += row.operation.durationMin ?? 0
      groups.set(directive.id, g)
    } else {
      individual.push(row)
    }
  }
  const realGroups: DirectiveGroup[] = []
  for (const g of groups.values()) {
    if (g.ops.length === 1) individual.push(g.ops[0])
    else realGroups.push(g)
  }
  return { individual, groups: realGroups }
}

export function TodayPage() {
  const date = today()

  // Экземпляры циклов создаются лениво, при заходе на «Сегодня» —
  // повторный вызов на ту же дату безопасен (см. Циклы.md).
  useEffect(() => {
    void ensureInstances(date)
  }, [date])

  const day = useLiveQuery(() => db.days.get(date), [date])
  const budget = useLiveQuery(() => computeDayBudget(date), [date])
  const refusal = useLiveQuery(() => describeBudgetRefusal(date), [date, budget])
  const windows = useLiveQuery(() => computeWindowCapacity(date), [date])
  const todayOps = useLiveQuery(() => listTodayOperations(date), [date])
  const places = useLiveQuery(() => db.places.toArray(), [])
  const directives = useLiveQuery(() => db.directives.toArray(), [])
  const directiveById = new Map((directives ?? []).map((d) => [d.id, d]))
  const placeById = new Map((places ?? []).map((p) => [p.id, p]))

  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  function toggle(key: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const [editingId, setEditingId] = useState<string | null>(null)

  async function toggleDone(op: Operation) {
    const done = op.status === 'выполнена'
    await updateOperation(op.id, {
      status: done ? 'не_начата' : 'выполнена',
      doneAt: done ? null : date,
    })
  }

  async function setState(state: State) {
    const existing = await db.days.get(date)
    if (existing) {
      await db.days.update(date, { state })
    } else {
      await db.days.put({
        onDate: date,
        profile: 'буднидома',
        state,
        energyPhysical: null,
        energyMental: null,
        budget: 0,
        loadFactors: [],
        focusOperationId: null,
        blockedWindows: [],
      })
    }
  }

  const orderedBudget = budget && TYPE_ORDER.map((t) => budget.find((b) => b.type === t)!)
  const opsByWindow = new Map<string, TodayOperation[]>()
  for (const row of todayOps ?? []) {
    const key = row.operation.window ?? ''
    opsByWindow.set(key, [...(opsByWindow.get(key) ?? []), row])
  }
  const anytime = opsByWindow.get('') ?? []

  function renderRows(rows: TodayOperation[], sectionKey: string) {
    const { individual, groups } = groupByDirective(rows, directiveById)
    return (
      <>
        {groups.map((g) => {
          const key = `${sectionKey}:${g.directiveId}`
          const isOpen = expanded.has(key)
          return (
            <div key={key}>
              <div className="row collapse-row" onClick={() => toggle(key)}>
                {g.title} · {g.ops.length} {pluralDela(g.ops.length)} · {g.totalMin} мин
                <span className="r-end">
                  <span className="car">{isOpen ? '▾' : '▸'}</span>
                </span>
              </div>
              {isOpen && g.ops.map((row) => (
                <OperationRow
                  key={row.operation.id}
                  row={row}
                  placeById={placeById}
                  onToggle={toggleDone}
                  indent
                  editingId={editingId}
                  setEditingId={setEditingId}
                />
              ))}
            </div>
          )
        })}
        {individual.map((row) => (
          <OperationRow
            key={row.operation.id}
            row={row}
            placeById={placeById}
            onToggle={toggleDone}
            editingId={editingId}
            setEditingId={setEditingId}
          />
        ))}
      </>
    )
  }

  return (
    <main className="main">
      <div className="top">
        <div>
          <div className="eyebrow">Уровень β · выполнение</div>
          <h1>Сегодня</h1>
          <div className="sub">{date}</div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {STATES.map((s) => (
            <button
              key={s}
              className={`btn${(day?.state ?? 'обычное') === s ? ' p' : ''}`}
              style={{ padding: '4px 10px', fontSize: 11.5 }}
              onClick={() => setState(s)}
            >
              {STATE_LABEL[s]}
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="card-h">
          <h3>Бюджет энергии</h3>
        </div>

        {orderedBudget?.map((t) => (
          <div className="tbar" key={t.type}>
            <div className="tbar-h">
              <span>{t.type}</span>
              <span className={`free mono${t.free === 0 && t.total > 0 ? ' zero' : ''}`}>
                {t.free} из {t.total}
              </span>
            </div>
            <div className="tseg">
              {t.byCycles > 0 && <span className="cy" style={{ flexGrow: t.byCycles }} />}
              {t.byGoals > 0 && <span className="gl" style={{ flexGrow: t.byGoals }} />}
              <span className="fr" style={{ flexGrow: Math.max(t.free, 0.0001) }} />
            </div>
          </div>
        ))}

        {refusal && <div className="hint">{refusal}</div>}
      </div>

      {anytime.length > 0 && (
        <div className="card">
          <div className="win-h">В любое время</div>
          {renderRows(anytime, 'любое')}
        </div>
      )}

      <div className="card">
        {windows
          ?.filter((w) => w.totalMin > 0 || (opsByWindow.get(w.code)?.length ?? 0) > 0)
          .map((w) => {
            const free = Math.max(0, w.totalMin - w.plannedKnownMin)
            return (
              <div key={w.code}>
                <div className="win-h">
                  {w.title}
                  <span className="r-end mono" style={{ fontSize: 11 }}>
                    {free} из {w.totalMin} мин свободно
                    {w.unestimatedCount > 0 && <span className="chip warn">+{w.unestimatedCount} без оценки</span>}
                    {w.plannedKnownMin > w.totalMin && <span className="chip bad">превышено</span>}
                  </span>
                </div>
                {renderRows(opsByWindow.get(w.code) ?? [], w.code)}
              </div>
            )
          })}
      </div>

      {todayOps && todayOps.length === 0 && (
        <div className="card">
          <div className="empty">На сегодня ничего не запланировано</div>
        </div>
      )}
    </main>
  )
}

function OperationRow({
  row,
  placeById,
  onToggle,
  indent,
  editingId,
  setEditingId,
}: {
  row: TodayOperation
  placeById: Map<string, Place>
  onToggle: (op: Operation) => void
  indent?: boolean
  editingId: string | null
  setEditingId: (id: string | null) => void
}) {
  const op = row.operation
  const place = op.placeId ? (placeById.get(op.placeId) ?? null) : null
  const type = deriveEnergyType(op, place)
  const isEditing = editingId === op.id
  const changedOnToday = row.source === 'цикл' && op.overrideKind !== 'нет'

  async function revert() {
    if (!op.cycleDayId) return
    await overrideInstanceOp(op.cycleDayId, op.id, 'нет')
    setEditingId(null)
  }

  return (
    <div>
      <div className="row" style={indent ? { paddingLeft: 20 } : undefined}>
        <input
          type="checkbox"
          className="chk"
          checked={op.status === 'выполнена'}
          disabled={!row.available}
          onChange={() => onToggle(op)}
        />
        {op.energyCost > 0 && <span className="e-dot" style={{ background: DOT_COLOR[type] }} />}
        <span style={row.available ? undefined : { color: 'var(--dim-2)' }}>
          {op.title}
          {op.instanceNote && <div className="r-sub">{op.instanceNote}</div>}
        </span>
        <span className="r-end">
          {changedOnToday && <span className="chip warn">изменено на сегодня</span>}
          {!row.available && (
            <span className="chip">
              {row.availableInMin !== null ? `доступно через ${formatWait(row.availableInMin)}` : 'недоступно'}
            </span>
          )}
          <span className={`chip${row.source === 'цикл' ? ' on' : ''}`}>{row.source}</span>
          {op.durationMin !== null && <span>{op.durationMin} мин</span>}
          <span>{op.energyCost}</span>
          {row.source === 'цикл' && (
            <button
              type="button"
              className="btn"
              style={{ padding: '2px 8px', fontSize: 11 }}
              onClick={() => setEditingId(isEditing ? null : op.id)}
            >
              {isEditing ? '×' : '✎'}
            </button>
          )}
        </span>
      </div>
      {isEditing && (
        <InstanceEditForm op={op} onDone={() => setEditingId(null)} onRevert={changedOnToday ? revert : undefined} />
      )}
    </div>
  )
}

function InstanceEditForm({
  op,
  onDone,
  onRevert,
}: {
  op: Operation
  onDone: () => void
  onRevert?: () => void
}) {
  const [durationMin, setDurationMin] = useState(op.durationMin === null ? '' : String(op.durationMin))
  const [cost, setCost] = useState<EnergyCost>(op.energyCost)
  const [effort, setEffort] = useState(op.effort)
  const [note, setNote] = useState(op.instanceNote ?? '')

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!op.cycleDayId) return
    await overrideInstanceFields(op.cycleDayId, op.id, {
      durationMin: durationMin === '' ? null : Number(durationMin),
      energyCost: cost,
      effort,
      instanceNote: note.trim() || null,
    })
    onDone()
  }

  return (
    <form
      onSubmit={save}
      style={{ padding: '8px 0 10px 20px', borderBottom: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      <div className="field-row">
        <div>
          <label className="f-l">Сколько минут</label>
          <input type="number" min={0} value={durationMin} onChange={(e) => setDurationMin(e.target.value)} />
        </div>
        <div>
          <label className="f-l" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="checkbox" checked={effort} onChange={(e) => setEffort(e.target.checked)} />
            усилие
          </label>
        </div>
      </div>
      <div className="field">
        <span className="f-l">Сколько сил</span>
        <div style={{ display: 'flex', gap: 6 }}>
          {COST_LABELS.map(({ cost: c, label }) => (
            <button
              key={c}
              type="button"
              className={`btn${cost === c ? ' p' : ''}`}
              onClick={() => setCost(c)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label className="f-l">Заметка</label>
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="переменный состав — «пол, санузел, раковина, пыль»"
        />
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn p" type="submit">
          Сохранить
        </button>
        {onRevert && (
          <button type="button" className="btn" onClick={onRevert}>
            Вернуть как в шаблоне
          </button>
        )}
      </div>
    </form>
  )
}
