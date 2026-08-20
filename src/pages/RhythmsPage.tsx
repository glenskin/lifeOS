import { useMemo, useState } from 'react'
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
  Place,
  WindowCode,
  Zone,
} from '../db/schema'
import {
  updateEnergyCarryOps,
  listWindows,
  updateWindow,
  setWindowBoundary,
  createCycle,
  updateCycle,
  deleteCycle,
  createCycleOp,
  updateCycleOp,
  deleteCycleOp,
  triggerOccasionInstance,
  resetAndReseed,
  ensureDayForDate,
} from '../db/repo'
import {
  getEnergyCarryOps,
  describeCyclePeriodicity,
  systemToday,
  computeProfileComposition,
} from '../db/computed'
import type { ProfileCompositionRow } from '../db/computed'
import { ZonesTab } from './ZonesTab'

const ENERGY_TYPES: EnergyType[] = ['умственный', 'физический', 'социальный']
// Дистанция убрана из списка (задача 9, п. 2.3): это не профиль дня,
// а отдельная ось «сколько я готов общаться», которая совмещается с
// любым профилем — механики для неё пока нет, тип DayProfile её не
// теряет, просто выбор в интерфейсе больше не предлагается.
const PROFILES: DayProfile[] = ['буднидома', 'будниофис', 'выходные', 'отпуск']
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

type Tab = 'окна' | 'циклы' | 'энергия' | 'зоны'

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

  async function resetDemo() {
    if (
      window.confirm(
        'Стереть все данные и пересоздать демо-набор? Отменить нельзя — это прототип, живых данных в базе нет.',
      )
    ) {
      await resetAndReseed()
    }
  }

  return (
    <main className="main">
      <div className="top">
        <div>
          <div className="eyebrow">Уровень β · режим</div>
          <h1>Режим дня и циклы</h1>
          <div className="sub">Числа на «Сегодня» — ввод отсюда, а не догадка</div>
        </div>
        {/* Задача 9, п. 0.2: seed() досевает только пустые таблицы — циклы
            новых задач молча не доезжали в частично заполненную базу.
            Явный сброс закрывает дыру, пока это прототип без чужих данных. */}
        <button type="button" className="btn" onClick={() => void resetDemo()}>
          Сбросить и пересоздать демо-данные
        </button>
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
        <button type="button" className={tab === 'зоны' ? 'on' : ''} onClick={() => setTab('зоны')}>
          Зоны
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
      {tab === 'зоны' && <ZonesTab />}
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
  const day = useLiveQuery(() => systemToday().then((d) => db.days.get(d)), [])
  // Один развёрнутый профиль одновременно — тот же приём, что у циклов
  // (задача 8, п. 1.1): экран профиля (задача 9, часть 2) открывается по
  // клику на строку, а не отдельным переходом.
  const [openProfile, setOpenProfile] = useState<DayProfile | null>(null)

  async function activate(profile: DayProfile) {
    const onDate = await systemToday()
    await ensureDayForDate(onDate)
    await db.days.update(onDate, { profile })
  }

  return (
    <div className="card">
      <div className="card-h">
        <h3>Профили дня</h3>
      </div>
      <div className="note" style={{ marginBottom: 10 }}>
        Профили расходятся не вместимостью окон — она у всех одна и та же, длина окна.
        Разница в том, какие циклы в профиле идут: наём и дорога появляются в «будни в
        офисе», исчезают в «будни дома».
      </div>
      {PROFILES.map((p) => (
        <div key={p}>
          <div
            className="row collapse-row"
            onClick={() => setOpenProfile((v) => (v === p ? null : p))}
          >
            {PROFILE_LABEL[p]}
            <span className="r-end">
              {day?.profile === p && <span className="chip on">активен сегодня</span>}
              <button
                className="btn"
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  void activate(p)
                }}
              >
                сделать активным
              </button>
              <span className="car">{openProfile === p ? '▾' : '▸'}</span>
            </span>
          </div>
          {openProfile === p && <ProfileComposition profile={p} />}
        </div>
      ))}
    </div>
  )
}

