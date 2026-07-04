import type {Route} from './+types/api.rental.release';
import {corsPreflight, withCors} from '~/lib/api/cors';
import {verifySessionToken, getSessionSecret} from '~/lib/api/session-sign';
import {
  isAdminApiConfigured,
  adminMetaobjectDelete,
  adminMetaobjectsByType,
} from '~/lib/shopify-admin';

function json(request: Request, body: unknown, status = 200): Response {
  return withCors(request, Response.json(body, {status}), 'GET, POST, OPTIONS');
}

export async function loader({request}: Route.LoaderArgs) {
  const preflight = corsPreflight(request);
  if (preflight) return preflight;
  return json(request, {error: 'Use POST'}, 405);
}

export async function action({request, context}: Route.ActionArgs) {
  const preflight = corsPreflight(request);
  if (preflight) return preflight;

  if (request.method !== 'POST') {
    return json(request, {error: 'Method not allowed'}, 405);
  }

  if (!isAdminApiConfigured(context.env)) {
    return json(request, {error: 'Admin API not configured'}, 503);
  }

  let body: {session_token?: string; session_signature?: string; product_id?: string};

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json(request, {error: 'Invalid JSON'}, 400);
  }

  const {session_token, session_signature, product_id} = body;

  if (!session_token) {
    return json(request, {error: 'Missing session_token'}, 400);
  }

  // Verify HMAC signature
  const secret = getSessionSecret(context.env);
  if (
    !session_signature ||
    !(await verifySessionToken(session_token, session_signature, secret))
  ) {
    return json(request, {error: 'Invalid session signature'}, 403);
  }

  try {
    let nodes: Awaited<ReturnType<typeof adminMetaobjectsByType>> = [];
    try {
      nodes = await adminMetaobjectsByType(
        context.env,
        'rental_booking',
      );
    } catch {
      return json(request, {success: true, released: 0, degraded: true});
    }

    let released = 0;
    for (const node of nodes) {
      const st = node.fields.find((f) => f.key === 'session_token')?.value;
      const pg = node.fields.find((f) => f.key === 'product_gid')?.value;
      const status = node.fields.find((f) => f.key === 'status')?.value;

      if (st !== session_token) continue;
      if (status !== 'held') continue;
      if (product_id && pg !== product_id) continue;

      await adminMetaobjectDelete(context.env, node.id);
      released++;
    }

    return json(request, {success: true, released});
  } catch (error) {
    console.error('Hold release failed', error);
    return json(request, {error: 'Hold release failed'}, 500);
  }
}
