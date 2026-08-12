/**
 * Стартовые данные: семь директив, четыре фонда, базовые места.
 * Взято из методологии (docs/vault) — не выдумано заново.
 */

import { db } from './schema'
import type { Directive, Fund, Place, DayWindow, ProfileWindow, Settings, Cycle, CycleOp, DayProfile } from './schema'

/* ────────────────────────────────────────────────────────────
   Директивы. Порядок и типы — из Главная_цель.md и заметок
   вида «ДИРЕКТИВА: …». Ранг присвоен только высшей директиве:
   у остальных шести ранг не установлен методологией.
   ──────────────────────────────────────────────────────────── */

export const DIRECTIVES: Directive[] = [
  {
    id: 1,
    name: 'Раскрытие потенциала',
    kind: 'целевая',
    rank: 1,
    stateNote: null,
    stateAt: null,
  },
  {
    id: 2,
    name: 'Повышение социального статуса',
    kind: 'целевая',
    rank: null,
    stateNote: null,
    stateAt: null,
  },
  {
    id: 3,
    name: 'Улучшение финансов',
    kind: 'мониторная',
    rank: null,
    stateNote: null,
    stateAt: null,
  },
  {
    id: 4,
    name: 'Сохранение и укрепление здоровья',
    kind: 'программная',
    rank: null,
    stateNote: null,
    stateAt: null,
  },
  {
    id: 5,
    name: 'Обеспечение безопасности',
    kind: 'поддерживающая',
    rank: null,
    stateNote: null,
    stateAt: null,
  },
  {
    id: 6,
    // Быт — содержание этой директивы (Циклы.md: «стирка, уборка,
    // глажка → Обеспечение_комфорта»), отдельной директивы «быт» в
    // модели нет (см. задача 3, п. 4.4). Свёртка на «Сегодня» теперь
    // флаг на самих циклах быта (collapseOnToday), не здесь — см. CYCLES.
    name: 'Обеспечение комфорта',
    kind: 'поддерживающая',
    rank: null,
    stateNote: null,
    stateAt: null,
  },
  {
    id: 7,
    name: 'Психологическое состояние',
    kind: 'программная',
    rank: null,
    stateNote: null,
    stateAt: null,
  },
]

/* ────────────────────────────────────────────────────────────
   Фонды. Фонды.md задаёт нижние границы текущего периода по
   директивам разного приоритета (75/20/5/5) — в сумме 105%,
   сама методология отмечает это как несведённое место, не
   итоговую разбивку. Здесь эти границы нормализованы к 100%
   пропорционально — решение владельца проекта, не догадка.
   ──────────────────────────────────────────────────────────── */

export const FUNDS: Fund[] = [
  { id: 1, code: 'С', name: 'Стратегический', balance: 0, sharePct: 71 },
  { id: 2, code: 'Т', name: 'Тактический', balance: 0, sharePct: 19 },
  { id: 3, code: 'Р', name: 'Резервный', balance: 0, sharePct: 5 },
  { id: 4, code: 'Б', name: 'Благотворительный', balance: 0, sharePct: 5 },
]

/* ────────────────────────────────────────────────────────────
   Места. Таблица профилей — из Оптимизация.md.
   Место ≠ внешняя система: зал — место, где я выполняю свой план;
   учреждение — где я прохожу чужую процедуру. Путать их нельзя,
   поэтому место с очередью называется «учреждение», а не «система».
   ──────────────────────────────────────────────────────────── */

export const PLACES: Place[] = [
  { id: 'дом', name: 'Дом', factors: [] },
  {
    id: 'офис',
    name: 'Открытый офис',
    factors: ['сенсорная перегрузка', 'переключение контекстов'],
  },
  {
    id: 'учреждение',
    name: 'Учреждение',
    factors: ['сенсорная перегрузка', 'социальное напряжение', 'неопределённость'],
  },
  // Дорога на работу (задача 6, часть 5.1) — метро в час пик как пример
  // сенсорной перегрузки прямо из Энергия.md#Отдельно:_очередь_во_
  // внешней_системе / Время.md.
  { id: 'метро', name: 'Метро в час пик', factors: ['сенсорная перегрузка'] },
]

/* ────────────────────────────────────────────────────────────
   Окна дня. Справочник из Время.md — границы ориентировочные,
   пользователь их обычно не создаёт и не редактирует.
   ──────────────────────────────────────────────────────────── */

