import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ActionButton } from '@/components/action-button';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

type Booking = { id: string; status: string; pet_name: string; square_refund_status: string | null;
  slot: { date: string; price: number; clinic: { name: string } | null } | null };
export default function MyBookingsScreen() {
  const { session, loading: authLoading } = useAuth();
  const ownerId = session?.user.id;
  const [rows, setRows] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!ownerId) return;
    setLoading(true); setError('');
    try {
      const { data, error: queryError } = await supabase.from('vetslot_reservations')
        .select('id,status,pet_name,square_refund_status,slot:vetslot_slots(date,price,clinic:vetslot_clinics(name))')
        .eq('owner_id', ownerId).order('created_at', { ascending: false }).limit(50);
      if (queryError) throw queryError;
      setRows((data || []) as unknown as Booking[]);
    } catch { setError('Bookings are temporarily unavailable. Please try again.'); }
    finally { setLoading(false); }
  }, [ownerId]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  if (authLoading) return <ActivityIndicator style={{ marginTop: 50 }} color={colors.green} />;
  if (!session) return <View style={styles.content}><Text style={styles.title}>Your bookings</Text><ActionButton title="Sign up or log in" href="/auth" /></View>;
  return <ScrollView contentContainerStyle={styles.content}>
    <Text style={styles.title}>Your bookings</Text>
    {loading ? <ActivityIndicator color={colors.green} /> : error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : rows.length ? rows.map(row => <View key={row.id} style={styles.card}>
      <Text style={styles.cardTitle}>{row.pet_name} · {row.slot?.clinic?.name || 'Veterinary clinic'}</Text>
      <Text style={styles.body}>{row.slot?.date} · {row.status.replaceAll('_',' ')}</Text>
      <Text style={styles.body}>{row.square_refund_status === 'COMPLETED' ? '$25 CAD refunded.' : row.square_refund_status === 'PENDING' ? '$25 CAD refund pending.' : row.status === 'pending_capture' ? 'Payment is being checked. Do not pay again.' : row.status === 'cancelled' ? 'Booking cancelled. Contact support to check any payment or refund.' : '$25 CAD paid to EmptySlot. Clinic procedure price is separate.'}</Text>
      {row.square_refund_status && ['FAILED','REJECTED'].includes(row.square_refund_status) ? <Text style={styles.error}>Refund needs support review.</Text> : null}
      <Text selectable style={styles.reference}>Booking reference: {row.id}</Text>
    </View>) : <Text style={styles.body}>No bookings yet.</Text>}
    <ActionButton title="Refresh bookings" disabled={loading} secondary onPress={() => void load()} />
    <ActionButton title="Check a pending payment" href="/checkout" secondary />
    <ActionButton title="View current openings" href="/openings" />
    <Text style={styles.body}>For payment help, contact jack@vetinc.ca with your booking or checkout reference.</Text>
  </ScrollView>;
}
const styles = StyleSheet.create({
  content: { padding: 24, paddingBottom: 60, width: '100%', maxWidth: 640, alignSelf: 'center', gap: 18 },
  title: { color: colors.navy, fontSize: 30, fontWeight: '900' }, card: { padding: 20, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, gap: 12 },
  cardTitle: { color: colors.navy, fontSize: 18, fontWeight: '800' }, body: { color: colors.muted, fontSize: 16, lineHeight: 24 }, error: { color: colors.danger, fontSize: 16, lineHeight: 24 }, reference: { color: colors.navy, fontSize: 14, lineHeight: 21 },
});
