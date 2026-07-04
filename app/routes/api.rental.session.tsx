import type {Route} from './+types/api.rental.session';
import {corsPreflight, withCors} from '~/lib/api/cors';
import {signSessionToken, getSessionSecret} from '~/lib/api/session-sign';

function json(request: Request, body: unknown, status = 200): Response {
  return withCors(request, Response.json(body, {status}));
}

export async function loader({request, context}: Route.LoaderArgs) {
  const preflight = corsPreflight(request);
  if (preflight) return preflight;

  const token = crypto.randomUUID();
  const secret = getSessionSecret(context.env);
  const signature = await signSessionToken(token, secret);

  return json(request, {token, signature});
}
