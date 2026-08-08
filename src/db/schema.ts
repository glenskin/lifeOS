import Dexie, { type EntityTable } from 'dexie'

/* ────────────────────────────────────────────────────────────
   Перечисления. Держим строками, а не числами: читаемо в DevTools
   и переживает миграции без таблиц соответствия.
   ──────────────────────────────────────────────────────────── */

export type DirectiveKind = 'целевая' | 'программная' | 'мониторная' | 'поддерживающая'

export type GoalStatus =
  | 'планируется'
  | 'активна'
  | 'спящая'
  | 'завершена'
  | 'закрыта_без_достижения'

export type GoalPhase = 'разведка' | 'проектирование' | 'исполнение'

/** Определяет, ждать ли сдвига директивы при закрытии цели. */
export type Influence = 'улучшение' | 'поддержание' | 'предотвращение'

/** 0 — готовое решение, 1 — операции (по умолчанию), 2 — прецизионность. */
export type Depth = 0 | 1 | 2

/** Механика выполнения, не содержание. Содержание задаёт директива. */
export type OperationKind = 'работа' | 'контакт' | 'ожидание'

export type OperationStatus =
  | 'не_начата'
  | 'сегодня'
  | 'выполнена'
  | 'перенесена'
  | 'ожидание'
  | 'заблокирована'

export type EnergyCost = 1 | 2 | 3

export type Category = 'жёлтая' | 'зелёная' | 'оранжевая' | 'фиолетовая' | 'бирюзовая' | 'красная'

export type Outcome = 'лучше' | 'так_же' | 'хуже'

export type SystemStatus = 'активна' | 'спящая' | 'архив'

export type EntryKind = 'доход' | 'альфа_пассив' | 'бета_пассив'

/** Е — единовременный, П — продолжительный. Обозначения из архива 2017. */
export type EntryMode = 'Е' | 'П'

export type DayProfile = 'будни' | 'выходные' | 'отпуск' | 'болезнь' | 'дистанция'

export type EventSource = 'внешнее' | 'внутреннее' | 'бета_сигнал'

export type EventLevel = 'омега' | 'альфа' | 'бета' | 'без_последствий'

export type Periodicity =
  | 'ежедневно'
  | 'дни_недели'
  | 'раз_в_неделю'
  | 'n_раз_в_неделю'
  | 'раз_в_период'
  | 'по_событию'

/* ────────────────────────────────────────────────────────────
   Ω — справочники
   ──────────────────────────────────────────────────────────── */

export interface Directive {
  id: number
  name: string
  kind: DirectiveKind
  rank: number | null
  /** Контрольная точка состояния: краткая оценка и дата среза. */
  stateNote: string | null
  stateAt: string | null
}

/** У места есть профиль нагрузки: одна операция дома и в зале стоит по-разному. */
export interface Place {
  id: string
  name: string
  /** Прибавка к стоимости операции, выполняемой здесь. */
  loadBonus: number
  factors: string[]
}

/* ────────────────────────────────────────────────────────────
   α — цели
   ──────────────────────────────────────────────────────────── */

export interface Goal {
  id: string
  directiveId: number
  title: string
  /** Суть цели развёрнутыми ответами. Пусто — цель не сформирована. */
  essence: string
  status: GoalStatus
  phase: GoalPhase
  depth: Depth
  influence: Influence
  /** Период, а не дата: «зима 2026». Дедлайнов нет намеренно. */
  horizon: string | null
  /** Когда позже начинать бессмысленно. Полезнее дедлайна. */
  startDeadline: string | null
  /** Критерий остановки разведки. Обязателен, пока phase = разведка. */
  reconStopRule: string | null
  killCriteria: string | null
  createdAt: string
  closedAt: string | null
  closeReason: string | null
}

export interface Checkpoint {
  id: string
  goalId: string
  idx: number
  title: string
  plannedAt: string | null
  actualAt: string | null
  /** Повторяющийся чек-поинт с изменёнными данными. */
  replicantOf: string | null
}

/**
 * Операция принадлежит ровно одному владельцу: чек-поинту, дню цикла
 * или шагу процедуры. Проверяется в assertSingleOwner.
 */
