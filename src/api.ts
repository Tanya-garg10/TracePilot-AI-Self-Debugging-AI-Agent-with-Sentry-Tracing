import type {
  AgentMode,
  AnalyticsData,
  ConfigStatus,
  ConversationMessage,
  ConversationSummary,
  DemoScenario,
  DiagnosticsData,
  ExperimentRecord,
  OverviewData,
  RunRecord,
} from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export const api = {
  getConfigStatus: () => requestJson<ConfigStatus>('/api/config/status'),
  getOverview: () => requestJson<OverviewData>('/api/overview'),
  getDemoScenarios: () => requestJson<{ scenarios: DemoScenario[] }>('/api/demo-scenarios'),
  getRuns: (params?: { mode?: string; status?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.mode && params.mode !== 'all') qs.set('mode', params.mode);
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<{ runs: RunRecord[] }>(`/api/runs${query}`);
  },
  getRun: (id: string) => requestJson<{ run: RunRecord }>(`/api/runs/${encodeURIComponent(id)}`),
  deleteRun: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/runs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getConversations: () => requestJson<{ conversations: ConversationSummary[] }>('/api/conversations'),
  getConversation: (id: string) =>
    requestJson<{ conversation_id: string; messages: ConversationMessage[] }>(
      `/api/conversations/${encodeURIComponent(id)}`
    ),
  deleteConversation: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  runAgent: (payload: {
    task: string;
    mode: AgentMode;
    conversation_id?: string;
    simulate_failure?: boolean;
  }) =>
    requestJson<{ run: RunRecord }>('/api/agent/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getDiagnostics: () => requestJson<DiagnosticsData>('/api/diagnostics'),
  getAnalytics: () => requestJson<AnalyticsData>('/api/analytics'),
  getExperiments: () => requestJson<{ experiments: ExperimentRecord[] }>('/api/experiments'),
  runExperiment: (payload: {
    name?: string;
    task: string;
    simulate_failure: boolean;
    strategies?: string[];
  }) =>
    requestJson<{ experiment: ExperimentRecord }>('/api/experiments/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteExperiment: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/experiments/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};

export function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 ms';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms)} ms`;
}

export function formatTokens(count: number): string {
  if (!Number.isFinite(count)) return '0';
  return Math.round(count).toLocaleString();
}

export function formatCost(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return '$0.0000';
  if (usd < 0.01) return `$${usd.toFixed(5)}`;
  return `$${usd.toFixed(4)}`;
}

export function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function formatDeltaPct(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}
