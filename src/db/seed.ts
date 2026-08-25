/**
 * Стартовые данные: семь директив, четыре фонда, базовые места.
 * Взято из методологии (docs/vault) — не выдумано заново.
 */

import { db } from './schema'
import type {
  Directive,
  Fund,
  Place,
  DayWindow,
  Settings,
  Zone,
  Cycle,
  InventoryItem,
  ControlDateEntry,
  FinanceState,
} from './schema'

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
   Окна дня (задача 7, часть 1). Ровно четыре, фиксированные границы —
   вместимость и есть их длина, отдельного поля нет. Пользователь двигает
   границы на /rhythms, не создаёт и не удаляет окна (нет кнопки в UI —
   см. RhythmsPage).
   ──────────────────────────────────────────────────────────── */

export const WINDOWS: DayWindow[] = [
  { code: 'утро', title: 'Утро', start: '08:00', end: '12:00' },
  { code: 'день', title: 'День', start: '12:00', end: '18:00' },
  { code: 'вечер', title: 'Вечер', start: '18:00', end: '22:00' },
  { code: 'ночь', title: 'Ночь', start: '22:00', end: '08:00' },
]

/** Заводские значения — засевают settings при первом запуске (см. задача 4, п. 1.1). */
export const SETTINGS: Settings = {
  id: 'singleton',
  energyCarryOps: { физический: 1, умственный: 2, социальный: 1 },
}

/* ────────────────────────────────────────────────────────────
   Зоны (задача 9, часть 1 — уровень между директивой и циклом).
   Названия, влияние и норма для Зоны_развития.md и Сохранение_здоровья.md
   взяты как есть — не переизобретены (§1.8). Для остальных четырёх
   директив зоны достроены минимально, только под уже существующие
   циклы («Трудовая деятельность», «Домашний быт»); директивы без циклов
   (безопасность, соц. статус, психологическое) зон пока не получают.
   ──────────────────────────────────────────────────────────── */

export const ZONES: Zone[] = [
  // Раскрытие потенциала (directiveId: 1) — все пять зон, как в
  // Зоны_развития.md, включая пустые (§1.10, исключение: перенос уже
  // описанного, а не проектирование).
  {
    id: 'zone-fundamental-knowledge',
    directiveId: 1,
    name: 'Фундаментальные знания о мире',
    influence: 'поддержание',
    norm: 'Регулярное чтение или просмотр без плана освоения — противоядие фатализму «зачем учить, если не пригодится».',
  },
  {
    id: 'zone-intellectual',
    directiveId: 1,
    name: 'Интеллектуальное развитие',
    influence: 'улучшение',
    norm: 'Изучение выбранных направлений по возможности ежедневно — важно понимать, для чего изучается предмет.',
  },
  {
    id: 'zone-creative',
    directiveId: 1,
    name: 'Творческое развитие',
    influence: 'улучшение',
    norm: 'Выбор одного увлечения и регулярная деятельность — навык, требующий специальной подготовки, по одному направлению за раз.',
  },
  {
    id: 'zone-skills',
    directiveId: 1,
    name: 'Навыки и умения',
    influence: 'улучшение',
    norm: 'Приобретение новых прикладных навыков, включая навыки обращения с инвентарём.',
  },
  {
    id: 'zone-leisure',
    directiveId: 1,
    name: 'Активный отдых и развлечения',
    influence: 'поддержание',
    norm: 'Деятельность ради процесса, не ради пользы — имеет право на существование сама по себе.',
  },
  // Сохранение и укрепление здоровья (directiveId: 4) — четыре зоны:
  // фитнес переехал в новую зону 4 (правка «Перед началом», п. 4 —
  // см. Сохранение_здоровья.md), там он единственная улучшающая активность.
  {
    id: 'zone-prevention',
    directiveId: 4,
    name: 'Профилактика и диагностика',
    influence: 'предотвращение',
    norm: 'Плановые обследования раз в период — предупредить развитие патологических состояний, пока их нет.',
  },
  {
    id: 'zone-life-support',
    directiveId: 4,
    name: 'Поддержание жизнедеятельности',
    influence: 'поддержание',
    norm: 'Питание, гигиена, физическая активность — база работоспособности, не разовая задача.',
  },
  {
    id: 'zone-treatment',
    directiveId: 4,
    name: 'Лечение',
    influence: 'предотвращение',
    norm: 'Текущие и приобретённые состояния — фиксировать факты и держать назначенное, не диагностировать.',
  },
  {
    id: 'zone-physical-strength',
    directiveId: 4,
    name: 'Улучшение физической силы и выносливости',
    influence: 'улучшение',
    norm: 'Силовая нагрузка с восстановлением не менее трёх дней между занятиями.',
  },
  // Достроено минимально под существующие циклы (§1.8).
  {
    id: 'zone-labor',
    directiveId: 3,
    name: 'Трудовая деятельность',
    influence: 'поддержание',
    norm: 'На работу ходят за деньгами, а не за развитием — занятый ресурс, не цель.',
  },
  {
    id: 'zone-household',
    directiveId: 6,
    name: 'Домашний быт',
    influence: 'поддержание',
    norm: 'Порядок в доме без накопления — большинство бытового живёт без отслеживания.',
  },
]

