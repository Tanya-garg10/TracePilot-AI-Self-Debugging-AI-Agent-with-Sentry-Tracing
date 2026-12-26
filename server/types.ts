export type AgentMode = 'baseline' | 'optimized';
export type RunStatus = 'ok' | 'error' | 'partial';
export type SpanStatus = 'ok' | 'error';

export interface SpanRecord {
  id: string;
  run_id: string;
  trace_id: string;
  span_id: string;
  parent_span_id: string | null;
  name: string;
  op: string;
  status: SpanStatus;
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

export interface DemoScenario {
  id: string;
  title: string;
  category: string;
  task: string;
  description: string;
  recommended_simulate_failure: boolean;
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
