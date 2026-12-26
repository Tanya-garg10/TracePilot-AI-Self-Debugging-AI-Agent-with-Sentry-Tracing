import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, LayoutDashboard, RefreshCw } from 'lucide-react';
import { api, formatCost, formatDeltaPct, formatMs, formatShortDate, formatTokens } from '../api';
import type { OverviewData, PageId } from '../types';
import { EmptyState } from './EmptyState';

interface OverviewPageProps {
  onNavigate: (page: PageId) => void;
  onSelectTrace: (runId: string) => void;
}

export function OverviewPage({ onNavigate, onSelectTrace }: OverviewPageProps) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 bg-white border border-[#E7E4DC] rounded-2xl" />
          ))}
        </div>
        <div className="h-72 bg-white border border-[#E7E4DC] rounded-2xl" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-[#F2C6C6] rounded-2xl p-6 flex items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[#991B1B]">Could not load overview</h3>
          <p className="text-xs text-[#4D5366] mt-1">{error}</p>
        </div>
        <button
          type="button"
          onClick={load}
          className="px-4 py-2 text-xs font-medium bg-[#FAF9F6] border border-[#E7E4DC] rounded-lg hover:bg-[#F4F2ED] cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data || data.total_runs === 0) {
    return (
      <EmptyState
        icon={<LayoutDashboard className="w-6 h-6" />}
        title="No agent runs recorded yet"
        description="TracePilot AI never displays fabricated dashboard data. Launch the Playground or run a Baseline vs Optimized experiment to capture real SQLite telemetry and Sentry GenAI spans."
        actionLabel="Launch Agent Playground"
        onAction={() => onNavigate('playground')}
      />
    );
  }

  const optSummary = data.optimization_improvements;
  const kpis = [
    {
      label: 'Total agent runs',
      value: formatTokens(data.total_runs),
      sub: `${data.total_tool_calls} tool call(s) recorded`,
    },
    {
      label: 'Average latency',
      value: formatMs(data.avg_latency_ms),
      sub: 'End-to-end measured duration',
    },
    {
      label: 'Total tokens',
      value: formatTokens(data.total_tokens),
      sub: `${formatTokens(data.total_input_tokens)} in · ${formatTokens(data.total_output_tokens)} out`,
    },
    {
      label: 'Estimated cost',
      value: formatCost(data.estimated_cost_usd),
      sub: 'Estimated from published token rates',
    },
    {
      label: 'Failed tool calls',
      value: formatTokens(data.failed_tool_calls),
      sub: `${data.cache_hits} cache hit(s) in optimized runs`,
    },
    {
      label: 'Optimization impact',
      value: optSummary ? formatDeltaPct(optSummary.avg_tokens_delta_pct) : '—',
      sub: optSummary
        ? `Avg token delta across ${optSummary.experiments_count} exp.`
        : 'Run an experiment in Optimization Lab',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#70768A]">
          All metrics computed live from SQLite · API costs are estimates based on published list rates
        </p>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4D5366] hover:text-[#141624] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white border border-[#E7E4DC] rounded-2xl p-5 flex flex-col justify-between"
          >
            <span className="text-xs font-medium text-[#70768A]">{kpi.label}</span>
            <div className="font-display font-bold text-2xl text-[#141624] tabular-nums mt-2">
              {kpi.value}
            </div>
            <span className="text-xs text-[#4D5366] mt-2">{kpi.sub}</span>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-[#E7E4DC] rounded-2xl p-6">
          <div className="mb-4">
            <h2 className="font-display font-semibold text-base text-[#141624]">
              Latency trend (last 20 runs)
            </h2>
            <p className="text-xs text-[#70768A]">Measured end-to-end execution duration in ms</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.series} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                <defs>
                  <linearGradient id="latencyFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#5B46E8" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#5B46E8" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#70768A' }} />
                <YAxis tick={{ fontSize: 11, fill: '#70768A' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid #E7E4DC',
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="latency_ms"
                  name="Latency (ms)"
                  stroke="#5B46E8"
                  strokeWidth={2}
                  fill="url(#latencyFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-[#E7E4DC] rounded-2xl p-6">
          <div className="mb-4">
            <h2 className="font-display font-semibold text-base text-[#141624]">
              Token usage per run
            </h2>
            <p className="text-xs text-[#70768A]">Actual prompt input vs completion output tokens</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.series} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#70768A' }} />
                <YAxis tick={{ fontSize: 11, fill: '#70768A' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid #E7E4DC',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="input_tokens" name="Input tokens" stackId="tok" fill="#5B46E8" radius={[0, 0, 0, 0]} />
                <Bar dataKey="output_tokens" name="Output tokens" stackId="tok" fill="#2563EB" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Runs Table */}
      <div className="bg-white border border-[#E7E4DC] rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E7E4DC] flex items-center justify-between gap-4">
          <h2 className="font-display font-semibold text-base text-[#141624]">
            Recent executions
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('traces')}
            className="text-xs font-medium text-[#5B46E8] hover:underline cursor-pointer inline-flex items-center gap-1"
          >
            <span>All traces</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E7E4DC] text-left text-xs text-[#70768A] bg-[#FAF9F6]">
                <th className="py-3 px-6 font-medium">Task</th>
                <th className="py-3 px-4 font-medium">Mode</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Latency</th>
                <th className="py-3 px-4 font-medium text-right">Tokens</th>
                <th className="py-3 px-4 font-medium text-right">Est. Cost</th>
                <th className="py-3 px-6 font-medium text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EDE6]">
              {data.recent_runs.map((run) => (
                <tr
                  key={run.id}
                  onClick={() => onSelectTrace(run.id)}
                  className="hover:bg-[#FAF9F6] cursor-pointer transition-colors"
                >
                  <td className="py-3 px-6 max-w-xs truncate font-medium text-[#141624]">
                    {run.task}
                  </td>
                  <td className="py-3 px-4 text-xs text-[#4D5366] capitalize whitespace-nowrap">
                    {run.mode}
                  </td>
                  <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                    <span
                      className={
                        run.status === 'ok'
                          ? 'text-[#15803D]'
                          : run.status === 'partial'
                            ? 'text-[#B45309]'
                            : 'text-[#B91C1C]'
                      }
                    >
                      {run.status === 'ok' ? 'Success' : run.status === 'partial' ? 'Partial' : 'Failed'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-[#141624] whitespace-nowrap">
                    {formatMs(run.latency_ms)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-[#141624] whitespace-nowrap">
                    {formatTokens(run.total_tokens)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-[#4D5366] whitespace-nowrap">
                    {formatCost(run.estimated_cost_usd)}
                  </td>
                  <td className="py-3 px-6 text-right text-xs text-[#70768A] whitespace-nowrap">
                    {formatShortDate(run.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
