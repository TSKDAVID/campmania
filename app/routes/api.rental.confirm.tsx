import type {Route} from './+types/api.rental.confirm';
import {corsPreflight, withCors} from '~/lib/api/cors';
import {
  isAdminApiConfigured,
  adminMetaobjectUpdate,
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

  let body: {
    session_token?: string;
    order_gid?: string;
    customer_gid?: string;
    customer_email?: string;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json(request, {error: 'Invalid JSON'}, 400);
  }

  const {session_token, order_gid, customer_gid, customer_email} = body;

  if (!session_token) {
    return json(request, {error: 'Missing session_token'}, 400);
  }

  try {
    const nodes = await adminMetaobjectsByType(
      context.env,
      'rental_booking',
    );

    let confirmed = 0;
    for (const node of nodes) {
      const st = node.fields.find((f) => f.key === 'session_token')?.value;
      const status = node.fields.find((f) => f.key === 'status')?.value;

      if (st !== session_token || status !== 'held') continue;

      const fields = [
        {key: 'status', value: 'confirmed'},
      ];
      if (order_gid) fields.push({key: 'order_gid', value: order_gid});
      if (customer_gid) fields.push({key: 'customer_gid', value: customer_gid});
      if (customer_email) fields.push({key: 'customer_email', value: customer_email});

      await adminMetaobjectUpdate(context.env, node.id, fields);
      confirmed++;
    }

    return json(request, {success: true, confirmed});
  } catch (error) {
    console.error('Booking confirmation failed', error);
    return json(request, {error: 'Booking confirmation failed'}, 500);
  }
}
