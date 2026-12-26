import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Search,
  Trash2,
} from 'lucide-react';
import { api, formatCost, formatMs, formatShortDate, formatTokens } from '../api';
import type { PageId, RunRecord, SpanRecord } from '../types';
import { EmptyState } from './EmptyState';

interface TracesPageProps {
  initialRunId: string | null;
  onNavigate: (page: PageId) => void;
}

export function TracesPage({ initialRunId, onNavigate }: TracesPageProps) {
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [selectedRun, setSelectedRun] = useState<RunRecord | null>(null);
  const [expandedSpanId, setExpandedSpanId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | 'baseline' | 'optimized'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ok' | 'partial' | 'error'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRuns = async (pickRunId?: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getRuns({ mode: modeFilter, status: statusFilter, search });
      setRuns(res.runs);
      const targetId = pickRunId ?? selectedRun?.id ?? res.runs[0]?.id ?? null;
      if (targetId) {
        try {
          const detail = await api.getRun(targetId);
          setSelectedRun(detail.run);
          setExpandedSpanId(detail.run.spans?.[0]?.id ?? null);
        } catch {
          setSelectedRun(null);
        }
      } else {
        setSelectedRun(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load execution traces.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRuns(initialRunId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modeFilter, statusFilter, initialRunId]);

  const handleSelectRun = async (runId: string) => {
    try {
      const detail = await api.getRun(runId);
      setSelectedRun(detail.run);
      setExpandedSpanId(detail.run.spans?.[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load trace details.');
    }
  };

  const handleDeleteRun = async (runId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await api.deleteRun(runId);
      await loadRuns(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete trace.');
    }
  };

  if (!loading && runs.length === 0 && !search && modeFilter === 'all' && statusFilter === 'all') {
    return (
      <EmptyState
        icon={<GitBranch className="w-6 h-6" />}
        title="No execution traces captured yet"
        description="Run a task in the Agent Playground or Optimization Lab to inspect hierarchical gen_ai.invoke_agent, gen_ai.chat, and gen_ai.execute_tool span waterfalls."
        actionLabel="Run First Trace"
        onAction={() => onNavigate('playground')}
      />
    );
  }

  const spans = selectedRun?.spans ?? [];
  const totalDuration = Math.max(
    selectedRun?.latency_ms ?? 1,
    ...spans.map((s) => s.start_offset_ms + s.duration_ms),
    1
  );

  const barTone = (span: SpanRecord) => {
    if (span.status === 'error') return 'bg-[#DC2626]';
    if (span.op === 'gen_ai.invoke_agent') return 'bg-gradient-brand';
    if (span.op === 'gen_ai.chat') return 'bg-[#5B46E8]';
    if (span.attributes['tracepilot.cache_hit'] === true) return 'bg-[#0891B2]';
    return 'bg-[#2563EB]';
  };

  return (
    <div className="space-y-5">
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8A90A3] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadRuns();
              }}
              placeholder="Search task, trace ID, model…"
              className="pl-9 pr-3 py-2 text-xs bg-white border border-[#E7E4DC] rounded-lg w-60 focus:border-[#5B46E8] outline-none"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#F4F2ED] rounded-lg">
            {(['all', 'baseline', 'optimized'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModeFilter(m)}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize cursor-pointer whitespace-nowrap ${
                  modeFilter === m ? 'bg-white text-[#141624] shadow-sm' : 'text-[#4D5366]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#F4F2ED] rounded-lg">
            {(['all', 'ok', 'partial', 'error'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize cursor-pointer whitespace-nowrap ${
                  statusFilter === st ? 'bg-white text-[#141624] shadow-sm' : 'text-[#4D5366]'
                }`}
              >
                {st === 'ok' ? 'Success' : st}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={() => loadRuns()}
          className="px-3.5 py-2 text-xs font-medium bg-white border border-[#E7E4DC] rounded-lg hover:bg-[#F4F2ED] cursor-pointer"
        >
          Apply search
        </button>
      </div>

      {error && (
        <div className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-4 py-3">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Trace List */}
        <div className="lg:col-span-4 bg-white border border-[#E7E4DC] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E7E4DC] text-xs font-semibold text-[#70768A] bg-[#FAF9F6]">
            {runs.length} trace(s)
          </div>
          <div className="divide-y divide-[#F0EDE6] max-h-[680px] overflow-y-auto">
            {runs.length === 0 ? (
              <div className="p-6 text-xs text-[#70768A] text-center">No traces match your filter.</div>
            ) : (
              runs.map((run) => {
                const active = selectedRun?.id === run.id;
                return (
                  <div
                    key={run.id}
                    className={`w-full p-4 transition-colors group flex items-start justify-between gap-2 ${
                      active ? 'bg-[#F2F0FE]/70' : 'hover:bg-[#FAF9F6]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectRun(run.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <span className="text-xs font-semibold text-[#141624] line-clamp-2 block">
                        {run.task}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#70768A] mt-2">
                        <span
                          className={
                            run.status === 'ok'
                              ? 'text-[#15803D] font-medium'
                              : run.status === 'partial'
                                ? 'text-[#B45309] font-medium'
                                : 'text-[#B91C1C] font-medium'
                          }
                        >
                          {run.status === 'ok' ? 'Success' : run.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{run.mode}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatMs(run.latency_ms)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatTokens(run.total_tokens)} tok</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteRun(run.id, e)}
                      className="p-1 text-[#A8AEBF] hover:text-[#DC2626] opacity-70 group-hover:opacity-100 cursor-pointer shrink-0"
                      aria-label="Delete trace"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Trace Waterfall Inspector */}
        <div className="lg:col-span-8 bg-white border border-[#E7E4DC] rounded-2xl p-6 space-y-5">
          {!selectedRun ? (
            <div className="py-12 text-center text-sm text-[#70768A]">
              Select a trace on the left to inspect its Sentry GenAI waterfall.
            </div>
          ) : (
            <>
              <div className="pb-4 border-b border-[#E7E4DC] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-[#5B46E8] break-all">
                    Trace ID: {selectedRun.trace_id}
                  </span>
                  <span className="text-xs text-[#70768A]">
                    {formatShortDate(selectedRun.created_at)}
                  </span>
                </div>
                <h2 className="font-display font-semibold text-base text-[#141624]">
                  {selectedRun.task}
                </h2>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#4D5366] font-mono tabular-nums">
                  <span>{formatMs(selectedRun.latency_ms)}</span>
                  <span>·</span>
                  <span>{formatTokens(selectedRun.input_tokens)} in / {formatTokens(selectedRun.output_tokens)} out</span>
                  <span>·</span>
                  <span>Est. {formatCost(selectedRun.estimated_cost_usd)}</span>
                  <span>·</span>
                  <span className="font-sans capitalize">{selectedRun.provider} / {selectedRun.model}</span>
                </div>
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#70768A]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-gradient-brand" /> gen_ai.invoke_agent
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#5B46E8]" /> gen_ai.chat
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#2563EB]" /> gen_ai.execute_tool
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#0891B2]" /> cache hit
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#DC2626]" /> error span
                </span>
              </div>

              {/* Waterfall Rows */}
              <div className="divide-y divide-[#F0EDE6] border border-[#E7E4DC] rounded-xl overflow-hidden">
                {spans.map((span) => {
                  const isExpanded = expandedSpanId === span.id;
                  const indent = span.op === 'gen_ai.invoke_agent' ? 0 : span.op === 'gen_ai.chat' ? 1 : 2;
                  const leftPct = Math.min(96, Math.max(0, (span.start_offset_ms / totalDuration) * 100));
                  const widthPct = Math.max(1.5, Math.min(100 - leftPct, (span.duration_ms / totalDuration) * 100));

                  return (
                    <div key={span.id} className="bg-white">
                      <button
                        type="button"
                        onClick={() => setExpandedSpanId(isExpanded ? null : span.id)}
                        className="w-full px-4 py-3 grid grid-cols-12 items-center gap-3 hover:bg-[#FAF9F6] transition-colors text-left cursor-pointer"
                      >
                        <div
                          className="col-span-6 sm:col-span-5 flex items-center gap-1.5 min-w-0"
                          style={{ paddingLeft: `${indent * 12}px` }}
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-[#70768A] shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-[#70768A] shrink-0" />
                          )}
                          {span.status === 'error' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[#141624] truncate">
                              {span.name}
                            </div>
                            <div className="font-mono text-[10px] text-[#70768A] truncate">
                              {span.op}
                            </div>
                          </div>
                        </div>

                        <div className="col-span-4 sm:col-span-5 h-6 bg-[#F4F2ED] rounded-md relative overflow-hidden">
                          <div
                            className={`absolute top-1 bottom-1 rounded ${barTone(span)}`}
                            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                          />
                        </div>

                        <div className="col-span-2 text-right font-mono text-[11px] tabular-nums text-[#4D5366] whitespace-nowrap">
                          {formatMs(span.duration_ms)}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="px-5 py-4 bg-[#FAF9F6] border-t border-[#F0EDE6] space-y-4 text-xs">
                          {span.error_message && (
                            <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-lg px-3 py-2 font-mono text-[11px]">
                              {span.error_message}
                            </div>
                          )}

                          <div>
                            <h4 className="font-semibold text-[#4D5366] mb-2">
                              Sentry GenAI attributes
                            </h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[11px]">
                              {Object.entries(span.attributes).map(([k, v]) => (
                                <div key={k} className="flex items-start justify-between gap-3 border-b border-[#EFECE6] pb-1">
                                  <span className="text-[#70768A] shrink-0">{k}</span>
                                  <span className="text-[#141624] text-right break-all">
                                    {v === null ? 'null' : String(v)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <h4 className="font-semibold text-[#4D5366] mb-1">Input preview (sanitized)</h4>
                              <pre className="bg-white border border-[#E7E4DC] rounded-lg p-3 font-mono text-[11px] text-[#141624] whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                                {span.input_preview || '—'}
                              </pre>
                            </div>
                            <div>
                              <h4 className="font-semibold text-[#4D5366] mb-1">Output preview (sanitized)</h4>
                              <pre className="bg-white border border-[#E7E4DC] rounded-lg p-3 font-mono text-[11px] text-[#141624] whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                                {span.output_preview || '—'}
                              </pre>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
