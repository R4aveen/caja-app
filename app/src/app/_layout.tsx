import { Barlow_400Regular, Barlow_500Medium, Barlow_600SemiBold } from '@expo-google-fonts/barlow';
import { BarlowCondensed_600SemiBold, BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme, View } from 'react-native';
import { color, font, setScheme } from '@/lib/theme';

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

export default function RootLayout() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  setScheme(scheme);
  const [loaded, error] = useFonts({
    Barlow_400Regular,
    Barlow_500Medium,
    Barlow_600SemiBold,
    BarlowCondensed_600SemiBold,
    BarlowCondensed_700Bold,
  });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {/* La key vuelve a montar todo al cambiar de modo, para que cada pantalla tome la paleta nueva. */}
      <View key={scheme} style={{ flex: 1, backgroundColor: color.concrete }}>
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
      </Stack>
      </View>
    </QueryClientProvider>
  );
}
