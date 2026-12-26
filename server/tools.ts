import crypto from 'node:crypto';
import { z } from 'zod';
import { getDb } from './db.ts';
import { getPricingTable } from './pricing.ts';

export type ToolName = 'document_search' | 'calculator' | 'data_lookup' | 'text_summarizer';

export interface ToolDefinition {
  name: ToolName;
  description: string;
  jsonSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required: string[];
  };
}

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'document_search',
    description:
      'Search the local TracePilot AI knowledge base for architecture guides, Sentry GenAI span conventions, retry policies, Groq notes, optimization guidance, and sample incident reports.',
    jsonSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Short search query or keywords (e.g., "sentry spans" or "retry policy").',
        },
        category: {
          type: 'string',
          description: 'Optional filter: observability, optimization, reliability, models, incidents, finance.',
        },
        limit: {
          type: 'number',
          description: 'Max documents to return (1 to 5). Defaults to 3.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'calculator',
    description:
      'Safely evaluate arithmetic expressions (supports +, -, *, /, %, ^, parentheses, round, sqrt, abs, min, max). Use for percentages, cost deltas, totals, and ratios.',
    jsonSchema: {
      type: 'object',
      properties: {
        expression: {
          type: 'string',
          description: 'Arithmetic expression to compute, e.g. "(4820 - 1450) / 4820 * 100".',
        },
      },
      required: ['expression'],
    },
  },
  {
    name: 'data_lookup',
    description:
      'Look up structured quarterly agent metrics from the local SQLite benchmark table or reference model pricing table.',
    jsonSchema: {
      type: 'object',
      properties: {
        dataset: {
          type: 'string',
          enum: ['agent_metrics', 'model_pricing'],
          description: 'Choose "agent_metrics" for quarterly latency/error/cost records or "model_pricing" for estimated per-1M token rates.',
        },
        service_name: {
          type: 'string',
          description: 'Optional filter for agent_metrics: search-agent, billing-agent, research-agent.',
        },
        quarter: {
          type: 'string',
          description: 'Optional filter for agent_metrics: Q1-2026, Q2-2026, Q3-2026, Q4-2026.',
        },
      },
      required: ['dataset'],
    },
  },
  {
    name: 'text_summarizer',
    description:
      'Create a concise structured summary (word count, key facts with numbers, and top bullet sentences) from a block of text.',
    jsonSchema: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'Input text to summarize.',
        },
        max_bullets: {
          type: 'number',
          description: 'Maximum bullet points to extract (1 to 6). Defaults to 3.',
        },
      },
      required: ['text'],
    },
  },
];

const documentSearchSchema = z.object({
  query: z.string().trim().min(1).max(200),
  category: z.string().trim().max(50).optional(),
  limit: z.number().int().min(1).max(5).optional(),
});

const calculatorSchema = z.object({
  expression: z.string().trim().min(1).max(160),
});

const dataLookupSchema = z.object({
  dataset: z.enum(['agent_metrics', 'model_pricing']),
  service_name: z.string().trim().max(60).optional(),
  quarter: z.string().trim().max(20).optional(),
});

const textSummarizerSchema = z.object({
  text: z.string().trim().min(10).max(8000),
  max_bullets: z.number().int().min(1).max(6).optional(),
});

export function normalizeArgsKey(toolName: string, args: Record<string, unknown>): string {
  const sortedKeys = Object.keys(args).sort();
  const normalized: Record<string, unknown> = {};
  for (const key of sortedKeys) {
    const val = args[key];
    normalized[key] = typeof val === 'string' ? val.trim().toLowerCase() : val;
  }
  return crypto
    .createHash('sha256')
    .update(`${toolName}:${JSON.stringify(normalized)}`)
    .digest('hex')
    .slice(0, 16);
}

