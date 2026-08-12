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
  EnergyType,
  Goal,
  Influence,
  Operation,
  Place,
  Procedure,
  Contact,
  TimeSegment,
  WindowCode,
} from './schema'

const ENERGY_TYPES: EnergyType[] = ['физический', 'умственный', 'социальный']

/* ────────────────────────────────────────────────────────────
   Бюджет дня. Циклы вычитаются первыми, цели — из остатка
   (см. Энергия.md#ЦИКЛЫ_ВЫЧИТАЮТСЯ_ПЕРВЫМИ, Циклы.md#ЦИКЛ_В_БЮДЖЕТЕ).
   Порядок множителей фиксирован: переносимость → профиль → состояние.
   ──────────────────────────────────────────────────────────── */

export interface EnergyTypeBudget {
  type: EnergyType
  /** carryOps × 2 × профиль × состояние, округлено; дистанция3 обнуляет социальный. */
  total: number
  byCycles: number
  byGoals: number
  /** total − byCycles − byGoals, не меньше нуля. */
  free: number
}

interface EnergyTypeBudgetDetail extends EnergyTypeBudget {
  /** Названия отслеживаемых циклов, занявших этот тип сегодня — для формулировки отказа. */
  cycleTitles: string[]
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

/** Потолок стоимости 3 сохраняется даже с модификатором места (см. Энергия.md, задача 5, п. 4.2). */
function operationTotalCost(op: Pick<Operation, 'energyCost'>, place: Place | null): number {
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

    // Виновник — цикл, который реально что-то стоит в этом типе.
    // Стоимость 0 — норма для большинства бытовых циклов (см. задача 3,
    // п. 1.1) и не делает их виновниками исчерпания.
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

    return { type, total, byCycles, byGoals, free: Math.max(0, total - byCycles - byGoals), cycleTitles }
  })
}

/**
 * Разбивка по четырём типам расхода — не общий котёл, а четыре
 * отдельных (см. Энергия.md). Циклы вычтены первыми, свободное —
 * то, что осталось для планирования целей.
 */
