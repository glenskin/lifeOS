/**
 * Локальная календарная дата — не `Date.toISOString()`: та смещается на
 * разницу с UTC (см. задача 3, п. 0.1). Единственный источник этой
 * функции — раньше была продублирована в каждой странице и в repo.ts.
 */
export function localToday(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}
