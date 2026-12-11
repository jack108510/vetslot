import { useState } from 'react';
import { router } from 'expo-router';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/action-button';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

export default function ApplyScreen() {
  const [clinicName, setClinicName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Edmonton');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  async function submit() {
    if (busy) return;
    setError('');
    if (!clinicName.trim() || !contactName.trim() || !phone.trim() || !city.trim()) { setError('Complete all fields.'); return; }
    setBusy(true);
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user?.email) throw new Error('Please log in before applying.');
      const { error: saveError } = await supabase.from('vetslot_clinic_applications').insert({
        applicant_user_id: user.id, clinic_name: clinicName.trim(), contact_name: contactName.trim(),
        email: user.email, phone: phone.trim(), city: city.trim(), status: 'pending',
      });
      if (saveError) throw saveError;
      setDone(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not submit your application.'); }
    finally { setBusy(false); }
  }

  if (done) return <View style={styles.done}><Text style={styles.title}>Application sent.</Text><Text style={styles.subtitle}>Your clinic is pending review. You cannot post slots until approved.</Text><ActionButton title="Back to dashboard" onPress={() => router.replace('/clinic')} /></View>;

  return <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <Text style={styles.eyebrow}>CLINIC APPLICATION</Text><Text style={styles.title}>Tell us about your clinic.</Text><Text style={styles.subtitle}>Applications are reviewed before a clinic can post openings.</Text>
    <Text style={styles.label}>Clinic name</Text><TextInput style={styles.input} value={clinicName} onChangeText={setClinicName} placeholder="Clinic name" placeholderTextColor="#8999A5" />
    <Text style={styles.label}>Contact name</Text><TextInput style={styles.input} value={contactName} onChangeText={setContactName} placeholder="Your name" placeholderTextColor="#8999A5" />
    <Text style={styles.label}>Clinic phone</Text><TextInput style={styles.input} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="Phone number" placeholderTextColor="#8999A5" />
    <Text style={styles.label}>City</Text><TextInput style={styles.input} value={city} onChangeText={setCity} placeholder="Edmonton" placeholderTextColor="#8999A5" />
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <View style={styles.submit}><ActionButton title={busy ? 'Submitting…' : 'Submit for review'} disabled={busy} onPress={() => void submit()} /></View>
  </ScrollView></KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 24, paddingBottom: 60, maxWidth: 620, width: '100%', alignSelf: 'center' },
  eyebrow: { color: colors.darkGreen, fontSize: 11, fontWeight: '900', letterSpacing: 1.5, marginBottom: 12 }, title: { color: colors.navy, fontSize: 31, fontWeight: '900', letterSpacing: -1 }, subtitle: { color: colors.muted, fontSize: 15, lineHeight: 23, marginTop: 12, marginBottom: 23 },
  label: { color: colors.navy, fontSize: 14, fontWeight: '800', marginTop: 18, marginBottom: 9 }, input: { backgroundColor: colors.white, color: colors.navy, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 15, fontSize: 16 },
  error: { color: colors.danger, marginTop: 18, fontSize: 14 }, submit: { marginTop: 28 }, done: { flex: 1, justifyContent: 'center', padding: 28, gap: 16 },
});
