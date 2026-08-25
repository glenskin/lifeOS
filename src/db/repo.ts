/**
 * CRUD по целям, чек-поинтам и операциям.
 *
 * Запись операции проходит независимые проверки на каждом
 * create/update, потому что Dexie схему не валидирует (см. schema.ts):
 * assertSingleOwner, assertProcStepDuration и assertPrecisionDuration —
 * структурные инварианты; shouldCheckPlanning решает, нужна ли ещё
 * проверка вместимости дня
 * (энергия + время) — только когда операция встаёт в день или
 * дорожает в нём, не когда освобождает место или снижает нагрузку.
 */

import {
  db,
  LIMITS,
  assertSingleOwner,
  assertProcStepDuration,
  assertPrecisionDuration,
  assertPrecisionEnergyCost,
  assertResourceNeedShape,
} from './schema'
import type {
  Goal,
  Checkpoint,
  Operation,
  Cycle,
  CycleInstance,
  OperationOverride,
  Directive,
  DayWindow,
  WindowCode,
  EnergyType,
  EnergyCost,
  Day,
  DayProfile,
  Zone,
  ResourceNeed,
  InventoryItem,
  ControlDateEntry,
  Fund,
} from './schema'
import { canAddGoal, checkPlanCapacity, shouldCheckPlanning, daysBetween, systemToday, toMinutes } from './computed'
import { seed } from './seed'

/* ────────────────────────────────────────────────────────────
   Цели
   ──────────────────────────────────────────────────────────── */

export type NewGoal = Omit<Goal, 'id'> & { id?: string }

/** Лимит целей относится к активным: черновик или спящая его не задевают. */
export async function createGoal(input: NewGoal): Promise<string> {
  const goal: Goal = { ...input, id: input.id ?? crypto.randomUUID() }
  if (goal.status === 'активна') {
    const check = await canAddGoal(goal.influence)
    if (!check.ok) throw new Error(check.reason)
  }
  await db.goals.add(goal)
  return goal.id
}

export async function getGoal(id: string): Promise<Goal | undefined> {
  return db.goals.get(id)
}

export async function listGoals(): Promise<Goal[]> {
  return db.goals.toArray()
}

export async function updateGoal(id: string, changes: Partial<Omit<Goal, 'id'>>): Promise<void> {
  const count = await db.goals.update(id, changes)
  if (count === 0) throw new Error(`Цель ${id} не найдена`)
}

export type CloseOutcome = 'завершена' | 'закрыта_без_достижения' | 'спящая'

/** Закрытие — штатный способ уйти от цели. Чек-поинты и операции не трогает. */
export async function closeGoal(id: string, outcome: CloseOutcome, reason: string | null): Promise<void> {
  const count = await db.goals.update(id, {
    status: outcome,
    closedAt: new Date().toISOString().slice(0, 10),
    closeReason: reason,
  })
  if (count === 0) throw new Error(`Цель ${id} не найдена`)
}

/**
 * Удаляет цель вместе с её чек-поинтами и их операциями.
 * Разрешено только для черновика: у остальных статусов уже есть история,
 * из которой при закрытии рождаются инструкции для следующего прохождения.
 * Уходить от цели — через closeGoal, не через удаление.
 */
export async function deleteGoal(id: string): Promise<void> {
  const goal = await db.goals.get(id)
  if (!goal) throw new Error(`Цель ${id} не найдена`)
  if (goal.status !== 'планируется') {
    throw new Error(
      `Цель ${id} в статусе «${goal.status}»: удалять нельзя, нужно закрыть через closeGoal`,
    )
  }
  await db.transaction('rw', db.goals, db.checkpoints, db.operations, db.resourceNeeds, async () => {
    const cps = await db.checkpoints.where('goalId').equals(id).toArray()
    const cpIds = cps.map((c) => c.id)
    if (cpIds.length) {
      await db.operations.where('checkpointId').anyOf(cpIds).delete()
      await db.resourceNeeds.where('checkpointId').anyOf(cpIds).delete()
      await db.checkpoints.bulkDelete(cpIds)
    }
    await db.goals.delete(id)
  })
}

/* ────────────────────────────────────────────────────────────
   Чек-поинты
   ──────────────────────────────────────────────────────────── */

export type NewCheckpoint = Omit<Checkpoint, 'id'> & { id?: string }

export async function createCheckpoint(input: NewCheckpoint): Promise<string> {
  const checkpoint: Checkpoint = { ...input, id: input.id ?? crypto.randomUUID() }
  await db.checkpoints.add(checkpoint)
  return checkpoint.id
}

export async function getCheckpoint(id: string): Promise<Checkpoint | undefined> {
  return db.checkpoints.get(id)
}

export async function listCheckpointsByGoal(goalId: string): Promise<Checkpoint[]> {
  return db.checkpoints.where('goalId').equals(goalId).sortBy('idx')
}

export async function updateCheckpoint(
  id: string,
  changes: Partial<Omit<Checkpoint, 'id'>>,
): Promise<void> {
  const count = await db.checkpoints.update(id, changes)
  if (count === 0) throw new Error(`Чек-поинт ${id} не найден`)
}

