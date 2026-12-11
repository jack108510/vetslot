import { Link, type Href } from 'expo-router';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors } from '@/lib/theme';

function Choice({ title, description, action, href }: { title: string; description: string; action: string; href: Href }) {
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={`${title}. ${description}`} style={styles.card}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardDescription}>{description}</Text>
        <Text style={styles.action}>{action}</Text>
      </Pressable>
    </Link>
  );
}

export default function WelcomeScreen() {
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.brand}>
          <Image source={require('../../assets/emptyslot-mark.png')} style={styles.mark} resizeMode="contain" />
          <Text style={styles.brandName}>empty slot</Text>
        </View>
        <Text style={styles.eyebrow}>WELCOME TO EMPTY SLOT</Text>
        <Text style={styles.title}>Are you a client or a clinic?</Text>
        <Text style={styles.description}>Find care for your pet or manage your clinic’s openings.</Text>
        <View style={styles.choices}>
          <Choice title="I’m a client" description="Create pet profiles and explore surgery openings near you." action="Continue as a client" href="/client" />
          <Choice title="I’m a clinic" description="Apply to join, post open slots, and manage your clinic’s bookings." action="Continue as a clinic" href="/clinic" />
        </View>
        <Text style={styles.note}>You can come back here to choose another path.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 24, paddingTop: 25, paddingBottom: 40, maxWidth: 600, width: '100%', alignSelf: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 42 },
  mark: { width: 44, height: 38 },
  brandName: { color: colors.navy, fontSize: 23, fontWeight: '900', letterSpacing: -1 },
  eyebrow: { color: colors.darkGreen, fontSize: 12, fontWeight: '900', letterSpacing: 1.7, marginBottom: 14 },
  title: { color: colors.navy, fontSize: 38, fontWeight: '900', lineHeight: 45, letterSpacing: -1.5 },
  description: { color: colors.muted, fontSize: 17, lineHeight: 26, marginTop: 16 },
  choices: { gap: 16, marginTop: 30 },
  card: { backgroundColor: colors.white, borderColor: colors.border, borderWidth: 1, borderRadius: 22, padding: 24, gap: 10 },
  cardTitle: { color: colors.navy, fontSize: 23, fontWeight: '800' },
  cardDescription: { color: colors.muted, fontSize: 16, lineHeight: 24 },
  action: { color: colors.darkGreen, fontSize: 16, fontWeight: '800', marginTop: 8 },
  note: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 24 },
});
