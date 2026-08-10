import { useLiveQuery } from 'dexie-react-hooks'
import { listOperationsByPlannedDate, updateOperation } from '../db/repo'
import { computeDayBudget, computeWindowCapacity } from '../db/computed'
import type { Operation } from '../db/schema'

const today = () => new Date().toISOString().slice(0, 10)

export function TodayPage() {
  const date = today()
  const ops = useLiveQuery(() => listOperationsByPlannedDate(date), [date])
  const budget = useLiveQuery(() => computeDayBudget(date), [date])
  const windows = useLiveQuery(() => computeWindowCapacity(date), [date])

  async function toggle(op: Operation) {
    const done = op.status === 'выполнена'
    await updateOperation(op.id, {
      status: done ? 'не_начата' : 'выполнена',
      doneAt: done ? null : date,
    })
  }

  const cells = budget ? Math.max(budget.budget, budget.planned) : 0

  return (
    <main className="main">
      <div className="top">
        <div>
          <div className="eyebrow">Уровень β · выполнение</div>
          <h1>Сегодня</h1>
          <div className="sub">{date}</div>
        </div>
        {budget && (
          <div style={{ textAlign: 'right' }}>
            <div className="mono" style={{ fontSize: 10, letterSpacing: '.11em', color: 'var(--dim-2)' }}>
              БЮДЖЕТ ЭНЕРГИИ
            </div>
            <div style={{ fontFamily: "'Golos Text'", fontSize: 24, fontWeight: 600, lineHeight: 1.1 }}>
              {budget.spent} <span style={{ color: 'var(--dim-2)', fontSize: 14 }}>/ {budget.budget}</span>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-h">
          <h3>Операции на сегодня</h3>
          <span className="mono" style={{ fontSize: 11, color: 'var(--dim-2)' }}>
            {ops?.length ?? 0} операций
          </span>
        </div>

        {ops && ops.length > 0 ? (
          ops.map((op) => (
            <div className="row" key={op.id}>
              <input
                type="checkbox"
                className="chk"
                checked={op.status === 'выполнена'}
                onChange={() => toggle(op)}
              />
              {op.title}
              <span className="r-end">
                <span className="chip">{op.kind}</span>
                <span>{op.energyCost}</span>
                {op.window && <span className="chip">{op.window}</span>}
                <span>{op.durationMin !== null ? `${op.durationMin} мин` : '? мин'}</span>
              </span>
            </div>
          ))
        ) : (
          <div className="empty">На сегодня ничего не запланировано</div>
        )}

        {budget && (
          <>
            <div className="fuel">
              {Array.from({ length: cells }, (_, i) => {
                const n = i + 1
                const cls = n > budget.budget ? 'o' : n <= budget.spent ? 'f' : ''
                return <span key={i} className={cls} />
              })}
            </div>
            <div className="bar-t">
              <span>
                израсходовано {budget.spent} · запланировано {budget.planned} · бюджет {budget.budget}
              </span>
              <span style={{ color: budget.over ? 'var(--bad)' : 'var(--dim-2)' }}>
                {budget.over ? 'превышение' : 'норма'}
              </span>
            </div>
          </>
        )}
      </div>

      <div className="card">
        <div className="card-h">
          <h3>Окна дня</h3>
        </div>
        {windows?.map((w) => {
          const overKnown = w.plannedKnownMin > w.totalMin
          const overPossible = !overKnown && w.plannedKnownMin + w.plannedUnknownMin > w.totalMin
          return (
            <div className="row" key={w.code}>
              {w.title}
              <span className="r-end">
                {w.blocked ? (
                  <span className="chip bad">занято</span>
                ) : (
                  <>
                    <span className="mono">
                      {w.plannedKnownMin} / {w.totalMin} мин
                    </span>
                    {w.unestimatedCount > 0 && (
                      <span className="chip warn">+{w.unestimatedCount} без оценки</span>
                    )}
                    {overKnown && <span className="chip bad">превышено</span>}
                    {overPossible && <span className="chip warn">возможно превышение</span>}
                  </>
                )}
              </span>
            </div>
          )
        })}
      </div>
    </main>
  )
}