/** Удаляет чек-поинт вместе с принадлежащими ему операциями и потребностями. */
export async function deleteCheckpoint(id: string): Promise<void> {
  await db.transaction('rw', db.checkpoints, db.operations, db.resourceNeeds, async () => {
    await db.operations.where('checkpointId').equals(id).delete()
    await db.resourceNeeds.where('checkpointId').equals(id).delete()
    await db.checkpoints.delete(id)
  })
}

/* ────────────────────────────────────────────────────────────
   Потребность в ресурсе на чек-поинте (задача «ресурсы цели», шаг 2,
   см. Управление_ресурсами.md#Потребность_вводится_на_чек-поинте,_не_на_цели).
   ──────────────────────────────────────────────────────────── */

export type NewResourceNeed = Omit<ResourceNeed, 'id'> & { id?: string }

export async function createResourceNeed(input: NewResourceNeed): Promise<string> {
  const need: ResourceNeed = { ...input, id: input.id ?? crypto.randomUUID() }
  assertResourceNeedShape(need)
  await db.resourceNeeds.add(need)
  return need.id
}

export async function getResourceNeed(id: string): Promise<ResourceNeed | undefined> {
  return db.resourceNeeds.get(id)
}

export async function listResourceNeedsByCheckpoint(checkpointId: string): Promise<ResourceNeed[]> {
  return db.resourceNeeds.where('checkpointId').equals(checkpointId).toArray()
}

export async function updateResourceNeed(
  id: string,
  changes: Partial<Omit<ResourceNeed, 'id'>>,
): Promise<void> {
  const existing = await db.resourceNeeds.get(id)
  if (!existing) throw new Error(`Потребность ${id} не найдена`)
  const merged: ResourceNeed = { ...existing, ...changes }
  assertResourceNeedShape(merged)
  await db.resourceNeeds.update(id, changes)
}

export async function deleteResourceNeed(id: string): Promise<void> {
  await db.resourceNeeds.delete(id)
}

/* ────────────────────────────────────────────────────────────
   Инвентарь — минимальная версия (задача «ресурсы цели», шаг 2, см.
   schema.ts#InventoryItem). Только чтение отсюда: создание/правка —
   у будущего полноценного экрана «Инвентарь», сид засевает шесть
   стартовых позиций (см. seed.ts).
   ──────────────────────────────────────────────────────────── */

export async function listInventoryItems(): Promise<InventoryItem[]> {
  return db.inventoryItems.toArray()
}

export async function getInventoryItem(id: string): Promise<InventoryItem | undefined> {
  return db.inventoryItems.get(id)
}

/* ────────────────────────────────────────────────────────────
   Операции. Владелец — ровно один из checkpointId/cycleDayId/procStepId.
   ──────────────────────────────────────────────────────────── */

export type NewOperation = Omit<Operation, 'id'> & { id?: string }

export async function createOperation(input: NewOperation): Promise<string> {
  const op: Operation = { ...input, id: input.id ?? crypto.randomUUID() }
  assertSingleOwner(op)
  assertProcStepDuration(op)
  assertPrecisionDuration(op)
  assertPrecisionEnergyCost(op)
  if (op.plannedFor !== null && op.window !== null) {
    const check = await checkPlanCapacity(op, op.plannedFor, op.window)
    if (!check.ok) throw new Error(check.reason)
  }
  await db.operations.add(op)
  return op.id
}

export async function getOperation(id: string): Promise<Operation | undefined> {
  return db.operations.get(id)
}

export async function listOperationsByCheckpoint(checkpointId: string): Promise<Operation[]> {
  return db.operations.where('checkpointId').equals(checkpointId).toArray()
}

export async function listOperationsByCycleDay(cycleDayId: string): Promise<Operation[]> {
  return db.operations.where('cycleDayId').equals(cycleDayId).toArray()
}

export async function listOperationsByPlannedDate(plannedFor: string): Promise<Operation[]> {
  return db.operations.where('plannedFor').equals(plannedFor).toArray()
}

/**
 * Операции целей, ещё не поставленные ни на какой день — источник для
 * пикера «добавить операцию в день» на «Сегодня» в режиме «план»
 * (см. задача 5, часть 3). Только операции целей: у цикла своя
 * периодичность, он не встаёт в день выбором пользователя.
 */
export async function listUnplannedGoalOperations(): Promise<Operation[]> {
  return db.operations
    .filter((op) => op.cycleDayId === null && op.plannedFor === null)
    .toArray()
}

export async function updateOperation(
  id: string,
  changes: Partial<Omit<Operation, 'id'>>,
): Promise<void> {
  const existing = await db.operations.get(id)
  if (!existing) throw new Error(`Операция ${id} не найдена`)

  // Момент завершения нужен автономному интервалу (см. Время.md#
  // АВТОНОМНЫЙ_ИНТЕРВАЛ) — ставится автоматически при переходе в
  // «выполнена», сбрасывается при уходе из него. Явно переданный
  // doneAtTs не перезаписывается.
  const finalChanges: Partial<Omit<Operation, 'id'>> = { ...changes }
  if (
    'status' in finalChanges &&
    finalChanges.status !== existing.status &&
    !('doneAtTs' in finalChanges)
  ) {
    finalChanges.doneAtTs = finalChanges.status === 'выполнена' ? new Date().toISOString() : null
  }

  const merged: Operation = { ...existing, ...finalChanges }
  assertSingleOwner(merged)
  assertProcStepDuration(merged)
  assertPrecisionDuration(merged)
  assertPrecisionEnergyCost(merged)
  if (
    shouldCheckPlanning(existing, finalChanges) &&
    merged.plannedFor !== null &&
    merged.window !== null
  ) {
    const check = await checkPlanCapacity(merged, merged.plannedFor, merged.window)
    if (!check.ok) throw new Error(check.reason)
  }
  await db.operations.update(id, finalChanges)
}

