/**
 * Вычисляемые поля.
 *
 * Половина того, что видно на экранах, не хранится, а считается:
 * бюджет дня, обеспеченность цели, здоровье цели, прогресс отношений,
 * суммарный расход процедуры. Хранить их — значит рассинхронизировать.
 */

import { db, LIMITS } from './schema'
import type {
  Day,
  EnergyType,
  Goal,
  Influence,
  Operation,
  Place,
  Procedure,
  Contact,
  WindowCode,
} from './schema'

const ENERGY_TYPES: EnergyType[] = ['физический', 'умственный', 'социальный', 'сенсорный']

/* ────────────────────────────────────────────────────────────
   Бюджет дня
   ──────────────────────────────────────────────────────────── */

const BASE_BUDGET: Record<Day['profile'], number> = {
  будни: 11,
  выходные: 16,
  отпуск: 18,
  болезнь: 4,
  дистанция: 5,
}

export interface EnergyTypeBudget {
  type: EnergyType
  budget: number
  planned: number
  spent: number
  free: number
}

export interface DayBudget {
  budget: number
  spent: number
  planned: number
  free: number
  /** true — план превышает бюджет: переносить, а не «постараться успеть». */
  over: boolean
  /** Максимальная стоимость операции, которая ещё влезет. */
  fits: 0 | 1 | 2 | 3
  /**
   * Разбивка по четырём типам расхода — не общий котёл, а четыре
   * отдельных (см. Энергия.md). Исчерпание одного не восполняется
   * свободным остатком другого.
   */
  byType: EnergyTypeBudget[]
}

/**
 * Три типа выводятся из уже заполненных полей — только физический
 * отмечается явно через Operation.effort, потому что усилие не
 * оставляет следа ни в виде операции, ни в месте (см. Энергия.md,
 * раздел «Почему физический нельзя вывести»).
 */
export function deriveEnergyType(
  operation: Pick<Operation, 'kind' | 'effort'>,
  place: Place | null,
): EnergyType {
  if (operation.effort) return 'физический'
  if (operation.kind === 'контакт' || place?.factors.includes('социальное напряжение')) {
    return 'социальный'
  }
  if (place?.factors.includes('сенсорная перегрузка')) return 'сенсорный'
  return 'умственный'
}

/**
 * excludeOperationId — при перепроверке уже запланированной операции
 * (например, при росте её стоимости) её собственная старая запись
 * не должна засчитаться дважды: один раз как «уже стоит», второй —
 * как кандидат с новым значением.
 */
