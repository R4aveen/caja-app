import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type FixedExpense, type NewMovement, type Settings } from './api';

export const useDashboard = (month?: string) =>
  useQuery({ queryKey: ['dashboard', month ?? 'actual'], queryFn: () => api.dashboard(month), staleTime: 60_000 });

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