// Pure recursive-descent arithmetic evaluator (no eval / no Function constructor).
export function safeEvaluateMath(expr: string): number {
  const cleaned = expr.replace(/\s+/g, '');
  if (!/^[0-9+\-*/%^().,a-zA-Z]+$/.test(cleaned)) {
    throw new Error('Expression contains unsupported characters.');
  }

  let pos = 0;

  const peek = () => cleaned[pos];
  const consume = () => cleaned[pos++];

  const parseNumber = (): number => {
    const start = pos;
    while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) {
      pos++;
    }
    const raw = cleaned.slice(start, pos);
    const num = Number(raw);
    if (!raw || !Number.isFinite(num)) {
      throw new Error(`Invalid number near "${cleaned.slice(start, start + 10)}".`);
    }
    return num;
  };

  const parseIdentifier = (): string => {
    const start = pos;
    while (pos < cleaned.length && /[a-zA-Z]/.test(cleaned[pos])) {
      pos++;
    }
    return cleaned.slice(start, pos).toLowerCase();
  };

  const parsePrimary = (): number => {
    const ch = peek();
    if (ch === '+') {
      consume();
      return parsePrimary();
    }
    if (ch === '-') {
      consume();
      return -parsePrimary();
    }
    if (ch === '(') {
      consume();
      const val = parseExpr();
      if (consume() !== ')') {
        throw new Error('Unclosed parenthesis in expression.');
      }
      return val;
    }
    if (ch && /[a-zA-Z]/.test(ch)) {
      const fnName = parseIdentifier();
      if (consume() !== '(') {
        throw new Error(`Expected "(" after function "${fnName}".`);
      }
      const args: number[] = [];
      if (peek() !== ')') {
        args.push(parseExpr());
        while (peek() === ',') {
          consume();
          args.push(parseExpr());
        }
      }
      if (consume() !== ')') {
        throw new Error(`Expected ")" after arguments to "${fnName}".`);
      }
      switch (fnName) {
        case 'sqrt':
          if (args.length !== 1 || args[0] < 0) throw new Error('sqrt expects 1 non-negative number.');
          return Math.sqrt(args[0]);
        case 'abs':
          if (args.length !== 1) throw new Error('abs expects 1 argument.');
          return Math.abs(args[0]);
        case 'round':
          if (args.length === 1) return Math.round(args[0]);
          if (args.length === 2) {
            const factor = 10 ** Math.min(Math.max(Math.trunc(args[1]), 0), 8);
            return Math.round(args[0] * factor) / factor;
          }
          throw new Error('round expects 1 or 2 arguments.');
        case 'min':
          if (args.length === 0) throw new Error('min expects at least 1 argument.');
          return Math.min(...args);
        case 'max':
          if (args.length === 0) throw new Error('max expects at least 1 argument.');
          return Math.max(...args);
        default:
          throw new Error(`Function "${fnName}" is not permitted.`);
      }
    }
    return parseNumber();
  };

  const parsePower = (): number => {
    let base = parsePrimary();
    if (peek() === '^') {
      consume();
      const exp = parsePower();
      if (Math.abs(exp) > 100) throw new Error('Exponent out of safe bounds.');
      base = Math.pow(base, exp);
    }
    return base;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = consume();
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero.');
        left /= right;
      } else {
        if (right === 0) throw new Error('Modulo by zero.');
        left %= right;
      }
    }
    return left;
  };

  const parseExpr = (): number => {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const result = parseExpr();
  if (pos !== cleaned.length) {
    throw new Error(`Unexpected token "${cleaned.slice(pos)}" in expression.`);
  }
  if (!Number.isFinite(result)) {
    throw new Error('Expression evaluated to a non-finite value.');
  }
  return Number(result.toFixed(6));
}

export function validateToolArgs(toolName: string, rawArgs: Record<string, unknown>): Record<string, unknown> {
  switch (toolName) {
    case 'document_search':
      return documentSearchSchema.parse(rawArgs);
    case 'calculator':
      return calculatorSchema.parse(rawArgs);
    case 'data_lookup':
      return dataLookupSchema.parse(rawArgs);
    case 'text_summarizer':
      return textSummarizerSchema.parse(rawArgs);
    default:
      throw new Error(`Unknown tool "${toolName}". Allowed tools: document_search, calculator, data_lookup, text_summarizer.`);
  }
}

export class RecoverableToolError extends Error {
  public readonly retryable = true;
  constructor(message: string) {
    super(message);
    this.name = 'RecoverableToolError';
  }
}

