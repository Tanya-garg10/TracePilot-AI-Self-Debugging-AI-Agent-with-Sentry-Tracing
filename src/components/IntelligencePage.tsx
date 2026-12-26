import { useEffect, useState } from 'react';
import { ArrowUpRight, CheckCircle2, ShieldAlert } from 'lucide-react';
import { api, formatTokens } from '../api';
import type { DiagnosticsData, PageId } from '../types';
import { EmptyState } from './EmptyState';

interface IntelligencePageProps {
  onNavigate: (page: PageId) => void;
  onSelectTrace: (runId: string) => void;
}

export function IntelligencePage({ onNavigate, onSelectTrace }: IntelligencePageProps) {
  const [data, setData] = useState<DiagnosticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        setData(await api.getDiagnostics());
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load diagnostics.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  if (loading) {
    return <div className="h-64 bg-white border border-[#E7E4DC] rounded-2xl animate-pulse" />;
  }

  if (error) {
    return (
      <div className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-4 py-3">
        {error}
      </div>
    );
  }

  if (!data || data.summary.runs_analyzed === 0) {
    return (
      <EmptyState
        icon={<ShieldAlert className="w-6 h-6" />}
        title="No runs available to diagnose"
        description="Execute at least one agent run (or trigger the controlled 429 failure demo in the Playground) so Failure Intelligence can analyze real tool errors, retries, duplicates, and token consumption."
        actionLabel="Run Controlled Failure Demo"
        onAction={() => onNavigate('playground')}
      />
    );
  }

  const { summary, findings } = data;

  return (
    <div className="space-y-6">
      {/* Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E7E4DC] rounded-2xl p-5">
          <div className="text-xs text-[#70768A]">Runs analyzed</div>
          <div className="font-display font-bold text-2xl text-[#141624] tabular-nums mt-1">
            {summary.runs_analyzed}
          </div>
        </div>
        <div className="bg-white border border-[#E7E4DC] rounded-2xl p-5">
          <div className="text-xs text-[#70768A]">Failed tool calls</div>
          <div className="font-display font-bold text-2xl text-[#141624] tabular-nums mt-1">
            {summary.failed_tool_calls}
          </div>
        </div>
        <div className="bg-white border border-[#E7E4DC] rounded-2xl p-5">
          <div className="text-xs text-[#70768A]">Duplicate calls / Cache hits</div>
          <div className="font-display font-bold text-2xl text-[#141624] tabular-nums mt-1">
            {summary.duplicate_calls} / {summary.cache_hits}
          </div>
        </div>
        <div className="bg-white border border-[#E7E4DC] rounded-2xl p-5">
          <div className="text-xs text-[#70768A]">Avg input tokens (Base vs Opt)</div>
          <div className="font-mono font-semibold text-base text-[#141624] tabular-nums mt-2">
            {summary.baseline_avg_input_tokens ? formatTokens(summary.baseline_avg_input_tokens) : '—'}
            <span className="text-[#8A90A3] mx-1.5">/</span>
            {summary.optimized_avg_input_tokens ? formatTokens(summary.optimized_avg_input_tokens) : '—'}
          </div>
        </div>
      </div>

      {/* Findings */}
      {findings.length === 0 ? (
        <div className="bg-white border border-[#E7E4DC] rounded-2xl p-10 text-center space-y-3">
          <CheckCircle2 className="w-8 h-8 text-[#16A34A] mx-auto" />
          <h3 className="font-display font-semibold text-base text-[#141624]">
            No failure patterns detected in current traces
          </h3>
          <p className="text-sm text-[#4D5366] max-w-md mx-auto">
            All {summary.runs_analyzed} recorded run(s) completed cleanly without tool errors,
            uncached duplicates, or excessive token bloat. Enable the controlled 429 failure demo in
            the Playground or Optimization Lab to observe real error diagnosis.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {findings.map((finding) => (
            <div
              key={finding.id}
              className="bg-white border border-[#E7E4DC] rounded-2xl p-6 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-[#70768A]">
                    <span
                      className={`font-semibold capitalize ${
                        finding.severity === 'high'
                          ? 'text-[#B91C1C]'
                          : finding.severity === 'medium'
                            ? 'text-[#B45309]'
                            : 'text-[#4D5366]'
                      }`}
                    >
                      {finding.severity} severity
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{finding.measured_impact}</span>
                  </div>
                  <h3 className="font-display font-semibold text-base text-[#141624]">
                    {finding.title}
                  </h3>
                </div>
                <span className="font-mono text-xs text-[#70768A] tabular-nums">
                  {finding.occurrences} occurrence(s)
                </span>
              </div>

              <p className="text-sm text-[#4D5366] leading-relaxed">{finding.description}</p>

              <div className="bg-[#FAF9F6] border border-[#E7E4DC] rounded-xl p-4 text-xs text-[#141624]">
                <span className="font-semibold text-[#5B46E8] mr-1.5">Recommended action:</span>
                {finding.recommendation}
              </div>

              {finding.affected_runs.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                  <span className="text-[#70768A]">Affected traces:</span>
                  {finding.affected_runs.slice(0, 5).map((runId) => (
                    <button
                      key={runId}
                      type="button"
                      onClick={() => onSelectTrace(runId)}
                      className="font-mono text-[#5B46E8] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      {runId}
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
