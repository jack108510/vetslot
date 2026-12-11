import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/action-button';
import { useAuth } from '@/lib/auth';
import { createPet, updatePet, deletePet, listPets, type Pet, type PetInput } from '@/lib/pets';
import { colors } from '@/lib/theme';

type Choice<T extends string> = { label: string; value: T };

function ChoiceRow<T extends string>({ choices, value, onChange }: { choices: Choice<T>[]; value: T; onChange: (value: T) => void }) {
  return <View style={styles.choices}>{choices.map(choice => <Pressable key={choice.value} accessibilityRole="button" accessibilityState={{ selected: choice.value === value }} onPress={() => onChange(choice.value)} style={[styles.choice, choice.value === value && styles.selected]}><Text style={[styles.choiceText, choice.value === value && styles.selectedText]}>{choice.label}</Text></Pressable>)}</View>;
}

export default function PetsScreen() {
  const { session, loading: authLoading } = useAuth();
  const ownerId = session?.user.id;
  const [pets, setPets] = useState<Pet[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState<PetInput>({ name: '', species: 'dog', breed: '', age_years: null, sex: null, procedure_type: 'spay' });
  const [ageText, setAgeText] = useState('');
  const [weightText, setWeightText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  function startForm(pet?: Pet) {
    setEditingId(pet?.id || null);
    setForm(pet ? { ...pet, breed: pet.breed || '', symptoms: pet.symptoms || '', medical_history: pet.medical_history || '', care_needs: pet.care_needs || '' } : { name: '', species: 'dog', procedure_type: 'spay', share_care_notes: false });
    setAgeText(pet?.age_years != null ? String(pet.age_years) : '');
    setWeightText(pet?.weight_kg != null ? String(pet.weight_kg) : '');
    setError(''); setShowForm(true);
  }
  const [showForm, setShowForm] = useState(false);
  const update = <K extends keyof PetInput>(key: K, value: PetInput[K]) => setForm(current => ({ ...current, [key]: value }));

  useEffect(() => {
    if (!authLoading && !ownerId) router.replace('/auth');
    if (!ownerId) return;
    let active = true;
    void listPets(ownerId).then(rows => { if (active) setPets(rows); })
      .catch(() => { if (active) setError('Pet profiles are not available yet. Please try again later.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [authLoading, ownerId]);

  async function save() {
    if (!ownerId || saving) return;
    setError('');
    const age = ageText.trim() ? Number(ageText) : null;
    setSaving(true);
    try {
      const input = { ...form, age_years: age, weight_kg: weightText.trim() ? Number(weightText) : null };
      const pet = editingId ? await updatePet(ownerId, editingId, input) : await createPet(ownerId, input);
      setPets(current => editingId ? current.map(item => item.id === editingId ? pet : item) : [...current, pet]);
      setForm({ name: '', species: 'dog', breed: '', age_years: null, sex: null, procedure_type: 'spay' });
      setAgeText(''); setShowForm(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save your pet.'); }
    finally { setSaving(false); }
  }

  function confirmDelete(pet: Pet) {
    if (!ownerId) return;
    Alert.alert('Remove pet?', `Remove ${pet.name} from your account?`, [
      { text: 'Keep pet', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void deletePet(ownerId, pet.id).then(() => setPets(current => current.filter(item => item.id !== pet.id))).catch(() => setError('Could not remove this pet.')) },
    ]);
  }

  if (authLoading || !ownerId) return <ActivityIndicator style={{ marginTop: 48 }} color={colors.green} />;

  return <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <Text style={styles.eyebrow}>YOUR PET PROFILES</Text>
      <Text style={styles.title}>Who needs care?</Text>
      <Text style={styles.subtitle}>Add one or more pets so you can match the right procedure when a slot is available.</Text>
      {loading ? <ActivityIndicator color={colors.green} /> : pets.length ? <View style={styles.list}>{pets.map(pet => <View key={pet.id} style={styles.card}>
        <Text style={styles.cardTitle}>{pet.name}</Text>
        <Text style={styles.body}>{pet.species === 'dog' ? 'Dog' : 'Cat'} · {pet.procedure_type === 'spay' ? 'Spay' : 'Neuter'}{pet.breed ? ` · ${pet.breed}` : ''}</Text>
        {pet.weight_kg != null ? <Text style={styles.body}>{pet.weight_kg} kg</Text> : null}
        {pet.care_needs ? <Text style={styles.body}>Care needs: {pet.care_needs}</Text> : null}
        <Pressable accessibilityRole="button" onPress={() => startForm(pet)}><Text style={styles.label}>Edit profile and health notes</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={() => confirmDelete(pet)}><Text style={styles.remove}>Remove pet</Text></Pressable>
      </View>)}</View> : <View style={styles.card}><Text style={styles.body}>No pets added yet.</Text></View>}
      {!showForm ? <View style={styles.actions}><ActionButton title="+ Add a pet" onPress={() => startForm()} /><ActionButton title="View current openings" href="/openings" secondary /></View> : <View style={styles.form}>
        <Text style={styles.formTitle}>{editingId ? 'Edit pet' : 'Add a pet'}</Text>
        <Text style={styles.label}>Pet name</Text>
        <TextInput style={styles.input} value={form.name} onChangeText={value => update('name', value)} placeholder="e.g. Bailey" placeholderTextColor="#8999A5" accessibilityLabel="Pet name" />
        <Text style={styles.label}>Species</Text>
        <ChoiceRow choices={[{ label: 'Dog', value: 'dog' }, { label: 'Cat', value: 'cat' }]} value={form.species} onChange={value => update('species', value)} />
        <Text style={styles.label}>Breed (optional)</Text>
        <TextInput style={styles.input} value={form.breed || ''} onChangeText={value => update('breed', value)} placeholder="Breed" placeholderTextColor="#8999A5" accessibilityLabel="Breed" />
        <Text style={styles.label}>Age in years (optional)</Text>
        <TextInput style={styles.input} value={ageText} onChangeText={setAgeText} keyboardType="decimal-pad" placeholder="e.g. 2" placeholderTextColor="#8999A5" accessibilityLabel="Age in years" />
        <Text style={styles.label}>Weight in kg (optional)</Text>
        <TextInput style={styles.input} value={weightText} onChangeText={setWeightText} keyboardType="decimal-pad" placeholder="e.g. 12.5" placeholderTextColor="#8999A5" accessibilityLabel="Weight in kilograms" />
        <Text style={styles.label}>Sex (optional)</Text>
        <ChoiceRow choices={[{ label: 'Female', value: 'female' }, { label: 'Male', value: 'male' }]} value={form.sex || ''} onChange={value => update('sex', value || null)} />
        <Text style={styles.label}>Procedure needed</Text>
        <ChoiceRow choices={[{ label: 'Spay', value: 'spay' }, { label: 'Neuter', value: 'neuter' }]} value={form.procedure_type} onChange={value => update('procedure_type', value)} />
        <Text style={styles.body}>Bookings currently cover spay and neuter. Use the notes below for other care needs and discuss them with the clinic.</Text>
        {([{ key: 'care_needs', label: 'Other care needs', placeholder: 'e.g. dental care, vaccinations, mobility or handling needs' }, { key: 'symptoms', label: 'Current symptoms', placeholder: 'What you noticed and when it started' }, { key: 'medical_history', label: 'Medical history, medications and allergies', placeholder: 'Conditions, previous surgery, medicines or allergies' }] as const).map(field => <View key={field.key}><Text style={styles.label}>{field.label} (optional)</Text><TextInput style={[styles.input, { minHeight: 100, textAlignVertical: 'top' }]} multiline maxLength={2000} accessibilityLabel={field.label} value={form[field.key] || ''} onChangeText={value => update(field.key, value)} placeholder={field.placeholder} placeholderTextColor="#8999A5" /></View>)}
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: !!form.share_care_notes }} onPress={() => update('share_care_notes', !form.share_care_notes)} style={{ marginTop: 20 }}><Text style={styles.body}>{form.share_care_notes ? '✓ ' : '□ '}Share this pet’s saved profile and care notes with the clinic when I book an appointment.</Text></Pressable>
        <Text style={styles.body}>Notes stay private unless you enable sharing. A booking keeps a copy of the details saved when checkout starts; later profile edits do not change that copy.</Text>
        <View style={styles.actions}><ActionButton title={saving ? 'Saving…' : 'Save pet'} disabled={saving} onPress={() => void save()} /><ActionButton title="Cancel" secondary onPress={() => setShowForm(false)} /></View>
      </View>}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </ScrollView>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: 24, paddingBottom: 60, width: '100%', maxWidth: 640, alignSelf: 'center' },
  eyebrow: { color: colors.darkGreen, fontSize: 11, fontWeight: '900', letterSpacing: 1.5, marginBottom: 12 },
  title: { color: colors.navy, fontSize: 31, fontWeight: '900', letterSpacing: -1 },
  subtitle: { color: colors.muted, fontSize: 15, lineHeight: 23, marginTop: 12, marginBottom: 25 },
  list: { gap: 12 },
  card: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: 20, gap: 7 },
  cardTitle: { color: colors.navy, fontSize: 19, fontWeight: '800' },
  body: { color: colors.muted, fontSize: 14, lineHeight: 21 },
  remove: { color: colors.danger, fontSize: 13, fontWeight: '700', marginTop: 7 },
  actions: { gap: 12, marginTop: 22 },
  form: { marginTop: 25, backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 20 },
  formTitle: { color: colors.navy, fontSize: 21, fontWeight: '800' },
  label: { color: colors.navy, fontSize: 14, fontWeight: '800', marginTop: 18, marginBottom: 9 },
  input: { backgroundColor: colors.background, color: colors.navy, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 15, fontSize: 16 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { paddingVertical: 11, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  selected: { borderColor: colors.green, backgroundColor: colors.mint },
  choiceText: { color: colors.muted, fontSize: 14, fontWeight: '700' },
  selectedText: { color: colors.darkGreen },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20, marginTop: 18 },
});
