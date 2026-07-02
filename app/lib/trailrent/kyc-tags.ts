import {
  adminGetCustomerTags,
  isAdminApiConfigured,
} from '~/lib/shopify-admin';
import {parseCustomerTags} from '~/lib/trailrent/loyalty';

type KycAdminEnv = {
  PUBLIC_STORE_DOMAIN?: string;
  SHOPIFY_ADMIN_API_ACCESS_TOKEN?: string;
  SHOPIFY_CLIENT_ID?: string;
  SHOPIFY_CLIENT_SECRET?: string;
};

const CUSTOMER_IDENTITY_QUERY = `#graphql
  query KycCustomerIdentity {
    customer {
      id
      tags
    }
  }
` as const;

type KycTagsContext = {
  customerAccount: {
    isLoggedIn: () => Promise<boolean>;
    query: (
      query: string,
    ) => Promise<{
      data?: {
        customer?: {id?: string; tags?: string | string[] | null} | null;
      } | null;
    }>;
  };
  env: KycAdminEnv;
};

/** Authoritative KYC tags for the logged-in customer (Admin API when available). */
export async function loadLoggedInCustomerKycTags(
  context: KycTagsContext,
): Promise<{tags: string[]; customerId: string | null}> {
  const loggedIn = await context.customerAccount.isLoggedIn();
  if (!loggedIn) return {tags: [], customerId: null};

  const {data} = await context.customerAccount.query(CUSTOMER_IDENTITY_QUERY);
  const customerId = data?.customer?.id ?? null;

  if (customerId && isAdminApiConfigured(context.env)) {
    try {
      const tags = await adminGetCustomerTags(context.env, customerId);
      return {tags, customerId};
    } catch (error) {
      console.error(
        'Admin KYC tag lookup failed; falling back to Customer Account API',
        error,
      );
    }
  }

  return {
    tags: parseCustomerTags(data?.customer?.tags),
    customerId,
  };
}
