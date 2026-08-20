/**
 * Стартовые данные: семь директив, четыре фонда, базовые места.
 * Взято из методологии (docs/vault) — не выдумано заново.
 */

import { db } from './schema'
import type { Directive, Fund, Place, DayWindow, Settings, Zone, Cycle, CycleOp } from './schema'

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
  },
  // Наём и дорога — задача 6, часть 5, окна распределены задачей 7,
  // часть 2.1/2.2: наём входит циклом, не целью и не директивой
  // (Циклы.md#РАБОТА_ПО_НАЙМУ_—_ЦИКЛ). Два цикла найма, не один: из дома
  // и в офисе отличаются местом и числом кусков дня. Директива 3 —
  // «Улучшение финансов»: на работу ходят за деньгами, не за развитием.
  {
    id: 'cycle-work-home',
    directiveId: 3,
    zoneId: 'zone-labor',
    code: 'н1',
    title: 'Наём из дома',
    periodicity: { kind: 'без_ограничения' },
    window: null,
    dependsOnCycleId: null,
    tracked: false,
    placeId: null,
    paused: false,
    collapseOnToday: false,
    profiles: ['буднидома'],
  },
  {
    id: 'cycle-work-office',
    directiveId: 3,
    zoneId: 'zone-labor',
    code: 'н2',
    title: 'Наём в офисе',
    periodicity: { kind: 'без_ограничения' },
    window: null,
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'офис',
    paused: false,
    collapseOnToday: false,
    profiles: ['будниофис'],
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
  },
  {
    id: 'cycle-cleaning',
    directiveId: 6,
    zoneId: 'zone-household',
    code: 'уб',
    title: 'Уборка',
    periodicity: { kind: 'дни_недели', days: [6] }, // суббота
    window: 'утро',
    dependsOnCycleId: null,
    tracked: false,
    placeId: 'дом',
    paused: false,
    // Пять операций одного ритма — раздельная отметка при общем ритме,
    // один из двух случаев, где операции внутри цикла нужны (Циклы.md).
    collapseOnToday: true,
    profiles: [],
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
    placeId: null,
  },
  {
    id: 'op-charge-a',
    cycleId: 'cycle-charge',
    code: 'зA',
    title: 'Зарядка',
    energyCost: 0,
    effort: true,
    microVersion: null,
    durationMin: 25,
    idx: 0,
    window: null,
    placeId: null,
  },
  // Наём в офисе — три куска по окнам (задача 7, п. 2.1): девять часов
  // не помещаются в одно окно, длинная деятельность режется границами.
  {
    id: 'op-work-office-a',
    cycleId: 'cycle-work-office',
    code: 'н2A',
    title: 'Работа',
    // «Легко», не «обычно» — три куска по «обычно» съедали бы 6
    // умственных при бюджете буднего дня 4 (см. задача 7, разбор плана):
    // утро и вечер снижены, день остаётся «обычно» как главный кусок.
    energyCost: 1,
    effort: false,
    microVersion: null,
    durationMin: 120,
    idx: 0,
    window: 'утро',
    placeId: null,
  },
  {
    id: 'op-work-office-b',
    cycleId: 'cycle-work-office',
    code: 'н2B',
    title: 'Работа',
    energyCost: 2,
    effort: false,
    microVersion: null,
    durationMin: 315,
    idx: 1,
    window: 'день',
    placeId: null,
  },
  {
    id: 'op-work-office-c',
    cycleId: 'cycle-work-office',
    code: 'н2C',
    title: 'Работа',
    energyCost: 1,
    effort: false,
    microVersion: null,
    durationMin: 60,
    idx: 2,
    window: 'вечер',
    placeId: null,
  },
  // Наём из дома — два куска, без вечернего (задача 7, п. 2.1).
  {
    id: 'op-work-home-a',
    cycleId: 'cycle-work-home',
    code: 'н1A',
    title: 'Работа',
    // «Легко» тем же соображением, что у офисного утра.
    energyCost: 1,
    effort: false,
    microVersion: null,
    durationMin: 240,
    idx: 0,
    window: 'утро',
    placeId: null,
  },
  {
    id: 'op-work-home-b',
    cycleId: 'cycle-work-home',
    code: 'н1B',
    title: 'Работа',
    energyCost: 2,
    effort: false,
    microVersion: null,
    durationMin: 315,
    idx: 1,
    window: 'день',
    placeId: null,
  },
  {
    id: 'op-commute-office-a',
    cycleId: 'cycle-commute-office',
    code: 'д1A',
    title: 'В офис',
    energyCost: 1,
    effort: false,
    microVersion: null,
    durationMin: 60,
    idx: 0,
    window: null,
    placeId: null,
  },
  {
    id: 'op-commute-home-a',
    cycleId: 'cycle-commute-home',
    code: 'д2A',
    title: 'Домой',
    energyCost: 1,
    effort: false,
    microVersion: null,
    durationMin: 60,
    idx: 0,
    window: null,
    placeId: null,
  },
  {
    id: 'op-breakfast-a',
    cycleId: 'cycle-breakfast',
    code: 'звA',
    title: 'Завтрак',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 20,
    idx: 0,
    window: null,
    placeId: null,
  },
  {
    id: 'op-lunch-a',
    cycleId: 'cycle-lunch',
    code: 'обA',
    title: 'Обед',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 45,
    idx: 0,
    window: null,
    placeId: null,
  },
  {
    id: 'op-supper-a',
    cycleId: 'cycle-supper',
    code: 'ужA',
    title: 'Ужин',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 30,
    idx: 0,
    window: null,
    placeId: null,
  },
  {
    id: 'op-dishes-a',
    cycleId: 'cycle-dishes',
    code: 'псA',
    title: 'Посуда',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 10,
    idx: 0,
    window: null,
    placeId: null,
  },
  {
    id: 'op-laundry-a',
    cycleId: 'cycle-laundry',
    code: 'стA',
    title: 'Стирка',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 15,
    idx: 0,
    window: null,
    placeId: null,
  },
  {
    id: 'op-cooking-a',
    cycleId: 'cycle-cooking',
    code: 'гтA',
    title: 'Готовка',
    energyCost: 1,
    effort: false,
    microVersion: null,
    durationMin: 90,
    idx: 0,
    window: null,
    placeId: null,
  },
  // Уборка — пять операций одного ритма (задача 7, п. 2.5): пол и
  // санузел «легко» (1), остальное ноль.
  {
    id: 'op-cleaning-floor',
    cycleId: 'cycle-cleaning',
    code: 'убA',
    title: 'Пол',
    energyCost: 1,
    effort: false,
    microVersion: null,
    durationMin: 30,
    idx: 0,
    window: null,
    placeId: null,
  },
  {
    id: 'op-cleaning-bathroom',
    cycleId: 'cycle-cleaning',
    code: 'убB',
    title: 'Санузел',
    energyCost: 1,
    effort: false,
    microVersion: null,
    durationMin: 20,
    idx: 1,
    window: null,
    placeId: null,
  },
  {
    id: 'op-cleaning-sink',
    cycleId: 'cycle-cleaning',
    code: 'убC',
    title: 'Раковина',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 10,
    idx: 2,
    window: null,
    placeId: null,
  },
  {
    id: 'op-cleaning-dust',
    cycleId: 'cycle-cleaning',
    code: 'убD',
    title: 'Пыль',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 15,
    idx: 3,
    window: null,
    placeId: null,
  },
  {
    id: 'op-cleaning-windows',
    cycleId: 'cycle-cleaning',
    code: 'убE',
    title: 'Окна',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 20,
    idx: 4,
    window: null,
    placeId: null,
  },
  {
    id: 'op-shower-a',
    cycleId: 'cycle-shower',
    code: 'дшA',
    title: 'Душ',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 20,
    idx: 0,
    window: null,
    placeId: null,
  },
  {
    id: 'op-nails-a',
    cycleId: 'cycle-nails',
    code: 'нгA',
    title: 'Ногти',
    energyCost: 0,
    effort: false,
    microVersion: null,
    durationMin: 10,
    idx: 0,
    window: null,
    placeId: null,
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
    [db.directives, db.funds, db.places, db.windows, db.settings, db.zones, db.cycles, db.cycleOps],
    async () => {
      if ((await db.directives.count()) === 0) await db.directives.bulkPut(DIRECTIVES)
      if ((await db.funds.count()) === 0) await db.funds.bulkPut(FUNDS)
      if ((await db.places.count()) === 0) await db.places.bulkPut(PLACES)
      if ((await db.windows.count()) === 0) await db.windows.bulkPut(WINDOWS)
      if ((await db.settings.count()) === 0) await db.settings.put(SETTINGS)
      if ((await db.zones.count()) === 0) await db.zones.bulkPut(ZONES)
      if ((await db.cycles.count()) === 0) await db.cycles.bulkPut(CYCLES)
      if ((await db.cycleOps.count()) === 0) await db.cycleOps.bulkPut(CYCLE_OPS)
    },
  )
}
