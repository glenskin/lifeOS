import { useState } from 'react'
import type { FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { ControlDateEntry, ControlDateKind, ControlDateOccurrence, Fund } from '../db/schema'
import {
  listControlDateEntries,
  createControlDateEntry,
  updateControlDateEntry,
  deleteControlDateEntry,
  listFunds,
  applyMonthlyFundAccrual,
  updateFinanceStartBalance,
} from '../db/repo'
import { computeGoalLedgerRows, getFinanceStartBalance } from '../db/computed'
import type { GoalLedgerRow } from '../db/computed'
import { localToday } from '../db/date'

/**
 * Шаг 2 (см. ЗАДАЧА_финансовый_прогноз_шаг2.md) — гроссбух, фонды и
 * стартовый баланс живут в Dexie, не в состоянии страницы (шаг 1).
 * Денежные потребности незавершённых чек-поинтов целей вычисляются на
 * лету через computeGoalLedgerRows и появляются здесь как отдельные,
 * нередактируемые строки — правка идёт через чек-поинт исходной цели.
 */

const MONTHS_NOMINATIVE = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
]

interface FundDef {
  code: Fund['code']
  note: string
}

/** Короткая пояснительная фраза при фонде — только оформление, не хранится (доля/имя берутся из реальной записи Fund). */
const FUND_NOTES: FundDef[] = [
  { code: 'С', note: 'создание α-активов' },
  { code: 'Т', note: 'цели директив' },
  { code: 'Р', note: 'непредвиденное' },
  { code: 'Б', note: '🩵 бирюзовая категория' },
]

function currentMonthStart(): string {
  const today = localToday()
  const [y, m] = today.split('-')
  return `${y}-${m}-01`
}

function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  date.setUTCDate(date.getUTCDate() + n)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

function addMonths(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1 + n, d))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

function formatDDMM(dateStr: string): string {
  const [, m, d] = dateStr.split('-')
  return `${d}.${m}`
}

function formatNumber(n: number): string {
  return Math.round(n).toLocaleString('ru-RU')
}

export function FinancePage() {
  const monthStart = currentMonthStart()
  const monthEnd = addDays(addMonths(monthStart, 1), -1)
  const monthIdx = Number(monthStart.split('-')[1]) - 1

  const startBalance = useLiveQuery(() => getFinanceStartBalance(), []) ?? 0
  const manualEntries = useLiveQuery(() => listControlDateEntries(), []) ?? []
  const funds = useLiveQuery(() => listFunds(), []) ?? []
  const goalLedger = useLiveQuery(() => computeGoalLedgerRows(), [])
  const goalRows = goalLedger?.rows ?? []
  const unpricedToBuyCount = goalLedger?.unpricedToBuyCount ?? 0

  const income =
    manualEntries.filter((e) => e.kind === 'доход').reduce((s, e) => s + e.amount, 0)
  const passives =
    manualEntries.filter((e) => e.kind === 'β-пассив').reduce((s, e) => s + e.amount, 0) +
    goalRows.reduce((s, r) => s + r.amount, 0)
  const profit = income - passives
  const finalBalance = startBalance + profit

  return (
    <main className="main">
      <div className="top">
        <div>
          <div className="eyebrow">Ресурсы · модуль финансового прогноза</div>
          <h1>Прогноз на {MONTHS_NOMINATIVE[monthIdx]}</h1>
          <div className="sub">Горизонт — месяц · точка отсчёта {formatDDMM(monthStart)} · пересчёт по событию</div>
        </div>
      </div>

      <div className="metrics" style={{ marginBottom: 16 }}>
        <div className="metric">
          <div className="k">Баланс на {formatDDMM(monthStart)}</div>
          <input
            type="number"
            value={startBalance}
            onChange={(e) => updateFinanceStartBalance(Number(e.target.value))}
            style={{
              width: '100%',
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              fontFamily: "'Golos Text', sans-serif",
              fontSize: 25,
              fontWeight: 600,
              marginTop: 5,
              padding: 0,
              letterSpacing: '-0.02em',
            }}
          />
          <div className="t">стартовая дата</div>
        </div>
        <div className="metric">
          <div className="k">Доходы</div>
          <div className="v" style={{ color: 'var(--ok)' }}>
            {formatNumber(income)}
          </div>
          <div className="t">{manualEntries.filter((e) => e.kind === 'доход').length} позиций</div>
        </div>
        <div className="metric">
          <div className="k">β-пассивы</div>
          <div className="v" style={{ color: 'var(--bad)' }}>
            {formatNumber(passives)}
          </div>
          <div className="t">
            {manualEntries.filter((e) => e.kind === 'β-пассив').length + goalRows.length} позиций
          </div>
        </div>
        <div className="metric">
          <div className="k">Прибыль</div>
          <div className="v" style={{ color: profit >= 0 ? 'var(--ok)' : 'var(--bad)' }}>
            {formatNumber(profit)}
          </div>
          <div className="t">доходы − пассивы</div>
        </div>
        <div className="metric">
          <div className="k">Итоговый баланс</div>
          <div className="v">{formatNumber(finalBalance)}</div>
          <div className="t">на {formatDDMM(monthEnd)}</div>
        </div>
      </div>

      <div className="grid g-side">
        <div className="stack">
          <LedgerCard
            manualEntries={manualEntries}
            goalRows={goalRows}
            unpricedToBuyCount={unpricedToBuyCount}
          />
          <FundsCard profit={profit} funds={funds} />
        </div>
        <div className="stack">
          <PeriodicityCard />
        </div>
      </div>
    </main>
  )
}

