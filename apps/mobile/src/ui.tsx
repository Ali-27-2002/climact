import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text as NativeText, TextInput, type TextInputProps, type TextProps, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// The same colours as apps/web/src/app/globals.css.
const light = { ground: '#f4f7f6', surface: '#ffffff', ink: '#12292d', muted: '#4a6266', line: '#cbd8d7', river: '#0b6470', alarm: '#a3261c' };
const dark: typeof light = { ground: '#0d1a1c', surface: '#14262a', ink: '#e6efee', muted: '#9db4b5', line: '#2b4348', river: '#6cc5cd', alarm: '#ff9d91' };
const useColors = () => (useColorScheme() === 'dark' ? dark : light);

const styles = StyleSheet.create({
  fill: { flex: 1 },
  screen: { flexGrow: 1, justifyContent: 'center', gap: 20, padding: 24, maxWidth: 520, width: '100%', alignSelf: 'center' },
  text: { fontFamily: 'IBM Plex Sans Arabic', fontSize: 17, lineHeight: 28 },
  title: { fontWeight: '600', fontSize: 26, lineHeight: 42 },
  strong: { fontWeight: '600' },
  list: { justifyContent: 'flex-start' },
  row: { minHeight: 56, borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10 },
  heading: { fontWeight: '600', fontSize: 20, lineHeight: 34 },
  field: { gap: 6 },
  input: { minHeight: 52, borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  button: { minHeight: 52, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
});

/** Content sits in the middle; a list begins at the top. */
export function Screen({ children, list = false }: { children: ReactNode; list?: boolean }) {
  const colors = useColors();
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.ground }]}>
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        <ScrollView contentContainerStyle={[styles.screen, list && styles.list]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Text({ tone = 'ink', style, ...props }: TextProps & { tone?: keyof typeof light }) {
  const colors = useColors();
  return <NativeText style={[styles.text, { color: colors[tone] }, style]} {...props} />;
}

export const Title = (props: TextProps) => <Text accessibilityRole="header" style={styles.title} {...props} />;

export const Heading = (props: TextProps) => <Text accessibilityRole="header" style={styles.heading} {...props} />;

/** Read out by a screen reader as soon as it appears. */
export const Alert = (props: TextProps) => <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" tone="alarm" {...props} />;

/** One thing in a list, with a line about it. It can be pressed if there is something to open. */
export function Row({ title, text, onPress }: { title: string; text?: string; onPress?: () => void }) {
  const colors = useColors();
  const content = (
    <>
      <Text style={styles.strong}>{title}</Text>
      {!!text && <Text tone="muted">{text}</Text>}
    </>
  );
  const look = [styles.row, { backgroundColor: colors.surface, borderColor: colors.line }];
  if (!onPress) return <View style={look}>{content}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => [look, { borderColor: colors.river, opacity: pressed ? 0.7 : 1 }]}>
      {content}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const colors = useColors();
  return (
    <View style={styles.field}>
      <Text style={styles.strong}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={[styles.text, styles.input, { color: colors.ink, backgroundColor: colors.surface, borderColor: colors.muted }]}
        {...props}
      />
    </View>
  );
}

export function Button({ label, onPress, busy = false, quiet = false }: { label: string; onPress: () => void; busy?: boolean; quiet?: boolean }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { borderColor: colors.river, backgroundColor: quiet ? 'transparent' : colors.river, opacity: pressed || busy ? 0.7 : 1 },
      ]}
    >
      <Text style={[styles.strong, { color: quiet ? colors.river : colors.surface }]}>{label}</Text>
    </Pressable>
  );
}
