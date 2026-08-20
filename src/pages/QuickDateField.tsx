import { useRef } from 'react'

/**
 * Быстрые даты одной строкой + заметная кнопка нативного пикера
 * (задача 8, п. 2.2/3.1) — общий для формы операции цели, формы
 * чек-поинта и (задача 9, часть 3) формы разовой операции: тот же
 * список кнопок-предустановок, тот же принцип показа календаря.
 * Инпут спрятан визуально, но остаётся в DOM и получает фокус/showPicker
 * по кнопке «выбрать 📅» — так нативный пикер всё ещё доступен, просто
 * не единственный и не единственно заметный способ выбрать дату.
 */
export function QuickDateField({
  value,
  onChange,
  options,
}: {
  value: string
  onChange: (v: string) => void
  options: { label: string; value: string }[]
}) {
  const ref = useRef<HTMLInputElement>(null)

  function openPicker() {
    const el = ref.current
    if (!el) return
    if (typeof el.showPicker === 'function') el.showPicker()
    else el.focus()
  }

  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      {options.map((o) => (
        <button
          key={o.label}
          type="button"
          className={`btn${value === o.value ? ' p' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
      <button type="button" className="btn" onClick={openPicker}>
        {value && !options.some((o) => o.value === value) ? value : 'выбрать'} 📅
      </button>
      <input
        ref={ref}
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
      />
      {value && (
        <button type="button" className="btn" onClick={() => onChange('')}>
          без даты
        </button>
      )}
    </div>
  )
}