/* ────────────────────────────────────────────────────────────
   Циклы (задача 7, часть 2 — Циклы.md#ОДИН_ЦИКЛ_—_ОДИН_РИТМ). Правило:
   то, что делается с разной периодичностью, — разные циклы, даже если
   по смыслу одно и то же. Группирует на «Сегодня» директива, не цикл
   (collapseOnToday + свёртка по (directiveId, window) в computed.ts).

   Стоимости и длительности без явного числа в задаче — догадка того же
   класса, что пороги в LIMITS: «легко» = 1, «обычно» = 2, «тяжело» = 2
   (как у существующего «Фитнеса»). Наём — утренний и вечерний куски
   «легко», дневной «обычно» (не три раза «обычно», как в первом
   черновике): при бюджете умственного 4 в будний день три полных куска
   давали 6 — переполнение на дому и без запаса в офисе. С этой правкой
   дом занимает 3 из 4 (запас есть), офис — 4 из 4 (запаса нет, но и
   переполнения нет). См. задача 7, разбор плана, замечание про budget 6.
   ──────────────────────────────────────────────────────────── */

export const CYCLES: Cycle[] = [
  {
    id: 'cycle-fitness',
    directiveId: 4,
    zoneId: 'zone-physical-strength',
    code: 'ф',
    title: 'Фитнес',
    periodicity: { kind: 'interval', minDays: 2 },
    // Не 'день', а 'вечер' — задача 7, п. 2.7: у фитнеса нет своего
    // окна вне занятости, но вечер подходит лучше дневного блока.
    window: 'вечер',
    dependsOnCycleId: null,
    tracked: true,
    placeId: 'дом',
    paused: false,
    collapseOnToday: false,
    profiles: [],
    durationMin: 120,
    energyCost: 2,
    effort: true,
    microVersion: null,
  },
  {
    id: 'cycle-charge',
    // Режим_дня.md: «Физическая активность дома → Сохранение_здоровья»
    // (задача 4, п. 2.6).
    directiveId: 4,
    zoneId: 'zone-life-support',
    code: 'з',
    title: 'Зарядка',
    periodicity: { kind: 'без_ограничения' },
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: false,
    profiles: [],
    durationMin: 25,
    energyCost: 0,
    effort: true,
    microVersion: null,
  },
  // Наём и дорога — задача 6, часть 5, окна распределены задачей 7,
  // часть 2.1/2.2: наём входит циклом, не целью и не директивой
  // (Циклы.md#РАБОТА_ПО_НАЙМУ_—_ЦИКЛ). Директива 3 — «Улучшение
  // финансов»: на работу ходят за деньгами, не за развитием.
  //
  // Работа разрезана границами окон (Циклы.md#РАБОТА_ПО_НАЙМУ_—_ЦИКЛ):
  // девять часов не помещаются в одно окно — раньше это жило одним
  // циклом с несколькими CycleOp по окнам, задача 9.5 сняла CycleOp
  // («если у двух дел разное окно или разная стоимость — это разные
  // циклы», см. Циклы.md#ЦИКЛ_—_ЭТО_ОДНО_ДЕЛО_С_РИТМОМ), поэтому три
  // куска офисного найма и два куска домашнего — отдельные циклы.
  // «Легко» тем же соображением, что раньше (задача 7, разбор плана,
  // budget 6): полный будний умственный бюджет — 4, три полных куска
  // «обычно» переполнили бы его.
  {
    id: 'cycle-work-home-a',
    directiveId: 3,
    zoneId: 'zone-labor',
    code: 'н1A',
    title: 'Работа (утро)',
    periodicity: { kind: 'без_ограничения' },
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: null,
    paused: false,
    collapseOnToday: false,
    profiles: ['буднидома'],
    durationMin: 240,
    energyCost: 1,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-work-home-b',
    directiveId: 3,
    zoneId: 'zone-labor',
    code: 'н1B',
    title: 'Работа (день)',
    periodicity: { kind: 'без_ограничения' },
    window: 'день',
    dependsOnCycleId: null,
    tracked: false,
    placeId: null,
    paused: false,
    collapseOnToday: false,
    profiles: ['буднидома'],
    durationMin: 315,
    energyCost: 2,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-work-office-a',
    directiveId: 3,
    zoneId: 'zone-labor',
    code: 'н2A',
    title: 'Работа (утро)',
    periodicity: { kind: 'без_ограничения' },
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'офис',
    paused: false,
    collapseOnToday: false,
    profiles: ['будниофис'],
    durationMin: 120,
    energyCost: 1,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-work-office-b',
    directiveId: 3,
    zoneId: 'zone-labor',
    code: 'н2B',
    title: 'Работа (день)',
    periodicity: { kind: 'без_ограничения' },
    window: 'день',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'офис',
    paused: false,
    collapseOnToday: false,
    profiles: ['будниофис'],
    durationMin: 315,
    energyCost: 2,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-work-office-c',
    directiveId: 3,
    zoneId: 'zone-labor',
    code: 'н2C',
    title: 'Работа (вечер)',
    periodicity: { kind: 'без_ограничения' },
    window: 'вечер',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'офис',
    paused: false,
    collapseOnToday: false,
    profiles: ['будниофис'],
    durationMin: 60,
    energyCost: 1,
    effort: false,
    microVersion: null,
  },
  // Дорога — два цикла, не один (правка «Перед началом», п. 1, см.
  // Циклы.md#РАБОТА ПО НАЙМУ — ЦИКЛ): «в офис» и «домой» отличаются
  // окном и стоимостью (вечером едешь после девяти часов работы), у
  // каждого своя отметка. Профиль включает оба разом, но контроль и
  // переопределение остаются у цикла — не у профиля.
  {
    id: 'cycle-commute-office',
    directiveId: 3,
    zoneId: 'zone-labor',
    code: 'д1',
    title: 'Дорога в офис',
    periodicity: { kind: 'без_ограничения' },
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'метро',
    paused: false,
    collapseOnToday: false,
    profiles: ['будниофис'],
    durationMin: 60,
    energyCost: 1,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-commute-home',
    directiveId: 3,
    zoneId: 'zone-labor',
    code: 'д2',
    title: 'Дорога домой',
    periodicity: { kind: 'без_ограничения' },
    window: 'вечер',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'метро',
    paused: false,
    collapseOnToday: false,
    profiles: ['будниофис'],
    durationMin: 60,
    energyCost: 1,
    effort: false,
    microVersion: null,
  },
  // Приёмы пищи (задача 7, п. 2.3) — три цикла, не один: разная
  // периодичность-в-окне, общая директива здоровья. Стоимость ноль:
  // питание не штрафуется ни при каких условиях (см. CLAUDE.md).
  {
    id: 'cycle-breakfast',
    directiveId: 4,
    zoneId: 'zone-life-support',
    code: 'зв',
    title: 'Завтрак',
    periodicity: { kind: 'без_ограничения' },
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 20,
    energyCost: 0,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-lunch',
    directiveId: 4,
    zoneId: 'zone-life-support',
    code: 'об',
    title: 'Обед',
    periodicity: { kind: 'без_ограничения' },
    window: 'день',
    dependsOnCycleId: null,
    tracked: false,
    placeId: null,
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 45,
    energyCost: 0,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-supper',
    directiveId: 4,
    zoneId: 'zone-life-support',
    code: 'уж',
    title: 'Ужин',
    periodicity: { kind: 'без_ограничения' },
    window: 'вечер',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 30,
    energyCost: 0,
    effort: false,
    microVersion: null,
  },
  // Быт (задача 7, п. 2.4/2.5) — по ритмам, не одним лумпед-циклом:
  // «один цикл — один ритм» (Циклы.md). Директива 6, «Обеспечение
  // комфорта».
  {
    id: 'cycle-dishes',
    directiveId: 6,
    zoneId: 'zone-household',
    code: 'пс',
    title: 'Посуда',
    periodicity: { kind: 'без_ограничения' },
    window: 'вечер',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 10,
    energyCost: 0,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-laundry',
    directiveId: 6,
    zoneId: 'zone-household',
    code: 'ст',
    title: 'Стирка',
    periodicity: { kind: 'дни_недели', days: [6] }, // суббота
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 15,
    energyCost: 0,
    effort: false,
    microVersion: null,
  },
  // Готовка переехала в директиву 4 «Сохранение и укрепление здоровья»
  // (задача 8, п. 5.1): она про питание, а не про порядок в доме — та же
  // логика, по которой душ и ногти уже там (см. Сохранение_здоровья.md).
  {
    id: 'cycle-cooking',
    directiveId: 4,
    zoneId: 'zone-life-support',
    code: 'гт',
    title: 'Готовка',
    periodicity: { kind: 'дни_недели', days: [0] }, // воскресенье
    window: 'день',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 90,
    energyCost: 1,
    effort: false,
    microVersion: null,
  },
  // Уборка — пять циклов одного ритма в одной зоне, не один цикл со
  // списком (задача 9.5, см. Циклы.md#ЦИКЛ_—_ЭТО_ОДНО_ДЕЛО_С_РИТМОМ:
  // «Уборка: пол, санузел, раковина, пыль, окна — пять циклов»).
  // Свёртка на «Сегодня» собирает их в одну строку по директиве, ритмы
  // хранит система.
  {
    id: 'cycle-cleaning-floor',
    directiveId: 6,
    zoneId: 'zone-household',
    code: 'убA',
    title: 'Пол',
    periodicity: { kind: 'дни_недели', days: [6] }, // суббота
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 30,
    energyCost: 1,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-cleaning-bathroom',
    directiveId: 6,
    zoneId: 'zone-household',
    code: 'убB',
    title: 'Санузел',
    periodicity: { kind: 'дни_недели', days: [6] },
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 20,
    energyCost: 1,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-cleaning-sink',
    directiveId: 6,
    zoneId: 'zone-household',
    code: 'убC',
    title: 'Раковина',
    periodicity: { kind: 'дни_недели', days: [6] },
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 10,
    energyCost: 0,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-cleaning-dust',
    directiveId: 6,
    zoneId: 'zone-household',
    code: 'убD',
    title: 'Пыль',
    periodicity: { kind: 'дни_недели', days: [6] },
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 15,
    energyCost: 0,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-cleaning-windows',
    directiveId: 6,
    zoneId: 'zone-household',
    code: 'убE',
    title: 'Окна',
    periodicity: { kind: 'дни_недели', days: [6] },
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 20,
    energyCost: 0,
    effort: false,
    microVersion: null,
  },
  // Гигиена (задача 7, п. 2.6) — директива здоровья, не комфорта. Чистка
  // зубов из системы удалена (правило трёх минут) — якорь зарядки не
  // обязан быть операцией.
  {
    id: 'cycle-shower',
    directiveId: 4,
    zoneId: 'zone-life-support',
    code: 'дш',
    title: 'Душ',
    periodicity: { kind: 'interval', minDays: 7 },
    window: 'вечер',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 20,
    energyCost: 0,
    effort: false,
    microVersion: null,
  },
  {
    id: 'cycle-nails',
    directiveId: 4,
    zoneId: 'zone-life-support',
    code: 'нг',
    title: 'Ногти',
    periodicity: { kind: 'interval', minDays: 7 },
    window: 'вечер',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    collapseOnToday: true,
    profiles: [],
    durationMin: 10,
    energyCost: 0,
    effort: false,
    microVersion: null,
  },
]

