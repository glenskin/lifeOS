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

/**
 * Механика выполнения, не содержание. Содержание задаёт директива.
 * Было 'работа' — переименовано в 'действие': пересекалось со словом
 * «работа» в значении найма (см. задача 3, п. 5.1).
 */
export type OperationKind = 'действие' | 'контакт' | 'ожидание'

export type OperationStatus =
  | 'не_начата'
  | 'сегодня'
  | 'выполнена'
  | 'перенесена'
  | 'ожидание'
  | 'заблокирована'
  /** Экземпляр цикла: операция дня не выполнена (см. Циклы.md#Отслеживание). */
  | 'пропущена'

/**
 * 0 допустим для любой операции — у большинства бытовых циклов
 * энергия не расходуется вовсе, время идёт без энергии (см. Энергия.md,
 * задача 3, часть 1). Для операции цикла 0 — значение по умолчанию.
 */
export type EnergyCost = 0 | 1 | 2 | 3

export type Category = 'жёлтая' | 'зелёная' | 'оранжевая' | 'фиолетовая' | 'бирюзовая' | 'красная'

export type Outcome = 'лучше' | 'так_же' | 'хуже'

export type SystemStatus = 'активна' | 'спящая' | 'архив'

export type EntryKind = 'доход' | 'альфа_пассив' | 'бета_пассив'

/** Е — единовременный, П — продолжительный. Обозначения из архива 2017. */
export type EntryMode = 'Е' | 'П'

/**
 * Профиль — про расписание (какие окна доступны), не про самочувствие
 * (см. Режим_дня.md#ПРОФИЛИ_РЕЖИМА). «Болезнь» здесь больше нет —
 * она целиком переехала в State: болеть можно и в выходной.
 */
export type DayProfile = 'буднидома' | 'будниофис' | 'выходные' | 'отпуск' | 'дистанция3'

/**
 * Состояние — вторая, независимая от профиля ось: сколько ресурса
 * доступно сегодня (см. Состояние.md). Единственный владелец таблицы
 * множителей — LIMITS.stateMultiplier.
 */
export type State = 'обычное' | 'сниженныйтонус' | 'болезнь' | 'напределе'

export type EventSource = 'внешнее' | 'внутреннее' | 'бета_сигнал'

export type EventLevel = 'омега' | 'альфа' | 'бета' | 'без_последствий'

/**
 * Четыре формы (см. Циклы.md#Периодичность): без ограничения по дням ·
 * по дням недели · раз в период (интервал от факта, не от календаря —
 * см. Циклы.md, задача 3, часть 2) · по случаю (не порождается по
 * расписанию, только явным действием). 'без_ограничения' — переименовано
 * из 'ежедневно' миграцией v7→v8 (задача 7, п. 6.3): прежнее название
 * обещало «каждый день» и не выполняло обещания — фактические дни
 * задаёт список профилей (Cycle.profiles), а не сама периодичность.
 * Убрана была только «N раз в неделю» — миграция v3→v4 переводит именно
 * её в дни_недели с пустым списком и паузой, остальные формы переносятся
 * без потерь.
 */
export type CyclePeriodicity =
  | { kind: 'без_ограничения' }
  | { kind: 'дни_недели'; days: number[] }
  | { kind: 'interval'; minDays: number }
  | { kind: 'по_случаю' }

/**
 * Умственный и социальный выводятся из вида операции. Физический вывести
 * не из чего: все прочие поля описывают обстоятельства (с кем, где), а
 * усилие — про тело и следа в обстоятельствах не оставляет («нарубить
 * дрова» и «разобрать документы» неотличимы по виду и месту). Поэтому
 * физический — единственный тип, отмечаемый явно, через Operation.effort
 * (см. Энергия.md). Сенсорный не тип, а модификатор стоимости места —
 * см. Place.factors, computed.ts#placeFactorBonus (задача 5, часть 4):
 * у него не было собственного источника, он выводился только из места.
 */
export type EnergyType = 'физический' | 'умственный' | 'социальный'

/**
 * Разовая перегрузка операции экземпляра цикла: заменить, пропустить,
 * сократить до микроверсии — или перегрузить длительность/стоимость/
 * усилие/заметку, не меняя названия ('перегрузка', см. задача 4,
 * часть 3: «Готовка» осталась «Готовкой», просто сегодня варится рагу
 * на 120 минут вместо обычных 40). Шаблон при этом не трогается ни
 * при каком значении (см. Циклы.md#Разовая_замена). Применимо только
 * к операциям, принадлежащим cycleDayId; для прочих владельцев
 * остаётся 'нет'.
 */
export type OperationOverride = 'нет' | 'замена' | 'пропуск' | 'микро' | 'перегрузка'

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

/**
 * У места есть профиль нагрузки: одна операция дома и в зале стоит
 * по-разному. Прибавка к стоимости больше не хранится отдельным числом —
 * она считается из factors: каждый фактор нагрузки даёт +1, потолок 3
 * (см. computed.ts#placeFactorBonus, задача 5, часть 4). Список факторов —
 * единственный источник правды о нагрузке места.
 */
export interface Place {
  id: string
  name: string
  factors: string[]
}

/**
 * Окна — не календарь: сдвиг границы двигает только соседнюю границу,
 * не всё планирование (см. Время.md). Строка, а не литеральный union:
 * фиксированность на практике держат сид (ровно четыре записи — утро/
 * день/вечер/ночь) и отсутствие в интерфейсе кнопки «создать окно»
 * (задача 7, п. 1.4), а не тип. Понадобится пятое окно позже — заводится
 * без миграции, тип уже это позволяет.
 */
export type WindowCode = string

