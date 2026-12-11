import { Link, type Href } from 'expo-router';
import { Pressable, StyleSheet, Text, ViewStyle } from 'react-native';

import { colors } from '@/lib/theme';

type Props = { title: string; href?: Href; onPress?: () => void; disabled?: boolean; secondary?: boolean; style?: ViewStyle };

export function ActionButton({ title, href, onPress, disabled, secondary, style }: Props) {
  const button = (pressed: boolean) => (
    <Text style={[styles.button, secondary && styles.secondary, disabled && styles.disabled, pressed && styles.pressed, style]}>
      {title}
    </Text>
  );
  if (href) return <Link href={href} asChild><Pressable accessibilityRole="button">{({ pressed }) => button(pressed)}</Pressable></Link>;
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}>{({ pressed }) => button(pressed)}</Pressable>;
}

const styles = StyleSheet.create({
  button: { backgroundColor: colors.green, color: colors.white, overflow: 'hidden', textAlign: 'center', paddingVertical: 17, paddingHorizontal: 20, borderRadius: 16, fontSize: 16, fontWeight: '800' },
  secondary: { backgroundColor: colors.mint, color: colors.darkGreen },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.8 },
});
