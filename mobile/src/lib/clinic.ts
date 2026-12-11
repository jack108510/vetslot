import type { Coordinates } from './nearby';
import { supabase } from './supabase';

export type Clinic = { id: string; user_id: string; name: string; city: string | null; phone: string | null; address: string | null; latitude: number | null; longitude: number | null };
export type Slot = { id: string; date: string; procedure_type: 'spay' | 'neuter'; species: 'cat' | 'dog'; price: number; capacity: number; booked_count: number; status: string };
export type CareDetails = { breed: string | null; age_years: number | null; sex: string | null; weight_kg: number | null; symptoms: string | null; medical_history: string | null; care_needs: string | null; shared_at: string };
export type Booking = { pet_care_details: CareDetails | null; id: string; slot_id: string; pet_name: string; owner_name: string; status: string; created_at: string; surgeryDate: string; payableStatus: string | null };

export async function getMyClinic(userId: string): Promise<Clinic | null> {
  const { data, error } = await supabase.from('vetslot_clinics')
    .select('id,user_id,name,city,phone,address,latitude,longitude').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data as Clinic | null;
}

export async function getMyApplication(userId: string): Promise<{ status: string } | null> {
  const { data, error } = await supabase.from('vetslot_clinic_applications')
    .select('status').eq('applicant_user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function listSlots(clinicId: string): Promise<Slot[]> {
  const { data, error } = await supabase.from('vetslot_slots')
    .select('id,date,procedure_type,species,price,capacity,booked_count,status')
    .eq('clinic_id', clinicId).order('date', { ascending: false }).limit(30);
  if (error) throw error;
  return (data || []) as Slot[];
}

export async function listBookings(clinicId: string): Promise<Booking[]> {
  const { data: slots, error: slotError } = await supabase.from('vetslot_slots').select('id,date').eq('clinic_id', clinicId);
  if (slotError) throw slotError;
  const ids = (slots || []).map(item => item.id);
  if (!ids.length) return [];
  const { data, error } = await supabase.from('vetslot_reservations')
    .select('id,slot_id,pet_name,owner_name,status,created_at,pet_care_details')
    .in('slot_id', ids).order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  const { data: payables, error: payableError } = await supabase.from('vetslot_clinic_payables')
    .select('reservation_id,status').eq('clinic_id', clinicId);
  if (payableError) throw payableError;
  const dates = new Map((slots || []).map(slot => [slot.id, slot.date]));
  const statuses = new Map((payables || []).map(payable => [payable.reservation_id, payable.status]));
  return (data || []).map(booking => ({
    ...booking, surgeryDate: dates.get(booking.slot_id) || '',
    payableStatus: statuses.get(booking.id) || null,
  }));
}

export async function reportBookingOutcome(reservationId: string, outcome: 'completed' | 'no_show'): Promise<void> {
  const { error } = await supabase.rpc('vetslot_report_booking_outcome', {
    p_reservation_id: reservationId, p_outcome: outcome,
  });
  if (error) throw error;
}

export async function createSlots(clinicId: string, input: { date: string; procedure_type: 'spay' | 'neuter'; species: 'cat' | 'dog'; price: number; capacity: number; windowHours: 24 | 48 }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error('Enter a surgery date as YYYY-MM-DD.');
  const surgeryDay = new Date(`${input.date}T12:00:00Z`);
  if (!Number.isFinite(surgeryDay.getTime()) || surgeryDay.toISOString().slice(0, 10) !== input.date) throw new Error('Enter a valid surgery date.');
  const edmontonDate = (date: Date) => {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Edmonton', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const part = (type: string) => parts.find(item => item.type === type)?.value || '';
    return `${part('year')}-${part('month')}-${part('day')}`;
  };
  const availableUntil = new Date(Date.now() + input.windowHours * 60 * 60 * 1000);
  if (input.date < edmontonDate(new Date()) || input.date > edmontonDate(availableUntil)) throw new Error('Choose a surgery day within the next 24 or 48 hours.');
  if (!Number.isFinite(input.price) || input.price <= 0) throw new Error('Enter the clinic procedure price.');
  if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 5) throw new Error('Choose 1 to 5 slots.');
  const { error } = await supabase.from('vetslot_slots').insert({
    clinic_id: clinicId, date: input.date, procedure_type: input.procedure_type,
    species: input.species, price: input.price, capacity: input.capacity,
    deposit_amount: 25,
    available_until: availableUntil.toISOString(),
  });
  if (error) throw error;
}

export async function saveClinicLocation(clinicId: string, address: string, coordinates: Coordinates): Promise<void> {
  const { error } = await supabase.rpc('vetslot_set_clinic_location', { p_clinic_id: clinicId, p_address: address.trim(), p_latitude: coordinates.latitude, p_longitude: coordinates.longitude });
  if (error) throw error;
}
