export function countRentalDays(startDate: string, endDate: string): number {
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 1;
  const diff = end.getTime() - start.getTime();
  const days = Math.ceil(diff / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, days);
}

export function calculateRentalTotal(
  dailyRate: number,
  startDate: string,
  endDate: string,
): {days: number; subtotal: number; total: number} {
  const days = countRentalDays(startDate, endDate);
  const subtotal = dailyRate * days;
  return {days, subtotal, total: subtotal};
}

export function formatGel(amount: number): string {
  const hasCents = Math.round(amount * 100) % 100 !== 0;
  return `₾${amount.toFixed(hasCents ? 2 : 0)}`;
}

export function getDefaultDateRange(): {start: string; end: string} {
  return getRentalDateRange(3, 1);
}

function parseRentalDate(iso: string): Date {
  return new Date(`${iso}T12:00:00`);
}

export function isDateRangeValid(startDate: string, endDate: string): boolean {
  if (!startDate || !endDate) return false;
  const start = parseRentalDate(startDate);
  const end = parseRentalDate(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
  const today = parseRentalDate(getMinRentalDate());
  return start >= today && end >= start;
}

/** Human-readable rental date for booking UI. */
export function formatRentalDate(date: string, locale: 'ka' | 'en'): string {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;

  return new Intl.DateTimeFormat(locale === 'ka' ? 'ka-GE' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(parsed);
}

export function formatRentalDateCompact(date: string, locale: 'ka' | 'en'): string {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;

  return new Intl.DateTimeFormat(locale === 'ka' ? 'ka-GE' : 'en-GB', {
    day: 'numeric',
    month: 'short',
  }).format(parsed);
}

export function toIsoDateString(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Rental window starting N days from today (default: tomorrow). */
export function getRentalDateRange(
  rentalDays: number,
  startOffsetDays = 1,
): {start: string; end: string} {
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  start.setDate(start.getDate() + startOffsetDays);

  const end = new Date(start);
  end.setDate(end.getDate() + Math.max(0, rentalDays - 1));

  return {
    start: toIsoDateString(start),
    end: toIsoDateString(end),
  };
}

export function getMinRentalDate(): string {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return toIsoDateString(today);
}