export async function computeDayBudget(onDate: string): Promise<EnergyTypeBudget[]> {
  const detailed = await computeDayBudgetDetailed(onDate)
  return detailed.map(({ type, total, byCycles, byGoals, free }) => ({
    type,
    total,
    byCycles,
    byGoals,
    free,
  }))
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
  idx: number
  /**
   * Свободная вместимость — то, что задал пользователь на пару
   * (профиль, окно), а не длина интервала (см. задача 3, п. 4.2;
   * задача 4, п. 1.2). Ноль — окна в сегодняшнем профиле нет:
   * TodayPage такие не выводит (п. 1.3, п. 2.3), но эта функция
   * отдаёт полный список — фильтрация показа не её забота.
   *
   * null — вместимость не отслеживается вовсе: время в окне целиком
   * твоё, урывать нечего («Подъём», «Обед», «Дорога» — см. Время.md,
   * задача 5, п. 1.4). Не путать с 0 — 0 всё ещё означает «занято».
   */
  totalMin: number | null
  /** Сумма durationMin операций, у которых длительность известна. */
  plannedKnownMin: number
  /** Оценка по операциям без durationMin: их количество × LIMITS.defaultDurationMin. */
  plannedUnknownMin: number
  /** Сколько операций в окне не имеют указанной длительности. */
  unestimatedCount: number
  /** Ориентировочное время — список отрезков окна, проброс из DayWindow (см. Время.md, задача 5, п. 1.1). */
  segments: TimeSegment[]
  /** true — вместимость на сегодня перегружена поверх профильной (см. Time.md, задача 5, п. 2.7). */
  overridden: boolean
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/**
 * Порядок окон на «Сегодня» (см. Время.md, Режим_дня.md, задача 5, п.
 * 2.6): окна с известным временем сортируются по минутам начала первого
 * отрезка и идут раньше; окна без времени коллективно уходят в хвост,
 * упорядоченные между собой по полю idx. Транзитивный компаратор —
 * важно для стабильной сортировки при смешении timed/untimed окон.
 */
function compareWindows(
  a: { segments: TimeSegment[]; idx: number },
  b: { segments: TimeSegment[]; idx: number },
): number {
  const ta = a.segments[0] ? toMinutes(a.segments[0].start) : null
  const tb = b.segments[0] ? toMinutes(b.segments[0].start) : null
  if (ta !== null && tb !== null) return ta - tb
  if (ta !== null) return -1
  if (tb !== null) return 1
  return a.idx - b.idx
}

/**
 * Окна для профиля дня, в порядке отображения на «Сегодня»
 * (см. compareWindows, задача 5, п. 2.6). Вместимость приходит из
 * ProfileWindow, поверх неё накладывается перегрузка дня —
 * windowCapacityOverrides (задача 5, п. 2.7): день перекрывает профиль,
 * профиль не меняется.
 */
export async function computeWindowCapacity(
  onDate: string,
  excludeOperationId?: string,
): Promise<WindowCapacity[]> {
  const windows = await db.windows.toArray()
  const day = await db.days.get(onDate)
  const profile = day?.profile ?? 'буднидома'
  const profileWindows = await db.profileWindows.where('profile').equals(profile).toArray()
  const capacityByCode = new Map(profileWindows.map((pw) => [pw.window, pw.capacityMin]))
  const overrideByCode = new Map((day?.windowCapacityOverrides ?? []).map((o) => [o.window, o.capacityMin]))

  const ops = (await db.operations.where('plannedFor').equals(onDate).toArray()).filter(
    (op) => op.id !== excludeOperationId,
  )

  return windows
    .map((w) => {
      const inWindow = ops.filter((op) => op.window === w.code)
      const known = inWindow.filter((op) => op.durationMin !== null)
      const unknown = inWindow.filter((op) => op.durationMin === null)

      const override = overrideByCode.get(w.code)
      const baseCapacity = capacityByCode.has(w.code) ? capacityByCode.get(w.code)! : 0
      // Untracked (null) побеждает даже настоящую перегрузку дня — нельзя
      // перегрузить то, чего не существует (см. Время.md, задача 6, часть
      // 1.4). Иначе устаревшая запись windowCapacityOverrides, оставшаяся
      // от времени, когда окно ещё отслеживалось, молча возвращает
      // вместимость окну вроде «Подъёма», для которого её не бывает
      // в принципе — ровно симптом «0 из N, ПРЕВЫШЕНО».
      const totalMin = baseCapacity === null ? null : (override ?? baseCapacity)
      const overridden = baseCapacity !== null && override !== undefined

      return {
        code: w.code,
        title: w.title,
        idx: w.idx,
        totalMin,
        plannedKnownMin: known.reduce((sum, op) => sum + (op.durationMin ?? 0), 0),
        plannedUnknownMin: unknown.length * LIMITS.defaultDurationMin,
        unestimatedCount: unknown.length,
        segments: w.segments,
        overridden,
      }
    })
    .sort(compareWindows)
}

/**
 * Строка отображения на «Сегодня»: либо основной блок окна (первый
 * отрезок — с шапкой и операциями), либо чистое продолжение (следующий
 * отрезок того же окна — только строка «окно продолжение», без операций
 * и без перегрузки вместимости, см. TodayPage). Окно без отрезков даёт
 * ровно одну строку-первый-блок.
 */
export interface WindowSlot {
  window: WindowCapacity
  segmentIndex: number
  isFirst: boolean
}

/**
 * Разворачивает окна в список отрезков-строк и сортирует **каждый
 * отрезок по его собственному времени начала** — не по времени первого
 * отрезка окна, которому он принадлежит (см. Время.md, задача 6, часть
 * 1.2). Раньше продолжение окна рисовалось сразу под основным блоком
 * того же окна, унаследовав его место в списке: «Рабочее продолжение»
 * (14:00) оказывалось перед «Обедом» (13:00), хотя должно идти позже.
 * Отрезки без времени коллективно уходят в хвост по idx окна —
 * тот же принцип, что в compareWindows, транзитивный компаратор важен
 * для стабильной сортировки при смешении timed/untimed окон.
 */
export function flattenWindowSegments(windows: WindowCapacity[]): WindowSlot[] {
  const slots: WindowSlot[] = []
  for (const w of windows) {
    if (w.segments.length === 0) {
      slots.push({ window: w, segmentIndex: 0, isFirst: true })
    } else {
      w.segments.forEach((_, i) => slots.push({ window: w, segmentIndex: i, isFirst: i === 0 }))
    }
  }
  return slots.sort((a, b) => {
    const segA = a.window.segments[a.segmentIndex]
    const segB = b.window.segments[b.segmentIndex]
    const ta = segA ? toMinutes(segA.start) : null
    const tb = segB ? toMinutes(segB.start) : null
    if (ta !== null && tb !== null) return ta - tb
    if (ta !== null) return -1
    if (tb !== null) return 1
    return a.window.idx - b.window.idx
  })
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

  if (capacity.totalMin === 0) {
    return { ok: false, reason: `Окна «${capacity.title}» нет в сегодняшнем профиле` }
  }

  // Вместимость не отслеживается (п. 1.4) — проверка по минутам не
  // применима вовсе: время в окне целиком твоё, ничего не переполнить.
  const tracksCapacity = capacity.totalMin !== null

  const knownDuration = op.durationMin ?? 0
  const unknownDuration = op.durationMin === null ? LIMITS.defaultDurationMin : 0
  const knownTotal = capacity.plannedKnownMin + knownDuration

  if (tracksCapacity && knownTotal > capacity.totalMin!) {
    return {
      ok: false,
      reason: `Не хватает ${knownTotal - capacity.totalMin!} минут в окне «${capacity.title}»`,
    }
  }

  const budget = await computeDayBudgetDetailed(onDate, op.id)
  const place = op.placeId ? (await db.places.get(op.placeId)) ?? null : null
  const type = deriveEnergyType(op, place)
  const typeBudget = budget.find((t) => t.type === type)!
  if (typeBudget.free < op.energyCost) {
    return { ok: false, reason: formatBudgetRefusal(type, typeBudget, budget) }
  }

  if (tracksCapacity) {
    const possibleTotal = knownTotal + capacity.plannedUnknownMin + unknownDuration
    const unestimated = capacity.unestimatedCount + (op.durationMin === null ? 1 : 0)
    if (possibleTotal > capacity.totalMin!) {
      return {
        ok: true,
        warning: `В окне «${capacity.title}» ${unestimated} операций без оценки длительности — возможно превышение`,
      }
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

  let cycleMeta = new Map<string, { cycleId: string; directiveId: number; title: string; collapseOnToday: boolean }>()
  if (cycleOps.length) {
    const instanceIds = [...new Set(cycleOps.map((op) => op.cycleDayId as string))]
    const instances = await db.cycleInstances.bulkGet(instanceIds)
    const cycleIdByInstance = new Map(
      instances.filter((i): i is CycleInstance => Boolean(i)).map((i) => [i.id, i.cycleId]),
    )
    const cycles = await db.cycles.bulkGet([...new Set(cycleIdByInstance.values())])
    const cycleById = new Map(cycles.filter((c): c is Cycle => Boolean(c)).map((c) => [c.id, c]))
    cycleMeta = new Map(
      cycleOps.map((op) => {
        const cycleId = cycleIdByInstance.get(op.cycleDayId as string)
        const cycle = cycleId ? cycleById.get(cycleId) : undefined
        return [
          op.id,
          cycle
            ? { cycleId: cycle.id, directiveId: cycle.directiveId, title: cycle.title, collapseOnToday: cycle.collapseOnToday }
            : { cycleId: '', directiveId: -1, title: '', collapseOnToday: false },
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
    .map((t) => `${t.type} на ${t.free}`)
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
  const exhausted = detailed.find((t) => t.total > 0 && t.free === 0)
  if (!exhausted) return null
  return formatBudgetRefusal(exhausted.type, exhausted, detailed)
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
