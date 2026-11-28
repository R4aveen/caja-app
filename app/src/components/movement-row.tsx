import { View } from 'react-native';
import type { Movement } from '@/lib/api';
import { displayName, money, shortDate } from '@/lib/format';
import { color, space } from '@/lib/theme';
import { Bullet } from './metro';
import { T } from './ui';

export function MovementRow({ m, order, showDate = true }: { m: Pick<Movement, 'date' | 'description' | 'ingreso' | 'egreso' | 'category'>; order: string[]; showDate?: boolean }) {
  const income = !!m.ingreso && !m.egreso;
  const amount = income ? m.ingreso! : -(m.egreso ?? 0);
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md }}
      accessible
      accessibilityLabel={`${displayName(m.description)}, ${income ? 'ingreso' : 'gasto'} de ${money(Math.abs(amount))}, ${shortDate(m.date)}`}>
      <Bullet category={m.category} order={order} />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="body" numberOfLines={1}>
          {displayName(m.description)}
        </T>
        <T v="small" numberOfLines={1}>
          {showDate ? `${shortDate(m.date)}, ` : ''}
          {m.category}
        </T>
      </View>
      <T v="strong" style={{ fontVariant: ['tabular-nums'], color: income ? color.enough : color.ink }}>
        {money(amount, { sign: income })}
      </T>
    </View>
  );
}
