type AdminEnv = {
  PUBLIC_STORE_DOMAIN?: string;
  SHOPIFY_ADMIN_API_ACCESS_TOKEN?: string;
  SHOPIFY_CLIENT_ID?: string;
  SHOPIFY_CLIENT_SECRET?: string;
};

type AdminGraphqlResult<T> = {
  data?: T;
  errors?: Array<{message: string}>;
};

type AdminTokenCache = {
  token: string;
  expiresAt: number;
};

let adminTokenCache: AdminTokenCache | null = null;

export function isAdminApiConfigured(env: AdminEnv): boolean {
  return Boolean(
    env.SHOPIFY_ADMIN_API_ACCESS_TOKEN ||
      (env.SHOPIFY_CLIENT_ID &&
        env.SHOPIFY_CLIENT_SECRET &&
        env.PUBLIC_STORE_DOMAIN),
  );
}

export type AdminTokenProbe = {
  mode: 'static_token' | 'client_credentials' | 'unconfigured';
  clientIdSuffix?: string;
  secretLength?: number;
  domain?: string;
  ok: boolean;
  httpStatus?: number;
  error?: string;
  scope?: string;
  tokenPrefix?: string;
};

export async function probeAdminToken(env: AdminEnv): Promise<AdminTokenProbe> {
  if (env.SHOPIFY_ADMIN_API_ACCESS_TOKEN) {
    return {
      mode: 'static_token',
      ok: true,
      tokenPrefix: env.SHOPIFY_ADMIN_API_ACCESS_TOKEN.slice(0, 6),
    };
  }

  const domain = env.PUBLIC_STORE_DOMAIN;
  const clientId = env.SHOPIFY_CLIENT_ID;
  const clientSecret = env.SHOPIFY_CLIENT_SECRET;

  if (!domain || !clientId || !clientSecret) {
    return {mode: 'unconfigured', ok: false, error: 'missing_credentials'};
  }

  const secretLength = clientSecret.trim().length;
  const clientIdSuffix = clientId.slice(-8);

  // #region agent log
  fetch('http://127.0.0.1:7834/ingest/13766e84-0a43-45d1-bbb7-69a59e80745b', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Debug-Session-Id': 'afdd8d',
    },
    body: JSON.stringify({
      sessionId: 'afdd8d',
      runId: 'admin-probe',
      hypothesisId: 'B-D',
      location: 'shopify-admin.ts:probeAdminToken',
      message: 'client_credentials probe start',
      data: {clientIdSuffix, secretLength, domain},
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion

  const response = await fetch(`https://${domain}/admin/oauth/access_token`, {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId.trim(),
      client_secret: clientSecret.trim(),
    }),
  });

  const raw = await response.text();
  let parsed: {access_token?: string; scope?: string; error?: string} = {};
  try {
    parsed = JSON.parse(raw) as typeof parsed;
  } catch {
    const match = raw.match(
      /Oauth error ([^:<]+)(?::\s*([^<]+))?/i,
    );
    parsed.error = match
      ? `${match[1]}${match[2] ? `: ${match[2].trim()}` : ''}`
      : `http_${response.status}`;
  }

  const ok = response.ok && Boolean(parsed.access_token);

  // #region agent log
  fetch('http://127.0.0.1:7834/ingest/13766e84-0a43-45d1-bbb7-69a59e80745b', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Debug-Session-Id': 'afdd8d',
    },
    body: JSON.stringify({
      sessionId: 'afdd8d',
      runId: 'admin-probe',
      hypothesisId: ok ? 'success' : 'A-C-E',
      location: 'shopify-admin.ts:probeAdminToken',
      message: 'client_credentials probe result',
      data: {
        ok,
        httpStatus: response.status,
        error: parsed.error,
        scope: parsed.scope,
        hasToken: Boolean(parsed.access_token),
      },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion

  return {
    mode: 'client_credentials',
    clientIdSuffix,
    secretLength,
    domain,
    ok,
    httpStatus: response.status,
    error: ok ? undefined : parsed.error ?? `http_${response.status}`,
    scope: parsed.scope,
    tokenPrefix: parsed.access_token?.slice(0, 6),
  };
}

async function getAdminAccessToken(env: AdminEnv): Promise<string> {
  if (env.SHOPIFY_ADMIN_API_ACCESS_TOKEN) {
    return env.SHOPIFY_ADMIN_API_ACCESS_TOKEN;
  }

  const domain = env.PUBLIC_STORE_DOMAIN;
  const clientId = env.SHOPIFY_CLIENT_ID;
  const clientSecret = env.SHOPIFY_CLIENT_SECRET;

  if (!domain || !clientId || !clientSecret) {
    throw new Error('Admin API is not configured');
  }

  const now = Date.now();
  if (adminTokenCache && adminTokenCache.expiresAt > now + 60_000) {
    return adminTokenCache.token;
  }

  const response = await fetch(`https://${domain}/admin/oauth/access_token`, {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Admin token exchange failed: ${response.status} ${detail}`);
  }

  const payload = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
  };

  if (!payload.access_token) {
    throw new Error('Admin token exchange returned no access_token');
  }

  const expiresInMs = (payload.expires_in ?? 86_399) * 1000;
  adminTokenCache = {
    token: payload.access_token,
    expiresAt: now + expiresInMs,
  };

  return adminTokenCache.token;
}

async function adminGraphql<T>(
  env: AdminEnv,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const domain = env.PUBLIC_STORE_DOMAIN;
  const token = await getAdminAccessToken(env);

  if (!domain) {
    throw new Error('Admin API is not configured');
  }

  const response = await fetch(
    `https://${domain}/admin/api/2026-01/graphql.json`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': token,
      },
      body: JSON.stringify({query, variables}),
    },
  );

  if (!response.ok) {
    throw new Error(`Admin API HTTP ${response.status}`);
  }

  const payload = (await response.json()) as AdminGraphqlResult<T>;
  if (payload.errors?.length) {
    throw new Error(payload.errors.map((error) => error.message).join('; '));
  }

  if (!payload.data) {
    throw new Error('Admin API returned no data');
  }

  return payload.data;
}

export async function adminTagsAdd(
  env: AdminEnv,
  customerId: string,
  tags: string[],
): Promise<void> {
  if (!tags.length) return;

  const data = await adminGraphql<{
    tagsAdd: {userErrors: Array<{message: string}>};
  }>(
    env,
    `#graphql
      mutation TagsAdd($id: ID!, $tags: [String!]!) {
        tagsAdd(id: $id, tags: $tags) {
          userErrors { message }
        }
      }
    `,
    {id: customerId, tags},
  );

  const error = data.tagsAdd.userErrors[0]?.message;
  if (error) throw new Error(error);
}

export async function adminTagsRemove(
  env: AdminEnv,
  customerId: string,
  tags: string[],
): Promise<void> {
  if (!tags.length) return;

  const data = await adminGraphql<{
    tagsRemove: {userErrors: Array<{message: string}>};
  }>(
    env,
    `#graphql
      mutation TagsRemove($id: ID!, $tags: [String!]!) {
        tagsRemove(id: $id, tags: $tags) {
          userErrors { message }
        }
      }
    `,
    {id: customerId, tags},
  );

  const error = data.tagsRemove.userErrors[0]?.message;
  if (error) throw new Error(error);
}

export async function adminCustomerUpdateMetafields(
  env: AdminEnv,
  customerId: string,
  metafields: Array<{
    namespace: string;
    key: string;
    value: string;
    type: string;
  }>,
): Promise<void> {
  if (!metafields.length) return;

  const data = await adminGraphql<{
    customerUpdate: {userErrors: Array<{message: string}>};
  }>(
    env,
    `#graphql
      mutation CustomerUpdate($input: CustomerInput!) {
        customerUpdate(input: $input) {
          userErrors { message }
        }
      }
    `,
    {
      input: {
        id: customerId,
        metafields,
      },
    },
  );

  const error = data.customerUpdate.userErrors[0]?.message;
  if (error) throw new Error(error);
}

export async function adminGetCustomerTags(
  env: AdminEnv,
  customerId: string,
): Promise<string[]> {
  const data = await adminGraphql<{
    customer: {tags: string[]} | null;
  }>(
    env,
    `#graphql
      query CustomerTags($id: ID!) {
        customer(id: $id) {
          tags
        }
      }
    `,
    {id: customerId},
  );

  return data.customer?.tags ?? [];
}

// ---------------------------------------------------------------------------
// Metaobject CRUD helpers
// ---------------------------------------------------------------------------

type MetaobjectField = {key: string; value: string};

export type MetaobjectNode = {
  id: string;
  fields: Array<{key: string; value: string | null}>;
};

export async function adminMetaobjectCreate(
  env: AdminEnv,
  type: string,
  fields: MetaobjectField[],
): Promise<{id: string}> {
  const data = await adminGraphql<{
    metaobjectCreate: {
      metaobject: {id: string} | null;
      userErrors: Array<{message: string}>;
    };
  }>(
    env,
    `#graphql
      mutation MetaobjectCreate($metaobject: MetaobjectCreateInput!) {
        metaobjectCreate(metaobject: $metaobject) {
          metaobject { id }
          userErrors { message }
        }
      }
    `,
    {metaobject: {type, fields}},
  );

  const error = data.metaobjectCreate.userErrors[0]?.message;
  if (error) throw new Error(error);
  if (!data.metaobjectCreate.metaobject) throw new Error('Metaobject create returned null');
  return {id: data.metaobjectCreate.metaobject.id};
}

export async function adminMetaobjectUpdate(
  env: AdminEnv,
  id: string,
  fields: MetaobjectField[],
): Promise<void> {
  const data = await adminGraphql<{
    metaobjectUpdate: {userErrors: Array<{message: string}>};
  }>(
    env,
    `#graphql
      mutation MetaobjectUpdate($id: ID!, $metaobject: MetaobjectUpdateInput!) {
        metaobjectUpdate(id: $id, metaobject: $metaobject) {
          userErrors { message }
        }
      }
    `,
    {id, metaobject: {fields}},
  );

  const error = data.metaobjectUpdate.userErrors[0]?.message;
  if (error) throw new Error(error);
}

export async function adminMetaobjectDelete(
  env: AdminEnv,
  id: string,
): Promise<void> {
  const data = await adminGraphql<{
    metaobjectDelete: {userErrors: Array<{message: string}>};
  }>(
    env,
    `#graphql
      mutation MetaobjectDelete($id: ID!) {
        metaobjectDelete(id: $id) {
          userErrors { message }
        }
      }
    `,
    {id},
  );

  const error = data.metaobjectDelete.userErrors[0]?.message;
  if (error) throw new Error(error);
}

export async function adminMetaobjectsByType(
  env: AdminEnv,
  type: string,
  queryFilter?: string,
  first = 50,
): Promise<MetaobjectNode[]> {
  const nodes: MetaobjectNode[] = [];
  let cursor: string | null = null;
  let hasMore = true;

  type MetaobjectsResult = {
    metaobjects: {
      nodes: MetaobjectNode[];
      pageInfo: {hasNextPage: boolean; endCursor: string | null};
    };
  };

  while (hasMore) {
    const data: MetaobjectsResult = await adminGraphql<MetaobjectsResult>(
      env,
      `#graphql
        query MetaobjectsByType($type: String!, $first: Int!, $after: String, $query: String) {
          metaobjects(type: $type, first: $first, after: $after, query: $query) {
            nodes {
              id
              fields { key value }
            }
            pageInfo { hasNextPage endCursor }
          }
        }
      `,
      {type, first, after: cursor, query: queryFilter ?? null},
    );

    nodes.push(...data.metaobjects.nodes);
    hasMore = data.metaobjects.pageInfo.hasNextPage;
    cursor = data.metaobjects.pageInfo.endCursor;

    if (nodes.length >= 250) break;
  }

  return nodes;
}

// ---------------------------------------------------------------------------
// KYC helpers
// ---------------------------------------------------------------------------

export async function applyKycCustomerUpdate(
  env: AdminEnv,
  customerId: string,
  options: {
    status: string;
    sessionId?: string;
    addTags: string[];
    removeTags: string[];
  },
): Promise<void> {
  const uniqueRemove = options.removeTags.filter(
    (tag) => !options.addTags.includes(tag),
  );

  await Promise.all([
    adminTagsRemove(env, customerId, uniqueRemove),
    adminTagsAdd(env, customerId, options.addTags),
  ]);

  const metafields: Array<{
    namespace: string;
    key: string;
    value: string;
    type: string;
  }> = [
    {
      namespace: 'custom',
      key: 'kyc_status',
      value: options.status,
      type: 'single_line_text_field',
    },
  ];

  if (options.sessionId) {
    metafields.push({
      namespace: 'custom',
      key: 'didit_session_id',
      value: options.sessionId,
      type: 'single_line_text_field',
    });
  }

  if (options.status === 'Approved') {
    metafields.push({
      namespace: 'custom',
      key: 'kyc_verified_at',
      value: new Date().toISOString().slice(0, 10),
      type: 'date',
    });
  }

  try {
    await adminCustomerUpdateMetafields(env, customerId, metafields);
  } catch (error) {
    console.error('KYC customer metafield update failed (tags still applied)', error);
  }
}
