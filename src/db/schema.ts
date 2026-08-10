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

/**
 * Умственный и социальный выводятся из вида операции, сенсорный — из
 * места. Физический вывести не из чего: все прочие поля описывают
 * обстоятельства (с кем, где), а усилие — про тело и следа в
 * обстоятельствах не оставляет («нарубить дрова» и «разобрать документы»
 * неотличимы по виду и месту). Поэтому физический — единственный тип,
 * отмечаемый явно, через Operation.effort (см. Энергия.md).
 */
export type EnergyType = 'физический' | 'умственный' | 'социальный' | 'сенсорный'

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

/**
 * Окна, а не календарь: точное время ломается при первом сдвиге,
 * окно требует только порядка внутри себя (см. Время.md).
 */
export type WindowCode =
  | 'утро'
  | 'дорога_туда'
  | 'работа'
  | 'обед'
  | 'дорога_обратно'
  | 'вечер'
  | 'поздний_вечер'

export interface DayWindow {
  code: WindowCode
  title: string
  /** Ориентир, не расписание. 'HH:MM'. */
  startsAt: string
  endsAt: string
  idx: number
  /** Занято по умолчанию: работа, дорога. Профиль дня может переопределить. */
  blockedByDefault: boolean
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
  /** Выполняется по инструкциям, с журналом и пошаговым контролем (см. Прецизионность.md). */
  precision: boolean
  /**
   * Физическое усилие — единственный признак энергии, который вводится,
   * а не выводится (см. EnergyType). По умолчанию снят: большинство
   * операций не физические.
   */
  effort: boolean
  /** Минимальный вариант на дни с низким ресурсом. */
  microVersion: string | null
  /** Последовательность вместо слияния: порядок задан явно. */
  afterId: string | null
  /** Оси группировки: одна-поездка, один-инвентарь, один-контакт, пока-жду. */
  tags: string[]
  plannedFor: string | null
  doneAt: string | null
  /** В какое окно планируется. null — окно не выбрано. */
  window: WindowCode | null
  /** Оценка длительности в минутах. Заглушка, калибруется фактом. */
  durationMin: number | null
  /** Факт. Заполняется при выполнении, копится для калибровки оценок. */
  durationActualMin: number | null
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
  window: WindowCode | null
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
  /** Задаётся раз на шаблоне — при создании экземпляра дня копируется в Operation.effort без ручного ввода. */
  effort: boolean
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
  /** Занятые окна конкретного дня. Переопределяет blockedByDefault. */
  blockedWindows: WindowCode[]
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
  countermeasureStreak: 5,
  cycleReplacementsBeforeNorm: 3,
  errorThresholdSameContext: 3,
  errorThresholdCrossContext: 2,
  difficultyLow: 3,
  difficultyTargetMin: 6,
  difficultyTargetMax: 7,
  staleContactDays: 21,
  procedureStaleMonths: 12,
  noProgressDays: 14,
  /**
   * Оценка длительности операции без указанного durationMin. Заглушка
   * для оценки неопределённости (см. patch-time.md) — не привязана
   * к energyCost: время и энергия остаются разными ресурсами.
   */
  defaultDurationMin: 30,
  /**
   * Профиль переносимости — личная характеристика, задаётся раз
   * (см. Энергия.md#ПЕРЕНОСИМОСТЬ И ЛИМИТЫ ПО ТИПАМ). Стартовые
   * значения — самооценка автора, догадка как и остальные пороги.
   */
  energyCarry: {
    физический: 8,
    умственный: 5,
    социальный: 4,
    сенсорный: 5,
  } as Record<EnergyType, number>,
  /**
   * Множитель профиля дня поверх переносимости. Из Энергия.md — там
   * заданы только будни/выходные/отпуск/болезнь; множитель для
   * «дистанция» не описан методологией и подобран по аналогии с
   * «болезнь» (тоже низкоресурсный день) — до проверки практикой.
   */
  dayProfileEnergyMultiplier: {
    будни: 0.6,
    выходные: 1.0,
    отпуск: 1.1,
    болезнь: 0.3,
    дистанция: 0.35,
  } as Record<DayProfile, number>,
} as const

/* ────────────────────────────────────────────────────────────
   База
   ──────────────────────────────────────────────────────────── */

export class SusDb extends Dexie {
  directives!: EntityTable<Directive, 'id'>
  places!: EntityTable<Place, 'id'>
  windows!: EntityTable<DayWindow, 'code'>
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

    // Аддитивно: время как второй ресурс планирования (см. patch-time.md).
    // Остальные таблицы не перечисляются — Dexie сохраняет их из version(1).
    this.version(2)
      .stores({
        windows: 'code, idx',
        operations:
          'id, checkpointId, cycleDayId, procStepId, contactId, status, plannedFor, window, *tags',
      })
      .upgrade(async (tx) => {
        await tx
          .table('operations')
          .toCollection()
          .modify((op: Operation) => {
            op.window = null
            op.durationMin = null
            op.durationActualMin = null
          })
        await tx
          .table('days')
          .toCollection()
          .modify((d: Day) => {
            d.blockedWindows =
              d.profile === 'будни' ? ['дорога_туда', 'работа', 'дорога_обратно'] : []
          })
      })

    // Аддитивно: прецизионность переезжает с цели на операцию, у операции
    // появляется явный признак физического усилия (см. Прецизионность.md,
    // Энергия.md). Индексы не меняются — только форма записей.
    this.version(3)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('goals')
          .toCollection()
          .modify((g: Goal & { depth?: unknown }) => {
            delete g.depth
          })
        await tx
          .table('operations')
          .toCollection()
          .modify((op: Operation) => {
            op.precision = false
            op.effort = false
          })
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

/**
 * Операция от шага внешней процедуры обязана иметь оценку длительности.
 * Это часто очередь или приём на два-три часа — дефолт в 30 минут
 * систематически занижает именно такие операции (см. patch-time.md).
 */
export function assertProcStepDuration(op: Operation): void {
  if (op.procStepId !== null && op.durationMin === null) {
    throw new Error(`Операция ${op.id}: у шага процедуры должна быть указана длительность`)
  }
}

/**
 * Прецизионная операция — самая долгая, и молчаливый дефолт здесь
 * врёт опаснее всего (см. Прецизионность.md). То же правило, что для
 * операций от шага процедуры.
 */
export function assertPrecisionDuration(op: Operation): void {
  if (op.precision && op.durationMin === null) {
    throw new Error(`Операция ${op.id}: прецизионная операция должна иметь указанную длительность`)
  }
}