/**
 * Окно — фиксированный отрезок суток, а не занятие (задача 7, часть 1):
 * прежние «Дорога», «Обед», «Рабочее» дублировали циклы, которые их
 * наполняли. Длина окна и есть его вместимость — отдельного поля нет,
 * свободное время считается как остаток за вычетом операций
 * (computeWindowCapacity). Порядок не хранится отдельно — следует из
 * start (см. computed.ts). Границы редактируются на /rhythms; правка
 * одной двигает и соседнее окно — см. repo.ts#setWindowBoundary.
 */
export interface DayWindow {
  code: WindowCode
  title: string
  /** 'HH:MM'. */
  start: string
  /** 'HH:MM'. У «ночи» меньше start — окно пересекает полночь (см. Время.md). */
  end: string
}

/**
 * Зона — уровень между директивой и циклом (задача 9, часть 1). Внутри
 * одной директивы сосуществуют рутина и рост, и тип влияния директивы
 * целиком врёт: «Улучшение финансов» — улучшение, но наём внутри неё —
 * поддержание. Зона несёт тип влияния и норму; цикл и разовая операция
 * ссылаются на зону, а не хранят это сами (см. Зоны_развития.md,
 * Сохранение_здоровья.md).
 */
export interface Zone {
  id: string
  /** Зона не существует без директивы. */
  directiveId: number
  name: string
  influence: Influence
  /** Одна фраза: почему зона требует того, что требует — не расписание. */
  norm: string
}

/**
 * Единственная строка настроек — переносимость по типам, введённая
 * пользователем (см. задача 4, п. 1.1), а не догадка автора в LIMITS.
 * LIMITS.energyCarryOps остаётся как заводское значение по умолчанию,
 * которым засевается эта запись при первом запуске.
 */
export interface Settings {
  id: 'singleton'
  energyCarryOps: Record<EnergyType, number>
}

/* ────────────────────────────────────────────────────────────
   α — цели
   ──────────────────────────────────────────────────────────── */

