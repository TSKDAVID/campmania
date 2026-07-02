import type {Route} from './+types/api.kyc.status';
import {
  adminGetCustomerTags,
  isAdminApiConfigured,
} from '~/lib/shopify-admin';
import {
  corsPreflight,
  isCheckoutExtensionAuthorized,
  withCors,
} from '~/lib/api/cors';
import {
  getKycCheckoutStatus,
  isKycVerified,
  isRentalBlocked,
} from '~/lib/trailrent/kyc';
import {loadLoggedInCustomerKycTags} from '~/lib/trailrent/kyc-tags';
import {syncKycFromDiditSession} from '~/lib/trailrent/kyc-sync';

function jsonResponse(
  request: Request,
  body: unknown,
  status = 200,
): Response {
  return withCors(request, Response.json(body, {status}));
}

function normalizeCustomerId(value: string | null): string | null {
  if (!value) return null;
  if (value.startsWith('gid://shopify/Customer/')) return value;
  if (/^\d+$/.test(value)) return `gid://shopify/Customer/${value}`;
  return null;
}

export async function loader({request, context}: Route.LoaderArgs) {
  const preflight = corsPreflight(request);
  if (preflight) return preflight;

  const url = new URL(request.url);
  const requestedCustomerId = normalizeCustomerId(
    url.searchParams.get('customerId'),
  );

  let tags: string[] = [];

  const loggedIn = await context.customerAccount.isLoggedIn();

  if (loggedIn && url.searchParams.get('sync') === '1') {
    const syncResult = await syncKycFromDiditSession(context);
    return jsonResponse(request, {
      verified: syncResult.verified,
      blocked: syncResult.blocked,
      status: syncResult.status,
      loggedIn: syncResult.loggedIn,
      diditStatus: syncResult.diditStatus ?? null,
      synced: syncResult.synced,
      syncError: syncResult.syncError ?? null,
    });
  }

  if (requestedCustomerId) {
    const extensionOk = isCheckoutExtensionAuthorized(
      request,
      context.env.CHECKOUT_EXTENSION_SECRET,
    );

    if (extensionOk && isAdminApiConfigured(context.env)) {
      try {
        tags = await adminGetCustomerTags(context.env, requestedCustomerId);
      } catch {
        tags = [];
      }
    } else {
      const result = await loadLoggedInCustomerKycTags(context);
      tags = result.tags;
    }
  } else {
    const result = await loadLoggedInCustomerKycTags(context);
    tags = result.tags;
  }

  const status = getKycCheckoutStatus(tags);

  return jsonResponse(request, {
    verified: isKycVerified(tags),
    blocked: isRentalBlocked(tags),
    status,
    loggedIn,
  });
}

export async function action({request}: Route.ActionArgs) {
  const preflight = corsPreflight(request);
  if (preflight) return preflight;
  return jsonResponse(request, {error: 'method_not_allowed'}, 405);
}
