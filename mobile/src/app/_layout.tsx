import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { colors } from '@/lib/theme';
import { AuthProvider } from '@/lib/auth';

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.navy,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="client" options={{ title: 'For clients' }} />
        <Stack.Screen name="clinic/index" options={{ title: 'For clinics' }} />
        <Stack.Screen name="clinic/apply" options={{ title: 'Clinic application' }} />
        <Stack.Screen name="clinic/add-slot" options={{ title: 'Add slots' }} />
        <Stack.Screen name="clinic/location" options={{ title: 'Clinic location' }} />
        <Stack.Screen name="clinic/bookings" options={{ title: 'Bookings' }} />
        <Stack.Screen name="openings" options={{ title: 'Openings' }} />
        <Stack.Screen name="checkout" options={{ title: 'Review and pay' }} />
        <Stack.Screen name="my-bookings" options={{ title: 'My bookings' }} />
        <Stack.Screen name="auth" options={{ title: 'Account' }} />
        <Stack.Screen name="pets" options={{ title: 'My pets' }} />
      </Stack>
    </AuthProvider>
  );
}
