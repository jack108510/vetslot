import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/action-button';
import { getMyClinic, listBookings, reportBookingOutcome, type Booking } from '@/lib/clinic';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

function edmontonToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Edmonton', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export default function BookingsScreen() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function load() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Please log in.');
    const clinic = await getMyClinic(user.id);
    if (!clinic) throw new Error('Clinic approval is required.');
    return listBookings(clinic.id);
  }

  useEffect(() => {
    let mounted = true;
    void load().then(rows => { if (mounted) setBookings(rows); })
      .catch(cause => { if (mounted) setError(cause instanceof Error ? cause.message : 'Bookings are unavailable.'); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);

  function confirmOutcome(booking: Booking, outcome: 'completed' | 'no_show') {
    const noShow = outcome === 'no_show';
    Alert.alert(noShow ? 'Report no-show?' : 'Mark complete?',
      noShow
        ? `Report ${booking.pet_name} as a no-show? This records $25 owed to your clinic for review; it does not send a payout yet.`
        : `Mark ${booking.pet_name}'s appointment complete?`, [
        { text: 'Keep booking', style: 'cancel' },
        { text: noShow ? 'Report no-show' : 'Mark complete', onPress: () => void (async () => {
          setBusyId(booking.id); setError('');
          try { await reportBookingOutcome(booking.id, outcome); setBookings(await load()); }
          catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update this booking.'); }
          finally { setBusyId(null); }
        })() },
      ]);
  }

  const today = edmontonToday();
  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <Text style={styles.eyebrow}>YOUR CLINIC</Text><Text style={styles.title}>Bookings</Text>
    <Text style={styles.subtitle}>Review appointments and record completed visits or no-shows after the scheduled day.</Text>
    {loading ? <ActivityIndicator color={colors.green} /> : bookings.length ? bookings.map(booking => <View key={booking.id} style={styles.card}>
      <Text style={styles.cardTitle}>{booking.pet_name}</Text>
      <Text style={styles.body}>Owner: {booking.owner_name}</Text>
      <Text style={styles.body}>Surgery date: {booking.surgeryDate}</Text>
      <Text style={styles.body}>Status: {booking.status.replaceAll('_', ' ')}</Text>
      {booking.pet_care_details ? <View style={styles.card}><Text style={styles.cardTitle}>Shared pet profile</Text>
        <Text style={styles.body}>{[booking.pet_care_details.breed, booking.pet_care_details.sex, booking.pet_care_details.age_years != null ? `${booking.pet_care_details.age_years} years` : null, booking.pet_care_details.weight_kg != null ? `${booking.pet_care_details.weight_kg} kg` : null].filter(Boolean).join(' · ')}</Text>
        {(['care_needs', 'symptoms', 'medical_history'] as const).map(key => booking.pet_care_details?.[key] ? <Text key={key} style={styles.body}>{key === 'care_needs' ? 'Care needs' : key === 'symptoms' ? 'Symptoms' : 'History, medications and allergies'}: {booking.pet_care_details[key]}</Text> : null)}
        <Text style={styles.body}>Owner-provided details at checkout. Confirm these with the owner before treatment.</Text>
      </View> : <Text style={styles.body}>No additional pet notes shared.</Text>}
      {booking.payableStatus ? <Text style={styles.payable}>$25 no-show amount: {booking.payableStatus.replaceAll('_', ' ')}. A payout has not been sent unless marked paid.</Text> : null}
      {booking.status === 'confirmed' && booking.surgeryDate <= today ? <View style={styles.actions}>
        <ActionButton title={busyId === booking.id ? 'Saving…' : 'Mark complete'} disabled={!!busyId} onPress={() => confirmOutcome(booking, 'completed')} />
        {booking.surgeryDate < today ? <ActionButton title="Report no-show" secondary disabled={!!busyId} onPress={() => confirmOutcome(booking, 'no_show')} /> : null}
      </View> : null}
    </View>) : <View style={styles.card}><Text style={styles.body}>No bookings yet.</Text></View>}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <ActionButton title="Refresh bookings" secondary onPress={() => void load().then(setBookings).catch(cause => setError(cause instanceof Error ? cause.message : 'Could not refresh bookings.'))} />
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 24, paddingBottom: 60, maxWidth: 620, width: '100%', alignSelf: 'center', gap: 12 }, eyebrow: { color: colors.darkGreen, fontSize: 11, fontWeight: '900', letterSpacing: 1.5, marginBottom: 12 }, title: { color: colors.navy, fontSize: 31, fontWeight: '900', letterSpacing: -1 }, subtitle: { color: colors.muted, fontSize: 15, lineHeight: 23, marginBottom: 12 }, card: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 17, padding: 19, gap: 7 }, cardTitle: { color: colors.navy, fontSize: 17, fontWeight: '800' }, body: { color: colors.muted, fontSize: 14, lineHeight: 21 }, payable: { color: colors.darkGreen, fontSize: 13, lineHeight: 20, marginTop: 5 }, actions: { gap: 8, marginTop: 10 }, error: { color: colors.danger, fontSize: 14 },
});
