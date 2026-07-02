import type {Route} from './+types/api.kyc.health';
import {corsPreflight, withCors} from '~/lib/api/cors';
import {isAdminApiConfigured, probeAdminToken} from '~/lib/shopify-admin';

function jsonResponse(
  request: Request,
  body: unknown,
  status = 200,
): Response {
  return withCors(request, Response.json(body, {status}));
}

export async function loader({request, context}: Route.LoaderArgs) {
  const preflight = corsPreflight(request);
  if (preflight) return preflight;

  const {env} = context;
  const adminProbe = isAdminApiConfigured(env)
    ? await probeAdminToken(env)
    : {mode: 'unconfigured' as const, ok: false, error: 'not_configured'};

  return jsonResponse(request, {
    diditConfigured: Boolean(env.DIDIT_API_KEY),
    webhookConfigured: Boolean(env.DIDIT_WEBHOOK_SECRET),
    adminConfigured: isAdminApiConfigured(env),
    adminTokenOk: adminProbe.ok,
    adminProbe,
    storefrontOriginConfigured: Boolean(env.PUBLIC_STOREFRONT_ORIGIN),
  });
}

export async function action({request}: Route.ActionArgs) {
  const preflight = corsPreflight(request);
  if (preflight) return preflight;
  return jsonResponse(request, {error: 'method_not_allowed'}, 405);
}