export interface Operation {
  id: string
  checkpointId: string | null
  cycleDayId: string | null
  procStepId: string | null
  placeId: string | null
  /** Заполняется для kind = 'контакт'. */
  contactId: string | null
  code: string
  title: string
  kind: OperationKind
  status: OperationStatus
  energyCost: EnergyCost
  /** Минимальный вариант на дни с низким ресурсом. */
  microVersion: string | null
  /** Последовательность вместо слияния: порядок задан явно. */
  afterId: string | null
  /** Оси группировки: одна-поездка, один-инвентарь, один-контакт, пока-жду. */
  tags: string[]
  plannedFor: string | null
  doneAt: string | null
}

/* ────────────────────────────────────────────────────────────
   β — циклы. Шаблон отдельно от экземпляра дня:
   замена операции меняет только сегодня.
   ──────────────────────────────────────────────────────────── */

export interface Cycle {
  id: string
  directiveId: number
  code: string
  title: string
  periodicity: Periodicity
  /** Для n_раз_в_неделю и дни_недели. */
  periodicityValue: string | null
  window: string | null
  dependsOnCycleId: string | null
  /** false — выполняется автономно, без системы. Бывшее «готовое решение». */
  tracked: boolean
  placeId: string | null
}

export interface CycleOp {
  id: string
  cycleId: string
  code: string
  title: string
  energyCost: EnergyCost
  microVersion: string | null
  idx: number
}

export interface CycleDay {
  id: string
  cycleId: string
  onDate: string
  status: 'запланирован' | 'выполнен' | 'пропущен' | 'не_планировался'
  /** Причина пропуска — опционально, вторым тапом. */
  skipReason: string | null
}

/* ────────────────────────────────────────────────────────────
   Люди. В MVP заполняются пять полей, остальные — позже.
   ──────────────────────────────────────────────────────────── */

export interface Contact {
  id: string
  name: string
  category: Category
  /** К какой цели привязана полезность. */
  goalId: string | null
  valueNote: string | null
  lastAt: string | null
  nextAt: string | null
  /** Без него категория присваивается навсегда. */
  reviewAt: string | null
  power: number | null
  interest: number | null
  supportMode: boolean
}

export interface Interaction {
  id: string
  contactId: string
  onDate: string
  what: string
  outcome: Outcome
}

/* ────────────────────────────────────────────────────────────
   Внешние системы. Процедура принадлежит системе, а не цели,
   поэтому переиспользуется и переживает любую цель.
   ──────────────────────────────────────────────────────────── */

export interface ExtSystem {
  id: string
  name: string
  output: string
  status: SystemStatus
  /** Каскад: эта система требует прохождения другой. */
  requiresSystemId: string | null
}

export interface Procedure {
  id: string
  systemId: string
  title: string
  /** Правила учреждений меняются. Старше года — предупредить. */
  checkedAt: string | null
  bufferDays: number
  startDeadline: string | null
}

export interface ProcStep {
  id: string
  procedureId: string
  idx: number
  title: string
  inputRequired: string | null
  termDays: number | null
  bufferDays: number
  energyCost: EnergyCost
}

export interface FailurePoint {
  id: string
  procStepId: string
  what: string
  sign: string
  fallback: string
}

/** Многие-ко-многим: одна процедура обслуживает несколько целей. */
export interface ProcedureLink {
  id: string
  procedureId: string
  checkpointId: string
}

/* ────────────────────────────────────────────────────────────
   Ресурсы
   ──────────────────────────────────────────────────────────── */

export interface Fund {
  id: number
  code: 'С' | 'Т' | 'Р' | 'Б'
  name: string
  balance: number
  sharePct: number
}

export interface FinEntry {
  id: string
  fundId: number | null
  onDate: string
  /** Для mode = 'П': конец периода. */
  periodEnd: string | null
  title: string
  kind: EntryKind
  mode: EntryMode
  amount: number
  /** Месяц прогноза, к которому относится запись: YYYY-MM. */
  forecastMonth: string
}

export interface Estimate {
  id: string
  goalId: string
  fundId: number
  amount: number
  neededBy: string
}

/* ────────────────────────────────────────────────────────────
   День и события
   ──────────────────────────────────────────────────────────── */