/* ────────────────────────────────────────────────────────────
   Гроссбух контрольных дат — вручную введённые строки редактируются,
   строки из ресурсов целей (source='goal') — только отображаются.
   ──────────────────────────────────────────────────────────── */

function manualPeriodLabel(e: ControlDateEntry): string {
  if (e.occurrence === 'Е') return e.date ? formatDDMM(e.date) : '—'
  if (!e.dateFrom || !e.dateTo) return '—'
  return `${formatDDMM(e.dateFrom)} — ${formatDDMM(e.dateTo)}`
}

interface DisplayRow {
  key: string
  period: string
  label: string
  kind: ControlDateKind
  occurrence: string
  amount: number
  source: 'manual' | 'goal'
  manualEntry?: ControlDateEntry
}

function LedgerCard({
  manualEntries,
  goalRows,
  unpricedToBuyCount,
}: {
  manualEntries: ControlDateEntry[]
  goalRows: GoalLedgerRow[]
  unpricedToBuyCount: number
}) {
  const [adding, setAdding] = useState<ControlDateKind | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const editingEntry = manualEntries.find((e) => e.id === editingId) ?? null

  const datedGoalRows = goalRows.filter((r) => r.date !== null)
  const undatedGoalRows = goalRows.filter((r) => r.date === null)

  const rows: DisplayRow[] = [
    ...manualEntries.map((e) => ({
      key: e.id,
      period: manualPeriodLabel(e),
      label: e.label,
      kind: e.kind,
      occurrence: e.occurrence,
      amount: e.amount,
      source: 'manual' as const,
      manualEntry: e,
    })),
    ...datedGoalRows.map((r) => ({
      key: r.id,
      period: formatDDMM(r.date as string),
      label: r.label,
      kind: 'β-пассив' as const,
      occurrence: 'Е',
      amount: r.amount,
      source: 'goal' as const,
    })),
  ]

  function startEdit(id: string) {
    setEditingId(id)
    setAdding(null)
  }

  function startAdd(kind: ControlDateKind) {
    setAdding(kind)
    setEditingId(null)
  }

  async function save(fields: Omit<ControlDateEntry, 'id'>) {
    if (editingEntry) await updateControlDateEntry(editingEntry.id, fields)
    else await createControlDateEntry(fields)
    setEditingId(null)
    setAdding(null)
  }

  return (
    <div className="card">
      <div className="card-h">
        <h3>Контрольные даты</h3>
        <span className="mono" style={{ fontSize: 11, color: 'var(--dim-2)' }}>
          Е — единовременный · П — продолжительный
        </span>
      </div>
      {rows.length > 0 ? (
        <table>
          <tbody>
            <tr>
              <th style={{ width: 96 }}>Дата / период</th>
              <th>Назначение</th>
              <th style={{ width: 96 }}>Тип</th>
              <th style={{ width: 34 }}>Е/П</th>
              <th style={{ width: 96 }}>Сумма</th>
              <th style={{ width: 130 }} />
            </tr>
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="mono" style={{ color: 'var(--dim)', fontSize: 12 }}>
                  {r.period}
                </td>
                <td>{r.label}</td>
                <td>
                  <span className={`chip${r.kind === 'доход' ? ' ok' : ' warn'}`}>{r.kind}</span>
                </td>
                <td className="mono">{r.occurrence}</td>
                <td className="num" style={{ color: r.kind === 'доход' ? 'var(--ok)' : 'var(--bad)' }}>
                  {r.kind === 'доход' ? '+' : '−'}
                  {formatNumber(r.amount)}
                </td>
                <td>
                  {r.source === 'manual' ? (
                    <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '2px 8px', fontSize: 11 }}
                        onClick={() => startEdit(r.key)}
                      >
                        править
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '2px 8px', fontSize: 11 }}
                        onClick={() => deleteControlDateEntry(r.key)}
                      >
                        убрать
                      </button>
                    </div>
                  ) : (
                    <div style={{ textAlign: 'right' }}>
                      <span className="chip">из цели</span>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="empty">Контрольных дат пока нет</div>
      )}

      {undatedGoalRows.length > 0 && (
        <>
          <div className="divider" />
          <div className="f-l" style={{ marginBottom: 4 }}>
            Без даты — у чек-поинта ещё нет плана
          </div>
          {undatedGoalRows.map((r) => (
            <div className="row" key={r.id}>
              {r.label}
              <span className="r-end">
                <span className="chip">из цели</span>
                <span className="mono" style={{ color: 'var(--bad)' }}>
                  −{formatNumber(r.amount)}
                </span>
              </span>
            </div>
          ))}
        </>
      )}

      {unpricedToBuyCount > 0 && (
        <div className="hint" style={{ borderLeftColor: 'var(--warn)' }}>
          +{unpricedToBuyCount} к покупке для целей — цена не оценена, не учтено в сумме выше.
        </div>
      )}

      {editingEntry ? (
        <LedgerForm kind={editingEntry.kind} initial={editingEntry} onSave={save} onCancel={() => setEditingId(null)} />
      ) : adding === null ? (
        <div style={{ display: 'flex', gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={() => startAdd('доход')}>
            + доход
          </button>
          <button type="button" className="btn" onClick={() => startAdd('β-пассив')}>
            + β-пассив
          </button>
        </div>
      ) : (
        <LedgerForm kind={adding} initial={null} onSave={save} onCancel={() => setAdding(null)} />
      )}

      <div className="hint">
        Распределённые затраты — питание, проезд — отражаются либо общей суммой в период, либо заранее на дату (форма из
        прототипа от 03.02.2017, не менять). Строки «из цели» — денежные потребности незавершённых чек-поинтов, правка
        через карточку цели, не здесь.
      </div>
    </div>
  )
}