/* ────────────────────────────────────────────────────────────
   Инвентарь (задача «ресурсы цели», шаг 2). Шесть заглушечных позиций
   из статического списка шага 1 (STUB_INVENTORY в GoalResources.tsx) —
   становятся реальными записями, а не переизобретаются. Все — назначение
   «базовый»: реального разбора по назначению эта задача не делает
   (см. ЗАДАЧА_ресурсы_цели_шаг2.md, «Схема»).
   ──────────────────────────────────────────────────────────── */

export const INVENTORY_ITEMS: InventoryItem[] = [
  { id: 'inv-laptop', name: 'Рабочий ноутбук', designation: 'базовый' },
  { id: 'inv-suit', name: 'Костюм представительский', designation: 'базовый' },
  { id: 'inv-sportswear', name: 'Спортивная форма', designation: 'базовый' },
  { id: 'inv-language-materials', name: 'Учебные материалы по языку', designation: 'базовый' },
  { id: 'inv-dress-shoes', name: 'Обувь деловая', designation: 'базовый' },
  { id: 'inv-tools', name: 'Инструменты бытовые', designation: 'базовый' },
]

/* ────────────────────────────────────────────────────────────
   Финансовый прогноз (задача «финансовый прогноз», шаг 2). Стартовый
   баланс — реальное число, названное Glen 25.08.2026, не пример из
   макета. Гроссбух — те же реальные цифры зарплаты и постоянных
   платежей из чата 20.08.2026, что были заглушкой шага 1 (React-
   состояние) и теперь становятся настоящими записями.
   ──────────────────────────────────────────────────────────── */

