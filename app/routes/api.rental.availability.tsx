import type {Route} from './+types/api.rental.availability';
import {corsPreflight, withCors} from '~/lib/api/cors';
import {isAdminApiConfigured} from '~/lib/shopify-admin';
import {
  buildOpenAvailabilityRange,
  getProductAvailability,
} from '~/lib/trailrent/availability';

function json(request: Request, body: unknown, status = 200): Response {
  return withCors(request, Response.json(body, {status}));
}

export async function loader({request, context}: Route.LoaderArgs) {
  const preflight = corsPreflight(request);
  if (preflight) return preflight;

  const url = new URL(request.url);
  const productId = url.searchParams.get('product_id');
  const start = url.searchParams.get('start');
  const end = url.searchParams.get('end');
  const session = url.searchParams.get('session') ?? undefined;
  const units = parseInt(url.searchParams.get('units') ?? '1', 10) || 1;

  if (!productId || !start || !end) {
    return json(
      request,
      {error: 'Missing required params: product_id, start, end'},
      400,
    );
  }

  if (!isAdminApiConfigured(context.env)) {
    const days = buildOpenAvailabilityRange(start, end, units);
    return json(request, {days, productUnits: units, degraded: true});
  }

  try {
    const days = await getProductAvailability(
      context.env,
      productId,
      start,
      end,
      units,
      session,
    );

    return json(request, {days, productUnits: units});
  } catch (error) {
    console.error('Availability check failed — returning open availability', error);
    const days = buildOpenAvailabilityRange(start, end, units);
    return json(request, {days, productUnits: units, degraded: true});
  }
}
