import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { updateOperation, ensureInstances } from '../db/repo'
import {
  computeDayBudget,
  computeWindowCapacity,
  describeBudgetRefusal,
  deriveEnergyType,
  listTodayOperations,
} from '../db/computed'
import type { TodayOperation } from '../db/computed'
import { db } from '../db/schema'
import type { Directive, EnergyType, Operation, Place, State } from '../db/schema'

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

function pluralDela(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'дело'
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return 'дела'
  return 'дел'
}

interface DirectiveGroup {
  directiveId: number
  title: string
  ops: TodayOperation[]
  totalMin: number
}

/** Операции цели не сворачиваются никогда, независимо от директивы (см. задача 3, п. 4.4). */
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
  return { individual, groups: [...groups.values()] }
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
                <OperationRow key={row.operation.id} row={row} placeById={placeById} onToggle={toggleDone} indent />
              ))}
            </div>
          )
        })}
        {individual.map((row) => (
          <OperationRow key={row.operation.id} row={row} placeById={placeById} onToggle={toggleDone} />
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
        {windows?.map((w) => (
          <div key={w.code}>
            <div className="win-h">
              {w.title}
              <span className="r-end mono" style={{ fontSize: 11 }}>
                {w.blocked ? (
                  <span className="chip bad">занято</span>
                ) : (
                  <>
                    {w.plannedKnownMin} / {w.totalMin} мин
                    {w.unestimatedCount > 0 && <span className="chip warn">+{w.unestimatedCount} без оценки</span>}
                    {w.plannedKnownMin > w.totalMin && <span className="chip bad">превышено</span>}
                  </>
                )}
              </span>
            </div>
            {renderRows(opsByWindow.get(w.code) ?? [], w.code)}
          </div>
        ))}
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
}: {
  row: TodayOperation
  placeById: Map<string, Place>
  onToggle: (op: Operation) => void
  indent?: boolean
}) {
  const op = row.operation
  const place = op.placeId ? (placeById.get(op.placeId) ?? null) : null
  const type = deriveEnergyType(op, place)
  return (
    <div className="row" style={indent ? { paddingLeft: 20 } : undefined}>
      <input
        type="checkbox"
        className="chk"
        checked={op.status === 'выполнена'}
        onChange={() => onToggle(op)}
      />
      {op.energyCost > 0 && <span className="e-dot" style={{ background: DOT_COLOR[type] }} />}
      {op.title}
      <span className="r-end">
        <span className={`chip${row.source === 'цикл' ? ' on' : ''}`}>{row.source}</span>
        {op.durationMin !== null && <span>{op.durationMin} мин</span>}
        <span>{op.energyCost}</span>
      </span>
    </div>
  )
}