/**
 * Окно обещает последовательность (idx) и, необязательно, ориентировочное
 * время — список отрезков (см. Время.md, задача 5, п. 1.1). Вместимость —
 * ниже, в PROFILE_WINDOWS: свойство пары (профиль, окно), не окна.
 * «Рабочее» — два отрезка (обед разрезает день) — тот же пример, что
 * в задаче: демонстрирует раздел «продолжение» на «Сегодня» из коробки.
 */
export const WINDOWS: DayWindow[] = [
  { code: 'утро', title: 'Подъём', idx: 0, segments: [{ start: '07:00', end: '07:45' }] },
  { code: 'дорога_туда', title: 'Дорога', idx: 1, segments: [{ start: '08:00', end: '09:00' }] },
  {
    code: 'работа',
    title: 'Рабочее',
    idx: 2,
    segments: [
      { start: '10:00', end: '13:00' },
      { start: '13:45', end: '18:00' },
    ],
  },
  { code: 'обед', title: 'Обед', idx: 3, segments: [{ start: '13:00', end: '13:45' }] },
  { code: 'дорога_обратно', title: 'Дорога', idx: 4, segments: [{ start: '18:00', end: '19:00' }] },
  { code: 'вечер', title: 'Вечер', idx: 5, segments: [{ start: '19:00', end: '22:00' }] },
  { code: 'поздний_вечер', title: 'Поздний вечер', idx: 6, segments: [{ start: '22:00', end: '23:30' }] },
  // Широкое дневное окно вне занятости наймом — используется циклами
  // вроде интервального «Фитнеса», для которого нет фиксированного дня.
  // Без времени намеренно: сортируется по idx, в хвосте списка.
  { code: 'день', title: 'День', idx: 7, segments: [] },
]

/**
 * Вместимость — свойство пары (профиль, окно), не окна самого по себе
 * (см. задача 4, п. 1.2). «Работа» в обоих будних профилях вмещает ровно
 * восьмичасовой рабочий день (480) — с задачи 6 наём вошёл в систему
 * циклом с операцией «Рабочий день» 480 мин внутри этого окна, а не
 * непроницаемым блоком: свободное время в нём считается как остаток за
 * вычетом операции, а не отдельным флагом «занято» (см. Время.md#
 * ОКНО:_ОРИЕНТИРОВОЧНОЕ_ВРЕМЯ_И_ВМЕСТИМОСТЬ, «после того как наём стал
 * циклом, вместимость почти не нужна и рабочему окну»). В выходные/
 * отпуск, где цикла найма нет вовсе, окно остаётся обычным свободным
 * временем большого объёма. Дорога получает реальную вместимость только
 * в будниофис, где она существует, — и там null, а не число: время в
 * ней целиком твоё (см. Время.md, задача 5, п. 1.4). В профилях без
 * коммьюта («буднидома», «выходные», «отпуск», «дистанция3») дороги нет
 * вовсе — 0, как раньше.
 *
 * «Подъём» и «Обед» — null во всех профилях: время целиком твоё, вместимость
 * не отслеживается (п. 1.4). Стартовые значения остальных окон — догадка
 * того же класса, что и пороги в LIMITS.
 */
const PROFILE_CAPACITY: Record<DayProfile, Record<string, number | null>> = {
  буднидома: {
    утро: null, дорога_туда: 0, работа: 480, обед: null, дорога_обратно: 0, вечер: 100, поздний_вечер: 40, день: 0,
  },
  будниофис: {
    утро: null, дорога_туда: null, работа: 480, обед: null, дорога_обратно: null, вечер: 80, поздний_вечер: 30, день: 0,
  },
  выходные: {
    утро: null, дорога_туда: 0, работа: 200, обед: null, дорога_обратно: 0, вечер: 120, поздний_вечер: 50, день: 180,
  },
  отпуск: {
    утро: null, дорога_туда: 0, работа: 250, обед: null, дорога_обратно: 0, вечер: 140, поздний_вечер: 60, день: 240,
  },
  дистанция3: {
    утро: null, дорога_туда: 0, работа: 0, обед: null, дорога_обратно: 0, вечер: 60, поздний_вечер: 40, день: 60,
  },
}

