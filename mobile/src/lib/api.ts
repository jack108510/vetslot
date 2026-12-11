// The publishable key is safe for a public client. Never put a service-role key
// or Square access token in this application.
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config';

export type Opening = {
  id: string;
  date: string;
  time: string | null;
  procedure_type: 'spay' | 'neuter' | 'both';
  species: 'cat' | 'dog' | 'both';
  price: number;
  deposit_amount: number;
  capacity: number;
  booked_count: number;
  status: string;
  available_until: string | null;
  clinic: { name: string; city: string | null; address: string | null; latitude: number | null; longitude: number | null } | null;
};

async function request(path: string, options: RequestInit = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  if (!response.ok) throw new Error(`EmptySlot is temporarily unavailable (${response.status}).`);
  return response;
}

export async function getOpenings(): Promise<Opening[]> {
  const fields = 'id,date,time,procedure_type,species,price,deposit_amount,capacity,booked_count,status,available_until,clinic:vetslot_clinics(name,city,address,latitude,longitude)';
  const query = new URLSearchParams({ select: fields, status: 'eq.open', order: 'date.asc' });
  const response = await request(`vetslot_slots?${query}`);
  const rows = await response.json() as Opening[];
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Edmonton', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => dateParts.find(item => item.type === type)?.value || '';
  const today = `${part('year')}-${part('month')}-${part('day')}`;
  return rows.filter(slot => slot.date >= today && slot.booked_count < slot.capacity &&
    slot.procedure_type !== 'both' && slot.species !== 'both' &&
    slot.clinic?.city?.toLowerCase() === 'edmonton' &&
    !!slot.available_until && new Date(slot.available_until).getTime() > Date.now());
}

export async function getOpening(id: string): Promise<Opening | null> {
  const fields = 'id,date,time,procedure_type,species,price,deposit_amount,capacity,booked_count,status,available_until,clinic:vetslot_clinics(name,city,address,latitude,longitude)';
  const query = new URLSearchParams({ select: fields, id: `eq.${id}`, limit: '1' });
  const response = await request(`vetslot_slots?${query}`);
  return (await response.json())[0] || null;
}
