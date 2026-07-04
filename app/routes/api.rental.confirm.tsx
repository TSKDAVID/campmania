import type {Route} from './+types/api.rental.confirm';
import {
  isAdminApiConfigured,
  adminMetaobjectUpdate,
  adminMetaobjectsByType,
} from '~/lib/shopify-admin';
import {verifySessionToken, getSessionSecret} from '~/lib/api/session-sign';

function jsonResp(body: unknown, status = 200): Response {
  return Response.json(body, {status});
}

export async function action({request, context}: Route.ActionArgs) {
  if (request.method !== 'POST') {
    return jsonResp({error: 'Method not allowed'}, 405);
  }

  if (!isAdminApiConfigured(context.env)) {
    return jsonResp({error: 'Admin API not configured'}, 503);
  }

  // Verify Shopify webhook HMAC if configured
  const webhookSecret = (context.env as unknown as Record<string, string>).SHOPIFY_WEBHOOK_SECRET;
  if (webhookSecret) {
    const hmacHeader = request.headers.get('X-Shopify-Hmac-Sha256');
    if (!hmacHeader) {
      return jsonResp({error: 'Missing webhook signature'}, 401);
    }

    const rawBody = await request.clone().text();
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(webhookSecret),
      {name: 'HMAC', hash: 'SHA-256'},
      false,
      ['sign'],
    );
    const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody));
    const computed = btoa(String.fromCharCode(...new Uint8Array(sig)));

    if (computed !== hmacHeader) {
      return jsonResp({error: 'Invalid webhook signature'}, 401);
    }
  }

  let body: {
    session_token?: string;
    session_signature?: string;
    order_gid?: string;
    customer_gid?: string;
    customer_email?: string;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResp({error: 'Invalid JSON'}, 400);
  }

  const {session_token, session_signature, order_gid, customer_gid, customer_email} = body;

  if (!session_token) {
    return jsonResp({error: 'Missing session_token'}, 400);
  }

  // If no webhook secret, require HMAC-signed session token instead
  if (!webhookSecret) {
    const secret = getSessionSecret(context.env);
    if (
      !session_signature ||
      !(await verifySessionToken(session_token, session_signature, secret))
    ) {
      return jsonResp({error: 'Invalid session signature'}, 403);
    }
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

    return jsonResp({success: true, confirmed});
  } catch (error) {
    console.error('Booking confirmation failed', error);
    return jsonResp({error: 'Booking confirmation failed'}, 500);
  }
}
