import { useState } from 'react';
import { router } from 'expo-router';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/action-button';
import { createSlots, getMyClinic } from '@/lib/clinic';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

type Procedure = 'spay' | 'neuter';
type Species = 'cat' | 'dog';

export default function AddSlotScreen() {
  const [count, setCount] = useState(1);
  const [windowHours, setWindowHours] = useState<24 | 48>(24);
  const [date, setDate] = useState('');
  const [procedure, setProcedure] = useState<Procedure>('spay');
  const [species, setSpecies] = useState<Species>('dog');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function publish() {
    if (busy) return;
    setError(''); setBusy(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Please log in.');
      const clinic = await getMyClinic(user.id);
      if (!clinic) throw new Error('Your clinic must be approved before posting slots.');
      await createSlots(clinic.id, { date: date.trim(), procedure_type: procedure, species, price: Number(price), capacity: count, windowHours });
      router.replace('/clinic');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not publish slots.'); }
    finally { setBusy(false); }
  }

  return <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <Text style={styles.eyebrow}>NEW OPENINGS</Text><Text style={styles.title}>Add surgery slots.</Text><Text style={styles.subtitle}>Choose a procedure, the clinic price, and how long owners can claim this opening. You’ll arrange the drop-off time after a booking.</Text>
    <Text style={styles.label}>How many slots?</Text><View style={styles.stepper}><Pressable accessibilityRole="button" onPress={() => setCount(Math.max(1, count - 1))}><Text style={styles.step}>−</Text></Pressable><Text style={styles.count}>{count}</Text><Pressable accessibilityRole="button" onPress={() => setCount(Math.min(5, count + 1))}><Text style={styles.step}>+</Text></Pressable></View>
    <Text style={styles.label}>Claim window</Text><View style={styles.choices}>{([24, 48] as const).map(hours => <Pressable key={hours} accessibilityRole="button" onPress={() => setWindowHours(hours)} style={[styles.choice, windowHours === hours && styles.selected]}><Text style={[styles.choiceText, windowHours === hours && styles.selectedText]}>Next {hours} hours</Text></Pressable>)}</View>
    <Text style={styles.label}>Surgery date</Text><TextInput style={styles.input} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" placeholderTextColor="#8999A5" accessibilityLabel="Surgery date" /><Text style={styles.hint}>Choose a day within the claim window. The clinic will arrange the drop-off time.</Text>
    <Text style={styles.label}>Procedure</Text><View style={styles.choices}>{(['spay', 'neuter'] as const).map(value => <Pressable key={value} accessibilityRole="button" onPress={() => setProcedure(value)} style={[styles.choice, procedure === value && styles.selected]}><Text style={[styles.choiceText, procedure === value && styles.selectedText]}>{value === 'spay' ? 'Spay' : 'Neuter'}</Text></Pressable>)}</View>
    <Text style={styles.label}>Pet type</Text><View style={styles.choices}>{(['dog', 'cat'] as const).map(value => <Pressable key={value} accessibilityRole="button" onPress={() => setSpecies(value)} style={[styles.choice, species === value && styles.selected]}><Text style={[styles.choiceText, species === value && styles.selectedText]}>{value === 'dog' ? 'Dog' : 'Cat'}</Text></Pressable>)}</View>
    <Text style={styles.label}>Clinic procedure price (CAD)</Text><TextInput style={styles.input} value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="e.g. 175" placeholderTextColor="#8999A5" accessibilityLabel="Clinic price" />
    <Text style={styles.hint}>The clinic collects its full listed price from the client after the procedure. The separate $25 EmptySlot deposit is not included here.</Text>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}<View style={styles.submit}><ActionButton title={busy ? 'Publishing…' : `Publish ${count} ${count === 1 ? 'slot' : 'slots'}`} disabled={busy} onPress={() => void publish()} /></View>
  </ScrollView></KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background }, content: { padding: 24, paddingBottom: 60, maxWidth: 620, width: '100%', alignSelf: 'center' },
  eyebrow: { color: colors.darkGreen, fontSize: 11, fontWeight: '900', letterSpacing: 1.5, marginBottom: 12 }, title: { color: colors.navy, fontSize: 31, fontWeight: '900', letterSpacing: -1 }, subtitle: { color: colors.muted, fontSize: 15, lineHeight: 23, marginTop: 12, marginBottom: 23 },
  label: { color: colors.navy, fontSize: 14, fontWeight: '800', marginTop: 18, marginBottom: 9 }, input: { backgroundColor: colors.white, color: colors.navy, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 15, fontSize: 16 }, hint: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 25 }, step: { backgroundColor: colors.mint, color: colors.darkGreen, width: 47, height: 47, textAlign: 'center', textAlignVertical: 'center', borderRadius: 13, fontSize: 27, fontWeight: '700', overflow: 'hidden' }, count: { color: colors.navy, fontSize: 28, fontWeight: '900' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, choice: { paddingVertical: 11, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white }, selected: { borderColor: colors.green, backgroundColor: colors.mint }, choiceText: { color: colors.muted, fontSize: 14, fontWeight: '700' }, selectedText: { color: colors.darkGreen }, error: { color: colors.danger, marginTop: 18, fontSize: 14 }, submit: { marginTop: 28 },
});
