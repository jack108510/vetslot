// Cancelling a slot requires the clinic owner's session. Square refunds are
// requested only for this slot's captured payments; failed refunds remain
// visible in the database for support follow-up.
export {};
const env = (name: string) => Deno.env.get(name.startsWith('SQUARE_') || name === 'APPLE_PAY_MERCHANT_ID' ? `EMPTY_SLOT_${name}` : name) || '';
const supabaseUrl = env('SUPABASE_URL');
const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
const publicKey = env('SUPABASE_ANON_KEY');
const squareToken = env('SQUARE_ACCESS_TOKEN');
const squareLocation = env('SQUARE_LOCATION_ID');
const squareBase = env('SQUARE_ENVIRONMENT') === 'sandbox'
  ? 'https://connect.squareupsandbox.com/v2' : 'https://connect.squareup.com/v2';
const siteOrigin = env('EMPTY_SLOT_ORIGIN') || 'https://emptyslot.ca';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': siteOrigin,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin',
  } });
}

async function database(path: string, method = 'GET', body?: unknown) {
  const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    method, headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error('Database operation failed');
  return response.json();
}

async function square(path: string, method = 'GET', body?: unknown) {
  const response = await fetch(squareBase + path, { method, headers: {
    Authorization: `Bearer ${squareToken}`, 'Square-Version': '2026-09-16',
    'Content-Type': 'application/json',
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.errors?.length) throw new Error('Square operation failed');
  return result;
}

async function stripeRefund(paymentIntentId: string, reservationId: string) {
  const secret = env('STRIPE_SECRET_KEY');
  if (!secret) throw new Error('Legacy refund credentials missing');
  const body = new URLSearchParams({ payment_intent: paymentIntentId, reason: 'requested_by_customer' });
  const response = await fetch('https://api.stripe.com/v1/refunds', { method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Idempotency-Key': reservationId,
      'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!response.ok) throw new Error('Legacy refund failed');
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: json({}).headers });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (request.headers.get('origin') && request.headers.get('origin') !== siteOrigin) {
    return json({ error: 'Origin not allowed' }, 403);
  }
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
  if (!token || !supabaseUrl || !serviceKey || !publicKey) return json({ error: 'Unauthorized' }, 401);
  const auth = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: publicKey, Authorization: `Bearer ${token}` },
  });
  if (!auth.ok) return json({ error: 'Unauthorized' }, 401);
  const user = await auth.json();
  let slotId: string;
  try { slotId = (await request.json()).slot_id; }
  catch { return json({ error: 'Invalid request' }, 400); }
  if (typeof slotId !== 'string' || !/^[0-9a-f-]{36}$/i.test(slotId)) {
    return json({ error: 'Invalid slot ID' }, 400);
  }
  try {
    const [slot] = await database(`vetslot_slots?select=id,clinic_id&id=eq.${slotId}&limit=1`);
    if (!slot) return json({ error: 'Slot not found' }, 404);
    const [clinic] = await database(`vetslot_clinics?select=user_id&id=eq.${slot.clinic_id}&limit=1`);
    if (!clinic || clinic.user_id !== user.id) return json({ error: 'Forbidden' }, 403);

    // Close the slot before external refunds so no new reservation can be held.
    await database(`vetslot_slots?id=eq.${slotId}`, 'PATCH', { status: 'cancelled' });
    const reservations = await database(`vetslot_reservations?select=id,status,square_payment_id,stripe_payment_intent_id,deposit_amount,slot_id&slot_id=eq.${slotId}&status=in.(confirmed,pending_capture)`);
    const errors: string[] = [];
    let refundsRequested = 0;
    for (const reservation of reservations) {
      try {
        if (reservation.square_payment_id) {
          if (!squareToken || !squareLocation) throw new Error('Square unavailable');
          const payment = (await square(`/payments/${encodeURIComponent(reservation.square_payment_id)}`)).payment;
          const [mobileAttempt] = await database(`vetslot_mobile_checkouts?select=id&square_payment_id=eq.${encodeURIComponent(reservation.square_payment_id)}&slot_id=eq.${slotId}&limit=1`);
          if (payment?.location_id !== squareLocation || ![slotId, mobileAttempt?.id].includes(payment?.reference_id) ||
              payment?.amount_money?.amount !== 2500 || payment?.amount_money?.currency !== 'CAD') {
            throw new Error('Payment mismatch');
          }
          if (payment.status === 'APPROVED') {
            await square(`/payments/${encodeURIComponent(payment.id)}/cancel`, 'POST', {});
            await database('rpc/vetslot_finish_square_reservation', 'POST', {
              p_square_payment_id: payment.id, p_captured: false,
            });
          } else if (payment.status === 'COMPLETED') {
            const refund = (await square('/refunds', 'POST', {
              idempotency_key: reservation.id, payment_id: payment.id,
              amount_money: { amount: 2500, currency: 'CAD' }, reason: 'Clinic cancelled appointment',
            })).refund;
            if (!refund?.id || !['PENDING', 'COMPLETED'].includes(refund.status)) {
              throw new Error('Refund not accepted');
            }
            await database('rpc/vetslot_record_square_refund', 'POST', {
              p_square_payment_id: payment.id, p_refund_id: refund.id,
              p_refund_status: refund.status,
            });
            refundsRequested++;
          } else if (payment.status === 'CANCELED') {
            await database('rpc/vetslot_finish_square_reservation', 'POST', {
              p_square_payment_id: payment.id, p_captured: false,
            });
          } else throw new Error('Payment state needs review');
        } else if (reservation.stripe_payment_intent_id) {
          await stripeRefund(reservation.stripe_payment_intent_id, reservation.id);
          await database(`vetslot_reservations?id=eq.${reservation.id}`, 'PATCH', { status: 'cancelled' });
          refundsRequested++;
        } else {
          await database(`vetslot_reservations?id=eq.${reservation.id}`, 'PATCH', { status: 'cancelled' });
        }
      } catch {
        errors.push(reservation.id);
      }
    }
    return json({ slotCancelled: true, refundsRequested, reservationsNeedingReview: errors },
      errors.length ? 409 : 200);
  } catch {
    return json({ error: 'Cancellation could not be completed' }, 503);
  }
});