export interface Goal {
  id: string
  directiveId: number
  /** Необязательно — не каждая цель укладывается в существующую зону (задача 9, п. 1.6). */
  zoneId: string | null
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

export type ResourceNeedKind = 'деньги' | 'инвентарь' | 'материал'

export type InventoryResolution = 'уже_есть' | 'купить' | 'аренда'

/**
 * Потребность вводится на чек-поинте, не на цели (см.
 * Управление_ресурсами.md#Потребность_вводится_на_чек-поинте,_не_на_цели):
 * смета цели — агрегат снизу вверх по этим записям, не отдельно
 * вводимая сумма. Поля, не относящиеся к текущему kind, остаются null —
 * какие именно см. assertResourceNeedShape.
 */
export interface ResourceNeed {
  id: string
  checkpointId: string
  kind: ResourceNeedKind
  /** Повод (деньги) или название (инвентарь при купить/аренда, материал). */
  label: string
  /** kind=деньги — сумма; kind=материал — цена за единицу, необязательно. */
  amount: number | null
  /** Только kind=материал. */
  quantity: number | null
  /** Только kind=инвентарь. */
  inventoryResolution: InventoryResolution | null
  /** Только kind=инвентарь, resolution=уже_есть. */
  inventoryItemId: string | null
  /** Только kind=инвентарь, resolution=аренда — одна сумма за весь срок. */
  rentCost: number | null
}

/**
 * Операция принадлежит ровно одному владельцу: чек-поинту, дню цикла,
 * шагу процедуры или зоне (четвёртый владелец — разовая операция без
 * чек-поинта, дня цикла и шага процедуры, см. задача 9, часть 3).
 * Проверяется в assertSingleOwner.
 */
export interface Operation {
  id: string
  checkpointId: string | null
  cycleDayId: string | null
  procStepId: string | null
  /** Владелец разовой операции (задача 9, часть 3) — форма проще, чем у операции цели: без чек-поинта, без результата, без фазы. */
  zoneId: string | null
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
  /**
   * Автономный интервал: доступна не раньше, чем через N минут после
   * завершения afterId — время идёт само, без пользователя (стирка,
   * духовка, срок изготовления во внешней системе). null при afterId
   * = null не имеет смысла; действует только вместе с afterId
   * (см. Время.md#АВТОНОМНЫЙ_ИНТЕРВАЛ, задача 3, часть 3).
   */
  notBeforeMin: number | null
  /** Что сделано с унаследованной операцией сегодня. Не трогает шаблон. */
  overrideKind: OperationOverride
  /**
   * Свободный текст у перегруженного экземпляра — переменный состав,
   * который не стоит разбивать на отдельные операции («пол, санузел,
   * раковина, пыль» вместо четырёх строк «Уборки», см. задача 4, п. 3.1).
   * Операция выполняется целиком или никак — заметка описывает состав,
   * не создаёт подопераций.
   */
  instanceNote: string | null
  /**
   * Ручной ответ на «какой тип?», когда каскад вывода не сработал ни
   * по одному правилу и стоимость не ноль (см. Энергия.md, задача 4,
   * часть 4). Последний фолбэк перед дефолтным «умственный» в
   * deriveEnergyType — не подменяет и не переставляет остальные
   * правила каскада.
   */
  energyTypeOverride: EnergyType | null
  /** Оси группировки: одна-поездка, один-инвентарь, один-контакт, пока-жду. */
  tags: string[]
  plannedFor: string | null
  doneAt: string | null
  /**
   * Момент завершения (ISO-инстант, не календарная дата) — нужен для
   * автономного интервала: «не раньше через N минут» считается от
   * точного момента, не от дня. Это абсолютный инстант, а не
   * локальная календарная дата — часовой пояс здесь уместен, в
   * отличие от дня недели (см. п. 0.1).
   */
  doneAtTs: string | null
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
  /**
   * Обязательно (задача 9, п. 1.6) — тип влияния и размыкатель цепи
   * берутся у зоны, а не хранятся на цикле (см. Zone, markCycleInstanceSkipped
   * в repo.ts).
   */
  zoneId: string
  code: string
  title: string
  periodicity: CyclePeriodicity
  window: WindowCode | null
  dependsOnCycleId: string | null
  /**
   * Единственная роль — участие в баллах (см. задача 3, п. 1.2).
   * На бюджет энергии и на видимость на «Сегодня» больше не влияет:
   * эту работу делает стоимость 0 у большинства бытовых операций.
   */
  tracked: boolean
  placeId: string | null
  /**
   * Размыкатель цепи (14 пропусков подряд) или миграция формы
   * «N раз в неделю» ставят сюда true. Пауза — не удаление:
   * ensureInstances просто не порождает экземпляры для цикла на паузе.
   */
  paused: boolean
  /**
   * Операции этого цикла сворачиваются в одну строку на «Сегодня» —
   * важность задаётся циклом, а не длительностью (см. задача 3, п. 4.4,
   * перенесено с директивы в задаче 5, п. 5.3: настройка стояла далеко
   * от места, где виден её эффект). Операции целей не сворачиваются
   * никогда, независимо от этого флага.
   */
  collapseOnToday: boolean
  /**
   * Список профилей, в которых цикл существует (см. Циклы.md#ЦИКЛ_И_
   * ПРОФИЛЬ_ДНЯ, задача 6, часть 4). Пусто — во всех профилях, значение
   * по умолчанию. Без этого поля офисные дни пришлось бы записывать
   * дважды: в периодичности цикла и в активном профиле — переключатель
   * должен быть один, профиль дня.
   */
  profiles: DayProfile[]
  /**
   * Поля бывшего CycleOp, перенесённые прямо на цикл (задача 9.5): у
   * цикла ровно одна операция, отдельная сущность-строка не нужна
   * (см. Циклы.md#ЦИКЛ_—_ЭТО_ОДНО_ДЕЛО_С_РИТМОМ). 0 — значение по
   * умолчанию для стоимости (см. задача 3, п. 1.1).
   */
  durationMin: number | null
  energyCost: EnergyCost
  /** Задаётся раз на цикле — при создании экземпляра дня копируется в Operation.effort без ручного ввода. */
  effort: boolean
  microVersion: string | null
}

export type CycleInstanceStatus = 'запланирован' | 'частично' | 'выполнен' | 'пропущен'

/**
 * Экземпляр дня. Шаблон (Cycle) не знает ни про даты, ни про
 * выполнение — это единственное место, где живут отметки (см.
 * Циклы.md#Шаблон_и_экземпляр). Операции самого экземпляра — обычные
 * строки operations с cycleDayId = этот id: CLAUDE.md запрещает
 * заводить под них отдельную таблицу («операция принадлежит ровно
 * одному владельцу... не разделять на три таблицы»).
 */
export interface CycleInstance {
  id: string
  cycleId: string
  onDate: string
  status: CycleInstanceStatus
  /** Одна и та же замена повторилась 3 раза подряд — показывается в обзоре, шаблон не меняет. */
  suggestTemplateChange: boolean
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

export type InventoryDesignation = 'базовый' | 'целевой' | 'экипировка'

/**
 * Минимальная версия из Инвентарь.md — только то, что нужно резолюции
 * «уже есть» у ResourceNeed. Регламент, критичность, состояние,
 * собственность — не сюда, они принадлежат будущему полноценному
 * экрану «Инвентарь» (см. задача «ресурсы цели», шаг 2, «Чего нет»).
 */
export interface InventoryItem {
  id: string
  name: string
  designation: InventoryDesignation
}

export type ControlDateKind = 'доход' | 'β-пассив'
export type ControlDateOccurrence = 'Е' | 'П'

/**
 * Гроссбух контрольных дат (задача «финансовый прогноз», шаг 2, см.
 * Управление_ресурсами.md#МОДУЛЬ:_ФИНАНСОВЫЙ_ПРОГНОЗ). Хранит только
 * записи, введённые вручную — денежные потребности чек-поинтов целей
 * не дублируются сюда отдельной записью с source/sourceResourceNeedId,
 * как черновик схемы в задаче предполагал: они собираются на лету join'ом
 * по незавершённым чек-поинтам (см. computed.ts#computeGoalLedgerRows),
 * поэтому правка ResourceNeed или отметка чек-поинта достигнутым сразу
 * отражается в /finance без риска зависшей копии.
 */
export interface ControlDateEntry {
  id: string
  label: string
  kind: ControlDateKind
  occurrence: ControlDateOccurrence
  /** occurrence = Е */
  date: string | null
  /** occurrence = П */
  dateFrom: string | null
  dateTo: string | null
  /** Положительное число — знак определяется kind при подсчёте. */
  amount: number
}

/**
 * Единственная запись-синглтон — баланс на стартовую дату месяца
 * (см. Управление_ресурсами.md#Смета_цели: «стартовый баланс — не строка
 * гроссбуха, отдельное поле месяца»). Не история по месяцам — задача
 * прямо разрешает упростить до одного текущего числа, не мудрить.
 */
export interface FinanceState {
  id: 'singleton'
  startBalance: number
}

/* ────────────────────────────────────────────────────────────
   День и события
   ──────────────────────────────────────────────────────────── */

export interface Day {
  onDate: string
  profile: DayProfile
  /**
   * Ресурс сегодня, независимо от профиля (см. Состояние.md). Ставится
   * вручную одним тапом, по умолчанию — обычное. Не путать с profile:
   * профиль про окна, state про то, сколько энергии в них есть.
   */
  state: State
  energyPhysical: number | null
  energyMental: number | null
  /**
   * Устаревшее поле версии 1–3: бюджет считался как одно число из
   * BASE_BUDGET[profile]. computeDayBudget его больше не читает —
   * пул считается по типам из LIMITS.energyCarryOps (см. computed.ts).
   * Оставлено ради аддитивности миграции v3→v4.
   */
  budget: number
  /** Устаревшее поле: computeDayBudget больше не вычитает факторы нагрузки из пула. */
  loadFactors: { name: string; category: string; value: number }[]
  focusOperationId: string | null
  /**
   * Устаревшее поле версий 1–4: занятые окна задавались списком кодов
   * поверх DayWindow.blockedByDefault. Обе сущности исчезли в задаче 4 —
   * «занято» теперь означает capacityMin = 0 у пары (профиль, окно)
   * в ProfileWindow. computeWindowCapacity это поле больше не читает.
   */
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
   * Заводское значение по умолчанию — источником правды для
   * computeDayBudget стала таблица settings (задача 4, п. 1.1):
   * переносимость теперь вводит пользователь на экране «Режим дня»,
   * а не читает догадку автора отсюда напрямую. Этой записью только
   * засевается settings при первом запуске (см. seed.ts).
   * Переносимость задаётся в операциях, хранится в единицах
   * (см. Энергия.md#ПЕРЕНОСИМОСТЬ_ЗАДАЁТСЯ_В_ОПЕРАЦИЯХ). Обычная
   * операция = стоимость 2, поэтому бюджет буден = ops × 2.
   */
  energyCarryOps: {
    физический: 1,
    умственный: 2,
    социальный: 1,
  } as Record<EnergyType, number>,
  /**
   * Множитель профиля дня поверх переносимости (см. Энергия.md).
   * дистанция3 обнуляет социальный отдельно, в computeDayBudget —
   * это не общий множитель типа, а исключение только для одного
   * профиля и одного типа (см. Циклы.md/Режим_дня.md).
   */
  dayProfileEnergyMultiplier: {
    буднидома: 1.0,
    будниофис: 1.0,
    выходные: 1.6,
    отпуск: 1.8,
    дистанция3: 1.6,
  } as Record<DayProfile, number>,
  /**
   * Единственный владелец этой таблицы — Состояние.md. Неравномерность
   * по типам — суть состояния: «на пределе» социальная проседает
   * втрое, физическая почти не меняется.
   */
  stateMultiplier: {
    обычное: { физический: 1.0, умственный: 1.0, социальный: 1.0 },
    сниженныйтонус: { физический: 0.5, умственный: 0.6, социальный: 0.7 },
    болезнь: { физический: 0.3, умственный: 0.4, социальный: 0.3 },
    напределе: { физический: 0.9, умственный: 0.6, социальный: 0.3 },
  } as Record<State, Record<EnergyType, number>>,
  /** Цикл, пропущенный столько дней подряд, ставится на паузу (см. Циклы.md#Отслеживание). */
  cycleChainBreakSkips: 14,
} as const

/* ────────────────────────────────────────────────────────────
   База
   ──────────────────────────────────────────────────────────── */

export class SusDb extends Dexie {
  directives!: EntityTable<Directive, 'id'>
  places!: EntityTable<Place, 'id'>
  zones!: EntityTable<Zone, 'id'>
  windows!: EntityTable<DayWindow, 'code'>
  settings!: EntityTable<Settings, 'id'>
  goals!: EntityTable<Goal, 'id'>
  checkpoints!: EntityTable<Checkpoint, 'id'>
  operations!: EntityTable<Operation, 'id'>
  cycles!: EntityTable<Cycle, 'id'>
  cycleInstances!: EntityTable<CycleInstance, 'id'>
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
  inventoryItems!: EntityTable<InventoryItem, 'id'>
  resourceNeeds!: EntityTable<ResourceNeed, 'id'>
  controlDateEntries!: EntityTable<ControlDateEntry, 'id'>
  financeState!: EntityTable<FinanceState, 'id'>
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
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма дня версии 1, до переименования профилей в v4
          .modify((d: any) => {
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

    /**
     * Аддитивно: экземпляры циклов (см. Циклы.md#Шаблон_и_экземпляр,
     * задача 1, скорректировано задачей 3 п. 0.2 — эта версия схемы
     * ещё не выходила за пределы разработки, второй правки достаточно,
     * версия(5) не заводится). Только новая таблица cycleInstances —
     * существующие индексы не трогаются. Данные переносятся, а не
     * стираются:
     *   - profile: будни→буднидома, дистанция→дистанция3,
     *     болезнь как профиль исчезает — переходит в новое поле state;
     *   - periodicity: строковая форма → { kind }. Раскладываются все
     *     формы, кроме «N раз в неделю» (и неразличимого от нею
     *     легаси-значения «раз_в_неделю») — только они не строятся в
     *     расписание и переводятся в дни_недели с пустым списком и
     *     паузой (см. Циклы.md#Периодичность, задача 3 п. 0.2);
     *   - cycleOps: durationMin — новое поле, null для существующих;
     *   - operations: templateOpId/overrideKind/notBeforeMin/doneAtTs —
     *     новые поля, для всех существующих операций значений не было;
     *   - directives: collapseOnToday — новое поле, false по умолчанию;
     *   - windows: capacityMin — новое поле; для уже существующих окон
     *     ставится грубая оценка, тут же перезаписываемая seed().
     */
    this.version(4)
      .stores({
        cycleInstances: 'id, cycleId, onDate, [cycleId+onDate]',
      })
      .upgrade(async (tx) => {
        await tx
          .table('days')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма дня версий 1–3, до введения State
          .modify((d: any) => {
            const legacyProfile = d.profile
            if (legacyProfile === 'болезнь') {
              d.profile = 'буднидома'
              d.state = 'болезнь'
            } else {
              if (legacyProfile === 'будни') d.profile = 'буднидома'
              else if (legacyProfile === 'дистанция') d.profile = 'дистанция3'
              d.state = 'обычное'
            }
          })
        await tx
          .table('cycles')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма цикла версий 1–3, до введения CyclePeriodicity
          .modify((c: any) => {
            const legacy = c.periodicity
            if (legacy === 'ежедневно') {
              c.periodicity = { kind: 'ежедневно' }
              c.paused = false
            } else if (legacy === 'дни_недели') {
              const days =
                typeof c.periodicityValue === 'string' && c.periodicityValue.length > 0
                  ? c.periodicityValue
                      .split(',')
                      .map((s: string) => Number(s.trim()))
                      .filter((n: number) => !Number.isNaN(n))
                  : []
              c.periodicity = { kind: 'дни_недели', days }
              c.paused = false
            } else if (legacy === 'раз_в_период') {
              const minDays =
                typeof c.periodicityValue === 'string' && Number(c.periodicityValue) > 0
                  ? Number(c.periodicityValue)
                  : 30
              c.periodicity = { kind: 'interval', minDays }
              c.paused = false
            } else if (legacy === 'по_событию') {
              c.periodicity = { kind: 'по_случаю' }
              c.paused = false
            } else {
              // раз_в_неделю / n_раз_в_неделю: единственные снятые формы
              // (см. задача 3, п. 0.2) — расписание из них не построить.
              c.periodicity = { kind: 'дни_недели', days: [] }
              c.paused = true
            }
            delete c.periodicityValue
            c.physicalActivity = false
          })
        await tx
          .table('cycleOps')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма CycleOp, снятая целиком задачей 9.5
          .modify((op: any) => {
            op.durationMin = null
          })
        await tx
          .table('operations')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- templateOpId снят задачей 9.5, здесь ещё существовал
          .modify((op: any) => {
            op.templateOpId = null
            op.overrideKind = 'нет'
            op.notBeforeMin = null
            op.doneAtTs = null
          })
        await tx
          .table('directives')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма директивы версий 1–5: collapseOnToday здесь появлялось и снималось миграцией v5→v6
          .modify((d: any) => {
            d.collapseOnToday = false
          })
        await tx
          .table('windows')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма окна версии 1–3, до переезда вместимости в ProfileWindow (v5)
          .modify((w: any) => {
            // Грубая оценка на момент миграции — seed() перезаписывает
            // её точным значением сразу после открытия базы.
            w.capacityMin = Math.max(0, Math.round(minutesBetweenRaw(w.startsAt, w.endsAt) * 0.3))
          })
      })

    /**
     * Аддитивно: вертикальный срез становится вводимым, а не только
     * отображаемым (см. задача 4). Новые таблицы profileWindows и
     * settings; существующие индексы не трогаются.
     *   - windows: startsAt/endsAt/blockedByDefault/capacityMin
     *     удаляются из записей — окно обещает только idx (п. 1.3).
     *     Старое глобальное capacityMin переносится в profileWindows
     *     для всех пяти профилей как отправная точка — seed()
     *     перезапишет её осмысленными per-профильными значениями
     *     сразу после открытия базы;
     *   - settings: одна запись-синглтон с energyCarryOps, засеянная
     *     из LIMITS.energyCarryOps (п. 1.1);
     *   - operations: instanceNote/energyTypeOverride — новые поля,
     *     null у всех существующих операций.
     */
    this.version(5)
      .stores({
        profileWindows: '[profile+window], profile, window',
        settings: 'id',
      })
      .upgrade(async (tx) => {
        const profiles: DayProfile[] = ['буднидома', 'будниофис', 'выходные', 'отпуск', 'дистанция3']
        const oldWindows = (await tx.table('windows').toArray()) as Array<
          DayWindow & { capacityMin?: number }
        >
        for (const w of oldWindows) {
          const oldCapacity = typeof w.capacityMin === 'number' ? w.capacityMin : 0
          for (const profile of profiles) {
            await tx.table('profileWindows').put({ profile, window: w.code, capacityMin: oldCapacity })
          }
        }
        await tx
          .table('windows')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма окна версий 1–4, до переезда вместимости в ProfileWindow
          .modify((w: any) => {
            delete w.startsAt
            delete w.endsAt
            delete w.blockedByDefault
            delete w.capacityMin
          })

        await tx.table('settings').put({
          id: 'singleton',
          energyCarryOps: { физический: 1, умственный: 2, социальный: 1, сенсорный: 1 },
        })

        await tx
          .table('operations')
          .toCollection()
          .modify((op: Operation) => {
            op.instanceNote = null
            op.energyTypeOverride = null
          })
      })

    /**
     * Аддитивно: расписание дня, сенсорный как модификатор, режимы плана
     * и выполнения (см. Время.md, Режим_дня.md, Энергия.md, Циклы.md,
     * задача 5). Новых таблиц нет — только новые/удалённые поля:
     *   - windows: segments — новое поле, [] у всех существующих окон
     *     (п. 1.1: время справочное, пустой список — «не задано»);
     *   - cycles: collapseOnToday — переносится со старой директивы
     *     цикла (п. 5.3: настройка была далеко от места, где виден её
     *     эффект), а не сбрасывается в false;
     *   - directives: collapseOnToday удаляется — свёртка теперь
     *     свойство цикла, не директивы;
     *   - days: windowCapacityOverrides — новое поле, [] у всех
     *     существующих дней (п. 2.7);
     *   - places: loadBonus удаляется — нагрузка места считается из
     *     factors на лету (п. 4.2, см. computed.ts#placeFactorBonus);
     *   - operations: energyTypeOverride = 'сенсорный' → 'умственный',
     *     стоимость не трогается (п. 4.5) — тип 'сенсорный' исчезает
     *     из EnergyType, override на него больше не валиден;
     *   - settings: energyCarryOps лишается ключа 'сенсорный'.
     */
    this.version(6)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('windows')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма окна версий 2–7, до удаления segments миграцией v8
          .modify((w: any) => {
            w.segments = []
          })

        const directiveCollapse = new Map<number, boolean>()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма директивы версий 1–5, до удаления collapseOnToday
        for (const d of (await tx.table('directives').toArray()) as any[]) {
          directiveCollapse.set(d.id, Boolean(d.collapseOnToday))
        }
        await tx
          .table('cycles')
          .toCollection()
          .modify((c: Cycle) => {
            c.collapseOnToday = directiveCollapse.get(c.directiveId) ?? false
          })
        await tx
          .table('directives')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма директивы версий 1–5, до удаления collapseOnToday
          .modify((d: any) => {
            delete d.collapseOnToday
          })

        await tx
          .table('days')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма дня версий 2–7, до удаления windowCapacityOverrides миграцией v8
          .modify((d: any) => {
            d.windowCapacityOverrides = []
          })

        await tx
          .table('places')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма места версий 1–5, до удаления loadBonus
          .modify((p: any) => {
            delete p.loadBonus
          })

        await tx
          .table('operations')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- energyTypeOverride версий 1–5 мог содержать 'сенсорный', снятый из EnergyType
          .modify((op: any) => {
            if (op.energyTypeOverride === 'сенсорный') op.energyTypeOverride = 'умственный'
          })

        const settings = (await tx.table('settings').get('singleton')) as
          | { id: 'singleton'; energyCarryOps: Record<string, number> }
          | undefined
        if (settings) {
          delete settings.energyCarryOps['сенсорный']
          await tx.table('settings').put(settings)
        }
      })

