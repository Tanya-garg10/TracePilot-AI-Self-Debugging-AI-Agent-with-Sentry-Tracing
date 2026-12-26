import crypto from 'node:crypto';
import * as Sentry from '@sentry/node';
import type { SpanRecord, SpanStatus } from './types.ts';

let sentryInitialized = false;
let sentryActive = false;

const SECRET_PATTERNS = [
  /gsk_[a-zA-Z0-9_-]{12,}/g,
  /AIza[a-zA-Z0-9_-]{16,}/g,
  /sk-[a-zA-Z0-9_-]{16,}/g,
  /ghp_[a-zA-Z0-9]{20,}/g,
  /Bearer\s+[a-zA-Z0-9._-]+/gi,
];

export function sanitizeText(value: string, maxLen = 900): string {
  let clean = value || '';
  for (const pattern of SECRET_PATTERNS) {
    clean = clean.replace(pattern, '[REDACTED]');
  }
  if (clean.length > maxLen) {
    return `${clean.slice(0, maxLen)}… [truncated]`;
  }
  return clean;
}

export function sanitizeObject(
  input: Record<string, string | number | boolean | null>
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(input)) {
    const lowerKey = k.toLowerCase();
    if (
      lowerKey.includes('api_key') ||
      lowerKey.includes('authorization') ||
      lowerKey.includes('secret') ||
      lowerKey.includes('token_value') ||
      lowerKey.includes('password')
    ) {
      out[k] = '[REDACTED]';
      continue;
    }
    if (typeof v === 'string') {
      out[k] = sanitizeText(v, 500);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function initSentry(): void {
  if (sentryInitialized) return;
  sentryInitialized = true;

  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) {
    sentryActive = false;
    return;
  }

  const parsedRate = Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? '1.0');
  const tracesSampleRate = Number.isFinite(parsedRate)
    ? Math.min(Math.max(parsedRate, 0), 1)
    : 1.0;

  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT?.trim() || process.env.NODE_ENV || 'development',
    tracesSampleRate,
    beforeSend(event) {
      if (event.request?.headers) {
        delete event.request.headers.authorization;
        delete event.request.headers.cookie;
      }
      if (event.message) {
        event.message = sanitizeText(event.message, 1200);
      }
      return event;
    },
    beforeSendTransaction(transaction) {
      if (transaction.spans) {
        for (const span of transaction.spans) {
          if (span.description) {
            span.description = sanitizeText(span.description, 400);
          }
        }
      }
      return transaction;
    },
  });

  sentryActive = true;
}

export function isSentryActive(): boolean {
  return sentryActive;
}

export function getSentrySampleRate(): number {
  const parsed = Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? '1.0');
  return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 1) : 1.0;
}

export class TraceCollector {
  public readonly runId: string;
  public readonly traceId: string;
  public readonly rootStartMs: number;
  public readonly spans: SpanRecord[] = [];

  constructor(runId: string) {
    this.runId = runId;
    this.traceId = crypto.randomBytes(16).toString('hex');
    this.rootStartMs = performance.now();
  }

  public async recordSpan<T>(
    params: {
      name: string;
      op: 'gen_ai.invoke_agent' | 'gen_ai.chat' | 'gen_ai.execute_tool' | string;
      parentSpanId: string | null;
      attributes: Record<string, string | number | boolean | null>;
      inputPreview?: string;
    },
    fn: (context: {
      spanId: string;
      setAttributes: (extra: Record<string, string | number | boolean | null>) => void;
      setOutputPreview: (text: string) => void;
      setStatus: (status: SpanStatus, errorMessage?: string | null) => void;
    }) => Promise<T>
  ): Promise<T> {
    const spanId = crypto.randomBytes(8).toString('hex');
    const startOffsetMs = Number(Math.max(0, performance.now() - this.rootStartMs).toFixed(2));
    const startPerf = performance.now();
    const startIso = new Date().toISOString();

    let mergedAttrs = sanitizeObject(params.attributes);
    let outputPreview = '';
    let status: SpanStatus = 'ok';
    let errorMessage: string | null = null;

    const executeInner = async (): Promise<T> => {
      try {
        const result = await fn({
          spanId,
          setAttributes: (extra) => {
            mergedAttrs = { ...mergedAttrs, ...sanitizeObject(extra) };
          },
          setOutputPreview: (text) => {
            outputPreview = sanitizeText(text, 900);
          },
          setStatus: (nextStatus, err) => {
            status = nextStatus;
            if (err !== undefined) {
              errorMessage = err ? sanitizeText(err, 500) : null;
            }
          },
        });
        return result;
      } catch (err) {
        status = 'error';
        errorMessage = sanitizeText(err instanceof Error ? err.message : String(err), 500);
        if (sentryActive) {
          Sentry.captureException(err, {
            tags: {
              'gen_ai.operation.name': params.op,
              'tracepilot.run_id': this.runId,
            },
          });
        }
        throw err;
      } finally {
        const durationMs = Number(Math.max(0.1, performance.now() - startPerf).toFixed(2));
        const endIso = new Date().toISOString();
        this.spans.push({
          id: `sp_${crypto.randomUUID().slice(0, 12)}`,
          run_id: this.runId,
          trace_id: this.traceId,
          span_id: spanId,
          parent_span_id: params.parentSpanId,
          name: params.name,
          op: params.op,
          status,
          start_offset_ms: startOffsetMs,
          duration_ms: durationMs,
          start_time_iso: startIso,
          end_time_iso: endIso,
          attributes: mergedAttrs,
          input_preview: sanitizeText(params.inputPreview ?? '', 900),
          output_preview: outputPreview,
          error_message: errorMessage,
        });
      }
    };

    if (!sentryActive) {
      return executeInner();
    }

    return Sentry.startSpan(
      {
        name: params.name,
        op: params.op,
        attributes: Object.fromEntries(
          Object.entries(mergedAttrs).filter(([, v]) => v !== null)
        ) as Record<string, string | number | boolean>,
      },
      async (sentrySpan) => {
        try {
          const result = await executeInner();
          for (const [k, v] of Object.entries(mergedAttrs)) {
            if (v !== null) {
              sentrySpan.setAttribute(k, v);
            }
          }
          sentrySpan.setStatus(
            status === 'error'
              ? { code: 2, message: errorMessage || 'error' }
              : { code: 1 }
          );
          return result;
        } catch (err) {
          sentrySpan.setStatus({
            code: 2,
            message: err instanceof Error ? err.message : 'error',
          });
          throw err;
        }
      }
    );
  }
}