export async function computeDayBudget(onDate: string, excludeOperationId?: string): Promise<DayBudget> {
  const day = await db.days.get(onDate)
  const profile = day?.profile ?? 'будни'

  const loadPenalty = (day?.loadFactors ?? []).reduce(
    (sum, f) => sum + Math.floor(f.value / 3),
    0,
  )
  const budget = Math.max(2, BASE_BUDGET[profile] - loadPenalty)

  const ops = (await db.operations.where('plannedFor').equals(onDate).toArray()).filter(
    (op) => op.id !== excludeOperationId,
  )
  const places = await db.places.toArray()
  const placeById = new Map(places.map((p) => [p.id, p]))
  const cost = ops.map((op) => ({
    op,
    place: op.placeId ? (placeById.get(op.placeId) ?? null) : null,
    total: op.energyCost + (op.placeId ? (placeById.get(op.placeId)?.loadBonus ?? 0) : 0),
  }))

  const planned = cost.reduce((s, c) => s + c.total, 0)
  const spent = cost
    .filter((c) => c.op.status === 'выполнена')
    .reduce((s, c) => s + c.total, 0)

  const free = budget - planned
  const fits = free >= 3 ? 3 : free >= 2 ? 2 : free >= 1 ? 1 : 0

  const multiplier = LIMITS.dayProfileEnergyMultiplier[profile]
  const byType = ENERGY_TYPES.map((type) => {
    const typeBudget = Math.round(LIMITS.energyCarry[type] * multiplier)
    const inType = cost.filter((c) => deriveEnergyType(c.op, c.place) === type)
    const typePlanned = inType.reduce((s, c) => s + c.total, 0)
    const typeSpent = inType
      .filter((c) => c.op.status === 'выполнена')
      .reduce((s, c) => s + c.total, 0)
    return {
      type,
      budget: typeBudget,
      planned: typePlanned,
      spent: typeSpent,
      free: typeBudget - typePlanned,
    }
  })

  return { budget, spent, planned, free, over: planned > budget, fits, byType }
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

/** Занятые окна будней — тот же список, что заполняет миграция v1 → v2. */
const BUDNI_BLOCKED_WINDOWS: WindowCode[] = ['дорога_туда', 'работа', 'дорога_обратно']

export interface WindowCapacity {
  code: WindowCode
  title: string
  blocked: boolean
  /** Всего минут в окне. */
  totalMin: number
  /** Сумма durationMin операций, у которых длительность известна. */
  plannedKnownMin: number
  /** Оценка по операциям без durationMin: их количество × LIMITS.defaultDurationMin. */
  plannedUnknownMin: number
  /** Сколько операций в окне не имеют указанной длительности. */
  unestimatedCount: number
}

export async function computeWindowCapacity(
  onDate: string,
  excludeOperationId?: string,
): Promise<WindowCapacity[]> {
  const windows = await db.windows.orderBy('idx').toArray()
  const day = await db.days.get(onDate)
  const blockedWindows = day?.blockedWindows ?? BUDNI_BLOCKED_WINDOWS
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
      blocked: blockedWindows.includes(w.code),
      totalMin: minutesBetween(w.startsAt, w.endsAt),
      plannedKnownMin: known.reduce((sum, op) => sum + (op.durationMin ?? 0), 0),
      plannedUnknownMin: unknown.length * LIMITS.defaultDurationMin,
      unestimatedCount: unknown.length,
    }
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
 */
export async function checkPlanCapacity(
  op: Pick<Operation, 'energyCost' | 'durationMin' | 'kind' | 'effort' | 'placeId'> & { id?: string },
  onDate: string,
  window: WindowCode,
): Promise<PlanCheck> {
  const capacities = await computeWindowCapacity(onDate, op.id)
  const capacity = capacities.find((c) => c.code === window)
  if (!capacity) throw new Error(`Неизвестное окно ${window}`)

  if (capacity.blocked) {
    return { ok: false, reason: `Окно «${capacity.title}» занято` }
  }

  const knownDuration = op.durationMin ?? 0
  const unknownDuration = op.durationMin === null ? LIMITS.defaultDurationMin : 0

  const knownTotal = capacity.plannedKnownMin + knownDuration
  if (knownTotal > capacity.totalMin) {
    return {
      ok: false,
      reason: `Не хватает ${knownTotal - capacity.totalMin} минут в окне «${capacity.title}»`,
    }
  }

  const budget = await computeDayBudget(onDate, op.id)
  const place = op.placeId ? (await db.places.get(op.placeId)) ?? null : null
  const type = deriveEnergyType(op, place)
  const typeBudget = budget.byType.find((t) => t.type === type)!
  if (typeBudget.free < op.energyCost) {
    const others = budget.byType
      .filter((t) => t.type !== type)
      .map((t) => `${t.type} ещё на ${t.free}`)
      .join(', ')
    return {
      ok: false,
      reason: `${capitalize(type)} исчерпан. ${others}`,
    }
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

function minutesBetween(start: string, end: string): number {
  const [sh, sm] = start.split(':').map(Number)
  const [eh, em] = end.split(':').map(Number)
  return eh * 60 + em - (sh * 60 + sm)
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

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)
}

function monthsBetween(a: string, b: string): number {
  const da = new Date(a)
  const dbb = new Date(b)
  return (dbb.getFullYear() - da.getFullYear()) * 12 + (dbb.getMonth() - da.getMonth())
}