export const PROFILE_WINDOWS: ProfileWindow[] = Object.entries(PROFILE_CAPACITY).flatMap(
  ([profile, byWindow]) =>
    Object.entries(byWindow).map(([window, capacityMin]) => ({
      profile: profile as DayProfile,
      window,
      capacityMin,
    })),
)

/** Заводские значения — засевают settings при первом запуске (см. задача 4, п. 1.1). */
export const SETTINGS: Settings = {
  id: 'singleton',
  energyCarryOps: { физический: 1, умственный: 2, социальный: 1 },
}

/* ────────────────────────────────────────────────────────────
   Циклы (задача 3, п. 0.4 и часть 2). «Фитнес» — одна операция, не
   три: разминка/блок/заминка не выполняются по отдельности, операция
   по определению делается целиком или никак. Периодичность —
   интервал от факта (не календарная среда/суббота): пропуск не
   создаёт просрочки, отсчёт просто продолжает идти от последнего
   выполнения.

   Из семи бытовых циклов реального пользователя энергия расходуется
   только в «Фитнесе» — остальные «время без энергии» (см. Энергия.md,
   задача 3, п. 1.1): стоимость операций 0. tracked на бюджет и
   видимость больше не влияет (п. 1.2) — цикл виден и занимает окно
   всегда (п. 1.3), поэтому у каждого из них теперь есть window.
   ──────────────────────────────────────────────────────────── */

export const CYCLES: Cycle[] = [
  {
    id: 'cycle-fitness',
    directiveId: 4,
    code: 'ф',
    title: 'Фитнес',
    periodicity: { kind: 'interval', minDays: 2 },
    window: 'день',
    dependsOnCycleId: null,
    tracked: true,
    placeId: 'дом',
    physicalActivity: true,
    paused: false,
    collapseOnToday: false,
    profiles: [],
  },
  {
    id: 'cycle-charge',
    // Режим_дня.md: «Физическая активность дома → Сохранение_здоровья»
    // (задача 4, п. 2.6) — в задаче 3 ошибочно висела на комфорте и
    // из-за этого сворачивалась вместе с бытом.
    directiveId: 4,
    code: 'з',
    title: 'Зарядка',
    periodicity: { kind: 'ежедневно' },
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    physicalActivity: true,
    paused: false,
    collapseOnToday: false,
    profiles: [],
  },
  {
    id: 'cycle-household',
    directiveId: 6,
    code: 'б',
    title: 'Быт',
    periodicity: { kind: 'дни_недели', days: [6] }, // суббота
    window: 'вечер',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    physicalActivity: false,
    paused: false,
    // Посуда, зубы и стирка занимают одну строку вместо шести на
    // «Сегодня» (см. Циклы.md#ФОНОВОЕ_ДЕЛО, задача 5, п. 5.3).
    collapseOnToday: true,
    profiles: [],
  },
  {
    id: 'cycle-laundry',
    directiveId: 6,
    code: 'с',
    title: 'Стирка',
    periodicity: { kind: 'дни_недели', days: [6] }, // суббота
    window: 'вечер',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    physicalActivity: false,
    paused: false,
    collapseOnToday: true,
    profiles: [],
  },
  // Наём и дорога — задача 6, часть 5: наём входит циклом, не целью и не
  // директивой (Циклы.md#РАБОТА_ПО_НАЙМУ_—_ЦИКЛ). Два цикла, не один:
  // из дома и в офисе отличаются местом, а место даёт разные модификаторы
  // энергии — править экземпляр каждый день была бы та самая синхронная
  // возня, от которой умер прототип. Директива 3 — «Улучшение финансов»:
  // на работу ходят за деньгами, не за развитием.
  {
    id: 'cycle-work-home',
    directiveId: 3,
    code: 'н1',
    title: 'Наём из дома',
    periodicity: { kind: 'ежедневно' },
    window: 'работа',
    dependsOnCycleId: null,
    tracked: false,
    placeId: null,
    physicalActivity: false,
    paused: false,
    collapseOnToday: false,
    profiles: ['буднидома'],
  },
  {
    id: 'cycle-work-office',
    directiveId: 3,
    code: 'н2',
    title: 'Наём в офисе',
    periodicity: { kind: 'ежедневно' },
    window: 'работа',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'офис',
    physicalActivity: false,
    paused: false,
    collapseOnToday: false,
    profiles: ['будниофис'],
  },
  {
    id: 'cycle-commute',
    directiveId: 3,
    code: 'д',
    title: 'Дорога',
    periodicity: { kind: 'ежедневно' },
    // Окно не задаётся на цикле — две поездки в разное время суток
    // задают окно каждая на своей операции (см. CycleOp ниже, задача 6,
    // часть 5.1): одно окно с двумя отрезками делило бы общую
    // вместимость между поездками, а это разные окна дня.
    window: null,
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'метро',
    physicalActivity: false,
    paused: false,
    collapseOnToday: false,
    profiles: ['будниофис'],
  },
]

