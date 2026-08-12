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
  TimeSegment,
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
  setWindowSegments,
  createCycle,
  updateCycle,
  deleteCycle,
  createCycleOp,
  updateCycleOp,
  deleteCycleOp,
  triggerOccasionInstance,
} from '../db/repo'
import { getEnergyCarryOps } from '../db/computed'
import { localToday as today } from '../db/date'

const ENERGY_TYPES: EnergyType[] = ['умственный', 'физический', 'социальный']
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

type Tab = 'окна' | 'циклы' | 'энергия'

function pluralDela(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'дело'
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return 'дела'
  return 'дел'
}

function pluralEdinits(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'единица'
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return 'единицы'
  return 'единиц'
}

/**
 * Явная реакция на сохранение (задача 5, п. 5.2): после правки числа и
 * перехода на другой профиль было непонятно, сохранилось ли — данные
 * сохранялись (onBlur срабатывает и при клике на другую кнопку), не
 * хватало только видимой обратной связи.
 */
function useSavedFlash(): [boolean, () => void] {
  const [saved, setSaved] = useState(false)
  function flash() {
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }
  return [saved, flash]
}

export function RhythmsPage() {
  const [tab, setTab] = useState<Tab>('окна')

  return (
    <main className="main">
      <div className="top">
        <div>
          <div className="eyebrow">Уровень β · режим</div>
          <h1>Режим дня и циклы</h1>
          <div className="sub">Числа на «Сегодня» — ввод отсюда, а не догадка</div>
        </div>
      </div>

      <div className="tabs">
        <button type="button" className={tab === 'окна' ? 'on' : ''} onClick={() => setTab('окна')}>
          Профили и окна
        </button>
        <button type="button" className={tab === 'циклы' ? 'on' : ''} onClick={() => setTab('циклы')}>
          Циклы
        </button>
        <button type="button" className={tab === 'энергия' ? 'on' : ''} onClick={() => setTab('энергия')}>
          Энергия
        </button>
      </div>

      {tab === 'окна' && (
        <>
          <ProfilesSection />
          <WindowsSection />
        </>
      )}
      {tab === 'циклы' && <CyclesSection />}
      {tab === 'энергия' && <CarryOpsSection />}
    </main>
  )
}

/* ────────────────────────────────────────────────────────────
   Энергия — переносимость по типам
   ──────────────────────────────────────────────────────────── */

