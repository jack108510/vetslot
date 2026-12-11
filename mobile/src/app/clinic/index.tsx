import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { Session } from '@supabase/supabase-js';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { getMyApplication, getMyClinic, listSlots, type Clinic, type Slot } from '@/lib/clinic';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';
import { useAuth } from '@/lib/auth';

export default function ClinicHomeScreen() {
  const { session, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(true);
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [application, setApplication] = useState<{ status: string } | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const refresh = useCallback(async (nextSession: Session | null) => {
    if (!nextSession) { setClinic(null); setApplication(null); setSlots([]); setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const ownClinic = await getMyClinic(nextSession.user.id);
      setClinic(ownClinic);
      if (ownClinic) { setSlots(await listSlots(ownClinic.id)); setApplication(null); }
      else { setApplication(await getMyApplication(nextSession.user.id)); setSlots([]); }
    } catch { setError('Clinic data is not available yet. Please try again.'); }
    finally { setLoading(false); }
  }, []);

  useFocusEffect(useCallback(() => {
    if (!authLoading) void refresh(session);
  }, [session, authLoading, refresh]));

  async function submitAuth() {
    if (busy) return;
    const cleanEmail = email.trim().toLowerCase();
    setError(''); setMessage('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || password.length < 8) { setError('Enter a valid email and a password of at least 8 characters.'); return; }
    setBusy(true);
    try {
      const result = mode === 'signup' ? await supabase.auth.signUp({ email: cleanEmail, password }) : await supabase.auth.signInWithPassword({ email: cleanEmail, password });
      if (result.error) throw result.error;
      if (!result.data.session) setMessage('Check your email to verify your account, then log in.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not access your account.'); }
    finally { setBusy(false); }
  }

  if (loading) return <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.safe}><ActivityIndicator style={{ marginTop: 80 }} color={colors.green} /></SafeAreaView>;

  return <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.safe}><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <View style={styles.brand}><Image source={require('../../../assets/emptyslot-mark.png')} style={styles.mark} resizeMode="contain" /><Text style={styles.brandName}>empty slot<Text style={styles.brandTag}> / clinics</Text></Text></View>
    {!session ? <>
      <Text style={styles.eyebrow}>CLINIC ACCESS</Text>
      <Text style={styles.title}>{mode === 'login' ? 'Welcome back.' : 'Join EmptySlot.'}</Text>
      <Text style={styles.subtitle}>Post open surgery slots and manage new bookings from your clinic.</Text>
      <Text style={styles.label}>Business email</Text><TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="clinic@example.com" placeholderTextColor="#8999A5" />
      <Text style={styles.label}>Password</Text><TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} placeholder="At least 8 characters" placeholderTextColor="#8999A5" />
      {message ? <Text style={styles.good}>{message}</Text> : null}{error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <View style={styles.actions}><ActionButton title={busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Sign up'} onPress={() => void submitAuth()} disabled={busy} /><ActionButton title={mode === 'login' ? 'Apply as a new clinic' : 'Already have an account? Log in'} secondary onPress={() => setMode(mode === 'login' ? 'signup' : 'login')} /></View>
    </> : clinic ? <>
      <Text style={styles.eyebrow}>CLINIC DASHBOARD</Text><Text style={styles.title}>{clinic.name}</Text><Text style={styles.subtitle}>{clinic.city || 'Edmonton'} · Open slots and bookings</Text>
      <View style={styles.metrics}><View style={styles.metric}><Text style={styles.metricNumber}>{slots.filter(slot => slot.status === 'open').reduce((total, slot) => total + Math.max(0, slot.capacity - slot.booked_count), 0)}</Text><Text style={styles.body}>Open seats</Text></View><View style={styles.metric}><Text style={styles.metricNumber}>{slots.reduce((total, slot) => total + slot.booked_count, 0)}</Text><Text style={styles.body}>Claimed seats</Text></View></View>
      <View style={styles.actions}><ActionButton title="+ Add slots" href="/clinic/add-slot" /><ActionButton title="View bookings" href="/clinic/bookings" secondary /><ActionButton title="Set clinic address" href="/clinic/location" secondary /></View>
      <Text style={styles.sectionTitle}>Recent slots</Text>{slots.length ? slots.slice(0, 5).map(slot => <View key={slot.id} style={styles.card}><Text style={styles.cardTitle}>{slot.procedure_type === 'spay' ? 'Spay' : 'Neuter'} · {slot.species}</Text><Text style={styles.body}>{slot.date} · {slot.booked_count}/{slot.capacity} claimed · {slot.status}</Text></View>) : <View style={styles.card}><Text style={styles.body}>No slots posted yet.</Text></View>}
      <ActionButton title="Log out" onPress={() => void supabase.auth.signOut()} secondary />
    </> : <>
      <Text style={styles.eyebrow}>CLINIC ONBOARDING</Text><Text style={styles.title}>Approval first.</Text>
      <Text style={styles.subtitle}>{application ? `Your application is ${application.status}. We’ll notify you after review.` : 'Submit your clinic details for review before you can post slots.'}</Text>
      {!application ? <ActionButton title="Apply now" href="/clinic/apply" /> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <View style={styles.actions}><ActionButton title="Log out" onPress={() => void supabase.auth.signOut()} secondary /></View>
    </>}
  </ScrollView></KeyboardAvoidingView></SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background }, content: { padding: 24, paddingBottom: 60, maxWidth: 620, width: '100%', alignSelf: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 42 }, mark: { width: 44, height: 38 }, brandName: { color: colors.navy, fontSize: 22, fontWeight: '900', letterSpacing: -1 }, brandTag: { color: colors.darkGreen, fontSize: 15 },
  eyebrow: { color: colors.darkGreen, fontSize: 11, fontWeight: '900', letterSpacing: 1.5, marginBottom: 12 }, title: { color: colors.navy, fontSize: 32, fontWeight: '900', letterSpacing: -1 }, subtitle: { color: colors.muted, fontSize: 15, lineHeight: 23, marginTop: 11, marginBottom: 24 },
  label: { color: colors.navy, fontSize: 14, fontWeight: '800', marginTop: 18, marginBottom: 9 }, input: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 15, fontSize: 16, color: colors.navy },
  actions: { gap: 12, marginTop: 25 }, error: { color: colors.danger, marginTop: 18, fontSize: 14 }, good: { color: colors.darkGreen, marginTop: 18, fontSize: 14 },
  metrics: { flexDirection: 'row', gap: 12 }, metric: { flex: 1, backgroundColor: colors.white, padding: 20, borderRadius: 17, borderWidth: 1, borderColor: colors.border }, metricNumber: { color: colors.navy, fontSize: 30, fontWeight: '900' }, body: { color: colors.muted, fontSize: 14, lineHeight: 21 },
  sectionTitle: { color: colors.navy, fontSize: 18, fontWeight: '800', marginTop: 32, marginBottom: 13 }, card: { backgroundColor: colors.white, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 18, marginBottom: 10 }, cardTitle: { color: colors.navy, fontSize: 16, fontWeight: '800', marginBottom: 5 },
});
