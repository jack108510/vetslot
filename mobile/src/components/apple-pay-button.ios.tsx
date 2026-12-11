import { requireNativeViewManager } from 'expo-modules-core';
import type { ViewProps } from 'react-native';
const NativeButton = requireNativeViewManager<ViewProps & { disabled?: boolean; onPress: () => void }>('EmptySlotApplePayButton');
export function ApplePayButton({ disabled, onPress }: { disabled?: boolean; onPress: () => void }) {
  return <NativeButton style={{ height: 50, width: '100%' }} disabled={disabled} onPress={onPress} accessibilityLabel="Pay $25 with Apple Pay" />;
}
