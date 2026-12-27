import crypto from 'node:crypto';
import { GoogleGenAI, Type, type Content, type FunctionDeclaration } from '@google/genai';
import { ensureConversation, insertMessage, insertRunWithSpans } from './db.ts';
import { estimateCostUsd } from './pricing.ts';
import { sanitizeText, TraceCollector } from './sentry.ts';
import {
  executeToolOperation,
  normalizeArgsKey,
  RecoverableToolError,
  TOOL_DEFINITIONS,
  validateToolArgs,
  type ToolName,
} from './tools.ts';
import type { AgentMode, ConfigStatus, RunRecord } from './types.ts';

interface ToolCallIntent {
  id: string;
  name: ToolName;
  args: Record<string, unknown>;
}

interface ModelTurnResult {
  text: string;
  toolCalls: ToolCallIntent[];
  inputTokens: number;
  outputTokens: number;
  responseModel: string;
  rawAssistantMessage?: Record<string, unknown>;
  rawGeminiParts?: unknown[];
}

export function getConfigStatus(): ConfigStatus {
  const groqKey = Boolean(process.env.GROQ_API_KEY?.trim());
  const geminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  const sentryDsn = Boolean(process.env.SENTRY_DSN?.trim());

  const provider: ConfigStatus['provider'] = groqKey
    ? 'groq'
    : geminiKey
      ? 'google_gemini'
      : 'unconfigured';

  const activeModel = groqKey
    ? process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-120b'
    : geminiKey
      ? process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash'
      : 'none';

  return {
    provider,
    provider_label: groqKey
      ? 'Groq API (Llama)'
      : geminiKey
        ? 'Gemini API (Runtime Fallback)'
        : 'Not Configured',
    active_model: activeModel,
    groq_configured: groqKey,
    gemini_fallback_configured: geminiKey,
    sentry_configured: sentryDsn,
    sentry_environment: process.env.SENTRY_ENVIRONMENT?.trim() || process.env.NODE_ENV || 'development',
    sentry_sample_rate: Math.min(Math.max(Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? '1.0') || 1.0, 0), 1),
    database_engine: 'SQLite (WAL mode)',
    backend_runtime: 'Express + TypeScript (Python FastAPI included in /backend)',
    cost_label: 'Estimated from published list token rates',
  };
}

// Verbose baseline system prompt deliberately includes redundant reference guidelines
// to mirror real-world unoptimized agent prompt bloat.
const BASELINE_SYSTEM_PROMPT = `You are TracePilot Research Agent running in BASELINE (unoptimized) mode.
You have access to four tools: document_search, calculator, data_lookup, and text_summarizer.

DETAILED OPERATIONAL MANUAL (repeated verbose guidelines):
1. Always rely on tool outputs for factual claims about Sentry conventions, agent incidents, quarterly metrics, and calculations.
2. When analyzing metrics or answering questions about quarterly performance, always check data_lookup(dataset="agent_metrics") carefully.
3. For arithmetic ratios, savings percentages, or sums, ALWAYS run calculator with an exact expression instead of doing mental math.
4. For conceptual, architectural, or incident questions, search the knowledge base using document_search.
5. In baseline verification mode, cross-verify critical figures carefully by calling tools thoroughly before concluding. If a lookup mentions both a document topic and metrics, call both document_search and data_lookup.
6. When summarizing lengthy findings, you may use text_summarizer to pull structured bullets.
7. Reference context reminders: Sentry Agent Tracing uses gen_ai.invoke_agent, gen_ai.chat, and gen_ai.execute_tool spans. Attributes include gen_ai.agent.name, gen_ai.operation.name, gen_ai.provider.name, gen_ai.request.model, gen_ai.response.model, gen_ai.usage.input_tokens, gen_ai.usage.output_tokens, gen_ai.tool.name, and gen_ai.conversation.id. Never expose secrets.
8. Redundant policy reminder: Keep all reasoning grounded in observed tool outputs. Verify numbers with calculator. Do not fabricate metrics. Label estimated costs clearly as estimates. Provide a structured, thorough final answer with exact values and actionable recommendations.
9. Redundant formatting reminder: Include exact numbers, percent deltas, document titles referenced, and clear bullet takeaways in the final response.`;

const OPTIMIZED_SYSTEM_PROMPT = `You are TracePilot Research Agent (optimized mode).
Use tools efficiently: document_search, calculator, data_lookup, text_summarizer.
Rules:
- Make the minimum necessary tool calls; do not repeat identical queries.
- Use calculator for exact arithmetic, data_lookup for metrics/pricing, document_search for guides.
- Once you have sufficient evidence, stop calling tools and write a concise, accurate answer with key numbers and labeled cost estimates.`;

function toGeminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const srcProps = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
  for (const [key, prop] of Object.entries(srcProps)) {
    const typeStr = String(prop.type || 'string').toUpperCase();
    const mappedType =
      typeStr === 'NUMBER' || typeStr === 'INTEGER'
        ? Type.NUMBER
        : typeStr === 'BOOLEAN'
          ? Type.BOOLEAN
          : Type.STRING;
    properties[key] = {
      type: mappedType,
      description: String(prop.description || ''),
      ...(Array.isArray(prop.enum) ? { enum: prop.enum.map(String) } : {}),
    };
  }
  return {
    type: Type.OBJECT,
    properties,
    required: Array.isArray(schema.required) ? schema.required : [],
  };
}

function getGeminiDeclarations(): FunctionDeclaration[] {
  return TOOL_DEFINITIONS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: toGeminiSchema(tool.jsonSchema) as FunctionDeclaration['parameters'],
  }));
}

async function callGroqTurn(
  model: string,
  messages: Array<Record<string, unknown>>
): Promise<ModelTurnResult> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured.');
  }

  const tools = TOOL_DEFINITIONS.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.jsonSchema,
    },
  }));

  // gpt-oss models on Groq occasionally emit malformed tool names (e.g. leaking
  // "<|channel|>commentary" tokens), which Groq rejects with 400 tool_use_failed.
  // These failures are non-deterministic, so retry a few times before giving up.
  const MAX_ATTEMPTS = 3;
  let res: Response | undefined;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(30000),
    });

    if (res.ok) break;

    const body = await res.text();
    const isToolUseFailed = res.status === 400 && body.includes('tool_use_failed');
    if (!isToolUseFailed || attempt === MAX_ATTEMPTS) {
      throw new Error(`Groq API error (${res.status}): ${sanitizeText(body, 280)}`);
    }
  }
  if (!res) throw new Error('Groq API request was not sent.');

  const data = (await res.json()) as {
    model?: string;
    choices?: Array<{
      message?: {
        role: string;
        content?: string | null;
        tool_calls?: Array<{
          id: string;
          type: string;
          function: { name: string; arguments: string };
        }>;
      };
    }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };

  const msg = data.choices?.[0]?.message;
  for (const tc of msg?.tool_calls ?? []) {
    if (tc.function?.name) tc.function.name = tc.function.name.split('<|')[0].trim();
  }
  const toolCalls: ToolCallIntent[] = (msg?.tool_calls ?? []).map((tc) => {
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = JSON.parse(tc.function.arguments || '{}');
    } catch {
      parsedArgs = {};
    }
    return {
      id: tc.id || `tc_${crypto.randomUUID().slice(0, 8)}`,
      name: tc.function.name as ToolName,
      args: parsedArgs,
    };
  });

  return {
    text: msg?.content ?? '',
    toolCalls,
    inputTokens: Number(data.usage?.prompt_tokens ?? 0),
    outputTokens: Number(data.usage?.completion_tokens ?? 0),
    responseModel: String(data.model || model),
    rawAssistantMessage: (msg as Record<string, unknown>) ?? { role: 'assistant', content: '' },
  };
}

async function callGeminiTurn(
  model: string,
  systemInstruction: string,
  contents: Content[]
): Promise<ModelTurnResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }

  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents,
    config: {
      systemInstruction,
      temperature: 0.2,
      tools: [{ functionDeclarations: getGeminiDeclarations() }],
    },
  });

  const candidateParts = response.candidates?.[0]?.content?.parts ?? [];
  const toolCalls: ToolCallIntent[] = [];
  const textChunks: string[] = [];

  for (const part of candidateParts) {
    if (part.functionCall && part.functionCall.name) {
      toolCalls.push({
        id: part.functionCall.id || `fc_${crypto.randomUUID().slice(0, 8)}`,
        name: part.functionCall.name as ToolName,
        args: (part.functionCall.args as Record<string, unknown>) ?? {},
      });
    } else if (typeof part.text === 'string' && part.text.trim()) {
      textChunks.push(part.text);
    }
  }

  return {
    text: textChunks.join('\n').trim(),
    toolCalls,
    inputTokens: Number(response.usageMetadata?.promptTokenCount ?? 0),
    outputTokens: Number(response.usageMetadata?.candidatesTokenCount ?? 0),
    responseModel: String(response.modelVersion || model),
    rawGeminiParts: candidateParts,
  };
}