export async function deleteOperation(id: string): Promise<void> {
  await db.operations.delete(id)
}

/* ────────────────────────────────────────────────────────────
   Циклы: шаблон (Cycle) отдельно от экземпляра дня (CycleInstance).
   Операции экземпляра — обычные строки operations с cycleDayId = id
   экземпляра: единый общий владелец, как у checkpointId/procStepId
   (см. schema.ts#assertSingleOwner, CLAUDE.md).
   ──────────────────────────────────────────────────────────── */

export type NewCycle = Omit<Cycle, 'id'> & { id?: string }

/** Зона обязательна (задача 9, п. 1.6): тип влияния и размыкатель цепи берутся у неё, хранить негде больше. */
export async function createCycle(input: NewCycle): Promise<string> {
  if (!input.zoneId) throw new Error('Цикл обязан ссылаться на зону')
  const cycle: Cycle = { ...input, id: input.id ?? crypto.randomUUID() }
  await db.cycles.add(cycle)
  await syncCycleInstanceToday(cycle.id)
  return cycle.id
}

export async function getCycle(id: string): Promise<Cycle | undefined> {
  return db.cycles.get(id)
}

export async function listCycles(): Promise<Cycle[]> {
  return db.cycles.toArray()
}

/**
 * 0=воскресенье…6=суббота. Дата здесь календарная, а не моментальная:
 * никакого объекта Date и никакого часового пояса — только целые числа
 * из строки 'YYYY-MM-DD' (алгоритм Сакамото). Дата, означающая среду
 * по месту пользователя, обязана остаться средой независимо от того,
 * в каком поясе выполняется код (см. задача 3, п. 0.1).
 */
export function weekdayOf(onDate: string): number {
  const [y, m, d] = onDate.split('-').map(Number)
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]
  const year = m < 3 ? y - 1 : y
  return (year + Math.floor(year / 4) - Math.floor(year / 100) + Math.floor(year / 400) + t[m - 1] + d) % 7
}

/**
 * Профиль по умолчанию для дня недели (задача 9, п. 2.4) — индекс, как у
 * weekdayOf: 0=воскресенье…6=суббота.
 */
export const WEEKDAY_DEFAULT_PROFILE: DayProfile[] = [
  'выходные', // вс
  'буднидома', // пн
  'будниофис', // вт
  'буднидома', // ср
  'буднидома', // чт
  'будниофис', // пт
  'выходные', // сб
]

/**
 * Профиль записывается в день при первом открытии, не вычисляется
 * каждый раз (задача 9, п. 2.4): иначе правка календаря задним числом
 * сменила бы профиль у прошлых дней вместе с составом циклов, и история
 * испортилась бы молча. Ручной выбор (RhythmsPage#ProfilesSection,
 * TodayPage#setState) побеждает и запоминается — эта функция только
 * создаёт запись, если её ещё нет, и не трогает существующую.
 * try/catch — та же защита от гонки StrictMode/двойного монтирования,
 * что и у ensureInstanceForCycle: детерминированный первичный ключ
 * (onDate) делает повторную вставку безопасной.
 */
export async function ensureDayForDate(onDate: string): Promise<Day> {
  const existing = await db.days.get(onDate)
  if (existing) return existing
  const draft: Day = {
    onDate,
    profile: WEEKDAY_DEFAULT_PROFILE[weekdayOf(onDate)],
    state: 'обычное',
    energyPhysical: null,
    energyMental: null,
    budget: 0,
    loadFactors: [],
    focusOperationId: null,
    blockedWindows: [],
  }
  try {
    await db.days.add(draft)
    return draft
  } catch {
    return (await db.days.get(onDate)) ?? draft
  }
}

/**
 * Дата последнего выполненного экземпляра цикла — по операциям
 * (status = 'выполнена'), принадлежащим его экземплярам. Пропущенный
 * или ещё не сделанный экземпляр не сдвигает отсчёт: пропуск не
 * создаёт просрочки, отсчёт просто продолжает идти от факта
 * (см. Циклы.md, задача 3, часть 2).
 */
async function lastCompletedDate(cycleId: string): Promise<string | null> {
  const instances = await db.cycleInstances.where('cycleId').equals(cycleId).toArray()
  if (!instances.length) return null
  const instanceIds = instances.map((i) => i.id)
  const doneOps = await db.operations
    .where('cycleDayId')
    .anyOf(instanceIds)
    .filter((op) => op.status === 'выполнена' && op.plannedFor !== null)
    .toArray()
  return doneOps.reduce<string | null>((max, op) => {
    const at = op.plannedFor as string
    return !max || at > max ? at : max
  }, null)
}