    /**
     * Аддитивно: профиль у цикла, окно у операции шаблона, починка
     * артефакта миграции v4→v5 (см. Циклы.md#ЦИКЛ_И_ПРОФИЛЬ_ДНЯ,
     * Время.md, задача 6):
     *   - cycles: profiles — новое поле, [] у всех существующих циклов
     *     (п. 4: пусто значит «во всех профилях», как было по факту);
     *   - cycleOps: window — новое поле, null у всех существующих
     *     операций шаблона (наследуют окно цикла, как и раньше — это
     *     чистое расширение, а не смена поведения);
     *   - profileWindows: миграция v4→v5 копировала одно старое
     *     window.capacityMin (само по себе грубая оценка «длина×0.3» из
     *     v3→v4) во все пять профилей одинаково, а seed() эту заглушку
     *     осмысленными значениями так и не заменил — он досевает только
     *     пустые таблицы, а эта уже была заполнена миграцией раньше
     *     (см. задача 6, часть 1.3/1.4). Признак артефакта — одно и то
     *     же число во всех пяти профилях сразу: ручной ввод через
     *     ProfileWindowsEditor правит один профиль за раз и такой
     *     синхронности не даёт. Такие записи обнуляются (capacityMin =
     *     null — вместимость не отслеживается), а не подгоняются под
     *     сегодняшние догадки seed.ts: числа, которых не было, не
     *     восстанавливаются, а помечаются как отсутствующие.
     */
    this.version(7)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('cycles')
          .toCollection()
          .modify((c: Cycle) => {
            c.profiles = []
          })

