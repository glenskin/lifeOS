/**
 * Стартовые данные: семь директив, четыре фонда, базовые места.
 * Взято из методологии (docs/vault) — не выдумано заново.
 */

import { db } from './schema'
import type { Directive, Fund, Place, DayWindow, Cycle, CycleOp } from './schema'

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
 * capacityMin — свободная вместимость, которую настраивает пользователь,
 * а не длина интервала (см. Время.md, задача 3, п. 4.2): рабочее окно
 * длится 600 минут, но заполнено наймом почти целиком. Стартовые
 * значения — догадка того же класса, что и пороги в LIMITS.
 */
export const WINDOWS: DayWindow[] = [
  { code: 'утро', title: 'Подъём', startsAt: '07:30', endsAt: '08:30', idx: 0, blockedByDefault: false, capacityMin: 30 },
  { code: 'дорога_туда', title: 'Дорога', startsAt: '08:30', endsAt: '09:00', idx: 1, blockedByDefault: true, capacityMin: 0 },
  { code: 'работа', title: 'Рабочее', startsAt: '09:00', endsAt: '19:00', idx: 2, blockedByDefault: true, capacityMin: 30 },
  { code: 'обед', title: 'Обед', startsAt: '13:00', endsAt: '14:00', idx: 3, blockedByDefault: false, capacityMin: 40 },
  { code: 'дорога_обратно', title: 'Дорога', startsAt: '19:00', endsAt: '19:30', idx: 4, blockedByDefault: true, capacityMin: 0 },
  { code: 'вечер', title: 'Вечер', startsAt: '19:30', endsAt: '22:00', idx: 5, blockedByDefault: false, capacityMin: 100 },
  { code: 'поздний_вечер', title: 'Поздний вечер', startsAt: '22:00', endsAt: '23:00', idx: 6, blockedByDefault: false, capacityMin: 40 },
  // Широкое дневное окно вне занятости наймом — используется циклами
  // вроде интервального «Фитнеса», для которого нет фиксированного дня.
  { code: 'день', title: 'День', startsAt: '10:00', endsAt: '18:00', idx: 7, blockedByDefault: false, capacityMin: 120 },
]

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
    directiveId: 6,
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

/** Upsert стартовых данных. Безопасно перезапускать. */
export async function seed(): Promise<void> {
  await db.transaction(
    'rw',
    [db.directives, db.funds, db.places, db.windows, db.cycles, db.cycleOps],
    async () => {
      await db.directives.bulkPut(DIRECTIVES)
      await db.funds.bulkPut(FUNDS)
      await db.places.bulkPut(PLACES)
      await db.windows.bulkPut(WINDOWS)
      await db.cycles.bulkPut(CYCLES)
      await db.cycleOps.bulkPut(CYCLE_OPS)
    },
  )
}
