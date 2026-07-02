import {Link, useLoaderData, useRevalidator} from 'react-router';
import {useEffect, useState} from 'react';
import type {Route} from './+types/verify.done';
import {useLocale} from '~/providers/LocaleProvider';
import {
  getKycCheckoutStatus,
  isKycVerified,
  type KycCheckoutStatus,
} from '~/lib/trailrent/kyc';
import {loadLoggedInCustomerKycTags} from '~/lib/trailrent/kyc-tags';

export const meta = () => [{title: 'Campmania | Verification'}];

export async function loader({context}: Route.LoaderArgs) {
  const {tags} = await loadLoggedInCustomerKycTags({
    customerAccount: context.customerAccount,
    env: context.env,
  });

  return {
    verified: isKycVerified(tags),
    status: getKycCheckoutStatus(tags),
  };
}

type KycStatusResponse = {
  verified: boolean;
  status: KycCheckoutStatus;
};

export default function VerifyDoneRoute() {
  const initial = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const {translations: tr} = useLocale();
  const [verified, setVerified] = useState(initial.verified);
  const [status, setStatus] = useState<KycCheckoutStatus>(initial.status);

  useEffect(() => {
    if (verified) return;

    let cancelled = false;

    const poll = async () => {
      try {
        const response = await fetch('/api/kyc/status?sync=1');
        if (!response.ok || cancelled) return;
        const next = (await response.json()) as KycStatusResponse;
        if (cancelled) return;

        setStatus(next.status);
        if (next.verified) {
          setVerified(true);
          void revalidator.revalidate();
        }
      } catch {
        // keep polling
      }
    };

    void poll();
    const interval = setInterval(poll, 2000);
    const timeout = setTimeout(() => clearInterval(interval), 90_000);

    return () => {
      cancelled = true;
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [verified, revalidator]);

  const title = verified ? tr.kyc.doneTitleVerified : tr.kyc.doneTitle;
  const body = verified
    ? tr.kyc.doneBodyVerified
    : status === 'in_review'
      ? tr.kyc.doneBodyInReview
      : tr.kyc.doneBody;

  return (
    <section className="tr-page-width py-16">
      <div className="mx-auto max-w-lg rounded-md border border-moss/30 bg-white p-8 text-center shadow-sm">
        {!verified ? (
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-moss">
            {tr.kyc.doneProcessing}
          </p>
        ) : null}
        <h1 className="font-display text-2xl font-bold text-pine">{title}</h1>
        <p className="mt-3 text-sm text-muted">{body}</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link
            to="/cart"
            className="tr-btn-primary"
            prefetch="intent"
          >
            {verified ? tr.kyc.backToCartVerified : tr.kyc.backToCart}
          </Link>
          <Link to="/account" className="tr-btn-secondary">
            {tr.account.eyebrow}
          </Link>
        </div>
      </div>
    </section>
  );
}
