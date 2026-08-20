import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  updateOperation,
  ensureInstances,
  ensureDayForDate,
  overrideInstanceOp,
  overrideInstanceFields,
  listUnplannedGoalOperations,
  createOperation,
} from '../db/repo'
import {
  computeDayBudget,
  computeWindowCapacity,
  describeBudgetRefusal,
  describeBudgetOverflow,
  deriveEnergyType,
  listTodayOperations,
  operationTotalCost,
  placeFactorBonus,
  systemToday,
  checkPlanCapacity,
} from '../db/computed'
import type { TodayOperation, WindowCapacity } from '../db/computed'
import { db } from '../db/schema'
import type { EnergyCost, EnergyType, Operation, Place, State, WindowCode } from '../db/schema'
import { localToday } from '../db/date'
import { QuickDateField } from './QuickDateField'
import { addDays } from './dateUtils'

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

interface RollupGroup {
  key: string
  title: string
  ops: TodayOperation[]
  totalMin: number
  totalCost: number
}

/**
 * Операции цели не сворачиваются никогда (см. задача 3, п. 4.4). Свёртка
 * группируется по (директива, окно), не по циклу (задача 7, часть 3):
 * шесть бытовых циклов одной директивы в одном окне дают одну строку —
 * иначе шесть свёрнутых строк были бы хуже развёрнутого списка. Окно —
 * часть ключа намеренно: одноимённый цикл в разных окнах (наём тремя
 * кусками по утру/дню/вечеру) даёт по строке на каждое окно, не одну на
 * весь день — куски лежат в разное время суток, склеивать их через день
 * целиком было бы нечестно ровно в том смысле, в каком запрещена
 * операция, пересекающая границы окон. Группа из одной операции не
 * сворачивает — выводится обычной строкой (см. задача 4, п. 2.4).
 */
function groupByRollup(rows: TodayOperation[], placeById: Map<string, Place>) {
  const individual: TodayOperation[] = []
  const groups = new Map<string, RollupGroup>()
  for (const row of rows) {
    if (row.source === 'цикл' && row.cycleCollapseOnToday && row.cycleDirectiveId !== null) {
      const key = `${row.cycleDirectiveId}:${row.operation.window ?? ''}`
      const g = groups.get(key) ?? { key, title: row.cycleDirectiveName ?? '', ops: [], totalMin: 0, totalCost: 0 }
      g.ops.push(row)
      g.totalMin += row.operation.durationMin ?? 0
      const place = row.operation.placeId ? (placeById.get(row.operation.placeId) ?? null) : null
      g.totalCost += operationTotalCost(row.operation, place)
      groups.set(key, g)
    } else {
      individual.push(row)
    }
  }
  const realGroups: RollupGroup[] = []
  for (const g of groups.values()) {
    if (g.ops.length === 1) individual.push(g.ops[0])
    else realGroups.push(g)
  }
  return { individual, groups: realGroups }
}

