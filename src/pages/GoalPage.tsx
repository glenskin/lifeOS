import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import type { Influence, OperationKind, EnergyCost, EnergyType, WindowCode } from '../db/schema'
import {
  createGoal,
  getGoal,
  listGoals,
  createCheckpoint,
  listCheckpointsByGoal,
  createOperation,
  listOperationsByCheckpoint,
} from '../db/repo'
import { checkPlanCapacity, cascadeFallsThrough, deriveEnergyType } from '../db/computed'
import { localToday as today } from '../db/date'

const INFLUENCES: Influence[] = ['улучшение', 'поддержание', 'предотвращение']
const KINDS: OperationKind[] = ['действие', 'контакт', 'ожидание']
/**
 * Слова, не цифры (см. задача 3, п. 5.3): голая цифра без подписи не
 * объясняет разницу между 2 и 3. В базе остаётся число, в интерфейсе
 * числа не показываются. Порядок — как в спецификации.
 */
const COST_LABELS: { cost: EnergyCost; label: string }[] = [
  { cost: 1, label: 'легко' },
  { cost: 2, label: 'обычно' },
  { cost: 3, label: 'тяжело' },
  { cost: 0, label: 'ноль' },
]
const ENERGY_TYPES: EnergyType[] = ['умственный', 'физический', 'социальный']

/** Чистая арифметика по UTC-компонентам даты — без чтения локального часового пояса (см. п. 0.1). */
function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  date.setUTCDate(date.getUTCDate() + n)
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${mm}-${dd}`
}

export function GoalPage() {
  const { id } = useParams()
  return id ? <GoalDetail id={id} /> : <GoalListAndCreate />
}

function GoalListAndCreate() {
  const navigate = useNavigate()
  const goals = useLiveQuery(() => listGoals(), [])
  const directives = useLiveQuery(() => db.directives.toArray(), [])

  const [title, setTitle] = useState('')
  const [directiveId, setDirectiveId] = useState<number | ''>('')
  const [influence, setInfluence] = useState<Influence>('улучшение')
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || directiveId === '') return
    setError(null)
    try {
      const id = await createGoal({
        directiveId,
        title: title.trim(),
        essence: '',
        status: 'планируется',
        phase: 'разведка',
        influence,
        horizon: null,
        startDeadline: null,
        reconStopRule: null,
        killCriteria: null,
        createdAt: today(),
        closedAt: null,
        closeReason: null,
      })
      navigate(`/goal/${id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <main className="main">
      <div className="top">
        <div>
          <div className="eyebrow">Уровень α · цель</div>
          <h1>Цели</h1>
        </div>
      </div>

      <div className="card">
        <div className="card-h">
          <h3>Существующие</h3>
        </div>
        {goals && goals.length > 0 ? (
          goals.map((g) => (
            <div className="row" key={g.id}>
              <Link to={`/goal/${g.id}`} style={{ borderBottom: '1px solid var(--line)' }}>
                {g.title}
              </Link>
              <span className="r-end">
                <span className="chip">{g.status}</span>
              </span>
            </div>
          ))
        ) : (
          <div className="empty">Целей пока нет</div>
        )}
      </div>

      <div className="card">
        <div className="card-h">
          <h3>Новая цель</h3>
        </div>
        <form onSubmit={submit}>
          <div className="field">
            <label className="f-l" htmlFor="g-title">
              Название
            </label>
            <input id="g-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="field-row">
            <div>
              <label className="f-l" htmlFor="g-directive">
                Директива
              </label>
              <select
                id="g-directive"
                value={directiveId}
                onChange={(e) => setDirectiveId(Number(e.target.value))}
              >
                <option value="" disabled>
                  Выбрать
                </option>
                {directives?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="f-l" htmlFor="g-influence">
                Влияние
              </label>
              <select
                id="g-influence"
                value={influence}
                onChange={(e) => setInfluence(e.target.value as Influence)}
              >
                {INFLUENCES.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {error && (
            <div className="hint" style={{ borderLeftColor: 'var(--bad)' }}>
              {error}
            </div>
          )}
          <button className="btn p" type="submit">
            Создать
          </button>
        </form>
      </div>
    </main>
  )
}

function GoalDetail({ id }: { id: string }) {
  const goal = useLiveQuery(() => getGoal(id), [id])
  const directiveId = goal?.directiveId
  const directive = useLiveQuery(
    () => (directiveId ? db.directives.get(directiveId) : undefined),
    [directiveId],
  )

  if (!goal) {
    return (
      <main className="main">
        <div className="empty">Загрузка…</div>
      </main>
    )
  }

  return (
    <main className="main">
      <div className="top">
        <div>
          <div className="eyebrow">Уровень α · цель</div>
          <h1>{goal.title}</h1>
          <div className="sub">{directive?.name ?? '…'}</div>
          <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            <span className="chip on">{goal.influence}</span>
          </div>
        </div>
      </div>

      <CheckpointsCard goalId={id} />
    </main>
  )
}

function CheckpointsCard({ goalId }: { goalId: string }) {
  const checkpoints = useLiveQuery(() => listCheckpointsByGoal(goalId), [goalId])
  const [title, setTitle] = useState('')
  const [plannedAt, setPlannedAt] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    await createCheckpoint({
      goalId,
      idx: checkpoints?.length ?? 0,
      title: title.trim(),
      plannedAt: plannedAt || null,
      actualAt: null,
      replicantOf: null,
    })
    setTitle('')
    setPlannedAt('')
  }

  return (
    <div className="card">
      <div className="card-h">
        <h3>Чек-поинты</h3>
      </div>

      {checkpoints && checkpoints.length > 0 ? (
        checkpoints.map((cp) => (
          <div key={cp.id}>
            <div className="row">
              <span className="mono" style={{ color: 'var(--dim-2)', fontSize: 11 }}>
                {cp.idx + 1}
              </span>
              {cp.title}
              <span className="r-end">{cp.plannedAt && <span className="mono">{cp.plannedAt}</span>}</span>
            </div>
            <OperationsBlock checkpointId={cp.id} />
          </div>
        ))
      ) : (
        <div className="empty">Чек-поинтов пока нет</div>
      )}

      <form onSubmit={submit} style={{ marginTop: 12 }}>
        <div className="field-row">
          <div>
            <label className="f-l" htmlFor="cp-title">
              Результат
            </label>
            <input id="cp-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="f-l" htmlFor="cp-planned">
              План
            </label>
            <input
              id="cp-planned"
              type="date"
              value={plannedAt}
              onChange={(e) => setPlannedAt(e.target.value)}
            />
          </div>
        </div>
        <button className="btn" type="submit">
          Добавить чек-поинт
        </button>
      </form>
    </div>
  )
}

