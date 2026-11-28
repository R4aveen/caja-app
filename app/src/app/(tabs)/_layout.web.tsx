// En la web no hay pestañas nativas: se usan las pestañas de JavaScript de Expo Router.
import { Tabs } from 'expo-router';
import { color, font } from '@/lib/theme';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: color.line,
        tabBarInactiveTintColor: color.inkSoft,
        tabBarLabelStyle: { fontFamily: font.bodyMedium, fontSize: 12 },
        tabBarIconStyle: { display: 'none' },
        tabBarStyle: { backgroundColor: color.surface, borderTopColor: color.rule },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Hoy' }} />
      <Tabs.Screen name="movimientos" options={{ title: 'Movimientos' }} />
      <Tabs.Screen name="agregar" options={{ title: 'Agregar' }} />
      <Tabs.Screen name="analisis" options={{ title: 'Análisis' }} />
      <Tabs.Screen name="ajustes" options={{ title: 'Ajustes' }} />
    </Tabs>
  );
}
