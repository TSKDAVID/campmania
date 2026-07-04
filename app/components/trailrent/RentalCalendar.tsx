import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {useLocale} from '~/providers/LocaleProvider';
import type {DayAvailability} from '~/lib/trailrent/availability';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CalendarAvailabilityMap = Record<string, DayAvailability>;

type SelectionPhase = 'start' | 'end';

type RentalCalendarProps = {
  startDate: string;
  endDate: string;
  onStartDateChange: (value: string) => void;
  onEndDateChange: (value: string) => void;
  onRangeChange?: (range: {start: string; end: string}) => void;
  productId?: string;
  sessionToken?: string;
  availability?: CalendarAvailabilityMap;
  onMonthChange?: (year: number, month: number) => void;
  onDateClick?: (date: string) => void;
  /** Show "notify me" inline card when selecting unavailable dates */
  onNotifyRequest?: (email: string, start: string, end: string) => void;
  notifySuccess?: boolean;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function todayIso(): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d.toISOString().split('T')[0]!;
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

function firstDayOfMonth(year: number, month: number): number {
  return new Date(year, month, 1).getDay();
}

function formatMonthYear(year: number, month: number, locale: string): string {
  return new Intl.DateTimeFormat(locale === 'ka' ? 'ka-GE' : 'en-GB', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(year, month, 1));
}

function weekdayNames(locale: string): string[] {
  const base = new Date(2024, 0, 7); // Sunday
  const fmt = new Intl.DateTimeFormat(locale === 'ka' ? 'ka-GE' : 'en-GB', {
    weekday: 'narrow',
  });
  return Array.from({length: 7}, (_, i) => {
    const d = new Date(base);
    d.setDate(d.getDate() + i);
    return fmt.format(d);
  });
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function dateIso(year: number, month: number, day: number): string {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

function formatTimeRemaining(isoTimestamp: string): string {
  const diff = new Date(isoTimestamp).getTime() - Date.now();
  if (diff <= 0) return '0:00';
  const minutes = Math.floor(diff / 60_000);
  const seconds = Math.floor((diff % 60_000) / 1000);
  return `${minutes}:${pad(seconds)}`;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function RentalCalendar({
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  onRangeChange,
  availability = {},
  onMonthChange,
  onDateClick,
  onNotifyRequest,
  notifySuccess = false,
}: RentalCalendarProps) {
  const {translations: tr, locale} = useLocale();
  const today = todayIso();

  const initialDate = startDate || today;
  const [viewYear, setViewYear] = useState(
    parseInt(initialDate.slice(0, 4), 10),
  );
  const [viewMonth, setViewMonth] = useState(
    parseInt(initialDate.slice(5, 7), 10) - 1,
  );
  const [phase, setPhase] = useState<SelectionPhase>(
    startDate && !endDate ? 'end' : 'start',
  );
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const [tooltipDate, setTooltipDate] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [notifyEmail, setNotifyEmail] = useState('');
  const [showNotify, setShowNotify] = useState(false);
  const toastTimeout = useRef<ReturnType<typeof setTimeout>>();

  const wkNames = useMemo(() => weekdayNames(locale), [locale]);
  const totalDays = daysInMonth(viewYear, viewMonth);
  const startDay = firstDayOfMonth(viewYear, viewMonth);

  const navigateMonth = useCallback(
    (delta: number) => {
      let m = viewMonth + delta;
      let y = viewYear;
      if (m < 0) {
        m = 11;
        y--;
      } else if (m > 11) {
        m = 0;
        y++;
      }
      setViewMonth(m);
      setViewYear(y);
      onMonthChange?.(y, m);
    },
    [viewMonth, viewYear, onMonthChange],
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimeout.current) clearTimeout(toastTimeout.current);
    toastTimeout.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const handleDayClick = useCallback(
    (iso: string) => {
      if (iso < today) return;

      const dayInfo = availability[iso];
      if (dayInfo && !dayInfo.available) {
        if (dayInfo.isHold) {
          setShowNotify(true);
        }
        return;
      }

      onDateClick?.(iso);

      if (phase === 'start') {
        onStartDateChange(iso);
        onEndDateChange('');
        setPhase('end');
        onRangeChange?.({start: iso, end: ''});
      } else {
        if (iso < startDate) {
          onStartDateChange(iso);
          onEndDateChange('');
          setPhase('end');
          onRangeChange?.({start: iso, end: ''});
          return;
        }

        // Check that entire range is available
        const rangeStart = new Date(`${startDate}T12:00:00Z`);
        const rangeEnd = new Date(`${iso}T12:00:00Z`);
        let d = new Date(rangeStart);
        while (d <= rangeEnd) {
          const dIso = d.toISOString().split('T')[0]!;
          const info = availability[dIso];
          if (info && !info.available) {
            showToast(tr.booking.dateUnavailableReset);
            onStartDateChange('');
            onEndDateChange('');
            setPhase('start');
            onRangeChange?.({start: '', end: ''});
            return;
          }
          d.setUTCDate(d.getUTCDate() + 1);
        }

        onEndDateChange(iso);
        setPhase('start');
        onRangeChange?.({start: startDate, end: iso});
      }
    },
    [
      phase,
      startDate,
      today,
      availability,
      onStartDateChange,
      onEndDateChange,
      onRangeChange,
      onDateClick,
      showToast,
      tr.booking.dateUnavailableReset,
    ],
  );

  const getDayClasses = useCallback(
    (iso: string): string => {
      const classes: string[] = ['cm-calendar-day'];

      if (iso === today) classes.push('cm-calendar-day--today');
      if (iso < today) {
        classes.push('cm-calendar-day--past');
        return classes.join(' ');
      }

      const dayInfo = availability[iso];
      if (dayInfo && !dayInfo.available) {
        if (dayInfo.isHold) {
          classes.push('cm-calendar-day--held');
        } else {
          classes.push('cm-calendar-day--unavailable');
        }
        return classes.join(' ');
      }

      if (iso === startDate) {
        classes.push('cm-calendar-day--selected-start');
      } else if (iso === endDate) {
        classes.push('cm-calendar-day--selected-end');
      } else if (startDate && endDate && iso > startDate && iso < endDate) {
        classes.push('cm-calendar-day--in-range');
      } else if (
        phase === 'end' &&
        startDate &&
        !endDate &&
        hoveredDate &&
        iso > startDate &&
        iso <= hoveredDate
      ) {
        classes.push('cm-calendar-day--in-range');
      }

      return classes.join(' ');
    },
    [today, availability, startDate, endDate, phase, hoveredDate],
  );

  const handleNotifySubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!notifyEmail.trim() || !startDate) return;
      onNotifyRequest?.(notifyEmail.trim(), startDate, endDate || startDate);
    },
    [notifyEmail, startDate, endDate, onNotifyRequest],
  );

  // Cleanup toast on unmount
  useEffect(() => {
    return () => {
      if (toastTimeout.current) clearTimeout(toastTimeout.current);
    };
  }, []);

  const hintText =
    phase === 'start'
      ? tr.booking.selectStartDate
      : tr.booking.selectEndDate;

  return (
    <div className="cm-calendar-wrapper">
      {/* Navigation */}
      <div className="cm-calendar-nav">
        <button
          type="button"
          className="cm-calendar-nav__btn"
          onClick={() => navigateMonth(-1)}
          aria-label={tr.booking.calendarPrevMonth}
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M10 3L5 8l5 5" />
          </svg>
        </button>
        <span className="cm-calendar-nav__title">
          {formatMonthYear(viewYear, viewMonth, locale)}
        </span>
        <button
          type="button"
          className="cm-calendar-nav__btn"
          onClick={() => navigateMonth(1)}
          aria-label={tr.booking.calendarNextMonth}
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6 3l5 5-5 5" />
          </svg>
        </button>
      </div>

      {/* Weekday headers */}
      <div className="cm-calendar-weekdays">
        {wkNames.map((name, i) => (
          <span key={i} className="cm-calendar-weekday">
            {name}
          </span>
        ))}
      </div>

      {/* Day grid */}
      <div className="cm-calendar-grid" role="grid">
        {/* Empty cells for padding */}
        {Array.from({length: startDay}, (_, i) => (
          <span key={`empty-${i}`} className="cm-calendar-day cm-calendar-day--empty" />
        ))}

        {/* Actual days */}
        {Array.from({length: totalDays}, (_, i) => {
          const day = i + 1;
          const iso = dateIso(viewYear, viewMonth, day);
          const dayInfo = availability[iso];
          const isPast = iso < today;
          const isUnavailable = dayInfo ? !dayInfo.available : false;
          const isDisabled = isPast || (isUnavailable && !dayInfo?.isHold);

          return (
            <button
              key={day}
              type="button"
              className={getDayClasses(iso)}
              disabled={isDisabled}
              onClick={() => handleDayClick(iso)}
              onMouseEnter={() => {
                setHoveredDate(iso);
                if (dayInfo?.isHold && dayInfo.heldUntil) {
                  setTooltipDate(iso);
                }
              }}
              onMouseLeave={() => {
                setHoveredDate(null);
                setTooltipDate(null);
              }}
              aria-label={`${day}${dayInfo && !dayInfo.available ? ` — ${dayInfo.isHold ? tr.booking.calendarHeld : tr.booking.calendarUnavailable}` : ''}`}
            >
              {day}
              {tooltipDate === iso && dayInfo?.isHold && dayInfo.heldUntil ? (
                <span className="cm-calendar-tooltip">
                  {tr.booking.calendarHeldUntil.replace(
                    '{time}',
                    formatTimeRemaining(dayInfo.heldUntil),
                  )}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Selection hint */}
      <p className="cm-calendar-hint">{hintText}</p>

      {/* Toast */}
      {toast ? (
        <p className="cm-calendar-toast" role="alert">
          {toast}
        </p>
      ) : null}

      {/* Notify me */}
      {showNotify && onNotifyRequest ? (
        <div className="cm-calendar-notify">
          {notifySuccess ? (
            <p className="cm-calendar-notify__success">
              {tr.booking.notifySuccess}
            </p>
          ) : (
            <>
              <p className="cm-calendar-notify__prompt">
                {tr.booking.notifyPrompt}
              </p>
              <form className="cm-calendar-notify__form" onSubmit={handleNotifySubmit}>
                <input
                  type="email"
                  className="cm-calendar-notify__input"
                  placeholder={tr.booking.notifyPlaceholder}
                  value={notifyEmail}
                  onChange={(e) => setNotifyEmail(e.target.value)}
                  required
                />
                <button type="submit" className="cm-calendar-notify__btn">
                  {tr.booking.notifySubmit}
                </button>
              </form>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
