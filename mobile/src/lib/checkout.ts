import * as Crypto from 'expo-crypto';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config';
import { supabase } from './supabase';

export type CheckoutConfig = { enabled: boolean; applicationId: string; locationId: string; sandbox: boolean; merchantId: string; amountCents: number; currency: string };
export type PaymentStatus = 'pending' | 'confirmed' | 'failed' | 'cancelled' | 'refunded' | 'refund_pending';
export type CheckoutResult = { status: PaymentStatus; checkoutId: string; reservationId?: string; message?: string };
export type SavedCheckout = { checkoutId: string; slotId: string; petId: string; submitted?: boolean };
const endpoint = `${SUPABASE_URL}/functions/v1/mobile-checkout`;
export class CheckoutRequestError extends Error { constructor(message: string, public status: number, public retrySafe = false) { super(message); } }

async function request(path: string, body?: unknown) {
  const { data: { session } } = await supabase.auth.getSession();
  const response = await fetch(endpoint + path, {
    method: body ? 'POST' : 'GET',
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(25000),
  });
  const result = await response.json();
  if (!response.ok) throw new CheckoutRequestError(result.error || 'Checkout is temporarily unavailable.', response.status, result.retrySafe === true);
  return result;
}
export const getCheckoutConfig = (): Promise<CheckoutConfig> => request('/config');
export const getCheckoutStatus = (id: string): Promise<CheckoutResult> => request(`?checkoutId=${encodeURIComponent(id)}`);
export const submitCheckout = (attempt: SavedCheckout, sourceId: string, ownerName: string, ownerPhone: string): Promise<CheckoutResult> => request('', { ...attempt, sourceId, ownerName: ownerName.trim(), ownerPhone: ownerPhone.trim() });
const storageKey = (ownerId: string) => `emptyslot.pending-checkout.${ownerId}`;
export function saveCheckout(ownerId: string, slotId: string, petId: string): SavedCheckout {
  const saved = { checkoutId: Crypto.randomUUID(), slotId, petId, submitted: false };
  localStorage.setItem(storageKey(ownerId), JSON.stringify(saved));
  return saved;
}
export function readCheckout(ownerId: string): SavedCheckout | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(ownerId)) || 'null');
    return value && ['checkoutId','slotId','petId'].every(key => typeof value[key] === 'string') ? value : null;
  } catch { return null; }
}
export function clearCheckout(ownerId: string) { localStorage.removeItem(storageKey(ownerId)); }

export function markCheckoutSubmitted(ownerId: string, attempt: SavedCheckout) { localStorage.setItem(storageKey(ownerId), JSON.stringify({ ...attempt, submitted: true })); }
