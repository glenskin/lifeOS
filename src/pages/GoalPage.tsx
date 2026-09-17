import { Fragment, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, LIMITS } from '../db/schema'
import type { Influence, OperationKind, EnergyCost, EnergyType, WindowCode } from '../db/schema'
import {
  createGoal,
  getGoal,
  listGoals,
  updateGoal,
  createCheckpoint,
  listCheckpointsByGoal,
  updateCheckpoint,
  deleteCheckpoint,
  createOperation,
  listOperationsByCheckpoint,
  listResourceNeedsByCheckpoint,
  listWindows,
} from '../db/repo'
import {
  checkPlanCapacity,
  cascadeFallsThrough,
  computeCheckpointDivergence,
  computeGoalNextStep,
  countActiveImprovementGoals,
  deriveEnergyType,
  goalStatusTransitions,
  groupGoalsByBucket,
  sortGoalsForList,
  systemToday,
  toggleAccordion,
} from '../db/computed'
import type { GoalBucket } from '../db/computed'
import { localToday } from '../db/date'
import { QuickDateField } from './QuickDateField'
import { addDays, addMonths } from './dateUtils'
import type { Checkpoint, Goal } from '../db/schema'
import { AvailabilityCard, CheckpointResourcesSection, ResourcesSummaryCard } from './GoalResources'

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

const BUCKET_LABEL: Record<GoalBucket, string> = {
  планируется: 'Планируется',
  активные: 'Активные',
  спящие: 'Спящие',
  закрытые: 'Закрытые',
}

const influenceChipClass = (influence: Influence) =>
  influence === 'улучшение' ? 'chip on' : influence === 'предотвращение' ? 'chip bad' : 'chip'

export function GoalPage() {
  const { id } = useParams()
  return id ? <GoalDetail id={id} /> : <GoalListAndCreate />
}

/* ────────────────────────────────────────────────────────────
   Экран списка целей — вкладки по исходу, форма создания по кнопке
   (задача «Цели: разделить чтение и правку», часть 1).
   ──────────────────────────────────────────────────────────── */

