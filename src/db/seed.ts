/**
 * Стартовые данные: семь директив, четыре фонда, базовые места.
 * Взято из методологии (docs/vault) — не выдумано заново.
 */

import { db } from './schema'
import type { Directive, Fund, Place, DayWindow } from './schema'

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

export const WINDOWS: DayWindow[] = [
  { code: 'утро', title: 'Подъём', startsAt: '07:30', endsAt: '08:30', idx: 0, blockedByDefault: false },
  { code: 'дорога_туда', title: 'Дорога', startsAt: '08:30', endsAt: '09:00', idx: 1, blockedByDefault: true },
  { code: 'работа', title: 'Рабочее', startsAt: '09:00', endsAt: '19:00', idx: 2, blockedByDefault: true },
  { code: 'обед', title: 'Обед', startsAt: '13:00', endsAt: '14:00', idx: 3, blockedByDefault: false },
  { code: 'дорога_обратно', title: 'Дорога', startsAt: '19:00', endsAt: '19:30', idx: 4, blockedByDefault: true },
  { code: 'вечер', title: 'Вечер', startsAt: '19:30', endsAt: '22:00', idx: 5, blockedByDefault: false },
  { code: 'поздний_вечер', title: 'Поздний вечер', startsAt: '22:00', endsAt: '23:00', idx: 6, blockedByDefault: false },
]

/** Upsert стартовых данных. Безопасно перезапускать. */
export async function seed(): Promise<void> {
  await db.transaction('rw', db.directives, db.funds, db.places, db.windows, async () => {
    await db.directives.bulkPut(DIRECTIVES)
    await db.funds.bulkPut(FUNDS)
    await db.places.bulkPut(PLACES)
    await db.windows.bulkPut(WINDOWS)
  })
}
