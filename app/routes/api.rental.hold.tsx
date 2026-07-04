import type {Route} from './+types/api.rental.hold';
import {corsPreflight, withCors} from '~/lib/api/cors';
import {verifySessionToken, getSessionSecret} from '~/lib/api/session-sign';
import {
  isAdminApiConfigured,
  adminMetaobjectCreate,
  adminMetaobjectDelete,
  adminMetaobjectsByType,
} from '~/lib/shopify-admin';
import {
  getProductAvailability,
  isRangeFullyAvailable,
  computeBufferEndDate,
} from '~/lib/trailrent/availability';

const HOLD_MINUTES = 10;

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
    variant_id?: string;
    start_date?: string;
    end_date?: string;
    session_token?: string;
    session_signature?: string;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json(request, {error: 'Invalid JSON'}, 400);
  }

  const {product_id, variant_id, start_date, end_date, session_token, session_signature} = body;

  if (!product_id || !variant_id || !start_date || !end_date || !session_token) {
    return json(
      request,
      {error: 'Missing required fields: product_id, variant_id, start_date, end_date, session_token'},
      400,
    );
  }

  // Verify HMAC signature on the session token
  const secret = getSessionSecret(context.env);
  if (
    !session_signature ||
    !(await verifySessionToken(session_token, session_signature, secret))
  ) {
    return json(request, {error: 'Invalid session signature'}, 403);
  }

  try {
    // Release any prior hold from this session for this product
    let existingNodes: Awaited<ReturnType<typeof adminMetaobjectsByType>> = [];
    try {
      existingNodes = await adminMetaobjectsByType(
        context.env,
        'rental_booking',
      );
    } catch (metaError) {
      console.error('Hold lookup failed — rental_booking metaobjects unavailable', metaError);
      return json(
        request,
        {success: false, error: 'holds_not_configured'},
        503,
      );
    }

    for (const node of existingNodes) {
      const st = node.fields.find((f) => f.key === 'session_token')?.value;
      const pg = node.fields.find((f) => f.key === 'product_gid')?.value;
      const status = node.fields.find((f) => f.key === 'status')?.value;
      if (st === session_token && pg === product_id && status === 'held') {
        await adminMetaobjectDelete(context.env, node.id);
      }
    }

    // Re-check availability (excluding this session's now-deleted hold)
    const days = await getProductAvailability(
      context.env,
      product_id,
      start_date,
      end_date,
      1,
      session_token,
    );

    if (!isRangeFullyAvailable(days)) {
      const heldDay = days.find((d) => !d.available && d.isHold);
      return json(request, {
        success: false,
        error: 'dates_unavailable',
        held_until: heldDay?.heldUntil ?? null,
        days,
      }, 409);
    }

    // Create hold
    const heldUntil = new Date(Date.now() + HOLD_MINUTES * 60_000).toISOString();
    const bufferEndDate = computeBufferEndDate(end_date);

    const {id: bookingId} = await adminMetaobjectCreate(
      context.env,
      'rental_booking',
      [
        {key: 'product_gid', value: product_id},
        {key: 'variant_gid', value: variant_id},
        {key: 'start_date', value: start_date},
        {key: 'end_date', value: end_date},
        {key: 'buffer_end_date', value: bufferEndDate},
        {key: 'status', value: 'held'},
        {key: 'held_until', value: heldUntil},
        {key: 'session_token', value: session_token},
      ],
    );

    return json(request, {
      success: true,
      booking_id: bookingId,
      held_until: heldUntil,
    });
  } catch (error) {
    console.error('Hold creation failed', error);
    const message = error instanceof Error ? error.message : '';
    if (/metaobject|access denied/i.test(message)) {
      return json(
        request,
        {success: false, error: 'holds_not_configured'},
        503,
      );
    }
    return json(request, {error: 'Hold creation failed'}, 500);
  }
}
