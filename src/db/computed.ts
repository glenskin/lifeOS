/**
 * Вычисляемые поля.
 *
 * Половина того, что видно на экранах, не хранится, а считается:
 * бюджет дня, обеспеченность цели, здоровье цели, прогресс отношений,
 * суммарный расход процедуры. Хранить их — значит рассинхронизировать.
 */

import { db, LIMITS } from './schema'
import type {
  Checkpoint,
  Cycle,
  CycleInstance,
  DayProfile,
  EnergyType,
  Goal,
  GoalStatus,
  Influence,
  Operation,
  Place,
  Procedure,
  Contact,
  WindowCode,
  ResourceNeed,
} from './schema'
import { systemDateFor } from './date'

const ENERGY_TYPES: EnergyType[] = ['физический', 'умственный', 'социальный']

/* ────────────────────────────────────────────────────────────
   Бюджет дня. Циклы вычитаются первыми, цели — из остатка
   (см. Энергия.md#ЦИКЛЫ_ВЫЧИТАЮТСЯ_ПЕРВЫМИ, Циклы.md#ЦИКЛ_В_БЮДЖЕТЕ).
   Порядок множителей фиксирован: переносимость → профиль → состояние.
   ──────────────────────────────────────────────────────────── */

/** Одна проекция бюджета — либо по всему запланированному, либо только по сделанному (см. задача 7, часть 5). */
export interface EnergyTypeBudgetSlice {
  byCycles: number
  byGoals: number
  /** total − byCycles − byGoals, не меньше нуля. */
  free: number
}

export interface EnergyTypeBudget {
  type: EnergyType
  /** carryOps × 2 × профиль × состояние, округлено; дистанция3 обнуляет социальный. */
  total: number
  /**
   * По всем операциям, поставленным на день, независимо от статуса —
   * то, что проверяет планировщик (см. checkPlanCapacity). Раньше это
   * был единственный расчёт budget; имя не изменилось, только появился
   * рядом actual.
   */
  planned: EnergyTypeBudgetSlice
  /**
   * Только по операциям со статусом «выполнена» — то, что показывает
   * отчёт о дне (задача 7, п. 5): в субботу утром пять бытовых дел ещё
   * не отмечены, и если считать только сделанное, бюджет выглядит
   * свободнее, чем есть на самом деле.
   */
  actual: EnergyTypeBudgetSlice
}

interface EnergyTypeBudgetDetail extends EnergyTypeBudget {
  /** Названия отслеживаемых циклов, занявших этот тип сегодня (по planned) — для формулировки отказа. */
  cycleTitles: string[]
  /**
   * Операции (цели и циклов), заплативших в этот тип сегодня — для
   * describeBudgetOverflow (задача 9, часть 4): нужен конкретный
   * заголовок операции, а не только название цикла, как у cycleTitles.
   * Стоимость 0 не включается — она не может быть виновником переполнения.
   */
  contributors: { title: string; cost: number; done: boolean }[]
}

/**
 * Модификатор стоимости места (см. Энергия.md#СЕНСОРНАЯ_НАГРУЗКА, задача
 * 5, часть 4): каждый фактор нагрузки в справочнике места даёт +1 —
 * список factors единственный источник правды, отдельного числа рядом с
 * ним больше нет. Разбивка по факторам — для бейджа в строке операции
 * («сенсорно +1 · социально +1»), не только итоговая сумма.
 */
const FACTOR_LABELS: Record<string, string> = {
  'сенсорная перегрузка': 'сенсорно',
  'социальное напряжение': 'социально',
  'переключение контекстов': 'контексты',
  неопределённость: 'неопределённость',
}

export interface PlaceFactorBonus {
  total: number
  parts: { label: string; value: number }[]
}

export function placeFactorBonus(place: Place | null): PlaceFactorBonus {
  const parts = (place?.factors ?? []).map((f) => ({ label: FACTOR_LABELS[f] ?? f, value: 1 }))
  return { total: parts.reduce((s, p) => s + p.value, 0), parts }
}

/**
 * Потолок стоимости 3 сохраняется даже с модификатором места (см.
 * Энергия.md, задача 5, п. 4.2). Экспортируется — свёртка на «Сегодня»
 * (задача 7, п. 3.2) считает им же суммарную стоимость свёрнутой строки.
 */
export function operationTotalCost(op: Pick<Operation, 'energyCost'>, place: Place | null): number {
  return Math.min(3, op.energyCost + placeFactorBonus(place).total)
}

/**
 * Три типа выводятся из уже заполненных полей — только физический
 * отмечается явно через Operation.effort, потому что усилие не
 * оставляет следа ни в виде операции, ни в месте (см. Энергия.md,
 * раздел «Почему физический нельзя вывести»).
 *
 * energyTypeOverride — последний фолбэк перед дефолтным «умственный»
 * (см. задача 4, часть 4): каскад молчаливо сваливал в умственный всё
 * нераспознанное, включая физически ощутимые дела вроде «приготовить
 * рагу» — а умственный самый дефицитный тип. Приоритет правил не
 * меняется, override работает только когда ни одно из них не сработало.
 *
 * Сенсорная перегрузка больше не тип, а модификатор стоимости места
 * (см. placeFactorBonus, задача 5, часть 4) — у него не было
 * собственного источника, он выводился только из места.
 */
export function deriveEnergyType(
  operation: Pick<Operation, 'kind' | 'effort'> & { energyTypeOverride?: EnergyType | null },
  place: Place | null,
): EnergyType {
  if (operation.effort) return 'физический'
  if (operation.kind === 'контакт' || place?.factors.includes('социальное напряжение')) {
    return 'социальный'
  }
  if (operation.energyTypeOverride) return operation.energyTypeOverride
  return 'умственный'
}

/**
 * Верно только когда каскад в deriveEnergyType непременно свалится в
 * дефолтное «умственный» — т.е. ни один из первых признаков не
 * сработал. Форма операции использует это, чтобы решить, спрашивать
 * ли тип явно (см. задача 4, п. 4.1).
 */
export function cascadeFallsThrough(
  operation: Pick<Operation, 'kind' | 'effort'>,
  place: Place | null,
): boolean {
  if (operation.effort) return false
  if (operation.kind === 'контакт' || place?.factors.includes('социальное напряжение')) return false
  return true
}

/** Настройки переносимости — ввод пользователя (см. задача 4, п. 1.1), не догадка из LIMITS. */
export async function getEnergyCarryOps(): Promise<Record<EnergyType, number>> {
  const settings = await db.settings.get('singleton')
  return settings?.energyCarryOps ?? LIMITS.energyCarryOps
}

/**
 * excludeOperationId — при перепроверке уже запланированной операции
 * (например, при росте её стоимости) её собственная старая запись
 * не должна засчитаться дважды: один раз как «уже стоит», второй —
 * как кандидат с новым значением. Действует только на операции целей:
 * циклы через эту проверку не идут (см. checkPlanCapacity).
 *
 * Не создаёт экземпляры циклов сама — это побочный эффект, ему место
 * в ensureInstances (repo.ts), а не в вычисляемом поле. Если на дату
 * экземпляры ещё не сгенерированы, byCycles за неё будет 0 — сначала
 * вызывается ensureInstances, computeDayBudget только читает.
 */