export interface Day {
  onDate: string
  profile: DayProfile
  energyPhysical: number | null
  energyMental: number | null
  /** Доступный бюджет: считается из профиля и факторов. */
  budget: number
  loadFactors: { name: string; category: string; value: number }[]
  focusOperationId: string | null
}

export interface SusEvent {
  id: string
  goalId: string | null
  capturedAt: string
  body: string
  source: EventSource
  /** null, пока не разобрано. */
  level: EventLevel | null
  processedAt: string | null
  echo: string | null
  decision: string | null
}

/* ────────────────────────────────────────────────────────────
   Пороги. Все до единого — догадки, а не проверенный опыт.
   Держим в одном месте, чтобы менять свободно.
   ──────────────────────────────────────────────────────────── */

export const LIMITS = {
  activeGoals: 5,
  goalsAtDepth2: 1,
  countermeasureStreak: 5,
  cycleReplacementsBeforeNorm: 3,
  errorThresholdSameContext: 3,
  errorThresholdCrossContext: 2,
  depthDowngradeAfter: 3,
  difficultyLow: 3,
  difficultyTargetMin: 6,
  difficultyTargetMax: 7,
  staleContactDays: 21,
  procedureStaleMonths: 12,
  noProgressDays: 14,
} as const

/* ────────────────────────────────────────────────────────────
   База
   ──────────────────────────────────────────────────────────── */

export class SusDb extends Dexie {
  directives!: EntityTable<Directive, 'id'>
  places!: EntityTable<Place, 'id'>
  goals!: EntityTable<Goal, 'id'>
  checkpoints!: EntityTable<Checkpoint, 'id'>
  operations!: EntityTable<Operation, 'id'>
  cycles!: EntityTable<Cycle, 'id'>
  cycleOps!: EntityTable<CycleOp, 'id'>
  cycleDays!: EntityTable<CycleDay, 'id'>
  contacts!: EntityTable<Contact, 'id'>
  interactions!: EntityTable<Interaction, 'id'>
  extSystems!: EntityTable<ExtSystem, 'id'>
  procedures!: EntityTable<Procedure, 'id'>
  procSteps!: EntityTable<ProcStep, 'id'>
  failurePoints!: EntityTable<FailurePoint, 'id'>
  procedureLinks!: EntityTable<ProcedureLink, 'id'>
  funds!: EntityTable<Fund, 'id'>
  finEntries!: EntityTable<FinEntry, 'id'>
  estimates!: EntityTable<Estimate, 'id'>
  days!: EntityTable<Day, 'onDate'>
  events!: EntityTable<SusEvent, 'id'>

  constructor() {
    super('sus')

    this.version(1).stores({
      directives: 'id, kind',
      places: 'id',
      goals: 'id, directiveId, status, phase, influence',
      checkpoints: 'id, goalId, idx',
      operations:
        'id, checkpointId, cycleDayId, procStepId, contactId, status, plannedFor, *tags',
      cycles: 'id, directiveId, tracked',
      cycleOps: 'id, cycleId, idx',
      cycleDays: 'id, cycleId, onDate, [cycleId+onDate]',
      contacts: 'id, category, goalId, reviewAt, nextAt',
      interactions: 'id, contactId, onDate',
      extSystems: 'id, status',
      procedures: 'id, systemId',
      procSteps: 'id, procedureId, idx',
      failurePoints: 'id, procStepId',
      procedureLinks: 'id, procedureId, checkpointId',
      funds: 'id, code',
      finEntries: 'id, fundId, onDate, forecastMonth, kind',
      estimates: 'id, goalId, fundId, neededBy',
      days: 'onDate, profile',
      events: 'id, goalId, capturedAt, processedAt, source',
    })
  }
}

export const db = new SusDb()

/**
 * Операция принадлежит ровно одному владельцу.
 * Проверять при записи: Dexie схему не валидирует.
 */
export function assertSingleOwner(op: Operation): void {
  const owners = [op.checkpointId, op.cycleDayId, op.procStepId].filter(Boolean)
  if (owners.length !== 1) {
    throw new Error(
      `Операция ${op.id}: владельцев ${owners.length}, должен быть ровно один`,
    )
  }
}
