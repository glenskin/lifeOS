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
    collapseOnToday: false,
  },
  {
    id: 2,
    name: 'Повышение социального статуса',
    kind: 'целевая',
    rank: null,
    stateNote: null,
    stateAt: null,
    collapseOnToday: false,
  },
  {
    id: 3,
    name: 'Улучшение финансов',
    kind: 'мониторная',
    rank: null,
    stateNote: null,
    stateAt: null,
    collapseOnToday: false,
  },
  {
    id: 4,
    name: 'Сохранение и укрепление здоровья',
    kind: 'программная',
    rank: null,
    stateNote: null,
    stateAt: null,
    collapseOnToday: false,
  },
  {
    id: 5,
    name: 'Обеспечение безопасности',
    kind: 'поддерживающая',
    rank: null,
    stateNote: null,
    stateAt: null,
    collapseOnToday: false,
  },
  {
    id: 6,
    name: 'Обеспечение комфорта',
    kind: 'поддерживающая',
    rank: null,
    stateNote: null,
    stateAt: null,
    // Быт — содержание этой директивы (Циклы.md: «стирка, уборка,
    // глажка → Обеспечение_комфорта»), отдельной директивы «быт» в
    // модели нет (см. задача 3, п. 4.4).
    collapseOnToday: true,
  },
  {
    id: 7,
    name: 'Психологическое состояние',
    kind: 'программная',
    rank: null,
    stateNote: null,
    stateAt: null,
    collapseOnToday: false,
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
  { id: 'дом', name: 'Дом', loadBonus: 0, factors: [] },
  {
    id: 'офис',
    name: 'Открытый офис',
    loadBonus: 1,
    factors: ['сенсорная перегрузка', 'переключение контекстов'],
  },
  {
    id: 'учреждение',
    name: 'Учреждение',
    loadBonus: 2,
    factors: ['сенсорная перегрузка', 'социальное напряжение', 'неопределённость'],
  },
]

/* ────────────────────────────────────────────────────────────
   Окна дня. Справочник из Время.md — границы ориентировочные,
   пользователь их обычно не создаёт и не редактирует.
   ──────────────────────────────────────────────────────────── */

/**
 * Окно обещает только последовательность (idx) — ни часов, ни
 * вместимости больше не хранит (см. задача 4, п. 1.3). Вместимость —
 * ниже, в PROFILE_WINDOWS: свойство пары (профиль, окно).
 */
export const WINDOWS: DayWindow[] = [
  { code: 'утро', title: 'Подъём', idx: 0 },
  { code: 'дорога_туда', title: 'Дорога', idx: 1 },
  { code: 'работа', title: 'Рабочее', idx: 2 },
  { code: 'обед', title: 'Обед', idx: 3 },
  { code: 'дорога_обратно', title: 'Дорога', idx: 4 },
  { code: 'вечер', title: 'Вечер', idx: 5 },
  { code: 'поздний_вечер', title: 'Поздний вечер', idx: 6 },
  // Широкое дневное окно вне занятости наймом — используется циклами
  // вроде интервального «Фитнеса», для которого нет фиксированного дня.
  { code: 'день', title: 'День', idx: 7 },
]

/**
 * Вместимость — свойство пары (профиль, окно), не окна самого по себе
 * (см. задача 4, п. 1.2): рабочее окно в офисный день и в домашний —
 * не одно и то же. «Работа» занята наймом (0) в обоих будних профилях
 * и в дистанции 3, а в выходные/отпуск, наоборот, освобождается —
 * найма в этот день нет, слот становится обычным свободным временем
 * (не путать с «занято» в старом смысле блокировки: значение просто
 * большое, как у любого другого свободного окна). Дорога получает
 * ненулевую вместимость только в будниофис, где она реально существует.
 * Стартовые значения — догадка того же класса, что и пороги в LIMITS.
 */
const PROFILE_CAPACITY: Record<DayProfile, Record<string, number>> = {
  буднидома: {
    утро: 30, дорога_туда: 0, работа: 0, обед: 40, дорога_обратно: 0, вечер: 100, поздний_вечер: 40, день: 0,
  },
  будниофис: {
    утро: 20, дорога_туда: 10, работа: 0, обед: 30, дорога_обратно: 10, вечер: 80, поздний_вечер: 30, день: 0,
  },
  выходные: {
    утро: 40, дорога_туда: 0, работа: 200, обед: 50, дорога_обратно: 0, вечер: 120, поздний_вечер: 50, день: 180,
  },
  отпуск: {
    утро: 45, дорога_туда: 0, работа: 250, обед: 60, дорога_обратно: 0, вечер: 140, поздний_вечер: 60, день: 240,
  },
  дистанция3: {
    утро: 30, дорога_туда: 0, работа: 0, обед: 40, дорога_обратно: 0, вечер: 60, поздний_вечер: 40, день: 60,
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
  energyCarryOps: { физический: 1, умственный: 2, социальный: 1, сенсорный: 1 },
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
