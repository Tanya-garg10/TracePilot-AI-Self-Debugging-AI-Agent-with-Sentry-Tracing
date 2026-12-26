import { getAllSpans, listExperiments, listRuns } from './db.ts';
import type { DemoScenario, DiagnosticFinding } from './types.ts';

export const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: 'scenario-q3-savings',
    title: 'Q3 vs Q4 Cost Reduction Audit',
    category: 'Data + Math',
    task: 'Look up billing-agent metrics for Q3-2026 and Q4-2026, calculate the percentage reduction in monthly cost and average latency using the calculator, and summarize what drove the improvement.',
    description: 'Exercises data_lookup, calculator, and document_search together. Great for comparing Baseline vs Optimized token usage.',
    recommended_simulate_failure: true,
  },
  {
    id: 'scenario-sentry-spans',
    title: 'Sentry GenAI Instrumentation Guide',
    category: 'Knowledge Base',
    task: 'Search the knowledge base for Sentry GenAI span conventions and retry policy best practices, then summarize the key implementation steps in 4 concise bullets.',
    description: 'Tests multi-document retrieval and structured text summarization.',
    recommended_simulate_failure: false,
  },
  {
    id: 'scenario-incident-triage',
    title: 'Incident Postmortem & Pricing Check',
    category: 'Failure Demo',
    task: 'Search the knowledge base for the Q3 support agent loop incident postmortem, look up model pricing, and compute how much input token bloat occurred as a percentage increase from 1450 to 4820 tokens.',
    description: 'Demonstrates controlled recoverable 429 tool failure capture, retry tracing, and quantitative root-cause analysis.',
    recommended_simulate_failure: true,
  },
  {
    id: 'scenario-search-agent-sla',
    title: 'Search Agent SLA Readiness',
    category: 'Reliability',
    task: 'Check search-agent metrics across Q1-2026 to Q4-2026, calculate the total drop in error rate percentage points from Q1 to Q4, and note whether it met its SLA targets.',
    description: 'Multi-row structured SQLite lookup combined with exact arithmetic evaluation.',
    recommended_simulate_failure: false,
  },
];

export function computeOverview() {
  const runs = listRuns({ limit: 250 });
  const experiments = listExperiments();
  const totalRuns = runs.length;

  if (totalRuns === 0) {
    return {
      total_runs: 0,
      avg_latency_ms: 0,
      total_tokens: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      estimated_cost_usd: 0,
      failed_tool_calls: 0,
      total_tool_calls: 0,
      cache_hits: 0,
      optimization_improvements: null as {
        experiments_count: number;
        avg_latency_delta_pct: number | null;
        avg_tokens_delta_pct: number | null;
        avg_cost_delta_pct: number | null;
      } | null,
      recent_runs: [],
      series: [],
    };
  }

  const avgLatency =
    runs.reduce((acc, r) => acc + r.latency_ms, 0) / totalRuns;
  const totalInput = runs.reduce((acc, r) => acc + r.input_tokens, 0);
  const totalOutput = runs.reduce((acc, r) => acc + r.output_tokens, 0);
  const totalTokens = runs.reduce((acc, r) => acc + r.total_tokens, 0);
  const totalCost = runs.reduce((acc, r) => acc + r.estimated_cost_usd, 0);
  const failedTools = runs.reduce((acc, r) => acc + r.failed_tool_calls_count, 0);
  const totalTools = runs.reduce((acc, r) => acc + r.tool_calls_count, 0);
  const cacheHits = runs.reduce((acc, r) => acc + r.cache_hits_count, 0);

  const validExps = experiments.filter((e) => e.deltas);
  const avgOrNull = (vals: Array<number | null | undefined>) => {
    const nums = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (nums.length === 0) return null;
    return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1));
  };

  const series = [...runs]
    .reverse()
    .slice(-20)
    .map((r, idx) => ({
      index: idx + 1,
      id: r.id.slice(0, 8),
      created_at: r.created_at,
      label: `#${idx + 1} (${r.mode === 'optimized' ? 'Opt' : 'Base'})`,
      mode: r.mode,
      latency_ms: Math.round(r.latency_ms),
      input_tokens: r.input_tokens,
      output_tokens: r.output_tokens,
      total_tokens: r.total_tokens,
      estimated_cost_usd: Number(r.estimated_cost_usd.toFixed(6)),
      failed_tool_calls: r.failed_tool_calls_count,
    }));

  return {
    total_runs: totalRuns,
    avg_latency_ms: Number(avgLatency.toFixed(1)),
    total_tokens: totalTokens,
    total_input_tokens: totalInput,
    total_output_tokens: totalOutput,
    estimated_cost_usd: Number(totalCost.toFixed(6)),
    failed_tool_calls: failedTools,
    total_tool_calls: totalTools,
    cache_hits: cacheHits,
    optimization_improvements:
      validExps.length > 0
        ? {
            experiments_count: validExps.length,
            avg_latency_delta_pct: avgOrNull(validExps.map((e) => e.deltas?.latency_pct)),
            avg_tokens_delta_pct: avgOrNull(validExps.map((e) => e.deltas?.total_tokens_pct)),
            avg_cost_delta_pct: avgOrNull(validExps.map((e) => e.deltas?.cost_pct)),
          }
        : null,
    recent_runs: runs.slice(0, 8),
    series,
  };
}

