import type {
  BenchmarkLogPage,
  BenchmarkLogQuery,
  BenchmarkModelOption,
  BenchmarkResultsResponse,
  BenchmarkSettings,
  BenchmarkStatus,
} from '@/types';
import { apiClient } from './client';

const BASE = '/analytics/benchmarks';

export const benchmarksApi = {
  status: () => apiClient.get<BenchmarkStatus>(BASE),
  results: () => apiClient.get<BenchmarkResultsResponse>(`${BASE}/results`),
  models: () =>
    apiClient.get<{ models: BenchmarkModelOption[]; efforts: string[] }>(`${BASE}/models`),
  logs: (query: BenchmarkLogQuery) => {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') params.set(name, String(value));
    }
    return apiClient.get<BenchmarkLogPage>(`${BASE}/logs?${params.toString()}`);
  },
  saveSettings: (settings: BenchmarkSettings) =>
    apiClient.put<BenchmarkStatus>(`${BASE}/settings`, settings),
  /** No IDs runs every configured model. */
  run: (targetIds: string[] = []) =>
    apiClient.post<BenchmarkStatus>(`${BASE}/run`, { target_ids: targetIds }),
  pause: () => apiClient.post<BenchmarkStatus>(`${BASE}/pause`, {}),
  resume: () => apiClient.post<BenchmarkStatus>(`${BASE}/resume`, {}),
  /** Naming the run keeps a late confirmation from stopping the next one. */
  cancel: (setId: string) => apiClient.post<BenchmarkStatus>(`${BASE}/cancel`, { set_id: setId }),
  /** The token is returned once; CPA keeps only its hash. */
  createRunnerToken: () => apiClient.post<{ token: string }>(`${BASE}/runner-token`, {}),
};