/**
 * Четыре формы, третьей больше нет только для «N раз в неделю»
 * (см. Циклы.md#Периодичность, задача 3, п. 0.2). «По случаю» не
 * порождается по расписанию вовсе — вызывается явным действием
 * вне ensureInstances, здесь всегда false.
 */
async function cycleAppliesToDate(cycle: Cycle, onDate: string): Promise<boolean> {
  switch (cycle.periodicity.kind) {
    case 'без_ограничения':
      return true
    case 'дни_недели':
      return cycle.periodicity.days.includes(weekdayOf(onDate))
    case 'по_случаю':
      return false
    case 'interval': {
      const last = await lastCompletedDate(cycle.id)
      if (!last) return true
      return daysBetween(last, onDate) >= cycle.periodicity.minDays
    }
  }
}

/**
 * Пустой список профилей означает «во всех профилях» — значение по
 * умолчанию (см. Циклы.md#ЦИКЛ_И_ПРОФИЛЬ_ДНЯ, задача 6, часть 4). Дня
 * ещё нет — профиль по умолчанию буднидома, тот же дефолт, что и везде
 * в computed.ts.
 */
async function cycleAppliesToProfile(cycle: Cycle, onDate: string): Promise<boolean> {
  if (cycle.profiles.length === 0) return true
  const day = await db.days.get(onDate)
  const profile = day?.profile ?? 'буднидома'
  return cycle.profiles.includes(profile)
}

/**
 * id = cycleId:onDate, не crypto.randomUUID(): экземпляр на пару
 * (цикл, дата) должен быть ровно один, и это обязана гарантировать
 * сама база, а не порядок чтения-затем-записи. Транзакция, которая
 * сперва проверяет «экземпляра нет» и только потом создаёт его, не
 * защищает от двух конкурентных вызовов (React StrictMode дважды
 * монтирует эффект на «Сегодня»; DB ещё открывается/мигрирует и
 * гонка возможна даже раньше, чем оба вызова успеют попасть в
 * транзакцию) — оба успевают увидеть «нет» и оба создают дубль,
 * что и наблюдалось в реальном браузере. Детерминированный
 * первичный ключ переводит это в constraint на уровне хранилища:
 * при дублирующей вставке .add() бросает, конкурентный вызов ловит
 * это и просто использует запись, которую только что создал другой.
 */
function cycleInstanceId(cycleId: string, onDate: string): string {
  return `${cycleId}:${onDate}`
}

/**
 * id = instanceId:op, не crypto.randomUUID(): экземпляр цикла всегда
 * порождает ровно одну операцию (задача 9.5 — у цикла ровно одна
 * операция, см. Циклы.md#ЦИКЛ_—_ЭТО_ОДНО_ДЕЛО_С_РИТМОМ), а
 * ensureInstanceOperation вызывается и при первом порождении экземпляра,
 * и при каждом последующем обращении к уже существующему. Детерминированный
 * ключ делает повторный вызов безопасным при конкурентных вызовах: .add()
 * дублирующего id бросает, конкурентный вызов ловит это и не плодит
 * вторую операцию под тот же экземпляр.
 */
function instanceOperationId(instanceId: string): string {
  return `${instanceId}:op`
}

/** Строит операцию экземпляра из полей цикла — цикл и есть шаблон одной операции. */
function buildInstanceOperation(cycle: Cycle, instanceId: string, onDate: string): Operation {
  return {
    id: instanceOperationId(instanceId),
    checkpointId: null,
    cycleDayId: instanceId,
    procStepId: null,
    zoneId: null,
    placeId: cycle.placeId,
    contactId: null,
    code: cycle.code,
    title: cycle.title,
    kind: 'действие',
    status: 'не_начата',
    energyCost: cycle.energyCost,
    precision: false,
    effort: cycle.effort,
    microVersion: cycle.microVersion,
    afterId: null,
    notBeforeMin: null,
    overrideKind: 'нет',
    instanceNote: null,
    energyTypeOverride: null,
    tags: [],
    plannedFor: onDate,
    doneAt: null,
    doneAtTs: null,
    // Циклы видны на «Сегодня» и занимают окно всегда — tracked
    // на это больше не влияет (см. задача 3, п. 1.3).
    window: cycle.window,
    durationMin: cycle.durationMin,
    durationActualMin: null,
  }
}

/**
 * Докидывает операцию экземпляра, если её ещё нет — не только сразу
 * после создания экземпляра, но и при каждом обращении к уже
 * существующему: экземпляр мог быть создан раньше, чем сама операция
 * материализовалась (см. Циклы.md, задача 6, часть 1.1, исходно —
 * докидка операций шаблона; задача 9.5 сузила это до одной операции на
 * цикл). Не трогает уже материализованную операцию экземпляра —
 * overrideInstanceOp/overrideInstanceFields остаются единственным
 * способом её поменять. Операционный id детерминирован
 * (instanceOperationId) — при гонке конкурентных вызовов дублирующая
 * вставка бросает и просто пропускается, повторно порождённая операция
 * не плодится.
 */
