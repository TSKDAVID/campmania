import {DIDIT_SESSION_API} from '~/lib/didit/constants';

export type DiditSessionDecision = {
  session_id?: string;
  status?: string;
  vendor_data?: string;
};

export async function fetchDiditSessionDecision(
  sessionId: string,
  apiKey: string,
): Promise<DiditSessionDecision> {
  const response = await fetch(
    `${DIDIT_SESSION_API}${encodeURIComponent(sessionId)}/decision/`,
    {
      headers: {'x-api-key': apiKey},
    },
  );

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Didit session lookup failed: ${response.status} ${detail}`);
  }

  return (await response.json()) as DiditSessionDecision;
}
