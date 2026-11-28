import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type NewMovement, type Settings } from './api';

export const useDashboard = (month?: string) =>
  useQuery({ queryKey: ['dashboard', month ?? 'actual'], queryFn: () => api.dashboard(month), staleTime: 60_000 });

export const useMovements = (month?: string) =>
  useQuery({ queryKey: ['movements', month ?? 'todos'], queryFn: () => api.movements(month), staleTime: 60_000 });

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
  return useMutation({ mutationFn: (b64: string) => api.importCommit(b64), onSuccess: refresh });
}

export function useSaveSettings() {
  const refresh = useRefreshAll();
  return useMutation({ mutationFn: (s: Partial<Settings>) => api.settings(s), onSuccess: refresh });
}