async function ensureInstanceOperation(cycle: Cycle, instance: CycleInstance, onDate: string): Promise<void> {
  const opId = instanceOperationId(instance.id)
  if (await db.operations.get(opId)) return
  const op = buildInstanceOperation(cycle, instance.id, onDate)
  assertSingleOwner(op)
  try {
    await db.operations.add(op)
  } catch {
    // Дубликат первичного ключа — конкурентный вызов уже добавил эту
    // операцию первым.
  }
}

async function ensureInstanceForCycle(cycle: Cycle, onDate: string): Promise<CycleInstance> {
  const id = cycleInstanceId(cycle.id, onDate)
  let instance = await db.cycleInstances.get(id)
  if (!instance) {
    const draft: CycleInstance = {
      id,
      cycleId: cycle.id,
      onDate,
      status: 'запланирован',
      suggestTemplateChange: false,
    }
    try {
      await db.cycleInstances.add(draft)
      instance = draft
    } catch {
      // Дубликат первичного ключа — конкурентный вызов уже создал этот
      // экземпляр первым; используем его.
      instance = await db.cycleInstances.get(id)
      if (!instance) throw new Error(`Не удалось создать и не удалось найти экземпляр цикла ${cycle.id} на ${onDate}`)
    }
  }
  // Докидывается всегда, не только на свежесозданном экземпляре: чинит
  // и уже существующие экземпляры, у которых операция ещё не возникла
  // (та самая история бага 1.1).
  await ensureInstanceOperation(cycle, instance, onDate)
  return instance
}

/**
 * Создаёт экземпляр дня для каждого активного (не на паузе) цикла,
 * попадающего на дату по периодичности и по профилю дня — даже если ни
 * одна операция не будет выполнена, иначе нечему пропускать (см.
 * Циклы.md#Экземпляр_создаётся_из_периодичности). Повторный вызов на ту
 * же дату не плодит дублей и не затирает уже сделанные на сегодня
 * перегрузки — уже существующий экземпляр просто возвращается как есть,
 * докинув при этом операции, которых ему не хватает (см.
 * addMissingInstanceOps).
 */
export async function ensureInstances(onDate: string): Promise<CycleInstance[]> {
  const candidates = (await db.cycles.toArray()).filter((c) => !c.paused)
  const cycles: Cycle[] = []
  for (const c of candidates) {
    if ((await cycleAppliesToDate(c, onDate)) && (await cycleAppliesToProfile(c, onDate))) {
      cycles.push(c)
    }
  }

  const result: CycleInstance[] = []
  for (const cycle of cycles) {
    result.push(await ensureInstanceForCycle(cycle, onDate))
  }
  return result
}

/**
 * Цикл, созданный или изменённый сегодня, порождает (или дополняет)
 * экземпляр на сегодня немедленно — не дожидаясь следующего захода на
 * «Сегодня» (см. Циклы.md, задача 6, часть 1.1: раньше единственным
 * местом, где вызывался ensureInstances, был useEffect на TodayPage —
 * запись на RhythmsPage этот путь не задевала). Вызывается из CRUD
 * цикла и его операций шаблона; безопасна на каждый вызов —
 * ensureInstanceForCycle идемпотентна и докидывает недостающие операции
 * при каждом вызове (см. addMissingInstanceOps).
 */
export async function syncCycleInstanceToday(cycleId: string): Promise<void> {
  const cycle = await db.cycles.get(cycleId)
  if (!cycle || cycle.paused) return

  const onDate = await systemToday()
  if (!(await cycleAppliesToDate(cycle, onDate)) || !(await cycleAppliesToProfile(cycle, onDate))) return

  await ensureInstanceForCycle(cycle, onDate)
}

export async function getCycleInstance(id: string): Promise<CycleInstance | undefined> {
  return db.cycleInstances.get(id)
}

export async function listCycleInstances(cycleId: string): Promise<CycleInstance[]> {
  return db.cycleInstances.where('cycleId').equals(cycleId).sortBy('onDate')
}

/**
 * Разовая перегрузка операции экземпляра: заменить название, пропустить,
 * сократить до микроверсии или вернуть как в шаблоне. Меняет только
 * экземпляр — шаблон (Cycle) не трогается ни при каком override
 * (см. Циклы.md#Разовая_замена: «замена операции в цикле меняет
 * экземпляр дня, но не шаблон»). Перегрузка длительности/стоимости/
 * усилия/заметки — отдельная функция, overrideInstanceFields
 * (см. задача 4, часть 3): у неё свой критерий повтора.
 */