function GoalListAndCreate() {
  const navigate = useNavigate()
  const goals = useLiveQuery(() => listGoals(), [])
  const directives = useLiveQuery(() => db.directives.toArray(), [])
  const zones = useLiveQuery(() => db.zones.toArray(), [])

  const [tab, setTab] = useState<GoalBucket>('активные')
  const [showCreate, setShowCreate] = useState(false)

  const [title, setTitle] = useState('')
  const [directiveId, setDirectiveId] = useState<number | ''>('')
  const [zoneId, setZoneId] = useState('')
  const [influence, setInfluence] = useState<Influence>('улучшение')
  const [error, setError] = useState<string | null>(null)

  const availableZones = (zones ?? []).filter((z) => z.directiveId === directiveId)
  const directiveById = new Map((directives ?? []).map((d) => [d.id, d.name]))
  const zoneById = new Map((zones ?? []).map((z) => [z.id, z.name]))

  const buckets = groupGoalsByBucket(goals ?? [])
  const improvementCount = countActiveImprovementGoals(goals ?? [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || directiveId === '') return
    setError(null)
    try {
      const id = await createGoal({
        directiveId,
        zoneId: zoneId || null,
        title: title.trim(),
        essence: '',
        status: 'планируется',
        phase: 'разведка',
        influence,
        horizon: null,
        startDeadline: null,
        reconStopRule: null,
        killCriteria: null,
        createdAt: localToday(),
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
        <button type="button" className="btn p" onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? 'отмена' : '+ Новая цель'}
        </button>
      </div>

      {showCreate && (
        <div className="card" style={{ marginBottom: 16 }}>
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
                  onChange={(e) => {
                    setDirectiveId(Number(e.target.value))
                    setZoneId('')
                  }}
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
                <label className="f-l" htmlFor="g-zone">
                  Зона
                </label>
                <select
                  id="g-zone"
                  value={zoneId}
                  onChange={(e) => setZoneId(e.target.value)}
                  disabled={directiveId === ''}
                >
                  <option value="">
                    {directiveId === '' ? 'сначала директива' : availableZones.length ? 'не выбрана' : 'зон нет'}
                  </option>
                  {availableZones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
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
      )}

      <div className="tabs">
        {(Object.keys(BUCKET_LABEL) as GoalBucket[]).map((b) => (
          <button key={b} type="button" className={tab === b ? 'on' : ''} onClick={() => setTab(b)}>
            {BUCKET_LABEL[b]} · {buckets[b].length}
          </button>
        ))}
      </div>

      {tab === 'активные' && (
        <div className="hint">
          Целей роста (влияние «улучшение»): {improvementCount} из {LIMITS.activeGoals}. Ориентир, не запрет — превышение
          ничего не блокирует.
        </div>
      )}

      <div className="card" style={{ marginTop: 12 }}>
        {buckets[tab].length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Цель</th>
                <th>Директива · зона</th>
                <th>Влияние</th>
                <th>Прогресс</th>
                <th>Следующий шаг</th>
              </tr>
            </thead>
            <tbody>
              {sortGoalsForList(buckets[tab]).map((g) => (
                <GoalRow
                  key={g.id}
                  goal={g}
                  directiveName={directiveById.get(g.directiveId) ?? '—'}
                  zoneName={g.zoneId ? zoneById.get(g.zoneId) ?? null : null}
                />
              ))}
            </tbody>
          </table>
        ) : tab === 'закрытые' ? (
          <div className="empty">
            Закрытие цели появится вместе с ритуалом закрытия — сейчас в интерфейсе нечем перевести цель в этот статус.
          </div>
        ) : (
          <div className="empty">Целей в этой вкладке нет</div>
        )}
      </div>
    </main>
  )
}

function GoalRow({
  goal,
  directiveName,
  zoneName,
}: {
  goal: Goal
  directiveName: string
  zoneName: string | null
}) {
  const checkpoints = useLiveQuery(() => listCheckpointsByGoal(goal.id), [goal.id])
  const nextStep = useLiveQuery(() => computeGoalNextStep(goal.id), [goal.id])

  const total = checkpoints?.length ?? 0
  const done = checkpoints?.filter((c) => c.actualAt !== null).length ?? 0

  return (
    <tr>
      <td>
        <Link to={`/goal/${goal.id}`} style={{ borderBottom: '1px solid var(--line)' }}>
          {goal.title}
        </Link>
      </td>
      <td className="r-sub">
        {directiveName}
        {zoneName ? ` · ${zoneName}` : ''}
      </td>
      <td>
        <span className={influenceChipClass(goal.influence)}>{goal.influence}</span>
      </td>
      <td className="mono">
        {done}/{total}
      </td>
      <td className="r-sub">{nextStep ? (nextStep.operation ? nextStep.operation.title : 'не определён') : '…'}</td>
    </tr>
  )
}

/* ────────────────────────────────────────────────────────────
   Карточка цели.
   ──────────────────────────────────────────────────────────── */

function GoalDetail({ id }: { id: string }) {
  const goal = useLiveQuery(() => getGoal(id), [id])
  const directiveId = goal?.directiveId
  const directive = useLiveQuery(
    () => (directiveId ? db.directives.get(directiveId) : undefined),
    [directiveId],
  )
  const zoneId = goal?.zoneId
  const zone = useLiveQuery(() => (zoneId ? db.zones.get(zoneId) : undefined), [zoneId])
  const checkpoints = useLiveQuery(() => listCheckpointsByGoal(id), [id])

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
            <span className="chip">{goal.status}</span>
            <span className="chip on">{goal.influence}</span>
            {zone && <span className="chip">{zone.name}</span>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {goalStatusTransitions(goal.status).map((t) => (
            <button
              key={t.status}
              type="button"
              className="btn"
              onClick={() => updateGoal(id, { status: t.status })}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <StateCard goalId={id} />
      <CheckpointsCard goalId={id} checkpoints={checkpoints ?? []} />
      <AvailabilityCard goalId={id} />
      <ResourcesSummaryCard checkpoints={checkpoints ?? []} />
    </main>
  )
}

function StateCard({ goalId }: { goalId: string }) {
  const nextStep = useLiveQuery(() => computeGoalNextStep(goalId), [goalId])

  return (
    <div className="card">
      <div className="card-h">
        <h3>Состояние</h3>
        <span className="mono" style={{ fontSize: 11, color: 'var(--dim-2)' }}>
          вычисляется
        </span>
      </div>

      {nextStep === undefined ? (
        <div className="empty">Загрузка…</div>
      ) : nextStep.operation ? (
        <div className="row">
          <span className="chip on">следующий шаг</span>
          {nextStep.operation.title}
          {nextStep.operation.plannedFor && <span className="r-end">{nextStep.operation.plannedFor}</span>}
        </div>
      ) : (
        <div className="empty">следующий шаг не определён</div>
      )}

      {nextStep?.waiting.map((o) => (
        <div className="row" key={o.id}>
          <span className="chip">в ожидании</span>
          {o.title}
        </div>
      ))}

      {nextStep?.blocked.map((o) => (
        <div className="row" key={o.id}>
          <span className="chip">заблокировано</span>
          {o.title}
        </div>
      ))}
    </div>
  )
}

function divergenceLabel(cp: Checkpoint): string {
  const d = computeCheckpointDivergence(cp)
  if (d === null) return '—'
  return d > 0 ? `+${d}` : String(d)
}

function CheckpointsCard({
  goalId,
  checkpoints,
}: {
  goalId: string
  checkpoints: Checkpoint[]
}) {
  const systemDate = useLiveQuery(() => systemToday(), [])
  const today = () => systemDate ?? localToday()
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [title, setTitle] = useState('')
  const [plannedAt, setPlannedAt] = useState('')

  function toggle(id: string) {
    setExpandedId((cur) => toggleAccordion(cur, id))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    await createCheckpoint({
      goalId,
      idx: checkpoints.length,
      title: title.trim(),
      plannedAt: plannedAt || null,
      actualAt: null,
      replicantOf: null,
    })
    setTitle('')
    setPlannedAt('')
    setShowAdd(false)
  }

  return (
    <div className="card">
      <div className="card-h">
        <h3>Чек-поинты</h3>
      </div>

      {checkpoints.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th></th>
              <th>Результат</th>
              <th>План</th>
              <th>Факт</th>
              <th className="num">Расхожд.</th>
            </tr>
          </thead>
          <tbody>
            {checkpoints.map((cp) => (
              <Fragment key={cp.id}>
                <tr className="collapse-row" onClick={() => toggle(cp.id)}>
                  <td className="mono" style={{ color: 'var(--dim-2)', fontSize: 11 }}>
                    {cp.idx + 1}
                  </td>
                  <td>{cp.title}</td>
                  <td className="mono">{cp.plannedAt ?? '—'}</td>
                  <td className="mono">{cp.actualAt ?? '—'}</td>
                  <td className="num mono">{divergenceLabel(cp)}</td>
                </tr>
                {expandedId === cp.id && (
                  <tr>
                    <td colSpan={5} style={{ padding: 0, borderBottom: 'none' }}>
                      <CheckpointExpanded
                        checkpoint={cp}
                        today={today()}
                        onDeleted={() => setExpandedId(null)}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="empty">Чек-поинтов пока нет</div>
      )}

      <div className="hint">
        Дедлайнов на личные цели нет намеренно — расхождение план/факт не «просрочка», а данные о том, был ли горизонт
        реалистичным.
      </div>

      {showAdd ? (
        <form onSubmit={submit} style={{ marginTop: 12 }}>
          <div className="field">
            <label className="f-l" htmlFor="cp-title">
              Результат
            </label>
            <input
              id="cp-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Одна фраза: что считается достижением"
            />
          </div>
          <div className="field">
            <span className="f-l">План</span>
            {/* Горизонт чек-поинта — недели и месяцы, не «завтра» (задача 8, п. 3.1). */}
            <QuickDateField
              value={plannedAt}
              onChange={setPlannedAt}
              options={[
                { label: '+1 неделя', value: addDays(today(), 7) },
                { label: '+2 недели', value: addDays(today(), 14) },
                { label: '+1 месяц', value: addMonths(today(), 1) },
              ]}
            />
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {/* Пустой результат — незаформированный чек-поинт (задача 8, п. 3.2/3.3, см. Чек_поинты.md). */}
            <button className="btn p" type="submit" disabled={!title.trim()}>
              Добавить чек-поинт
            </button>
            <button
              className="btn"
              type="button"
              onClick={() => {
                setShowAdd(false)
                setTitle('')
                setPlannedAt('')
              }}
            >
              отмена
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => setShowAdd(true)}>
          + чек-поинт
        </button>
      )}
    </div>
  )
}

function CheckpointExpanded({
  checkpoint,
  today,
  onDeleted,
}: {
  checkpoint: Checkpoint
  today: string
  onDeleted: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [editTitle, setEditTitle] = useState(checkpoint.title)
  const [editPlannedAt, setEditPlannedAt] = useState(checkpoint.plannedAt ?? '')
  const [addingOp, setAddingOp] = useState(false)

  async function markAchieved() {
    await updateCheckpoint(checkpoint.id, { actualAt: today })
  }

  async function unmarkAchieved() {
    await updateCheckpoint(checkpoint.id, { actualAt: null })
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault()
    if (!editTitle.trim()) return
    await updateCheckpoint(checkpoint.id, { title: editTitle.trim(), plannedAt: editPlannedAt || null })
    setEditing(false)
  }

  // Каскад (операции + потребности) уже сделан в deleteCheckpoint —
  // переиспользуется, не пишется заново (см. ЗАДАЧА_ресурсы_цели_шаг2.md).
  async function removeCheckpoint() {
    const [ops, needs] = await Promise.all([
      listOperationsByCheckpoint(checkpoint.id),
      listResourceNeedsByCheckpoint(checkpoint.id),
    ])
    const ok = window.confirm(
      `Удалить чек-поинт «${checkpoint.title}»? Вместе с ним уйдут операции (${ops.length}) и потребности в ресурсах (${needs.length}). Отменить нельзя.`,
    )
    if (!ok) return
    await deleteCheckpoint(checkpoint.id)
    onDeleted()
  }

  return (
    <div style={{ padding: '10px 0 14px', borderTop: '1px solid var(--line)' }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        <button type="button" className="btn" onClick={() => setEditing((v) => !v)}>
          {editing ? 'отмена' : 'править'}
        </button>
        <button type="button" className="btn" onClick={removeCheckpoint}>
          убрать
        </button>
        <button type="button" className="btn" onClick={() => setAddingOp((v) => !v)}>
          {addingOp ? 'отмена' : '+ операция'}
        </button>
        {checkpoint.actualAt ? (
          <button type="button" className="btn" onClick={unmarkAchieved}>
            отменить достижение
          </button>
        ) : (
          <button type="button" className="btn p" onClick={markAchieved}>
            отметить достигнутым
          </button>
        )}
      </div>

      {editing && (
        <form onSubmit={saveEdit} style={{ marginBottom: 12, maxWidth: 420 }}>
          <div className="field">
            <label className="f-l">Результат</label>
            <input type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
          </div>
          <div className="field">
            <span className="f-l">План</span>
            <QuickDateField
              value={editPlannedAt}
              onChange={setEditPlannedAt}
              options={[
                { label: '+1 неделя', value: addDays(today, 7) },
                { label: '+2 недели', value: addDays(today, 14) },
                { label: '+1 месяц', value: addMonths(today, 1) },
              ]}
            />
          </div>
          <button className="btn p" type="submit" disabled={!editTitle.trim()}>
            Сохранить
          </button>
        </form>
      )}

      <div className="f-l" style={{ marginBottom: 4 }}>
        Операции
      </div>
      <OperationsList checkpointId={checkpoint.id} />
      {addingOp && (
        <OperationForm checkpointId={checkpoint.id} today={today} onDone={() => setAddingOp(false)} />
      )}

      <CheckpointResourcesSection checkpointId={checkpoint.id} />
    </div>
  )
}

function OperationsList({ checkpointId }: { checkpointId: string }) {
  const ops = useLiveQuery(() => listOperationsByCheckpoint(checkpointId), [checkpointId])
  const places = useLiveQuery(() => db.places.toArray(), [])

  if (!ops || ops.length === 0) {
    return <div className="empty">Операций нет</div>
  }

  return (
    <>
      {ops.map((op) => (
        <div className="row" key={op.id}>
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
      ))}
    </>
  )
}

function OperationForm({
  checkpointId,
  today,
  onDone,
}: {
  checkpointId: string
  today: string
  onDone: () => void
}) {
  const ops = useLiveQuery(() => listOperationsByCheckpoint(checkpointId), [checkpointId])
  const windows = useLiveQuery(() => listWindows(), [])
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
  const [afterId, setAfterId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)
  // + параметры (задача 8, п. 2.1): вид, после операции, место, сколько
  // сил, тип энергии, прецизионная — всё, кроме названия/даты/окна/
  // длительности, спрятано за раскрытием. Длительность остаётся на
  // первом уровне — на ней держится весь расчёт свободного времени.
  const [showMore, setShowMore] = useState(false)

  // Без выбора места бейджи модификатора (в т.ч. дороги) не появлялись
  // ни разу — сенсорный больше не тип, а надбавка от factors места
  // (см. Энергия.md#СЕНСОРНАЯ_НАГРУЗКА, задача 6, часть 3.2).
  const place = places?.find((p) => p.id === placeId) ?? null

  // Усилие в этой форме больше не вводится руками (задача 8, п. 2.5) —
  // остаётся в схеме и в каскаде, но здесь всегда false: три кнопки
  // типа энергии делают то же понятнее, чем дублирующая галочка.
  // Каскад упадёт в дефолтное «умственный» — спрашиваем явно, пока
  // стоимость не ноль (см. задача 4, п. 4.1).
  const asksType = cascadeFallsThrough({ kind, effort: false }, place) && cost !== 0
  const resultingType = deriveEnergyType(
    { kind, effort: false, energyTypeOverride: asksType ? energyTypeOverride : null },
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
          { energyCost: cost, durationMin: durationVal, kind, effort: false, placeId: placeVal, cycleDayId: null },
          plannedVal,
          windowVal,
        )
        warn = check.warning
      }
      await createOperation({
        checkpointId,
        cycleDayId: null,
        procStepId: null,
        zoneId: null,
        placeId: placeVal,
        contactId: null,
        code: title.trim().slice(0, 2).toUpperCase(),
        title: title.trim(),
        kind,
        status: 'не_начата',
        energyCost: cost,
        precision,
        effort: false,
        microVersion: null,
        afterId: afterVal,
        notBeforeMin: null,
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
      if (warn) {
        setWarning(warn)
      } else {
        onDone()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div style={{ marginTop: 8 }}>
      <form onSubmit={submit} style={{ maxWidth: 560 }}>
        {/* Всегда видно: название · дата · окно · сколько минут (задача 8,
            п. 2.1). Длительность остаётся на первом уровне — на ней стоит
            весь расчёт свободного времени, без неё день выглядит свободнее,
            чем есть. Горизонтальный ряд из четырёх контролов сюда не
            возвращаем (п. 2.3) — раскрытие снимает высоту, не ширину. */}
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

        <div className="field">
          <span className="f-l">Дата</span>
          <QuickDateField
            value={plannedFor}
            onChange={setPlannedFor}
            options={[
              { label: 'сегодня', value: today },
              { label: 'завтра', value: addDays(today, 1) },
              { label: '+3 дня', value: addDays(today, 3) },
            ]}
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
        </div>

        <button
          type="button"
          className="btn"
          style={{ marginBottom: 12 }}
          onClick={() => setShowMore((v) => !v)}
        >
          {showMore ? '− параметры' : '+ параметры'}
        </button>

        {showMore && (
          <>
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
                  Выберите, чего эта операция потребует больше.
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

            <div className="field">
              <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <input type="checkbox" checked={precision} onChange={(e) => setPrecision(e.target.checked)} />
                прецизионная
              </label>
            </div>
          </>
        )}

        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn p" type="submit" disabled={!title.trim()}>
            Добавить операцию
          </button>
          <button className="btn" type="button" onClick={onDone}>
            отмена
          </button>
        </div>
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
