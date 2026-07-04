import {useCallback, useEffect, useRef, useState} from 'react';
import {useLocale} from '~/providers/LocaleProvider';

const HOLD_TOTAL_MS = 10 * 60 * 1000;

type HoldCountdownProps = {
  heldUntil: string;
  onExpire?: () => void;
};

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function HoldCountdown({heldUntil, onExpire}: HoldCountdownProps) {
  const {translations: tr} = useLocale();
  const [remaining, setRemaining] = useState(() =>
    Math.max(0, new Date(heldUntil).getTime() - Date.now()),
  );
  const expiredRef = useRef(false);
  const intervalRef = useRef<ReturnType<typeof setInterval>>();

  const tick = useCallback(() => {
    const diff = Math.max(0, new Date(heldUntil).getTime() - Date.now());
    setRemaining(diff);
    if (diff <= 0 && !expiredRef.current) {
      expiredRef.current = true;
      onExpire?.();
    }
  }, [heldUntil, onExpire]);

  useEffect(() => {
    tick();
    intervalRef.current = setInterval(tick, 1000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [tick]);

  const expired = remaining <= 0;
  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);
  const timeStr = `${minutes}:${pad(seconds)}`;
  const progress = Math.min(1, remaining / HOLD_TOTAL_MS);

  return (
    <div
      className={`cm-hold-countdown${expired ? ' cm-hold-countdown--expired' : ''}`}
      role="timer"
      aria-live="polite"
    >
      <span className="cm-hold-countdown__label">
        {expired ? tr.booking.holdExpired : tr.booking.holdActive}
      </span>
      {!expired ? (
        <>
          <span className="cm-hold-countdown__time">
            {tr.booking.holdRemaining.replace('{time}', timeStr)}
          </span>
          <span className="cm-hold-countdown__bar">
            <span
              className="cm-hold-countdown__bar-fill"
              style={{width: `${progress * 100}%`}}
            />
          </span>
        </>
      ) : null}
    </div>
  );
}
