import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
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
import { Children, useState } from 'react';
import Animated, { FadeInDown, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { border, color, font, radius, readableOn, size, space, stamp } from '@/lib/theme';

type Variant = 'body' | 'label' | 'small' | 'strong' | 'title' | 'section' | 'figure' | 'hero';

// Función y no constante: así los colores se leen al dibujar y respetan el modo oscuro.
const variants = (): Record<Variant, TextStyle> => ({
  body: { fontFamily: font.body, fontSize: size.md, lineHeight: 22, color: color.ink },
  strong: { fontFamily: font.bodyBold, fontSize: size.md, lineHeight: 22, color: color.ink },
  label: { fontFamily: font.bodyMedium, fontSize: size.sm, lineHeight: 18, color: color.inkSoft },
  small: { fontFamily: font.body, fontSize: size.xs, lineHeight: 16, color: color.inkFaint },
  section: { fontFamily: font.displaySemi, fontSize: size.lg, lineHeight: 24, color: color.ink, letterSpacing: 0.2 },
  title: { fontFamily: font.display, fontSize: 40, lineHeight: 42, color: color.ink },
  figure: { fontFamily: font.displaySemi, fontSize: size.xl, lineHeight: 28, color: color.ink, fontVariant: ['tabular-nums'] },
  hero: { fontFamily: font.display, fontSize: size.hero, lineHeight: 78, color: color.ink, fontVariant: ['tabular-nums'], letterSpacing: -1 },
});

export function T({ v = 'body', style, ...rest }: TextProps & { v?: Variant }) {
  return <RNText {...rest} style={[variants()[v], style]} />;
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
      <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', gap: space.xl }}>
        {Children.toArray(children).map((c, i) => (
          <Reveal key={i} i={i}>
            {c}
          </Reveal>
        ))}
      </View>
    </ScrollView>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <View style={st().sectionHead}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View style={{ width: 10, height: 10, backgroundColor: color.violet, borderColor: color.edge, borderWidth: 1.5 }} />
          <T v="section">{title}</T>
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}

/** Pieza de papel con borde de tinta y sombra dura, como un sello. */
export function Card({ children, style, bg, flat }: { children: ReactNode; style?: StyleProp<ViewStyle>; bg?: string; flat?: boolean }) {
  return (
    <View style={flat ? undefined : { paddingRight: stamp, paddingBottom: stamp }}>
      {flat ? null : <View style={{ position: 'absolute', top: stamp, left: stamp, right: 0, bottom: 0, backgroundColor: color.shadow, borderRadius: radius.sheet }} />}
      <View style={[{ backgroundColor: bg ?? color.surface, borderRadius: radius.sheet, borderWidth: border, borderColor: color.edge }, style]}>{children}</View>
    </View>
  );
}

export function Group({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <Card style={[{ paddingHorizontal: space.lg, paddingVertical: space.xs }, style]}>{children}</Card>;
}

/** Aparece desde abajo, uno tras otro. Con "reducir movimiento" activado, aparece directo. */
export function Reveal({ children, i = 0, gap = space.xl }: { children: ReactNode; i?: number; gap?: number }) {
  return (
    <Animated.View style={{ gap }} entering={FadeInDown.delay(Math.min(i, 8) * 55).duration(320).reduceMotion(ReduceMotion.System)}>{children}</Animated.View>
  );
}

/** Título de pantalla con su marca de color debajo. */
export function PageTitle({ children }: { children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <T v="title" accessibilityRole="header">
        {children}
      </T>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 44, height: 8, backgroundColor: color.line, borderColor: color.edge, borderWidth: 1.5 }} />
        <View style={{ width: 8, height: 8, backgroundColor: color.violet, borderColor: color.edge, borderWidth: 1.5 }} />
        <View style={{ width: 8, height: 8, backgroundColor: color.panelFrom, borderColor: color.edge, borderWidth: 1.5 }} />
      </View>
    </View>
  );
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
  const fg = primary ? readableOn(color.line) : color.ink;
  const off = !!(disabled || loading);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      style={{ opacity: disabled ? 0.5 : 1 }}>
      {({ pressed }) => (
        <View style={{ paddingRight: stamp, paddingBottom: stamp }}>
          <View style={{ position: 'absolute', top: stamp, left: stamp, right: 0, bottom: 0, backgroundColor: color.shadow, borderRadius: radius.field }} />
          <View
            style={[
              st().button,
              { backgroundColor: primary ? color.line : color.surface },
              pressed && { transform: [{ translateX: stamp - 1 }, { translateY: stamp - 1 }] },
            ]}>
            {loading ? <ActivityIndicator color={fg} /> : <T v="strong" style={{ color: fg }}>{label}</T>}
          </View>
        </View>
      )}
    </Pressable>
  );
}

