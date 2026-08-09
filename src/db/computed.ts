/**
 * Вычисляемые поля.
 *
 * Половина того, что видно на экранах, не хранится, а считается:
 * бюджет дня, обеспеченность цели, здоровье цели, прогресс отношений,
 * суммарный расход процедуры. Хранить их — значит рассинхронизировать.
 */

import { db, LIMITS } from './schema'
import type { Day, Goal, Influence, Operation, Procedure, Contact } from './schema'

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

export interface DayBudget {
  budget: number
  spent: number
  planned: number
  free: number
  /** true — план превышает бюджет: переносить, а не «постараться успеть». */
  over: boolean
  /** Максимальная стоимость операции, которая ещё влезет. */
  fits: 0 | 1 | 2 | 3
}

export async function computeDayBudget(onDate: string): Promise<DayBudget> {
  const day = await db.days.get(onDate)
  const profile = day?.profile ?? 'будни'

  const loadPenalty = (day?.loadFactors ?? []).reduce(
    (sum, f) => sum + Math.floor(f.value / 3),
    0,
  )
  const budget = Math.max(2, BASE_BUDGET[profile] - loadPenalty)

  const ops = await db.operations.where('plannedFor').equals(onDate).toArray()
  const cost = await withPlaceBonus(ops)

  const planned = cost.reduce((s, c) => s + c.total, 0)
  const spent = cost
    .filter((c) => c.op.status === 'выполнена')
    .reduce((s, c) => s + c.total, 0)

  const free = budget - planned
  const fits = free >= 3 ? 3 : free >= 2 ? 2 : free >= 1 ? 1 : 0

  return { budget, spent, planned, free, over: planned > budget, fits }
}

/** Стоимость операции = собственная + профиль места. */
async function withPlaceBonus(ops: Operation[]) {
  const places = await db.places.toArray()
  const byId = new Map(places.map((p) => [p.id, p]))
  return ops.map((op) => ({
    op,
    total: op.energyCost + (op.placeId ? (byId.get(op.placeId)?.loadBonus ?? 0) : 0),
  }))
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

export async function canAddGoal(
  depth: number,
  influence: Influence,
): Promise<{ ok: boolean; reason?: string }> {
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
  if (depth === 2 && active.filter((g) => g.depth === 2).length >= LIMITS.goalsAtDepth2) {
    return { ok: false, reason: `На глубине 2 уже ${LIMITS.goalsAtDepth2}` }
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
