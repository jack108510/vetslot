import * as Location from 'expo-location';
import { Platform } from 'react-native';
import type { Coordinates } from './nearby';

export async function currentLocation(): Promise<Coordinates> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new Error('Location access is off. You can still browse all openings or search by city.');
  // A single foreground reading; never start a background watcher or save coordinates.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
  const reading = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Location took too long. Try again or search by city.')), 20000); }),
  ]);
  return { latitude: reading.coords.latitude, longitude: reading.coords.longitude };
  } finally { clearTimeout(timer); }
}

export async function locateAddress(address: string): Promise<Coordinates> {
  if (!address.trim()) throw new Error('Enter an address or postal code.');
  if (Platform.OS === 'web') throw new Error('Address lookup is available in the phone app. Search by city here.');
  if (Platform.OS === 'android' && !(await Location.getForegroundPermissionsAsync()).granted) {
    throw new Error('Android requires location access for address lookup. Use my location first, or search by city.');
  }
  const matches = await Location.geocodeAsync(address.trim());
  if (!matches[0]) throw new Error('Address not found. Try a full address with city and province.');
  return { latitude: matches[0].latitude, longitude: matches[0].longitude };
}
