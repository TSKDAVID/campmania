import {fetchDiditSessionDecision} from '~/lib/didit/session';
import {applyKycCustomerUpdate, isAdminApiConfigured} from '~/lib/shopify-admin';
import {
  getKycCheckoutStatus,
  isKycVerified,
  isRentalBlocked,
  kycTagsForDiditStatus,
  normalizeDiditStatus,
} from '~/lib/trailrent/kyc';
import {loadLoggedInCustomerKycTags} from '~/lib/trailrent/kyc-tags';
import {
  KYC_SESSION_ID_ATTR,
  getCartAttributeMap,
} from '~/lib/trailrent/rental-security';

type SyncContext = {
  env: {
    DIDIT_API_KEY?: string;
    PUBLIC_STORE_DOMAIN?: string;
    SHOPIFY_ADMIN_API_ACCESS_TOKEN?: string;
    SHOPIFY_CLIENT_ID?: string;
    SHOPIFY_CLIENT_SECRET?: string;
  };
  customerAccount: {
    isLoggedIn: () => Promise<boolean>;
    query: (query: string) => Promise<{
      data?: {customer?: {id?: string} | null} | null;
    }>;
  };
  cart: {
    get: () => Promise<{
      attributes?: Array<{key?: string | null; value?: string | null} | null> | null;
    } | null>;
  };
};

function normalizeCustomerId(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith('gid://shopify/Customer/')) return value;
  if (/^\d+$/.test(value)) return `gid://shopify/Customer/${value}`;
  return value;
}

export type KycSyncResult = {
  verified: boolean;
  blocked: boolean;
  status: ReturnType<typeof getKycCheckoutStatus>;
  loggedIn: boolean;
  diditStatus?: string | null;
  synced: boolean;
  syncError?: string;
};

export async function syncKycFromDiditSession(
  context: SyncContext,
  sessionId?: string | null,
): Promise<KycSyncResult> {
  const loggedIn = await context.customerAccount.isLoggedIn();
  if (!loggedIn) {
    return {
      verified: false,
      blocked: false,
      status: 'not_started',
      loggedIn: false,
      synced: false,
      syncError: 'login_required',
    };
  }

  let resolvedSessionId = sessionId?.trim() || null;
  if (!resolvedSessionId) {
    const cart = await context.cart.get();
    resolvedSessionId =
      getCartAttributeMap(cart?.attributes)[KYC_SESSION_ID_ATTR] || null;
  }

  const {tags: tagsBefore, customerId} = await loadLoggedInCustomerKycTags(
    context,
  );

  if (isKycVerified(tagsBefore)) {
    return {
      verified: true,
      blocked: isRentalBlocked(tagsBefore),
      status: getKycCheckoutStatus(tagsBefore),
      loggedIn: true,
      synced: false,
    };
  }

  if (!resolvedSessionId) {
    return {
      verified: false,
      blocked: isRentalBlocked(tagsBefore),
      status: getKycCheckoutStatus(tagsBefore),
      loggedIn: true,
      synced: false,
      syncError: 'no_session',
    };
  }

  const apiKey = context.env.DIDIT_API_KEY;
  if (!apiKey) {
    return {
      verified: false,
      blocked: isRentalBlocked(tagsBefore),
      status: getKycCheckoutStatus(tagsBefore),
      loggedIn: true,
      synced: false,
      syncError: 'didit_not_configured',
    };
  }

  let diditStatus: string | null = null;

  try {
    const decision = await fetchDiditSessionDecision(resolvedSessionId, apiKey);
    diditStatus = normalizeDiditStatus(decision.status);
    const vendorCustomerId = normalizeCustomerId(decision.vendor_data);

    if (!customerId || !vendorCustomerId || vendorCustomerId !== customerId) {
      return {
        verified: false,
        blocked: isRentalBlocked(tagsBefore),
        status: getKycCheckoutStatus(tagsBefore),
        loggedIn: true,
        diditStatus,
        synced: false,
        syncError: 'session_mismatch',
      };
    }

    if (isAdminApiConfigured(context.env) && diditStatus) {
      const {add, remove} = kycTagsForDiditStatus(diditStatus);
      if (add.length || remove.length) {
        await applyKycCustomerUpdate(context.env, customerId, {
          status: diditStatus,
          sessionId: resolvedSessionId,
          addTags: add,
          removeTags: remove,
        });
      }
    }
  } catch (error) {
    console.error('KYC Didit session sync failed', error);
    return {
      verified: false,
      blocked: isRentalBlocked(tagsBefore),
      status: getKycCheckoutStatus(tagsBefore),
      loggedIn: true,
      diditStatus,
      synced: false,
      syncError: 'sync_failed',
    };
  }

  const {tags} = await loadLoggedInCustomerKycTags(context);

  return {
    verified: isKycVerified(tags),
    blocked: isRentalBlocked(tags),
    status: getKycCheckoutStatus(tags),
    loggedIn: true,
    diditStatus,
    synced: true,
  };
}