async function computeDayBudgetDetailed(
  onDate: string,
  excludeOperationId?: string,
): Promise<EnergyTypeBudgetDetail[]> {
  const day = await db.days.get(onDate)
  const profile = day?.profile ?? 'буднидома'
  const state = day?.state ?? 'обычное'
  const carryOps = await getEnergyCarryOps()

  const places = await db.places.toArray()
  const placeById = new Map(places.map((p) => [p.id, p]))
  const placeOf = (op: Pick<Operation, 'placeId'>) =>
    op.placeId ? (placeById.get(op.placeId) ?? null) : null

  // Цели: операции планового дня, не принадлежащие циклу.
  const goalOps = (await db.operations.where('plannedFor').equals(onDate).toArray()).filter(
    (op) => op.id !== excludeOperationId && op.cycleDayId === null,
  )

  // Циклы: операции всех экземпляров на эту дату — tracked больше не
  // решает, участвует ли цикл в бюджете (см. задача 3, п. 1.2): эту
  // работу теперь делает стоимость операции (у большинства бытовых
  // циклов — 0). Пропущенная сегодня операция (overrideKind = 'пропуск')
  // бюджет не занимает — она фактически не идёт (см. Циклы.md#ЦИКЛ_В_БЮДЖЕТЕ).
  const instances = await db.cycleInstances.where('onDate').equals(onDate).toArray()
  const cycles = instances.length ? await db.cycles.bulkGet(instances.map((i) => i.cycleId)) : []
  const cycleById = new Map(cycles.filter((c): c is Cycle => Boolean(c)).map((c) => [c.id, c]))
  const cycleIdByInstanceId = new Map(instances.map((i) => [i.id, i.cycleId]))
  const instanceIds = instances.map((i) => i.id)
  const cycleOps = instanceIds.length
    ? (await db.operations.where('cycleDayId').anyOf(instanceIds).toArray()).filter(
        (op) => op.overrideKind !== 'пропуск',
      )
    : []

  const isDone = (op: Operation) => op.status === 'выполнена'

  return ENERGY_TYPES.map((type) => {
    const rawTotal = Math.round(
      carryOps[type] *
        2 *
        LIMITS.dayProfileEnergyMultiplier[profile] *
        LIMITS.stateMultiplier[state][type],
    )
    // дистанция3: социальный пул = 0 независимо от остальных множителей.
    const total = profile === 'дистанция3' && type === 'социальный' ? 0 : rawTotal

    const goalsInType = goalOps.filter((op) => deriveEnergyType(op, placeOf(op)) === type)
    const byGoals = goalsInType.reduce((s, op) => s + operationTotalCost(op, placeOf(op)), 0)

    const cyclesInType = cycleOps.filter((op) => deriveEnergyType(op, placeOf(op)) === type)
    const byCycles = cyclesInType.reduce((s, op) => s + operationTotalCost(op, placeOf(op)), 0)

    const planned: EnergyTypeBudgetSlice = {
      byCycles,
      byGoals,
      free: Math.max(0, total - byCycles - byGoals),
    }

    // Отчёт о дне (задача 7, п. 5) — только сделанное: не фильтр по
    // источнику, а по op.status === 'выполнена' поверх тех же множеств.
    const doneGoals = goalsInType.filter(isDone)
    const doneCycles = cyclesInType.filter(isDone)
    const actualByGoals = doneGoals.reduce((s, op) => s + operationTotalCost(op, placeOf(op)), 0)
    const actualByCycles = doneCycles.reduce((s, op) => s + operationTotalCost(op, placeOf(op)), 0)
    const actual: EnergyTypeBudgetSlice = {
      byCycles: actualByCycles,
      byGoals: actualByGoals,
      free: Math.max(0, total - actualByCycles - actualByGoals),
    }

    // Виновник — цикл, который реально что-то стоит в этом типе (по
    // planned). Стоимость 0 — норма для большинства бытовых циклов (см.
    // задача 3, п. 1.1) и не делает их виновниками исчерпания.
    const costByCycle = new Map<string, number>()
    for (const op of cyclesInType) {
      const cycleId = op.cycleDayId ? cycleIdByInstanceId.get(op.cycleDayId) : undefined
      if (!cycleId) continue
      costByCycle.set(cycleId, (costByCycle.get(cycleId) ?? 0) + operationTotalCost(op, placeOf(op)))
    }
    const cycleTitles = [...costByCycle.entries()]
      .filter(([, cost]) => cost > 0)
      .map(([cycleId]) => cycleById.get(cycleId)?.title)
      .filter((t): t is string => Boolean(t))

    const contributors = [...goalsInType, ...cyclesInType]
      .map((op) => ({ title: op.title, cost: operationTotalCost(op, placeOf(op)), done: isDone(op) }))
      .filter((c) => c.cost > 0)

    return { type, total, planned, actual, cycleTitles, contributors }
  })
}

/**
 * Разбивка по четырём типам расхода — не общий котёл, а четыре
 * отдельных (см. Энергия.md). Циклы вычтены первыми, свободное —
 * то, что осталось для планирования целей.
 */
export async function computeDayBudget(onDate: string): Promise<EnergyTypeBudget[]> {
  const detailed = await computeDayBudgetDetailed(onDate)
  return detailed.map(({ type, total, planned, actual }) => ({ type, total, planned, actual }))
}

/* ────────────────────────────────────────────────────────────
   Вместимость окна — время как второй ресурс планирования,
   отдельно от энергии (см. Время.md).

   Длительность и энергия — независимые ресурсы: выводить одну
   из другой значило бы свести их к одному, а разделение и есть
   смысл патча. Операции без durationMin остаются неизвестными
   по времени; их количество и грубая оценка (LIMITS.defaultDurationMin
   на каждую) считаются отдельно от твёрдо известных минут, и влияют
   только на предупреждение, а не на отказ.
   ──────────────────────────────────────────────────────────── */

