// En la web no hay pestañas nativas: se usan las pestañas de JavaScript de Expo Router.
import { Tabs } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue } from 'react-native';
import { usePrefs } from '@/lib/prefs';
import { color, font } from '@/lib/theme';

const TABS = [
  { name: 'index', title: 'Hoy', icon: 'train' },
  { name: 'movimientos', title: 'Movimientos', icon: 'receipt_long' },
  { name: 'agregar', title: 'Agregar', icon: 'add_box' },
  { name: 'analisis', title: 'Análisis', icon: 'bar_chart' },
  { name: 'ajustes', title: 'Ajustes', icon: 'settings' },
] as const;

const icon = (name: string) =>
  function TabIcon({ color: c }: { color: ColorValue }) {
    return <SymbolView name={{ web: name } as SymbolViewProps['name']} tintColor={c} size={22} />;
  };

export default function TabsLayout() {
  usePrefs(); // vuelve a dibujar la barra cuando cambia la apariencia
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: color.line,
        tabBarInactiveTintColor: color.inkSoft,
        tabBarActiveBackgroundColor: color.lineSoft,
        tabBarLabelStyle: { fontFamily: font.bodyBold, fontSize: 12 },
        tabBarStyle: { backgroundColor: color.surface, borderTopColor: color.edge, borderTopWidth: 2, height: 62 },
      }}>
      {TABS.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{ title: t.title, tabBarIcon: icon(t.icon) }} />
      ))}
    </Tabs>
  );
}
