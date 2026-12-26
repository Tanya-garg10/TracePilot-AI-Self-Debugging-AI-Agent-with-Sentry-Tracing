import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import { api, formatCost, formatMs, formatTokens } from '../api';
import type { AnalyticsData, PageId } from '../types';
import { EmptyState } from './EmptyState';

interface AnalyticsPageProps {
  onNavigate: (page: PageId) => void;
}

export function AnalyticsPage({ onNavigate }: AnalyticsPageProps) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        setData(await api.getAnalytics());
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load analytics.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-pulse">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-64 bg-white border border-[#E7E4DC] rounded-2xl" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-4 py-3">
        {error}
      </div>
    );
  }

  if (!data || data.total_runs === 0) {
    return (
      <EmptyState
        icon={<BarChart3 className="w-6 h-6" />}
        title="No analytics data yet"
        description="Run agent tasks to populate token usage trends, latency curves, tool success rates, estimated API cost history, and model performance breakdowns."
        actionLabel="Launch Agent Playground"
        onAction={() => onNavigate('playground')}
      />
    );
  }

  return (
    <div className="space-y-6">
      <p className="text-xs text-[#70768A]">
        Based on {data.total_runs} real SQLite run(s) · All API cost figures are clearly labeled estimates from published token rates.
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-[#E7E4DC] rounded-2xl p-6">
          <h2 className="font-display font-semibold text-base text-[#141624] mb-1">
            Token usage (input vs output)
          </h2>
          <p className="text-xs text-[#70768A] mb-4">Actual prompt and completion counts per run</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.timeline} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" />
                <XAxis dataKey="run" tick={{ fontSize: 11, fill: '#70768A' }} />
                <YAxis tick={{ fontSize: 11, fill: '#70768A' }} />
                <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E7E4DC', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area type="monotone" dataKey="input_tokens" name="Input tokens" stroke="#5B46E8" fill="#5B46E8" fillOpacity={0.14} />
                <Area type="monotone" dataKey="output_tokens" name="Output tokens" stroke="#2563EB" fill="#2563EB" fillOpacity={0.14} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-[#E7E4DC] rounded-2xl p-6">
          <h2 className="font-display font-semibold text-base text-[#141624] mb-1">
            Latency trends (ms)
          </h2>
          <p className="text-xs text-[#70768A] mb-4">Measured end-to-end execution duration</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.timeline} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" />
                <XAxis dataKey="run" tick={{ fontSize: 11, fill: '#70768A' }} />
                <YAxis tick={{ fontSize: 11, fill: '#70768A' }} />
                <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E7E4DC', fontSize: 12 }} />
                <Line type="monotone" dataKey="latency_ms" name="Latency (ms)" stroke="#2563EB" strokeWidth={2.5} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-[#E7E4DC] rounded-2xl p-6">
          <h2 className="font-display font-semibold text-base text-[#141624] mb-1">
            Estimated API cost per run (USD)
          </h2>
          <p className="text-xs text-[#70768A] mb-4">Estimated from documented model token pricing</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.timeline} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" />
                <XAxis dataKey="run" tick={{ fontSize: 11, fill: '#70768A' }} />
                <YAxis tick={{ fontSize: 11, fill: '#70768A' }} />
                <Tooltip
                  formatter={(v: unknown) => [formatCost(Number(v)), 'Est. Cost']}
                  contentStyle={{ borderRadius: 12, border: '1px solid #E7E4DC', fontSize: 12 }}
                />
                <Bar dataKey="estimated_cost_usd" name="Est. Cost (USD)" fill="#5B46E8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-[#E7E4DC] rounded-2xl p-6">
          <h2 className="font-display font-semibold text-base text-[#141624] mb-1">
            Tool success rate (%)
          </h2>
          <p className="text-xs text-[#70768A] mb-4">Measured across all recorded gen_ai.execute_tool spans</p>
          {data.tools.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-[#70768A]">
              No tool calls recorded yet.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.tools} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" />
                  <XAxis dataKey="tool" tick={{ fontSize: 11, fill: '#70768A' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#70768A' }} />
                  <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E7E4DC', fontSize: 12 }} />
                  <Bar dataKey="success_rate_pct" name="Success rate (%)" fill="#16A34A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Model Performance Table */}
      <div className="bg-white border border-[#E7E4DC] rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E7E4DC]">
          <h2 className="font-display font-semibold text-base text-[#141624]">Model performance</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E7E4DC] bg-[#FAF9F6] text-xs text-[#70768A] text-left">
                <th className="py-3 px-6 font-medium">Model</th>
                <th className="py-3 px-4 font-medium">Provider</th>
                <th className="py-3 px-4 font-medium text-right">Runs</th>
                <th className="py-3 px-4 font-medium text-right">Avg Latency</th>
                <th className="py-3 px-4 font-medium text-right">Total Tokens</th>
                <th className="py-3 px-6 font-medium text-right">Est. Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EDE6] text-xs">
              {data.models.map((m) => (
                <tr key={`${m.provider}-${m.model}`}>
                  <td className="py-3 px-6 font-mono font-medium text-[#141624]">{m.model}</td>
                  <td className="py-3 px-4 text-[#4D5366]">{m.provider}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#141624]">{m.runs}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#141624]">{formatMs(m.avg_latency_ms)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#141624]">{formatTokens(m.total_tokens)}</td>
                  <td className="py-3 px-6 text-right font-mono tabular-nums text-[#4D5366]">{formatCost(m.estimated_cost_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tool Breakdown Table */}
      {data.tools.length > 0 && (
        <div className="bg-white border border-[#E7E4DC] rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E7E4DC]">
            <h2 className="font-display font-semibold text-base text-[#141624]">Tool execution breakdown</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E7E4DC] bg-[#FAF9F6] text-xs text-[#70768A] text-left">
                  <th className="py-3 px-6 font-medium">Tool</th>
                  <th className="py-3 px-4 font-medium text-right">Calls</th>
                  <th className="py-3 px-4 font-medium text-right">Succeeded</th>
                  <th className="py-3 px-4 font-medium text-right">Failed</th>
                  <th className="py-3 px-4 font-medium text-right">Cache Hits</th>
                  <th className="py-3 px-6 font-medium text-right">Avg Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EDE6] text-xs">
                {data.tools.map((t) => (
                  <tr key={t.tool}>
                    <td className="py-3 px-6 font-mono font-medium text-[#141624]">{t.tool}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{t.total_calls}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#15803D]">{t.succeeded}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#B91C1C]">{t.failed}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#5B46E8]">{t.cache_hits}</td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums text-[#4D5366]">{formatMs(t.avg_duration_ms)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
