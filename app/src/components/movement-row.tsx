import { Pressable, View } from 'react-native';
import type { Movement } from '@/lib/api';
import { displayName, isProvisional, money, shortDate } from '@/lib/format';
import { INTERNAL, color, space } from '@/lib/theme';
import { Icon } from './icons';
import { Bullet } from './metro';
import { T } from './ui';

type Row = Pick<Movement, 'date' | 'description' | 'ingreso' | 'egreso' | 'category'> & Partial<Pick<Movement, 'account' | 'internal' | 'status'>>;

export function MovementRow({ m, order, showDate = true, showAccount = false, onPress }: { m: Row; order: string[]; showDate?: boolean; showAccount?: boolean; onPress?: () => void }) {
  const internal = m.category === INTERNAL || !!m.internal;
  const income = !internal && !!m.ingreso && !m.egreso;
  const amount = internal ? (m.internal ?? m.ingreso ?? -(m.egreso ?? 0)) : income ? m.ingreso! : -(m.egreso ?? 0);
  const detail = [showDate ? shortDate(m.date) : null, internal ? 'Entre mis cuentas' : m.category, showAccount && m.account ? m.account : null]
    .filter(Boolean)
    .join(', ');
  const waiting = isProvisional(m);
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md }}
      accessible
      accessibilityLabel={`${displayName(m.description)}, ${internal ? 'traspaso entre tus cuentas' : income ? 'ingreso' : 'gasto'} de ${money(Math.abs(amount))}, ${shortDate(m.date)}${waiting ? ', por confirmar' : ''}`}>
      <Bullet category={internal ? INTERNAL : m.category} order={order} />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="body" numberOfLines={1}>
          {displayName(m.description)}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <T v="small" numberOfLines={1} style={{ flexShrink: 1 }}>
            {detail}
          </T>
          {waiting && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <Icon name="clock" size={13} tint={color.inkSoft} />
              <T v="small" style={{ color: color.inkSoft }}>
                por confirmar
              </T>
            </View>
          )}
        </View>
      </View>
      <T v="strong" style={{ fontVariant: ['tabular-nums'], color: internal ? color.between : income ? color.enough : color.ink }} numberOfLines={1}>
        {internal ? `${amount > 0 ? '↘' : '↗'} ${money(Math.abs(amount))}` : money(amount, { sign: income })}
      </T>
    </Pressable>
  );
}
