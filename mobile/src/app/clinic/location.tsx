import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ActionButton } from '@/components/action-button';
import { useAuth } from '@/lib/auth';
import { getMyClinic, saveClinicLocation, type Clinic } from '@/lib/clinic';
import { locateAddress } from '@/lib/location';
import type { Coordinates } from '@/lib/nearby';
import { colors } from '@/lib/theme';

export default function ClinicLocationScreen() {
  const { session, loading: authLoading } = useAuth();
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [loading, setLoading] = useState(true);
  const [address, setAddress] = useState('');
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (authLoading) return;
    let active = true;
    if (!session) return;
    void getMyClinic(session.user.id).then(row => {
      if (!active) return;
      setClinic(row); setAddress(row?.address || '');
      if (row?.latitude != null && row.longitude != null) setCoordinates({ latitude: row.latitude, longitude: row.longitude });
    }).catch(() => { if (active) setError('Could not load your clinic.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [session, authLoading]);

  async function lookup() {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { setCoordinates(await locateAddress(address)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not find the address.'); }
    finally { setBusy(false); }
  }
  async function save() {
    if (!clinic || !coordinates || busy) return;
    setBusy(true); setError(''); setMessage('');
    try { await saveClinicLocation(clinic.id, address, coordinates); setMessage('Clinic location saved. Your openings can now appear in nearby searches.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save clinic location.'); }
    finally { setBusy(false); }
  }
  if (authLoading || (session && loading)) return <ActivityIndicator style={{ marginTop: 60 }} color={colors.green} />;
  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <Text style={styles.title}>Help clients find your clinic.</Text>
    <Text style={styles.body}>Your clinic address is public and is used for approximate distances. Include the street address, city, province and postal code.</Text>
    {clinic ? <>
      <Text style={styles.label}>{clinic.name} · {clinic.city}</Text>
      <TextInput style={styles.input} accessibilityLabel="Clinic street address" value={address} editable={!busy} maxLength={500} onChangeText={value => { setAddress(value); setCoordinates(null); setMessage(''); }} placeholder="Full clinic address" placeholderTextColor="#8999A5" multiline />
      <ActionButton title={busy ? 'Please wait…' : 'Find address'} disabled={busy || address.trim().length < 5} onPress={() => void lookup()} secondary />
      {coordinates ? <View style={styles.card}><Text style={styles.body}>Address: {address}</Text><Text style={styles.body}>Located at {coordinates.latitude.toFixed(5)}, {coordinates.longitude.toFixed(5)}. Check the address before saving.</Text><ActionButton title="Confirm and save clinic location" disabled={busy} onPress={() => void save()} /></View> : null}
    </> : <><Text style={styles.body}>An approved clinic account is required.</Text><ActionButton title="Clinic access" href="/clinic" /></>}
    {message ? <Text accessibilityRole="alert" style={styles.body}>{message}</Text> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </ScrollView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 24, paddingBottom: 60, maxWidth: 640, width: '100%', alignSelf: 'center', gap: 18 },
  title: { color: colors.navy, fontSize: 30, fontWeight: '900' }, body: { color: colors.muted, fontSize: 16, lineHeight: 24 }, label: { color: colors.navy, fontSize: 16, fontWeight: '800' },
  input: { padding: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 14, fontSize: 16, color: colors.navy, backgroundColor: colors.white },
  card: { padding: 20, borderWidth: 1, borderColor: colors.border, borderRadius: 18, gap: 16, backgroundColor: colors.white }, error: { color: colors.danger, fontSize: 16 },
});
