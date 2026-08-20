import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { describeCyclePeriodicity } from '../db/computed'
import type { Zone } from '../db/schema'

/**
 * Зоны — сущность в базе (задача 9, часть 1), не заглушка ZONES_PLAN.
 * Циклы читаются по zoneId, не по совпадению названия — прежний сверочный
 * приём (искать цикл в базе по строке из статичного плана) исчез вместе
 * со стабом: у каждого цикла теперь настоящая ссылка.
 */
export function ZonesTab() {
  const directives = useLiveQuery(() => db.directives.toArray(), [])
  const zones = useLiveQuery(() => db.zones.toArray(), [])
  const cycles = useLiveQuery(() => db.cycles.toArray(), [])

  const groups = useMemo(() => {
    const byDirective = new Map<number, Zone[]>()
    for (const z of zones ?? []) {
      byDirective.set(z.directiveId, [...(byDirective.get(z.directiveId) ?? []), z])
    }
    return [...byDirective.entries()]
      .map(([directiveId, list]) => ({
        directiveId,
        name: directives?.find((d) => d.id === directiveId)?.name ?? `директива ${directiveId}`,
        zones: list,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  }, [directives, zones])

  return (
    <div className="card">
      <div className="card-h">
        <h3>Зоны</h3>
      </div>
      {groups.map((g) => (
        <div key={g.directiveId} style={{ marginBottom: 16 }}>
          <div className="f-l" style={{ margin: '10px 0 4px' }}>{g.name}</div>
          {g.zones.map((z) => {
            const zoneCycles = (cycles ?? []).filter((c) => c.zoneId === z.id)
            return (
              <div key={z.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
                <div className="row" style={{ border: 'none', padding: 0 }}>
                  {z.name}
                  <span className="r-end">
                    <span className={`chip${z.influence === 'улучшение' ? ' on' : ''}`}>{z.influence}</span>
                  </span>
                </div>
                <div className="r-sub" style={{ marginTop: 4 }}>{z.norm}</div>
                {zoneCycles.length > 0 ? (
                  <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {zoneCycles.map((cycle) => (
                      <div key={cycle.id} className="r-sub" style={{ display: 'flex', gap: 8 }}>
                        <span>{cycle.title}</span>
                        <span className="mono">{describeCyclePeriodicity(cycle)}</span>
                        {cycle.paused && <span className="chip warn">на паузе</span>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="r-sub" style={{ marginTop: 6, color: 'var(--dim-2)' }}>циклов пока нет</div>
                )}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