export function executeToolOperation(
  toolName: ToolName,
  args: Record<string, unknown>,
  compactOutput: boolean
): Record<string, unknown> {
  const db = getDb();

  if (toolName === 'document_search') {
    const parsed = documentSearchSchema.parse(args);
    const terms = parsed.query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2)
      .slice(0, 6);

    const rows = parsed.category
      ? db
          .prepare('SELECT id, title, category, summary, content, keywords, updated_at FROM knowledge_docs WHERE lower(category) = ?')
          .all(parsed.category.toLowerCase())
      : db
          .prepare('SELECT id, title, category, summary, content, keywords, updated_at FROM knowledge_docs')
          .all();

    const scored = rows
      .map((row) => {
        const haystack = `${row.title} ${row.summary} ${row.content} ${row.keywords}`.toLowerCase();
        const score = terms.reduce((acc, term) => (haystack.includes(term) ? acc + 1 : acc), 0);
        return { row, score };
      })
      .filter((entry) => entry.score > 0 || terms.length === 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, parsed.limit ?? 3);

    const fallbackRows = scored.length > 0 ? scored : rows.slice(0, 2).map((row) => ({ row, score: 0 }));

    return {
      query: parsed.query,
      match_count: fallbackRows.length,
      results: fallbackRows.map(({ row, score }) => ({
        id: String(row.id),
        title: String(row.title),
        category: String(row.category),
        relevance_score: score,
        summary: String(row.summary),
        excerpt: compactOutput
          ? `${String(row.content).slice(0, 260)}${String(row.content).length > 260 ? '…' : ''}`
          : String(row.content),
        updated_at: String(row.updated_at),
      })),
    };
  }

  if (toolName === 'calculator') {
    const parsed = calculatorSchema.parse(args);
    const value = safeEvaluateMath(parsed.expression);
    return {
      expression: parsed.expression,
      result: value,
    };
  }

  if (toolName === 'data_lookup') {
    const parsed = dataLookupSchema.parse(args);
    if (parsed.dataset === 'model_pricing') {
      return {
        dataset: 'model_pricing',
        note: 'Estimated public list rates in USD per 1M tokens.',
        rows: getPricingTable(),
      };
    }

    const clauses: string[] = [];
    const params: unknown[] = [];
    if (parsed.service_name) {
      clauses.push('lower(service_name) = ?');
      params.push(parsed.service_name.toLowerCase());
    }
    if (parsed.quarter) {
      clauses.push('upper(quarter) = ?');
      params.push(parsed.quarter.toUpperCase());
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT * FROM metric_records ${where} ORDER BY service_name, quarter`)
      .all(...params);

    return {
      dataset: 'agent_metrics',
      source: 'local_sample_benchmark_table',
      row_count: rows.length,
      rows: compactOutput
        ? rows.map((r) => ({
            service: r.service_name,
            quarter: r.quarter,
            avg_latency_ms: r.avg_latency_ms,
            error_rate_pct: r.error_rate_pct,
            monthly_cost_usd: r.monthly_cost_usd,
          }))
        : rows,
    };
  }

  if (toolName === 'text_summarizer') {
    const parsed = textSummarizerSchema.parse(args);
    const maxBullets = parsed.max_bullets ?? 3;
    const sentences = parsed.text
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 12);

    const ranked = sentences
      .map((sentence, index) => {
        const hasNumber = /\d/.test(sentence) ? 2 : 0;
        const lengthScore = sentence.length > 40 && sentence.length < 240 ? 2 : 1;
        const leadScore = index === 0 ? 1 : 0;
        return { sentence, score: hasNumber + lengthScore + leadScore, index };
      })
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, maxBullets)
      .sort((a, b) => a.index - b.index)
      .map((item) => item.sentence);

    const wordCount = parsed.text.split(/\s+/).filter(Boolean).length;
    const numbers = Array.from(new Set(parsed.text.match(/\$?\d[\d.,]*%?/g) ?? [])).slice(0, 8);

    return {
      original_word_count: wordCount,
      sentence_count: sentences.length,
      key_metrics_detected: numbers,
      summary_bullets: ranked.length > 0 ? ranked : [parsed.text.slice(0, 220)],
    };
  }

  throw new Error(`Unsupported tool "${toolName}".`);
}
