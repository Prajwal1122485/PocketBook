import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatFullDate, todayIso, yesterdayIso } from '../lib/format';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function toIso(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function DatePicker({
  value,
  onChange,
  label = 'Date',
}: {
  value: string;
  onChange: (iso: string) => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const initial = value ? value.split('-').map(Number) : [new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate()];
  const [viewYear, setViewYear] = useState(initial[0]);
  const [viewMonth, setViewMonth] = useState(initial[1] - 1);

  useEffect(() => {
    if (open && popoverRef.current) {
      popoverRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [open]);

  const today = todayIso();
  const yesterday = yesterdayIso();

  const days = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const total = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; iso: string }> = [];
    for (let i = 0; i < firstDay; i++) cells.push({ day: null, iso: '' });
    for (let d = 1; d <= total; d++) cells.push({ day: d, iso: toIso(viewYear, viewMonth, d) });
    return cells;
  }, [viewYear, viewMonth]);

  function stepMonth(delta: number) {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  }

  return (
    <div className="relative">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-xs font-medium text-[var(--ink-secondary)]">{label}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChange(today)}
            className={`text-[0.68rem] px-2 py-0.5 rounded-full cursor-pointer transition-colors ${
              value === today
                ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                : 'text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => onChange(yesterday)}
            className={`text-[0.68rem] px-2 py-0.5 rounded-full cursor-pointer transition-colors ${
              value === yesterday
                ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                : 'text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            Yesterday
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          const parts = value.split('-').map(Number);
          if (parts.length === 3) {
            setViewYear(parts[0]);
            setViewMonth(parts[1] - 1);
          }
          setOpen((v) => !v);
        }}
        className="w-full flex items-center justify-between rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] hover:border-[var(--accent)] transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2">
          <CalendarIcon className="w-4 h-4 text-[var(--ink-muted)]" />
          <span>{formatFullDate(value)}</span>
        </span>
        <span className="text-[0.7rem] text-[var(--ink-muted)] font-mono-nums">{value}</span>
      </button>

      {open && (
        <div ref={popoverRef} className="popover-enter mt-2 p-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-[var(--shadow-md)] z-30">
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              className="p-1 rounded-md hover:bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-semibold text-[var(--ink)]">
              {MONTHS[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              className="p-1 rounded-md hover:bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
            {WEEKDAYS.map((w) => (
              <span key={w} className="text-[0.65rem] font-medium text-[var(--ink-muted)] py-1">
                {w}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5">
            {days.map((cell, i) =>
              cell.day === null ? (
                <div key={`e-${i}`} />
              ) : (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => {
                    onChange(cell.iso);
                    setOpen(false);
                  }}
                  className={`h-8 rounded-lg text-xs font-medium tabular-nums cursor-pointer transition-colors ${
                    cell.iso === value
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : cell.iso === today
                        ? 'border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)]'
                        : 'text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  {cell.day}
                </button>
              ),
            )}
          </div>
          <div className="flex items-center justify-between mt-2 pt-2 border-t border-[var(--border)]">
            <input
              type="date"
              value={value}
              onChange={(e) => {
                if (e.target.value) {
                  onChange(e.target.value);
                  setOpen(false);
                }
              }}
              className="text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded px-2 py-1 text-[var(--ink)]"
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-xs text-[var(--accent)] font-medium cursor-pointer hover:underline"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