        await tx
          .table('cycleOps')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма CycleOp, снятая целиком задачей 9.5
          .modify((op: any) => {
            op.window = null
          })

        // ProfileWindow как тип больше не существует (снят миграцией v7→v8,
        // задача 7, п. 1.1) — здесь нужна только форма записей той эпохи.
        type LegacyProfileWindow = { profile: DayProfile; window: WindowCode; capacityMin: number | null }
        const allProfileWindows = (await tx.table('profileWindows').toArray()) as LegacyProfileWindow[]
        const byWindow = new Map<WindowCode, LegacyProfileWindow[]>()
        for (const pw of allProfileWindows) {
          byWindow.set(pw.window, [...(byWindow.get(pw.window) ?? []), pw])
        }
        const allProfiles: DayProfile[] = ['буднидома', 'будниофис', 'выходные', 'отпуск', 'дистанция3']
        for (const [, rows] of byWindow) {
          if (rows.length !== allProfiles.length) continue
          const values = rows.map((r) => r.capacityMin)
          const first = values[0]
          const isArtifact = typeof first === 'number' && values.every((v) => v === first)
          if (!isArtifact) continue
          for (const row of rows) {
            await tx.table('profileWindows').put({ ...row, capacityMin: null })
          }
        }
      })

    /**
     * Аддитивно: четыре фиксированных окна суток вместо семи именованных
     * по занятию, распределённая по окнам вместимость вместо (профиль,
     * окно), мелкие правки части 6 (см. Время.md, Циклы.md, задача 7):
     *   - windows: idx/segments удаляются, start/end — новые поля.
     *     Старые восемь окон заменяются четырьмя (утро/день/вечер/ночь,
     *     см. seed.ts). Коды утро/день/вечер уцелели по названию, но
     *     означают другое — операции/шаблоны, ссылавшиеся на снятые коды
     *     ('дорога_туда', 'обед', 'дорога_обратно', 'поздний_вечер'),
     *     получают window = null («в любое время»): вместимость для них
     *     больше не задана нигде, привязка была бы к окну, которого нет;
     *   - profileWindows: таблица удаляется целиком (п. 1.1) — вместимость
     *     окна теперь равна его длине (end − start), а не свойству пары
     *     (профиль, окно). Профили расходятся не вместимостью окна, а
     *     тем, какие циклы в него попадают;
     *   - days: windowCapacityOverrides удаляется — перегружать больше
     *     нечего, вместимость окна фиксирована его границами;
     *   - cycles: physicalActivity удаляется (п. 6.5) — дублировал effort
     *     операции и разошёлся с ним на живых данных; periodicity.kind
     *     'ежедневно' переименовывается в 'без_ограничения' (п. 6.3);
     *   - cycleOps: placeId — новое поле (п. 6.1), null у всех
     *     существующих — раньше место операции цикла бралось только с
     *     цикла целиком.
     */
    this.version(8)
      .stores({
        windows: 'code',
        profileWindows: null,
      })
      .upgrade(async (tx) => {
        const NEW_WINDOWS: DayWindow[] = [
          { code: 'утро', title: 'Утро', start: '08:00', end: '12:00' },
          { code: 'день', title: 'День', start: '12:00', end: '18:00' },
          { code: 'вечер', title: 'Вечер', start: '18:00', end: '22:00' },
          { code: 'ночь', title: 'Ночь', start: '22:00', end: '08:00' },
        ]
        await tx.table('windows').clear()
        await tx.table('windows').bulkAdd(NEW_WINDOWS)

        const validCodes = new Set(NEW_WINDOWS.map((w) => w.code))
        let nulledGoalOps = 0
        await tx
          .table('operations')
          .toCollection()
          .modify((op: Operation) => {
            if (op.window && !validCodes.has(op.window)) {
              op.window = null
              if (op.checkpointId !== null) nulledGoalOps++
            }
          })
        if (nulledGoalOps > 0) {
          // Диагностика запуска миграции, не телеметрия — остаётся в консоли
          // разработчика, никуда не отправляется (см. CLAUDE.md).
          console.info(
            `Миграция v8: у ${nulledGoalOps} операций целей окно снято — код окна больше не существует`,
          )
        }

        await tx
          .table('cycleOps')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма CycleOp, снятая целиком задачей 9.5
          .modify((op: any) => {
            if (op.window && !validCodes.has(op.window)) op.window = null
            op.placeId = null
          })

        await tx
          .table('cycles')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма цикла версий 1–7, до удаления physicalActivity
          .modify((c: any) => {
            if (c.window && !validCodes.has(c.window)) c.window = null
            delete c.physicalActivity
            if (c.periodicity?.kind === 'ежедневно') c.periodicity = { kind: 'без_ограничения' }
          })

        await tx
          .table('days')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма дня версий 1–7, до удаления windowCapacityOverrides
          .modify((d: any) => {
            delete d.windowCapacityOverrides
          })
      })

