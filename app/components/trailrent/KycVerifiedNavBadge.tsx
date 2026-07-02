import {Suspense} from 'react';
import {Await, NavLink} from 'react-router';
import {IconShield} from '~/components/trailrent/Icons';
import {useLocale} from '~/providers/LocaleProvider';

type KycVerifiedNavBadgeProps = {
  kycVerified: Promise<boolean>;
  compact?: boolean;
};

export function KycVerifiedNavBadge({
  kycVerified,
  compact = false,
}: KycVerifiedNavBadgeProps) {
  const {translations: tr} = useLocale();

  return (
    <Suspense fallback={null}>
      <Await resolve={kycVerified}>
        {(verified) =>
          verified ? (
            <NavLink
              to="/account"
              prefetch="intent"
              className={`cm-kyc-nav-badge${compact ? ' cm-kyc-nav-badge--compact' : ''}`}
              aria-label={tr.nav.kycVerifiedHint}
            >
              <span className="cm-kyc-nav-badge__icon" aria-hidden>
                <IconShield size={compact ? 14 : 15} />
              </span>
              <span className="cm-kyc-nav-badge__label">{tr.nav.kycVerified}</span>
            </NavLink>
          ) : null
        }
      </Await>
    </Suspense>
  );
}

/** Static badge for mobile menu drawer. */
export function KycVerifiedMenuBadge() {
  const {translations: tr} = useLocale();

  return (
    <div className="cm-kyc-nav-badge cm-kyc-nav-badge--menu">
      <span className="cm-kyc-nav-badge__icon" aria-hidden>
        <IconShield size={14} />
      </span>
      <span className="cm-kyc-nav-badge__label">{tr.nav.kycVerified}</span>
      <span className="cm-kyc-nav-badge__hint">{tr.nav.kycVerifiedHint}</span>
    </div>
  );
}
