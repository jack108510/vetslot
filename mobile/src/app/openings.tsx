import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TextInput, Pressable, View } from 'react-native';

import { ActionButton } from '@/components/action-button';
import { getOpenings, type Opening } from '@/lib/api';
import { currentLocation, locateAddress } from '@/lib/location';
import { clinicDistance, type Coordinates } from '@/lib/nearby';
import { colors } from '@/lib/theme';

function formatDate(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('en-CA', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(year, month - 1, day));
}

function procedureName(value: Opening['procedure_type']) {
  return value === 'both' ? 'Spay or neuter' : value === 'spay' ? 'Spay' : 'Neuter';
}

export default function OpeningsScreen() {
  const [openings, setOpenings] = useState<Opening[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [origin, setOrigin] = useState<Coordinates | null>(null);
  const [radius, setRadius] = useState(25);
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  async function locate(useDevice: boolean) {
    if (locating) return;
    const searchAddress = address.trim();
    setLocating(true); setLocationError('');
    try {
      const coordinates = useDevice ? await currentLocation() : await locateAddress(searchAddress);
      setOrigin(coordinates); setCity(''); setLocationLabel(useDevice ? 'Your current location' : searchAddress);
    } catch (cause) { setLocationError(cause instanceof Error ? cause.message : 'Could not find this location.'); }
    finally { setLocating(false); }
  }
  const withDistances = openings.map(slot => ({ slot, distance: clinicDistance(origin, slot.clinic) }));
  const visible = withDistances.filter(({ slot, distance }) =>
    (!city.trim() || slot.clinic?.city?.toLowerCase().includes(city.trim().toLowerCase())) &&
    (!origin || (distance != null && distance <= radius))
  ).sort((a, b) => origin ? (a.distance ?? Infinity) - (b.distance ?? Infinity) : 0);
  const missingLocations = origin ? withDistances.filter(item => item.distance == null).length : 0;

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    setError('');
    try { setOpenings(await getOpenings()); }
    catch { setError('We could not load openings. Check your connection and try again.'); }
    finally { setLoading(false); setRefreshing(false); }
  }, []);

  useEffect(() => {
    let active = true;
    void getOpenings().then(rows => { if (active) setOpenings(rows); })
      .catch(() => { if (active) setError('We could not load openings. Check your connection and try again.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}>
      <Text style={styles.eyebrow}>AVAILABLE APPOINTMENTS</Text>
      <Text style={styles.title}>Current openings</Text>
      <Text style={styles.subtitle}>Choose an opening to review your pet and payment details.</Text>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Find care near you</Text>
        <Text style={styles.body}>Location is optional. Your coordinates are used on this device to filter openings and are not sent to clinics.</Text>
        <ActionButton title={locating ? 'Finding location…' : 'Use my location'} disabled={locating} onPress={() => void locate(true)} secondary />
        <TextInput style={styles.input} editable={!locating} value={city} onChangeText={value => { setCity(value); setOrigin(null); }} accessibilityLabel="Filter by city" placeholder="Or filter by city, e.g. Edmonton" placeholderTextColor="#8999A5" />
        <TextInput style={styles.input} editable={!locating} value={address} onChangeText={setAddress} accessibilityLabel="Address or postal code" placeholder="Address or postal code for distance search" placeholderTextColor="#8999A5" />
        <ActionButton title="Search near this address" disabled={locating || !address.trim()} onPress={() => void locate(false)} secondary />
        {origin ? <><Text style={styles.body}>Near {locationLabel} · approximate straight-line distance</Text><View style={styles.radii}>{[10, 25, 50, 100].map(km => <Pressable key={km} accessibilityRole="radio" accessibilityState={{ checked: km === radius }} onPress={() => setRadius(km)} style={[styles.radius, radius === km && { backgroundColor: colors.mint }]}><Text style={styles.body}>{km} km</Text></Pressable>)}</View></> : null}
        {origin || city ? <ActionButton title="Clear filters and location" secondary onPress={() => { setOrigin(null); setCity(''); setLocationLabel(''); setAddress(''); setLocationError(''); }} /> : null}
        {missingLocations ? <Text style={styles.body}>{missingLocations} opening(s) have no clinic location yet and are excluded from distance results. Clear filters to see them.</Text> : null}
        {locationError ? <Text accessibilityRole="alert" style={styles.body}>{locationError}</Text> : null}
      </View>
      {loading ? <ActivityIndicator style={styles.loader} color={colors.green} /> : error ? (
        <View style={styles.message}><Text style={styles.messageTitle}>Couldn’t load openings</Text><Text style={styles.body}>{error}</Text><ActionButton title="Try again" onPress={() => void load()} secondary /></View>
      ) : visible.length === 0 ? (
        <View style={styles.message}><Text style={styles.messageTitle}>{openings.length ? 'No openings match these filters' : 'No public openings right now'}</Text><Text style={styles.body}>{openings.length ? 'Try a wider distance or clear your filters. Appointments are currently offered in Edmonton.' : 'Check back soon while we bring more Edmonton clinics on board.'}</Text><ActionButton title="Add your pet" href="/pets" /></View>
      ) : (
        <View style={styles.list}>{visible.map(({ slot, distance }) => (
          <View key={slot.id} style={styles.card}>
            <Text style={styles.date}>{formatDate(slot.date)}{slot.time ? ` · ${slot.time}` : ''}</Text>
            <Text style={styles.cardTitle}>{procedureName(slot.procedure_type)} · {slot.species === 'both' ? 'Cats or dogs' : slot.species === 'cat' ? 'Cats' : 'Dogs'}</Text>
            <Text style={styles.body}>{slot.clinic?.name || 'Veterinary clinic'}{slot.clinic?.city ? ` · ${slot.clinic.city}` : ''}</Text>
            {slot.clinic?.address ? <Text style={styles.body}>{slot.clinic.address}</Text> : null}
            {distance != null ? <Text style={styles.body}>About {distance < 1 ? '<1' : distance.toFixed(0)} km away</Text> : <Text style={styles.body}>{origin ? 'Distance unavailable' : 'Use location or an address to see distance'}</Text>}
            <View style={styles.priceRow}><Text style={styles.price}>${Number(slot.price).toFixed(0)}</Text><Text style={styles.priceNote}>clinic procedure price</Text></View>
            <Text style={styles.disclosure}>A separate $25 CAD deposit goes to EmptySlot. The clinic collects its full listed price later.</Text>
            <ActionButton title="Review appointment" href={{ pathname: '/checkout', params: { slotId: slot.id } }} />
          </View>
        ))}<ActionButton title="Add your pet" href="/pets" secondary /></View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  input: { padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 12, color: colors.navy, fontSize: 16 },
  radii: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  radius: { padding: 10, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: 24, paddingBottom: 55, width: '100%', maxWidth: 640, alignSelf: 'center' },
  eyebrow: { color: colors.darkGreen, fontSize: 11, fontWeight: '900', letterSpacing: 1.5, marginBottom: 12 },
  title: { color: colors.navy, fontSize: 32, fontWeight: '900', letterSpacing: -1 },
  subtitle: { color: colors.muted, fontSize: 15, lineHeight: 23, marginTop: 10, marginBottom: 26 },
  loader: { marginTop: 45 },
  message: { backgroundColor: colors.white, borderRadius: 22, borderWidth: 1, borderColor: colors.border, padding: 24, gap: 17 },
  messageTitle: { color: colors.navy, fontSize: 20, fontWeight: '800' },
  body: { color: colors.muted, fontSize: 15, lineHeight: 23 },
  list: { gap: 16 },
  card: { backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 21, gap: 9 },
  date: { color: colors.darkGreen, fontSize: 13, fontWeight: '800' },
  cardTitle: { color: colors.navy, fontSize: 18, fontWeight: '800' },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 8 },
  price: { color: colors.navy, fontSize: 26, fontWeight: '900' },
  priceNote: { color: colors.muted, fontSize: 12 },
  disclosure: { color: colors.muted, fontSize: 12, lineHeight: 18, borderTopWidth: 1, borderColor: colors.border, paddingTop: 12, marginTop: 6 },
});
