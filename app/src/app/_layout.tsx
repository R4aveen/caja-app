import { Barlow_400Regular, Barlow_500Medium, Barlow_600SemiBold } from '@expo-google-fonts/barlow';
import { BarlowCondensed_600SemiBold, BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Platform, useColorScheme, View } from 'react-native';
import { ReducedMotionConfig, ReduceMotion } from 'react-native-reanimated';
import { setMasked } from '@/lib/format';
import { loadPrefs, usePrefs } from '@/lib/prefs';
import { color, font, setAppearance } from '@/lib/theme';

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

// En el teléfono React Query no se entera solo de que volviste a la app; los movimientos llegan por su cuenta.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));
}

export default function RootLayout() {
  const system = useColorScheme() === 'dark' ? 'dark' : 'light';
  const prefs = usePrefs();
  const scheme = prefs.theme === 'system' ? system : prefs.theme;
  setAppearance(scheme, prefs.accent);
  setMasked(prefs.hideAmounts);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void loadPrefs().finally(() => setReady(true));
  }, []);
  const [loaded, error] = useFonts({
    Barlow_400Regular,
    Barlow_500Medium,
    Barlow_600SemiBold,
    BarlowCondensed_600SemiBold,
    BarlowCondensed_700Bold,
  });

  useEffect(() => {
    if ((loaded || error) && ready) SplashScreen.hideAsync();
  }, [loaded, error, ready]);

  if ((!loaded && !error) || !ready) return null;

  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {prefs.motion ? null : <ReducedMotionConfig mode={ReduceMotion.Always} />}
      {/* La key vuelve a montar todo al cambiar la apariencia, para que cada pantalla la tome. */}
      <View key={`${scheme}-${prefs.accent}-${prefs.hideAmounts}`} style={{ flex: 1, backgroundColor: color.concrete }}>
      <Stack screenOptions={{ contentStyle: { backgroundColor: color.concrete } }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="fijos"
          options={{
            presentation: 'modal',
            title: 'Gastos fijos',
            headerTitleStyle: { fontFamily: font.displaySemi, fontSize: 20, color: color.ink },
            headerTintColor: color.line,
            headerStyle: { backgroundColor: color.concrete },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="importar"
          options={{
            presentation: 'modal',
            title: 'Importar cartola',
            headerTitleStyle: { fontFamily: font.displaySemi, fontSize: 20, color: color.ink },
            headerTintColor: color.line,
            headerStyle: { backgroundColor: color.concrete },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="por-confirmar"
          options={{
            presentation: 'modal',
            title: 'Por confirmar',
            headerTitleStyle: { fontFamily: font.displaySemi, fontSize: 20, color: color.ink },
            headerTintColor: color.line,
            headerStyle: { backgroundColor: color.concrete },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="personas"
          options={{
            presentation: 'modal',
            title: 'Te deben',
            headerTitleStyle: { fontFamily: font.displaySemi, fontSize: 20, color: color.ink },
            headerTintColor: color.line,
            headerStyle: { backgroundColor: color.concrete },
            headerShadowVisible: false,
          }}
        />
      </Stack>
      </View>
    </QueryClientProvider>
  );
}
