import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/action-button';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

export default function AuthScreen() {
  const { session } = useAuth();
  const { slotId } = useLocalSearchParams<{ slotId?: string }>();
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function submit() {
    if (busy) return;
    setError(''); setMessage('');
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) { setError('Enter a valid email address.'); return; }
    if (password.length < 8) { setError('Use a password with at least 8 characters.'); return; }
    setBusy(true);
    try {
      const result = mode === 'signup'
        ? await supabase.auth.signUp({ email: cleanEmail, password })
        : await supabase.auth.signInWithPassword({ email: cleanEmail, password });
      if (result.error) throw result.error;
      if (result.data.session) {
        if (slotId) router.replace({ pathname: '/checkout', params: { slotId } });
        else router.replace('/pets');
      }
      else setMessage('Check your email to verify your account, then log in.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not access your account. Please try again.');
    } finally { setBusy(false); }
  }

  if (session) return <View style={styles.signedIn}>
    <Text style={styles.title}>You’re signed in.</Text>
    <Text style={styles.subtitle}>{session.user.email}</Text>
    <ActionButton title="My pets" href="/pets" />
    <Pressable onPress={() => void supabase.auth.signOut()}><Text style={styles.switch}>Log out</Text></Pressable>
  </View>;

  return <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <Text style={styles.eyebrow}>EMPTY SLOT ACCOUNT</Text>
      <Text style={styles.title}>{mode === 'signup' ? 'Create your account' : 'Welcome back'}</Text>
      <Text style={styles.subtitle}>Your account keeps your pets and bookings together.</Text>
      <Text style={styles.label}>Email</Text>
      <TextInput style={styles.input} value={email} onChangeText={setEmail} autoComplete="email" keyboardType="email-address" autoCapitalize="none" placeholder="you@example.com" placeholderTextColor="#8999A5" accessibilityLabel="Email" />
      <Text style={styles.label}>Password</Text>
      <TextInput style={styles.input} value={password} onChangeText={setPassword} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} secureTextEntry placeholder="At least 8 characters" placeholderTextColor="#8999A5" accessibilityLabel="Password" />
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {message ? <Text style={styles.message}>{message}</Text> : null}
      <View style={styles.submit}><ActionButton title={busy ? 'Please wait…' : mode === 'signup' ? 'Sign up' : 'Log in'} disabled={busy} onPress={() => void submit()} /></View>
      <Pressable onPress={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setError(''); setMessage(''); }}><Text style={styles.switch}>{mode === 'signup' ? 'Already have an account? Log in' : 'New to EmptySlot? Sign up'}</Text></Pressable>
    </ScrollView>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: 24, paddingBottom: 60, width: '100%', maxWidth: 640, alignSelf: 'center' },
  eyebrow: { color: colors.darkGreen, fontSize: 11, fontWeight: '900', letterSpacing: 1.5, marginBottom: 12 },
  title: { color: colors.navy, fontSize: 31, fontWeight: '900', letterSpacing: -1 },
  subtitle: { color: colors.muted, fontSize: 15, lineHeight: 23, marginTop: 12, marginBottom: 28 },
  label: { color: colors.navy, fontSize: 14, fontWeight: '800', marginTop: 18, marginBottom: 9 },
  input: { backgroundColor: colors.white, color: colors.navy, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 15, fontSize: 16 },
  error: { color: colors.danger, marginTop: 18, fontSize: 14 },
  message: { color: colors.darkGreen, marginTop: 18, fontSize: 14, lineHeight: 20 },
  submit: { marginTop: 28 },
  switch: { color: colors.darkGreen, fontSize: 14, fontWeight: '700', textAlign: 'center', marginTop: 25 },
  signedIn: { flex: 1, padding: 26, justifyContent: 'center', gap: 12 },
});
