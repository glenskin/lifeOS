# Патч схемы: время

Аддитивное изменение. Ничего не удаляется и не переименовывается — только новая
таблица и новые поля. Существующие данные остаются валидными.

Версия Dexie поднимается с 1 до 2.

---

## 1. Новая таблица `windows`

Справочник окон дня. Seed-данные, пользователь их обычно не создаёт.

```ts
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
```

Seed:

```
утро            Подъём          07:30 08:30  свободно
дорога_туда     Дорога          08:30 09:00  занято
работа          Рабочее         09:00 19:00  занято
обед            Обед            13:00 14:00  свободно
дорога_обратно  Дорога          19:00 19:30  занято
вечер           Вечер           19:30 22:00  свободно
поздний_вечер   Поздний вечер   22:00 23:00  свободно
```

---

## 2. Новые поля в `Operation`

```ts
  /** В какое окно планируется. null — окно не выбрано. */
  window: WindowCode | null
  /** Оценка длительности в минутах. Заглушка, калибруется фактом. */
  durationMin: number | null
  /** Факт. Заполняется при выполнении, копится для калибровки оценок. */
  durationActualMin: number | null
```

---

## 3. Новое поле в `Cycle`

Существующее `window: string | null` меняет тип на `WindowCode | null`.
Значения в seed уже совместимы, если использовались коды из справочника.

---

## 4. Новое поле в `Day`

```ts
  /** Занятые окна конкретного дня. Переопределяет blockedByDefault. */
  blockedWindows: WindowCode[]
```

Заполняется из профиля:

```
будни      → ['дорога_туда', 'работа', 'дорога_обратно']
выходные   → []
отпуск     → []
болезнь    → все, кроме 'утро' и 'вечер'
дистанция  → []
```

---

## 5. Миграция Dexie

```ts
this.version(2).stores({
  windows: 'code, idx',
  operations:
    'id, checkpointId, cycleDayId, procStepId, contactId, status, plannedFor, window, *tags',
}).upgrade(async (tx) => {
  await tx.table('operations').toCollection().modify((op) => {
    op.window = null
    op.durationMin = null
    op.durationActualMin = null
  })
  await tx.table('days').toCollection().modify((d) => {
    d.blockedWindows = d.profile === 'будни'
      ? ['дорога_туда', 'работа', 'дорога_обратно']
      : []
  })
})
```

Остальные таблицы в `version(2).stores` не перечисляются — Dexie сохранит их из
version(1).

---

## 6. Новое вычисляемое поле в `computed.ts`

```ts
export interface WindowCapacity {
  code: WindowCode
  title: string
  blocked: boolean
  /** Всего минут в окне. */
  totalMin: number
  /** Занято запланированными операциями. */
  plannedMin: number
  freeMin: number
}

export async function computeWindowCapacity(onDate: string): Promise<WindowCapacity[]>
```

Логика:

1. Взять все окна из справочника, отсортировать по `idx`
2. Взять `blockedWindows` дня, при отсутствии дня — вывести из профиля `будни`
3. `totalMin` — разница границ в минутах
4. `plannedMin` — сумма `durationMin` операций с этой датой и этим окном;
   у операций без `durationMin` считать 30 как значение по умолчанию
5. `freeMin = totalMin − plannedMin`, для заблокированных окон — 0

---

## 7. Проверка при планировании

Операция встаёт в день, только если проходит **обе** проверки:

```ts
export async function canPlanOperation(
  operationId: string,
  onDate: string,
  window: WindowCode,
): Promise<{ ok: boolean; reason?: string }>
```

- по энергии — `computeDayBudget(onDate).free >= стоимость операции`
- по времени — `computeWindowCapacity(onDate)` для этого окна:
  `freeMin >= durationMin`
- окно не заблокировано

При отказе `reason` называет **конкретную** причину: «не хватает 20 минут в
вечернем окне» или «бюджет энергии исчерпан». Не общее «не влезает».

---

## Тесты

```
операция без durationMin считается за 30 минут
заблокированное окно имеет freeMin = 0
операция не планируется в заблокированное окно
операция не планируется, если не хватает минут, даже когда энергии хватает
операция не планируется, если не хватает энергии, даже когда минут хватает
профиль «отпуск» освобождает рабочее окно
миграция v1 → v2 не теряет существующие операции
```

Последний важнее остальных: миграция выполняется один раз и молча.