function CarryOpsSection() {
  const carryOps = useLiveQuery(() => getEnergyCarryOps(), [])
  const [values, setValues] = useState<Record<EnergyType, string> | null>(null)
  const [saved, flash] = useSavedFlash()

  const current = values ?? (carryOps ? Object.fromEntries(ENERGY_TYPES.map((t) => [t, String(carryOps[t])])) as Record<EnergyType, string> : null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!current) return
    const parsed = Object.fromEntries(
      ENERGY_TYPES.map((t) => [t, Math.max(0, Number(current[t]) || 0)]),
    ) as Record<EnergyType, number>
    await updateEnergyCarryOps(parsed)
    flash()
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
                {(() => {
                  const n = Math.max(0, Number(current[t]) || 0)
                  return (
                    <div className="r-sub" style={{ marginTop: 4 }}>
                      {n} {pluralDela(n)} = {n * 2} {pluralEdinits(n * 2)} бюджета
                    </div>
                  )
                })()}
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
   Профили дня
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
        windowCapacityOverrides: [],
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
  const [saved, flash] = useSavedFlash()
  const [savedCode, setSavedCode] = useState<string | null>(null)

  async function save(code: WindowCode, value: string) {
    await setProfileWindowCapacity(profile, code, Math.max(0, Number(value) || 0))
    setDrafts((prev) => {
      const next = new Map(prev)
      next.delete(code)
      return next
    })
    setSavedCode(code)
    flash()
  }

  async function toggleUnlimited(code: WindowCode, unlimited: boolean) {
    await setProfileWindowCapacity(profile, code, unlimited ? null : 0)
    setSavedCode(code)
    flash()
  }

  return (
    <div style={{ paddingLeft: 20, margin: '4px 0 12px' }}>
      {windows?.map((w) => {
        // capacityByCode.get может законно вернуть null («без ограничения»,
        // см. задача 5, п. 1.4) — ?? 0 схлопнул бы его в «занято», поэтому
        // сперва проверяем has(), не подставляя дефолт раньше времени.
        const raw = capacityByCode.has(w.code) ? capacityByCode.get(w.code) : 0
        const unlimited = raw === null
        const capacity = unlimited ? 0 : (raw ?? 0)
        const value = drafts.get(w.code) ?? String(capacity)
        return (
          <div className="row" key={w.code} style={{ padding: '4px 0' }}>
            {w.title}
            <span className="r-end">
              {saved && savedCode === w.code && <span className="chip ok">сохранено</span>}
              <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="checkbox"
                  checked={unlimited}
                  onChange={(e) => toggleUnlimited(w.code, e.target.checked)}
                />
                <span className="mono" style={{ fontSize: 11 }}>без ограничения</span>
              </label>
              {!unlimited && (
                <>
                  <input
                    type="number"
                    min={0}
                    style={{ width: 80 }}
                    value={value}
                    onChange={(e) => setDrafts((prev) => new Map(prev).set(w.code, e.target.value))}
                    onBlur={(e) => save(w.code, e.target.value)}
                  />
                  <span className="mono" style={{ fontSize: 11 }}>мин</span>
                </>
              )}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/* ────────────────────────────────────────────────────────────
   Окна — CRUD и ориентировочное время (список отрезков, задача 5, п.
   5.4). Единственное, что окно обещает всегда, — порядок (idx).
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
      await createWindow({
        code: code.trim(),
        title: title.trim(),
        idx: idx ? Number(idx) : (windows?.length ?? 0),
        segments: [],
      })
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
  const [saved, flash] = useSavedFlash()

  async function saveTitle() {
    if (title !== w.title) {
      await updateWindow(w.code, { title })
      flash()
    }
  }
  async function saveIdx() {
    const n = Number(idx)
    if (!Number.isNaN(n) && n !== w.idx) {
      await updateWindow(w.code, { idx: n })
      flash()
    }
  }

  return (
    <div>
      <div className="row">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={saveTitle}
          style={{ maxWidth: 200 }}
        />
        <span className="r-end">
          {saved && <span className="chip ok">сохранено</span>}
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
      <SegmentsEditor window={w} onSaved={flash} />
    </div>
  )
}

/**
 * Ориентировочное время окна — список отрезков (см. Время.md, задача 5,
 * п. 1.1): окно может прерываться, отрезков сколько нужно. Справочное —
 * не валидирует, не двигает операции (п. 1.2).
 */
function SegmentsEditor({ window: w, onSaved }: { window: DayWindow; onSaved: () => void }) {
  const [segments, setSegments] = useState<TimeSegment[]>(w.segments)

  async function persist(next: TimeSegment[]) {
    setSegments(next)
    await setWindowSegments(w.code, next)
    onSaved()
  }

  function addSegment() {
    void persist([...segments, { start: '09:00', end: '10:00' }])
  }
  function removeSegment(i: number) {
    void persist(segments.filter((_, idx) => idx !== i))
  }
  function editSegment(i: number, field: 'start' | 'end', value: string) {
    void persist(segments.map((s, idx) => (idx === i ? { ...s, [field]: value } : s)))
  }

  return (
    <div style={{ paddingLeft: 20, margin: '2px 0 10px', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span className="f-l">Ориентировочное время</span>
      {segments.length === 0 && <div className="r-sub">не задано</div>}
      {segments.map((s, i) => (
        <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="time" value={s.start} onChange={(e) => editSegment(i, 'start', e.target.value)} style={{ width: 110 }} />
          <span className="r-sub">–</span>
          <input type="time" value={s.end} onChange={(e) => editSegment(i, 'end', e.target.value)} style={{ width: 110 }} />
          <button type="button" className="btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => removeSegment(i)}>
            удалить
          </button>
        </div>
      ))}
      <button type="button" className="btn" style={{ alignSelf: 'flex-start', padding: '3px 10px', fontSize: 11 }} onClick={addSegment}>
        + отрезок
      </button>
    </div>
  )
}

/* ────────────────────────────────────────────────────────────
   Циклы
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
      collapseOnToday: false,
      profiles: [],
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

  const collapsePreviewCount = ops?.length ?? 0
  const collapsePreviewMin = (ops ?? []).reduce((s, op) => s + (op.durationMin ?? 0), 0)

  return (
    <div>
      <div className="row collapse-row" onClick={() => setOpen((v) => !v)}>
        {cycle.title}
        <span className="r-end">
          {cycle.paused && <span className="chip warn">на паузе</span>}
          {ops && ops.length === 0 && <span className="chip warn">без операций</span>}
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
            <span className="f-l">Профили</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {PROFILES.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`btn${cycle.profiles.includes(p) ? ' p' : ''}`}
                  onClick={() =>
                    patch({
                      profiles: cycle.profiles.includes(p)
                        ? cycle.profiles.filter((x) => x !== p)
                        : [...cycle.profiles, p],
                    })
                  }
                >
                  {PROFILE_LABEL[p]}
                </button>
              ))}
            </div>
            <div className="r-sub" style={{ marginTop: 4 }}>
              {cycle.profiles.length === 0
                ? 'во всех профилях'
                : `только в профилях: ${cycle.profiles.map((p) => PROFILE_LABEL[p]).join(', ')}`}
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

          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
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
            <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={cycle.collapseOnToday}
                onChange={(e) => patch({ collapseOnToday: e.target.checked })}
              />
              фоновое дело
            </label>
            {cycle.collapseOnToday && collapsePreviewCount > 0 && (
              <div className="r-sub" style={{ marginTop: 4 }}>
                свернётся в «{cycle.title} · {collapsePreviewCount} {collapsePreviewCount === 1 ? 'дело' : 'дел'} · {collapsePreviewMin} мин»
              </div>
            )}
          </div>

          <div>
            <div className="card-h" style={{ marginBottom: 6 }}>
              <h3>Операции</h3>
            </div>
            {ops && ops.length > 0 ? (
              ops.map((op) => (
                <CycleOpRow key={op.id} op={op} windows={windows ?? []} cycleWindow={cycle.window} />
              ))
            ) : (
              <div className="empty" style={{ padding: '6px 0' }}>
                Операций нет — цикл никогда не покажет ничего на «Сегодня», пока не появится хотя бы одна
              </div>
            )}
            <NewCycleOpForm
              cycleId={cycle.id}
              nextIdx={ops?.length ?? 0}
              windows={windows ?? []}
              cycleWindow={cycle.window}
            />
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

function CycleOpRow({
  op,
  windows,
  cycleWindow,
}: {
  op: CycleOp
  windows: DayWindow[]
  cycleWindow: WindowCode | null
}) {
  const [title, setTitle] = useState(op.title)
  const [duration, setDuration] = useState(op.durationMin === null ? '' : String(op.durationMin))
  const [saved, flash] = useSavedFlash()

  async function saveTitle() {
    if (title !== op.title) {
      await updateCycleOp(op.id, { title })
      flash()
    }
  }
  async function saveDuration() {
    const n = duration === '' ? null : Number(duration)
    if (n !== op.durationMin) {
      await updateCycleOp(op.id, { durationMin: n })
      flash()
    }
  }

  const inheritedTitle = windows.find((w) => w.code === cycleWindow)?.title ?? 'в любое время'

  return (
    <div className="row" style={{ padding: '4px 0' }}>
      <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} style={{ maxWidth: 220 }} />
      <span className="r-end">
        {saved && <span className="chip ok">сохранено</span>}
        <select
          value={op.window ?? ''}
          onChange={(e) => updateCycleOp(op.id, { window: e.target.value || null })}
        >
          <option value="">{inheritedTitle} (унаследовано)</option>
          {windows.map((w) => (
            <option key={w.code} value={w.code}>{w.title}</option>
          ))}
        </select>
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

function NewCycleOpForm({
  cycleId,
  nextIdx,
  windows,
  cycleWindow,
}: {
  cycleId: string
  nextIdx: number
  windows: DayWindow[]
  cycleWindow: WindowCode | null
}) {
  const [title, setTitle] = useState('')
  const [window, setWindow] = useState('')

  const inheritedTitle = windows.find((w) => w.code === cycleWindow)?.title ?? 'в любое время'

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
      window: window || null,
    })
    setTitle('')
    setWindow('')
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
      <select value={window} onChange={(e) => setWindow(e.target.value)}>
        <option value="">{inheritedTitle} (унаследовано)</option>
        {windows.map((w) => (
          <option key={w.code} value={w.code}>{w.title}</option>
        ))}
      </select>
      <button className="btn" type="submit">+</button>
    </form>
  )
}