export async function overrideInstanceOp(
  instanceId: string,
  opId: string,
  override: Exclude<OperationOverride, 'перегрузка'>,
  newTitle?: string,
): Promise<void> {
  const instance = await db.cycleInstances.get(instanceId)
  if (!instance) throw new Error(`Экземпляр ${instanceId} не найден`)
  const op = await db.operations.get(opId)
  if (!op) throw new Error(`Операция ${opId} не найдена`)
  if (op.cycleDayId !== instanceId) {
    throw new Error(`Операция ${opId} не принадлежит экземпляру ${instanceId}`)
  }

  const changes: Partial<Operation> = { overrideKind: override }
  if (override === 'замена') {
    if (!newTitle) throw new Error('Замена требует новое название')
    changes.title = newTitle
  } else if (override === 'пропуск') {
    changes.status = 'пропущена'
  } else if (override === 'микро') {
    changes.title = op.microVersion ?? op.title
  } else if (override === 'нет') {
    // «Вернуть как в шаблоне» — откатывает и текстовую замену, и
    // перегрузку длительности/стоимости/усилия/заметки разом
    // (см. задача 4, п. 3.3). Шаблон — сам цикл (задача 9.5).
    const cycle = await db.cycles.get(instance.cycleId)
    if (cycle) {
      changes.title = cycle.title
      changes.durationMin = cycle.durationMin
      changes.energyCost = cycle.energyCost
      changes.effort = cycle.effort
      changes.instanceNote = null
    }
    changes.status = op.status === 'пропущена' ? 'не_начата' : op.status
  }

  await db.operations.update(opId, changes)

  if (override === 'замена') {
    await checkOverrideStreak(instance, { ...op, ...changes } as Operation, 'замена', (o) => o.title === newTitle)
  }
}

export interface InstanceFieldOverload {
  durationMin?: number | null
  energyCost?: EnergyCost
  effort?: boolean
  instanceNote?: string | null
}

/**
 * Перегрузка длительности/стоимости/усилия/заметки без смены названия
 * (см. задача 4, часть 3): «Готовка» остаётся «Готовкой», просто
 * сегодня варится рагу на 120 минут вместо обычных 40. Меняет только
 * экземпляр — то же защитное правило, что у overrideInstanceOp.
 */
export async function overrideInstanceFields(
  instanceId: string,
  opId: string,
  fields: InstanceFieldOverload,
): Promise<void> {
  const instance = await db.cycleInstances.get(instanceId)
  if (!instance) throw new Error(`Экземпляр ${instanceId} не найден`)
  const op = await db.operations.get(opId)
  if (!op) throw new Error(`Операция ${opId} не найдена`)
  if (op.cycleDayId !== instanceId) {
    throw new Error(`Операция ${opId} не принадлежит экземпляру ${instanceId}`)
  }

  const changes: Partial<Operation> = { ...fields, overrideKind: 'перегрузка' }
  const merged = { ...op, ...changes } as Operation
  assertPrecisionEnergyCost(merged)
  await db.operations.update(opId, changes)

  const signature = (o: Pick<Operation, 'durationMin' | 'energyCost' | 'effort'>) =>
    `${o.durationMin}|${o.energyCost}|${o.effort}`
  await checkOverrideStreak(
    instance,
    merged,
    'перегрузка',
    (o) => signature(o) === signature(merged),
  )
}

/**
 * Одна и та же перегрузка (по признаку сравнения) три раза подряд — не
 * разовая подмена, а новая норма. Флаг только показывается в обзоре,
 * шаблон не меняет (см. Циклы.md, задача 4, п. 3.5). Общий механизм для
 * 'замена' (совпадает название) и 'перегрузка' (совпадают длительность/
 * стоимость/усилие) — микроверсию сюда специально не включаем: у неё
 * свой ограничитель («три микроверсии подряд — операция переоценена»),
 * a peregruzka про разброс, не про сопротивление (см. Операции.md#Микроверсия).
 * Каждый экземпляр цикла содержит ровно одну операцию (задача 9.5) —
 * найти операцию соседнего экземпляра однозначно, без сопоставления по
 * шаблону.
 */
async function checkOverrideStreak(
  instance: CycleInstance,
  currentOp: Operation,
  overrideKind: OperationOverride,
  matches: (op: Operation) => boolean,
): Promise<void> {
  const siblings = (await db.cycleInstances.where('cycleId').equals(instance.cycleId).toArray())
    .filter((i) => i.onDate <= instance.onDate)
    .sort((a, b) => b.onDate.localeCompare(a.onDate))

  let streak = 0
  for (const inst of siblings) {
    const candidate =
      inst.id === instance.id
        ? currentOp
        : await db.operations.where('cycleDayId').equals(inst.id).first()
    if (candidate && candidate.overrideKind === overrideKind && matches(candidate)) {
      streak++
    } else {
      break
    }
  }

  if (streak >= LIMITS.cycleReplacementsBeforeNorm) {
    await db.cycleInstances.update(instance.id, { suggestTemplateChange: true })
  }
}

/**
 * Размыкатель цепи: цикл, у которого cycleChainBreakSkips экземпляров
 * подряд пропущены, ставится на паузу — не удаление, экземпляры
 * просто перестают порождаться (см. Циклы.md#Отслеживание).
 *
 * Работает только для улучшающих зон (задача 9, п. 1.7): у поддержания
 * и предотвращения нет прогресса, который можно потерять простоем —
 * признак уже есть на зоне, отдельного флага «размыкатель не нужен» не
 * заводим (см. CLAUDE.md, _Реестр_практик.md).
 */
