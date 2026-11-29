// Heroicons en duotono: la versión sólida va tenue por debajo y el trazo encima.
import type { ComponentType } from 'react';
import { View } from 'react-native';
import * as O from 'react-native-heroicons/outline';
import * as S from 'react-native-heroicons/solid';
import { color } from '@/lib/theme';

type Glyph = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

const ICONS = {
  home: [O.HomeIcon, S.HomeIcon],
  list: [O.QueueListIcon, S.QueueListIcon],
  add: [O.PlusCircleIcon, S.PlusCircleIcon],
  chart: [O.ChartBarIcon, S.ChartBarIcon],
  settings: [O.Cog6ToothIcon, S.Cog6ToothIcon],
  clock: [O.ClockIcon, S.ClockIcon],
  eye: [O.EyeIcon, S.EyeIcon],
  eyeOff: [O.EyeSlashIcon, S.EyeSlashIcon],
  refresh: [O.ArrowPathIcon, S.ArrowPathIcon],
  left: [O.ChevronLeftIcon, S.ChevronLeftIcon],
  right: [O.ChevronRightIcon, S.ChevronRightIcon],
  wallet: [O.WalletIcon, S.WalletIcon],
  calendar: [O.CalendarDaysIcon, S.CalendarDaysIcon],
  bolt: [O.BoltIcon, S.BoltIcon],
  scale: [O.ScaleIcon, S.ScaleIcon],
  warning: [O.ExclamationTriangleIcon, S.ExclamationTriangleIcon],
  check: [O.CheckCircleIcon, S.CheckCircleIcon],
  info: [O.InformationCircleIcon, S.InformationCircleIcon],
  income: [O.ArrowDownTrayIcon, S.ArrowDownTrayIcon],
  swap: [O.ArrowsRightLeftIcon, S.ArrowsRightLeftIcon],
  user: [O.UserIcon, S.UserIcon],
  cart: [O.ShoppingCartIcon, S.ShoppingCartIcon],
  bag: [O.ShoppingBagIcon, S.ShoppingBagIcon],
  transport: [O.TruckIcon, S.TruckIcon],
  food: [O.CakeIcon, S.CakeIcon],
  health: [O.HeartIcon, S.HeartIcon],
  media: [O.PlayCircleIcon, S.PlayCircleIcon],
  phone: [O.DevicePhoneMobileIcon, S.DevicePhoneMobileIcon],
  bank: [O.BuildingLibraryIcon, S.BuildingLibraryIcon],
  card: [O.CreditCardIcon, S.CreditCardIcon],
} satisfies Record<string, [Glyph, Glyph]>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22, tint = color.ink }: { name: IconName; size?: number; tint?: string }) {
  const [Line, Fill] = ICONS[name] as [Glyph, Glyph];
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ position: 'absolute', opacity: 0.2 }}>
        <Fill size={size} color={tint} />
      </View>
      <Line size={size} color={tint} strokeWidth={1.6} />
    </View>
  );
}

/** Icono según el nombre de la categoría de la planilla. */
export function categoryIcon(name: string): IconName {
  const n = name.toLowerCase();
  const rules: [RegExp, IconName][] = [
    [/ingreso|sueldo/, 'income'],
    [/entre mis/, 'swap'],
    [/traspasos? a |otros traspasos/, 'user'],
    [/supermercado|almac/, 'cart'],
    [/transporte|metro|uber|bencina/, 'transport'],
    [/comida|restaur|delivery/, 'food'],
    [/salud|farmacia/, 'health'],
    [/suscrip|stream|entreten/, 'media'],
    [/mercado pago/, 'phone'],
    [/comisi|banco/, 'bank'],
    [/cuenta|servicio|plan|luz|agua/, 'bolt'],
    [/compra|tienda|ropa/, 'bag'],
  ];
  return rules.find(([re]) => re.test(n))?.[1] ?? 'card';
}
