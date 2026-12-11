import { CheckoutError } from '../_shared/square-checkout.mjs';
import { createMobileCheckoutService, UUID } from '../_shared/mobile-checkout.mjs';

const env = (name: string) => Deno.env.get(name.startsWith('SQUARE_') || name === 'APPLE_PAY_MERCHANT_ID' ? `EMPTY_SLOT_${name}` : name) || '';
const siteOrigin = env('EMPTY_SLOT_ORIGIN') || 'https://emptyslot.ca';
const supabaseUrl = env('SUPABASE_URL');
const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
const locationId = env('SQUARE_LOCATION_ID');
const applicationId = env('SQUARE_APPLICATION_ID');
const sandbox = env('SQUARE_ENVIRONMENT') === 'sandbox';
const base = sandbox ? 'https://connect.squareupsandbox.com/v2' : 'https://connect.squareup.com/v2';
const configured = env('SQUARE_MOBILE_CHECKOUT_ENABLED') === 'true' && !!(
  env('SQUARE_ACCESS_TOKEN') && applicationId && locationId && serviceKey && supabaseUrl &&
  env('SQUARE_MOBILE_WEBHOOK_SIGNATURE_KEY') && env('SQUARE_MOBILE_WEBHOOK_URL')) &&
  ['sandbox','production'].includes(env('SQUARE_ENVIRONMENT'));

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': siteOrigin, 'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  } });
}
async function rest(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, { method,
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new CheckoutError('Booking details are unavailable or do not match your account.', 409);
  const raw = await response.text();
  return raw ? JSON.parse(raw) : null;
}
async function squareRequest(path: string, body?: unknown) {
  const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${env('SQUARE_ACCESS_TOKEN')}`, 'Square-Version': '2026-09-16', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const result = await response.json();
  if (!response.ok || result.errors?.length) {
    const error = new Error('Payment could not be processed.') as Error & { definitive: boolean };
    error.definitive = response.status >= 400 && response.status < 500 && ![408,409,429].includes(response.status);
    throw error;
  }
  return result;
}
const database = {
  async prepare(input: Record<string,string>, user: { id: string; email: string }) {
    return rest('rpc/vetslot_prepare_mobile_checkout', { p_id: input.checkoutId, p_owner_id: user.id,
      p_pet_id: input.petId, p_slot_id: input.slotId, p_owner_email: user.email,
      p_owner_name: input.ownerName, p_owner_phone: input.ownerPhone });
  },
  async get(id: string) { return (await rest(`vetslot_mobile_checkouts?id=eq.${id}&limit=1`))[0] || null; },
  async reservation(id: string) { return (await rest(`vetslot_reservations?select=id,status,square_refund_status&id=eq.${id}&limit=1`))[0] || null; },
  attach(id: string, paymentId: string) { return rest('rpc/vetslot_attach_mobile_payment', { p_id: id, p_payment_id: paymentId }); },
  hold(id: string) { return rest('rpc/vetslot_hold_mobile_reservation', { p_id: id }); },
  finish(id: string, captured: boolean) { return rest('rpc/vetslot_finish_square_reservation', { p_square_payment_id: id, p_captured: captured }); },
  mark(id: string, status: string) {
    // Terminal states never regress because a late event arrives.
    return rest(`vetslot_mobile_checkouts?id=eq.${id}&status=eq.pending`, { status }, 'PATCH');
  },
};
const square = {
  async createPayment(body: unknown) { return (await squareRequest('/payments', body)).payment; },
  async getPayment(id: string) { return (await squareRequest(`/payments/${encodeURIComponent(id)}`)).payment; },
  async completePayment(id: string) { return (await squareRequest(`/payments/${encodeURIComponent(id)}/complete`, {})).payment; },
  async cancelPayment(id: string) { return (await squareRequest(`/payments/${encodeURIComponent(id)}/cancel`, {})).payment; },
};
const service = createMobileCheckoutService({ square, database, locationId });

async function validSignature(request: Request, body: string) {
  const key = env('SQUARE_MOBILE_WEBHOOK_SIGNATURE_KEY');
  const url = env('SQUARE_MOBILE_WEBHOOK_URL');
  const signature = request.headers.get('x-square-hmacsha256-signature') || '';
  if (!key || !url || !signature) return false;
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(url + body)));
  const expected = btoa(String.fromCharCode(...bytes));
  if (signature.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async request => {
  const path = new URL(request.url).pathname;
  if (path.endsWith('/webhook')) {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const body = await request.text();
    if (!await validSignature(request, body)) return json({ error: 'Invalid signature' }, 403);
    try {
      const event = JSON.parse(body);
      const paymentId = event.data?.object?.payment?.id;
      if (event.type === 'payment.updated' && paymentId && UUID.test(event.data.object.payment.reference_id || '')) {
        const tracked = await database.get(event.data.object.payment.reference_id);
        if (tracked) await service.reconcile(await square.getPayment(paymentId));
      }
      if (event.type === 'refund.updated' && event.data?.object?.refund?.id) {
        const refund = (await squareRequest(`/refunds/${encodeURIComponent(event.data.object.refund.id)}`)).refund;
        const [reservation] = await rest(`vetslot_reservations?square_payment_id=eq.${encodeURIComponent(refund.payment_id)}&limit=1`);
        if (reservation) {
          if (refund.location_id !== locationId || refund.amount_money?.amount !== 2500 || refund.amount_money?.currency !== 'CAD') throw new Error('Refund mismatch');
          await rest('rpc/vetslot_record_square_refund', { p_square_payment_id: refund.payment_id, p_refund_id: refund.id, p_refund_status: refund.status });
        }
      }
      return json({ ok: true });
    } catch { return json({ error: 'Reconciliation pending' }, 503); }
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: json({}).headers });
  const origin = request.headers.get('origin');
  if (origin && origin !== siteOrigin && !(sandbox && /^http:\/\/localhost(:\d+)?$/.test(origin))) return json({ error: 'Origin not allowed' }, 403);
  if (request.method === 'GET' && path.endsWith('/config')) return json({ enabled: configured, applicationId: configured ? applicationId : '',
    sandbox, locationId: configured ? locationId : '', amountCents: 2500, currency: 'CAD',
    merchantId: env('SQUARE_APPLE_PAY_READY') === 'true' ? env('APPLE_PAY_MERCHANT_ID') : '' });
  if (!['GET','POST'].includes(request.method)) return json({ error: 'Method not allowed' }, 405);
  const token = request.headers.get('authorization') || '';
  if (!/^Bearer .+/i.test(token)) return json({ error: 'Sign in to continue.', retrySafe: true }, 401);
  const auth = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: env('SUPABASE_ANON_KEY'), Authorization: token }, signal: AbortSignal.timeout(10000) });
  if (!auth.ok) return json({ error: 'Sign in to continue.', retrySafe: true }, 401);
  const user = await auth.json();
  try {
    if (request.method === 'GET') {
      const id = new URL(request.url).searchParams.get('checkoutId') || '';
      if (!UUID.test(id)) return json({ error: 'Invalid checkout reference.' }, 400);
      return json(await service.status(id, user.id));
    }
    if (!configured) return json({ error: 'Payments are not available yet.', retrySafe: true }, 503);
    const body = await request.text();
    if (body.length > 8192) return json({ error: 'Request too large.', retrySafe: true }, 413);
    const result = await service.checkout(JSON.parse(body), user);
    return json(result, result.status === 'pending' ? 202 : 200);
  } catch (error) {
    return json({ error: error instanceof CheckoutError ? error.message : 'Payment status needs checking. Keep your checkout reference and contact support.', retrySafe: error instanceof CheckoutError && error.status < 500 }, error instanceof CheckoutError ? error.status : 503);
  }
});
