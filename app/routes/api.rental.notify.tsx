import type {Route} from './+types/api.rental.notify';
import {corsPreflight, withCors} from '~/lib/api/cors';
import {
  isAdminApiConfigured,
  adminMetaobjectCreate,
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
    product_id?: string;
    start_date?: string;
    end_date?: string;
    email?: string;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json(request, {error: 'Invalid JSON'}, 400);
  }

  const {product_id, start_date, end_date, email} = body;

  if (!product_id || !start_date || !end_date || !email) {
    return json(
      request,
      {error: 'Missing required fields: product_id, start_date, end_date, email'},
      400,
    );
  }

  try {
    await adminMetaobjectCreate(context.env, 'rental_notify', [
      {key: 'product_gid', value: product_id},
      {key: 'start_date', value: start_date},
      {key: 'end_date', value: end_date},
      {key: 'customer_email', value: email},
      {key: 'notified', value: 'false'},
    ]);

    return json(request, {success: true});
  } catch (error) {
    console.error('Notify request failed', error);
    return json(request, {error: 'Notify request failed'}, 500);
  }
}