export async function markCycleInstanceSkipped(instanceId: string): Promise<void> {
  const instance = await db.cycleInstances.get(instanceId)
  if (!instance) throw new Error(`Экземпляр ${instanceId} не найден`)
  await db.cycleInstances.update(instanceId, { status: 'пропущен' })

  const siblings = (await db.cycleInstances.where('cycleId').equals(instance.cycleId).toArray())
    .filter((i) => i.onDate <= instance.onDate)
    .sort((a, b) => b.onDate.localeCompare(a.onDate))

  let streak = 0
  for (const inst of siblings) {
    const status = inst.id === instanceId ? 'пропущен' : inst.status
    if (status === 'пропущен') streak++
    else break
  }

  if (streak >= LIMITS.cycleChainBreakSkips) {
    const cycle = await db.cycles.get(instance.cycleId)
    const zone = cycle ? await db.zones.get(cycle.zoneId) : undefined
    if (zone?.influence === 'улучшение') {
      await db.cycles.update(instance.cycleId, { paused: true })
    }
  }
}

/**
 * «По случаю» не порождается по расписанию вовсе (см. cycleAppliesToDate) —
 * единственный способ получить экземпляр такого цикла на дату — явный
 * вызов пользователя (см. задача 4, п. 6.3). На паузе, как и для
 * остальных форм, экземпляр не создаётся.
 */
export async function triggerOccasionInstance(cycleId: string, onDate: string): Promise<CycleInstance> {
  const cycle = await db.cycles.get(cycleId)
  if (!cycle) throw new Error(`Цикл ${cycleId} не найден`)
  if (cycle.paused) throw new Error(`Цикл ${cycleId} на паузе`)
  return ensureInstanceForCycle(cycle, onDate)
}

export async function updateCycle(id: string, changes: Partial<Omit<Cycle, 'id'>>): Promise<void> {
  if ('zoneId' in changes && !changes.zoneId) {
    throw new Error('Цикл обязан ссылаться на зону')
  }
  const count = await db.cycles.update(id, changes)
  if (count === 0) throw new Error(`Цикл ${id} не найден`)
  await syncCycleInstanceToday(id)
}

/** Удаляет цикл. Экземпляры и их операции — история, не трогаются. */
export async function deleteCycle(id: string): Promise<void> {
  await db.cycles.delete(id)
}

/* ────────────────────────────────────────────────────────────
   Директивы — только чтение/правка флага свёртки отсюда
   (см. задача 4, п. 1.5: отдельного экрана директив не заводим).
   ──────────────────────────────────────────────────────────── */

export async function listDirectives(): Promise<Directive[]> {
  return db.directives.toArray()
}

export async function updateDirective(id: number, changes: Partial<Omit<Directive, 'id'>>): Promise<void> {
  const count = await db.directives.update(id, changes)
  if (count === 0) throw new Error(`Директива ${id} не найдена`)
}

/* ────────────────────────────────────────────────────────────
   Зоны (задача 9, часть 1) — уровень между директивой и циклом.
   Названия, влияние и норма — из vault, не проектируются заново
   (см. seed.ts) — здесь только чтение и точечная правка, отдельного
   экрана-конструктора зон нет.
   ──────────────────────────────────────────────────────────── */

export async function listZones(): Promise<Zone[]> {
  return db.zones.toArray()
}

export async function listZonesByDirective(directiveId: number): Promise<Zone[]> {
  return db.zones.where('directiveId').equals(directiveId).toArray()
}

export async function getZone(id: string): Promise<Zone | undefined> {
  return db.zones.get(id)
}

export type NewZone = Omit<Zone, 'id'> & { id?: string }

export async function createZone(input: NewZone): Promise<string> {
  const zone: Zone = { ...input, id: input.id ?? crypto.randomUUID() }
  await db.zones.add(zone)
  return zone.id
}

export async function updateZone(id: string, changes: Partial<Omit<Zone, 'id'>>): Promise<void> {
  const count = await db.zones.update(id, changes)
  if (count === 0) throw new Error(`Зона ${id} не найдена`)
}

/* ────────────────────────────────────────────────────────────
   Окна (задача 7, часть 1). Ровно четыре, границы задают сутки без
   дыр — правка одной границы обязана двигать и соседнее окно
   (см. setWindowBoundary). createWindow/deleteWindow остаются в
   репозитории (WindowCode — строка, не литеральный union специально
   ради этого, см. schema.ts), но без кнопки в интерфейсе: фиксированность
   на практике держит сид, а не отсутствие возможности их вызвать.
   ──────────────────────────────────────────────────────────── */

export async function listWindows(): Promise<DayWindow[]> {
  const windows = await db.windows.toArray()
  return windows.sort((a, b) => toMinutes(a.start) - toMinutes(b.start))
}

export async function createWindow(input: DayWindow): Promise<WindowCode> {
  await db.windows.add(input)
  return input.code
}

/** Правка title или произвольных полей окна, кроме границ — для границ см. setWindowBoundary. */
export async function updateWindow(code: WindowCode, changes: Partial<Omit<DayWindow, 'code'>>): Promise<void> {
  const count = await db.windows.update(code, changes)
  if (count === 0) throw new Error(`Окно ${code} не найдено`)
}

/**
 * Двигает одну границу окна и синхронно — ту же границу соседнего окна,
 * которому она принадлежит совместно (задача 7, замечание к плану):
 * конец окна равен началу следующего, четыре окна обязаны покрывать
 * сутки без дыр и нахлёстов. Правка конца «Утра» без парной правки
 * начала «Дня» молча вырезала бы час из системы — сдвигаются обе
 * стороны разом. Соседа ищем по текущему (старому) значению границы, а
 * не по фиксированному списку кодов — работает и для гипотетического
 * пятого окна без изменений здесь.
 */
