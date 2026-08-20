/**
 * Локальная календарная дата — не `Date.toISOString()`: та смещается на
 * разницу с UTC (см. задача 3, п. 0.1). Единственный источник этой
 * функции — раньше была продублирована в каждой странице и в repo.ts.
 * Календарная дата, не день системы — для меток времени записи (напр.
 * Goal.closedAt), которым граница «Утра» не нужна. День системы — см.
 * systemDateFor ниже / systemToday в computed.ts.
 */
export function localToday(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/**
 * Дата дня системы: время до dayStartMin относится к предыдущему дню —
 * «ночь» пересекает полночь, час ночи должен лечь на вчера (см.
 * Время.md, задача 7, п. 1.6). Чистая функция без обращения к БД —
 * граница приходит параметром; computed.ts#systemToday подставляет её
 * из DayWindow('утро').start, единственного источника правды.
 */
export function systemDateFor(now: Date, dayStartMin: number): string {
  const minutesSinceMidnight = now.getHours() * 60 + now.getMinutes()
  const effective =
    minutesSinceMidnight < dayStartMin ? new Date(now.getTime() - 24 * 60 * 60 * 1000) : now
  const mm = String(effective.getMonth() + 1).padStart(2, '0')
  const dd = String(effective.getDate()).padStart(2, '0')
  return `${effective.getFullYear()}-${mm}-${dd}`
}
