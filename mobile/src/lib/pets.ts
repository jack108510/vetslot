import { supabase } from './supabase';

export type Pet = {
  id: string;
  owner_id: string;
  name: string;
  species: 'dog' | 'cat';
  breed: string | null;
  age_years: number | null;
  sex: 'male' | 'female' | null;
  procedure_type: 'spay' | 'neuter';
  weight_kg: number | null;
  symptoms: string | null;
  medical_history: string | null;
  care_needs: string | null;
  share_care_notes: boolean;
};

export type PetInput = Pick<Pet, 'name' | 'species' | 'procedure_type'> & {
  breed?: string;
  age_years?: number | null;
  sex?: Pet['sex'];
  weight_kg?: number | null;
  symptoms?: string;
  medical_history?: string;
  care_needs?: string;
  share_care_notes?: boolean;
};

export async function listPets(ownerId: string): Promise<Pet[]> {
  const { data, error } = await supabase.from('vetslot_pets')
    .select('id,owner_id,name,species,breed,age_years,sex,procedure_type,weight_kg,symptoms,medical_history,care_needs,share_care_notes')
    .eq('owner_id', ownerId).order('created_at', { ascending: true });
  if (error) throw error;
  return (data || []) as Pet[];
}

async function savePet(ownerId: string, input: PetInput, id?: string): Promise<Pet> {
  const name = input.name.trim();
  if (!name || name.length > 80) throw new Error('Enter your pet’s name (up to 80 characters).');
  if (input.age_years != null && (!Number.isFinite(input.age_years) || input.age_years < 0 || input.age_years > 40)) {
    throw new Error('Enter an age between 0 and 40 years.');
  }
  if (input.weight_kg != null && (!Number.isFinite(input.weight_kg) || input.weight_kg <= 0 || input.weight_kg > 200)) throw new Error('Enter a weight above 0 and up to 200 kg.');
  for (const field of ['symptoms', 'medical_history', 'care_needs'] as const) {
    if ((input[field]?.trim().length || 0) > 2000) throw new Error('Keep each care note within 2,000 characters.');
  }
  const values = {
    owner_id: ownerId, name, species: input.species,
    breed: input.breed?.trim() || null, age_years: input.age_years ?? null,
    sex: input.sex || null, procedure_type: input.procedure_type,
    weight_kg: input.weight_kg ?? null, symptoms: input.symptoms?.trim() || null,
    medical_history: input.medical_history?.trim() || null, care_needs: input.care_needs?.trim() || null,
    share_care_notes: input.share_care_notes ?? false,
  };
  const query = id ? supabase.from('vetslot_pets').update(values).eq('owner_id', ownerId).eq('id', id) : supabase.from('vetslot_pets').insert(values);
  const { data, error } = await query.select('id,owner_id,name,species,breed,age_years,sex,procedure_type,weight_kg,symptoms,medical_history,care_needs,share_care_notes').single();
  if (error) throw error;
  return data as Pet;
}

export async function deletePet(ownerId: string, id: string): Promise<void> {
  const { error } = await supabase.from('vetslot_pets').delete().eq('id', id).eq('owner_id', ownerId);
  if (error) throw error;
}

export const createPet = (ownerId: string, input: PetInput) => savePet(ownerId, input);
export const updatePet = (ownerId: string, id: string, input: PetInput) => savePet(ownerId, input, id);
