export type PageId =
  | 'landing'
  | 'overview'
  | 'playground'
  | 'traces'
  | 'intelligence'
  | 'lab'
  | 'analytics';

export type AgentMode = 'baseline' | 'optimized';
export type RunStatus = 'ok' | 'error' | 'partial';

export interface SpanRecord {
  id: string;
  run_id: string;
  trace_id: string;
  span_id: string;
  parent_span_id: string | null;
  name: string;
  op: string;
  status: 'ok' | 'error';
  start_offset_ms: number;
  duration_ms: number;
  start_time_iso: string;
  end_time_iso: string;
  attributes: Record<string, string | number | boolean | null>;
  input_preview: string;
  output_preview: string;
  error_message: string | null;
}

export interface RunRecord {
  id: string;
  trace_id: string;
  conversation_id: string;
  task: string;
  mode: AgentMode;
  provider: string;
  model: string;
  status: RunStatus;
  final_answer: string;
  latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
  tool_calls_count: number;
  failed_tool_calls_count: number;
  retry_count: number;
  cache_hits_count: number;
  duplicate_calls_count: number;
  experiment_id: string | null;
  simulate_failure: boolean;
  error_message: string | null;
  created_at: string;
  spans?: SpanRecord[];
}

export interface ExperimentRecord {
  id: string;
  name: string;
  task: string;
  simulate_failure: boolean;
  baseline_run_id: string;
  optimized_run_id: string;
  strategies: string[];
  created_at: string;
  baseline_run?: RunRecord;
  optimized_run?: RunRecord;
  deltas?: {
    latency_ms_diff: number;
    latency_pct: number | null;
    input_tokens_diff: number;
    input_tokens_pct: number | null;
    output_tokens_diff: number;
    output_tokens_pct: number | null;
    total_tokens_diff: number;
    total_tokens_pct: number | null;
    tool_calls_diff: number;
    failed_tool_calls_diff: number;
    cost_usd_diff: number;
    cost_pct: number | null;
  };
}

export interface ConfigStatus {
  provider: 'groq' | 'google_gemini' | 'unconfigured';
  provider_label: string;
  active_model: string;
  groq_configured: boolean;
  gemini_fallback_configured: boolean;
  sentry_configured: boolean;
  sentry_environment: string;
  sentry_sample_rate: number;
  database_engine: string;
  backend_runtime: string;
  cost_label: string;
}

export interface OverviewData {
  total_runs: number;
  avg_latency_ms: number;
  total_tokens: number;
  total_input_tokens: number;
  total_output_tokens: number;
  estimated_cost_usd: number;
  failed_tool_calls: number;
  total_tool_calls: number;
  cache_hits: number;
  optimization_improvements: {
    experiments_count: number;
    avg_latency_delta_pct: number | null;
    avg_tokens_delta_pct: number | null;
    avg_cost_delta_pct: number | null;
  } | null;
  recent_runs: RunRecord[];
  series: Array<{
    index: number;
    id: string;
    created_at: string;
    label: string;
    mode: AgentMode;
    latency_ms: number;
    input_tokens: number;
    output_tokens: number;
    total_tokens: number;
    estimated_cost_usd: number;
    failed_tool_calls: number;
  }>;
}

export interface DiagnosticFinding {
  id: string;
  category: 'tool_failure' | 'repeated_call' | 'excessive_retries' | 'token_bloat' | 'high_latency';
  severity: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  recommendation: string;
  affected_runs: string[];
  occurrences: number;
  measured_impact: string;
}

export interface DiagnosticsData {
  summary: {
    runs_analyzed: number;
    total_findings: number;
    failed_tool_calls: number;
    duplicate_calls: number;
    total_retries: number;
    cache_hits: number;
    baseline_avg_input_tokens: number;
    optimized_avg_input_tokens: number;
  };
  findings: DiagnosticFinding[];
}

export interface AnalyticsData {
  total_runs: number;
  timeline: Array<{
    run: string;
    id: string;
    created_at: string;
    mode: AgentMode;
    input_tokens: number;
    output_tokens: number;
    total_tokens: number;
    latency_ms: number;
    estimated_cost_usd: number;
  }>;
  tools: Array<{
    tool: string;
    total_calls: number;
    succeeded: number;
    failed: number;
    cache_hits: number;
    success_rate_pct: number;
    avg_duration_ms: number;
  }>;
  models: Array<{
    model: string;
    provider: string;
    runs: number;
    avg_latency_ms: number;
    input_tokens: number;
    output_tokens: number;
    total_tokens: number;
    estimated_cost_usd: number;
  }>;
}

export interface ConversationSummary {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
  run_count: number;
  total_tokens: number;
}

export interface ConversationMessage {
  id: string;
  conversation_id: string;
  run_id: string | null;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  run?: RunRecord;
}

export interface DemoScenario {
  id: string;
  title: string;
  category: string;
  task: string;
  description: string;
  recommended_simulate_failure: boolean;
}
