import {useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {CartForm, type OptimisticCartLineInput} from '@shopify/hydrogen';
import {useLocale} from '~/providers/LocaleProvider';
import {
  calculateRentalTotal,
  formatGel,
  getDefaultDateRange,
  isDateRangeValid,
} from '~/lib/trailrent/pricing';
import {
  IconCart,
  IconShield,
} from '~/components/trailrent/Icons';
import {RentalDateRangePicker} from '~/components/trailrent/RentalDateRangePicker';
import {
  TBILISI_METRO_STATIONS,
  type DeliveryOption,
} from '~/components/trailrent/DeliverySelector';
import {getCartActionErrorMessage} from '~/lib/trailrent/cart-display';
import {HoldCountdown} from '~/components/trailrent/HoldCountdown';

export type FulfillmentMode = 'rent' | 'purchase';

export type RentToOwnOffer = {
  eligible: boolean;
  rentalCredit: number;
  buyNowPrice: number;
};

export type RentalProductFormProps = {
  rentVariantId: string;
  rentVariantAvailable?: boolean;
  rentSellableQuantity?: number;
  buyVariantId?: string;
  buyAvailable: boolean;
  buyCheckoutReady?: boolean;
  productTitle: string;
  dailyRate: number;
  compareAtDailyRate?: number;
  purchasePrice: number;
  rentToOwnOffer?: RentToOwnOffer;
  isTrustedTier?: boolean;
  onSuccess?: () => void;
  onModeChange?: (mode: FulfillmentMode) => void;
  compact?: boolean;
  layout?: 'stacked' | 'wide';
  headerActions?: ReactNode;
  priceSlot?: ReactNode;
  packageBooking?: boolean;
  includedSlot?: ReactNode;
  depositAmount?: number;
  /** Shopify product GID for availability checks */
  productGid?: string;
};

export function buildRentalLineAttributes(options: {
  mode: FulfillmentMode;
  startDate: string;
  endDate: string;
  deliveryOption: DeliveryOption;
  metroId: string;
  deliveryAddress: string;
  deliveryFee: number;
  rentalCredit?: number;
  rentalDays?: number;
  quotedPurchasePrice?: number;
  quotedDailyRate?: number;
  quotedCompareAtDaily?: number;
  depositAmount?: number;
  holdSessionToken?: string;
  holdUntil?: string;
  holdBookingId?: string;
}): Array<{key: string; value: string}> {
  const {
    mode,
    startDate,
    endDate,
    deliveryOption,
    metroId,
    deliveryAddress,
    deliveryFee,
    rentalCredit,
    rentalDays,
    quotedPurchasePrice,
    quotedDailyRate,
    quotedCompareAtDaily,
    depositAmount,
    holdSessionToken,
    holdUntil,
    holdBookingId,
  } = options;
  const isPurchase = mode === 'purchase';

  const attributes: Array<{key: string; value: string}> = [
    {key: 'fulfillment_mode', value: mode},
    {key: 'delivery_method', value: deliveryOption},
    {key: 'delivery_fee', value: String(deliveryFee)},
    {key: 'rent_to_own', value: isPurchase && rentalCredit ? 'true' : 'false'},
  ];

  if (deliveryOption === 'metro') {
    attributes.push({key: 'metro_station', value: metroId});
  } else if (deliveryAddress.trim()) {
    attributes.push({key: 'delivery_address', value: deliveryAddress.trim()});
  }

  if (isPurchase) {
    if (rentalCredit != null && rentalCredit > 0) {
      attributes.push({
        key: 'rental_credit_applied',
        value: String(rentalCredit),
      });
    }
    if (quotedPurchasePrice != null && quotedPurchasePrice > 0) {
      attributes.push({
        key: 'quoted_purchase_price',
        value: String(quotedPurchasePrice),
      });
    }
  } else {
    attributes.push(
      {key: 'rental_start', value: startDate},
      {key: 'rental_end', value: endDate},
      {key: 'rental_days', value: String(rentalDays ?? 1)},
    );
    if (quotedDailyRate != null && quotedDailyRate > 0) {
      attributes.push({
        key: 'quoted_daily_rate',
        value: String(quotedDailyRate),
      });
    }
    if (
      quotedCompareAtDaily != null &&
      quotedCompareAtDaily > 0 &&
      quotedDailyRate != null &&
      quotedCompareAtDaily > quotedDailyRate
    ) {
      attributes.push({
        key: 'quoted_compare_at_daily',
        value: String(quotedCompareAtDaily),
      });
    }
    if (depositAmount != null && depositAmount > 0) {
      attributes.push({
        key: 'deposit_amount',
        value: String(depositAmount),
      });
    }
    if (holdSessionToken) {
      attributes.push({key: '_hold_session_token', value: holdSessionToken});
    }
    if (holdUntil) {
      attributes.push({key: '_hold_until', value: holdUntil});
    }
    if (holdBookingId) {
      attributes.push({key: '_hold_booking_id', value: holdBookingId});
    }
  }

  return attributes;
}

export function RentalProductForm({
  rentVariantId,
  rentVariantAvailable = true,
  rentSellableQuantity,
  buyVariantId,
  buyAvailable,
  buyCheckoutReady = false,
  productTitle,
  dailyRate,
  compareAtDailyRate,
  purchasePrice,
  rentToOwnOffer,
  isTrustedTier = false,
  onSuccess,
  onModeChange,
  compact = false,
  layout = 'stacked',
  headerActions,
  priceSlot,
  packageBooking = false,
  includedSlot,
  depositAmount = 0,
  productGid,
}: RentalProductFormProps) {
  const {translations: tr} = useLocale();
  const defaults = getDefaultDateRange();

  const [startDate, setStartDate] = useState(defaults.start);
  const [endDate, setEndDate] = useState(defaults.end);
  const [mode, setMode] = useState<FulfillmentMode>('rent');

  // Hold state — session token is fetched from server with HMAC signature
  const [sessionToken, setSessionToken] = useState('');
  const [sessionSignature, setSessionSignature] = useState('');
  const [holdState, setHoldState] = useState<{
    active: boolean;
    heldUntil: string | null;
    bookingId: string | null;
    error: string | null;
    creating: boolean;
  }>({active: false, heldUntil: null, bookingId: null, error: null, creating: false});

  // Fetch signed session token from server on mount
  useEffect(() => {
    if (sessionToken) return;
    let cancelled = false;
    fetch('/api/rental/session')
      .then((r) => r.json() as Promise<{token: string; signature: string}>)
      .then((data) => {
        if (!cancelled) {
          setSessionToken(data.token);
          setSessionSignature(data.signature);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [sessionToken]);

  // Notify state
  const [notifySuccess, setNotifySuccess] = useState(false);

  const showBuyToggle = buyAvailable && purchasePrice > 0;
  const isRentMode = mode === 'rent';
  const deliveryOption: DeliveryOption = 'metro';
  const metroId = TBILISI_METRO_STATIONS[0]?.id ?? 'rustaveli';
  const deliveryFee = 0;
  const hasRentToOwnCredit =
    rentToOwnOffer?.eligible === true &&
    (rentToOwnOffer.rentalCredit ?? 0) > 0;

  useEffect(() => {
    onModeChange?.(mode);
  }, [mode, onModeChange]);

  const datesValid = isDateRangeValid(startDate, endDate);

  const rentalPricing = useMemo(
    () => calculateRentalTotal(dailyRate, startDate, endDate),
    [dailyRate, startDate, endDate],
  );

  const activeVariantId = isRentMode ? rentVariantId : (buyVariantId ?? rentVariantId);
  const cartQuantity = isRentMode ? rentalPricing.days : 1;
  // Shopify quantityAvailable is physical units (typically 1). Cart quantity equals
  // rental days for price multiplication, so only block when stock is zero — date
  // conflicts are enforced by the hold API at add-to-cart time.
  const rentOutOfStock =
    isRentMode &&
    rentSellableQuantity != null &&
    rentSellableQuantity <= 0;

  const buyDisplayTotal = hasRentToOwnCredit
    ? rentToOwnOffer!.buyNowPrice
    : purchasePrice;

  const cartLines: OptimisticCartLineInput[] = useMemo(
    () => [
      {
        merchandiseId: activeVariantId,
        quantity: cartQuantity,
        attributes: buildRentalLineAttributes({
          mode,
          startDate,
          endDate,
          deliveryOption,
          metroId,
          deliveryAddress: '',
          deliveryFee,
          rentalCredit: hasRentToOwnCredit ? rentToOwnOffer?.rentalCredit : undefined,
          rentalDays: rentalPricing.days,
          quotedPurchasePrice:
            !isRentMode && !buyVariantId ? purchasePrice : undefined,
          quotedDailyRate: isRentMode ? dailyRate : undefined,
          quotedCompareAtDaily:
            isRentMode &&
            compareAtDailyRate != null &&
            compareAtDailyRate > dailyRate
              ? compareAtDailyRate
              : undefined,
          depositAmount: isRentMode ? depositAmount : undefined,
          holdSessionToken: holdState.active ? sessionToken : undefined,
          holdUntil: holdState.heldUntil ?? undefined,
          holdBookingId: holdState.bookingId ?? undefined,
        }),
      },
    ],
    [
      activeVariantId,
      buyVariantId,
      cartQuantity,
      mode,
      startDate,
      endDate,
      deliveryOption,
      metroId,
      deliveryFee,
      hasRentToOwnCredit,
      isRentMode,
      rentToOwnOffer?.rentalCredit,
      rentalPricing.days,
      dailyRate,
      compareAtDailyRate,
      purchasePrice,
      depositAmount,
      holdState.active,
      holdState.heldUntil,
      holdState.bookingId,
      sessionToken,
    ],
  );

  const canSubmit = isRentMode
    ? rentVariantAvailable && !rentOutOfStock && datesValid
    : showBuyToggle && purchasePrice > 0;

  const displayTotal = isRentMode
    ? rentalPricing.total + deliveryFee
    : buyDisplayTotal;

  const setFulfillmentMode = (next: FulfillmentMode) => {
    setMode(next);
  };

  // Create hold before adding to cart
  const createHold = useCallback(async () => {
    if (!productGid || !isRentMode || !datesValid) return true;

    setHoldState((prev) => ({...prev, creating: true, error: null}));

    try {
      const res = await fetch('/api/rental/hold', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          product_id: productGid,
          variant_id: rentVariantId,
          start_date: startDate,
          end_date: endDate,
          session_token: sessionToken,
          session_signature: sessionSignature,
        }),
      });

      const data = (await res.json()) as {
        success?: boolean;
        held_until?: string;
        booking_id?: string;
        error?: string;
      };

      if (!res.ok || !data.success) {
        if (data.error === 'holds_not_configured') {
          setHoldState({
            active: false,
            heldUntil: null,
            bookingId: null,
            error: null,
            creating: false,
          });
          return true;
        }

        const heldUntilMsg = data.held_until
          ? ` ${tr.booking.calendarSuggestWait.replace('{time}', formatTimeRemaining(data.held_until))}`
          : '';
        setHoldState({
          active: false,
          heldUntil: null,
          bookingId: null,
          error: `${tr.booking.calendarUnavailable}${heldUntilMsg}`,
          creating: false,
        });
        return false;
      }

      setHoldState({
        active: true,
        heldUntil: data.held_until ?? null,
        bookingId: data.booking_id ?? null,
        error: null,
        creating: false,
      });
      return true;
    } catch {
      setHoldState((prev) => ({
        ...prev,
        creating: false,
        error: 'Hold creation failed',
      }));
      return false;
    }
  }, [productGid, isRentMode, datesValid, rentVariantId, startDate, endDate, sessionToken, sessionSignature, tr.booking]);

  const releaseHold = useCallback(async () => {
    if (!holdState.active) return;
    try {
      await fetch('/api/rental/release', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          session_token: sessionToken,
          session_signature: sessionSignature,
          product_id: productGid,
        }),
      });
    } catch {
      // Best effort
    }
    setHoldState({active: false, heldUntil: null, bookingId: null, error: null, creating: false});
  }, [holdState.active, sessionToken, sessionSignature, productGid]);

  const handleNotifyRequest = useCallback(
    async (email: string, start: string, end: string) => {
      if (!productGid) return;
      try {
        await fetch('/api/rental/notify', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            product_id: productGid,
            start_date: start,
            end_date: end,
            email,
          }),
        });
        setNotifySuccess(true);
      } catch {
        // Silent fail
      }
    },
    [productGid],
  );

  const usePackageRentLayout = packageBooking && isRentMode;

  const renderCartActions = (fetcher: {state: string; data?: unknown}) => {
    const addError = getCartActionErrorMessage(fetcher.data);
    const submitLabel =
      !rentVariantAvailable && isRentMode
        ? tr.booking.unavailable
        : canSubmit
          ? isRentMode
            ? tr.booking.addToCart
            : `${tr.booking.addToCartBuy} · ${formatGel(purchasePrice)}`
          : tr.booking.unavailable;

    return (
      <div
        className={`cm-rental-form-actions${usePackageRentLayout ? ' cm-rental-form-actions--package' : ''}`}
      >
        <CartHoldWatcher
          fetcher={fetcher}
          holdActive={holdState.active}
          onCartFailure={releaseHold}
          onCartSuccess={onSuccess}
        />
        {!rentVariantAvailable && isRentMode ? (
          <p className="cm-rental-status cm-rental-status--error">
            {tr.booking.rentUnavailable}
          </p>
        ) : null}
        {rentOutOfStock ? (
          <p className="cm-rental-status cm-rental-status--error">
            {tr.booking.rentUnavailable}
          </p>
        ) : null}
        {addError ? (
          <p className="cm-rental-status cm-rental-status--error" role="alert">
            {addError}
          </p>
        ) : null}
        {holdState.error ? (
          <p className="cm-rental-status cm-rental-status--error" role="alert">
            {holdState.error}
          </p>
        ) : null}

        {holdState.active && holdState.heldUntil ? (
          <HoldCountdown
            heldUntil={holdState.heldUntil}
            onExpire={releaseHold}
          />
        ) : null}

        <button
          type="submit"
          disabled={!canSubmit || fetcher.state !== 'idle' || holdState.creating}
            onClick={async (e) => {
            if (!canSubmit || fetcher.state !== 'idle') return;

            // Create a hold only at add-to-cart time (never on date selection)
            if (productGid && isRentMode && !holdState.active) {
              e.preventDefault();
              const success = await createHold();
              if (success) {
                const form = (e.target as HTMLButtonElement).closest('form');
                form?.requestSubmit();
              }
            }
          }}
          className="tr-btn-primary cm-rental-submit cm-rental-submit--package disabled:cursor-not-allowed disabled:opacity-50"
        >
          <IconCart size={16} />
          {holdState.creating ? '...' : submitLabel}
        </button>
      </div>
    );
  };

  const datePickerProps = {
    startDate,
    endDate,
    onStartDateChange: (v: string) => {
      setStartDate(v);
      // Reset hold when dates change
      if (holdState.active) releaseHold();
    },
    onEndDateChange: (v: string) => {
      setEndDate(v);
      if (holdState.active) releaseHold();
    },
    productId: productGid,
    sessionToken,
    onNotifyRequest: handleNotifyRequest,
    notifySuccess,
  };

  return (
    <div
      className={`cm-rental-form${compact ? ' cm-rental-form--compact' : ''}${layout === 'wide' ? ' cm-rental-form--wide' : ''}${packageBooking ? ' cm-rental-form--package' : ''}`}
    >
      <header className="cm-rental-form-header">
        <div className="cm-rental-form-header__lead">
          {!packageBooking ? (
            <p className="cm-rental-form-eyebrow">{tr.booking.title}</p>
          ) : null}
          {priceSlot ? (
            <div className="cm-rental-form-price">{priceSlot}</div>
          ) : null}
        </div>
        {headerActions ? (
          <div className="cm-rental-form-header__actions">{headerActions}</div>
        ) : null}
        {!compact ? (
          <h2 className="cm-rental-form-title">{productTitle}</h2>
        ) : null}
      </header>

      {showBuyToggle ? (
        <div
          className="cm-rental-mode-toggle"
          role="group"
          aria-label={`${tr.booking.modeRent} / ${tr.booking.modeBuy}`}
        >
          <button
            type="button"
            onClick={() => setFulfillmentMode('rent')}
            className={`cm-rental-mode-btn ${isRentMode ? 'cm-rental-mode-btn--active' : ''}`}
          >
            {tr.booking.modeRent}
          </button>
          <button
            type="button"
            onClick={() => setFulfillmentMode('purchase')}
            className={`cm-rental-mode-btn ${!isRentMode ? 'cm-rental-mode-btn--buy' : ''}`}
          >
            {tr.booking.modeBuy}
          </button>
        </div>
      ) : null}

      <div className="cm-rental-form-body">
        {!usePackageRentLayout ? (
          <div className="cm-rental-form-fields">
            <div className="cm-rental-mode-slot">
              <div
                className={`cm-rental-mode-panel${isRentMode ? ' cm-rental-mode-panel--active' : ''}`}
                aria-hidden={!isRentMode}
              >
                <div className="cm-rental-field cm-rental-field--mode">
                  <RentalDateRangePicker {...datePickerProps} />
                </div>
              </div>
              <div
                className={`cm-rental-mode-panel${!isRentMode ? ' cm-rental-mode-panel--active' : ''}`}
                aria-hidden={isRentMode}
              >
                <div className="cm-rental-rto-banner cm-rental-field--mode">
                  <p className="text-sm font-semibold text-pine">
                    {tr.booking.buyOutright}{' '}
                    <span className="text-lg tabular-nums">{formatGel(buyDisplayTotal)}</span>
                  </p>
                  {hasRentToOwnCredit ? (
                    <>
                      <p className="mt-1 text-sm text-muted">
                        {tr.booking.rentalCredit}: −
                        {formatGel(rentToOwnOffer!.rentalCredit)} ·{' '}
                        {tr.booking.buyNowDiscount}
                      </p>
                      <p className="mt-2 text-xs leading-relaxed text-muted">
                        {tr.booking.rtoCheckoutNote}
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 text-sm text-muted">{tr.booking.buyIncludesPickup}</p>
                  )}
                  {!buyCheckoutReady && purchasePrice > 0 ? (
                    <p className="mt-2 text-xs leading-relaxed text-amber-800">
                      {tr.booking.buyVariantSetupHint}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {usePackageRentLayout ? (
          <CartForm
            route="/cart"
            inputs={{lines: cartLines}}
            action={CartForm.ACTIONS.LinesAdd}
          >
            {(fetcher) => (
              <div className="cm-package-booking-panel">
                <div className="cm-package-booking-panel__main">
                  <div className="cm-package-booking-panel__dates">
                    <RentalDateRangePicker
                      layout="package"
                      totalAmount={formatGel(displayTotal)}
                      {...datePickerProps}
                    />
                  </div>
                  {includedSlot ? (
                    <div className="cm-package-booking-panel__included">
                      {includedSlot}
                    </div>
                  ) : null}
                </div>
                <div className="cm-package-booking-panel__footer">
                  {renderCartActions(fetcher)}
                </div>
              </div>
            )}
          </CartForm>
        ) : (
          <div className="cm-rental-form-checkout">
            <div className="cm-rental-summary">
              <div className="cm-rental-summary-rows">
                {isRentMode ? (
                  <>
                    <div className="cm-rental-summary-row">
                      <span>{tr.booking.dailyRate}</span>
                      <span className="cm-rental-summary-amount">{formatGel(dailyRate)}</span>
                    </div>
                    <div className="cm-rental-summary-row">
                      <span>
                        {rentalPricing.days} {tr.booking.days}
                      </span>
                      <span className="cm-rental-summary-amount">
                        {formatGel(rentalPricing.subtotal)}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="cm-rental-summary-row">
                    <span>{tr.booking.purchasePrice}</span>
                    <span className="cm-rental-summary-amount">{formatGel(purchasePrice)}</span>
                  </div>
                )}
              </div>
              {hasRentToOwnCredit && !isRentMode ? (
                <div className="cm-rental-summary-row text-moss">
                  <span>{tr.booking.rentalCredit}</span>
                  <span className="cm-rental-summary-amount">
                    −{formatGel(rentToOwnOffer!.rentalCredit)}
                  </span>
                </div>
              ) : null}
              <div className="cm-rental-summary-total">
                <span>{tr.booking.total}</span>
                <span className="cm-rental-summary-total-amount">{formatGel(displayTotal)}</span>
              </div>
            </div>

            {!isTrustedTier ? (
              <p className="cm-rental-notice">
                <IconShield size={14} className="shrink-0 text-moss" />
                <span>{tr.booking.idNotice}</span>
              </p>
            ) : null}

            <CartForm
              route="/cart"
              inputs={{lines: cartLines}}
              action={CartForm.ACTIONS.LinesAdd}
            >
              {(fetcher) => renderCartActions(fetcher)}
            </CartForm>
          </div>
        )}
      </div>
    </div>
  );
}

function CartHoldWatcher({
  fetcher,
  holdActive,
  onCartFailure,
  onCartSuccess,
}: {
  fetcher: {state: string; data?: unknown};
  holdActive: boolean;
  onCartFailure: () => void;
  onCartSuccess?: () => void;
}) {
  const lastHandled = useRef<unknown>(undefined);

  useEffect(() => {
    if (fetcher.state !== 'idle' || fetcher.data === lastHandled.current) return;
    lastHandled.current = fetcher.data;

    const addError = getCartActionErrorMessage(fetcher.data);
    if (addError) {
      if (holdActive) onCartFailure();
      return;
    }

    if (fetcher.data && holdActive) {
      onCartSuccess?.();
    }
  }, [fetcher.state, fetcher.data, holdActive, onCartFailure, onCartSuccess]);

  return null;
}

function formatTimeRemaining(isoTimestamp: string): string {
  const diff = new Date(isoTimestamp).getTime() - Date.now();
  if (diff <= 0) return '0:00';
  const minutes = Math.floor(diff / 60_000);
  const seconds = Math.floor((diff % 60_000) / 1000);
  return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
}