export interface WindowCapacity {
  code: WindowCode
  title: string
  /** end − start минус пересечение полуночи (см. minutesBetween). Отдельного поля вместимости больше нет (задача 7, п. 1.1). */
  totalMin: number
  /** Сумма durationMin операций, у которых длительность известна. */
  plannedKnownMin: number
  /** Оценка по операциям без durationMin: их количество × LIMITS.defaultDurationMin. */
  plannedUnknownMin: number
  /** Сколько операций в окне не имеют указанной длительности. */
  unestimatedCount: number
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/**
 * Длина окна в минутах. «Ночь» пересекает полночь (22:00–08:00) — если
 * end раньше start по часам суток, окно продолжается на следующие сутки
 * (см. Время.md, задача 7, часть 1).
 */
export function minutesBetween(start: string, end: string): number {
  const s = toMinutes(start)
  const e = toMinutes(end)
  return e >= s ? e - s : 24 * 60 - s + e
}

/**
 * Окна для дня, в порядке отображения на «Сегодня» — по времени начала
 * (задача 7, часть 1.5): порядок больше не хранится отдельным полем,
 * он следует из границ. Окна фиксированы (четыре штуки), но сортировка
 * по start вместо жёсткого списка кодов работает и для гипотетического
 * пятого окна без изменений здесь (см. WindowCode в schema.ts).
 */
export async function computeWindowCapacity(
  onDate: string,
  excludeOperationId?: string,
): Promise<WindowCapacity[]> {
  const windows = (await db.windows.toArray()).sort(
    (a, b) => toMinutes(a.start) - toMinutes(b.start),
  )
  const ops = (await db.operations.where('plannedFor').equals(onDate).toArray()).filter(
    (op) => op.id !== excludeOperationId,
  )

  return windows.map((w) => {
    const inWindow = ops.filter((op) => op.window === w.code)
    const known = inWindow.filter((op) => op.durationMin !== null)
    const unknown = inWindow.filter((op) => op.durationMin === null)

    return {
      code: w.code,
      title: w.title,
      totalMin: minutesBetween(w.start, w.end),
      plannedKnownMin: known.reduce((sum, op) => sum + (op.durationMin ?? 0), 0),
      plannedUnknownMin: unknown.length * LIMITS.defaultDurationMin,
      unestimatedCount: unknown.length,
    }
  })
}

/**
 * Состав профиля по окнам (задача 9, часть 2) — не про конкретный день,
 * а про шаблон: какие операции циклов идут в этом профиле, а не что
 * поставлено на дату. Хранение состава остаётся у цикла (Cycle.profiles),
 * это чтение, а не отдельная сущность (см. Циклы.md#ЦИКЛ_И_ПРОФИЛЬ_ДНЯ,
 * задача 9, п. 2.1: 15 записей вместо 60 пересечений).
 *
 * Операции без окна (ни у операции, ни у цикла) сюда не попадают —
 * они не занимают вместимость ни одного окна, а вкладка профиля именно
 * про распределение по окнам (см. §2.2).
 */
export interface ProfileCompositionRow {
  cycleId: string
  title: string
  durationMin: number | null
  /** true — цикл идёт в запрошенном профиле сейчас; тумблер переключает именно это. */
  applies: boolean
  /** Сырой список профилей цикла — [] значит «во всех»; подпись формирует вызывающая сторона (PROFILE_LABEL — дело интерфейса, не вычисления). */
  profiles: DayProfile[]
}

export interface ProfileWindowComposition {
  code: WindowCode
  title: string
  totalMin: number
  /** Сумма durationMin строк с applies = true, известных (null не считается). */
  occupiedMin: number
  rows: ProfileCompositionRow[]
}

export async function computeProfileComposition(profile: DayProfile): Promise<ProfileWindowComposition[]> {
  const windows = (await db.windows.toArray()).sort((a, b) => toMinutes(a.start) - toMinutes(b.start))
  const cycles = (await db.cycles.toArray()).filter((c) => !c.paused)

  const byWindow = new Map<WindowCode, ProfileCompositionRow[]>()
  for (const cycle of cycles) {
    const windowCode = cycle.window
    if (!windowCode) continue
    const row: ProfileCompositionRow = {
      cycleId: cycle.id,
      title: cycle.title,
      durationMin: cycle.durationMin,
      applies: cycle.profiles.length === 0 || cycle.profiles.includes(profile),
      profiles: cycle.profiles,
    }
    byWindow.set(windowCode, [...(byWindow.get(windowCode) ?? []), row])
  }

  return windows.map((w) => {
    const rows = byWindow.get(w.code) ?? []
    const occupiedMin = rows
      .filter((r) => r.applies)
      .reduce((s, r) => s + (r.durationMin ?? 0), 0)
    return { code: w.code, title: w.title, totalMin: minutesBetween(w.start, w.end), occupiedMin, rows }
  })
}

/**
 * Текущий день системы (задача 7, п. 1.6): от него работают генерация
 * экземпляров циклов, отметки и бюджет. Время до начала окна «Утро»
 * относится к предыдущему дню — «Ночь» пересекает полночь, час ночи
 * должен показывать вчерашний день, а не создавать сегодняшний
 * преждевременно. Источник границы — DayWindow('утро').start, не
 * отдельная настройка: правка границы на /rhythms сразу же двигает и
 * день системы, без риска, что эти два числа разойдутся.
 */
export async function systemToday(now: Date = new Date()): Promise<string> {
  const morning = await db.windows.get('утро')
  const dayStartMin = morning ? toMinutes(morning.start) : 8 * 60
  return systemDateFor(now, dayStartMin)
}

const WEEKDAY_LOCATIVE = [
  'воскресеньям',
  'понедельникам',
  'вторникам',
  'средам',
  'четвергам',
  'пятницам',
  'субботам',
]

function pluralDays(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'день'
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return 'дня'
  return 'дней'
}

/**
 * Фраза о периодичности цикла — только форма, без профилей (задача 8,
 * п. 1.1/1.3): используется и в свёрнутой строке цикла (вместе с окном),
 * и как первая часть сводки «Когда» (вместе с профилями отдельной
 * функцией describeCycleWhen) — свёрнутой строке профиль не нужен, там
 * и так тесно.
 */
export function describeCyclePeriodicity(cycle: Pick<Cycle, 'periodicity'>): string {
  const { periodicity } = cycle
  switch (periodicity.kind) {
    case 'без_ограничения':
      return 'Каждый день'
    case 'дни_недели':
      return periodicity.days.length === 0
        ? 'Дни недели не выбраны'
        : `По ${periodicity.days.map((d) => WEEKDAY_LOCATIVE[d]).join('/')}`
    case 'interval':
      return `Не чаще чем раз в ${periodicity.minDays} ${pluralDays(periodicity.minDays)}`
    case 'по_случаю':
      return 'По случаю'
  }
}

/* ────────────────────────────────────────────────────────────
   Проверка при планировании. Операция встаёт в день, только
   если проходит обе проверки — по энергии и по времени.
   Отказ по времени опирается только на твёрдо известные минуты;
   риск от неоценённых операций — предупреждение, а не отказ.
   Отказ называет конкретную причину, а не общее «не влезает».
   ──────────────────────────────────────────────────────────── */

export interface PlanCheck {
  ok: boolean
  reason?: string
  /** Риск возможен только за счёт неоценённых операций — не блокирует. */
  warning?: string
}

/**
 * Ядро проверки, без обращения к БД за операцией: repo.ts вызывает
 * её и на createOperation, где сохранённого id ещё нет.
 *
 * Если у op есть id, он исключается из базовой нагрузки — иначе
 * перепроверка уже запланированной операции считала бы её собственный
 * текущий след в дне дважды (см. computeDayBudget/computeWindowCapacity).
 *
 * Операции цикла (cycleDayId ≠ null) через эту проверку не идут вовсе:
 * цикл не планируется — он идёт, у него якорь и периодичность, это уже
 * принятое обязательство (см. Циклы.md#ЦИКЛ_В_БЮДЖЕТЕ_И_В_ОКНАХ).
 */
export async function checkPlanCapacity(
  op: Pick<Operation, 'energyCost' | 'durationMin' | 'kind' | 'effort' | 'placeId' | 'cycleDayId'> & {
    id?: string
  },
  onDate: string,
  window: WindowCode,
): Promise<PlanCheck> {
  if (op.cycleDayId !== null) return { ok: true }

  const capacities = await computeWindowCapacity(onDate, op.id)
  const capacity = capacities.find((c) => c.code === window)
  if (!capacity) throw new Error(`Неизвестное окно ${window}`)

  const knownDuration = op.durationMin ?? 0
  const unknownDuration = op.durationMin === null ? LIMITS.defaultDurationMin : 0
  const knownTotal = capacity.plannedKnownMin + knownDuration

  if (knownTotal > capacity.totalMin) {
    return {
      ok: false,
      reason: `Не хватает ${knownTotal - capacity.totalMin} минут в окне «${capacity.title}»`,
    }
  }

  const budget = await computeDayBudgetDetailed(onDate, op.id)
  const place = op.placeId ? (await db.places.get(op.placeId)) ?? null : null
  const type = deriveEnergyType(op, place)
  const typeBudget = budget.find((t) => t.type === type)!
  if (typeBudget.planned.free < op.energyCost) {
    return { ok: false, reason: formatBudgetRefusal(type, typeBudget, budget) }
  }

  const possibleTotal = knownTotal + capacity.plannedUnknownMin + unknownDuration
  const unestimated = capacity.unestimatedCount + (op.durationMin === null ? 1 : 0)
  if (possibleTotal > capacity.totalMin) {
    return {
      ok: true,
      warning: `В окне «${capacity.title}» ${unestimated} операций без оценки длительности — возможно превышение`,
    }
  }

  return { ok: true }
}

export async function canPlanOperation(
  operationId: string,
  onDate: string,
  window: WindowCode,
): Promise<PlanCheck> {
  const op = await db.operations.get(operationId)
  if (!op) throw new Error(`Операция ${operationId} не найдена`)
  return checkPlanCapacity(op, onDate, window)
}

export interface TodayOperation {
  operation: Operation
  source: 'цель' | 'цикл'
  /** Только у цели — для строки «цель · название» (см. задача 5, п. 2.4). */
  goalTitle: string | null
  /** Только у цикла — для свёртки (см. задача 5, п. 5.3: флаг переехал с директивы на цикл). */
  cycleId: string | null
  cycleDirectiveId: number | null
  /**
   * Название директивы цикла — свёртка группируется по директиве, не по
   * циклу (задача 7, часть 3): «Быт» на «Сегодня» — это шесть циклов
   * одной директивы «Обеспечение комфорта», собранные в одну строку.
   */
  cycleDirectiveName: string | null
  cycleTitle: string | null
  cycleCollapseOnToday: boolean
  available: boolean
  /**
   * Минут до доступности — только когда известен точный момент
   * (предшественница выполнена, интервал тикает). null и при
   * available=true, и когда предшественница ещё не выполнена вовсе —
   * в последнем случае срок неизвестен, а не наступит скоро
   * (см. задача 4, п. 2.5).
   */
  availableInMin: number | null
}

/**
 * Доступна ли операция уже сейчас. С afterId = null — всегда да.
 * Иначе ждёт, пока предшественница будет выполнена, и — если задан
 * автономный интервал — пока не пройдёт notBeforeMin минут после её
 * доменного момента завершения (см. Время.md#АВТОНОМНЫЙ_ИНТЕРВАЛ,
 * задача 3, часть 3). doneAtTs у предшественницы отсутствует (легаси
 * или отметка без времени) — интервал не проверяем, чтобы не блокировать
 * операцию навсегда молча.
 */
export function isOperationAvailable(
  op: Pick<Operation, 'afterId' | 'notBeforeMin'>,
  predecessor: Pick<Operation, 'status' | 'doneAtTs'> | undefined,
  now: Date,
): boolean {
  if (!op.afterId) return true
  if (!predecessor || predecessor.status !== 'выполнена') return false
  if (!op.notBeforeMin || !predecessor.doneAtTs) return true
  const readyAt = Date.parse(predecessor.doneAtTs) + op.notBeforeMin * 60_000
  return now.getTime() >= readyAt
}

/**
 * Минут до готовности — null, если уже доступна или срок неизвестен
 * (предшественница ещё не выполнена). Используется вместе с
 * isOperationAvailable для строки «доступно через N мин» на «Сегодня».
 */
function minutesUntilAvailable(
  op: Pick<Operation, 'afterId' | 'notBeforeMin'>,
  predecessor: Pick<Operation, 'status' | 'doneAtTs'> | undefined,
  now: Date,
): number | null {
  if (!op.afterId || !predecessor || predecessor.status !== 'выполнена') return null
  if (!op.notBeforeMin || !predecessor.doneAtTs) return null
  const readyAt = Date.parse(predecessor.doneAtTs) + op.notBeforeMin * 60_000
  const remaining = Math.ceil((readyAt - now.getTime()) / 60_000)
  return remaining > 0 ? remaining : null
}

/**
 * Операции дня для экрана «Сегодня» — цели и циклы вперемешку, с
 * пометкой источника. Видимость больше не зависит от tracked (см.
 * задача 3, п. 1.2/1.3) — цикл виден всегда. Недоступная зависимая
 * операция тоже возвращается — просто помеченная available=false
 * (см. задача 4, п. 2.5): раньше её прятали вовсе, а это занижало
 * нужное время и завышало свободное — та же ошибка, из-за которой
 * циклы вообще внесли в бюджет.
 */
export async function listTodayOperations(onDate: string, now: Date = new Date()): Promise<TodayOperation[]> {
  const ops = await db.operations.where('plannedFor').equals(onDate).toArray()
  const goalOps = ops.filter((op) => op.cycleDayId === null)
  const cycleOps = ops.filter((op) => op.cycleDayId !== null)

  let goalTitleByCheckpointId = new Map<string, string>()
  if (goalOps.length) {
    const checkpointIds = [...new Set(goalOps.map((op) => op.checkpointId as string))]
    const checkpoints = await db.checkpoints.bulkGet(checkpointIds)
    const goalIdByCheckpoint = new Map(
      checkpoints.filter((c): c is Checkpoint => Boolean(c)).map((c) => [c.id, c.goalId]),
    )
    const goals = await db.goals.bulkGet([...new Set(goalIdByCheckpoint.values())])
    const goalById = new Map(goals.filter((g): g is Goal => Boolean(g)).map((g) => [g.id, g]))
    goalTitleByCheckpointId = new Map(
      checkpointIds.map((cpId) => {
        const goalId = goalIdByCheckpoint.get(cpId)
        return [cpId, (goalId ? goalById.get(goalId)?.title : undefined) ?? '']
      }),
    )
  }

  let cycleMeta = new Map<
    string,
    { cycleId: string; directiveId: number; directiveName: string; title: string; collapseOnToday: boolean }
  >()
  if (cycleOps.length) {
    const instanceIds = [...new Set(cycleOps.map((op) => op.cycleDayId as string))]
    const instances = await db.cycleInstances.bulkGet(instanceIds)
    const cycleIdByInstance = new Map(
      instances.filter((i): i is CycleInstance => Boolean(i)).map((i) => [i.id, i.cycleId]),
    )
    const cycles = await db.cycles.bulkGet([...new Set(cycleIdByInstance.values())])
    const cycleById = new Map(cycles.filter((c): c is Cycle => Boolean(c)).map((c) => [c.id, c]))
    const directives = await db.directives.bulkGet([
      ...new Set(cycles.filter((c): c is Cycle => Boolean(c)).map((c) => c.directiveId)),
    ])
    const directiveNameById = new Map(directives.filter(Boolean).map((d) => [d!.id, d!.name]))
    cycleMeta = new Map(
      cycleOps.map((op) => {
        const cycleId = cycleIdByInstance.get(op.cycleDayId as string)
        const cycle = cycleId ? cycleById.get(cycleId) : undefined
        return [
          op.id,
          cycle
            ? {
                cycleId: cycle.id,
                directiveId: cycle.directiveId,
                directiveName: directiveNameById.get(cycle.directiveId) ?? '',
                title: cycle.title,
                collapseOnToday: cycle.collapseOnToday,
              }
            : { cycleId: '', directiveId: -1, directiveName: '', title: '', collapseOnToday: false },
        ]
      }),
    )
  }

  const withAfter = [...goalOps, ...cycleOps].filter((op) => op.afterId)
  const predecessorIds = [...new Set(withAfter.map((op) => op.afterId as string))]
  const predecessors = predecessorIds.length ? await db.operations.bulkGet(predecessorIds) : []
  const predecessorById = new Map(
    predecessors.filter((p): p is Operation => Boolean(p)).map((p) => [p.id, p]),
  )
  const predecessorOf = (op: Operation) => (op.afterId ? predecessorById.get(op.afterId) : undefined)

  const rows: TodayOperation[] = [
    ...goalOps.map((operation) => ({
      operation,
      source: 'цель' as const,
      goalTitle: operation.checkpointId ? (goalTitleByCheckpointId.get(operation.checkpointId) ?? null) : null,
      cycleId: null,
      cycleDirectiveId: null,
      cycleDirectiveName: null,
      cycleTitle: null,
      cycleCollapseOnToday: false,
      available: isOperationAvailable(operation, predecessorOf(operation), now),
      availableInMin: minutesUntilAvailable(operation, predecessorOf(operation), now),
    })),
    ...cycleOps.map((operation) => {
      const meta = cycleMeta.get(operation.id)
      return {
        operation,
        source: 'цикл' as const,
        goalTitle: null,
        cycleId: meta?.cycleId || null,
        cycleDirectiveId: meta?.directiveId ?? null,
        cycleDirectiveName: meta?.directiveName || null,
        cycleTitle: meta?.title ?? null,
        cycleCollapseOnToday: meta?.collapseOnToday ?? false,
        available: isOperationAvailable(operation, predecessorOf(operation), now),
        availableInMin: minutesUntilAvailable(operation, predecessorOf(operation), now),
      }
    }),
  ]
  return rows
}

/**
 * Формулировка задаётся спецификацией дословно (см. Энергия.md#Как_
 * формулируется_отказ): «Физический занят циклом „Фитнес". Свободны
 * умственный на 1, социальный на 1». Не подгоняется под регулярки
 * существующих тестов — наоборот (см. задача 3, п. 0.3).
 */
function formatBudgetRefusal(
  type: EnergyType,
  exhausted: EnergyTypeBudgetDetail,
  all: EnergyTypeBudgetDetail[],
): string {
  const blame = exhausted.cycleTitles.length
    ? `циклом ${exhausted.cycleTitles.map((t) => `«${t}»`).join(', ')}`
    : 'операциями целей'
  const others = all
    .filter((t) => t.type !== type)
    .map((t) => `${t.type} на ${t.planned.free}`)
    .join(', ')
  return `${capitalize(type)} занят ${blame}. Свободны ${others}`
}

/**
 * Строка под шкалой бюджета на «Сегодня»: называет первый исчерпанный
 * тип, виновника и остатки по другим (см. Энергия.md#Как_формулируется_отказ).
 * null — сегодня ничего не исчерпано, строку показывать не нужно.
 */
export async function describeBudgetRefusal(onDate: string): Promise<string | null> {
  const detailed = await computeDayBudgetDetailed(onDate)
  const exhausted = detailed.find((t) => t.total > 0 && t.planned.free === 0)
  if (!exhausted) return null
  return formatBudgetRefusal(exhausted.type, exhausted, detailed)
}

export interface BudgetOverflow {
  type: EnergyType
  /** Сколько запланировано всего (циклы + цели) — сырое, до обрезки Math.max(0, …) у free (задача 9, п. 4.4). */
  plannedTotal: number
  total: number
  /** Название операции-кандидата на перенос — самая дорогая из ещё не выполненных. null, если всё уже выполнено (переносить нечего). */
  suggestedTitle: string | null
}

/**
 * Реакция на смену состояния (задача 9, часть 4): планирование не
 * запрещает превышение бюджета, но обязано сказать о нём вслух, когда
 * запланированное реально больше вместимости — не только «свободно 0».
 *
 * §4.4 проверено заранее: computeDayBudgetDetailed обрезает снизу только
 * planned.free (Math.max(0, …)) — byCycles/byGoals там же остаются
 * сырыми и не обрезаны, поэтому переполнение видно и его величина не
 * теряется. Эта функция читает byCycles/byGoals напрямую, а не free.
 *
 * Реактивна без отдельного обработчика на смену состояния: вызывающая
 * сторона (TodayPage) держит её на useLiveQuery, которая перезапускается
 * при любой записи в Dexie, включая смену Day.state.
 */
export async function describeBudgetOverflow(onDate: string): Promise<BudgetOverflow | null> {
  const detailed = await computeDayBudgetDetailed(onDate)
  const overflowing = detailed.find((t) => t.planned.byCycles + t.planned.byGoals > t.total)
  if (!overflowing) return null

  const plannedTotal = overflowing.planned.byCycles + overflowing.planned.byGoals
  const candidate = overflowing.contributors
    .filter((c) => !c.done)
    .sort((a, b) => b.cost - a.cost)[0]

  return {
    type: overflowing.type,
    plannedTotal,
    total: overflowing.total,
    suggestedTitle: candidate?.title ?? null,
  }
}

/* ────────────────────────────────────────────────────────────
   Когда проверять планирование при обновлении операции.
   Проверка нужна, только если операция встаёт в день или дорожает
   в нём; освобождение места или снижение нагрузки не проверяется —
   правило «превышение бюджета не блокирует выполнение» иначе
   ловило бы отметку «выполнена» задним числом.
   ──────────────────────────────────────────────────────────── */

export function shouldCheckPlanning(
  existing: Operation,
  changes: Partial<Omit<Operation, 'id'>>,
): boolean {
  const merged: Operation = { ...existing, ...changes }
  if (merged.plannedFor === null || merged.window === null) return false

  const plannedForChanged = 'plannedFor' in changes && changes.plannedFor !== existing.plannedFor
  if (plannedForChanged) return true

  const windowChanged = 'window' in changes && changes.window !== existing.window
  if (windowChanged) return true

  if (increased(existing.durationMin, changes.durationMin)) return true
  if (increased(existing.energyCost, changes.energyCost)) return true

  return false
}

function increased(oldVal: number | null, newVal: number | null | undefined): boolean {
  if (newVal === undefined || newVal === null) return false
  if (oldVal === null) return true
  return newVal > oldVal
}

function capitalize(s: string): string {
  return s[0].toUpperCase() + s.slice(1)
}

/* ────────────────────────────────────────────────────────────
   Смета и обеспеченность инвентарём цели (задача «ресурсы цели», шаг 2,
   см. Управление_ресурсами.md#Смета_цели). Агрегат снизу вверх по
   ResourceNeed на чек-поинтах цели, не отдельно вводимая сумма.
   ──────────────────────────────────────────────────────────── */

export interface GoalEstimate {
  /** Все «деньги» + вся аренда + quantity×amount у материалов с ценой. */
  moneyTotal: number
  /**
   * Позиции инвентаря resolution=купить — цены на них в этой задаче нет
   * (см. «Чего нет» в задаче): считаются в чек-листе, но не в сумме.
   * Показывается рядом с суммой явно, а не тихо опускается.
   */
  unpricedToBuyCount: number
}

async function resourceNeedsByGoal(goalId: string): Promise<ResourceNeed[]> {
  const cpIds = await db.checkpoints.where('goalId').equals(goalId).primaryKeys()
  if (!cpIds.length) return []
  return db.resourceNeeds.where('checkpointId').anyOf(cpIds).toArray()
}

type ResourceNeedContribution =
  | { type: 'money'; amount: number }
  | { type: 'unpriced-buy' }
  | { type: 'none' }

/**
 * Единственное место, где потребность переводится в деньги (или явно не
 * переводится) — и смета цели (computeGoalEstimate), и строки гроссбуха
 * /finance (computeGoalLedgerRows) читают отсюда, вторая логика
 * агрегации рядом не заводится (см. ЗАДАЧА_финансовый_прогноз_шаг2.md).
 */
function classifyResourceNeed(n: ResourceNeed): ResourceNeedContribution {
  if (n.kind === 'деньги') return { type: 'money', amount: n.amount ?? 0 }
  if (n.kind === 'материал') {
    return n.amount !== null ? { type: 'money', amount: (n.quantity ?? 0) * n.amount } : { type: 'none' }
  }
  // инвентарь
  if (n.inventoryResolution === 'аренда') return { type: 'money', amount: n.rentCost ?? 0 }
  if (n.inventoryResolution === 'купить') return { type: 'unpriced-buy' }
  return { type: 'none' } // уже_есть — не расход
}

export async function computeGoalEstimate(goalId: string): Promise<GoalEstimate> {
  const needs = await resourceNeedsByGoal(goalId)
  let moneyTotal = 0
  let unpricedToBuyCount = 0

  for (const n of needs) {
    const c = classifyResourceNeed(n)
    if (c.type === 'money') moneyTotal += c.amount
    else if (c.type === 'unpriced-buy') unpricedToBuyCount++
  }

  return { moneyTotal, unpricedToBuyCount }
}

export interface GoalInventorySupply {
  toBuy: number
  rent: number
  have: number
}

/** Счёт по трём резолюциям инвентаря на чек-поинтах цели — без вердикта, для строки «инвентарь». */
export async function computeGoalInventorySupply(goalId: string): Promise<GoalInventorySupply> {
  const needs = await resourceNeedsByGoal(goalId)
  const inventory = needs.filter((n) => n.kind === 'инвентарь')
  return {
    toBuy: inventory.filter((n) => n.inventoryResolution === 'купить').length,
    rent: inventory.filter((n) => n.inventoryResolution === 'аренда').length,
    have: inventory.filter((n) => n.inventoryResolution === 'уже_есть').length,
  }
}

/* ────────────────────────────────────────────────────────────
   Ресурсы целей в гроссбухе /finance (задача «финансовый прогноз», шаг
   2). Денежные потребности незавершённых чек-поинтов появляются как
   ожидаемые β-пассивы — вычисляются на лету, не хранятся дублирующей
   записью: правка ResourceNeed или отметка чек-поинта достигнутым сразу
   меняет то, что видно в /finance (см. schema.ts#ControlDateEntry).
   ──────────────────────────────────────────────────────────── */

export interface GoalLedgerRow {
  /** Синтетический, не первичный ключ таблицы — строка не хранится. */
  id: string
  label: string
  amount: number
  /** С чек-поинта (Checkpoint.plannedAt) — null, если план ещё не датирован. */
  date: string | null
  goalId: string
  goalTitle: string
  checkpointId: string
  checkpointTitle: string
}

export interface GoalLedgerSummary {
  rows: GoalLedgerRow[]
  /** Инвентарь «купить» без цены — считается отдельно, не в rows (см. classifyResourceNeed). */
  unpricedToBuyCount: number
}

function describeResourceNeedLabel(n: ResourceNeed): string {
  if (n.kind === 'деньги') return n.label || 'взнос'
  if (n.kind === 'материал') return n.label || 'материал'
  return n.label || 'аренда' // инвентарь — сюда попадает только resolution=аренда, см. classifyResourceNeed
}

/** Только по незавершённым чек-поинтам (actualAt === null) — у достигнутого потребность уже реализована или отменилась. */
export async function computeGoalLedgerRows(): Promise<GoalLedgerSummary> {
  const openCheckpoints = await db.checkpoints.filter((cp) => cp.actualAt === null).toArray()
  if (!openCheckpoints.length) return { rows: [], unpricedToBuyCount: 0 }

  const cpById = new Map(openCheckpoints.map((cp) => [cp.id, cp]))
  const goalIds = [...new Set(openCheckpoints.map((cp) => cp.goalId))]
  const goals = await db.goals.where('id').anyOf(goalIds).toArray()
  const goalById = new Map(goals.map((g) => [g.id, g]))
  const needs = await db.resourceNeeds.where('checkpointId').anyOf([...cpById.keys()]).toArray()

  const rows: GoalLedgerRow[] = []
  let unpricedToBuyCount = 0

  for (const n of needs) {
    const cp = cpById.get(n.checkpointId)
    if (!cp) continue
    const c = classifyResourceNeed(n)
    if (c.type === 'unpriced-buy') {
      unpricedToBuyCount++
      continue
    }
    if (c.type !== 'money') continue

    const goal = goalById.get(cp.goalId)
    rows.push({
      id: `goal-need-${n.id}`,
      label: `${describeResourceNeedLabel(n)} — ${cp.title}${goal ? ` (${goal.title})` : ''}`,
      amount: c.amount,
      date: cp.plannedAt,
      goalId: cp.goalId,
      goalTitle: goal?.title ?? '—',
      checkpointId: cp.id,
      checkpointTitle: cp.title,
    })
  }

  return { rows, unpricedToBuyCount }
}

/**
 * Баланс на стартовую дату месяца — тот же защитный фолбэк, что у
 * getEnergyCarryOps: запись-синглтон засевается seed()'ом (250 000,
 * реальный баланс Glen на 25.08.2026, не пример), это на случай, если
 * её почему-то ещё нет.
 */
export async function getFinanceStartBalance(): Promise<number> {
  const state = await db.financeState.get('singleton')
  return state?.startBalance ?? 250000
}

/* ────────────────────────────────────────────────────────────
   Обеспеченность цели — пять строк, сводный флаг
   ──────────────────────────────────────────────────────────── */

export type Supply = 'да' | 'частично' | 'нет' | 'не_требуется'

export interface GoalSupply {
  money: Supply
  inventory: Supply
  skill: Supply
  people: Supply
  time: Supply
  overall: Supply
  /** Чего именно ждём. Пусто при overall = 'да'. */
  blockers: string[]
}

export async function computeGoalSupply(goalId: string): Promise<GoalSupply> {
  const blockers: string[] = []

  const estimates = await db.estimates.where('goalId').equals(goalId).toArray()
  let money: Supply = 'не_требуется'
  if (estimates.length) {
    const funds = await db.funds.toArray()
    const byId = new Map(funds.map((f) => [f.id, f]))
    const shortfalls = estimates.filter(
      (e) => (byId.get(e.fundId)?.balance ?? 0) < e.amount,
    )
    money = shortfalls.length === 0 ? 'да' : shortfalls.length < estimates.length ? 'частично' : 'нет'
    if (money !== 'да') blockers.push('деньги')
  }

  const cps = await db.checkpoints.where('goalId').equals(goalId).toArray()
  const cpIds = cps.map((c) => c.id)
  const ops = await db.operations.where('checkpointId').anyOf(cpIds).toArray()

  const waiting = ops.filter((o) => o.kind === 'ожидание' && o.status !== 'выполнена')
  const people: Supply = waiting.some((o) => o.contactId === null) ? 'частично' : 'да'
  if (people !== 'да') blockers.push('люди')

  const blocked = ops.filter((o) => o.status === 'заблокирована')
  const time: Supply = blocked.length ? 'частично' : 'да'
  if (time !== 'да') blockers.push('время')

  // Инвентарь и навык — во второй итерации, когда появятся таблицы.
  const inventory: Supply = 'не_требуется'
  const skill: Supply = 'не_требуется'

  const rows = [money, inventory, skill, people, time]
  const overall: Supply = rows.includes('нет')
    ? 'нет'
    : rows.includes('частично')
      ? 'частично'
      : 'да'

  return { money, inventory, skill, people, time, overall, blockers }
}

/* ────────────────────────────────────────────────────────────
   Здоровье цели.
   Показывать максимум 2–3 сработавших признака и молчать,
   когда всё в норме: иначе экран становится списком претензий.
   ──────────────────────────────────────────────────────────── */

export interface HealthSign {
  code: string
  text: string
  severity: 'внимание' | 'сигнал'
}

export async function computeGoalHealth(goal: Goal, today: string): Promise<HealthSign[]> {
  const signs: HealthSign[] = []

  const cps = await db.checkpoints.where('goalId').equals(goal.id).toArray()
  const ops = await db.operations.where('checkpointId').anyOf(cps.map((c) => c.id)).toArray()

  const next = ops.find((o) => o.status === 'не_начата' || o.status === 'сегодня')
  if (!next && goal.status === 'активна') {
    signs.push({ code: 'no-next', text: 'Нет следующего шага', severity: 'сигнал' })
  }

  const lastDone = ops
    .filter((o) => o.doneAt)
    .map((o) => o.doneAt!)
    .sort()
    .at(-1)
  if (goal.phase === 'исполнение' && lastDone && daysBetween(lastDone, today) > LIMITS.noProgressDays) {
    signs.push({ code: 'stale', text: `Нет прогресса ${LIMITS.noProgressDays} дней`, severity: 'внимание' })
  }

  if (goal.phase === 'разведка' && !goal.reconStopRule) {
    signs.push({ code: 'no-stop', text: 'У разведки нет критерия остановки', severity: 'сигнал' })
  }

  const unprocessed = await db.events
    .where('goalId')
    .equals(goal.id)
    .filter((e) => e.processedAt === null && e.source === 'бета_сигнал')
    .count()
  if (unprocessed > 0) {
    signs.push({ code: 'beta', text: 'Есть неразобранный β-сигнал', severity: 'сигнал' })
  }

  if (!goal.essence.trim()) {
    signs.push({ code: 'no-essence', text: 'Смысл цели не сформулирован', severity: 'сигнал' })
  }

  if (goal.startDeadline && goal.startDeadline < today && goal.phase !== 'исполнение') {
    signs.push({ code: 'deadline', text: 'Крайний срок старта прошёл', severity: 'сигнал' })
  }

  return signs.slice(0, 3)
}

/* ────────────────────────────────────────────────────────────
   Лимит целей.
   Считается только по целям типа «улучшение»: «поддержание» и
   «предотвращение» возникают по необходимости, а не по выбору,
   и при общем лимите вытеснили бы цели роста (см. Главная_цель.md).
   ──────────────────────────────────────────────────────────── */

export async function canAddGoal(influence: Influence): Promise<{ ok: boolean; reason?: string }> {
  if (influence !== 'улучшение') return { ok: true }

  const active = await db.goals
    .where('status')
    .equals('активна')
    .filter((g) => g.influence === 'улучшение')
    .toArray()
  if (active.length >= LIMITS.activeGoals) {
    return {
      ok: false,
      reason: `Занято ${active.length} из ${LIMITS.activeGoals} целей роста. Сначала закрыть одну`,
    }
  }
  return { ok: true }
}

/* ────────────────────────────────────────────────────────────
   Расхождение план/факт чек-поинта.
   Дедлайнов на личные цели нет намеренно — расхождение не «просрочка»,
   а данные о том, был ли горизонт реалистичным (см. Шаблон_цели.md).
   Знак сохраняется: положительное — позже плана, отрицательное — раньше.
   ──────────────────────────────────────────────────────────── */

export function computeCheckpointDivergence(cp: {
  plannedAt: string | null
  actualAt: string | null
}): number | null {
  if (!cp.plannedAt || !cp.actualAt) return null
  return daysBetween(cp.plannedAt, cp.actualAt)
}

/* ────────────────────────────────────────────────────────────
   Следующий шаг цели.
   «Если поле "следующий шаг" пустое — цель либо заблокирована, либо
   мёртвая. Третьего не бывает» (Шаблон_цели.md#СОСТОЯНИЕ). Берётся
   только среди чек-поинтов, ещё не достигнутых (actualAt === null),
   и только операций вида «действие», которые можно сделать прямо
   сейчас — не «ожидание» и не «заблокирована».
   ──────────────────────────────────────────────────────────── */

export interface GoalNextStep {
  operation: Operation | null
  waiting: Operation[]
  blocked: Operation[]
}

export async function computeGoalNextStep(goalId: string): Promise<GoalNextStep> {
  const cps = await db.checkpoints.where('goalId').equals(goalId).toArray()
  const openCpIds = cps.filter((c) => c.actualAt === null).map((c) => c.id)
  const ops = openCpIds.length ? await db.operations.where('checkpointId').anyOf(openCpIds).toArray() : []

  const eligible = ops.filter(
    (o) =>
      o.kind === 'действие' &&
      o.plannedFor !== null &&
      o.status !== 'выполнена' &&
      o.status !== 'заблокирована' &&
      o.status !== 'ожидание',
  )
  eligible.sort((a, b) => a.plannedFor!.localeCompare(b.plannedFor!))

  const waiting = ops.filter((o) => o.kind === 'ожидание' && o.status !== 'выполнена')
  const blocked = ops.filter((o) => o.status === 'заблокирована')

  return { operation: eligible[0] ?? null, waiting, blocked }
}

/* ────────────────────────────────────────────────────────────
   Группировка целей для списка и счётчик лимита.
   Четыре вкладки — по одному смыслу на вкладку, без склейки статусов
   (см. ЗАДАЧА_UI_цели_правка_статусы.md, п. 2): «планируется» и
   «активна» больше не делят одну вкладку, иначе счётчик лимита (только
   по «активна») противоречит тому, что видно в самой вкладке. Лимит
   пяти считается отдельно и только по статусу «активна» + влиянию
   «улучшение» (см. canAddGoal, Зоны.md).
   ──────────────────────────────────────────────────────────── */

export type GoalBucket = 'планируется' | 'активные' | 'спящие' | 'закрытые'

export function groupGoalsByBucket(goals: Goal[]): Record<GoalBucket, Goal[]> {
  const buckets: Record<GoalBucket, Goal[]> = { планируется: [], активные: [], спящие: [], закрытые: [] }
  for (const g of goals) {
    if (g.status === 'планируется') buckets.планируется.push(g)
    else if (g.status === 'активна') buckets.активные.push(g)
    else if (g.status === 'спящая') buckets.спящие.push(g)
    else buckets.закрытые.push(g)
  }
  return buckets
}

export function countActiveImprovementGoals(goals: Goal[]): number {
  return goals.filter((g) => g.status === 'активна' && g.influence === 'улучшение').length
}

/**
 * «Предотвращение» не конкурирует с целями роста за внимание — приоритет
 * у него выше по умолчанию, а не ниже, потому что откладывается первым
 * (см. Завершение_цели.md). Единственный видимый эффект — порядок строк:
 * без бейджей и предупреждений. Sort стабилен (ES2019+), порядок внутри
 * каждой из двух групп не меняется.
 */
export function sortGoalsForList(goals: Goal[]): Goal[] {
  const rank = (g: Goal) => (g.influence === 'предотвращение' ? 0 : 1)
  return [...goals].sort((a, b) => rank(a) - rank(b))
}

/** Открыт максимум один чек-поинт за раз — повторный клик сворачивает. */
export function toggleAccordion(current: string | null, id: string): string | null {
  return current === id ? null : id
}

/* ────────────────────────────────────────────────────────────
   Переходы статуса цели — кнопки в шапке карточки.
   Только смена статуса, без ритуала закрытия: «завершена» и
   «закрыта_без_достижения» нужны поля под пять вопросов ритуала —
   отдельная задача со схемой (см. Завершение_цели.md). Терминальные
   статусы возвращают пустой список — кнопок нет.
   ──────────────────────────────────────────────────────────── */

export interface GoalStatusTransition {
  label: string
  status: GoalStatus
}

export function goalStatusTransitions(status: GoalStatus): GoalStatusTransition[] {
  switch (status) {
    case 'планируется':
      return [
        { label: 'Взять в работу', status: 'активна' },
        { label: 'Усыпить', status: 'спящая' },
      ]
    case 'активна':
      return [{ label: 'Усыпить', status: 'спящая' }]
    case 'спящая':
      return [{ label: 'Вернуть в работу', status: 'активна' }]
    default:
      return []
  }
}

/* ────────────────────────────────────────────────────────────
   Прогресс отношений — по последним пяти записям.
   Устойчивое «хуже» означает пересмотреть модель поведения,
   а не давить сильнее.
   ──────────────────────────────────────────────────────────── */

export async function computeRelationTrend(contactId: string) {
  const rows = await db.interactions.where('contactId').equals(contactId).sortBy('onDate')
  const last = rows.slice(-5)
  if (last.length < 3) return { trend: 'мало_данных' as const, up: 0, down: 0 }

  const up = last.filter((r) => r.outcome === 'лучше').length
  const down = last.filter((r) => r.outcome === 'хуже').length
  const trend = up > down ? ('укрепляется' as const) : down > up ? ('слабеет' as const) : ('устойчива' as const)
  return { trend, up, down }
}

export function needsReview(contact: Contact, today: string): boolean {
  return Boolean(contact.reviewAt && contact.reviewAt <= today)
}

/* ────────────────────────────────────────────────────────────
   Процедура: расход по шагам и актуальность
   ──────────────────────────────────────────────────────────── */

export async function computeProcedureCost(procedureId: string) {
  const steps = await db.procSteps.where('procedureId').equals(procedureId).sortBy('idx')
  const total = steps.reduce((s, st) => s + st.energyCost, 0)
  const heavy = steps.filter((st) => st.energyCost === 3)
  return {
    total,
    steps,
    /** Правило одной процедуры в день относится к шагам стоимости 3. */
    heavyStepCount: heavy.length,
    minDays: steps.reduce((s, st) => s + (st.termDays ?? 0) + st.bufferDays, 0),
  }
}

export function isProcedureStale(p: Procedure, today: string): boolean {
  if (!p.checkedAt) return true
  return monthsBetween(p.checkedAt, today) >= LIMITS.procedureStaleMonths
}

/* ────────────────────────────────────────────────────────────
   Финансовый прогноз: месячный горизонт, форма из архива 2017
   ──────────────────────────────────────────────────────────── */

export async function computeForecast(month: string, openingBalance: number) {
  const rows = await db.finEntries.where('forecastMonth').equals(month).sortBy('onDate')
  const income = sum(rows.filter((r) => r.kind === 'доход'))
  const outflow = sum(rows.filter((r) => r.kind !== 'доход'))
  const profit = income - outflow
  return { rows, income, outflow, profit, closingBalance: openingBalance + profit }
}

const sum = (rows: { amount: number }[]) => rows.reduce((s, r) => s + r.amount, 0)

/* ────────────────────────────────────────────────────────────
   Утилиты
   ──────────────────────────────────────────────────────────── */

/**
 * a, b — 'YYYY-MM-DD'. Date.parse на дату без времени по спецификации
 * парсит её как UTC-полночь: часовой пояс окружения в вычисление
 * не попадает (см. Циклы.md, задача 3, п. 0.1).
 */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)
}

function monthsBetween(a: string, b: string): number {
  const da = new Date(a)
  const dbb = new Date(b)
  return (dbb.getFullYear() - da.getFullYear()) * 12 + (dbb.getMonth() - da.getMonth())
}
