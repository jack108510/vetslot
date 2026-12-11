import { CheckoutError, createCheckoutService } from '../_shared/square-checkout.mjs';

const env = (name: string) => Deno.env.get(name) || '';
const siteOrigin = env('EMPTY_SLOT_ORIGIN') || 'https://emptyslot.ca';
const locationId = env('SQUARE_LOCATION_ID');
const appId = env('SQUARE_APPLICATION_ID');
const accessToken = env('SQUARE_ACCESS_TOKEN');
const supabaseUrl = env('SUPABASE_URL');
const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
const squareEnvironment = env('SQUARE_ENVIRONMENT');
const sandbox = squareEnvironment === 'sandbox';
const squareBase = sandbox ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com';
const squareVersion = '2026-09-16';
const configured = !!(env('SQUARE_CHECKOUT_ENABLED') === 'true' &&
  locationId && appId && accessToken && serviceKey && supabaseUrl &&
  ['sandbox', 'production'].includes(squareEnvironment) &&
  !(sandbox && siteOrigin === 'https://emptyslot.ca') &&
  env('SQUARE_WEBHOOK_SIGNATURE_KEY') && env('SQUARE_WEBHOOK_URL'));

function json(body: unknown, status = 200, origin = siteOrigin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Vary': 'Origin',
    },
  });
}

async function squareRequest(path: string, method = 'GET', body?: unknown) {
  const response = await fetch(`${squareBase}/v2${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Square-Version': squareVersion,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.errors?.length) {
    throw new CheckoutError('Square could not process this payment', 502);
  }
  return result;
}

async function rest(path: string, body?: unknown) {
  const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new CheckoutError('Reservation database is unavailable', 503);
  return response.json();
}

const database = {
  async getSlot(id: string) {
    const rows = await rest(`vetslot_slots?select=id,status,species,deposit_amount,capacity,booked_count&id=eq.${encodeURIComponent(id)}&limit=1`);
    return rows[0] || null;
  },
  async getByPayment(id: string) {
    const rows = await rest(`vetslot_reservations?select=id,slot_id,status&square_payment_id=eq.${encodeURIComponent(id)}&limit=1`);
    return rows[0] || null;
  },
  hold(input: Record<string, string>, paymentId: string) {
    return rest('rpc/vetslot_hold_square_reservation', {
      p_slot_id: input.slotId,
      p_square_payment_id: paymentId,
      p_pet_name: input.petName,
      p_pet_species: input.petSpecies,
      p_owner_name: input.ownerName,
      p_owner_email: input.ownerEmail,
      p_owner_phone: input.ownerPhone,
    });
  },
  finish(paymentId: string, captured: boolean) {
    return rest('rpc/vetslot_finish_square_reservation', {
      p_square_payment_id: paymentId,
      p_captured: captured,
    });
  },
  updateRefund(paymentId: string, refundId: string, refundStatus: string) {
    return rest('rpc/vetslot_record_square_refund', {
      p_square_payment_id: paymentId, p_refund_id: refundId,
      p_refund_status: refundStatus,
    });
  },
};

const square = {
  async createPayment(body: unknown) { return (await squareRequest('/payments', 'POST', body)).payment; },
  async getPayment(id: string) { return (await squareRequest(`/payments/${encodeURIComponent(id)}`)).payment; },
  async completePayment(id: string) { return (await squareRequest(`/payments/${encodeURIComponent(id)}/complete`, 'POST', {})).payment; },
  async cancelPayment(id: string) { return (await squareRequest(`/payments/${encodeURIComponent(id)}/cancel`, 'POST', {})).payment; },
  async cancelByIdempotencyKey(key: string) { return squareRequest('/payments/cancel', 'POST', { idempotency_key: key }); },
  async getRefund(id: string) { return (await squareRequest(`/refunds/${encodeURIComponent(id)}`)).refund; },
};

const service = createCheckoutService({ square, database, locationId });

async function validWebhook(request: Request, body: string) {
  const key = env('SQUARE_WEBHOOK_SIGNATURE_KEY');
  const url = env('SQUARE_WEBHOOK_URL');
  const signature = request.headers.get('x-square-hmacsha256-signature') || '';
  if (!key || !url || !signature) return false;
  const bytes = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey('raw', bytes.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, bytes.encode(url + body)));
  const expected = btoa(String.fromCharCode(...digest));
  if (expected.length !== signature.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return difference === 0;
}

Deno.serve(async request => {
  const origin = request.headers.get('origin');
  const allowed = origin === siteOrigin || (sandbox && /^http:\/\/localhost(?::\d+)?$/.test(origin || ''));
  const responseOrigin = allowed && origin ? origin : siteOrigin;
  const path = new URL(request.url).pathname;
  if (path.endsWith('/webhook')) {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405, responseOrigin);
    const body = await request.text();
    if (!(await validWebhook(request, body))) return json({ error: 'Invalid signature' }, 403, responseOrigin);
    try {
      const event = JSON.parse(body);
      if (event.type === 'payment.updated' && event.data?.object?.payment?.id) {
        await service.reconcile(event.data.object.payment.id);
      } else if (event.type === 'refund.updated' && event.data?.object?.refund?.id) {
        const refund = await square.getRefund(event.data.object.refund.id);
        const reservation = refund?.payment_id && await database.getByPayment(refund.payment_id);
        if (reservation) {
          if (refund.location_id !== locationId || refund.amount_money?.amount !== 2500 ||
              refund.amount_money?.currency !== 'CAD' ||
              !['PENDING', 'COMPLETED', 'FAILED', 'REJECTED'].includes(refund.status)) {
            throw new Error('Refund mismatch');
          }
          await database.updateRefund(refund.payment_id, refund.id, refund.status);
        }
      }
      return json({ ok: true }, 200, responseOrigin);
    } catch {
      // A non-2xx response makes Square retry a transient reconciliation failure.
      return json({ error: 'Could not reconcile payment' }, 503, responseOrigin);
    }
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: json({}, 200, responseOrigin).headers });
  if (origin && !allowed) return json({ error: 'Origin not allowed' }, 403, responseOrigin);
  if (request.method === 'GET') {
    return json({ enabled: configured, applicationId: appId,
      locationId, sandbox }, 200, responseOrigin);
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405, responseOrigin);
  if (!configured) {
    return json({ error: 'Square checkout is not configured' }, 503, responseOrigin);
  }
  if (Number(request.headers.get('content-length')) > 8192) return json({ error: 'Request too large' }, 413, responseOrigin);
  try {
    const result = await service.checkout(await request.json());
    return json(result, result.status === 'pending' ? 202 : 200, responseOrigin);
  } catch (error) {
    const code = error instanceof CheckoutError ? error.status : 500;
    return json({ error: error instanceof CheckoutError ? error.message : 'Checkout failed' }, code, responseOrigin);
  }
});
