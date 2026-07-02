import type {Route} from './+types/api.kyc.sync';
import {corsPreflight, withCors} from '~/lib/api/cors';
import {syncKycFromDiditSession} from '~/lib/trailrent/kyc-sync';

function jsonResponse(
  request: Request,
  body: unknown,
  status = 200,
): Response {
  return withCors(request, Response.json(body, {status}));
}

export async function loader({request}: Route.LoaderArgs) {
  const preflight = corsPreflight(request);
  if (preflight) return preflight;
  return jsonResponse(request, {error: 'method_not_allowed'}, 405);
}

export async function action({request, context}: Route.ActionArgs) {
  const preflight = corsPreflight(request);
  if (preflight) return preflight;

  if (request.method !== 'POST') {
    return jsonResponse(request, {error: 'method_not_allowed'}, 405);
  }

  const body = (await request.json().catch(() => ({}))) as {
    session_id?: string;
  };

  const result = await syncKycFromDiditSession(
    context,
    typeof body.session_id === 'string' ? body.session_id : null,
  );

  return jsonResponse(request, result);
}
