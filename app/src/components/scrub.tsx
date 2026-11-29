import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { usePrefs } from '@/lib/prefs';
import { color } from '@/lib/theme';
import { T } from './ui';

export function useAnimate() {
  const reduce = useReducedMotion();
  return usePrefs().motion && !reduce;
}

/** La cifra cuenta desde el valor anterior hasta el nuevo. */
export function useCountUp(target: number, ms = 420) {
  const animate = useAnimate();
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (!animate) {
      from.current = target;
      return;
    }
    const start = from.current;
    const t0 = Date.now();
    let frame = 0;
    const tick = () => {
      const p = Math.min(1, (Date.now() - t0) / ms);
      const v = start + (target - start) * (1 - (1 - p) ** 3);
      from.current = v;
      setValue(v);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, ms, animate]);
  return animate ? Math.round(value) : target;
}

export function Amount({ value, format, tint = color.ink, big }: { value: number; format: (n: number) => string; tint?: string; big?: boolean }) {
  const shown = useCountUp(value);
  return (
    <T v="figure" style={{ color: tint, ...(big ? { fontSize: 32, lineHeight: 36 } : null) }}>
      {format(shown)}
    </T>
  );
}

/**
 * Capa para recorrer un gráfico con el dedo o el mouse: marca la columna elegida con una guía.
 * Va encima del gráfico, así el área táctil es toda la columna y no solo la barra.
 */
export function Scrub({
  left,
  slot,
  count,
  value,
  onChange,
  label,
}: {
  left: number;
  slot: number;
  count: number;
  value: number;
  onChange: (i: number) => void;
  label: (i: number) => string;
}) {
  const at = (x: number) => onChange(Math.max(0, Math.min(count - 1, Math.floor(x / slot))));
  const step = (d: number) => onChange(Math.max(0, Math.min(count - 1, value + d)));
  return (
    <View
      style={{ position: 'absolute', top: 0, bottom: 0, left, width: slot * count }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => at(e.nativeEvent.locationX)}
      onResponderMove={(e) => at(e.nativeEvent.locationX)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label(value)}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}>
      <View
        pointerEvents="none"
        style={{ position: 'absolute', top: 0, bottom: 0, left: slot * value, width: slot, borderRadius: 4, backgroundColor: color.ink, opacity: 0.07 }}
      />
    </View>
  );
}
