import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePrefs } from './prefs';
import { api, type FixedExpense, type NewMovement, type Settings, type TagKind } from './api';

export const useDashboard = (month?: string) => {
  const base = usePrefs().budgetBase;
  return useQuery({ queryKey: ['dashboard', month ?? 'actual', base], queryFn: () => api.dashboard(month, base), staleTime: 60_000 });
};

export const useMovements = (month?: string) =>
  useQuery({ queryKey: ['movements', month ?? 'todos'], queryFn: () => api.movements(month), staleTime: 60_000 });

export const usePending = () =>
  useQuery({ queryKey: ['pending'], queryFn: api.pending, staleTime: 60_000, retry: false });

function useRefreshAll() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

export function useAddMovements() {
  const refresh = useRefreshAll();
  return useMutation({ mutationFn: (items: NewMovement[]) => api.add(items), onSuccess: refresh });
}

export function useImportCommit() {
  const refresh = useRefreshAll();
  return useMutation({ mutationFn: (v: { b64: string; account?: string }) => api.importCommit(v.b64, v.account), onSuccess: refresh });
}

export function useSaveSettings() {
  const refresh = useRefreshAll();
  return useMutation({ mutationFn: (s: Partial<Settings>) => api.settings(s), onSuccess: refresh });
}

export function useSaveFixed() {
  const refresh = useRefreshAll();
  return useMutation({ mutationFn: (items: FixedExpense[]) => api.saveFixed(items), onSuccess: refresh });
}

export const useInsights = () => useQuery({ queryKey: ['insights'], queryFn: api.insights, staleTime: 5 * 60_000, retry: false });

export const usePeople = () => useQuery({ queryKey: ['people'], queryFn: api.people, staleTime: 60_000, retry: false });

/** Anota el saldo que ves en el banco: la planilla agrega un ajuste por lo que falta. */
export function useBankBalance() {
  const refresh = useRefreshAll();
  return useMutation({ mutationFn: (v: { account: string; balance: number }) => api.balance(v.account, v.balance), onSuccess: refresh });
}

export function useSetTag() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (v: { row: number; date: string; amount: number; kind: TagKind | null; person?: string; mine?: number }) => api.setTag(v),
    onSuccess: refresh,
  });
}
