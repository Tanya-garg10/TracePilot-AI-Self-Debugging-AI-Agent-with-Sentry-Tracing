import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ConversationMessage,
  ConversationSummary,
  ExperimentRecord,
  RunRecord,
  SpanRecord,
} from './types.ts';

let dbInstance: DatabaseSync | null = null;
let currentDbPath = '';

export function resolveDbPath(): string {
  return process.env.DATABASE_PATH?.trim() || path.resolve(process.cwd(), 'data', 'tracepilot.db');
}

export function getDb(customPath?: string): DatabaseSync {
  const targetPath = customPath || resolveDbPath();
  if (dbInstance && currentDbPath === targetPath) {
    return dbInstance;
  }
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }

  if (targetPath !== ':memory:') {
    const dir = path.dirname(targetPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initializeSchema(db);
  seedReferenceCorpus(db);
  dbInstance = db;
  currentDbPath = targetPath;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    currentDbPath = '';
  }
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      trace_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      task TEXT NOT NULL,
      mode TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      status TEXT NOT NULL,
      final_answer TEXT NOT NULL,
      latency_ms REAL NOT NULL,
      input_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      total_tokens INTEGER NOT NULL,
      estimated_cost_usd REAL NOT NULL,
      tool_calls_count INTEGER NOT NULL,
      failed_tool_calls_count INTEGER NOT NULL,
      retry_count INTEGER NOT NULL,
      cache_hits_count INTEGER NOT NULL,
      duplicate_calls_count INTEGER NOT NULL,
      experiment_id TEXT,
      simulate_failure INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS spans (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      span_id TEXT NOT NULL,
      parent_span_id TEXT,
      name TEXT NOT NULL,
      op TEXT NOT NULL,
      status TEXT NOT NULL,
      start_offset_ms REAL NOT NULL,
      duration_ms REAL NOT NULL,
      start_time_iso TEXT NOT NULL,
      end_time_iso TEXT NOT NULL,
      attributes_json TEXT NOT NULL,
      input_preview TEXT NOT NULL,
      output_preview TEXT NOT NULL,
      error_message TEXT,
      FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      run_id TEXT,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS experiments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      task TEXT NOT NULL,
      simulate_failure INTEGER NOT NULL DEFAULT 0,
      baseline_run_id TEXT NOT NULL,
      optimized_run_id TEXT NOT NULL,
      strategies_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS knowledge_docs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      summary TEXT NOT NULL,
      content TEXT NOT NULL,
      keywords TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS metric_records (
      id TEXT PRIMARY KEY,
      service_name TEXT NOT NULL,
      quarter TEXT NOT NULL,
      requests_k REAL NOT NULL,
      avg_latency_ms REAL NOT NULL,
      error_rate_pct REAL NOT NULL,
      monthly_cost_usd REAL NOT NULL,
      sla_target_pct REAL NOT NULL,
      notes TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_runs_created_at ON runs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_runs_conversation_id ON runs(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_spans_run_id ON spans(run_id);
    CREATE INDEX IF NOT EXISTS idx_spans_trace_id ON spans(trace_id);
    CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages(conversation_id);
  `);
}

// Seeds ONLY the local reference knowledge base and lookup table used by agent tools.
// Never seeds fake agent runs, traces, or dashboard metrics!
function seedReferenceCorpus(db: DatabaseSync): void {
  const existingDocs = db.prepare('SELECT COUNT(*) as cnt FROM knowledge_docs').get();
  if (Number(existingDocs?.cnt ?? 0) === 0) {
    const docs = [
      {
        id: 'kb-sentry-genai',
        title: 'Sentry GenAI Span Conventions',
        category: 'observability',
        summary: 'Official span naming and attribute conventions for AI Agent Tracing in Sentry.',
        content:
          'Sentry Agent Tracing tracks multi-step agent executions using hierarchical OpenTelemetry-aligned spans. Create a parent span with op "gen_ai.invoke_agent" for each agent invocation. Wrap every LLM inference call in a child span with op "gen_ai.chat", recording gen_ai.provider.name, gen_ai.request.model, gen_ai.response.model, gen_ai.usage.input_tokens, and gen_ai.usage.output_tokens. Wrap every external or local tool execution in a child span with op "gen_ai.execute_tool" and set gen_ai.tool.name. Group multi-turn conversations using gen_ai.conversation.id so traces surface in AI Agents Overview, Models, Tools, AI Spans, and Conversations.',
        keywords: 'sentry, span, tracing, gen_ai, invoke_agent, chat, execute_tool, conversation, attributes',
        updated_at: '2026-10-15',
      },
      {
        id: 'kb-prompt-caching',
        title: 'Reducing Token Waste in Multi-Step Agents',
        category: 'optimization',
        summary: 'Practical patterns for lowering input token growth across iterative tool loops.',
        content:
          'Multi-step agents frequently blow past token budgets due to three anti-patterns: (1) injecting verbose static system instructions and unpruned document dumps on every reasoning turn, (2) re-invoking identical read-only tools with the same normalized arguments, and (3) omitting maximum step guards. Benchmarking across controlled workloads shows argument-normalized tool result caching, compact system prompts, and concise tool output summaries eliminate duplicate round trips and often cut prompt token consumption by 25% to 55% depending on query complexity.',
        keywords: 'tokens, optimization, caching, prompt bloat, context, loop, budget, cost, latency',
        updated_at: '2026-10-18',
      },
      {
        id: 'kb-retry-policy',
        title: 'Bounded Retry Policies & Tool Validation',
        category: 'reliability',
        summary: 'Preventing retry storms and cascading latency from transient tool failures.',
        content:
          'Unbounded retries turn transient upstream rate limits (HTTP 429) or flaky timeouts into severe tail-latency spikes. Best practice enforces schema validation before tool execution (rejecting malformed arguments immediately without wasting a retry), classifies errors as retryable vs terminal, caps retries at 1-2 attempts with short jittered backoff, and attaches exception details plus retry attempt counts directly to Sentry child spans for post-incident triage.',
        keywords: 'retry, timeout, validation, 429, error, failure, rate limit, schema, backoff',
        updated_at: '2026-10-20',
      },
      {
        id: 'kb-groq-llama',
        title: 'Groq LPU Inference Characteristics',
        category: 'models',
        summary: 'Latency, tool calling, and token usage guidance for Llama models on Groq.',
        content:
          'Groq executes Llama models such as llama-3.3-70b-versatile and llama-3.1-8b-instant with high token generation throughput via its OpenAI-compatible Chat Completions endpoint. Responses return exact usage.prompt_tokens, usage.completion_tokens, and usage.total_tokens fields. Keeping tool schemas concise and JSON-serializable improves tool selection accuracy while lowering input token cost.',
        keywords: 'groq, llama, inference, latency, tool calling, tokens, api, model',
        updated_at: '2026-11-01',
      },
      {
        id: 'kb-incident-q3',
        title: 'Postmortem: Support Agent Loop Incident (Reference Sample)',
        category: 'incidents',
        summary: 'Safe sample incident report illustrating duplicate tool calls and missing stop conditions.',
        content:
          'During a reference load test, an internal research agent entered a 6-step loop repeatedly calling document_search and data_lookup for the same Q3 billing dataset. Root causes: no SHA-256 argument cache, no max-step guard, and verbose raw payload re-injection into the chat history. Average latency jumped from 1.9s to 6.4s and input tokens rose from 1,450 to 4,820 per run. Adding argument caching, strict input validation, and a 5-step cap restored latency to 1.6s and cut failed tool calls to zero.',
        keywords: 'incident, postmortem, loop, q3, latency, billing, duplicate, root cause, sample',
        updated_at: '2026-11-05',
      },
      {
        id: 'kb-cost-governance',
        title: 'Estimating and Governing AI Agent Costs',
        category: 'finance',
        summary: 'How to track token spend per trace and compare baseline vs optimized runs.',
        content:
          'Accurate cost attribution starts with capturing real prompt_tokens and completion_tokens from each model API response—never estimating from character counts when provider usage fields exist. Multiply actual token totals by documented model rates to produce clearly labeled estimated API costs. Pair cost tracking with task completion checks so optimizations never degrade answer quality just to save tokens.',
        keywords: 'cost, budget, governance, pricing, usd, tokens, api, attribution, quality',
        updated_at: '2026-11-10',
      },
    ];

    const insertDoc = db.prepare(`
      INSERT INTO knowledge_docs (id, title, category, summary, content, keywords, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const d of docs) {
      insertDoc.run(d.id, d.title, d.category, d.summary, d.content, d.keywords, d.updated_at);
    }
  }

  const existingMetrics = db.prepare('SELECT COUNT(*) as cnt FROM metric_records').get();
  if (Number(existingMetrics?.cnt ?? 0) === 0) {
    const records = [
      ['m-search-q1', 'search-agent', 'Q1-2026', 142.5, 1180, 3.2, 412.50, 99.0, 'Baseline prompt template without result cache'],
      ['m-search-q2', 'search-agent', 'Q2-2026', 198.0, 940, 1.8, 368.40, 99.0, 'Added argument validation and compact tool schema'],
      ['m-search-q3', 'search-agent', 'Q3-2026', 256.4, 810, 0.9, 329.80, 99.5, 'Enabled tool result caching and retry cap of 1'],
      ['m-search-q4', 'search-agent', 'Q4-2026', 310.2, 765, 0.6, 304.20, 99.5, 'Full Sentry Agent Tracing span monitoring active'],
      ['m-billing-q1', 'billing-agent', 'Q1-2026', 68.4, 1450, 4.7, 290.00, 99.2, 'Repeated lookup queries caused elevated retries'],
      ['m-billing-q2', 'billing-agent', 'Q2-2026', 84.1, 1320, 3.9, 315.60, 99.2, 'Higher traffic before caching rollout'],
      ['m-billing-q3', 'billing-agent', 'Q3-2026', 102.8, 890, 1.2, 224.30, 99.5, 'Added SHA-256 cache key and step limit'],
      ['m-billing-q4', 'billing-agent', 'Q4-2026', 124.5, 795, 0.7, 208.90, 99.5, 'Post-optimization steady state'],
      ['m-research-q3', 'research-agent', 'Q3-2026', 48.2, 1620, 2.8, 196.40, 98.5, 'Long summarization contexts increased input tokens'],
      ['m-research-q4', 'research-agent', 'Q4-2026', 63.7, 1080, 0.9, 142.10, 99.0, 'Added extractive pre-summarization and span pruning'],
    ];

    const insertMetric = db.prepare(`
      INSERT INTO metric_records (id, service_name, quarter, requests_k, avg_latency_ms, error_rate_pct, monthly_cost_usd, sla_target_pct, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of records) {
      insertMetric.run(...r);
    }
  }
}

export function ensureConversation(id: string, title: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT id FROM conversations WHERE id = ?').get(id);
  if (existing) {
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, id);
  } else {
    const cleanTitle = title.trim().slice(0, 80) || 'Agent Conversation';
    db.prepare(
      'INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)'
    ).run(id, cleanTitle, now, now);
  }
}

export function insertMessage(msg: Omit<ConversationMessage, 'run'>): void {
  const db = getDb();
  db.prepare(
    'INSERT INTO messages (id, conversation_id, run_id, role, content, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(msg.id, msg.conversation_id, msg.run_id, msg.role, msg.content, msg.created_at);
}

export function insertRunWithSpans(run: Omit<RunRecord, 'spans'>, spans: SpanRecord[]): void {
  const db = getDb();
  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO runs (
        id, trace_id, conversation_id, task, mode, provider, model, status,
        final_answer, latency_ms, input_tokens, output_tokens, total_tokens,
        estimated_cost_usd, tool_calls_count, failed_tool_calls_count,
        retry_count, cache_hits_count, duplicate_calls_count, experiment_id,
        simulate_failure, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      run.id,
      run.trace_id,
      run.conversation_id,
      run.task,
      run.mode,
      run.provider,
      run.model,
      run.status,
      run.final_answer,
      run.latency_ms,
      run.input_tokens,
      run.output_tokens,
      run.total_tokens,
      run.estimated_cost_usd,
      run.tool_calls_count,
      run.failed_tool_calls_count,
      run.retry_count,
      run.cache_hits_count,
      run.duplicate_calls_count,
      run.experiment_id,
      run.simulate_failure ? 1 : 0,
      run.error_message,
      run.created_at
    );

    const insertSpan = db.prepare(`
      INSERT INTO spans (
        id, run_id, trace_id, span_id, parent_span_id, name, op, status,
        start_offset_ms, duration_ms, start_time_iso, end_time_iso,
        attributes_json, input_preview, output_preview, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const s of spans) {
      insertSpan.run(
        s.id,
        s.run_id,
        s.trace_id,
        s.span_id,
        s.parent_span_id,
        s.name,
        s.op,
        s.status,
        s.start_offset_ms,
        s.duration_ms,
        s.start_time_iso,
        s.end_time_iso,
        JSON.stringify(s.attributes),
        s.input_preview,
        s.output_preview,
        s.error_message
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function mapRunRow(row: Record<string, unknown>): RunRecord {
  return {
    id: String(row.id),
    trace_id: String(row.trace_id),
    conversation_id: String(row.conversation_id),
    task: String(row.task),
    mode: String(row.mode) as RunRecord['mode'],
    provider: String(row.provider),
    model: String(row.model),
    status: String(row.status) as RunRecord['status'],
    final_answer: String(row.final_answer),
    latency_ms: Number(row.latency_ms),
    input_tokens: Number(row.input_tokens),
    output_tokens: Number(row.output_tokens),
    total_tokens: Number(row.total_tokens),
    estimated_cost_usd: Number(row.estimated_cost_usd),
    tool_calls_count: Number(row.tool_calls_count),
    failed_tool_calls_count: Number(row.failed_tool_calls_count),
    retry_count: Number(row.retry_count),
    cache_hits_count: Number(row.cache_hits_count),
    duplicate_calls_count: Number(row.duplicate_calls_count),
    experiment_id: row.experiment_id ? String(row.experiment_id) : null,
    simulate_failure: Boolean(Number(row.simulate_failure)),
    error_message: row.error_message ? String(row.error_message) : null,
    created_at: String(row.created_at),
  };
}

export function mapSpanRow(row: Record<string, unknown>): SpanRecord {
  let attributes: SpanRecord['attributes'] = {};
  try {
    attributes = JSON.parse(String(row.attributes_json || '{}'));
  } catch {
    attributes = {};
  }
  return {
    id: String(row.id),
    run_id: String(row.run_id),
    trace_id: String(row.trace_id),
    span_id: String(row.span_id),
    parent_span_id: row.parent_span_id ? String(row.parent_span_id) : null,
    name: String(row.name),
    op: String(row.op),
    status: String(row.status) as SpanRecord['status'],
    start_offset_ms: Number(row.start_offset_ms),
    duration_ms: Number(row.duration_ms),
    start_time_iso: String(row.start_time_iso),
    end_time_iso: String(row.end_time_iso),
    attributes,
    input_preview: String(row.input_preview),
    output_preview: String(row.output_preview),
    error_message: row.error_message ? String(row.error_message) : null,
  };
}

export function listRuns(filters?: {
  mode?: string;
  status?: string;
  search?: string;
  limit?: number;
}): RunRecord[] {
  const db = getDb();
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filters?.mode && (filters.mode === 'baseline' || filters.mode === 'optimized')) {
    clauses.push('mode = ?');
    params.push(filters.mode);
  }
  if (filters?.status && (filters.status === 'ok' || filters.status === 'error' || filters.status === 'partial')) {
    clauses.push('status = ?');
    params.push(filters.status);
  }
  if (filters?.search?.trim()) {
    const q = `%${filters.search.trim()}%`;
    clauses.push('(task LIKE ? OR trace_id LIKE ? OR model LIKE ? OR id LIKE ?)');
    params.push(q, q, q, q);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(Math.max(Number(filters?.limit ?? 100), 1), 250);
  const rows = db
    .prepare(`SELECT * FROM runs ${where} ORDER BY created_at DESC LIMIT ?`)
    .all(...params, limit);
  return rows.map(mapRunRow);
}

export function getRunById(runId: string): RunRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM runs WHERE id = ?').get(runId);
  if (!row) return null;
  const run = mapRunRow(row);
  const spanRows = db
    .prepare('SELECT * FROM spans WHERE run_id = ? ORDER BY start_offset_ms ASC')
    .all(runId);
  run.spans = spanRows.map(mapSpanRow);
  return run;
}

export function getAllSpans(): SpanRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM spans ORDER BY start_time_iso DESC').all();
  return rows.map(mapSpanRow);
}

export function deleteRunById(runId: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM runs WHERE id = ?').run(runId);
  return Number(res.changes) > 0;
}

export function listConversations(): ConversationSummary[] {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT
        c.id,
        c.title,
        c.created_at,
        c.updated_at,
        COUNT(DISTINCT m.id) as message_count,
        COUNT(DISTINCT r.id) as run_count,
        COALESCE(SUM(r.total_tokens), 0) as total_tokens
      FROM conversations c
      LEFT JOIN messages m ON m.conversation_id = c.id
      LEFT JOIN runs r ON r.conversation_id = c.id
      GROUP BY c.id
      ORDER BY c.updated_at DESC
      LIMIT 50
    `)
    .all();

  return rows.map((row) => ({
    id: String(row.id),
    title: String(row.title),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    message_count: Number(row.message_count),
    run_count: Number(row.run_count),
    total_tokens: Number(row.total_tokens),
  }));
}

export function getConversationMessages(conversationId: string): ConversationMessage[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(conversationId);

  return rows.map((row) => {
    const runId = row.run_id ? String(row.run_id) : null;
    return {
      id: String(row.id),
      conversation_id: String(row.conversation_id),
      run_id: runId,
      role: String(row.role) as 'user' | 'assistant',
      content: String(row.content),
      created_at: String(row.created_at),
      run: runId ? getRunById(runId) ?? undefined : undefined,
    };
  });
}

export function deleteConversationById(conversationId: string): boolean {
  const db = getDb();
  db.prepare('DELETE FROM runs WHERE conversation_id = ?').run(conversationId);
  const res = db.prepare('DELETE FROM conversations WHERE id = ?').run(conversationId);
  return Number(res.changes) > 0;
}

export function insertExperiment(exp: Omit<ExperimentRecord, 'baseline_run' | 'optimized_run' | 'deltas'>): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO experiments (
      id, name, task, simulate_failure, baseline_run_id, optimized_run_id, strategies_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    exp.id,
    exp.name,
    exp.task,
    exp.simulate_failure ? 1 : 0,
    exp.baseline_run_id,
    exp.optimized_run_id,
    JSON.stringify(exp.strategies),
    exp.created_at
  );
}

function pctChange(before: number, after: number): number | null {
  if (before === 0) return after === 0 ? 0 : null;
  return Number((((after - before) / before) * 100).toFixed(1));
}

export function listExperiments(): ExperimentRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM experiments ORDER BY created_at DESC LIMIT 50').all();
  return rows.map((row) => {
    const baseline = getRunById(String(row.baseline_run_id)) ?? undefined;
    const optimized = getRunById(String(row.optimized_run_id)) ?? undefined;
    let strategies: string[] = [];
    try {
      strategies = JSON.parse(String(row.strategies_json || '[]'));
    } catch {
      strategies = [];
    }

    const deltas =
      baseline && optimized
        ? {
            latency_ms_diff: Number((optimized.latency_ms - baseline.latency_ms).toFixed(1)),
            latency_pct: pctChange(baseline.latency_ms, optimized.latency_ms),
            input_tokens_diff: optimized.input_tokens - baseline.input_tokens,
            input_tokens_pct: pctChange(baseline.input_tokens, optimized.input_tokens),
            output_tokens_diff: optimized.output_tokens - baseline.output_tokens,
            output_tokens_pct: pctChange(baseline.output_tokens, optimized.output_tokens),
            total_tokens_diff: optimized.total_tokens - baseline.total_tokens,
            total_tokens_pct: pctChange(baseline.total_tokens, optimized.total_tokens),
            tool_calls_diff: optimized.tool_calls_count - baseline.tool_calls_count,
            failed_tool_calls_diff: optimized.failed_tool_calls_count - baseline.failed_tool_calls_count,
            cost_usd_diff: Number((optimized.estimated_cost_usd - baseline.estimated_cost_usd).toFixed(6)),
            cost_pct: pctChange(baseline.estimated_cost_usd, optimized.estimated_cost_usd),
          }
        : undefined;

    return {
      id: String(row.id),
      name: String(row.name),
      task: String(row.task),
      simulate_failure: Boolean(Number(row.simulate_failure)),
      baseline_run_id: String(row.baseline_run_id),
      optimized_run_id: String(row.optimized_run_id),
      strategies,
      created_at: String(row.created_at),
      baseline_run: baseline,
      optimized_run: optimized,
      deltas,
    };
  });
}

export function deleteExperimentById(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM experiments WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export function getKnowledgeCorpus() {
  const db = getDb();
  const docs = db.prepare('SELECT id, title, category, summary, updated_at FROM knowledge_docs ORDER BY updated_at DESC').all();
  const metrics = db.prepare('SELECT * FROM metric_records ORDER BY service_name, quarter').all();
  return { docs, metrics };
}
