import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, FlaskConical, Loader2, Play, Trash2 } from 'lucide-react';
import { api, formatCost, formatDeltaPct, formatMs, formatShortDate, formatTokens } from '../api';
import type { DemoScenario, ExperimentRecord } from '../types';

interface OptimizationLabPageProps {
  onSelectTrace: (runId: string) => void;
}

const DEFAULT_STRATEGIES = [
  'SHA-256 argument-normalized tool result caching',
  'Strict Zod argument validation before invocation',
  'Bounded retry budget (max 1 attempt)',
  'Compact system prompt & truncated tool excerpts',
  'Hard stopping condition (max 5 reasoning steps)',
];

export function OptimizationLabPage({ onSelectTrace }: OptimizationLabPageProps) {
  const [task, setTask] = useState(
    'Look up billing-agent metrics for Q3-2026 and Q4-2026, calculate the percentage reduction in monthly cost and average latency using the calculator, and summarize what drove the improvement.'
  );
  const [simulateFailure, setSimulateFailure] = useState(true);
  const [selectedStrategies, setSelectedStrategies] = useState<string[]>(DEFAULT_STRATEGIES);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [experiments, setExperiments] = useState<ExperimentRecord[]>([]);
  const [activeExpId, setActiveExpId] = useState<string | null>(null);
  const [scenarios, setScenarios] = useState<DemoScenario[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = async (pickId?: string | null) => {
    setLoading(true);
    try {
      const [expRes, scenRes] = await Promise.all([
        api.getExperiments(),
        api.getDemoScenarios(),
      ]);
      setExperiments(expRes.experiments);
      setScenarios(scenRes.scenarios);
      setActiveExpId(pickId ?? expRes.experiments[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load experiments.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const toggleStrategy = (s: string) => {
    setSelectedStrategies((prev) =>
      prev.includes(s) ? prev.filter((item) => item !== s) : [...prev, s]
    );
  };

  const handleRunExperiment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (task.trim().length < 3 || running) return;
    setRunning(true);
    setError(null);
    try {
      const res = await api.runExperiment({
        task: task.trim(),
        simulate_failure: simulateFailure,
        strategies: selectedStrategies,
      });
      await loadData(res.experiment.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Experiment failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await api.deleteExperiment(id);
      await loadData(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete experiment.');
    }
  };

  const activeExp = experiments.find((x) => x.id === activeExpId) ?? experiments[0] ?? null;
  const baseline = activeExp?.baseline_run;
  const optimized = activeExp?.optimized_run;
  const deltas = activeExp?.deltas;

  const tokenChartData =
    baseline && optimized
      ? [
          {
            metric: 'Input tokens',
            Baseline: baseline.input_tokens,
            Optimized: optimized.input_tokens,
          },
          {
            metric: 'Output tokens',
            Baseline: baseline.output_tokens,
            Optimized: optimized.output_tokens,
          },
          {
            metric: 'Total tokens',
            Baseline: baseline.total_tokens,
            Optimized: optimized.total_tokens,
          },
        ]
      : [];

  const latencyChartData =
    baseline && optimized
      ? [
          {
            metric: 'Latency (ms)',
            Baseline: Math.round(baseline.latency_ms),
            Optimized: Math.round(optimized.latency_ms),
          },
        ]
      : [];

  const deltaTone = (diff: number) =>
    diff < 0 ? 'text-[#15803D]' : diff > 0 ? 'text-[#B91C1C]' : 'text-[#4D5366]';

  return (
    <div className="space-y-6">
      {/* Experiment Runner */}
      <form
        onSubmit={handleRunExperiment}
        className="bg-white border border-[#E7E4DC] rounded-2xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-base text-[#141624]">
              Run controlled Baseline vs Optimized benchmark
            </h2>
            <p className="text-xs text-[#70768A] mt-0.5">
              Executes the exact same task twice against the live AI model and saves both Sentry traces to SQLite.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[#4D5366] cursor-pointer">
            <input
              type="checkbox"
              checked={simulateFailure}
              onChange={(e) => setSimulateFailure(e.target.checked)}
              className="rounded border-[#D4CFC4] accent-[#5B46E8] w-4 h-4"
            />
            <span>Include recoverable 429 demo failure</span>
          </label>
        </div>

        <textarea
          value={task}
          onChange={(e) => setTask(e.target.value)}
          rows={3}
          disabled={running}
          className="w-full rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-4 py-3 text-sm text-[#141624] focus:bg-white focus:border-[#5B46E8] outline-none resize-none"
        />

        {scenarios.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#70768A]">Quick tasks:</span>
            {scenarios.slice(0, 3).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setTask(s.task);
                  setSimulateFailure(s.recommended_simulate_failure);
                }}
                className="text-[#5B46E8] hover:underline cursor-pointer"
              >
                {s.title}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
          {DEFAULT_STRATEGIES.map((strategy) => (
            <label
              key={strategy}
              className="flex items-start gap-2.5 text-xs text-[#4D5366] bg-[#FAF9F6] border border-[#EFECE6] rounded-lg px-3 py-2 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={selectedStrategies.includes(strategy)}
                onChange={() => toggleStrategy(strategy)}
                className="mt-0.5 rounded accent-[#5B46E8]"
              />
              <span>{strategy}</span>
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-xs text-[#70768A]">
            Results reflect exact API measurements—no fabricated savings if Optimized performs worse.
          </span>
          <button
            type="submit"
            disabled={running || task.trim().length < 3}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-brand rounded-xl hover:opacity-95 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {running ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Running Baseline & Optimized…</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>Run Comparison</span>
              </>
            )}
          </button>
        </div>

        {error && (
          <div className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-4 py-3">
            {error}
          </div>
        )}
      </form>

      {/* Results Area */}
      {loading ? (
        <div className="h-64 bg-white border border-[#E7E4DC] rounded-2xl animate-pulse" />
      ) : experiments.length === 0 ? (
        <div className="bg-white border border-[#E7E4DC] rounded-2xl px-8 py-12 text-center">
          <FlaskConical className="w-7 h-7 text-[#5B46E8] mx-auto mb-3" />
          <h3 className="font-display font-semibold text-base text-[#141624] mb-1">
            No comparison experiments run yet
          </h3>
          <p className="text-xs text-[#4D5366] max-w-md mx-auto">
            Click &ldquo;Run Comparison&rdquo; above to execute the task in both Baseline and Optimized
            modes and inspect actual measured before-vs-after charts.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Experiment History List */}
          <div className="lg:col-span-4 bg-white border border-[#E7E4DC] rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E7E4DC] text-xs font-semibold text-[#70768A] bg-[#FAF9F6]">
              Saved experiments ({experiments.length})
            </div>
            <div className="divide-y divide-[#F0EDE6] max-h-[540px] overflow-y-auto">
              {experiments.map((exp) => {
                const active = activeExp?.id === exp.id;
                return (
                  <div
                    key={exp.id}
                    className={`w-full p-4 transition-colors group flex items-start justify-between gap-2 ${
                      active ? 'bg-[#F2F0FE]/70' : 'hover:bg-[#FAF9F6]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveExpId(exp.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <span className="text-xs font-semibold text-[#141624] line-clamp-2 block">
                        {exp.name}
                      </span>
                      <div className="text-[11px] text-[#70768A] mt-1.5 font-mono tabular-nums">
                        Tokens {formatDeltaPct(exp.deltas?.total_tokens_pct)} · Latency{' '}
                        {formatDeltaPct(exp.deltas?.latency_pct)}
                      </div>
                      <div className="text-[11px] text-[#8A90A3] mt-0.5">
                        {formatShortDate(exp.created_at)}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleDelete(exp.id, e)}
                      className="p-1 text-[#A8AEBF] hover:text-[#DC2626] opacity-70 group-hover:opacity-100 cursor-pointer shrink-0"
                      aria-label="Delete experiment"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Active Experiment Detail */}
          {activeExp && baseline && optimized && deltas && (
            <div className="lg:col-span-8 space-y-5">
              {/* Comparison Table */}
              <div className="bg-white border border-[#E7E4DC] rounded-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E7E4DC] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-semibold text-base text-[#141624]">
                      Before vs After measurements
                    </h3>
                    <p className="text-xs text-[#70768A] mt-0.5">
                      Negative deltas indicate reduction (improvement) in Optimized Mode
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => onSelectTrace(baseline.id)}
                      className="text-[#4D5366] hover:text-[#141624] inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      Baseline trace <ArrowUpRight className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectTrace(optimized.id)}
                      className="text-[#5B46E8] font-medium hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      Optimized trace <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E7E4DC] bg-[#FAF9F6] text-xs text-[#70768A] text-left">
                        <th className="py-3 px-6 font-medium">Metric</th>
                        <th className="py-3 px-4 font-medium text-right">Baseline</th>
                        <th className="py-3 px-4 font-medium text-right">Optimized</th>
                        <th className="py-3 px-6 font-medium text-right">Measured Delta</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0EDE6] font-mono text-xs tabular-nums">
                      <tr>
                        <td className="py-3 px-6 font-sans text-[#141624] font-medium">Execution latency</td>
                        <td className="py-3 px-4 text-right text-[#4D5366]">{formatMs(baseline.latency_ms)}</td>
                        <td className="py-3 px-4 text-right text-[#141624] font-semibold">{formatMs(optimized.latency_ms)}</td>
                        <td className={`py-3 px-6 text-right font-semibold ${deltaTone(deltas.latency_ms_diff)}`}>
                          {formatDeltaPct(deltas.latency_pct)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-3 px-6 font-sans text-[#141624] font-medium">Input tokens</td>
                        <td className="py-3 px-4 text-right text-[#4D5366]">{formatTokens(baseline.input_tokens)}</td>
                        <td className="py-3 px-4 text-right text-[#141624] font-semibold">{formatTokens(optimized.input_tokens)}</td>
                        <td className={`py-3 px-6 text-right font-semibold ${deltaTone(deltas.input_tokens_diff)}`}>
                          {formatDeltaPct(deltas.input_tokens_pct)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-3 px-6 font-sans text-[#141624] font-medium">Output tokens</td>
                        <td className="py-3 px-4 text-right text-[#4D5366]">{formatTokens(baseline.output_tokens)}</td>
                        <td className="py-3 px-4 text-right text-[#141624] font-semibold">{formatTokens(optimized.output_tokens)}</td>
                        <td className={`py-3 px-6 text-right font-semibold ${deltaTone(deltas.output_tokens_diff)}`}>
                          {formatDeltaPct(deltas.output_tokens_pct)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-3 px-6 font-sans text-[#141624] font-medium">Tool calls / Failed</td>
                        <td className="py-3 px-4 text-right text-[#4D5366]">
                          {baseline.tool_calls_count} / {baseline.failed_tool_calls_count}
                        </td>
                        <td className="py-3 px-4 text-right text-[#141624] font-semibold">
                          {optimized.tool_calls_count} / {optimized.failed_tool_calls_count}
                        </td>
                        <td className="py-3 px-6 text-right text-[#4D5366]">
                          {deltas.tool_calls_diff >= 0 ? `+${deltas.tool_calls_diff}` : deltas.tool_calls_diff} calls
                        </td>
                      </tr>
                      <tr>
                        <td className="py-3 px-6 font-sans text-[#141624] font-medium">Estimated cost (USD)</td>
                        <td className="py-3 px-4 text-right text-[#4D5366]">{formatCost(baseline.estimated_cost_usd)}</td>
                        <td className="py-3 px-4 text-right text-[#141624] font-semibold">{formatCost(optimized.estimated_cost_usd)}</td>
                        <td className={`py-3 px-6 text-right font-semibold ${deltaTone(deltas.cost_usd_diff)}`}>
                          {formatDeltaPct(deltas.cost_pct)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-3 px-6 font-sans text-[#141624] font-medium">Task status</td>
                        <td className="py-3 px-4 text-right font-sans capitalize text-[#4D5366]">{baseline.status === 'ok' ? 'Success' : baseline.status}</td>
                        <td className="py-3 px-4 text-right font-sans capitalize font-semibold text-[#141624]">{optimized.status === 'ok' ? 'Success' : optimized.status}</td>
                        <td className="py-3 px-6 text-right font-sans text-[#70768A]">Verified</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Charts */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="bg-white border border-[#E7E4DC] rounded-2xl p-5">
                  <h4 className="font-display font-semibold text-sm text-[#141624] mb-4">
                    Tokens comparison
                  </h4>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={tokenChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" />
                        <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#70768A' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#70768A' }} />
                        <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E7E4DC', fontSize: 12 }} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="Baseline" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="Optimized" fill="#5B46E8" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="bg-white border border-[#E7E4DC] rounded-2xl p-5">
                  <h4 className="font-display font-semibold text-sm text-[#141624] mb-4">
                    Latency comparison (ms)
                  </h4>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={latencyChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" />
                        <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#70768A' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#70768A' }} />
                        <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E7E4DC', fontSize: 12 }} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="Baseline" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="Optimized" fill="#2563EB" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