export const CYCLE_OPS: CycleOp[] = [
  {
    id: 'op-fitness-a',
    cycleId: 'cycle-fitness',
    code: 'фA',
    title: 'Тренировка',
    energyCost: 2,
    effort: true,
    microVersion: null,
    durationMin: 120,
    idx: 0,
    window: null,
  },
  {
    id: 'op-charge-a',
    cycleId: 'cycle-charge',
    code: 'зA',
    title: 'Зарядка',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 25,
    idx: 0,
    window: null,
  },
  {
    id: 'op-household-a',
    cycleId: 'cycle-household',
    code: 'бA',
    title: 'Уборка',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 30,
    idx: 0,
    window: null,
  },
  {
    id: 'op-laundry-a',
    cycleId: 'cycle-laundry',
    code: 'сA',
    title: 'Стирка',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 20,
    idx: 0,
    window: null,
  },
  {
    id: 'op-work-home-a',
    cycleId: 'cycle-work-home',
    code: 'н1A',
    title: 'Рабочий день',
    energyCost: 2,
    effort: false,
    microVersion: null,
    durationMin: 480,
    idx: 0,
    window: null,
  },
  {
    id: 'op-work-office-a',
    cycleId: 'cycle-work-office',
    code: 'н2A',
    title: 'Рабочий день',
    energyCost: 2,
    effort: false,
    microVersion: null,
    durationMin: 480,
    idx: 0,
    window: null,
  },
  {
    id: 'op-commute-a',
    cycleId: 'cycle-commute',
    code: 'дA',
    title: 'Дорога в офис',
    energyCost: 1,
    effort: false,
    microVersion: null,
    durationMin: 50,
    idx: 0,
    window: 'дорога_туда',
  },
  {
    id: 'op-commute-b',
    cycleId: 'cycle-commute',
    code: 'дB',
    title: 'Дорога домой',
    energyCost: 1,
    effort: false,
    microVersion: null,
    durationMin: 50,
    idx: 1,
    window: 'дорога_обратно',
  },
]

/**
 * Засевает только пустые таблицы, а не upsert поверх них каждый раз.
 * main.tsx вызывает seed() при каждом запуске приложения — с задачи 4
 * директивы (collapseOnToday), окна, вместимость по профилям, циклы
 * и переносимость стали вводом пользователя на экране «Режим дня»
 * (см. RhythmsPage), а не догадкой автора. Безусловный bulkPut тут же
 * стирал бы любую правку при следующем открытии приложения — ровно
 * то, ради чего эта задача существует. «Засеять» значит один раз
 * на чистой базе, не «держать синхронным» с константами исходников.
 */
export async function seed(): Promise<void> {
  await db.transaction(
    'rw',
    [db.directives, db.funds, db.places, db.windows, db.profileWindows, db.settings, db.cycles, db.cycleOps],
    async () => {
      if ((await db.directives.count()) === 0) await db.directives.bulkPut(DIRECTIVES)
      if ((await db.funds.count()) === 0) await db.funds.bulkPut(FUNDS)
      if ((await db.places.count()) === 0) await db.places.bulkPut(PLACES)
      if ((await db.windows.count()) === 0) await db.windows.bulkPut(WINDOWS)
      if ((await db.profileWindows.count()) === 0) await db.profileWindows.bulkPut(PROFILE_WINDOWS)
      if ((await db.settings.count()) === 0) await db.settings.put(SETTINGS)
      if ((await db.cycles.count()) === 0) await db.cycles.bulkPut(CYCLES)
      if ((await db.cycleOps.count()) === 0) await db.cycleOps.bulkPut(CYCLE_OPS)
    },
  )
}