export function TodayPage() {
  // localToday() как мгновенное значение первого рендера, systemToday()
  // подменяет его, как только резолвится (задача 7, п. 1.6) — совпадают
  // почти всегда, расходятся только в те несколько часов после полуночи
  // и до начала окна «Утро», когда день системы ещё вчерашний.
  const systemDate = useLiveQuery(() => systemToday(), [])
  const date = systemDate ?? localToday()
  const [mode, setMode] = useState<Mode>('выполнение')

  // Экземпляры циклов создаются лениво, при заходе на «Сегодня» —
  // повторный вызов на ту же дату безопасен (см. Циклы.md). День должен
  // существовать раньше экземпляров: ensureInstances читает day.profile,
  // а профиль по умолчанию для ещё не открытого дня берётся из календаря
  // недели, не хардкода (задача 9, п. 2.4).
  useEffect(() => {
    void ensureDayForDate(date).then(() => ensureInstances(date))
  }, [date])

  const day = useLiveQuery(() => db.days.get(date), [date])
  const budget = useLiveQuery(() => computeDayBudget(date), [date])
  const refusal = useLiveQuery(() => describeBudgetRefusal(date), [date, budget])
  // Переполнение проверяется отдельно от отказа (задача 9, часть 4):
  // сменившееся состояние может оставить уже запланированное дороже
  // бюджета, а не просто «впритык» — это не то же самое, что «свободно
  // 0», и требует другой формулировки (см. describeBudgetOverflow).
  // Реагирует на смену состояния без отдельного обработчика — она сама
  // на useLiveQuery, которая перезапускается при любой записи в Dexie.
  const overflow = useLiveQuery(() => describeBudgetOverflow(date), [date, budget])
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
    // День мог ещё не существовать (см. эффект выше) — создаётся с
    // профилем по календарю недели, не хардкодом «буднидома»
    // (задача 9, п. 2.4).
    await ensureDayForDate(date)
    await db.days.update(date, { state })
  }

  const orderedBudget = budget && TYPE_ORDER.map((t) => budget.find((b) => b.type === t)!)
  const opsByWindow = new Map<string, TodayOperation[]>()
  for (const row of todayOps ?? []) {
    const key = row.operation.window ?? ''
    opsByWindow.set(key, [...(opsByWindow.get(key) ?? []), row])
  }
  const anytime = opsByWindow.get('') ?? []
  const visibleWindows = windows ?? []

  function renderRows(rows: TodayOperation[], sectionKey: string) {
    const { individual, groups } = groupByRollup(rows, placeById)
    return (
      <>
        {groups.map((g) => {
          const key = `${sectionKey}:${g.key}`
          const isOpen = expanded.has(key)
          return (
            <div key={key}>
              <div className="row collapse-row" onClick={() => toggle(key)}>
                {g.title} · {g.ops.length} {pluralDela(g.ops.length)} · {g.totalMin} мин · {g.totalCost}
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
              <span className={`free mono${t.planned.free === 0 && t.total > 0 ? ' zero' : ''}`}>
                запланировано {t.planned.free} из {t.total}
              </span>
            </div>
            <div className="tseg">
              {t.planned.byCycles > 0 && <span className="cy" style={{ flexGrow: t.planned.byCycles }} />}
              {t.planned.byGoals > 0 && <span className="gl" style={{ flexGrow: t.planned.byGoals }} />}
              <span className="fr" style={{ flexGrow: Math.max(t.planned.free, 0.0001) }} />
            </div>
            {/* Обе величины видны одновременно (задача 7, часть 5): в субботу
                утром пять бытовых дел ещё не отмечены — если бы полоса
                считала только сделанное, бюджет выглядел бы свободнее, чем
                есть, и поверх запланировалось бы лишнее. */}
            <div className="r-sub mono" style={{ marginTop: 2 }}>
              выполнено {t.total - t.actual.free} из {t.total}
            </div>
          </div>
        ))}

        {/* Переполнение приоритетнее «занят циклом» (задача 9, п. 4.2/4.3):
            обе строки описывают исчерпанный тип, но переполнение — более
            конкретный и более срочный случай. Серым, не красным (--bad) —
            переполнение случается по жизни (смена состояния), а не по вине. */}
        {overflow ? (
          <div className="hint">
            Запланировано больше, чем есть: {overflow.type} {overflow.plannedTotal} из {overflow.total}.
            {overflow.suggestedTitle && ` Перенести «${overflow.suggestedTitle}»?`}
          </div>
        ) : (
          refusal && <div className="hint">{refusal}</div>
        )}
      </div>

      {anytime.length > 0 && (
        <div className="card">
          <div className="win-h">В любое время</div>
          {renderRows(anytime, 'любое')}
        </div>
      )}

      <div className="card">
        {visibleWindows.map((w) => {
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

      {mode === 'план' && (
        <>
          <AddOperationPicker date={date} windows={windows ?? []} />
          <OneOffOperationForm date={date} windows={windows ?? []} places={places ?? []} />
        </>
      )}
    </main>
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

/**
 * Разовая операция (задача 9, часть 3) — форма проще, чем у операции
 * цели: без чек-поинта, без результата, без фазы. Владелец — зона
 * (четвёртый владелец Operation, см. schema.ts#assertSingleOwner).
 * Ведёт себя как обычная операция: занимает окно, тратит бюджет,
 * отмечается (см. §3.4) — createOperation уже проверяет вместимость
 * дня сама, отдельной проверки здесь не нужно.
 */
function OneOffOperationForm({
  date,
  windows,
  places,
}: {
  date: string
  windows: WindowCapacity[]
  places: Place[]
}) {
  const zones = useLiveQuery(() => db.zones.toArray(), [])
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [zoneId, setZoneId] = useState('')
  const [plannedFor, setPlannedFor] = useState(date)
  const [windowCode, setWindowCode] = useState<WindowCode | ''>('')
  const [durationMin, setDurationMin] = useState('')
  const [cost, setCost] = useState<EnergyCost>(2)
  const [placeId, setPlaceId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)

  if (!open) {
    return (
      <div className="card">
        <button type="button" className="btn" onClick={() => setOpen(true)}>
          + разовая операция
        </button>
      </div>
    )
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || !zoneId) return
    setError(null)
    setWarning(null)

    const placeVal = placeId || null
    const windowVal = windowCode || null
    const durationVal = durationMin ? Number(durationMin) : null

    try {
      let warn: string | undefined
      if (windowVal) {
        const check = await checkPlanCapacity(
          { energyCost: cost, durationMin: durationVal, kind: 'действие', effort: false, placeId: placeVal, cycleDayId: null },
          plannedFor,
          windowVal,
        )
        warn = check.warning
      }
      await createOperation({
        checkpointId: null,
        cycleDayId: null,
        procStepId: null,
        zoneId,
        placeId: placeVal,
        contactId: null,
        code: title.trim().slice(0, 2).toUpperCase(),
        title: title.trim(),
        kind: 'действие',
        status: 'не_начата',
        energyCost: cost,
        precision: false,
        effort: false,
        microVersion: null,
        afterId: null,
        notBeforeMin: null,
        templateOpId: null,
        overrideKind: 'нет',
        instanceNote: null,
        energyTypeOverride: null,
        tags: [],
        plannedFor,
        doneAt: null,
        doneAtTs: null,
        window: windowVal,
        durationMin: durationVal,
        durationActualMin: null,
      })
      setTitle('')
      setZoneId('')
      setDurationMin('')
      setPlaceId('')
      setWindowCode('')
      setCost(2)
      setWarning(warn ?? null)
      setOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="card">
      <div className="card-h">
        <h3>Разовая операция</h3>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          свернуть
        </button>
      </div>
      <form onSubmit={submit} style={{ maxWidth: 480 }}>
        <div className="field">
          <label className="f-l" htmlFor="oo-title">Название</label>
          <input id="oo-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label className="f-l" htmlFor="oo-zone">Зона</label>
          <select id="oo-zone" value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            <option value="">выбрать</option>
            {(zones ?? []).map((z) => (
              <option key={z.id} value={z.id}>{z.name}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <span className="f-l">Дата</span>
          <QuickDateField
            value={plannedFor}
            onChange={setPlannedFor}
            options={[
              { label: 'сегодня', value: date },
              { label: 'завтра', value: addDays(date, 1) },
              { label: '+3 дня', value: addDays(date, 3) },
            ]}
          />
        </div>
        <div className="field-row">
          <div>
            <label className="f-l" htmlFor="oo-window">Окно</label>
            <select
              id="oo-window"
              value={windowCode}
              onChange={(e) => setWindowCode(e.target.value as WindowCode | '')}
            >
              <option value="">в любое время</option>
              {windows.map((w) => (
                <option key={w.code} value={w.code}>{w.title}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="f-l" htmlFor="oo-duration">Сколько минут</label>
            <input
              id="oo-duration"
              type="number"
              min={1}
              value={durationMin}
              onChange={(e) => setDurationMin(e.target.value)}
            />
          </div>
        </div>
        <div className="field">
          <span className="f-l">Сколько сил</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
          <label className="f-l" htmlFor="oo-place">Место</label>
          <select id="oo-place" value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
            <option value="">не выбрано</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        <button className="btn p" type="submit" disabled={!title.trim() || !zoneId}>
          Добавить операцию
        </button>
      </form>
      {error && (
        <div className="hint" style={{ borderLeftColor: 'var(--bad)' }}>
          {error}
        </div>
      )}
      {warning && (
        <div className="hint" style={{ borderLeftColor: 'var(--warn)' }}>
          {warning}
        </div>
      )}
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
  const [durationActualMin, setDurationActualMin] = useState(
    op.durationActualMin === null ? '' : String(op.durationActualMin),
  )

  async function save(e: FormEvent) {
    e.preventDefault()
    await updateOperation(op.id, {
      window: window || null,
      durationMin: durationMin === '' ? null : Number(durationMin),
      durationActualMin: durationActualMin === '' ? null : Number(durationActualMin),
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
      <div>
        <label className="f-l">Сколько заняло по факту</label>
        <input
          type="number"
          min={0}
          value={durationActualMin}
          onChange={(e) => setDurationActualMin(e.target.value)}
        />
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
  const [title, setTitle] = useState(op.title)
  const [durationMin, setDurationMin] = useState(op.durationMin === null ? '' : String(op.durationMin))
  const [durationActualMin, setDurationActualMin] = useState(
    op.durationActualMin === null ? '' : String(op.durationActualMin),
  )
  const [cost, setCost] = useState<EnergyCost>(op.energyCost)
  const [effort, setEffort] = useState(op.effort)
  const [note, setNote] = useState(op.instanceNote ?? '')

  /**
   * Название редактируется в режиме «план» отдельно от остальных полей
   * (задача 7, часть 4) — сохраняется на blur, тем же принципом, что
   * заголовок операции шаблона на RhythmsPage. 'замена' — операция
   * экземпляра, шаблон (CycleOp) не трогает.
   */
  async function saveTitle() {
    if (!op.cycleDayId || title.trim() === '' || title === op.title) return
    await overrideInstanceOp(op.cycleDayId, op.id, 'замена', title.trim())
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!op.cycleDayId) return
    await overrideInstanceFields(op.cycleDayId, op.id, {
      durationMin: durationMin === '' ? null : Number(durationMin),
      energyCost: cost,
      effort,
      instanceNote: note.trim() || null,
    })
    // Факт — не перегрузка шаблона, отдельная запись без overrideKind
    // (см. задача 7, п. 6.2): иначе трижды заполненный факт ошибочно
    // засчитался бы в streak «перегрузки» и предложил бы менять шаблон.
    await updateOperation(op.id, {
      durationActualMin: durationActualMin === '' ? null : Number(durationActualMin),
    })
    onDone()
  }

  return (
    <form
      onSubmit={save}
      style={{ padding: '8px 0 10px 20px', borderBottom: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      <div>
        <label className="f-l">Название на сегодня</label>
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} />
      </div>
      <div className="field-row">
        <div>
          <label className="f-l">Сколько минут</label>
          <input type="number" min={0} value={durationMin} onChange={(e) => setDurationMin(e.target.value)} />
        </div>
        <div>
          <label className="f-l">Сколько заняло по факту</label>
          <input
            type="number"
            min={0}
            value={durationActualMin}
            onChange={(e) => setDurationActualMin(e.target.value)}
          />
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