export function computeDiagnostics(): {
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
} {
  const runs = listRuns({ limit: 250 });
  const spans = getAllSpans();
  const findings: DiagnosticFinding[] = [];

  const failedToolRuns = runs.filter((r) => r.failed_tool_calls_count > 0);
  const failedToolSpans = spans.filter((s) => s.op === 'gen_ai.execute_tool' && s.status === 'error');
  const duplicateRuns = runs.filter((r) => r.duplicate_calls_count > 0 && r.cache_hits_count < r.duplicate_calls_count);
  const retryRuns = runs.filter((r) => r.retry_count > 0);
  const totalFailedTools = runs.reduce((acc, r) => acc + r.failed_tool_calls_count, 0);
  const totalDuplicates = runs.reduce((acc, r) => acc + r.duplicate_calls_count, 0);
  const totalRetries = runs.reduce((acc, r) => acc + r.retry_count, 0);
  const totalCacheHits = runs.reduce((acc, r) => acc + r.cache_hits_count, 0);

  const baselineRuns = runs.filter((r) => r.mode === 'baseline');
  const optimizedRuns = runs.filter((r) => r.mode === 'optimized');
  const baselineAvgIn =
    baselineRuns.length > 0
      ? Math.round(baselineRuns.reduce((a, r) => a + r.input_tokens, 0) / baselineRuns.length)
      : 0;
  const optimizedAvgIn =
    optimizedRuns.length > 0
      ? Math.round(optimizedRuns.reduce((a, r) => a + r.input_tokens, 0) / optimizedRuns.length)
      : 0;

  if (failedToolRuns.length > 0) {
    const toolCounts: Record<string, number> = {};
    for (const s of failedToolSpans) {
      const name = String(s.attributes['gen_ai.tool.name'] || s.name);
      toolCounts[name] = (toolCounts[name] || 0) + 1;
    }
    const breakdown = Object.entries(toolCounts)
      .map(([name, cnt]) => `${name} (${cnt})`)
      .join(', ');

    findings.push({
      id: 'finding-tool-failures',
      category: 'tool_failure',
      severity: totalFailedTools >= 3 ? 'high' : 'medium',
      title: 'Recoverable & terminal tool call failures detected',
      description: `${totalFailedTools} failed tool execution(s) recorded across ${failedToolRuns.length} run(s). Affected tools: ${breakdown || 'unknown'}.`,
      recommendation:
        'Validate tool arguments with strict schemas before invocation and apply bounded retries with short jittered backoff only for retryable errors (e.g., HTTP 429).',
      affected_runs: failedToolRuns.slice(0, 8).map((r) => r.id),
      occurrences: totalFailedTools,
      measured_impact: `${totalFailedTools} failed span(s) logged`,
    });
  }

  if (duplicateRuns.length > 0) {
    const uncached = duplicateRuns.reduce(
      (acc, r) => acc + Math.max(0, r.duplicate_calls_count - r.cache_hits_count),
      0
    );
    findings.push({
      id: 'finding-repeated-calls',
      category: 'repeated_call',
      severity: uncached >= 3 ? 'high' : 'medium',
      title: 'Uncached repeated tool invocations observed',
      description: `${uncached} duplicate read-only tool call(s) executed without hitting cache across ${duplicateRuns.length} run(s).`,
      recommendation:
        'Enable SHA-256 argument-normalized tool result caching in Optimized Mode to eliminate redundant round trips and reduce input context bloat.',
      affected_runs: duplicateRuns.slice(0, 8).map((r) => r.id),
      occurrences: uncached,
      measured_impact: `${uncached} avoidable tool call(s)`,
    });
  }

  if (retryRuns.length > 0) {
    const highRetryRuns = retryRuns.filter((r) => r.retry_count >= 2);
    findings.push({
      id: 'finding-retries',
      category: 'excessive_retries',
      severity: highRetryRuns.length > 0 ? 'high' : 'low',
      title: 'Tool retry attempts adding execution latency',
      description: `${totalRetries} retry attempt(s) recorded across ${retryRuns.length} run(s)${highRetryRuns.length > 0 ? `, including ${highRetryRuns.length} run(s) with 2+ retries` : ''}.`,
      recommendation:
        'Cap retries at 1 attempt for transient errors in Optimized Mode and immediately abort non-retryable validation errors to protect tail latency.',
      affected_runs: retryRuns.slice(0, 8).map((r) => r.id),
      occurrences: totalRetries,
      measured_impact: `${totalRetries} retry span(s) executed`,
    });
  }

  const bloatedRuns = runs.filter(
    (r) => r.input_tokens > 0 && r.output_tokens > 0 && r.input_tokens / Math.max(r.output_tokens, 1) > 6
  );
  if (bloatedRuns.length > 0) {
    const avgRatio = (
      bloatedRuns.reduce((acc, r) => acc + r.input_tokens / Math.max(r.output_tokens, 1), 0) /
      bloatedRuns.length
    ).toFixed(1);
    findings.push({
      id: 'finding-token-bloat',
      category: 'token_bloat',
      severity: Number(avgRatio) > 10 ? 'high' : 'medium',
      title: 'High input-to-output token ratio detected',
      description: `${bloatedRuns.length} run(s) consumed an average of ${avgRatio}x more input tokens than output tokens, indicating verbose system instructions or unpruned tool outputs.`,
      recommendation:
        'Switch to the compact Optimized Mode system prompt, truncate raw document excerpts before appending to conversation state, and set a tight max-step guard.',
      affected_runs: bloatedRuns.slice(0, 8).map((r) => r.id),
      occurrences: bloatedRuns.length,
      measured_impact: `${avgRatio}:1 input/output token ratio`,
    });
  }

  const slowRuns = runs.filter((r) => r.latency_ms >= 5000);
  if (slowRuns.length > 0) {
    const maxLat = Math.round(Math.max(...slowRuns.map((r) => r.latency_ms)));
    findings.push({
      id: 'finding-high-latency',
      category: 'high_latency',
      severity: maxLat >= 10000 ? 'high' : 'medium',
      title: 'High end-to-end agent latency (>5s)',
      description: `${slowRuns.length} run(s) exceeded 5,000 ms total duration, peaking at ${maxLat.toLocaleString()} ms.`,
      recommendation:
        'Inspect the Execution Traces waterfall to determine whether time is concentrated in multi-turn gen_ai.chat calls or retried gen_ai.execute_tool spans.',
      affected_runs: slowRuns.slice(0, 8).map((r) => r.id),
      occurrences: slowRuns.length,
      measured_impact: `Peak ${maxLat.toLocaleString()} ms`,
    });
  }

  return {
    summary: {
      runs_analyzed: runs.length,
      total_findings: findings.length,
      failed_tool_calls: totalFailedTools,
      duplicate_calls: totalDuplicates,
      total_retries: totalRetries,
      cache_hits: totalCacheHits,
      baseline_avg_input_tokens: baselineAvgIn,
      optimized_avg_input_tokens: optimizedAvgIn,
    },
    findings,
  };
}

