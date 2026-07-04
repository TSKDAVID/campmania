import {
  adminMetaobjectsByType,
  type MetaobjectNode,
} from '~/lib/shopify-admin';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type BookingStatus =
  | 'held'
  | 'confirmed'
  | 'active'
  | 'returned'
  | 'cancelled';

export type BookingEntry = {
  id: string;
  productGid: string;
  variantGid: string;
  startDate: string;
  endDate: string;
  bufferEndDate: string;
  status: BookingStatus;
  heldUntil?: string;
  sessionToken?: string;
};

export type DayAvailability = {
  date: string;
  available: boolean;
  freeUnits: number;
  totalUnits: number;
  heldUntil?: string;
  isHold: boolean;
};

const BUFFER_DAYS = 1;
const ACTIVE_STATUSES: BookingStatus[] = ['held', 'confirmed', 'active'];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fieldValue(
  node: MetaobjectNode,
  key: string,
): string | null {
  return node.fields.find((f) => f.key === key)?.value ?? null;
}

function parseBookingNode(node: MetaobjectNode): BookingEntry | null {
  const productGid = fieldValue(node, 'product_gid');
  const status = fieldValue(node, 'status') as BookingStatus | null;
  if (!productGid || !status) return null;

  return {
    id: node.id,
    productGid,
    variantGid: fieldValue(node, 'variant_gid') ?? '',
    startDate: fieldValue(node, 'start_date') ?? '',
    endDate: fieldValue(node, 'end_date') ?? '',
    bufferEndDate: fieldValue(node, 'buffer_end_date') ?? '',
    status,
    heldUntil: fieldValue(node, 'held_until') ?? undefined,
    sessionToken: fieldValue(node, 'session_token') ?? undefined,
  };
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().split('T')[0]!;
}

export function computeBufferEndDate(endDate: string): string {
  return addDays(endDate, BUFFER_DAYS);
}

function eachDayInRange(start: string, end: string): string[] {
  const days: string[] = [];
  let cur = new Date(`${start}T12:00:00Z`);
  const last = new Date(`${end}T12:00:00Z`);
  while (cur <= last) {
    days.push(cur.toISOString().split('T')[0]!);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return days;
}

function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

// ---------------------------------------------------------------------------
// Core availability logic
// ---------------------------------------------------------------------------

export async function fetchActiveBookings(
  env: {
    PUBLIC_STORE_DOMAIN?: string;
    SHOPIFY_ADMIN_API_ACCESS_TOKEN?: string;
    SHOPIFY_CLIENT_ID?: string;
    SHOPIFY_CLIENT_SECRET?: string;
  },
  productGid: string,
): Promise<BookingEntry[]> {
  let nodes;
  try {
    nodes = await adminMetaobjectsByType(env, 'rental_booking');
  } catch {
    // Metaobject type may not exist yet — treat as zero bookings
    return [];
  }
  const now = new Date().toISOString();

  return nodes
    .map(parseBookingNode)
    .filter((b): b is BookingEntry => {
      if (!b) return false;
      if (b.productGid !== productGid) return false;
      if (!ACTIVE_STATUSES.includes(b.status)) return false;
      if (b.status === 'held' && b.heldUntil && b.heldUntil < now) return false;
      return true;
    });
}

export async function getProductAvailability(
  env: {
    PUBLIC_STORE_DOMAIN?: string;
    SHOPIFY_ADMIN_API_ACCESS_TOKEN?: string;
    SHOPIFY_CLIENT_ID?: string;
    SHOPIFY_CLIENT_SECRET?: string;
  },
  productGid: string,
  rangeStart: string,
  rangeEnd: string,
  totalUnits = 1,
  excludeSessionToken?: string,
): Promise<DayAvailability[]> {
  const bookings = await fetchActiveBookings(env, productGid);

  const relevantBookings = bookings.filter((b) => {
    if (excludeSessionToken && b.sessionToken === excludeSessionToken) {
      return false;
    }
    const blockEnd = b.bufferEndDate || b.endDate;
    return rangesOverlap(b.startDate, blockEnd, rangeStart, rangeEnd);
  });

  const days = eachDayInRange(rangeStart, rangeEnd);

  return days.map((date) => {
    let bookedUnits = 0;
    let earliestHeldUntil: string | undefined;
    let anyHold = false;

    for (const b of relevantBookings) {
      const blockEnd = b.bufferEndDate || b.endDate;
      if (date >= b.startDate && date <= blockEnd) {
        bookedUnits++;
        if (b.status === 'held' && b.heldUntil) {
          anyHold = true;
          if (!earliestHeldUntil || b.heldUntil < earliestHeldUntil) {
            earliestHeldUntil = b.heldUntil;
          }
        }
      }
    }

    const freeUnits = Math.max(0, totalUnits - bookedUnits);

    return {
      date,
      available: freeUnits > 0,
      freeUnits,
      totalUnits,
      heldUntil: freeUnits === 0 && anyHold ? earliestHeldUntil : undefined,
      isHold: freeUnits === 0 && anyHold,
    };
  });
}

export function isRangeFullyAvailable(days: DayAvailability[]): boolean {
  return days.every((d) => d.available);
}

/** Fail-open calendar data when booking inventory cannot be queried. */
export function buildOpenAvailabilityRange(
  rangeStart: string,
  rangeEnd: string,
  totalUnits = 1,
): DayAvailability[] {
  return eachDayInRange(rangeStart, rangeEnd).map((date) => ({
    date,
    available: true,
    freeUnits: totalUnits,
    totalUnits,
    isHold: false,
  }));
}
