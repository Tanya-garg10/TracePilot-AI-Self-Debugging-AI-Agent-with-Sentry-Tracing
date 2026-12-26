import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { api, formatCost, formatMs, formatShortDate, formatTokens } from '../api';
import type {
  AgentMode,
  ConfigStatus,
  ConversationMessage,
  ConversationSummary,
  DemoScenario,
  RunRecord,
} from '../types';

interface PlaygroundPageProps {
  config: ConfigStatus | null;
  onSelectTrace: (runId: string) => void;
}

export function PlaygroundPage({ config, onSelectTrace }: PlaygroundPageProps) {
  const [task, setTask] = useState('');
  const [mode, setMode] = useState<AgentMode>('baseline');
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [scenarios, setScenarios] = useState<DemoScenario[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [latestRun, setLatestRun] = useState<RunRecord | null>(null);

  const loadSidebar = async () => {
    try {
      const [convRes, scenRes] = await Promise.all([
        api.getConversations(),
        api.getDemoScenarios(),
      ]);
      setConversations(convRes.conversations);
      setScenarios(scenRes.scenarios);
    } catch {
      // Non-fatal sidebar load error
    }
  };

  useEffect(() => {
    loadSidebar();
  }, []);

  const selectConversation = async (id: string) => {
    setActiveConvId(id);
    setError(null);
    try {
      const res = await api.getConversation(id);
      setMessages(res.messages);
      const lastWithRun = [...res.messages].reverse().find((m) => m.run);
      setLatestRun(lastWithRun?.run ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load conversation.');
    }
  };

  const handleNewConversation = () => {
    setActiveConvId(null);
    setMessages([]);
    setLatestRun(null);
    setError(null);
  };

  const handleDeleteConversation = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await api.deleteConversation(id);
      if (activeConvId === id) {
        handleNewConversation();
      }
      await loadSidebar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete conversation.');
    }
  };

  const handleExecute = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = task.trim();
    if (trimmed.length < 3 || running) return;

    setRunning(true);
    setError(null);
    try {
      const res = await api.runAgent({
        task: trimmed,
        mode,
        conversation_id: activeConvId ?? undefined,
        simulate_failure: simulateFailure,
      });
      setLatestRun(res.run);
      setActiveConvId(res.run.conversation_id);
      setTask('');
      const convData = await api.getConversation(res.run.conversation_id);
      setMessages(convData.messages);
      await loadSidebar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Agent execution failed.');
    } finally {
      setRunning(false);
    }
  };

  const toolSpans = (latestRun?.spans ?? []).filter((s) => s.op === 'gen_ai.execute_tool');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Main Execution Column */}
      <div className="lg:col-span-8 space-y-6">
        {config && config.provider === 'unconfigured' && (
          <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-2xl p-4 text-xs text-[#991B1B]">
            No LLM API key detected on the server. Set <span className="font-mono">GROQ_API_KEY</span>{' '}
            (for Llama) or <span className="font-mono">GEMINI_API_KEY</span> in your environment to execute real runs.
          </div>
        )}

        {/* Composer Card */}
        <form
          onSubmit={handleExecute}
          className="bg-white border border-[#E7E4DC] rounded-2xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-1 p-1 bg-[#F4F2ED] rounded-xl">
              <button
                type="button"
                onClick={() => setMode('baseline')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'baseline'
                    ? 'bg-white text-[#141624] shadow-sm'
                    : 'text-[#4D5366] hover:text-[#141624]'
                }`}
              >
                Baseline Mode
              </button>
              <button
                type="button"
                onClick={() => setMode('optimized')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'optimized'
                    ? 'bg-white text-[#4C38D6] shadow-sm'
                    : 'text-[#4D5366] hover:text-[#141624]'
                }`}
              >
                Optimized Mode
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-[#4D5366] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={simulateFailure}
                onChange={(e) => setSimulateFailure(e.target.checked)}
                className="rounded border-[#D4CFC4] accent-[#5B46E8] w-4 h-4"
              />
              <span>Inject controlled recoverable 429 tool failure</span>
            </label>
          </div>

          <textarea
            value={task}
            onChange={(e) => setTask(e.target.value)}
            rows={3}
            placeholder="Ask the research agent to search the knowledge base, query quarterly metrics, calculate savings, or summarize findings…"
            className="w-full rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-4 py-3 text-sm text-[#141624] placeholder:text-[#8A90A3] focus:bg-white focus:border-[#5B46E8] outline-none resize-none transition-colors"
            disabled={running}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[#70768A]">
              {mode === 'baseline'
                ? 'Verbose context · no cache · max 3 retries · max 8 steps'
                : 'Compact context · SHA-256 tool cache · max 1 retry · max 5 steps'}
            </span>
            <button
              type="submit"
              disabled={running || task.trim().length < 3}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-brand rounded-xl hover:opacity-95 disabled:opacity-50 transition-opacity cursor-pointer whitespace-nowrap"
            >
              {running ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Executing Agent…</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  <span>Run Agent</span>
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

        {/* Demo Scenario Quick Prompts */}
        {scenarios.length > 0 && (
          <div className="space-y-2.5">
            <h2 className="text-xs font-semibold text-[#70768A]">Sanitized demo scenarios</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {scenarios.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    setTask(sc.task);
                    setSimulateFailure(sc.recommended_simulate_failure);
                  }}
                  className="text-left bg-white border border-[#E7E4DC] rounded-xl p-4 hover:border-[#CBC5E8] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 text-[11px] text-[#70768A] mb-1">
                    <span>{sc.category}</span>
                    {sc.recommended_simulate_failure && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#B45309]">Failure demo</span>
                      </>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-[#141624] mb-1">{sc.title}</div>
                  <p className="text-xs text-[#4D5366] line-clamp-2">{sc.description}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Latest Run Telemetry & Tool Steps */}
        {latestRun && (
          <div className="bg-white border border-[#E7E4DC] rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E7E4DC]">
              <div>
                <div className="flex items-center gap-2 text-xs text-[#70768A]">
                  <span className="font-mono">{latestRun.trace_id.slice(0, 16)}…</span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{latestRun.mode} mode</span>
                  <span aria-hidden="true">·</span>
                  <span>{latestRun.model}</span>
                </div>
                <h3 className="font-display font-semibold text-base text-[#141624] mt-1">
                  Execution result
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onSelectTrace(latestRun.id)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#5B46E8] hover:underline cursor-pointer whitespace-nowrap"
              >
                <span>Open full waterfall</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <div className="text-[#70768A]">Latency</div>
                <div className="font-mono font-semibold text-sm text-[#141624] tabular-nums mt-0.5">
                  {formatMs(latestRun.latency_ms)}
                </div>
              </div>
              <div>
                <div className="text-[#70768A]">Tokens (in / out)</div>
                <div className="font-mono font-semibold text-sm text-[#141624] tabular-nums mt-0.5">
                  {formatTokens(latestRun.input_tokens)} / {formatTokens(latestRun.output_tokens)}
                </div>
              </div>
              <div>
                <div className="text-[#70768A]">Est. cost (USD)</div>
                <div className="font-mono font-semibold text-sm text-[#141624] tabular-nums mt-0.5">
                  {formatCost(latestRun.estimated_cost_usd)}
                </div>
              </div>
              <div>
                <div className="text-[#70768A]">Tools / Failed / Retries</div>
                <div className="font-mono font-semibold text-sm text-[#141624] tabular-nums mt-0.5">
                  {latestRun.tool_calls_count} / {latestRun.failed_tool_calls_count} / {latestRun.retry_count}
                </div>
              </div>
            </div>

            {toolSpans.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-[#70768A]">Tool execution steps</h4>
                <div className="divide-y divide-[#F0EDE6] border border-[#E7E4DC] rounded-xl overflow-hidden">
                  {toolSpans.map((sp) => (
                    <div
                      key={sp.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs bg-[#FAF9F6]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {sp.status === 'error' ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                        )}
                        <span className="font-mono font-medium text-[#141624] truncate">
                          {sp.name}
                        </span>
                        {sp.attributes['tracepilot.cache_hit'] === true && (
                          <span className="text-[#5B46E8] shrink-0">· cached</span>
                        )}
                      </div>
                      <span className="font-mono text-[#70768A] tabular-nums shrink-0">
                        {formatMs(sp.duration_ms)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[#70768A]">Final response</h4>
              <div className="text-sm text-[#141624] leading-relaxed whitespace-pre-wrap bg-[#FAF9F6] border border-[#E7E4DC] rounded-xl p-4">
                {latestRun.final_answer}
              </div>
            </div>
          </div>
        )}

        {/* Active Conversation Turns */}
        {messages.length > 0 && (
          <div className="bg-white border border-[#E7E4DC] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E7E4DC]">
              <h3 className="font-display font-semibold text-sm text-[#141624]">
                Conversation turns
              </h3>
              {activeConvId && (
                <span className="font-mono text-[11px] text-[#70768A]">
                  gen_ai.conversation.id: {activeConvId}
                </span>
              )}
            </div>
            <div className="space-y-3">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl p-4 text-sm ${
                    m.role === 'user'
                      ? 'bg-[#F2F0FE]/60 text-[#141624]'
                      : 'bg-[#FAF9F6] border border-[#E7E4DC] text-[#141624]'
                  }`}
                >
                  <div className="text-[11px] text-[#70768A] mb-1.5 flex items-center justify-between gap-2">
                    <span className="font-semibold capitalize">{m.role}</span>
                    <span>{formatShortDate(m.created_at)}</span>
                  </div>
                  <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Conversation History Sidebar */}
      <div className="lg:col-span-4 bg-white border border-[#E7E4DC] rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display font-semibold text-sm text-[#141624]">
            Conversation history
          </h2>
          <button
            type="button"
            onClick={handleNewConversation}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#5B46E8] hover:underline cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
        </div>

        {conversations.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#70768A] space-y-2">
            <MessageSquare className="w-5 h-5 mx-auto text-[#A8AEBF]" />
            <p>No saved conversations yet. Each run groups turns under a consistent Sentry conversation ID.</p>
          </div>
        ) : (
          <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
            {conversations.map((conv) => {
              const active = conv.id === activeConvId;
              return (
                <div
                  key={conv.id}
                  className={`w-full p-3 rounded-xl border transition-colors group flex items-start justify-between gap-2 ${
                    active
                      ? 'bg-[#F2F0FE]/70 border-[#CBC5E8]'
                      : 'bg-[#FAF9F6] border-transparent hover:border-[#E7E4DC]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectConversation(conv.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[#141624] line-clamp-2">
                      {conv.title}
                    </div>
                    <div className="text-[11px] text-[#70768A] mt-1.5 font-mono tabular-nums">
                      {conv.run_count} run(s) · {formatTokens(conv.total_tokens)} tok
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteConversation(conv.id, e)}
                    className="p-1 text-[#A8AEBF] hover:text-[#DC2626] opacity-70 group-hover:opacity-100 cursor-pointer shrink-0"
                    aria-label="Delete conversation"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