export const FINANCE_STATE: FinanceState = { id: 'singleton', startBalance: 250000 }

/**
 * Копия addDays/addMonths из pages/dateUtils.ts — тот файл принадлежит
 * слою страниц, а не db (db/date.ts его не переиспользует по той же
 * причине), заводить импорт через слой ради сида не стали (см.
 * schema.ts#minutesBetweenRaw — тот же принцип).
 */
function addDaysRaw(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  date.setUTCDate(date.getUTCDate() + n)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

function addMonthsRaw(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1 + n, d))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

/**
 * Реальные числа из чата 20.08.2026 — использовать напрямую, не
 * переизобретать (см. ЗАДАЧА_финансовый_прогноз_шаг1.md, «Данные для
 * заглушек»). Даты внутри месяца — догадка автора, Glen называл только
 * суммы: зарплата на 5-е число, постоянные платежи — весь текущий
 * месяц.
 */
export function financeSeedEntries(): ControlDateEntry[] {
  const today = new Date()
  const monthStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`
  const monthEndExclusive = addMonthsRaw(monthStart, 1)

  const passive = (label: string, amount: number): ControlDateEntry => ({
    id: crypto.randomUUID(),
    label,
    kind: 'β-пассив',
    occurrence: 'П',
    date: null,
    dateFrom: monthStart,
    dateTo: monthEndExclusive,
    amount,
  })

  return [
    {
      id: crypto.randomUUID(),
      label: 'Зарплата',
      kind: 'доход',
      occurrence: 'Е',
      date: addDaysRaw(monthStart, 4),
      dateFrom: null,
      dateTo: null,
      amount: 240000,
    },
    passive('Аренда жилья', 26000),
    passive('Коммунальные', 6000),
    passive('Ипотека', 37000),
    passive('Питание', 25000),
    passive('Каршеринг', 10000),
    passive('Метро', 2000),
    passive('Подписка Claude', 2700),
    passive('Яндекс Драйв', 650),
    passive('Интернет', 500),
    passive('Мобильная связь', 389),
  ]
}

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
    [
      db.directives,
      db.funds,
      db.places,
      db.windows,
      db.settings,
      db.zones,
      db.cycles,
      db.inventoryItems,
      db.controlDateEntries,
      db.financeState,
    ],
    async () => {
      if ((await db.directives.count()) === 0) await db.directives.bulkPut(DIRECTIVES)
      if ((await db.funds.count()) === 0) await db.funds.bulkPut(FUNDS)
      if ((await db.places.count()) === 0) await db.places.bulkPut(PLACES)
      if ((await db.windows.count()) === 0) await db.windows.bulkPut(WINDOWS)
      if ((await db.settings.count()) === 0) await db.settings.put(SETTINGS)
      if ((await db.zones.count()) === 0) await db.zones.bulkPut(ZONES)
      if ((await db.cycles.count()) === 0) await db.cycles.bulkPut(CYCLES)
      if ((await db.inventoryItems.count()) === 0) await db.inventoryItems.bulkPut(INVENTORY_ITEMS)
      if ((await db.controlDateEntries.count()) === 0) await db.controlDateEntries.bulkPut(financeSeedEntries())
      if ((await db.financeState.count()) === 0) await db.financeState.put(FINANCE_STATE)
    },
  )
}