function LedgerForm({
  kind,
  initial,
  onSave,
  onCancel,
}: {
  kind: ControlDateKind
  initial: ControlDateEntry | null
  onSave: (fields: Omit<ControlDateEntry, 'id'>) => void
  onCancel: () => void
}) {
  const [label, setLabel] = useState(initial?.label ?? '')
  const [occurrence, setOccurrence] = useState<ControlDateOccurrence>(initial?.occurrence ?? 'Е')
  const [date, setDate] = useState(initial?.date ?? localToday())
  const [dateFrom, setDateFrom] = useState(initial?.dateFrom ?? localToday())
  const [dateTo, setDateTo] = useState(initial?.dateTo ?? localToday())
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '')

  function submit(e: FormEvent) {
    e.preventDefault()
    const n = Number(amount)
    if (!label.trim() || !n || n <= 0) return
    onSave({
      label: label.trim(),
      kind,
      occurrence,
      date: occurrence === 'Е' ? date : null,
      dateFrom: occurrence === 'П' ? dateFrom : null,
      dateTo: occurrence === 'П' ? dateTo : null,
      amount: n,
    })
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 12, maxWidth: 480 }}>
      <div className="field">
        <label className="f-l">Назначение</label>
        <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Аренда, зарплата, ипотека…" />
      </div>
      <div className="field">
        <span className="f-l">Е/П</span>
        <div style={{ display: 'flex', gap: 6 }}>
          {(['Е', 'П'] as const).map((o) => (
            <button key={o} type="button" className={`btn${occurrence === o ? ' p' : ''}`} onClick={() => setOccurrence(o)}>
              {o === 'Е' ? 'единовременный' : 'продолжительный'}
            </button>
          ))}
        </div>
      </div>
      {occurrence === 'Е' ? (
        <div className="field">
          <label className="f-l">Дата</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      ) : (
        <div className="field-row">
          <div>
            <label className="f-l">С</label>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </div>
          <div>
            <label className="f-l">По</label>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
        </div>
      )}
      <div className="field">
        <label className="f-l">Сумма</label>
        <input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button className="btn p" type="submit" disabled={!label.trim() || !amount}>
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
   Распределение прибыли по фондам — доли фиксированы, накопление
   реальное (Fund.balance), пополняется по кнопке «Полный пересчёт».
   ──────────────────────────────────────────────────────────── */

