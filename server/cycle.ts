export interface CycleRange {
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string;   // YYYY-MM-DD inclusive
  cycleKey: string;  // e.g. 2026-12 (the start month key)
  label: string;     // e.g. "Dec 5 – Jan 4, 2027"
  daysTotal: number;
  daysElapsed: number;
  daysRemaining: number;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

export function formatIsoDate(year: number, monthIndex0: number, day: number): string {
  return `${year}-${pad2(monthIndex0 + 1)}-${pad2(day)}`;
}

export function parseIsoDate(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { year: y, month: m - 1, day: d };
}

export function todayIso(): string {
  const now = new Date();
  return formatIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

export function getCycleForDate(isoDate: string, startDay: number, offsetMonths = 0): CycleRange {
  const clampedStart = Math.max(1, Math.min(28, Math.floor(startDay || 1)));
  const { year, month, day } = parseIsoDate(isoDate);

  // Determine the start month of the cycle containing isoDate
  let startYear = year;
  let startMonth = month;
  if (day < clampedStart) {
    startMonth -= 1;
    if (startMonth < 0) {
      startMonth = 11;
      startYear -= 1;
    }
  }

  // Apply offset
  const shifted = new Date(Date.UTC(startYear, startMonth + offsetMonths, 1));
  const cy = shifted.getUTCFullYear();
  const cm = shifted.getUTCMonth();

  const actualStartDay = Math.min(clampedStart, daysInMonth(cy, cm));
  const startUtc = new Date(Date.UTC(cy, cm, actualStartDay));

  // Next cycle start minus 1 day
  const nextMonthDate = new Date(Date.UTC(cy, cm + 1, 1));
  const ny = nextMonthDate.getUTCFullYear();
  const nm = nextMonthDate.getUTCMonth();
  const nextStartDay = Math.min(clampedStart, daysInMonth(ny, nm));
  const endUtc = new Date(Date.UTC(ny, nm, nextStartDay - 1));

  const startDate = formatIsoDate(startUtc.getUTCFullYear(), startUtc.getUTCMonth(), startUtc.getUTCDate());
  const endDate = formatIsoDate(endUtc.getUTCFullYear(), endUtc.getUTCMonth(), endUtc.getUTCDate());
  const cycleKey = `${cy}-${pad2(cm + 1)}`;

  const sLabel = `${MONTHS_SHORT[startUtc.getUTCMonth()]} ${startUtc.getUTCDate()}`;
  const eLabel = `${MONTHS_SHORT[endUtc.getUTCMonth()]} ${endUtc.getUTCDate()}`;
  const sameMonth = startUtc.getUTCMonth() === endUtc.getUTCMonth() && startUtc.getUTCFullYear() === endUtc.getUTCFullYear();
  const sameYear = startUtc.getUTCFullYear() === endUtc.getUTCFullYear();
  const label = sameMonth
    ? `${MONTHS_SHORT[startUtc.getUTCMonth()]} ${startUtc.getUTCFullYear()}`
    : sameYear
      ? `${sLabel} – ${eLabel}, ${endUtc.getUTCFullYear()}`
      : `${sLabel}, ${startUtc.getUTCFullYear()} – ${eLabel}, ${endUtc.getUTCFullYear()}`;

  const msDay = 86_400_000;
  const daysTotal = Math.round((endUtc.getTime() - startUtc.getTime()) / msDay) + 1;
  const t = parseIsoDate(todayIso());
  const todayUtc = Date.UTC(t.year, t.month, t.day);

  let daysElapsed = 0;
  let daysRemaining = daysTotal;
  if (todayUtc < startUtc.getTime()) {
    daysElapsed = 0;
    daysRemaining = daysTotal;
  } else if (todayUtc > endUtc.getTime()) {
    daysElapsed = daysTotal;
    daysRemaining = 0;
  } else {
    daysElapsed = Math.round((todayUtc - startUtc.getTime()) / msDay) + 1;
    daysRemaining = Math.max(1, daysTotal - daysElapsed + 1); // including today
  }

  return { startDate, endDate, cycleKey, label, daysTotal, daysElapsed, daysRemaining };
}

export function getCycleByKey(cycleKey: string, startDay: number): CycleRange {
  const [y, m] = cycleKey.split('-').map(Number);
  const clampedStart = Math.max(1, Math.min(28, Math.floor(startDay || 1)));
  const anchor = formatIsoDate(y, m - 1, Math.min(clampedStart, daysInMonth(y, m - 1)));
  return getCycleForDate(anchor, clampedStart, 0);
}

/**
 * Supports flexible income-triggered cycles ("whenever income arrives, my month starts!").
 */
export function getActiveCycleForUser(
  cycleMode: string | undefined,
  lastCycleStartDate: string | undefined,
  startDay: number,
  offsetMonths = 0,
): CycleRange {
  if (cycleMode === 'income_triggered' && lastCycleStartDate && /^\d{4}-\d{2}-\d{2}$/.test(lastCycleStartDate) && offsetMonths === 0) {
    const startDate = lastCycleStartDate;
    const today = todayIso();
    const endDate = today >= startDate ? today : startDate;

    const s = parseIsoDate(startDate);
    const e = parseIsoDate(endDate);
    const startUtc = Date.UTC(s.year, s.month, s.day);
    const endUtc = Date.UTC(e.year, e.month, e.day);
    const msDay = 86_400_000;
    const daysElapsed = Math.max(1, Math.round((endUtc - startUtc) / msDay) + 1);
    const daysTotal = Math.max(daysElapsed, 30);
    const daysRemaining = Math.max(1, daysTotal - daysElapsed + 1);
    const label = `Since ${MONTHS_SHORT[s.month]} ${s.day}, ${s.year} · Day ${daysElapsed}`;

    return {
      startDate,
      endDate,
      cycleKey: `inc-${startDate}`,
      label,
      daysTotal,
      daysElapsed,
      daysRemaining,
    };
  }
  return getCycleForDate(todayIso(), startDay, offsetMonths);
}