    /**
     * Аддитивно: зона — уровень между директивой и циклом (см. Зоны.md,
     * задача 9, часть 1). Новая таблица zones; существующие таблицы
     * получают новое поле, не индекс:
     *   - cycles: zoneId — новое поле, обязательное по домену (§1.6:
     *     «цикл — обязательно»), но взять его для уже существующих
     *     циклов неоткуда: зона как сущность появляется только сейчас, а
     *     seed() досевает только пустые таблицы (см. seed.ts) — частично
     *     заполненная база не привяжет зоны молча. Ставится пустая
     *     строка, не null: тип не nullable по домену, а resetAndReseed
     *     (задача 9, п. 0.2) — штатный путь к согласованному состоянию
     *     для этого прототипа без живых данных (см. CLAUDE.md), не эта
     *     миграция;
     *   - goals: zoneId — новое поле, null у всех существующих
     *     (необязательно по домену, §1.6);
     *   - operations: zoneId — новое поле, null у всех существующих
     *     (четвёртый владелец — существующие операции продолжают иметь
     *     ровно одного из четырёх, см. assertSingleOwner).
     */
    this.version(9)
      .stores({
        zones: 'id, directiveId, influence',
      })
      .upgrade(async (tx) => {
        await tx
          .table('cycles')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма цикла версий 1–8, до появления zoneId
          .modify((c: any) => {
            c.zoneId = ''
          })
        await tx
          .table('goals')
          .toCollection()
          .modify((g: Goal) => {
            g.zoneId = null
          })
        await tx
          .table('operations')
          .toCollection()
          .modify((op: Operation) => {
            op.zoneId = null
          })
      })

