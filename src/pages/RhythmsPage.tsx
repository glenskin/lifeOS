import { useState } from 'react'
import type { FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import type {
  Cycle,
  CycleOp,
  CyclePeriodicity,
  DayProfile,
  DayWindow,
  Directive,
  EnergyCost,
  EnergyType,
  WindowCode,
} from '../db/schema'
import {
  updateEnergyCarryOps,
  listProfileWindows,
  setProfileWindowCapacity,
  listWindows,
  createWindow,
  updateWindow,
  deleteWindow,
  createCycle,
  updateCycle,
  deleteCycle,
  createCycleOp,
  updateCycleOp,
  deleteCycleOp,
  updateDirective,
  triggerOccasionInstance,
} from '../db/repo'
import { getEnergyCarryOps } from '../db/computed'

const today = () => {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

const ENERGY_TYPES: EnergyType[] = ['умственный', 'физический', 'социальный', 'сенсорный']
const PROFILES: DayProfile[] = ['буднидома', 'будниофис', 'выходные', 'отпуск', 'дистанция3']
const PROFILE_LABEL: Record<DayProfile, string> = {
  буднидома: 'будни дома',
  будниофис: 'будни в офисе',
  выходные: 'выходные',
  отпуск: 'отпуск',
  дистанция3: 'дистанция 3',
}
const WEEKDAY_LABEL = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
const COST_LABELS: { cost: EnergyCost; label: string }[] = [
  { cost: 1, label: 'легко' },
  { cost: 2, label: 'обычно' },
  { cost: 3, label: 'тяжело' },
  { cost: 0, label: 'ноль' },
]

export function RhythmsPage() {
  return (
    <main className="main">
      <div className="top">
        <div>
          <div className="eyebrow">Уровень β · режим</div>
          <h1>Режим дня и циклы</h1>
          <div className="sub">Числа на «Сегодня» — ввод отсюда, а не догадка</div>
        </div>
      </div>

      <CarryOpsSection />
      <ProfilesSection />
      <WindowsSection />
      <CyclesSection />
      <DirectivesSection />
    </main>
  )
}

/* ────────────────────────────────────────────────────────────
   1.1 Переносимость
   ──────────────────────────────────────────────────────────── */

function CarryOpsSection() {
  const carryOps = useLiveQuery(() => getEnergyCarryOps(), [])
  const [values, setValues] = useState<Record<EnergyType, string> | null>(null)
  const [saved, setSaved] = useState(false)

  const current = values ?? (carryOps ? Object.fromEntries(ENERGY_TYPES.map((t) => [t, String(carryOps[t])])) as Record<EnergyType, string> : null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!current) return
    const parsed = Object.fromEntries(
      ENERGY_TYPES.map((t) => [t, Math.max(0, Number(current[t]) || 0)]),
    ) as Record<EnergyType, number>
    await updateEnergyCarryOps(parsed)
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  return (
    <div className="card">
      <div className="card-h">
        <h3>Переносимость</h3>
      </div>
      <div className="note" style={{ marginBottom: 10 }}>
        Сколько обычных дел этого типа помещается в нормальный будний день?
      </div>
      {current && (
        <form onSubmit={save}>
          <div className="field-row">
            {ENERGY_TYPES.map((t) => (
              <div key={t}>
                <label className="f-l" htmlFor={`carry-${t}`}>
                  {t}
                </label>
                <input
                  id={`carry-${t}`}
                  type="number"
                  min={0}
                  value={current[t]}
                  onChange={(e) => setValues({ ...current, [t]: e.target.value })}
                />
              </div>
            ))}
          </div>
          <button className="btn p" type="submit">
            Сохранить
          </button>
          {saved && <span className="chip ok" style={{ marginLeft: 8 }}>сохранено</span>}
        </form>
      )}
    </div>
  )
}

/* ────────────────────────────────────────────────────────────
   1.2 Профили дня
   ──────────────────────────────────────────────────────────── */

function ProfilesSection() {
  const day = useLiveQuery(() => db.days.get(today()), [])
  const [openProfile, setOpenProfile] = useState<DayProfile | null>(null)

  async function activate(profile: DayProfile) {
    const existing = await db.days.get(today())
    if (existing) {
      await db.days.update(today(), { profile })
    } else {
      await db.days.put({
        onDate: today(),
        profile,
        state: 'обычное',
        energyPhysical: null,
        energyMental: null,
        budget: 0,
        loadFactors: [],
        focusOperationId: null,
        blockedWindows: [],
      })
    }
  }

  return (
    <div className="card">
      <div className="card-h">
        <h3>Профили дня</h3>
      </div>
      <div className="note" style={{ marginBottom: 10 }}>
        У профиля настраивается состав окон: какие окна в нём есть и какова их свободная
        вместимость. Рабочее окно в офисный день и в домашний — не одно и то же.
      </div>
      {PROFILES.map((p) => (
        <div key={p}>
          <div className="row">
            {PROFILE_LABEL[p]}
            <span className="r-end">
              {day?.profile === p && <span className="chip on">активен сегодня</span>}
              <button className="btn" type="button" onClick={() => activate(p)}>
                сделать активным
              </button>
              <button className="btn" type="button" onClick={() => setOpenProfile(openProfile === p ? null : p)}>
                {openProfile === p ? 'скрыть окна' : 'окна'}
              </button>
            </span>
          </div>
          {openProfile === p && <ProfileWindowsEditor profile={p} />}
        </div>
      ))}
    </div>
  )
}

function ProfileWindowsEditor({ profile }: { profile: DayProfile }) {
  const windows = useLiveQuery(() => listWindows(), [])
  const capacities = useLiveQuery(() => listProfileWindows(profile), [profile])
  const capacityByCode = new Map((capacities ?? []).map((c) => [c.window, c.capacityMin]))
  const [drafts, setDrafts] = useState<Map<string, string>>(new Map())

  async function save(code: WindowCode, value: string) {
    await setProfileWindowCapacity(profile, code, Math.max(0, Number(value) || 0))
    setDrafts((prev) => {
      const next = new Map(prev)
      next.delete(code)
      return next
    })
  }

  return (
    <div style={{ paddingLeft: 20, margin: '4px 0 12px' }}>
      {windows?.map((w) => {
        const value = drafts.get(w.code) ?? String(capacityByCode.get(w.code) ?? 0)
        return (
          <div className="row" key={w.code} style={{ padding: '4px 0' }}>
            {w.title}
            <span className="r-end">
              <input
                type="number"
                min={0}
                style={{ width: 80 }}
                value={value}
                onChange={(e) => setDrafts((prev) => new Map(prev).set(w.code, e.target.value))}
                onBlur={(e) => save(w.code, e.target.value)}
              />
              <span className="mono" style={{ fontSize: 11 }}>мин</span>
            </span>
          </div>
        )
      })}
    </div>
  )
}

/* ────────────────────────────────────────────────────────────
   1.3 Окна — CRUD. Единственное, что окно обещает, — порядок (idx).
   ──────────────────────────────────────────────────────────── */

function WindowsSection() {
  const windows = useLiveQuery(() => listWindows(), [])
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [idx, setIdx] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!code.trim() || !title.trim()) return
    setError(null)
    try {
      await createWindow({ code: code.trim(), title: title.trim(), idx: idx ? Number(idx) : (windows?.length ?? 0) })
      setCode('')
      setTitle('')
      setIdx('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="card">
      <div className="card-h">
        <h3>Окна</h3>
      </div>
      {windows && windows.length > 0 ? (
        windows.map((w) => <WindowRow key={w.code} window={w} />)
      ) : (
        <div className="empty">Окон пока нет</div>
      )}

      <form onSubmit={submit} style={{ marginTop: 10 }}>
        <div className="field-row">
          <div>
            <label className="f-l" htmlFor="w-title">Название</label>
            <input id="w-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="f-l" htmlFor="w-code">Код</label>
            <input id="w-code" type="text" value={code} onChange={(e) => setCode(e.target.value)} placeholder="латиницей или как удобно" />
          </div>
        </div>
        <div className="field">
          <label className="f-l" htmlFor="w-idx">Порядок</label>
          <input id="w-idx" type="number" value={idx} onChange={(e) => setIdx(e.target.value)} style={{ maxWidth: 120 }} />
        </div>
        <button className="btn p" type="submit">Добавить окно</button>
        {error && <div className="hint" style={{ borderLeftColor: 'var(--bad)' }}>{error}</div>}
      </form>
    </div>
  )
}

function WindowRow({ window: w }: { window: DayWindow }) {
  const [title, setTitle] = useState(w.title)
  const [idx, setIdx] = useState(String(w.idx))

  async function saveTitle() {
    if (title !== w.title) await updateWindow(w.code, { title })
  }
  async function saveIdx() {
    const n = Number(idx)
    if (!Number.isNaN(n) && n !== w.idx) await updateWindow(w.code, { idx: n })
  }

  return (
    <div className="row">
      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={saveTitle}
        style={{ maxWidth: 200 }}
      />
      <span className="r-end">
        <span className="mono" style={{ fontSize: 11, color: 'var(--dim-2)' }}>порядок</span>
        <input
          type="number"
          value={idx}
          onChange={(e) => setIdx(e.target.value)}
          onBlur={saveIdx}
          style={{ width: 60 }}
        />
        <button className="btn" type="button" onClick={() => deleteWindow(w.code)}>удалить</button>
      </span>
    </div>
  )
}

/* ────────────────────────────────────────────────────────────
   1.4 Циклы
   ──────────────────────────────────────────────────────────── */

function CyclesSection() {
  const cycles = useLiveQuery(() => db.cycles.toArray(), [])
  const directives = useLiveQuery(() => db.directives.toArray(), [])
  const [creating, setCreating] = useState(false)

  return (
    <div className="card">
      <div className="card-h">
        <h3>Циклы</h3>
        <button className="btn" type="button" onClick={() => setCreating((v) => !v)}>
          {creating ? 'отмена' : '+ новый цикл'}
        </button>
      </div>
      {creating && <NewCycleForm directives={directives ?? []} onDone={() => setCreating(false)} />}
      {cycles && cycles.length > 0 ? (
        cycles.map((c) => <CycleEditor key={c.id} cycle={c} directives={directives ?? []} />)
      ) : (
        !creating && <div className="empty">Циклов пока нет</div>
      )}
    </div>
  )
}

function NewCycleForm({ directives, onDone }: { directives: Directive[]; onDone: () => void }) {
  const [title, setTitle] = useState('')
  const [directiveId, setDirectiveId] = useState<number | ''>('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || directiveId === '') return
    await createCycle({
      directiveId,
      code: title.trim().slice(0, 2).toLowerCase(),
      title: title.trim(),
      periodicity: { kind: 'ежедневно' },
      window: null,
      dependsOnCycleId: null,
      tracked: false,
      placeId: null,
      physicalActivity: false,
      paused: false,
    })
    setTitle('')
    onDone()
  }

  return (
    <form onSubmit={submit} style={{ padding: '8px 0 12px', borderBottom: '1px solid var(--line)' }}>
      <div className="field-row">
        <div>
          <label className="f-l" htmlFor="nc-title">Название</label>
          <input id="nc-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label className="f-l" htmlFor="nc-directive">Директива</label>
          <select id="nc-directive" value={directiveId} onChange={(e) => setDirectiveId(Number(e.target.value))}>
            <option value="" disabled>Выбрать</option>
            {directives.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </div>
      </div>
      <button className="btn p" type="submit">Создать</button>
    </form>
  )
}

function CycleEditor({ cycle, directives }: { cycle: Cycle; directives: Directive[] }) {
  const ops = useLiveQuery(() => db.cycleOps.where('cycleId').equals(cycle.id).sortBy('idx'), [cycle.id])
  const windows = useLiveQuery(() => listWindows(), [])
  const [open, setOpen] = useState(false)

  async function patch(changes: Partial<Omit<Cycle, 'id'>>) {
    await updateCycle(cycle.id, changes)
  }

  function periodicityKind(): CyclePeriodicity['kind'] {
    return cycle.periodicity.kind
  }

  async function setKind(kind: CyclePeriodicity['kind']) {
    if (kind === 'ежедневно') await patch({ periodicity: { kind } })
    else if (kind === 'дни_недели') await patch({ periodicity: { kind, days: [] } })
    else if (kind === 'interval') await patch({ periodicity: { kind, minDays: 1 } })
    else await patch({ periodicity: { kind } })
  }

  async function toggleWeekday(d: number) {
    if (cycle.periodicity.kind !== 'дни_недели') return
    const days = cycle.periodicity.days.includes(d)
      ? cycle.periodicity.days.filter((x) => x !== d)
      : [...cycle.periodicity.days, d].sort()
    await patch({ periodicity: { kind: 'дни_недели', days } })
  }

  return (
    <div>
      <div className="row collapse-row" onClick={() => setOpen((v) => !v)}>
        {cycle.title}
        <span className="r-end">
          {cycle.paused && <span className="chip warn">на паузе</span>}
          <span className="chip">{directives.find((d) => d.id === cycle.directiveId)?.name ?? '—'}</span>
          <span className="car">{open ? '▾' : '▸'}</span>
        </span>
      </div>
      {open && (
        <div style={{ paddingLeft: 20, margin: '4px 0 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="field-row">
            <div>
              <label className="f-l">Директива</label>
              <select
                value={cycle.directiveId}
                onChange={(e) => patch({ directiveId: Number(e.target.value) })}
              >
                {directives.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="f-l">Окно</label>
              <select
                value={cycle.window ?? ''}
                onChange={(e) => patch({ window: e.target.value || null })}
              >
                <option value="">в любое время</option>
                {windows?.map((w) => (
                  <option key={w.code} value={w.code}>{w.title}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <span className="f-l">Периодичность</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(['ежедневно', 'дни_недели', 'interval', 'по_случаю'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`btn${periodicityKind() === k ? ' p' : ''}`}
                  onClick={() => setKind(k)}
                >
                  {k === 'ежедневно' && 'ежедневно'}
                  {k === 'дни_недели' && 'дни недели'}
                  {k === 'interval' && 'интервал'}
                  {k === 'по_случаю' && 'по случаю'}
                </button>
              ))}
            </div>
            {cycle.periodicity.kind === 'дни_недели' && (
              <div style={{ display: 'flex', gap: 4, marginTop: 8 }}>
                {WEEKDAY_LABEL.map((label, d) => (
                  <button
                    key={d}
                    type="button"
                    className={`btn${cycle.periodicity.kind === 'дни_недели' && cycle.periodicity.days.includes(d) ? ' p' : ''}`}
                    style={{ padding: '3px 9px' }}
                    onClick={() => toggleWeekday(d)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {cycle.periodicity.kind === 'interval' && (
              <div style={{ marginTop: 8, maxWidth: 200 }}>
                <label className="f-l">Не раньше чем через N дней от факта</label>
                <input
                  type="number"
                  min={1}
                  value={cycle.periodicity.minDays}
                  onChange={(e) => patch({ periodicity: { kind: 'interval', minDays: Math.max(1, Number(e.target.value) || 1) } })}
                />
              </div>
            )}
            {cycle.periodicity.kind === 'по_случаю' && (
              <div style={{ marginTop: 8 }}>
                <div className="note">Не порождается по расписанию — только по явному вызову.</div>
                <button
                  type="button"
                  className="btn"
                  style={{ marginTop: 6 }}
                  onClick={() => triggerOccasionInstance(cycle.id, today())}
                >
                  Создать на сегодня
                </button>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 16 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input type="checkbox" checked={cycle.tracked} onChange={(e) => patch({ tracked: e.target.checked })} />
              отслеживание (баллы)
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={cycle.physicalActivity}
                onChange={(e) => patch({ physicalActivity: e.target.checked })}
              />
              физическая активность целиком
            </label>
            {cycle.paused && (
              <button type="button" className="btn" onClick={() => patch({ paused: false })}>
                снять с паузы
              </button>
            )}
          </div>

          <div>
            <div className="card-h" style={{ marginBottom: 6 }}>
              <h3>Операции</h3>
            </div>
            {ops && ops.length > 0 ? (
              ops.map((op) => <CycleOpRow key={op.id} op={op} />)
            ) : (
              <div className="empty" style={{ padding: '6px 0' }}>Операций нет</div>
            )}
            <NewCycleOpForm cycleId={cycle.id} nextIdx={ops?.length ?? 0} />
          </div>

          <button
            type="button"
            className="btn"
            style={{ alignSelf: 'flex-start', borderColor: 'var(--bad)', color: 'var(--bad)' }}
            onClick={() => deleteCycle(cycle.id)}
          >
            Удалить цикл
          </button>
        </div>
      )}
    </div>
  )
}

function CycleOpRow({ op }: { op: CycleOp }) {
  const [title, setTitle] = useState(op.title)
  const [duration, setDuration] = useState(op.durationMin === null ? '' : String(op.durationMin))

  async function saveTitle() {
    if (title !== op.title) await updateCycleOp(op.id, { title })
  }
  async function saveDuration() {
    const n = duration === '' ? null : Number(duration)
    if (n !== op.durationMin) await updateCycleOp(op.id, { durationMin: n })
  }

  return (
    <div className="row" style={{ padding: '4px 0' }}>
      <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} style={{ maxWidth: 220 }} />
      <span className="r-end">
        <input
          type="number"
          min={0}
          value={duration}
          onChange={(e) => setDuration(e.target.value)}
          onBlur={saveDuration}
          style={{ width: 70 }}
          placeholder="мин"
        />
        <div style={{ display: 'flex', gap: 3 }}>
          {COST_LABELS.map(({ cost, label }) => (
            <button
              key={cost}
              type="button"
              className={`btn${op.energyCost === cost ? ' p' : ''}`}
              style={{ padding: '2px 7px', fontSize: 11 }}
              onClick={() => updateCycleOp(op.id, { energyCost: cost })}
            >
              {label}
            </button>
          ))}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <input type="checkbox" checked={op.effort} onChange={(e) => updateCycleOp(op.id, { effort: e.target.checked })} />
          усилие
        </label>
        <button className="btn" type="button" onClick={() => deleteCycleOp(op.id)}>удалить</button>
      </span>
    </div>
  )
}

function NewCycleOpForm({ cycleId, nextIdx }: { cycleId: string; nextIdx: number }) {
  const [title, setTitle] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    await createCycleOp({
      cycleId,
      // Типовым случаем в шаблоне ставится дешёвый вариант (см. задача 4,
      // п. 3.4) — перегрузить вверх в конкретный день пользователь не
      // забудет, а обратное завышало бы бюджет систематически.
      code: title.trim().slice(0, 2).toLowerCase(),
      title: title.trim(),
      energyCost: 0,
      effort: false,
      microVersion: null,
      durationMin: null,
      idx: nextIdx,
    })
    setTitle('')
  }

  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 6, marginTop: 6 }}>
      <input
        type="text"
        placeholder="Новая операция шаблона"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        style={{ flex: '1 1 auto' }}
      />
      <button className="btn" type="submit">+</button>
    </form>
  )
}

/* ────────────────────────────────────────────────────────────
   1.5 Директивы — только флаг свёртки, отдельного экрана нет.
   ──────────────────────────────────────────────────────────── */

function DirectivesSection() {
  const directives = useLiveQuery(() => db.directives.toArray(), [])

  return (
    <div className="card">
      <div className="card-h">
        <h3>Директивы</h3>
      </div>
      <div className="note" style={{ marginBottom: 10 }}>
        Операции циклов этой директивы сворачиваются в одну строку на «Сегодня».
      </div>
      {directives?.map((d) => (
        <div className="row" key={d.id}>
          {d.name}
          <span className="r-end">
            <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={d.collapseOnToday}
                onChange={(e) => updateDirective(d.id, { collapseOnToday: e.target.checked })}
              />
              сворачивать на «Сегодня»
            </label>
          </span>
        </div>
      ))}
    </div>
  )
}
