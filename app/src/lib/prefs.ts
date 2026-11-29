// Preferencias de este dispositivo: apariencia y comportamiento. No viajan a la planilla.
import * as Haptics from 'expo-haptics';
import { useSyncExternalStore } from 'react';
import { store } from './storage';

export interface Prefs {
  theme: 'system' | 'light' | 'dark';
  accent: 'aqua' | 'violeta';
  hideAmounts: boolean;
  motion: boolean;
  haptics: boolean;
  account: string;
  /** cómo se calcula cuánto puedes gastar: desde el último sueldo, o con el saldo total de la planilla */
  budgetBase: 'ciclo' | 'saldo';
}

const KEY = 'caja.prefs';
const DEFAULTS: Prefs = { theme: 'system', accent: 'aqua', hideAmounts: false, motion: true, haptics: true, account: 'Banco de Chile', budgetBase: 'ciclo' };

let current = DEFAULTS;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const getPrefs = () => current;

export async function loadPrefs() {
  try {
    const raw = await store.get(KEY);
    if (raw) current = { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    // Si lo guardado no se puede leer, se sigue con los valores de fábrica.
  }
  emit();
}

export function setPrefs(patch: Partial<Prefs>) {
  current = { ...current, ...patch };
  emit();
  void store.set(KEY, JSON.stringify(current)).catch(() => {});
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const usePrefs = () => useSyncExternalStore(subscribe, getPrefs, getPrefs);

/** Vibración de confirmación o error, si está activada. */
export function buzz(ok: boolean) {
  if (!current.haptics) return;
  void Haptics.notificationAsync(ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => {});
}
