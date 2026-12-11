import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { colors } from '@/lib/theme';
import { useAuth } from '@/lib/auth';

export default function HomeScreen() {
  const { session } = useAuth();
  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.brand}><Image source={require('../../assets/emptyslot-mark.png')} style={styles.mark} resizeMode="contain" /><Text style={styles.brandName}>empty slot</Text></View>
        <Text style={styles.eyebrow}>AFFORDABLE VET CARE. SLOTS NEAR YOU.</Text>
        <Text style={styles.title}>Find a surgery opening for your pet.</Text>
        <Text style={styles.description}>Create your pet profile and find spay or neuter openings at participating clinics in Edmonton.</Text>
        <View style={styles.actions}>
          <ActionButton title={session ? 'My pets' : 'Sign up or log in'} href={session ? '/pets' : '/auth'} />
          <ActionButton title="My bookings" href="/my-bookings" secondary />
          <ActionButton title="View current openings" href="/openings" secondary />
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>How EmptySlot works</Text>
          <Text style={styles.cardText}>1. Create an account and add your pet.</Text>
          <Text style={styles.cardText}>2. Review clinics with openings for your pet’s procedure.</Text>
          <Text style={styles.cardText}>3. Review the price and pay the $25 EmptySlot deposit to book.</Text>
        </View>
        <Text style={styles.note}>Payments are available only when checkout is enabled. Your booking is confirmed after payment is verified.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 24, paddingTop: 25, paddingBottom: 48, maxWidth: 600, width: '100%', alignSelf: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 55 },
  mark: { width: 44, height: 38 },
  brandName: { color: colors.navy, fontSize: 23, fontWeight: '900', letterSpacing: -1 },
  eyebrow: { color: colors.darkGreen, fontSize: 12, fontWeight: '900', letterSpacing: 1.7, marginBottom: 14 },
  title: { color: colors.navy, fontSize: 39, fontWeight: '900', lineHeight: 45, letterSpacing: -1.7 },
  description: { color: colors.muted, fontSize: 17, lineHeight: 27, marginTop: 18 },
  actions: { gap: 12, marginTop: 30 },
  card: { backgroundColor: colors.white, borderColor: colors.border, borderWidth: 1, borderRadius: 22, padding: 22, marginTop: 44, gap: 14 },
  cardTitle: { color: colors.navy, fontSize: 18, fontWeight: '800', marginBottom: 2 },
  cardText: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  note: { color: colors.muted, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 24 },
});
