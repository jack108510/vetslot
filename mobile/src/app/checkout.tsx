import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ActionButton } from '@/components/action-button';
import { ApplePayButton } from '@/components/apple-pay-button';
import { useAuth } from '@/lib/auth';
import { getOpening, type Opening } from '@/lib/api';
import { listPets, type Pet } from '@/lib/pets';
import { CheckoutRequestError, clearCheckout, getCheckoutConfig, getCheckoutStatus, markCheckoutSubmitted, readCheckout, saveCheckout, submitCheckout, type CheckoutConfig, type CheckoutResult, type SavedCheckout } from '@/lib/checkout';
import { initializePayments, payWithSquare } from '@/lib/square-payments';
import { colors } from '@/lib/theme';

export default function CheckoutScreen() {
  const { slotId } = useLocalSearchParams<{ slotId?: string }>();
  const { session, loading: authLoading } = useAuth();
  const ownerId = session?.user.id;
  const [clock, setClock] = useState(() => Date.now());
  const [slot, setSlot] = useState<Opening | null>(null);
  const [pets, setPets] = useState<Pet[]>([]);
  const [petId, setPetId] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [config, setConfig] = useState<CheckoutConfig | null>(null);
  const [capabilities, setCapabilities] = useState({ card: false, applePay: false });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState<SavedCheckout | null>(null);
  const [result, setResult] = useState<CheckoutResult | null>(null);
  const inFlight = useRef(false);
  const automaticChecks = useRef(0);

  const acceptResult = useCallback((next: CheckoutResult) => {
    setResult(next);
    if (ownerId && next.status !== 'pending') clearCheckout(ownerId);
  }, [ownerId]);

  useFocusEffect(useCallback(() => {
    if (!ownerId) return;
    let active = true;
    void Promise.resolve().then(() => {
    if (!active) return;
    setLoading(true); setError(''); setResult(null); setAttempt(null);
    const pending = readCheckout(ownerId);
    if (pending && !pending.submitted) clearCheckout(ownerId);
    if (pending?.submitted) {
      setAttempt(pending);
      setResult({ status: 'pending', checkoutId: pending.checkoutId });
      void getCheckoutStatus(pending.checkoutId).then(next => { if (active) acceptResult(next); })
        .catch(() => { if (active) setError('Your payment status is still being checked. Do not pay again.'); });
    }
    void Promise.all([slotId ? getOpening(slotId) : Promise.resolve(null), listPets(ownerId), getCheckoutConfig()])
      .then(async ([opening, allPets, settings]) => {
        const available = settings.enabled ? await initializePayments(settings) : { card: false, applePay: false };
        if (!active) return;
        setSlot(opening); setConfig(settings); setCapabilities(available);
        const matching = allPets.filter(pet => pet.species === opening?.species && pet.procedure_type === opening?.procedure_type);
        setPets(matching); setPetId(matching[0]?.id || '');
      }).catch(() => { if (active) setError('Checkout is not available yet. Please try again later.'); })
      .finally(() => { if (active) setLoading(false); });
    });
    return () => { active = false; };
  }, [ownerId, slotId, acceptResult]));

  const checkStatus = useCallback(async () => {
    if (!attempt || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError('');
    try { acceptResult(await getCheckoutStatus(attempt.checkoutId)); }
    catch (cause) { setError(cause instanceof CheckoutRequestError && cause.status === 404 ? 'The request has not been located yet. Keep this reference and contact support before paying again.' : 'Could not verify payment yet. Keep this reference and try checking again.'); }
    finally { inFlight.current = false; setBusy(false); }
  }, [attempt, acceptResult]);

  useEffect(() => {
    if (result?.status !== 'pending' || busy || automaticChecks.current >= 15) return;
    const timer = setTimeout(() => { automaticChecks.current += 1; void checkStatus(); }, 4000);
    return () => clearTimeout(timer);
  }, [result, busy, checkStatus]);

  async function pay(method: 'card' | 'applePay') {
    if (!ownerId || !slotId || !config?.enabled || !petId || inFlight.current || result?.status === 'pending') return;
    if (!name.trim() || name.trim().length > 200 || !phone.trim() || phone.trim().length > 50 || !consent) {
      setError('Enter your name and phone number, and confirm the payment details.'); return;
    }
    inFlight.current = true; setBusy(true); setError('');
    let saved: SavedCheckout | null = null;
    let submitted = false;
    try {
      saved = saveCheckout(ownerId, slotId, petId); setAttempt(saved);
      const next = await payWithSquare(method, async nonce => {
        submitted = true;
        markCheckoutSubmitted(ownerId, saved!);
        return submitCheckout(saved!, nonce, name, phone);
      });
      if (next) acceptResult(next);
      else { clearCheckout(ownerId); setAttempt(null); }
    } catch (cause) {
      if (cause instanceof CheckoutRequestError && cause.retrySafe && saved) {
        clearCheckout(ownerId);
        setResult({ status: 'failed', checkoutId: saved.checkoutId, message: cause.message });
      } else if (submitted && saved) {
        setResult({ status: 'pending', checkoutId: saved.checkoutId });
        setError('Payment status needs checking. Do not pay again while it is pending.');
      } else {
        clearCheckout(ownerId); setAttempt(null);
        setError(cause instanceof Error ? cause.message : 'Could not open payment. Please try again.');
      }
    } finally { inFlight.current = false; setBusy(false); }
  }

  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (authLoading || (ownerId && loading)) return <ActivityIndicator style={{ marginTop: 60 }} color={colors.green} />;
  if (!session) return <View style={styles.content}><Text style={styles.title}>Sign in to book.</Text><Text style={styles.body}>Your account keeps your pets, payment status, and booking together.</Text><ActionButton title="Sign up or log in" href={{ pathname: '/auth', params: { slotId } }} /></View>;
  if (result && result.status !== 'failed') return <ScrollView contentContainerStyle={styles.content}>
    <Text style={styles.title}>{result.status === 'confirmed' ? 'You’re booked.' : result.status === 'pending' ? 'Checking your payment.' : result.status === 'refunded' ? 'Your payment was refunded.' : result.status === 'refund_pending' ? 'Your refund is pending.' : 'Booking cancelled.'}</Text>
    <Text style={styles.body}>{result.status === 'confirmed' ? 'Your $25 CAD EmptySlot payment is confirmed. The clinic will arrange your appointment details and collect its full procedure price separately.' : result.status === 'pending' ? 'We have not confirmed your appointment yet. Keep this reference and check the status before trying another payment.' : 'Check My bookings for your appointment and refund status.'}</Text>
    <Text selectable style={styles.reference}>Checkout reference: {result.checkoutId}</Text>
    {result.reservationId ? <Text selectable style={styles.reference}>Booking reference: {result.reservationId}</Text> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {result.status === 'pending' ? <ActionButton title={busy ? 'Checking…' : 'Check payment status'} disabled={busy} onPress={() => void checkStatus()} /> : null}
    <ActionButton title="My bookings" href="/my-bookings" secondary />
  </ScrollView>;

  const available = slot?.status === 'open' && slot.available_until && new Date(slot.available_until).getTime() > clock && slot.booked_count < slot.capacity;
  return <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <Text style={styles.title}>Review your appointment.</Text>
    {slot ? <View style={styles.card}><Text style={styles.cardTitle}>{slot.clinic?.name}</Text><Text style={styles.body}>{slot.date} · {slot.procedure_type} · {slot.species}</Text><Text style={styles.body}>Clinic procedure price: ${Number(slot.price).toFixed(2)} CAD, paid separately to the clinic.</Text><Text style={styles.amount}>Pay EmptySlot today: $25.00 CAD</Text><Text style={styles.body}>This deposit is separate from the clinic’s bill and will not be deducted from its procedure price.</Text></View> : <Text style={styles.body}>This opening could not be found.</Text>}
    {result?.status === 'failed' ? <Text accessibilityRole="alert" style={styles.error}>{result.message || 'Payment failed or the authorization was voided. No booking was confirmed.'}</Text> : null}
    {!config?.enabled ? <Text style={styles.body}>Payments are not available yet.</Text> : !capabilities.card ? <Text style={styles.body}>Checkout requires the updated iOS or Android app.</Text> : !available ? <Text style={styles.body}>This opening is no longer available.</Text> : <>
      {config.sandbox ? <Text style={styles.sandbox}>Sandbox checkout — test payments only.</Text> : null}
      <Text style={styles.label}>Choose your pet</Text>
      {pets.length ? pets.map(pet => <Pressable key={pet.id} accessibilityRole="radio" accessibilityState={{ checked: petId === pet.id }} onPress={() => setPetId(pet.id)} style={[styles.pet, petId === pet.id && styles.selected]}><Text style={styles.body}>{pet.name}</Text></Pressable>) : <><Text style={styles.body}>Add a pet matching this procedure and species before paying.</Text><ActionButton title="Add a pet" href="/pets" secondary /></>}
      {petId ? <View style={styles.card}><Text style={styles.cardTitle}>Pet notes</Text><Text style={styles.body}>{pets.find(pet => pet.id === petId)?.share_care_notes ? 'You enabled sharing for this pet. The saved profile, weight, symptoms, history and care needs will be copied to this clinic’s booking when checkout starts.' : 'Your pet’s additional profile and care notes will stay private. Only basic booking details are shared.'}</Text><ActionButton title="Review or edit pet details" href="/pets" secondary /></View> : null}
      <Text style={styles.label}>Your name</Text><TextInput accessibilityLabel="Your name" autoComplete="name" style={styles.input} value={name} onChangeText={setName} maxLength={200} />
      <Text style={styles.label}>Phone number</Text><TextInput accessibilityLabel="Phone number" autoComplete="tel" keyboardType="phone-pad" style={styles.input} value={phone} onChangeText={setPhone} maxLength={50} />
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent }} onPress={() => setConsent(!consent)} style={styles.card}><Text style={styles.body}>{consent ? '✓ ' : '□ '}I understand I pay $25 CAD to EmptySlot now, plus the full clinic procedure price separately.</Text></Pressable>
      {capabilities.applePay ? <ApplePayButton disabled={busy || !consent || !petId} onPress={() => void pay('applePay')} /> : null}
      <ActionButton title={busy ? 'Processing…' : 'Pay $25.00 CAD by card'} disabled={busy || !consent || !petId} onPress={() => void pay('card')} />
    </>}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <Text style={styles.note}>An appointment is confirmed only after the payment is verified. Contact jack@vetinc.ca with your reference if a payment stays pending.</Text>
  </ScrollView></KeyboardAvoidingView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 24, paddingBottom: 60, width: '100%', maxWidth: 640, alignSelf: 'center', gap: 16 },
  title: { color: colors.navy, fontSize: 30, fontWeight: '900', letterSpacing: -1 }, body: { color: colors.muted, fontSize: 16, lineHeight: 24 },
  card: { padding: 20, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, gap: 12 }, cardTitle: { fontSize: 20, fontWeight: '800', color: colors.navy },
  amount: { color: colors.darkGreen, fontSize: 20, fontWeight: '800' }, label: { color: colors.navy, fontSize: 16, fontWeight: '700', marginTop: 8 },
  input: { padding: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, borderRadius: 14, fontSize: 16, color: colors.navy },
  pet: { padding: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.white }, selected: { borderColor: colors.darkGreen, backgroundColor: colors.mint },
  error: { color: colors.danger, fontSize: 16, lineHeight: 24 }, note: { color: colors.muted, fontSize: 14, lineHeight: 21 }, reference: { color: colors.navy, fontSize: 14, lineHeight: 21 },
  sandbox: { color: colors.darkGreen, fontSize: 16, fontWeight: '700', padding: 16, backgroundColor: colors.mint, borderRadius: 14 },
});