export interface ExecuteAgentParams {
  task: string;
  mode: AgentMode;
  conversationId?: string;
  simulateFailure?: boolean;
  experimentId?: string | null;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export async function executeAgentRun(params: ExecuteAgentParams): Promise<RunRecord> {
  const config = getConfigStatus();
  if (config.provider === 'unconfigured') {
    throw new Error(
      'No LLM API key configured on the backend. Set GROQ_API_KEY (recommended for Llama) or GEMINI_API_KEY in the environment.'
    );
  }

  const runId = `run_${crypto.randomUUID().slice(0, 12)}`;
  const conversationId = params.conversationId?.trim() || `conv_${crypto.randomUUID().slice(0, 10)}`;
  const collector = new TraceCollector(runId);
  const simulateFailure = Boolean(params.simulateFailure);
  const isOptimized = params.mode === 'optimized';

  const maxSteps = isOptimized ? 5 : 8;
  const maxRetries = isOptimized ? 1 : 3;
  const systemPrompt = isOptimized ? OPTIMIZED_SYSTEM_PROMPT : BASELINE_SYSTEM_PROMPT;

  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let toolCallsCount = 0;
  let failedToolCallsCount = 0;
  let retryCount = 0;
  let cacheHitsCount = 0;
  let duplicateCallsCount = 0;
  let responseModel = config.active_model;
  let finalAnswer = '';
  let runStatus: RunRecord['status'] = 'ok';
  let runErrorMessage: string | null = null;

  const toolCache = new Map<string, Record<string, unknown>>();
  const seenCallKeys = new Set<string>();
  let controlledFailureTriggered = false;

  const runStartPerf = performance.now();
  const createdAt = new Date().toISOString();

  ensureConversation(conversationId, params.task);
  if (!params.experimentId) {
    insertMessage({
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversation_id: conversationId,
      run_id: null,
      role: 'user',
      content: sanitizeText(params.task, 4000),
      created_at: createdAt,
    });
  }

  await collector.recordSpan(
    {
      name: `invoke_agent tracepilot_research_agent`,
      op: 'gen_ai.invoke_agent',
      parentSpanId: null,
      inputPreview: params.task,
      attributes: {
        'gen_ai.operation.name': 'invoke_agent',
        'gen_ai.agent.name': 'tracepilot_research_agent',
        'gen_ai.provider.name': config.provider,
        'gen_ai.request.model': config.active_model,
        'gen_ai.conversation.id': conversationId,
        'tracepilot.mode': params.mode,
        'tracepilot.simulate_failure': simulateFailure,
        'tracepilot.experiment_id': params.experimentId ?? null,
      },
    },
    async (rootCtx) => {
      try {
        const groqMessages: Array<Record<string, unknown>> = [
          { role: 'system', content: systemPrompt },
          ...(params.history ?? []).slice(-6).map((h) => ({
            role: h.role,
            content: sanitizeText(h.content, 1200),
          })),
          { role: 'user', content: params.task },
        ];

        const geminiContents: Content[] = [
          ...(params.history ?? []).slice(-6).map((h) => ({
            role: h.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: sanitizeText(h.content, 1200) }],
          })),
          { role: 'user', parts: [{ text: params.task }] },
        ];

        for (let step = 0; step < maxSteps; step++) {
          const turn = await collector.recordSpan(
            {
              name: `chat ${config.active_model}`,
              op: 'gen_ai.chat',
              parentSpanId: rootCtx.spanId,
              inputPreview: `Step ${step + 1} (${params.mode} mode) — ${params.task.slice(0, 140)}`,
              attributes: {
                'gen_ai.operation.name': 'chat',
                'gen_ai.agent.name': 'tracepilot_research_agent',
                'gen_ai.provider.name': config.provider,
                'gen_ai.request.model': config.active_model,
                'gen_ai.conversation.id': conversationId,
                'tracepilot.step_index': step + 1,
                'tracepilot.mode': params.mode,
              },
            },
            async (chatCtx) => {
              const result =
                config.provider === 'groq'
                  ? await callGroqTurn(config.active_model, groqMessages)
                  : await callGeminiTurn(config.active_model, systemPrompt, geminiContents);

              totalInputTokens += result.inputTokens;
              totalOutputTokens += result.outputTokens;
              responseModel = result.responseModel;

              chatCtx.setAttributes({
                'gen_ai.response.model': result.responseModel,
                'gen_ai.usage.input_tokens': result.inputTokens,
                'gen_ai.usage.output_tokens': result.outputTokens,
                'tracepilot.tool_calls_requested': result.toolCalls.length,
              });
              chatCtx.setOutputPreview(
                result.toolCalls.length > 0
                  ? `Requested tools: ${result.toolCalls.map((t) => t.name).join(', ')}`
                  : result.text
              );
              return result;
            }
          );

          if (turn.toolCalls.length === 0) {
            finalAnswer = turn.text.trim() || 'Agent completed with no additional text output.';
            break;
          }

          if (config.provider === 'groq' && turn.rawAssistantMessage) {
            groqMessages.push(turn.rawAssistantMessage);
          } else if (config.provider === 'google_gemini' && turn.rawGeminiParts) {
            geminiContents.push({
              role: 'model',
              parts: turn.rawGeminiParts as Content['parts'],
            });
          }

          const geminiResponseParts: NonNullable<Content['parts']> = [];

          for (const tc of turn.toolCalls) {
            toolCallsCount += 1;
            const argsKey = normalizeArgsKey(tc.name, tc.args);
            const isDuplicate = seenCallKeys.has(argsKey);
            if (isDuplicate) {
              duplicateCallsCount += 1;
            }
            seenCallKeys.add(argsKey);

            // In Optimized mode, return cached result immediately instead of re-executing.
            if (isOptimized && toolCache.has(argsKey)) {
              cacheHitsCount += 1;
              const cachedPayload = toolCache.get(argsKey)!;
              await collector.recordSpan(
                {
                  name: `execute_tool ${tc.name} (cache hit)`,
                  op: 'gen_ai.execute_tool',
                  parentSpanId: rootCtx.spanId,
                  inputPreview: JSON.stringify(tc.args),
                  attributes: {
                    'gen_ai.operation.name': 'execute_tool',
                    'gen_ai.tool.name': tc.name,
                    'gen_ai.conversation.id': conversationId,
                    'tracepilot.cache_hit': true,
                    'tracepilot.duplicate_call': true,
                    'tracepilot.mode': params.mode,
                  },
                },
                async (toolCtx) => {
                  toolCtx.setOutputPreview(JSON.stringify(cachedPayload));
                  return cachedPayload;
                }
              );

              if (config.provider === 'groq') {
                groqMessages.push({
                  role: 'tool',
                  tool_call_id: tc.id,
                  content: JSON.stringify(cachedPayload),
                });
              } else {
                geminiResponseParts.push({
                  functionResponse: {
                    name: tc.name,
                    response: cachedPayload,
                  },
                });
              }
              continue;
            }

            // Execute tool with validation, controlled recoverable failure demo, and retry loop.
            let toolOutput: Record<string, unknown> | null = null;
            let lastErr: Error | null = null;

            for (let attempt = 0; attempt <= maxRetries; attempt++) {
              if (attempt > 0) {
                retryCount += 1;
              }
              try {
                toolOutput = await collector.recordSpan(
                  {
                    name: `execute_tool ${tc.name}${attempt > 0 ? ` (retry ${attempt})` : ''}`,
                    op: 'gen_ai.execute_tool',
                    parentSpanId: rootCtx.spanId,
                    inputPreview: JSON.stringify(tc.args),
                    attributes: {
                      'gen_ai.operation.name': 'execute_tool',
                      'gen_ai.tool.name': tc.name,
                      'gen_ai.conversation.id': conversationId,
                      'tracepilot.retry_attempt': attempt,
                      'tracepilot.cache_hit': false,
                      'tracepilot.duplicate_call': isDuplicate,
                      'tracepilot.mode': params.mode,
                    },
                  },
                  async (toolCtx) => {
                    // Strict validation before execution in optimized mode
                    const validatedArgs = isOptimized ? validateToolArgs(tc.name, tc.args) : tc.args;

                    // Controlled recoverable failure demonstration on safe sample data (only once per run)
                    if (
                      simulateFailure &&
                      !controlledFailureTriggered &&
                      (tc.name === 'data_lookup' || tc.name === 'document_search')
                    ) {
                      controlledFailureTriggered = true;
                      if (!isOptimized) {
                        // Simulate a transient upstream rate-limit error on first attempt in Baseline mode
                        await new Promise((r) => setTimeout(r, 95));
                        throw new RecoverableToolError(
                          `Simulated transient upstream 429 on sample ${tc.name} endpoint (controlled demo failure, retryable).`
                        );
                      } else {
                        // Optimized mode validates & recovers on first retry cleanly without extra bloat
                        await new Promise((r) => setTimeout(r, 45));
                        throw new RecoverableToolError(
                          `Simulated transient upstream 429 on sample ${tc.name} endpoint (recovered within retry cap).`
                        );
                      }
                    }

                    const result = executeToolOperation(tc.name, validatedArgs, isOptimized);
                    toolCtx.setOutputPreview(JSON.stringify(result));
                    return result;
                  }
                );
                break;
              } catch (err) {
                failedToolCallsCount += 1;
                lastErr = err instanceof Error ? err : new Error(String(err));
                const isRetryable = err instanceof RecoverableToolError;
                if (!isRetryable || attempt >= maxRetries) {
                  break;
                }
                await new Promise((r) => setTimeout(r, isOptimized ? 60 : 140));
              }
            }

            if (toolOutput) {
              toolCache.set(argsKey, toolOutput);
              if (config.provider === 'groq') {
                groqMessages.push({
                  role: 'tool',
                  tool_call_id: tc.id,
                  content: JSON.stringify(toolOutput),
                });
              } else {
                geminiResponseParts.push({
                  functionResponse: {
                    name: tc.name,
                    response: toolOutput,
                  },
                });
              }
            } else {
              const errorPayload = {
                error: lastErr?.message || 'Tool execution failed.',
              };
              runStatus = 'partial';
              if (config.provider === 'groq') {
                groqMessages.push({
                  role: 'tool',
                  tool_call_id: tc.id,
                  content: JSON.stringify(errorPayload),
                });
              } else {
                geminiResponseParts.push({
                  functionResponse: {
                    name: tc.name,
                    response: errorPayload,
                  },
                });
              }
            }
          }

          if (config.provider === 'google_gemini' && geminiResponseParts.length > 0) {
            geminiContents.push({
              role: 'user',
              parts: geminiResponseParts,
            });
          }

          // In baseline mode, encourage a verification re-read only once when no duplicate occurred yet?
          // Better: rely purely on real model behavior, keeping baseline strictly uncached with verbose context.
        }

        if (!finalAnswer) {
          finalAnswer =
            'Reached the maximum step limit before completing a final summary. Review the execution waterfall spans for details.';
          runStatus = 'partial';
        }

        rootCtx.setAttributes({
          'gen_ai.response.model': responseModel,
          'gen_ai.usage.input_tokens': totalInputTokens,
          'gen_ai.usage.output_tokens': totalOutputTokens,
          'tracepilot.tool_calls_count': toolCallsCount,
          'tracepilot.failed_tool_calls_count': failedToolCallsCount,
          'tracepilot.retry_count': retryCount,
          'tracepilot.cache_hits_count': cacheHitsCount,
        });
        rootCtx.setOutputPreview(finalAnswer);
      } catch (err) {
        runStatus = 'error';
        runErrorMessage = sanitizeText(err instanceof Error ? err.message : String(err), 500);
        finalAnswer = `Agent execution failed: ${runErrorMessage}`;
        rootCtx.setStatus('error', runErrorMessage);
      }
    }
  );

  const latencyMs = Number(Math.max(1, performance.now() - runStartPerf).toFixed(1));
  const totalTokens = totalInputTokens + totalOutputTokens;
  const estimatedCostUsd = estimateCostUsd(responseModel, totalInputTokens, totalOutputTokens);

  const runRecord: Omit<RunRecord, 'spans'> = {
    id: runId,
    trace_id: collector.traceId,
    conversation_id: conversationId,
    task: sanitizeText(params.task, 2000),
    mode: params.mode,
    provider: config.provider,
    model: responseModel,
    status: runStatus,
    final_answer: finalAnswer,
    latency_ms: latencyMs,
    input_tokens: totalInputTokens,
    output_tokens: totalOutputTokens,
    total_tokens: totalTokens,
    estimated_cost_usd: estimatedCostUsd,
    tool_calls_count: toolCallsCount,
    failed_tool_calls_count: failedToolCallsCount,
    retry_count: retryCount,
    cache_hits_count: cacheHitsCount,
    duplicate_calls_count: duplicateCallsCount,
    experiment_id: params.experimentId ?? null,
    simulate_failure: simulateFailure,
    error_message: runErrorMessage,
    created_at: createdAt,
  };

  insertRunWithSpans(runRecord, collector.spans);

  if (!params.experimentId) {
    insertMessage({
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversation_id: conversationId,
      run_id: runId,
      role: 'assistant',
      content: finalAnswer,
      created_at: new Date().toISOString(),
    });
  }

  return {
    ...runRecord,
    spans: collector.spans,
  };
}
