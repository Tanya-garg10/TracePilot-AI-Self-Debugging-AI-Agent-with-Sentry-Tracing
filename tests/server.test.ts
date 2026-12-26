import assert from 'node:assert/strict';
import test from 'node:test';
import { closeDb, getDb, getRunById, insertRunWithSpans } from '../server/db.ts';
import { computeAnalytics, computeDiagnostics, computeOverview } from '../server/diagnostics.ts';
import { estimateCostUsd } from '../server/pricing.ts';
import { sanitizeText } from '../server/sentry.ts';
import {
  executeToolOperation,
  normalizeArgsKey,
  safeEvaluateMath,
  validateToolArgs,
} from '../server/tools.ts';

test('safeEvaluateMath computes valid expressions and blocks unsafe syntax', () => {
  assert.equal(safeEvaluateMath('(4820 - 1450) / 4820 * 100') > 69.9, true);
  assert.equal(safeEvaluateMath('round(sqrt(144) + 2^3, 2)'), 20);
  assert.throws(() => safeEvaluateMath('10 / 0'), /Division by zero/);
  assert.throws(() => safeEvaluateMath('process.exit(1)'), /not permitted|unsupported|Expected/i);
  assert.throws(() => safeEvaluateMath('eval("1+1")'), /not permitted|unsupported/i);
});

test('normalizeArgsKey produces stable hashes regardless of key order or whitespace', () => {
  const k1 = normalizeArgsKey('document_search', { query: ' Sentry Spans ', limit: 3 });
  const k2 = normalizeArgsKey('document_search', { limit: 3, query: 'sentry spans' });
  assert.equal(k1, k2);
});

test('sanitizeText redacts API keys and bearer tokens', () => {
  const input = 'key=gsk_1234567890abcdef auth=Bearer superSecretToken999';
  const cleaned = sanitizeText(input);
  assert.equal(cleaned.includes('gsk_1234567890'), false);
  assert.equal(cleaned.includes('superSecretToken999'), false);
  assert.equal(cleaned.includes('[REDACTED]'), true);
});

test('estimateCostUsd calculates positive cost accurately from published rates', () => {
  const cost = estimateCostUsd('llama-3.3-70b-versatile', 1_000_000, 1_000_000);
  assert.equal(cost, 1.38);
});

test('tools search SQLite reference corpus, validate args, and summarize text safely', () => {
  process.env.DATABASE_PATH = ':memory:';
  getDb(':memory:');

  const searchArgs = validateToolArgs('document_search', { query: 'sentry span', limit: 2 });
  const searchRes = executeToolOperation('document_search', searchArgs, true);
  assert.equal(Number(searchRes.match_count) >= 1, true);

  const lookupArgs = validateToolArgs('data_lookup', {
    dataset: 'agent_metrics',
    service_name: 'billing-agent',
    quarter: 'Q3-2026',
  });
  const lookupRes = executeToolOperation('data_lookup', lookupArgs, true);
  assert.equal(Number(lookupRes.row_count), 1);

  const summaryRes = executeToolOperation(
    'text_summarizer',
    {
      text: 'Latency dropped from 1450 ms to 795 ms after caching. Error rates fell from 4.7% to 0.7%. Sentry spans pinpointed duplicate lookup calls.',
      max_bullets: 2,
    },
    true
  );
  assert.equal(Array.isArray(summaryRes.summary_bullets), true);
  assert.throws(() => validateToolArgs('data_lookup', { dataset: 'secrets' }));

  closeDb();
});

test('SQLite persistence drives real overview, diagnostics, and analytics without fake defaults', () => {
  process.env.DATABASE_PATH = ':memory:';
  getDb(':memory:');

  const emptyOverview = computeOverview();
  assert.equal(emptyOverview.total_runs, 0);
  assert.equal(computeDiagnostics().findings.length, 0);

  insertRunWithSpans(
    {
      id: 'run_unit_1',
      trace_id: 'trace_unit_abc123',
      conversation_id: 'conv_unit_1',
      task: 'Audit billing agent Q3 vs Q4 latency',
      mode: 'baseline',
      provider: 'groq',
      model: 'llama-3.3-70b-versatile',
      status: 'ok',
      final_answer: 'Latency improved by 10.7%.',
      latency_ms: 1420.5,
      input_tokens: 1800,
      output_tokens: 150,
      total_tokens: 1950,
      estimated_cost_usd: estimateCostUsd('llama-3.3-70b-versatile', 1800, 150),
      tool_calls_count: 2,
      failed_tool_calls_count: 1,
      retry_count: 1,
      cache_hits_count: 0,
      duplicate_calls_count: 1,
      experiment_id: null,
      simulate_failure: true,
      error_message: null,
      created_at: new Date().toISOString(),
    },
    [
      {
        id: 'sp_unit_1',
        run_id: 'run_unit_1',
        trace_id: 'trace_unit_abc123',
        span_id: 'span001',
        parent_span_id: null,
        name: 'invoke_agent tracepilot_research_agent',
        op: 'gen_ai.invoke_agent',
        status: 'ok',
        start_offset_ms: 0,
        duration_ms: 1420.5,
        start_time_iso: new Date().toISOString(),
        end_time_iso: new Date().toISOString(),
        attributes: { 'gen_ai.operation.name': 'invoke_agent', 'gen_ai.agent.name': 'tracepilot_research_agent' },
        input_preview: 'Audit billing agent',
        output_preview: 'Latency improved',
        error_message: null,
      },
      {
        id: 'sp_unit_2',
        run_id: 'run_unit_1',
        trace_id: 'trace_unit_abc123',
        span_id: 'span002',
        parent_span_id: 'span001',
        name: 'execute_tool data_lookup',
        op: 'gen_ai.execute_tool',
        status: 'error',
        start_offset_ms: 300,
        duration_ms: 95.0,
        start_time_iso: new Date().toISOString(),
        end_time_iso: new Date().toISOString(),
        attributes: { 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': 'data_lookup' },
        input_preview: '{"dataset":"agent_metrics"}',
        output_preview: '',
        error_message: 'Simulated transient 429',
      },
    ]
  );

  const loaded = getRunById('run_unit_1');
  assert.equal(loaded?.spans?.length, 2);

  const overview = computeOverview();
  assert.equal(overview.total_runs, 1);
  assert.equal(overview.failed_tool_calls, 1);

  const diag = computeDiagnostics();
  assert.equal(diag.summary.total_findings >= 2, true);

  const analytics = computeAnalytics();
  assert.equal(analytics.tools[0]?.tool, 'data_lookup');
  assert.equal(analytics.tools[0]?.failed, 1);

  closeDb();
});