export async function setWindowBoundary(
  code: WindowCode,
  edge: 'start' | 'end',
  value: string,
): Promise<void> {
  await db.transaction('rw', db.windows, async () => {
    const windows = await db.windows.toArray()
    const win = windows.find((w) => w.code === code)
    if (!win) throw new Error(`Окно ${code} не найдено`)

    const oldValue = win[edge]
    const oppositeEdge = edge === 'start' ? 'end' : 'start'
    const neighbor = windows.find((w) => w.code !== code && w[oppositeEdge] === oldValue)

    await db.windows.update(code, { [edge]: value })
    if (neighbor) {
      await db.windows.update(neighbor.code, { [oppositeEdge]: value })
    }
  })
}

/** Удаляет окно. Операции/шаблоны, ссылавшиеся на него, не трогаются — window там просто перестаёт что-то находить. */
export async function deleteWindow(code: WindowCode): Promise<void> {
  await db.windows.delete(code)
}

/* ────────────────────────────────────────────────────────────
   Переносимость по типам — ввод пользователя (см. задача 4, п. 1.1),
   settings.energyCarryOps — единственный источник для computeDayBudget
   (getEnergyCarryOps в computed.ts).
   ──────────────────────────────────────────────────────────── */

export async function updateEnergyCarryOps(values: Record<EnergyType, number>): Promise<void> {
  await db.settings.put({ id: 'singleton', energyCarryOps: values })
}

/* ────────────────────────────────────────────────────────────
   Гроссбух контрольных дат (задача «финансовый прогноз», шаг 2). Только
   source='manual' — строки, порождённые ResourceNeed целей, не хранятся
   здесь вовсе (см. schema.ts#ControlDateEntry, computed.ts#
   computeGoalLedgerRows) и потому не редактируются этим CRUD.
   ──────────────────────────────────────────────────────────── */

export type NewControlDateEntry = Omit<ControlDateEntry, 'id'> & { id?: string }

export async function createControlDateEntry(input: NewControlDateEntry): Promise<string> {
  const entry: ControlDateEntry = { ...input, id: input.id ?? crypto.randomUUID() }
  await db.controlDateEntries.add(entry)
  return entry.id
}

export async function getControlDateEntry(id: string): Promise<ControlDateEntry | undefined> {
  return db.controlDateEntries.get(id)
}

export async function listControlDateEntries(): Promise<ControlDateEntry[]> {
  return db.controlDateEntries.toArray()
}

export async function updateControlDateEntry(
  id: string,
  changes: Partial<Omit<ControlDateEntry, 'id'>>,
): Promise<void> {
  const count = await db.controlDateEntries.update(id, changes)
  if (count === 0) throw new Error(`Запись гроссбуха ${id} не найдена`)
}

export async function deleteControlDateEntry(id: string): Promise<void> {
  await db.controlDateEntries.delete(id)
}

/* ────────────────────────────────────────────────────────────
   Стартовый баланс месяца — одно число-синглтон, не история по месяцам
   (см. schema.ts#FinanceState — задача прямо разрешает не мудрить).
   ──────────────────────────────────────────────────────────── */

export async function updateFinanceStartBalance(value: number): Promise<void> {
  await db.financeState.put({ id: 'singleton', startBalance: value })
}

/* ────────────────────────────────────────────────────────────
   Фонды — доли фиксированы (Фонды.md), правка отсюда не предполагается.
   Единственная запись — накопление по кнопке «Полный пересчёт»
   (задача «финансовый прогноз», шаг 2): фиксирует долю прибыли месяца в
   Fund.balance, а не пересчитывает его на лету при каждом рендере —
   иначе непонятно, что откуда накопилось (см. ЗАДАЧА_финансовый_
   прогноз_шаг2.md, «Схема»). Без истории по месяцам — задача прямо
   разрешает упростить до этого.
   ──────────────────────────────────────────────────────────── */

export async function listFunds(): Promise<Fund[]> {
  return db.funds.toArray()
}

export async function applyMonthlyFundAccrual(profit: number): Promise<void> {
  await db.transaction('rw', db.funds, async () => {
    const funds = await db.funds.toArray()
    for (const f of funds) {
      const share = Math.round((profit * f.sharePct) / 100)
      await db.funds.update(f.id, { balance: f.balance + share })
    }
  })
}

/* ────────────────────────────────────────────────────────────
   Сброс демо-данных (задача 9, п. 0.2). Прототип, данных пользователя
   переносить не нужно (см. CLAUDE.md-к-задаче): очищает каждую таблицу
   и заново вызывает seed(), а не подчищает выборочно — seed() сам
   заполняет только пустые таблицы (см. seed.ts), поэтому доливка новых
   циклов из более поздних задач в частично заполненную базу молча не
   срабатывает. Кнопка на /rhythms закрывает эту дыру явным действием.
   ──────────────────────────────────────────────────────────── */

export async function resetAndReseed(): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) {
      await table.clear()
    }
  })
  await seed()
}