export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="link">
      <T v="label" style={{ color: color.line, fontFamily: font.bodyBold, textDecorationLine: 'underline' }}>
        {label}
      </T>
    </Pressable>
  );
}

export function Field({ label, hint, error, ...input }: TextInputProps & { label: string; hint?: string; error?: string | null }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: space.xs }}>
      <T v="label">{label}</T>
      <TextInput
        placeholderTextColor={color.inkFaint}
        {...input}
        onFocus={(e) => {
          setFocus(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocus(false);
          input.onBlur?.(e);
        }}
        accessibilityLabel={label}
        style={[st().input, focus ? { borderColor: color.line, backgroundColor: color.lineSoft } : null, error ? { borderColor: color.short } : null, input.style]}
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
            style={({ pressed }) => [st().chip, on ? { backgroundColor: tint, borderColor: color.edge } : null, pressed && { transform: [{ scale: 0.95 }] }]}>
            <T v="label" style={{ color: on ? readableOn(tint) : color.ink, fontFamily: on ? font.bodyBold : font.bodyMedium }}>
              {o.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

// La web ignora thumbColor cuando está encendido y pone su propio verde.
export const webThumb = () => (Platform.OS === 'web' ? { activeThumbColor: color.knob } : {});

/** Opción de sí o no, con su explicación. */
export function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="strong">{label}</T>
        {hint ? <T v="small">{hint}</T> : null}
      </View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: color.line, false: color.sunken }} thumbColor={color.knob} {...webThumb()} />
    </View>
  );
}

export function LineDot({ c, s = 12 }: { c: string; s?: number }) {
  return <View style={{ width: s, height: s, borderRadius: 2, backgroundColor: c, borderColor: color.edge, borderWidth: 1 }} />;
}

export function Notice({ tone, title, body }: { tone: 'short' | 'enough' | 'info'; title: string; body?: string }) {
  const c = tone === 'short' ? color.short : tone === 'enough' ? color.enough : color.line;
  const bg = tone === 'short' ? color.shortSoft : tone === 'enough' ? color.enoughSoft : color.lineSoft;
  const mark = tone === 'short' ? '!' : tone === 'enough' ? '✓' : 'i';
  return (
    <View style={[st().notice, { backgroundColor: bg }]} accessibilityRole="summary">
      <View style={{ width: 24, height: 24, borderRadius: 4, backgroundColor: c, alignItems: 'center', justifyContent: 'center' }}>
        <T style={{ fontFamily: font.display, fontSize: 16, lineHeight: 18, color: readableOn(c) }}>{mark}</T>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="strong">{title}</T>
        {body ? <T v="label">{body}</T> : null}
      </View>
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
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  button: { minHeight: 52, borderRadius: radius.field, borderWidth: border, borderColor: color.edge, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl },
  input: {
    backgroundColor: color.surface,
    borderRadius: radius.field,
    borderWidth: border,
    borderColor: color.edge,
    paddingHorizontal: space.lg,
    minHeight: 50,
    fontFamily: font.body,
    fontSize: size.md,
    color: color.ink,
  },
  chip: {
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: color.edge,
    backgroundColor: color.surface,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    minHeight: 40,
    justifyContent: 'center',
  },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, borderWidth: border, borderColor: color.edge, borderRadius: radius.sheet, padding: space.md },
}) as const;