function OperationsBlock({ checkpointId }: { checkpointId: string }) {
  const ops = useLiveQuery(() => listOperationsByCheckpoint(checkpointId), [checkpointId])
  const windows = useLiveQuery(() => db.windows.orderBy('idx').toArray(), [])
  const places = useLiveQuery(() => db.places.toArray(), [])
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<OperationKind>('действие')
  const [cost, setCost] = useState<EnergyCost>(2)
  const [energyTypeOverride, setEnergyTypeOverride] = useState<EnergyType>('умственный')
  const [plannedFor, setPlannedFor] = useState('')
  const [windowCode, setWindowCode] = useState<WindowCode | ''>('')
  const [placeId, setPlaceId] = useState('')
  const [durationMin, setDurationMin] = useState('')
  const [precision, setPrecision] = useState(false)
  const [effort, setEffort] = useState(false)
  const [afterId, setAfterId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)

  // Без выбора места бейджи модификатора (в т.ч. дороги) не появлялись
  // ни разу — сенсорный больше не тип, а надбавка от factors места
  // (см. Энергия.md#СЕНСОРНАЯ_НАГРУЗКА, задача 6, часть 3.2).
  const place = places?.find((p) => p.id === placeId) ?? null

  // Каскад упадёт в дефолтное «умственный» — спрашиваем явно, пока
  // стоимость не ноль (см. задача 4, п. 4.1).
  const asksType = cascadeFallsThrough({ kind, effort }, place) && cost !== 0
  const resultingType = deriveEnergyType(
    { kind, effort, energyTypeOverride: asksType ? energyTypeOverride : null },
    place,
  )

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    setError(null)
    setWarning(null)

    const plannedVal = plannedFor || null
    const windowVal = windowCode || null
    const durationVal = durationMin ? Number(durationMin) : null
    const afterVal = afterId || null

    // Зависимость задана — дата раньше предшественницы запрещена
    // (см. задача 4, п. 5.3). Не задана — сравниваем с последней
    // операцией в списке выше и только предупреждаем.
    if (afterVal && plannedVal) {
      const predecessor = ops?.find((o) => o.id === afterVal)
      if (predecessor?.plannedFor && plannedVal < predecessor.plannedFor) {
        setError(`Дата раньше, чем у «${predecessor.title}» (${predecessor.plannedFor}) — после неё нельзя`)
        return
      }
    } else if (plannedVal && ops && ops.length > 0) {
      const previous = ops[ops.length - 1]
      if (previous.plannedFor && plannedVal < previous.plannedFor) {
        setWarning(`Дата раньше, чем у предыдущей операции в списке — «${previous.title}» (${previous.plannedFor})`)
      }
    }

    try {
      const placeVal = placeId || null
      let warn: string | undefined
      if (plannedVal && windowVal) {
        const check = await checkPlanCapacity(
          { energyCost: cost, durationMin: durationVal, kind, effort, placeId: placeVal, cycleDayId: null },
          plannedVal,
          windowVal,
        )
        warn = check.warning
      }
      await createOperation({
        checkpointId,
        cycleDayId: null,
        procStepId: null,
        placeId: placeVal,
        contactId: null,
        code: title.trim().slice(0, 2).toUpperCase(),
        title: title.trim(),
        kind,
        status: 'не_начата',
        energyCost: cost,
        precision,
        effort,
        microVersion: null,
        afterId: afterVal,
        notBeforeMin: null,
        templateOpId: null,
        overrideKind: 'нет',
        instanceNote: null,
        energyTypeOverride: asksType ? energyTypeOverride : null,
        tags: [],
        plannedFor: plannedVal,
        doneAt: null,
        doneAtTs: null,
        window: windowVal,
        durationMin: durationVal,
        durationActualMin: null,
      })
      setTitle('')
      setPlannedFor('')
      setWindowCode('')
      setPlaceId('')
      setDurationMin('')
      setPrecision(false)
      setEffort(false)
      setAfterId('')
      setWarning(warn ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div style={{ paddingLeft: 26, borderLeft: '1px solid var(--line)', margin: '4px 0 12px 6px' }}>
      {ops && ops.length > 0 ? (
        ops.map((op) => (
          <div className="row" key={op.id} style={{ padding: '4px 0' }}>
            {op.title}
            <span className="r-end">
              <span className="chip">{op.kind}</span>
              <span>{op.energyCost}</span>
              {op.precision && <span className="chip">прецизионная</span>}
              {op.effort && <span className="chip">усилие</span>}
              {op.window && <span className="chip">{op.window}</span>}
              {op.placeId && <span className="chip">{places?.find((p) => p.id === op.placeId)?.name ?? op.placeId}</span>}
              {op.durationMin !== null && <span>{op.durationMin} мин</span>}
              {op.plannedFor && <span className="chip on">{op.plannedFor}</span>}
            </span>
          </div>
        ))
      ) : (
        <div className="empty" style={{ padding: '6px 0' }}>
          Операций нет
        </div>
      )}

      <form onSubmit={submit} style={{ marginTop: 10, maxWidth: 560 }}>
        <div className="field">
          <label className="f-l" htmlFor={`op-title-${checkpointId}`}>
            Название
          </label>
          <input
            id={`op-title-${checkpointId}`}
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="field-row">
          <div>
            <label className="f-l" htmlFor={`op-kind-${checkpointId}`}>
              Вид
            </label>
            <select
              id={`op-kind-${checkpointId}`}
              value={kind}
              onChange={(e) => setKind(e.target.value as OperationKind)}
            >
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="f-l" htmlFor={`op-after-${checkpointId}`}>
              После операции
            </label>
            <select
              id={`op-after-${checkpointId}`}
              value={afterId}
              onChange={(e) => setAfterId(e.target.value)}
            >
              <option value="">не задана</option>
              {ops?.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <span className="f-l">Дата</span>
          <div style={{ display: 'flex', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={() => setPlannedFor(today())}>
              сегодня
            </button>
            <button type="button" className="btn" onClick={() => setPlannedFor(addDays(today(), 1))}>
              завтра
            </button>
            <button type="button" className="btn" onClick={() => setPlannedFor(addDays(today(), 3))}>
              +3 дня
            </button>
            {plannedFor && (
              <button type="button" className="btn" onClick={() => setPlannedFor('')}>
                без даты
              </button>
            )}
          </div>
          <input
            id={`op-date-${checkpointId}`}
            type="date"
            value={plannedFor}
            onChange={(e) => setPlannedFor(e.target.value)}
            style={{ maxWidth: 200 }}
          />
        </div>

        <div className="field-row">
          <div>
            <label className="f-l" htmlFor={`op-window-${checkpointId}`}>
              Окно
            </label>
            <select
              id={`op-window-${checkpointId}`}
              value={windowCode}
              onChange={(e) => setWindowCode(e.target.value as WindowCode | '')}
            >
              <option value="">в любое время</option>
              {windows?.map((w) => (
                <option key={w.code} value={w.code}>
                  {w.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="f-l" htmlFor={`op-duration-${checkpointId}`}>
              Сколько минут
            </label>
            <input
              id={`op-duration-${checkpointId}`}
              type="number"
              min={1}
              value={durationMin}
              onChange={(e) => setDurationMin(e.target.value)}
            />
          </div>
          <div>
            <label className="f-l" htmlFor={`op-place-${checkpointId}`}>
              Место
            </label>
            <select
              id={`op-place-${checkpointId}`}
              value={placeId}
              onChange={(e) => setPlaceId(e.target.value)}
            >
              <option value="">не выбрано</option>
              {places?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <span className="f-l">Сколько сил</span>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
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
            <span className="mono" style={{ fontSize: 11, color: 'var(--dim-2)', marginLeft: 6 }}>
              получится: {resultingType}
            </span>
          </div>
        </div>

        {asksType && (
          <div className="field">
            <span className="f-l">Какой тип энергии?</span>
            <div className="note" style={{ marginBottom: 6 }}>
              Ни один признак не подошёл сам — обычно это значит, что операция физически
              ощутима, но усилие не отмечено. Если это не так, можно оставить умственный.
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {ENERGY_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`btn${energyTypeOverride === t ? ' p' : ''}`}
                  onClick={() => setEnergyTypeOverride(t)}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="field" style={{ display: 'flex', gap: 16 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="checkbox" checked={precision} onChange={(e) => setPrecision(e.target.checked)} />
            прецизионная
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="checkbox" checked={effort} onChange={(e) => setEffort(e.target.checked)} />
            усилие
          </label>
        </div>

        <button className="btn p" type="submit" disabled={!title.trim()}>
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