export function computeAnalytics() {
  const runs = listRuns({ limit: 250 });
  const spans = getAllSpans();

  const timeline = [...runs].reverse().map((r, i) => ({
    run: `#${i + 1}`,
    id: r.id,
    created_at: r.created_at,
    mode: r.mode,
    input_tokens: r.input_tokens,
    output_tokens: r.output_tokens,
    total_tokens: r.total_tokens,
    latency_ms: Math.round(r.latency_ms),
    estimated_cost_usd: Number(r.estimated_cost_usd.toFixed(6)),
  }));

  // Tool success rates from real spans
  const toolStats = new Map<
    string,
    { tool: string; total: number; succeeded: number; failed: number; cache_hits: number; total_ms: number }
  >();
  for (const s of spans) {
    if (s.op !== 'gen_ai.execute_tool') continue;
    const name = String(s.attributes['gen_ai.tool.name'] || 'unknown');
    const cur = toolStats.get(name) ?? {
      tool: name,
      total: 0,
      succeeded: 0,
      failed: 0,
      cache_hits: 0,
      total_ms: 0,
    };
    cur.total += 1;
    if (s.status === 'error') cur.failed += 1;
    else cur.succeeded += 1;
    if (s.attributes['tracepilot.cache_hit'] === true) cur.cache_hits += 1;
    cur.total_ms += s.duration_ms;
    toolStats.set(name, cur);
  }

  const tools = Array.from(toolStats.values()).map((t) => ({
    tool: t.tool,
    total_calls: t.total,
    succeeded: t.succeeded,
    failed: t.failed,
    cache_hits: t.cache_hits,
    success_rate_pct: t.total > 0 ? Number(((t.succeeded / t.total) * 100).toFixed(1)) : 0,
    avg_duration_ms: t.total > 0 ? Number((t.total_ms / t.total).toFixed(1)) : 0,
  }));

  // Model performance breakdown from real runs
  const modelMap = new Map<
    string,
    {
      model: string;
      provider: string;
      runs: number;
      total_latency_ms: number;
      input_tokens: number;
      output_tokens: number;
      total_cost_usd: number;
    }
  >();
  for (const r of runs) {
    const key = `${r.provider}:${r.model}`;
    const cur = modelMap.get(key) ?? {
      model: r.model,
      provider: r.provider,
      runs: 0,
      total_latency_ms: 0,
      input_tokens: 0,
      output_tokens: 0,
      total_cost_usd: 0,
    };
    cur.runs += 1;
    cur.total_latency_ms += r.latency_ms;
    cur.input_tokens += r.input_tokens;
    cur.output_tokens += r.output_tokens;
    cur.total_cost_usd += r.estimated_cost_usd;
    modelMap.set(key, cur);
  }

  const models = Array.from(modelMap.values()).map((m) => ({
    model: m.model,
    provider: m.provider,
    runs: m.runs,
    avg_latency_ms: m.runs > 0 ? Number((m.total_latency_ms / m.runs).toFixed(1)) : 0,
    input_tokens: m.input_tokens,
    output_tokens: m.output_tokens,
    total_tokens: m.input_tokens + m.output_tokens,
    estimated_cost_usd: Number(m.total_cost_usd.toFixed(6)),
  }));

  return {
    total_runs: runs.length,
    timeline,
    tools,
    models,
  };
}
