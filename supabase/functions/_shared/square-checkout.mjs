export const DEPOSIT_CENTS = 2500;
export const CURRENCY = 'CAD';

export class CheckoutError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function requiredText(value, label, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new CheckoutError(`${label} is required`);
  }
  return value.trim();
}

export function validateCheckout(input) {
  if (!input || typeof input !== 'object') throw new CheckoutError('Invalid checkout request');
  const slotId = requiredText(input.slotId, 'Slot ID', 36);
  const checkoutId = requiredText(input.checkoutId, 'Checkout ID', 36);
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(slotId) ||
      !/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(checkoutId)) {
    throw new CheckoutError('Invalid slot or checkout ID');
  }
  const sourceId = requiredText(input.sourceId, 'Square card token', 200);
  const petName = requiredText(input.petName, 'Pet name');
  const petSpecies = requiredText(input.petSpecies, 'Pet species', 3);
  if (!['dog', 'cat'].includes(petSpecies)) throw new CheckoutError('Pet species must be dog or cat');
  const ownerName = requiredText(input.ownerName, 'Owner name');
  const ownerEmail = requiredText(input.ownerEmail, 'Email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) throw new CheckoutError('Invalid email');
  const ownerPhone = requiredText(input.ownerPhone, 'Phone', 50);
  return { slotId, checkoutId, sourceId, petName, petSpecies, ownerName, ownerEmail, ownerPhone };
}

export function verifySquarePayment(payment, slotId, locationId, allowedStatuses = ['APPROVED']) {
  if (!payment || !allowedStatuses.includes(payment.status) ||
      payment.amount_money?.amount !== DEPOSIT_CENTS ||
      payment.amount_money?.currency !== CURRENCY ||
      payment.location_id !== locationId || payment.reference_id !== slotId ||
      payment.source_type !== 'CARD' || !/^[A-Za-z0-9_-]{5,100}$/.test(payment.id || '')) {
    throw new CheckoutError('Square payment did not match this booking', 502);
  }
}

export function createCheckoutService({ square, database, locationId }) {
  async function reconcile(paymentId) {
    const payment = await square.getPayment(paymentId);
    const reservation = await database.getByPayment(paymentId);
    if (!reservation) return { status: 'untracked' };
    verifySquarePayment(payment, reservation.slot_id, locationId,
      ['APPROVED', 'COMPLETED', 'CANCELED', 'FAILED']);
    if (payment.status === 'COMPLETED') {
      const reservationId = await database.finish(paymentId, true);
      return { status: 'confirmed', reservationId };
    }
    if (['CANCELED', 'FAILED'].includes(payment.status)) {
      await database.finish(paymentId, false);
      return { status: 'cancelled' };
    }
    return { status: 'pending' };
  }

  async function checkout(rawInput) {
    const input = validateCheckout(rawInput);
    const slot = await database.getSlot(input.slotId);
    if (!slot || slot.status !== 'open' || Number(slot.deposit_amount) !== 25 ||
        slot.booked_count >= slot.capacity ||
        !['both', input.petSpecies].includes(slot.species)) {
      throw new CheckoutError('This slot is no longer available', 409);
    }
    let payment;
    try {
      payment = await square.createPayment({
        source_id: input.sourceId,
        idempotency_key: input.checkoutId,
        amount_money: { amount: DEPOSIT_CENTS, currency: CURRENCY },
        location_id: locationId,
        reference_id: input.slotId,
        buyer_email_address: input.ownerEmail,
        autocomplete: false,
        delay_action: 'CANCEL',
      });
    } catch (error) {
      // A lost CreatePayment response may still have authorized the card.
      await square.cancelByIdempotencyKey(input.checkoutId).catch(() => {});
      throw new CheckoutError('Payment authorization could not be confirmed. Please contact support before trying again.', 502);
    }
    try {
      verifySquarePayment(payment, input.slotId, locationId, ['APPROVED', 'COMPLETED']);
    } catch (error) {
      if (payment?.status === 'APPROVED' && payment.id) {
        await square.cancelPayment(payment.id).catch(() => {});
      }
      throw error;
    }
    let reservationId;
    try {
      reservationId = await database.hold(input, payment.id);
    } catch {
      if (payment.status === 'APPROVED') {
        const cancelled = await square.cancelPayment(payment.id).then(() => true, () => false);
        if (!cancelled) throw new CheckoutError('Booking failed and the card authorization needs review. Contact support before trying again.', 502);
      }
      throw new CheckoutError('The slot could not be reserved. The card authorization was voided.', 409);
    }
    if (payment.status === 'COMPLETED') {
      await database.finish(payment.id, true);
      return { status: 'confirmed', reservationId };
    }
    try {
      const captured = await square.completePayment(payment.id);
      verifySquarePayment(captured, input.slotId, locationId, ['COMPLETED']);
      await database.finish(payment.id, true);
      return { status: 'confirmed', reservationId };
    } catch {
      // A timeout can mean capture succeeded. Never release a seat until Square
      // reports a terminal cancellation or failure.
      try {
        const result = await reconcile(payment.id);
        return { ...result, reservationId: result.status === 'confirmed' ? reservationId : undefined };
      } catch {
        return { status: 'pending', message: 'Payment status is being checked. Contact support before trying again.' };
      }
    }
  }
  return { checkout, reconcile };
}
