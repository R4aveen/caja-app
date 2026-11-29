import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** Guarda en el teléfono (cifrado) o en el navegador. */
export const store = {
  get: (k: string) => (Platform.OS === 'web' ? Promise.resolve(localStorage.getItem(k)) : SecureStore.getItemAsync(k)),
  set: (k: string, v: string) => (Platform.OS === 'web' ? Promise.resolve(localStorage.setItem(k, v)) : SecureStore.setItemAsync(k, v)),
};
