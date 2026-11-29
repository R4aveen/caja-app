// En la web no hay pestañas nativas: se usan las pestañas de JavaScript de Expo Router.
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import { Icon, type IconName } from '@/components/icons';
import { usePrefs } from '@/lib/prefs';
import { color, font } from '@/lib/theme';

const TABS = [
  { name: 'index', title: 'Hoy', icon: 'home' },
  { name: 'movimientos', title: 'Movimientos', icon: 'list' },
  { name: 'agregar', title: 'Agregar', icon: 'add' },
  { name: 'analisis', title: 'Análisis', icon: 'chart' },
  { name: 'ajustes', title: 'Ajustes', icon: 'settings' },
] as const;

const icon = (name: IconName) =>
  function TabIcon({ color: c }: { color: ColorValue }) {
    return <Icon name={name} tint={c as string} />;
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
        tabBarStyle: { backgroundColor: color.surface, borderTopColor: color.edge, borderTopWidth: 1, height: 62 },
      }}>
      {TABS.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{ title: t.title, tabBarIcon: icon(t.icon) }} />
      ))}
    </Tabs>
  );
}