    /**
     * Аддитивно, кроме одного явного сноса таблицы (задача 9.5, см.
     * Циклы.md#ЦИКЛ_—_ЭТО_ОДНО_ДЕЛО_С_РИТМОМ): у цикла ровно одна
     * операция, `CycleOp` как отдельная сущность-строка снимается целиком.
     *   - cycles: durationMin/energyCost/effort/microVersion — новые
     *     поля, перенос best-effort по числу CycleOp у цикла. Ровно один —
     *     его значения копируются на цикл. Ноль или больше одного — цикл
     *     получает значения по умолчанию (durationMin: null, energyCost:
     *     0, effort: false, microVersion: null); больше одного — сигнал,
     *     что цикл давно пора было разделить на несколько (см. Циклы.md),
     *     решение ручное, не автоматическое, поэтому не выбирается —
     *     только диагностика в консоли (см. задача 9.5, «Данные»);
     *   - cycleOps: таблица удаляется целиком;
     *   - operations: templateOpId удаляется — с уходом CycleOp это поле
     *     не несёт смысла отдельно от cycleDayId → CycleInstance →
     *     cycleId (единственная связь операции экземпляра с шаблоном).
     */
    this.version(10)
      .stores({ cycleOps: null })
      .upgrade(async (tx) => {
        const legacyOps = (await tx.table('cycleOps').toArray()) as Array<{
          cycleId: string
          durationMin: number | null
          energyCost: EnergyCost
          effort: boolean
          microVersion: string | null
        }>
        const byCycle = new Map<string, typeof legacyOps>()
        for (const op of legacyOps) {
          byCycle.set(op.cycleId, [...(byCycle.get(op.cycleId) ?? []), op])
        }

        let ambiguous = 0
        await tx
          .table('cycles')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- форма цикла версий 1–9, до появления durationMin/energyCost/effort/microVersion
          .modify((c: any) => {
            const ops = byCycle.get(c.id) ?? []
            if (ops.length === 1) {
              c.durationMin = ops[0].durationMin
              c.energyCost = ops[0].energyCost
              c.effort = ops[0].effort
              c.microVersion = ops[0].microVersion
            } else {
              c.durationMin = null
              c.energyCost = 0
              c.effort = false
              c.microVersion = null
              if (ops.length > 1) ambiguous++
            }
          })
        if (ambiguous > 0) {
          // Диагностика запуска миграции, не телеметрия — остаётся в
          // консоли разработчика, никуда не отправляется (см. CLAUDE.md).
          console.info(
            `Миграция v10: у ${ambiguous} циклов было больше одной операции шаблона — поля сброшены к значениям по умолчанию, цикл стоит разделить на несколько вручную (см. Циклы.md)`,
          )
        }

        await tx
          .table('operations')
          .toCollection()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- templateOpId снят задачей 9.5
          .modify((op: any) => {
            delete op.templateOpId
          })
      })