function FundsCard({ profit, funds }: { profit: number; funds: Fund[] }) {
  const [justRecalculated, setJustRecalculated] = useState(false)

  async function recalc() {
    await applyMonthlyFundAccrual(profit)
    setJustRecalculated(true)
    setTimeout(() => setJustRecalculated(false), 2000)
  }

  return (
    <div className="card">
      <div className="card-h">
        <h3>Распределение прибыли по фондам</h3>
        <span className="mono" style={{ fontSize: 11, color: 'var(--dim-2)' }}>
          {formatNumber(profit)} к распределению
        </span>
      </div>
      {funds.length > 0 ? (
        <table>
          <tbody>
            <tr>
              <th>Фонд</th>
              <th style={{ width: 60 }}>Доля</th>
              <th style={{ width: 100 }}>Сумма</th>
              <th style={{ width: 110 }}>Накоплено</th>
            </tr>
            {funds.map((f) => (
              <tr key={f.id}>
                <td>
                  <span className="mono" style={{ color: 'var(--brass)' }}>
                    {f.code}
                  </span>{' '}
                  {f.name}
                  <div style={{ fontSize: 12, color: 'var(--dim)', marginTop: 2 }}>
                    {FUND_NOTES.find((n) => n.code === f.code)?.note ?? ''}
                  </div>
                </td>
                <td className="mono">{f.sharePct}%</td>
                <td className="num">{formatNumber((profit * f.sharePct) / 100)}</td>
                <td className="num">{formatNumber(f.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="empty">Фонды не засеяны</div>
      )}
      <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
        <button type="button" className="btn p" onClick={recalc}>
          Полный пересчёт
        </button>
        {justRecalculated && (
          <span className="mono" style={{ fontSize: 11, color: 'var(--ok)' }}>
            накопление обновлено
          </span>
        )}
      </div>
      <div className="hint">
        Доли фиксированы (см. Фонды.md) — меняются владельцем системы отдельно, не в этом экране. Отчисление считается от
        прибыли месяца, не от валового дохода. «Полный пересчёт» прибавляет текущую долю прибыли к накопленному — жать
        раз в месяц, при полном пересчёте, повторное нажатие прибавит ещё раз.
      </div>
    </div>
  )
}

/* ────────────────────────────────────────────────────────────
   Периодичность — только справка, без реального триггера
   ──────────────────────────────────────────────────────────── */

function PeriodicityCard() {
  return (
    <div className="card">
      <div className="card-h">
        <h3>Периодичность</h3>
      </div>
      <div className="row">
        1-е число
        <span className="r-end">
          <span className="chip on">полный прогноз</span>
        </span>
      </div>
      <div className="row">
        Воскресенье
        <span className="r-end">факт баланса, одно число</span>
      </div>
      <div className="row">
        По событию
        <span className="r-end">внеочередной пересчёт</span>
      </div>
      <div className="hint">
        Ежедневный прогноз не ведётся: расход внимания не окупается точностью. Здесь — только справка о сроках; реального
        триггера по дню недели или по Ω-/α-событию в этом заходе нет (событий в коде ещё нет вовсе).
      </div>
    </div>
  )
}