/**
 * Состав профиля (задача 9, часть 2) — показывает, какие циклы идут в
 * этом профиле, но пишет при переключении в список профилей цикла:
 * хранение остаётся у цикла, 15 записей вместо 60 пересечений (§2.1).
 */
function ProfileComposition({ profile }: { profile: DayProfile }) {
  const windows = useLiveQuery(() => computeProfileComposition(profile), [profile])

  async function toggle(row: ProfileCompositionRow) {
    let next: DayProfile[]
    if (row.applies) {
      next = row.profiles.length === 0 ? PROFILES.filter((p) => p !== profile) : row.profiles.filter((p) => p !== profile)
    } else {
      const added = [...row.profiles, profile]
      next = PROFILES.every((p) => added.includes(p)) ? [] : added
    }
    await updateCycle(row.cycleId, { profiles: next })
  }

  function whereElse(rowProfiles: DayProfile[]): string {
    if (rowProfiles.length === 0) return 'каждый день'
    if (rowProfiles.length === 1) return rowProfiles[0] === profile ? 'только здесь' : `только в «${PROFILE_LABEL[rowProfiles[0]]}»`
    return rowProfiles.map((p) => PROFILE_LABEL[p]).join(', ')
  }

  if (!windows) return null
  const totalOccupied = windows.reduce((s, w) => s + w.occupiedMin, 0)
  const totalCapacity = windows.reduce((s, w) => s + w.totalMin, 0)

  return (
    <div style={{ paddingLeft: 20, margin: '4px 0 14px' }}>
      {windows.map((w) => (
        <div key={w.code} style={{ marginBottom: 10 }}>
          <div className="win-h">
            {w.title}
            <span className="r-end mono" style={{ fontSize: 11 }}>
              занято {w.occupiedMin} из {w.totalMin}
            </span>
          </div>
          {w.rows.length > 0 ? (
            w.rows.map((row) => (
              <div
                key={`${row.cycleId}-${row.title}`}
                className="row"
                style={{ padding: '4px 0', opacity: row.applies ? 1 : 0.5 }}
              >
                {row.title}
                <span className="r-end">
                  {row.durationMin !== null && <span>{row.durationMin} мин</span>}
                  <button
                    type="button"
                    className={`btn${row.applies ? ' p' : ''}`}
                    style={{ padding: '2px 8px', fontSize: 11 }}
                    onClick={() => void toggle(row)}
                  >
                    {row.applies ? '●' : '○'}
                  </button>
                  <span className="r-sub">{whereElse(row.profiles)}</span>
                </span>
              </div>
            ))
          ) : (
            <div className="empty" style={{ padding: '4px 0' }}>пусто</div>
          )}
        </div>
      ))}
      <div className="r-sub mono" style={{ marginTop: 6 }}>
        Всего занято {totalOccupied} мин, свободно {totalCapacity - totalOccupied}
      </div>
    </div>
  )
}

/* ────────────────────────────────────────────────────────────
   Окна (задача 7, часть 1). Ровно четыре, фиксированные сидом — здесь
   только правка title и границ, ни создания, ни удаления: длина окна и
   есть его вместимость, а не занятие, четыре окна вместе обязаны
   покрывать сутки без дыр (см. setWindowBoundary в repo.ts).
   ──────────────────────────────────────────────────────────── */

function WindowsSection() {
  const windows = useLiveQuery(() => listWindows(), [])

  return (
    <div className="card">
      <div className="card-h">
        <h3>Окна</h3>
      </div>
      <div className="note" style={{ marginBottom: 10 }}>
        Правка границы двигает и соседнее окно — сутки всегда покрыты целиком, без дыр.
      </div>
      {windows && windows.length > 0 ? (
        windows.map((w) => <WindowRow key={w.code} window={w} />)
      ) : (
        <div className="empty">Окна ещё не засеяны</div>
      )}
    </div>
  )
}

