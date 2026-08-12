import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  updateOperation,
  ensureInstances,
  overrideInstanceOp,
  overrideInstanceFields,
  setDayWindowCapacityOverride,
  clearDayWindowCapacityOverride,
  listUnplannedGoalOperations,
} from '../db/repo'
import {
  computeDayBudget,
  computeWindowCapacity,
  describeBudgetRefusal,
  deriveEnergyType,
  flattenWindowSegments,
  listTodayOperations,
  placeFactorBonus,
} from '../db/computed'
import type { TodayOperation, WindowCapacity } from '../db/computed'
import { db } from '../db/schema'
import type { EnergyCost, EnergyType, Operation, Place, State, WindowCode } from '../db/schema'
import { localToday as today } from '../db/date'

/** Порядок типов фиксирован — позиция запоминается, полоса читается без подписи (см. Энергия.md). */
const TYPE_ORDER: EnergyType[] = ['умственный', 'физический', 'социальный']

const DOT_COLOR: Record<EnergyType, string> = {
  физический: 'var(--ok)',
  умственный: 'var(--brass)',
  социальный: 'var(--warn)',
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

type Mode = 'выполнение' | 'план'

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

interface CycleGroup {
  cycleId: string
  title: string
  ops: TodayOperation[]
  totalMin: number
}

/**
 * Операции цели не сворачиваются никогда (см. задача 3, п. 4.4). Флаг
 * свёртки теперь на цикле, не на директиве (задача 5, п. 5.3) — настройка
 * стояла далеко от места, где виден её эффект. Группа из одной операции
 * не сворачивает — выводится обычной строкой (см. задача 4, п. 2.4).
 */
function groupByCycle(rows: TodayOperation[]) {
  const individual: TodayOperation[] = []
  const groups = new Map<string, CycleGroup>()
  for (const row of rows) {
    if (row.source === 'цикл' && row.cycleCollapseOnToday && row.cycleId) {
      const g = groups.get(row.cycleId) ?? { cycleId: row.cycleId, title: row.cycleTitle ?? '', ops: [], totalMin: 0 }
      g.ops.push(row)
      g.totalMin += row.operation.durationMin ?? 0
      groups.set(row.cycleId, g)
    } else {
      individual.push(row)
    }
  }
  const realGroups: CycleGroup[] = []
  for (const g of groups.values()) {
    if (g.ops.length === 1) individual.push(g.ops[0])
    else realGroups.push(g)
  }
  return { individual, groups: realGroups }
}

export function TodayPage() {
  const date = today()
  const [mode, setMode] = useState<Mode>('выполнение')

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
        windowCapacityOverrides: [],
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
  const visibleWindows = (windows ?? []).filter((w) =>
    w.totalMin === null
      ? (opsByWindow.get(w.code)?.length ?? 0) > 0
      : w.totalMin > 0 || (opsByWindow.get(w.code)?.length ?? 0) > 0,
  )
  const windowSlots = flattenWindowSegments(visibleWindows)

  function renderRows(rows: TodayOperation[], sectionKey: string) {
    const { individual, groups } = groupByCycle(rows)
    return (
      <>
        {groups.map((g) => {
          const key = `${sectionKey}:${g.cycleId}`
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
                  mode={mode}
                  editingId={editingId}
                  setEditingId={setEditingId}
                  windows={windows ?? []}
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
            mode={mode}
            editingId={editingId}
            setEditingId={setEditingId}
            windows={windows ?? []}
          />
        ))}
      </>
    )
  }

  return (
    <main className="main">
      <div className="top">
        <div>
          <div className="eyebrow">Уровень β · {mode}</div>
          <h1>Сегодня</h1>
          <div className="sub">{date}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
          <div style={{ display: 'flex', gap: 4 }}>
            {(['выполнение', 'план'] as Mode[]).map((m) => (
              <button
                key={m}
                type="button"
                className={`btn${mode === m ? ' p' : ''}`}
                style={{ padding: '4px 10px', fontSize: 11.5 }}
                onClick={() => setMode(m)}
              >
                {m}
              </button>
            ))}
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
        {windowSlots.map((slot) => {
          const w = slot.window
          const free = w.totalMin === null ? null : Math.max(0, w.totalMin - w.plannedKnownMin)

          if (!slot.isFirst) {
            const seg = w.segments[slot.segmentIndex]
            return (
              <div className="win-h" key={`${w.code}-${slot.segmentIndex}`}>
                {`${seg.start}–${seg.end} · ${w.title} продолжение`}
                <span className="r-end mono" style={{ fontSize: 11 }}>
                  {free !== null && `осталось ${free} мин`}
                </span>
              </div>
            )
          }

          const first = w.segments[0]
          return (
            <div key={w.code}>
              <div className="win-h">
                {first ? `${first.start}–${first.end} · ${w.title}` : w.title}
                <span className="r-end mono" style={{ fontSize: 11 }}>
                  {free !== null && (
                    <>
                      {free} из {w.totalMin} мин свободно
                      {w.unestimatedCount > 0 && <span className="chip warn">+{w.unestimatedCount} без оценки</span>}
                      {w.plannedKnownMin > (w.totalMin ?? 0) && <span className="chip bad">превышено</span>}
                    </>
                  )}
                </span>
              </div>
              {mode === 'план' && free !== null && (
                <WindowCapacityOverride key={`${w.code}-${w.overridden}`} w={w} date={date} />
              )}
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

      {mode === 'план' && <AddOperationPicker date={date} windows={windows ?? []} />}
    </main>
  )
}

function WindowCapacityOverride({ w, date }: { w: WindowCapacity; date: string }) {
  const [value, setValue] = useState(String(w.totalMin ?? 0))

  async function save() {
    const n = Number(value)
    if (!Number.isNaN(n) && n !== w.totalMin) await setDayWindowCapacityOverride(date, w.code, Math.max(0, n))
  }

  return (
    <div className="row" style={{ padding: '4px 0', fontSize: 12 }}>
      <span className="r-sub">перегрузить вместимость на сегодня</span>
      <span className="r-end">
        {w.overridden && <span className="chip warn">изменено на сегодня</span>}
        <input
          type="number"
          min={0}
          style={{ width: 70 }}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={save}
        />
        {w.overridden && (
          <button type="button" className="btn" onClick={() => clearDayWindowCapacityOverride(date, w.code)}>
            вернуть к профилю
          </button>
        )}
      </span>
    </div>
  )
}

function AddOperationPicker({ date, windows }: { date: string; windows: WindowCapacity[] }) {
  const unplanned = useLiveQuery(() => listUnplannedGoalOperations(), [date])
  const [windowByOp, setWindowByOp] = useState<Map<string, WindowCode>>(new Map())

  async function place(op: Operation) {
    const window = windowByOp.get(op.id) ?? windows[0]?.code ?? null
    await updateOperation(op.id, { plannedFor: date, window })
  }

  if (!unplanned || unplanned.length === 0) return null

  return (
    <div className="card">
      <div className="card-h">
        <h3>Добавить операцию в день</h3>
      </div>
      {unplanned.map((op) => (
        <div className="row" key={op.id}>
          {op.title}
          <span className="r-end">
            <select
              value={windowByOp.get(op.id) ?? ''}
              onChange={(e) => setWindowByOp((prev) => new Map(prev).set(op.id, e.target.value))}
            >
              <option value="">окно…</option>
              {windows.map((w) => (
                <option key={w.code} value={w.code}>{w.title}</option>
              ))}
            </select>
            <button type="button" className="btn" onClick={() => place(op)}>на сегодня</button>
          </span>
        </div>
      ))}
    </div>
  )
}

function OperationRow({
  row,
  placeById,
  onToggle,
  indent,
  mode,
  editingId,
  setEditingId,
  windows,
}: {
  row: TodayOperation
  placeById: Map<string, Place>
  onToggle: (op: Operation) => void
  indent?: boolean
  mode: Mode
  editingId: string | null
  setEditingId: (id: string | null) => void
  windows: WindowCapacity[]
}) {
  const op = row.operation
  const place = op.placeId ? (placeById.get(op.placeId) ?? null) : null
  const type = deriveEnergyType(op, place)
  const isEditing = editingId === op.id
  const changedOnToday = row.source === 'цикл' && op.overrideKind !== 'нет'
  const factorBonus = placeFactorBonus(place)
  const sourceLabel = row.source === 'цикл' ? (row.cycleTitle ?? 'цикл') : row.goalTitle ? `цель · ${row.goalTitle}` : 'цель'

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
          className={`chk${row.source === 'цель' ? ' chk-goal' : ' chk-cycle'}`}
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
          {factorBonus.parts.map((p, i) => (
            <span className="chip warn" key={i}>{p.label} +{p.value}</span>
          ))}
          {changedOnToday && <span className="chip warn">изменено на сегодня</span>}
          {!row.available && (
            <span className="chip">
              {row.availableInMin !== null ? `доступно через ${formatWait(row.availableInMin)}` : 'недоступно'}
            </span>
          )}
          <span className={`chip${row.source === 'цикл' ? ' on' : ''}`}>{sourceLabel}</span>
          {op.durationMin !== null && <span>{op.durationMin} мин</span>}
          <span>{op.energyCost}</span>
          {mode === 'план' && (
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
      {isEditing && row.source === 'цикл' && (
        <InstanceEditForm op={op} onDone={() => setEditingId(null)} onRevert={changedOnToday ? revert : undefined} />
      )}
      {isEditing && row.source === 'цель' && (
        <GoalOpEditForm op={op} windows={windows} onDone={() => setEditingId(null)} />
      )}
    </div>
  )
}

function GoalOpEditForm({ op, windows, onDone }: { op: Operation; windows: WindowCapacity[]; onDone: () => void }) {
  const [window, setWindow] = useState<WindowCode | ''>(op.window ?? '')
  const [durationMin, setDurationMin] = useState(op.durationMin === null ? '' : String(op.durationMin))

  async function save(e: FormEvent) {
    e.preventDefault()
    await updateOperation(op.id, {
      window: window || null,
      durationMin: durationMin === '' ? null : Number(durationMin),
    })
    onDone()
  }

  return (
    <form
      onSubmit={save}
      style={{ padding: '8px 0 10px 20px', borderBottom: '1px solid var(--line)', display: 'flex', gap: 8, alignItems: 'flex-end' }}
    >
      <div>
        <label className="f-l">Окно</label>
        <select value={window} onChange={(e) => setWindow(e.target.value)}>
          <option value="">не выбрано</option>
          {windows.map((w) => (
            <option key={w.code} value={w.code}>{w.title}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="f-l">Сколько минут</label>
        <input type="number" min={0} value={durationMin} onChange={(e) => setDurationMin(e.target.value)} />
      </div>
      <button className="btn p" type="submit">Сохранить</button>
    </form>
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
