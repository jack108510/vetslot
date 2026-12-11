import type { CheckoutConfig, CheckoutResult } from './checkout';
export async function initializePayments(_config: CheckoutConfig): Promise<{ card: boolean; applePay: boolean }> { return { card: false, applePay: false }; }
export async function payWithSquare(_method: 'card' | 'applePay', _charge: (nonce: string) => Promise<CheckoutResult>): Promise<CheckoutResult | null> { throw new Error('Open checkout in the iOS or Android app.'); }