function WindowRow({ window: w }: { window: DayWindow }) {
  const [title, setTitle] = useState(w.title)
  const [start, setStart] = useState(w.start)
  const [end, setEnd] = useState(w.end)
  const [saved, flash] = useSavedFlash()

  async function saveTitle() {
    if (title !== w.title) {
      await updateWindow(w.code, { title })
      flash()
    }
  }
  async function saveStart() {
    if (start !== w.start) {
      await setWindowBoundary(w.code, 'start', start)
      flash()
    }
  }
  async function saveEnd() {
    if (end !== w.end) {
      await setWindowBoundary(w.code, 'end', end)
      flash()
    }
  }

  return (
    <div className="row">
      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={saveTitle}
        style={{ maxWidth: 160 }}
      />
      <span className="r-end">
        {saved && <span className="chip ok">сохранено</span>}
        <input type="time" value={start} onChange={(e) => setStart(e.target.value)} onBlur={saveStart} style={{ width: 110 }} />
        <span className="r-sub">–</span>
        <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} onBlur={saveEnd} style={{ width: 110 }} />
      </span>
    </div>
  )
}

/* ────────────────────────────────────────────────────────────
   Циклы
   ──────────────────────────────────────────────────────────── */

/** Сводная фраза для секции «Когда»: периодичность + профили одним предложением (задача 8, п. 1.3). */
function describeCycleWhen(cycle: Pick<Cycle, 'periodicity' | 'profiles'>): string {
  const profileText =
    cycle.profiles.length === 0
      ? 'во всех профилях'
      : `только в профилях: ${cycle.profiles.map((p) => PROFILE_LABEL[p]).join(', ')}`
  return `${describeCyclePeriodicity(cycle)} ${profileText}`
}

/** Окно в свёрнутой строке цикла (задача 8, п. 1.1): своё окно, унаследованное от операций или «в любое время». */
function cycleWindowLabel(cycle: Cycle, ops: CycleOp[] | undefined, windows: DayWindow[]): string {
  if (cycle.window) return windows.find((w) => w.code === cycle.window)?.title ?? cycle.window
  if ((ops ?? []).some((op) => op.window !== null)) return 'по операциям'
  return 'в любое время'
}

