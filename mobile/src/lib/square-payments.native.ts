import { Platform, TurboModuleRegistry } from 'react-native';
import type { CheckoutConfig, CheckoutResult } from './checkout';

export async function initializePayments(config: CheckoutConfig): Promise<{ card: boolean; applePay: boolean }> {
  if (!TurboModuleRegistry.get('SQIPCore')) return { card: false, applePay: false };
  const { SQIPCore, SQIPApplePay } = await import('react-native-square-in-app-payments');
  SQIPCore.setSquareApplicationId(config.applicationId);
  let applePay = false;
  if (Platform.OS === 'ios' && config.merchantId) {
    try { SQIPApplePay.initializeApplePay(config.merchantId); applePay = await SQIPApplePay.canUseApplePay(); }
    catch { /* Card payment remains available if the wallet is not configured. */ }
  }
  return { card: true, applePay };
}

export async function payWithSquare(method: 'card' | 'applePay', charge: (nonce: string) => Promise<CheckoutResult>): Promise<CheckoutResult | null> {
  const { SQIPCardEntry, SQIPApplePay, ApplePayNonceSuccessState, PaymentType } = await import('react-native-square-in-app-payments');
  return new Promise((resolve, reject) => {
    let result: CheckoutResult | undefined;
    let chargeError: unknown;
    // Once a token has reached our server, close the native sheet even when the
    // result is pending. Never let a native retry create a second attempt.
    const process = async (nonce: string) => {
      try { result = await charge(nonce); }
      catch (error) { chargeError = error; }
    };
    const finish = () => { if (chargeError) reject(chargeError); else resolve(result || null); };
    if (method === 'card') {
      try {
        SQIPCardEntry.startCardEntryFlow(true, async details => {
          if (!details.nonce) throw new Error('Square did not return a payment token.');
          await process(details.nonce);
          return { success: true, onCardEntryComplete: finish };
        }, finish);
      } catch (error) { reject(error); }
    } else {
      void SQIPApplePay.requestApplePayNonce({ price: '25.00', summaryLabel: 'EmptySlot appointment deposit', countryCode: 'CA', currencyCode: 'CAD', paymentType: PaymentType.PaymentTypeFinal },
        async details => {
          if (!details.nonce) throw new Error('Square did not return a payment token.');
          await process(details.nonce);
          return { state: result?.status === 'confirmed' ? ApplePayNonceSuccessState.Succeeded : ApplePayNonceSuccessState.Failure,
            errorMessage: result?.status === 'pending' || chargeError ? 'Payment status is being checked. Return to EmptySlot before trying again.' : result?.message };
        }, error => { chargeError = new Error(error.message); }, finish).catch(reject);
    }
  });
}
