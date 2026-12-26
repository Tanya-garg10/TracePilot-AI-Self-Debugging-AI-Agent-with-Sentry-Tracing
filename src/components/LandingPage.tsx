import { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  FlaskConical,
  GitBranch,
  Layers,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import type { PageId } from '../types';

interface LandingPageProps {
  onNavigate: (page: PageId) => void;
}

interface PreviewSpan {
  id: string;
  label: string;
  op: string;
  indent: number;
  offsetPct: number;
  widthPct: number;
  tone: 'root' | 'model' | 'tool' | 'error';
  detailTitle: string;
  detailCopy: string;
  attrs: Array<[string, string]>;
}

const PREVIEW_SPANS: PreviewSpan[] = [
  {
    id: 'p1',
    label: 'tracepilot_research_agent',
    op: 'gen_ai.invoke_agent',
    indent: 0,
    offsetPct: 0,
    widthPct: 100,
    tone: 'root',
    detailTitle: 'Parent agent invocation span',
    detailCopy:
      'Wraps the full multi-step research turn, capturing conversation grouping, provider metadata, aggregated token totals, and final status.',
    attrs: [
      ['gen_ai.operation.name', 'invoke_agent'],
      ['gen_ai.agent.name', 'tracepilot_research_agent'],
      ['gen_ai.conversation.id', 'conv_example_01'],
    ],
  },
  {
    id: 'p2',
    label: 'llama-3.3-70b-versatile',
    op: 'gen_ai.chat',
    indent: 1,
    offsetPct: 3,
    widthPct: 24,
    tone: 'model',
    detailTitle: 'Child model planning turn',
    detailCopy:
      'Captures exact prompt and completion token counts returned by Groq (or runtime fallback), plus the model identifier actually served.',
    attrs: [
      ['gen_ai.operation.name', 'chat'],
      ['gen_ai.provider.name', 'groq'],
      ['gen_ai.usage.input_tokens', 'recorded from API'],
    ],
  },
  {
    id: 'p3',
    label: 'data_lookup (attempt 1)',
    op: 'gen_ai.execute_tool',
    indent: 2,
    offsetPct: 29,
    widthPct: 16,
    tone: 'error',
    detailTitle: 'Recoverable tool failure captured',
    detailCopy:
      'Transient errors such as simulated HTTP 429 limits mark the child span as error and record exception context for Sentry triage.',
    attrs: [
      ['gen_ai.tool.name', 'data_lookup'],
      ['tracepilot.retry_attempt', '0'],
      ['span.status', 'error (retryable)'],
    ],
  },
  {
    id: 'p4',
    label: 'data_lookup (retry 1)',
    op: 'gen_ai.execute_tool',
    indent: 2,
    offsetPct: 48,
    widthPct: 14,
    tone: 'tool',
    detailTitle: 'Bounded retry succeeds',
    detailCopy:
      'In Optimized Mode, retries are capped at 1 attempt with short backoff and successful outputs are stored in a SHA-256 argument cache.',
    attrs: [
      ['gen_ai.tool.name', 'data_lookup'],
      ['tracepilot.retry_attempt', '1'],
      ['tracepilot.cache_hit', 'false'],
    ],
  },
  {
    id: 'p5',
    label: 'calculator',
    op: 'gen_ai.execute_tool',
    indent: 2,
    offsetPct: 64,
    widthPct: 8,
    tone: 'tool',
    detailTitle: 'Safe arithmetic evaluation',
    detailCopy:
      'A strict recursive-descent parser (no eval) computes percentage deltas and totals cleanly before returning structured output to the model.',
    attrs: [
      ['gen_ai.tool.name', 'calculator'],
      ['validation', 'strict schema'],
      ['span.status', 'ok'],
    ],
  },
  {
    id: 'p6',
    label: 'llama-3.3-70b-versatile',
    op: 'gen_ai.chat',
    indent: 1,
    offsetPct: 74,
    widthPct: 24,
    tone: 'model',
    detailTitle: 'Final grounded synthesis',
    detailCopy:
      'Synthesizes verified tool outputs into a concise response and closes the root invocation span with total cost estimate and latency.',
    attrs: [
      ['gen_ai.operation.name', 'chat'],
      ['gen_ai.response.model', 'recorded from API'],
      ['span.status', 'ok'],
    ],
  },
];

const BAR_COLORS: Record<PreviewSpan['tone'], string> = {
  root: 'bg-gradient-brand',
  model: 'bg-[#5B46E8]',
  tool: 'bg-[#2563EB]',
  error: 'bg-[#DC2626]',
};

export function LandingPage({ onNavigate }: LandingPageProps) {
  const [selectedSpanId, setSelectedSpanId] = useState<string>('p1');
  const selectedSpan = PREVIEW_SPANS.find((s) => s.id === selectedSpanId) ?? PREVIEW_SPANS[0];

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#141624]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-[#FAF9F6]/90 backdrop-blur-md border-b border-[#E7E4DC]">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="font-display font-bold text-xl tracking-tight text-[#141624] whitespace-nowrap shrink-0 cursor-pointer"
          >
            TracePilot AI
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4D5366]">
            <button
              type="button"
              onClick={() => onNavigate('overview')}
              className="hover:text-[#141624] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => onNavigate('traces')}
              className="hover:text-[#141624] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Traces
            </button>
            <button
              type="button"
              onClick={() => onNavigate('intelligence')}
              className="hover:text-[#141624] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Diagnostics
            </button>
            <button
              type="button"
              onClick={() => onNavigate('lab')}
              className="hover:text-[#141624] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Lab
            </button>
          </nav>

          <button
            type="button"
            onClick={() => onNavigate('playground')}
            className="px-4 py-2 text-xs font-semibold text-white bg-gradient-brand rounded-lg hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            Launch Playground
          </button>
        </div>
      </header>

      {/* Hero Section */}
      <section className="hero-mesh border-b border-[#E7E4DC]">
        <div className="max-w-[1200px] mx-auto px-6 py-16 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-5 space-y-6">
            <p className="text-xs font-medium text-[#5B46E8] tracking-wide">
              Sentry Agent Tracing · SQLite · Groq Llama
            </p>
            <h1
              className="font-display font-bold text-[#141624] tracking-tight leading-[1.08]"
              style={{ fontSize: 'clamp(2.5rem, 4.4vw, 3.75rem)', textWrap: 'balance' }}
            >
              Observe. Diagnose.{' '}
              <span className="text-gradient-brand">Optimize.</span>
            </h1>
            <p className="text-base text-[#4D5366] leading-relaxed max-w-[50ch]">
              Self-debugging agent intelligence built on real GenAI spans. Execute live research
              agents, trace every model and tool call, pinpoint wasted tokens, and benchmark
              optimizations against actual SQLite measurements.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('playground')}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-gradient-brand rounded-xl hover:opacity-95 transition-opacity cursor-pointer whitespace-nowrap"
              >
                <span>Launch Playground</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('overview')}
                className="px-4 py-3 text-sm font-medium text-[#4D5366] hover:text-[#141624] transition-colors cursor-pointer whitespace-nowrap"
              >
                Open Dashboard
              </button>
            </div>
          </div>

          {/* Interactive Architecture Preview Illustration */}
          <div className="lg:col-span-7">
            <div className="bg-white border border-[#E7E4DC] rounded-2xl p-5 lg:p-6 shadow-[0_2px_18px_rgba(20,22,36,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E7E4DC]">
                <span className="text-xs font-semibold text-[#141624]">
                  Interactive Span Anatomy Preview
                </span>
                <span className="text-xs text-[#70768A]">
                  Click any span to inspect Sentry attributes
                </span>
              </div>

              <div className="divide-y divide-[#F0EDE6] mt-2">
                {PREVIEW_SPANS.map((span) => {
                  const active = span.id === selectedSpan.id;
                  return (
                    <button
                      key={span.id}
                      type="button"
                      onClick={() => setSelectedSpanId(span.id)}
                      className={`w-full py-2.5 px-2 grid grid-cols-12 items-center gap-3 text-left transition-colors rounded-lg cursor-pointer ${
                        active ? 'bg-[#F2F0FE]/70' : 'hover:bg-[#FAF9F6]'
                      }`}
                    >
                      <div
                        className="col-span-5 min-w-0 truncate"
                        style={{ paddingLeft: `${span.indent * 14}px` }}
                      >
                        <div className="text-xs font-medium text-[#141624] truncate">
                          {span.label}
                        </div>
                        <div className="font-mono text-[10px] text-[#70768A] truncate">
                          {span.op}
                        </div>
                      </div>
                      <div className="col-span-7 h-6 bg-[#F4F2ED] rounded-md relative overflow-hidden">
                        <div
                          className={`absolute top-1 bottom-1 rounded ${BAR_COLORS[span.tone]} transition-transform`}
                          style={{
                            left: `${span.offsetPct}%`,
                            width: `${span.widthPct}%`,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 pt-4 border-t border-[#E7E4DC] flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1 max-w-sm">
                  <div className="text-xs font-semibold text-[#141624]">
                    {selectedSpan.detailTitle}
                  </div>
                  <p className="text-xs text-[#4D5366] leading-relaxed">
                    {selectedSpan.detailCopy}
                  </p>
                </div>
                <dl className="space-y-1 shrink-0 text-[11px] font-mono">
                  {selectedSpan.attrs.map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-4">
                      <dt className="text-[#70768A]">{k}</dt>
                      <dd className="text-[#141624] font-medium">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Asymmetric Bento Grid */}
      <section className="max-w-[1200px] mx-auto px-6 py-16 lg:py-20">
        <div className="max-w-2xl mb-12 space-y-3">
          <h2 className="font-display font-bold text-2xl lg:text-3xl tracking-tight text-[#141624]">
            Built around genuine agent telemetry
          </h2>
          <p className="text-sm lg:text-base text-[#4D5366] leading-relaxed">
            No fabricated dashboards or synthetic charts. Every view starts clean until you run a
            real agent task, then fills with exact latencies, token counts, and span hierarchies.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <button
            type="button"
            onClick={() => onNavigate('traces')}
            className="md:col-span-2 text-left bg-white border border-[#E7E4DC] rounded-2xl p-7 hover:border-[#CBC5E8] transition-colors cursor-pointer group"
          >
            <div className="w-10 h-10 rounded-xl bg-[#F2F0FE] text-[#5B46E8] flex items-center justify-center mb-5">
              <GitBranch className="w-5 h-5" />
            </div>
            <h3 className="font-display font-semibold text-lg text-[#141624] mb-2">
              01. Hierarchical Execution Waterfalls
            </h3>
            <p className="text-sm text-[#4D5366] leading-relaxed max-w-xl mb-4">
              Every invocation emits a parent <span className="font-mono text-xs">gen_ai.invoke_agent</span> span
              with nested <span className="font-mono text-xs">gen_ai.chat</span> model turns and{' '}
              <span className="font-mono text-xs">gen_ai.execute_tool</span> calls—grouped by conversation ID
              so traces surface across Sentry AI Agents Overview, Models, Tools, AI Spans, and Conversations.
            </p>
            <span className="text-xs font-semibold text-[#5B46E8] inline-flex items-center gap-1 group-hover:gap-2 transition-all">
              Inspect Execution Traces <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('intelligence')}
            className="text-left bg-white border border-[#E7E4DC] rounded-2xl p-7 hover:border-[#CBC5E8] transition-colors cursor-pointer group"
          >
            <div className="w-10 h-10 rounded-xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center mb-5">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <h3 className="font-display font-semibold text-lg text-[#141624] mb-2">
              02. Failure Intelligence
            </h3>
            <p className="text-sm text-[#4D5366] leading-relaxed mb-4">
              Automatically flags failed tool calls, duplicate uncached queries, retry storms, high
              input-to-output token ratios, and slow runs with concrete next steps.
            </p>
            <span className="text-xs font-semibold text-[#2563EB] inline-flex items-center gap-1 group-hover:gap-2 transition-all">
              View Diagnostics <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('lab')}
            className="text-left bg-white border border-[#E7E4DC] rounded-2xl p-7 hover:border-[#CBC5E8] transition-colors cursor-pointer group"
          >
            <div className="w-10 h-10 rounded-xl bg-[#F2F0FE] text-[#5B46E8] flex items-center justify-center mb-5">
              <FlaskConical className="w-5 h-5" />
            </div>
            <h3 className="font-display font-semibold text-lg text-[#141624] mb-2">
              03. Optimization Lab
            </h3>
            <p className="text-sm text-[#4D5366] leading-relaxed mb-4">
              Execute the exact same task in Baseline and Optimized modes, comparing real measured
              latency, tokens, retries, and estimated API costs honestly.
            </p>
            <span className="text-xs font-semibold text-[#5B46E8] inline-flex items-center gap-1 group-hover:gap-2 transition-all">
              Open Optimization Lab <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('analytics')}
            className="md:col-span-2 text-left bg-white border border-[#E7E4DC] rounded-2xl p-7 hover:border-[#CBC5E8] transition-colors cursor-pointer group"
          >
            <div className="w-10 h-10 rounded-xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center mb-5">
              <BarChart3 className="w-5 h-5" />
            </div>
            <h3 className="font-display font-semibold text-lg text-[#141624] mb-2">
              04. Measured Analytics & Cost Governance
            </h3>
            <p className="text-sm text-[#4D5366] leading-relaxed max-w-xl mb-4">
              Track real prompt and completion token usage over time, latency distributions, tool
              success rates, and estimated USD API spend calculated transparently from published
              model token rates.
            </p>
            <span className="text-xs font-semibold text-[#2563EB] inline-flex items-center gap-1 group-hover:gap-2 transition-all">
              Explore Analytics <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>
        </div>
      </section>

      {/* Baseline vs Optimized Summary */}
      <section className="border-t border-[#E7E4DC] bg-white">
        <div className="max-w-[1200px] mx-auto px-6 py-16 grid grid-cols-1 md:grid-cols-2 gap-10">
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#141624]">
              <Terminal className="w-4 h-4 text-[#70768A]" />
              <span>Baseline Mode</span>
            </div>
            <p className="text-sm text-[#4D5366] leading-relaxed">
              Reveals the real failure modes common in early agent prototypes: redundant prompt
              context, uncached duplicate tool calls, permissive retry loops (up to 3 retries), and
              an optional controlled HTTP 429 recovery demo on safe sample data.
            </p>
          </div>
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#141624]">
              <Layers className="w-4 h-4 text-[#5B46E8]" />
              <span>Optimized Mode</span>
            </div>
            <p className="text-sm text-[#4D5366] leading-relaxed">
              Applies SHA-256 argument-normalized result caching, strict schema validation before
              tool execution, bounded retries (max 1), compact system instructions, truncated tool
              excerpts, and a tight 5-step stopping condition.
            </p>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-[#E7E4DC] bg-[#FAF9F6]">
        <div className="max-w-[1200px] mx-auto px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#70768A]">
          <div>
            <span className="font-display font-semibold text-[#141624]">TracePilot AI</span>
            <span className="mx-2">·</span>
            <span>Observe. Diagnose. Optimize.</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => onNavigate('overview')}
              className="hover:text-[#141624] cursor-pointer"
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => onNavigate('playground')}
              className="hover:text-[#141624] cursor-pointer"
            >
              Playground
            </button>
            <button
              type="button"
              onClick={() => onNavigate('lab')}
              className="hover:text-[#141624] cursor-pointer"
            >
              Optimization Lab
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
