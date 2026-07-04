import type {Route} from './+types/api.rental.notify';
import {corsPreflight, withCors} from '~/lib/api/cors';
import {
  isAdminApiConfigured,
  adminMetaobjectCreate,
  adminMetaobjectsByType,
} from '~/lib/shopify-admin';

function json(request: Request, body: unknown, status = 200): Response {
  return withCors(request, Response.json(body, {status}), 'GET, POST, OPTIONS');
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

  if (!EMAIL_RE.test(email)) {
    return json(request, {error: 'Invalid email'}, 400);
  }

  try {
    // Deduplicate: don't create a duplicate notify for the same email + product + dates
    let existing;
    try {
      existing = await adminMetaobjectsByType(context.env, 'rental_notify');
    } catch {
      existing = [];
    }

    const isDuplicate = existing.some((node) => {
      const e = node.fields.find((f) => f.key === 'customer_email')?.value;
      const p = node.fields.find((f) => f.key === 'product_gid')?.value;
      const s = node.fields.find((f) => f.key === 'start_date')?.value;
      const ed = node.fields.find((f) => f.key === 'end_date')?.value;
      return e === email && p === product_id && s === start_date && ed === end_date;
    });

    if (isDuplicate) {
      return json(request, {success: true, duplicate: true});
    }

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
