/**
 * Экспорт и импорт всей базы в JSON. Список таблиц берётся из
 * db.tables, а не хардкодится — при добавлении таблицы в schema.ts
 * бэкап подхватывает её сам.
 */

import { db } from './schema'

export interface Backup {
  schemaVersion: number
  exportedAt: string
  tables: Record<string, unknown[]>
}

export async function exportAll(): Promise<Backup> {
  const tables: Record<string, unknown[]> = {}
  await db.transaction('r', db.tables, async () => {
    for (const table of db.tables) {
      tables[table.name] = await table.toArray()
    }
  })
  return {
    schemaVersion: db.verno,
    exportedAt: new Date().toISOString(),
    tables,
  }
}

/**
 * Полностью заменяет содержимое базы данными из бэкапа.
 * Отказывается импортировать бэкап от другой версии схемы: молча
 * загруженные данные под чужую форму таблиц — путь к порче базы,
 * а второго источника данных нет (см. CLAUDE.md).
 */
export async function importAll(json: Backup | string): Promise<void> {
  const backup: Backup = typeof json === 'string' ? JSON.parse(json) : json
  if (backup.schemaVersion !== db.verno) {
    throw new Error(
      `Бэкап от версии схемы ${backup.schemaVersion}, база — версии ${db.verno}. Импорт отклонён`,
    )
  }
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) {
      await table.clear()
    }
    for (const table of db.tables) {
      const rows = backup.tables[table.name]
      if (rows?.length) await table.bulkPut(rows)
    }
  })
}
