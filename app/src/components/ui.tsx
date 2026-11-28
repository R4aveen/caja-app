import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  TextInput,
  View,
  type RefreshControlProps,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, font, radius, readableOn, size, space } from '@/lib/theme';

type Variant = 'body' | 'label' | 'small' | 'strong' | 'title' | 'section' | 'figure' | 'hero';

const variants: Record<Variant, TextStyle> = {
  body: { fontFamily: font.body, fontSize: size.md, lineHeight: 22, color: color.ink },
  strong: { fontFamily: font.bodyBold, fontSize: size.md, lineHeight: 22, color: color.ink },
  label: { fontFamily: font.bodyMedium, fontSize: size.sm, lineHeight: 18, color: color.inkSoft },
  small: { fontFamily: font.body, fontSize: size.xs, lineHeight: 16, color: color.inkFaint },
  section: { fontFamily: font.displaySemi, fontSize: size.lg, lineHeight: 24, color: color.ink, letterSpacing: 0.2 },
  title: { fontFamily: font.display, fontSize: size.xxl, lineHeight: 36, color: color.ink },
  figure: { fontFamily: font.displaySemi, fontSize: size.xl, lineHeight: 28, color: color.ink, fontVariant: ['tabular-nums'] },
  hero: { fontFamily: font.display, fontSize: size.hero, lineHeight: 78, color: color.ink, fontVariant: ['tabular-nums'], letterSpacing: -1 },
};

export function T({ v = 'body', style, ...rest }: TextProps & { v?: Variant }) {
  return <RNText {...rest} style={[variants[v], style]} />;
}

export function Screen({
  children,
  refresh,
  contentStyle,
}: {
  children: ReactNode;
  refresh?: React.ReactElement<RefreshControlProps>;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: color.concrete }}
      contentContainerStyle={[{ paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + 120, paddingHorizontal: space.xl }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      refreshControl={refresh}>
      <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', gap: space.xl }}>{children}</View>
    </ScrollView>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <View style={st().sectionHead}>
        <T v="section">{title}</T>
        {action}
      </View>
      {children}
    </View>
  );
}

export function Group({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[st().group, style]}>{children}</View>;
}

export function Rule() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: color.rule }} />;
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  loading,
  disabled,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'quiet';
  loading?: boolean;
  disabled?: boolean;
}) {
  const primary = kind === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        st().button,
        primary ? { backgroundColor: color.line } : { backgroundColor: 'transparent', borderColor: color.rule, borderWidth: 1 },
        (disabled || loading) && { opacity: 0.45 },
        pressed && { transform: [{ scale: 0.98 }] },
      ]}>
      {loading ? (
        <ActivityIndicator color={primary ? '#fff' : color.line} />
      ) : (
        <T v="strong" style={{ color: primary ? '#fff' : color.line }}>
          {label}
        </T>
      )}
    </Pressable>
  );
}

export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="link">
      <T v="label" style={{ color: color.line, fontFamily: font.bodyBold }}>
        {label}
      </T>
    </Pressable>
  );
}

export function Field({ label, hint, error, ...input }: TextInputProps & { label: string; hint?: string; error?: string | null }) {
  return (
    <View style={{ gap: space.xs }}>
      <T v="label">{label}</T>
      <TextInput
        placeholderTextColor={color.inkFaint}
        {...input}
        accessibilityLabel={label}
        style={[st().input, error ? { borderColor: color.short } : null, input.style]}
      />
      {error ? (
        <T v="small" style={{ color: color.short }}>
          {error}
        </T>
      ) : hint ? (
        <T v="small">{hint}</T>
      ) : null}
    </View>
  );
}

/** Fila de opciones tipo "estaciones": la elegida se pinta con el color de línea. */
export function Choice<T extends string>({
  options,
  value,
  onChange,
  tint = color.line,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  tint?: string;
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={[st().chip, on ? { backgroundColor: tint, borderColor: tint } : null]}>
            <T v="label" style={{ color: on ? readableOn(tint) : color.ink, fontFamily: font.bodyMedium }}>
              {o.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function LineDot({ c, s = 12 }: { c: string; s?: number }) {
  return <View style={{ width: s, height: s, borderRadius: s / 2, backgroundColor: c }} />;
}

export function Notice({ tone, title, body }: { tone: 'short' | 'enough' | 'info'; title: string; body?: string }) {
  const c = tone === 'short' ? color.short : tone === 'enough' ? color.enough : color.line;
  return (
    <View style={[st().notice, { borderLeftColor: c }]} accessibilityRole="summary">
      <T v="strong" style={{ color: c }}>
        {title}
      </T>
      {body ? <T v="label">{body}</T> : null}
    </View>
  );
}

export function Loading({ label = 'Leyendo la planilla' }: { label?: string }) {
  return (
    <View style={{ paddingVertical: space.xxl, alignItems: 'center', gap: space.md }}>
      <ActivityIndicator color={color.line} />
      <T v="label">{label}</T>
    </View>
  );
}

export function ErrorState({ message, onRetry, onSettings }: { message: string; onRetry?: () => void; onSettings?: () => void }) {
  return (
    <View style={{ gap: space.md }}>
      <Notice tone="short" title="No pude leer la planilla" body={message} />
      <View style={{ flexDirection: 'row', gap: space.lg }}>
        {onRetry ? <TextLink label="Reintentar" onPress={onRetry} /> : null}
        {onSettings ? <TextLink label="Ir a Ajustes" onPress={onSettings} /> : null}
      </View>
    </View>
  );
}

// Se arman al dibujar para tomar los colores del modo actual (claro u oscuro).
const st = () => ({
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  group: { backgroundColor: color.surface, borderRadius: radius.sheet, paddingHorizontal: space.lg, paddingVertical: space.xs },
  button: { minHeight: 52, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl },
  input: {
    backgroundColor: color.surface,
    borderRadius: radius.field,
    borderWidth: 1,
    borderColor: color.rule,
    paddingHorizontal: space.lg,
    minHeight: 50,
    fontFamily: font.body,
    fontSize: size.md,
    color: color.ink,
  },
  chip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.rule,
    backgroundColor: color.surface,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    minHeight: 40,
    justifyContent: 'center',
  },
  notice: { borderLeftWidth: 4, paddingLeft: space.md, paddingVertical: space.xs, gap: 2 },
}) as const;