    /**
     * Аддитивно: инвентарь и потребность в ресурсе на чек-поинте (задача
     * «ресурсы цели», шаг 2, см. Управление_ресурсами.md#ОБЕСПЕЧЕННОСТЬ_
     * ЦЕЛИ, Инвентарь.md). Обе таблицы новые, данных до этой версии не
     * было — upgrade не нужен. seed() заполняет inventoryItems шестью
     * позициями из статического списка шага 1 (см. seed.ts), сама
     * таблица пуста до первого запуска.
     */
    this.version(11).stores({
      inventoryItems: 'id',
      resourceNeeds: 'id, checkpointId, kind',
    })

    /**
     * Аддитивно: гроссбух контрольных дат и стартовый баланс месяца
     * (задача «финансовый прогноз», шаг 2, см. Управление_ресурсами.md#
     * МОДУЛЬ:_ФИНАНСОВЫЙ_ПРОГНОЗ). Обе таблицы новые — до этой версии
     * гроссбух жил в React-состоянии /finance (шаг 1), в Dexie данных не
     * было, upgrade не нужен. Fund.balance уже существовал с версии 1
     * (заводился нулём в seed.ts) — здесь просто становится настоящим
     * накопленным остатком вместо нечитаемого поля: миграция схемы Fund
     * не нужна, только новое поведение поверх старого поля (см. repo.ts#
     * applyMonthlyFundAccrual).
     */
    this.version(12).stores({
      controlDateEntries: 'id, kind',
      financeState: 'id',
    })
  }
}

/** Копия minutesBetween из computed.ts — здесь нужна только для миграции, отдельного импорта ради одной строки заводить не стали. */
function minutesBetweenRaw(start: string, end: string): number {
  const [sh, sm] = start.split(':').map(Number)
  const [eh, em] = end.split(':').map(Number)
  return eh * 60 + em - (sh * 60 + sm)
}

export const db = new SusDb()

/**
 * Операция принадлежит ровно одному владельцу.
 * Проверять при записи: Dexie схему не валидирует.
 */
export function assertSingleOwner(op: Operation): void {
  const owners = [op.checkpointId, op.cycleDayId, op.procStepId, op.zoneId].filter(Boolean)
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

/**
 * Прецизионная операция по определению режим mk1 (см. Прецизионность.md,
 * Энергия.md) — стоимость 0 у неё означает ошибочно поставленный
 * признак, а не «время без энергии» (задача 4, п. 6.2). EnergyCost
 * расширен до 0–3 для операций вообще, но не для этой комбинации.
 */
export function assertPrecisionEnergyCost(op: Operation): void {
  if (op.precision && op.energyCost === 0) {
    throw new Error(`Операция ${op.id}: у прецизионной операции стоимость не может быть нулевой`)
  }
}

/**
 * Обязательные поля потребности зависят от kind — Dexie схему не
 * валидирует, проверять при записи (см. ResourceNeed).
 */
export function assertResourceNeedShape(n: ResourceNeed): void {
  if (n.kind === 'деньги') {
    if (n.amount === null) throw new Error(`Потребность ${n.id}: у денег обязательна сумма`)
  } else if (n.kind === 'материал') {
    if (n.quantity === null) throw new Error(`Потребность ${n.id}: у материала обязательно количество`)
  } else {
    if (n.inventoryResolution === null) {
      throw new Error(`Потребность ${n.id}: у инвентаря обязательна резолюция`)
    }
    if (n.inventoryResolution === 'уже_есть' && n.inventoryItemId === null) {
      throw new Error(`Потребность ${n.id}: резолюция «уже есть» требует ссылку на позицию инвентаря`)
    }
    if (n.inventoryResolution === 'аренда' && n.rentCost === null) {
      throw new Error(`Потребность ${n.id}: резолюция «аренда» требует сумму аренды`)
    }
  }
}