function CyclesSection() {
  const cycles = useLiveQuery(() => db.cycles.toArray(), [])
  const directives = useLiveQuery(() => db.directives.toArray(), [])
  const zones = useLiveQuery(() => db.zones.toArray(), [])
  const windows = useLiveQuery(() => listWindows(), [])
  const [creating, setCreating] = useState(false)
  // Развёрнут одновременно только один цикл (задача 8, п. 1.1) — состояние
  // на уровне секции, а не у каждого CycleEditor по отдельности.
  const [openId, setOpenId] = useState<string | null>(null)

  // Группировка по директиве (задача 8, п. 1.2): плоский список из
  // одиннадцати циклов не читается, пользователь не видит родство «Быта»
  // и «Стирки». Группирует директива, не цикл-контейнер — см. Циклы.md
  // #ОДИН_ЦИКЛ_—_ОДИН_РИТМ.
  const groups = useMemo(() => {
    if (!cycles) return []
    const byDirective = new Map<number, Cycle[]>()
    for (const c of cycles) {
      byDirective.set(c.directiveId, [...(byDirective.get(c.directiveId) ?? []), c])
    }
    return [...byDirective.entries()]
      .map(([directiveId, list]) => ({
        directiveId,
        name: directives?.find((d) => d.id === directiveId)?.name ?? '—',
        list,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  }, [cycles, directives])

  return (
    <div className="card">
      <div className="card-h">
        <h3>Циклы</h3>
        <button className="btn" type="button" onClick={() => setCreating((v) => !v)}>
          {creating ? 'отмена' : '+ новый цикл'}
        </button>
      </div>
      {creating && (
        <NewCycleForm directives={directives ?? []} zones={zones ?? []} onDone={() => setCreating(false)} />
      )}
      {groups.length > 0 ? (
        groups.map((g) => (
          <div key={g.directiveId} style={{ marginBottom: 14 }}>
            <div className="f-l" style={{ margin: '10px 0 2px' }}>{g.name}</div>
            {g.list.map((c) => (
              <CycleEditor
                key={c.id}
                cycle={c}
                directives={directives ?? []}
                zones={zones ?? []}
                windows={windows ?? []}
                open={openId === c.id}
                onToggle={() => setOpenId((v) => (v === c.id ? null : c.id))}
              />
            ))}
          </div>
        ))
      ) : (
        !creating && <div className="empty">Циклов пока нет</div>
      )}
    </div>
  )
}

function NewCycleForm({
  directives,
  zones,
  onDone,
}: {
  directives: Directive[]
  zones: Zone[]
  onDone: () => void
}) {
  const [title, setTitle] = useState('')
  const [directiveId, setDirectiveId] = useState<number | ''>('')
  const [zoneId, setZoneId] = useState('')
  const availableZones = zones.filter((z) => z.directiveId === directiveId)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || directiveId === '' || !zoneId) return
    await createCycle({
      directiveId,
      zoneId,
      code: title.trim().slice(0, 2).toLowerCase(),
      title: title.trim(),
      periodicity: { kind: 'без_ограничения' },
      window: null,
      dependsOnCycleId: null,
      tracked: false,
      placeId: null,
      paused: false,
      collapseOnToday: false,
      profiles: [],
    })
    setTitle('')
    setZoneId('')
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
          <select
            id="nc-directive"
            value={directiveId}
            onChange={(e) => {
              setDirectiveId(Number(e.target.value))
              setZoneId('')
            }}
          >
            <option value="" disabled>Выбрать</option>
            {directives.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="f-l" htmlFor="nc-zone">Зона</label>
          <select
            id="nc-zone"
            value={zoneId}
            onChange={(e) => setZoneId(e.target.value)}
            disabled={directiveId === ''}
          >
            <option value="" disabled>
              {directiveId === '' ? 'сначала директива' : availableZones.length ? 'выбрать' : 'зон нет'}
            </option>
            {availableZones.map((z) => (
              <option key={z.id} value={z.id}>{z.name}</option>
            ))}
          </select>
        </div>
      </div>
      <button className="btn p" type="submit" disabled={!title.trim() || directiveId === '' || !zoneId}>
        Создать
      </button>
    </form>
  )
}

function CycleEditor({
  cycle,
  directives,
  zones,
  windows,
  open,
  onToggle,
}: {
  cycle: Cycle
  directives: Directive[]
  zones: Zone[]
  windows: DayWindow[]
  open: boolean
  onToggle: () => void
}) {
  const ops = useLiveQuery(() => db.cycleOps.where('cycleId').equals(cycle.id).sortBy('idx'), [cycle.id])
  const places = useLiveQuery(() => db.places.toArray(), [])
  const availableZones = zones.filter((z) => z.directiveId === cycle.directiveId)
  // Раскрывается по «ограничить профилями» (задача 8, п. 1.4) — по
  // умолчанию свёрнут, выбранные профили показываются тегами и без
  // раскрытия.
  const [profilesOpen, setProfilesOpen] = useState(false)

  async function patch(changes: Partial<Omit<Cycle, 'id'>>) {
    await updateCycle(cycle.id, changes)
  }

  function periodicityKind(): CyclePeriodicity['kind'] {
    return cycle.periodicity.kind
  }

  async function setKind(kind: CyclePeriodicity['kind']) {
    if (kind === 'без_ограничения') await patch({ periodicity: { kind } })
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
      <div className="row collapse-row" onClick={onToggle}>
        {cycle.title}
        <span className="r-end">
          <span>{describeCyclePeriodicity(cycle)} · {cycleWindowLabel(cycle, ops, windows)}</span>
          {cycle.paused && <span className="chip warn">на паузе</span>}
          {ops && ops.length === 0 && <span className="chip warn">без операций</span>}
          <CycleMenu onDelete={() => deleteCycle(cycle.id)} />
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
              {/* Смена директивы не сбрасывает зону автоматически — updateCycle
                  запрещает пустую зону (задача 9, п. 1.6: обязательна). Если
                  прежняя зона не подходит новой директиве, выбор ниже пуст —
                  это и есть подсказка выбрать новую. */}
            </div>
            <div>
              <label className="f-l">Зона</label>
              <select
                value={cycle.zoneId}
                onChange={(e) => patch({ zoneId: e.target.value })}
              >
                <option value="" disabled>{availableZones.length ? 'выбрать' : 'зон нет'}</option>
                {availableZones.map((z) => (
                  <option key={z.id} value={z.id}>{z.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="f-l">Окно</label>
              <select
                value={cycle.window ?? ''}
                onChange={(e) => patch({ window: e.target.value || null })}
              >
                {/* Задача 7, п. 6.6: если операции сами задают окно (как у
                    «Дороги» — «В офис»/«Домой»), пустой выбор здесь — не
                    незаполненное поле, а намеренное «смотри на операции». */}
                <option value="">
                  {(ops ?? []).some((op) => op.window !== null) ? 'задаётся у операций' : 'в любое время'}
                </option>
                {windows?.map((w) => (
                  <option key={w.code} value={w.code}>{w.title}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Когда (задача 8, п. 1.3) — периодичность и профили отвечают на
              один вопрос и стоят под общим заголовком: раньше это были два
              разных блока. */}
          <div className="field">
            <span className="f-l">Когда</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(['без_ограничения', 'дни_недели', 'interval', 'по_случаю'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`btn${periodicityKind() === k ? ' p' : ''}`}
                  onClick={() => setKind(k)}
                >
                  {/* Названия вариантов не переименовывать (задача 8, п. 1.5):
                      «без ограничения» — фактические дни задаёт профиль, а
                      «ежедневно» обещало бы то, чего не выполняет; «по
                      случаю» — термин из vault, противопоставлен «по
                      расписанию». */}
                  {k === 'без_ограничения' && 'без ограничения'}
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
                  onClick={() => { void systemToday().then((onDate) => triggerOccasionInstance(cycle.id, onDate)) }}
                >
                  Создать на сегодня
                </button>
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
              <span className="r-sub">{describeCycleWhen(cycle)}</span>
              {!profilesOpen &&
                cycle.profiles.map((p) => (
                  <span key={p} className="chip on">{PROFILE_LABEL[p]}</span>
                ))}
              <button
                type="button"
                className="btn"
                style={{ padding: '2px 8px', fontSize: 11 }}
                onClick={() => setProfilesOpen((v) => !v)}
              >
                {profilesOpen ? 'скрыть профили' : 'ограничить профилями…'}
              </button>
            </div>
            {/* Компактный выбор профилей (задача 8, п. 1.4): по умолчанию
                «во всех профилях», пять кнопок ради умолчания занимали
                место — раскрывается по клику, выбранные видны и без
                раскрытия (тегами выше). */}
            {profilesOpen && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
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
            )}
          </div>

          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input type="checkbox" checked={cycle.tracked} onChange={(e) => patch({ tracked: e.target.checked })} />
              отслеживание (баллы)
            </label>
          </div>

          {/* Формулировка размыкателя (задача 9, п. 1.7): «цикл не работает —
              оставить или убрать?», не «вы пропустили N раз» — пропуск не
              проступок, это данные. */}
          {cycle.paused && (
            <div className="hint">
              Цикл не работает — оставить или убрать?
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <button type="button" className="btn" onClick={() => patch({ paused: false })}>
                  оставить
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void deleteCycleWithConfirm(() => deleteCycle(cycle.id))}
                >
                  убрать
                </button>
              </div>
            </div>
          )}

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
            {/* Подсказка про общий ритм — один раз здесь, не при каждом
                добавлении операции (задача 8, п. 1.6). */}
            <div className="note" style={{ marginBottom: 8 }}>
              У операций цикла общий ритм. Если ритмы разные — заведите отдельный цикл.
            </div>
            {ops && ops.length > 0 ? (
              ops.map((op) => (
                <CycleOpRow
                  key={op.id}
                  op={op}
                  windows={windows ?? []}
                  places={places ?? []}
                  cycleWindow={cycle.window}
                  cyclePlaceId={cycle.placeId}
                />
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
              places={places ?? []}
              cycleWindow={cycle.window}
              cyclePlaceId={cycle.placeId}
            />
          </div>
        </div>
      )}
    </div>
  )
}

/** Меню действий цикла (задача 8, п. 1.8): «Удалить цикл» перестаёт быть большой красной кнопкой внизу формы. */
function CycleMenu({ onDelete }: { onDelete: () => void }) {
  const [open, setOpen] = useState(false)

  return (
    <span
      className="menu"
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button type="button" className="menu-btn" aria-label="Меню цикла" onClick={() => setOpen((v) => !v)}>
        ⋮
      </button>
      {open && (
        <div className="menu-list">
          <button
            type="button"
            className="menu-item bad"
            onClick={() => {
              setOpen(false)
              void deleteCycleWithConfirm(onDelete)
            }}
          >
            Удалить цикл
          </button>
        </div>
      )}
    </span>
  )
}

/** Подтверждение — цикл вместе с шаблонными операциями удаляется без возможности отмены (см. repo.ts#deleteCycle). */
async function deleteCycleWithConfirm(onDelete: () => void) {
  if (window.confirm('Удалить цикл вместе с операциями шаблона? Экземпляры дней останутся в истории.')) {
    onDelete()
  }
}

function CycleOpRow({
  op,
  windows,
  places,
  cycleWindow,
  cyclePlaceId,
}: {
  op: CycleOp
  windows: DayWindow[]
  places: Place[]
  cycleWindow: WindowCode | null
  cyclePlaceId: string | null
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
  const inheritedPlace = places.find((p) => p.id === cyclePlaceId)?.name ?? 'без места'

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
        <select
          value={op.placeId ?? ''}
          onChange={(e) => updateCycleOp(op.id, { placeId: e.target.value || null })}
        >
          <option value="">{inheritedPlace} (унаследовано)</option>
          {places.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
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
  places,
  cycleWindow,
  cyclePlaceId,
}: {
  cycleId: string
  nextIdx: number
  windows: DayWindow[]
  places: Place[]
  cycleWindow: WindowCode | null
  cyclePlaceId: string | null
}) {
  const [title, setTitle] = useState('')
  const [window, setWindow] = useState('')
  const [placeId, setPlaceId] = useState('')

  const inheritedTitle = windows.find((w) => w.code === cycleWindow)?.title ?? 'в любое время'
  const inheritedPlace = places.find((p) => p.id === cyclePlaceId)?.name ?? 'без места'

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
      placeId: placeId || null,
    })
    setTitle('')
    setWindow('')
    setPlaceId('')
  }

  // Только название до ввода (задача 8, п. 1.7): пустая строка раньше
  // тянула два выпадающих списка с «унаследовано» и выглядела как
  // заполненная запись. Окно и место раскрываются после ввода названия.
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
      <input
        type="text"
        placeholder="Новая операция шаблона"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        style={{ flex: '1 1 auto' }}
      />
      {title.trim() !== '' && (
        <>
          <select value={window} onChange={(e) => setWindow(e.target.value)}>
            <option value="">{inheritedTitle} (унаследовано)</option>
            {windows.map((w) => (
              <option key={w.code} value={w.code}>{w.title}</option>
            ))}
          </select>
          <select value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
            <option value="">{inheritedPlace} (унаследовано)</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </>
      )}
      <button className="btn" type="submit">+</button>
    </form>
  )
}
