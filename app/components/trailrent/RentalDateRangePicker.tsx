import {useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {useLocale} from '~/providers/LocaleProvider';
import {IconCalendar} from '~/components/trailrent/Icons';
import {
  countRentalDays,
  formatRentalDate,
  formatRentalDateCompact,
  getMinRentalDate,
  getRentalDateRange,
  isDateRangeValid,
  toIsoDateString,
} from '~/lib/trailrent/pricing';
import {RentalCalendar, type CalendarAvailabilityMap} from '~/components/trailrent/RentalCalendar';
import {
  buildOpenAvailabilityRange,
  type DayAvailability,
} from '~/lib/trailrent/availability';

const PRESETS = [
  {key: '2' as const, days: 2},
  {key: '3' as const, days: 3},
  {key: '7' as const, days: 7},
];

const CALENDAR_RANGE_DAYS = 90;

type RentalDateRangePickerProps = {
  startDate: string;
  endDate: string;
  onStartDateChange: (value: string) => void;
  onEndDateChange: (value: string) => void;
  onRangeChange?: (range: {start: string; end: string}) => void;
  layout?: 'default' | 'package';
  totalAmount?: string;
  submitSlot?: ReactNode;
  /** Shopify product GID for availability checks */
  productId?: string;
  /** Session token to exclude own holds from availability */
  sessionToken?: string;
  /** Callback when a date is clicked to trigger availability re-check */
  onDateClick?: (date: string) => void;
  /** Notify me callback */
  onNotifyRequest?: (email: string, start: string, end: string) => void;
  notifySuccess?: boolean;
};

export function RentalDateRangePicker({
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  onRangeChange,
  layout = 'default',
  totalAmount,
  submitSlot,
  productId,
  sessionToken,
  onDateClick,
  onNotifyRequest,
  notifySuccess = false,
}: RentalDateRangePickerProps) {
  const {translations: tr, locale} = useLocale();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [availability, setAvailability] = useState<CalendarAvailabilityMap>({});
  const [loading, setLoading] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const minDate = getMinRentalDate();

  const days = countRentalDays(startDate, endDate);
  const valid = isDateRangeValid(startDate, endDate);

  const presetLabels = useMemo(
    () => ({
      '2': tr.booking.preset2Days,
      '3': tr.booking.preset3Days,
      '7': tr.booking.presetWeek,
    }),
    [tr.booking.preset2Days, tr.booking.preset3Days, tr.booking.presetWeek],
  );

  // Fetch availability when calendar opens or month changes
  const fetchAvailability = useCallback(
    async (year?: number, month?: number) => {
      if (!productId) return;

      const start =
        year != null && month != null
          ? `${year}-${month + 1 < 10 ? '0' : ''}${month + 1}-01`
          : minDate;

      const endDate = new Date(`${start}T12:00:00Z`);
      endDate.setUTCDate(endDate.getUTCDate() + CALENDAR_RANGE_DAYS);
      const end = toIsoDateString(endDate);

      setLoading(true);
      try {
        const params = new URLSearchParams({
          product_id: productId,
          start,
          end,
        });
        if (sessionToken) params.set('session', sessionToken);

        const res = await fetch(`/api/rental/availability?${params}`);
        const openDays = buildOpenAvailabilityRange(start, end);
        const openMap: CalendarAvailabilityMap = {};
        for (const d of openDays) {
          openMap[d.date] = d;
        }

        if (!res.ok) {
          setAvailability((prev) => ({...prev, ...openMap}));
          return;
        }

        const data = (await res.json()) as {days?: DayAvailability[]};
        const map: CalendarAvailabilityMap = {...openMap};
        for (const d of data.days ?? []) {
          map[d.date] = d;
        }
        setAvailability((prev) => ({...prev, ...map}));
      } catch {
        const openDays = buildOpenAvailabilityRange(start, end);
        const map: CalendarAvailabilityMap = {};
        for (const d of openDays) {
          map[d.date] = d;
        }
        setAvailability((prev) => ({...prev, ...map}));
      } finally {
        setLoading(false);
      }
    },
    [productId, sessionToken, minDate],
  );

  useEffect(() => {
    if (calendarOpen && productId) {
      fetchAvailability();
    }
  }, [calendarOpen, productId, fetchAvailability]);

  // Close calendar on outside click
  useEffect(() => {
    if (!calendarOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(e.target as Node)
      ) {
        setCalendarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [calendarOpen]);

  const handleDateClick = useCallback(
    (date: string) => {
      onDateClick?.(date);

      // Re-fetch availability after each click to catch race conditions
      if (productId) {
        const d = new Date(`${date}T12:00:00Z`);
        fetchAvailability(d.getUTCFullYear(), d.getUTCMonth());
      }
    },
    [onDateClick, productId, fetchAvailability],
  );

  const handleRangeChange = useCallback(
    (range: {start: string; end: string}) => {
      onRangeChange?.(range);
      // Close calendar when range is complete
      if (range.start && range.end) {
        setTimeout(() => setCalendarOpen(false), 200);
      }
    },
    [onRangeChange],
  );

  const applyPreset = (rentalDays: number) => {
    const range = getRentalDateRange(rentalDays);
    onStartDateChange(range.start);
    onEndDateChange(range.end);
    onRangeChange?.(range);
  };

  const fieldDisplayDate =
    layout === 'package'
      ? (date: string) => formatRentalDateCompact(date, locale)
      : (date: string) => formatRentalDate(date, locale);

  const pickerBody = (
    <>
      <div
        className="cm-date-range-presets"
        role="group"
        aria-label={tr.booking.dates}
      >
        {PRESETS.map((preset) => (
          <button
            key={preset.key}
            type="button"
            className={`cm-date-range-preset${days === preset.days ? ' cm-date-range-preset--active' : ''}`}
            onClick={() => applyPreset(preset.days)}
            aria-pressed={days === preset.days}
          >
            {presetLabels[preset.key]}
          </button>
        ))}
      </div>

      <div className="cm-date-range-fields cm-date-range-fields--calendar" ref={wrapperRef}>
        <div className="cm-date-range-field">
          <button
            type="button"
            className="cm-date-range-field-trigger"
            onClick={() => setCalendarOpen(!calendarOpen)}
            aria-haspopup="dialog"
            aria-expanded={calendarOpen}
          >
            <span className="cm-date-range-field-label">{tr.booking.startDate}</span>
            <span className="cm-date-range-field-value">
              {startDate ? fieldDisplayDate(startDate) : '—'}
            </span>
            <span className="cm-date-range-field-hint">{tr.booking.tapToChange}</span>
          </button>
        </div>
        <span className="cm-date-range-fields-divider" aria-hidden />
        <div className="cm-date-range-field">
          <button
            type="button"
            className="cm-date-range-field-trigger"
            onClick={() => setCalendarOpen(!calendarOpen)}
            aria-haspopup="dialog"
            aria-expanded={calendarOpen}
          >
            <span className="cm-date-range-field-label">{tr.booking.endDate}</span>
            <span className="cm-date-range-field-value">
              {endDate ? fieldDisplayDate(endDate) : '—'}
            </span>
            <span className="cm-date-range-field-hint">{tr.booking.tapToChange}</span>
          </button>
        </div>

        {calendarOpen ? (
          <div className="cm-calendar-dropdown">
            <RentalCalendar
              startDate={startDate}
              endDate={endDate}
              onStartDateChange={onStartDateChange}
              onEndDateChange={onEndDateChange}
              onRangeChange={handleRangeChange}
              availability={availability}
              onMonthChange={(y, m) => fetchAvailability(y, m)}
              onDateClick={handleDateClick}
              onNotifyRequest={onNotifyRequest}
              notifySuccess={notifySuccess}
            />
          </div>
        ) : null}
      </div>

      {!valid && startDate && endDate ? (
        <p className="cm-date-range-error" role="alert">
          {tr.booking.invalidRange}
        </p>
      ) : null}
    </>
  );

  const dateHeader =
    layout === 'package' ? (
      <div className="cm-date-range-header cm-date-range-header--package">
        <div className="cm-date-range-header__main">
          <p className="cm-date-range-label">{tr.booking.dates}</p>
          <p className="cm-date-range-summary cm-date-range-summary--compact">
            <span className="cm-date-range-summary__date">
              {startDate ? formatRentalDateCompact(startDate, locale) : '—'}
            </span>
            <span className="cm-date-range-arrow" aria-hidden />
            <span className="cm-date-range-summary__date">
              {endDate ? formatRentalDateCompact(endDate, locale) : '—'}
            </span>
          </p>
        </div>
        <div className="cm-date-range-header__aside">
          <span className="cm-date-range-badge">
            {startDate && endDate ? `${days} ${tr.booking.days}` : '—'}
          </span>
          {totalAmount ? (
            <span className="cm-date-range-total">{totalAmount}</span>
          ) : null}
        </div>
      </div>
    ) : (
      <div className="cm-date-range-header">
        <span className="cm-date-range-icon" aria-hidden>
          <IconCalendar size={18} />
        </span>
        <div className="cm-date-range-header__main">
          <p className="cm-date-range-label">{tr.booking.dates}</p>
          <p className="cm-date-range-summary">
            <span className="cm-date-range-summary__date">
              {startDate ? formatRentalDate(startDate, locale) : '—'}
            </span>
            <span className="cm-date-range-arrow" aria-hidden />
            <span className="cm-date-range-summary__date">
              {endDate ? formatRentalDate(endDate, locale) : '—'}
            </span>
          </p>
        </div>
        {totalAmount ? (
          <div className="cm-date-range-header__aside">
            <span className="cm-date-range-total">{totalAmount}</span>
          </div>
        ) : (
          startDate && endDate ? (
            <span className="cm-date-range-badge">
              {days} {tr.booking.days}
            </span>
          ) : null
        )}
      </div>
    );

  if (layout === 'package') {
    return (
      <div className="cm-date-range cm-date-range--package">
        <div className="cm-date-range-package-shell">
          {dateHeader}
          {pickerBody}
        </div>
        {submitSlot ? (
          <div className="cm-package-submit-row">{submitSlot}</div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="cm-date-range">
      {dateHeader}
      {pickerBody}
    </div>
  );
}
