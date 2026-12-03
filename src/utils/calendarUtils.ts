export interface CalendarDayCell {
  isoDate: string; // YYYY-MM-DD
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export const WEEKDAY_LABELS_MON_FIRST = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

export function parseIsoDate(iso?: string | null): { year: number; monthIndex: number; day: number } | null {
  if (!iso || typeof iso !== 'string') return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const monthIndex = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;
  return { year, monthIndex, day };
}

export function getTodayIso(): string {
  const now = new Date();
  return formatIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

export function addDaysToIso(baseIso: string, deltaDays: number): string {
  const parsed = parseIsoDate(baseIso);
  const dt = parsed
    ? new Date(Date.UTC(parsed.year, parsed.monthIndex, parsed.day))
    : new Date();
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatIsoDate(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
}

export function formatFriendlyDate(iso?: string | null): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return 'Select date';
  const monthShort = MONTH_NAMES[parsed.monthIndex].slice(0, 3);
  return `${parsed.day} ${monthShort} ${parsed.year}`;
}

/**
 * Builds a Monday-first calendar grid for a given year & monthIndex (0-11).
 * Only includes full weeks covering the month (4 to 6 rows of 7 cells), matching
 * the crisp Apple Liquid Glass quick-glance calendar layout.
 */
export function buildMondayFirstMonthGrid(
  year: number,
  monthIndex: number,
  todayIso: string = getTodayIso()
): CalendarDayCell[] {
  const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1));
  // Convert JS Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const startWeekday = (firstOfMonth.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const prevMonthDate = new Date(Date.UTC(year, monthIndex, 0));
  const daysInPrevMonth = prevMonthDate.getUTCDate();
  const prevYear = prevMonthDate.getUTCFullYear();
  const prevMonthIdx = prevMonthDate.getUTCMonth();

  const nextMonthDate = new Date(Date.UTC(year, monthIndex + 1, 1));
  const nextYear = nextMonthDate.getUTCFullYear();
  const nextMonthIdx = nextMonthDate.getUTCMonth();

  const cells: CalendarDayCell[] = [];

  for (let i = startWeekday - 1; i >= 0; i -= 1) {
    const day = daysInPrevMonth - i;
    const iso = formatIsoDate(prevYear, prevMonthIdx, day);
    cells.push({
      isoDate: iso,
      dayNumber: day,
      inCurrentMonth: false,
      isToday: iso === todayIso,
    });
  }

  for (let d = 1; d <= daysInMonth; d += 1) {
    const iso = formatIsoDate(year, monthIndex, d);
    cells.push({
      isoDate: iso,
      dayNumber: d,
      inCurrentMonth: true,
      isToday: iso === todayIso,
    });
  }

  let trailingDay = 1;
  while (cells.length % 7 !== 0) {
    const iso = formatIsoDate(nextYear, nextMonthIdx, trailingDay);
    cells.push({
      isoDate: iso,
      dayNumber: trailingDay,
      inCurrentMonth: false,
      isToday: iso === todayIso,
    });
    trailingDay += 1;
  }

  return cells;
}

/**
 * Evaluates whether a given ISO date sits at the start, middle, or end of a highlighted range
 * (e.g., Issue Date -> Valid Until) for rendering the translucent Liquid Glass pill connector.
 */
export function getDateRangeRole(
  cellIso: string,
  selectedIso: string,
  pairedIso?: string | null
): 'single' | 'start' | 'end' | 'between' | 'none' {
  if (!selectedIso) return 'none';
  if (!pairedIso || pairedIso === selectedIso) {
    return cellIso === selectedIso ? 'single' : 'none';
  }
  const [minIso, maxIso] = selectedIso < pairedIso ? [selectedIso, pairedIso] : [pairedIso, selectedIso];
  if (cellIso === minIso) return 'start';
  if (cellIso === maxIso) return 'end';
  if (cellIso > minIso && cellIso < maxIso) return 'between';
  return 'none';
}
