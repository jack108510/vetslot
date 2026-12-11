import { CheckoutError, DEPOSIT_CENTS, CURRENCY } from './square-checkout.mjs';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function validateMobileInput(input) {
  if (!input || !['checkoutId','slotId','petId'].every(key => typeof input[key] === 'string' && UUID.test(input[key]))) {
    throw new CheckoutError('Choose an opening and one of your pets.');
  }
  for (const [key, max] of [['sourceId',200],['ownerName',200],['ownerPhone',50]]) {
    if (typeof input[key] !== 'string' || !input[key].trim() || input[key].length > max) throw new CheckoutError('Complete your name and phone number.');
  }
  return input;
}

export function verifyMobilePayment(payment, attempt, locationId) {
  if (!payment || payment.reference_id !== attempt.id || payment.location_id !== locationId ||
      payment.amount_money?.amount !== DEPOSIT_CENTS || payment.amount_money?.currency !== CURRENCY ||
      payment.source_type !== 'CARD' || !/^[A-Za-z0-9_-]{5,100}$/.test(payment.id || '') ||
      !['APPROVED','COMPLETED','CANCELED','FAILED'].includes(payment.status)) {
    throw new CheckoutError('Payment needs support review.', 502);
  }
}

export function createMobileCheckoutService({ square, database, locationId }) {
  async function advance(attempt, payment) {
    verifyMobilePayment(payment, attempt, locationId);
    await database.attach(attempt.id, payment.id);
    if (['CANCELED','FAILED'].includes(payment.status)) {
      if (attempt.reservation_id) await database.finish(payment.id, false);
      await database.mark(attempt.id, 'failed');
      return status(attempt.id, attempt.owner_id, false);
    }
    // The database transaction is idempotent and links the reservation to the
    // authenticated owner. Parallel webhook/request handling holds one seat.
    try { await database.hold(attempt.id); }
    catch {
      if (payment.status === 'APPROVED') {
        const voided = await square.cancelPayment(payment.id);
        verifyMobilePayment(voided, attempt, locationId);
        if (voided.status !== 'CANCELED') return { status: 'pending', checkoutId: attempt.id };
        await database.mark(attempt.id, 'failed');
        return { status: 'failed', checkoutId: attempt.id, message: 'The opening was unavailable. Your card authorization was voided.' };
      }
      // Never claim a captured charge was voided or permit another payment.
      return { status: 'pending', checkoutId: attempt.id };
    }
    if (payment.status === 'APPROVED') {
      try { payment = await square.completePayment(payment.id); }
      catch { payment = await square.getPayment(payment.id); }
      verifyMobilePayment(payment, attempt, locationId);
    }
    if (payment.status === 'COMPLETED') {
      await database.finish(payment.id, true);
      await database.mark(attempt.id, 'confirmed');
    } else if (['CANCELED','FAILED'].includes(payment.status)) {
      await database.finish(payment.id, false);
      await database.mark(attempt.id, 'failed');
    }
    return status(attempt.id, attempt.owner_id, false);
  }

  async function status(id, ownerId, reconcile = true) {
    const attempt = await database.get(id);
    if (!attempt || attempt.owner_id !== ownerId) throw new CheckoutError('Checkout not found.', 404);
    if (reconcile && attempt.status === 'pending' && attempt.square_payment_id) {
      try { return await advance(attempt, await square.getPayment(attempt.square_payment_id)); }
      catch { /* Keep the attempt pending until verified by Square. */ }
    }
    const reservation = attempt.reservation_id ? await database.reservation(attempt.reservation_id) : null;
    const refunded = reservation?.square_refund_status;
    return {
      checkoutId: id,
      status: refunded === 'COMPLETED' ? 'refunded' : refunded === 'PENDING' ? 'refund_pending'
        : reservation?.status === 'cancelled' ? 'cancelled' : attempt.status,
      reservationId: attempt.reservation_id || undefined,
      amountCents: DEPOSIT_CENTS, currency: CURRENCY,
    };
  }

  async function checkout(raw, user) {
    if (!user?.id || !user?.email || !user.email_confirmed_at) throw new CheckoutError('Verify your email and sign in before paying.', 401);
    const input = validateMobileInput(raw);
    const { created, attempt } = await database.prepare(input, user);
    if (!created) return status(attempt.id, user.id);
    let payment;
    try {
      payment = await square.createPayment({ source_id: input.sourceId, idempotency_key: input.checkoutId,
        amount_money: { amount: DEPOSIT_CENTS, currency: CURRENCY }, location_id: locationId,
        reference_id: attempt.id, buyer_email_address: user.email, autocomplete: false, delay_action: 'CANCEL' });
    } catch (error) {
      if (error.definitive) {
        await database.mark(attempt.id, 'failed');
        return { status: 'failed', checkoutId: attempt.id, message: 'The payment was declined. No booking was made.' };
      }
      // A lost authorization response is recovered by the signed webhook using
      // reference_id. Never submit a new token while this attempt is pending.
      return { status: 'pending', checkoutId: attempt.id };
    }
    try { return await advance(attempt, payment); }
    catch { return { status: 'pending', checkoutId: attempt.id }; }
  }

  async function reconcile(payment) {
    if (!UUID.test(payment?.reference_id || '')) return;
    const attempt = await database.get(payment.reference_id);
    if (!attempt) return;
    if (attempt.status !== 'pending') return status(attempt.id, attempt.owner_id, false);
    return advance(attempt, payment);
  }
  return { checkout, status, reconcile };
}
