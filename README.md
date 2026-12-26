# TracePilot AI — Self-Debugging Agent Intelligence

**Observe. Diagnose. Optimize.**

TracePilot AI is a production-ready AI agent observability platform built for the **Sentry Agent Tracing Challenge** on DEV Community. It executes real multi-step research agents, instruments every model call and tool invocation with official Sentry GenAI spans, stores actual telemetry in SQLite, diagnoses failures, and benchmarks **Baseline vs Optimized** runs honestly with zero fabricated dashboard metrics.

---

## Architecture

TracePilot AI includes **both**:
1. **Live Full-Stack Web App (root)**: React + TypeScript + Tailwind CSS + Recharts frontend served alongside an Express + SQLite (`node:sqlite`, WAL mode) + `@sentry/node` backend (`server.ts`). Supports **Groq API (`llama-3.3-70b-versatile`)** as the primary provider, with automatic server-side **Gemini API** runtime fallback when `GEMINI_API_KEY` is configured instead of `GROQ_API_KEY`.
2. **Python FastAPI + Sentry Python SDK Backend (`/backend`)**: Complete FastAPI + `sentry-sdk[fastapi]` + `groq` + SQLite backend implementing the exact same REST API contract and GenAI span instrumentation for Python-based local execution or deployment.

### Repository Structure

```text
├── src/                        # React + TypeScript + Tailwind + Recharts frontend
│   ├── components/
│   │   ├── LandingPage.tsx     # Hero + interactive span anatomy preview
│   │   ├── WorkspaceShell.tsx  # Responsive sidebar & top header
│   │   ├── OverviewPage.tsx    # Real KPIs, trends & recent runs
│   │   ├── PlaygroundPage.tsx  # Live agent execution & conversation history
│   │   ├── TracesPage.tsx      # Hierarchical span waterfall inspector
│   │   ├── IntelligencePage.tsx# Automated failure detection & recommendations
│   │   ├── OptimizationLabPage.tsx # Baseline vs Optimized benchmark lab
│   │   └── AnalyticsPage.tsx   # Token, latency, cost & tool success charts
│   ├── api.ts                  # Typed REST client & formatters
│   └── types.ts                # Frontend interfaces
├── server/                     # Node/TypeScript live backend modules
│   ├── agent.ts                # Real multi-step agent loop (Groq / Gemini)
│   ├── db.ts                   # SQLite schema & parameterized queries
│   ├── diagnostics.ts          # Failure intelligence & analytics aggregations
│   ├── pricing.ts              # Transparent estimated list token pricing
│   ├── sentry.ts               # @sentry/node GenAI spans & PII sanitizer
│   └── tools.ts                # Safe predefined tools + recursive math parser
├── server.ts                   # Express server + Vite middleware (port 3000)
├── backend/                    # Python FastAPI + Sentry Python SDK deliverable
│   ├── app/
│   │   ├── main.py             # FastAPI routes, CORS & rate limiting
│   │   ├── agent.py            # Groq Llama agent runner
│   │   ├── sentry_setup.py     # sentry-sdk GenAI spans & secret scrubber
│   │   ├── tools.py            # AST-safe calculator, KB search & SQLite lookup
│   │   ├── db.py               # SQLite WAL persistence
│   │   └── diagnostics.py      # Failure intelligence logic
│   ├── tests/test_tracepilot.py# Python unit tests
│   └── requirements.txt        # Python dependencies
├── tests/server.test.ts        # Node/TypeScript automated test suite
├── .env.example
└── .gitignore
```

---

## Sentry Agent Tracing Integration

Both backends initialize Sentry with `tracesSampleRate = 1.0` (100% sampling for hackathon demonstration), `sendDefaultPii = false`, and secret/bearer-token scrubbing before events leave the server.

### Span Hierarchy & Attributes

| Span Level | `op` | Key Attributes Recorded |
| --- | --- | --- |
| Parent | `gen_ai.invoke_agent` | `gen_ai.operation.name`, `gen_ai.agent.name`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.conversation.id` |
| Child (Model) | `gen_ai.chat` | `gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.conversation.id` |
| Child (Tool) | `gen_ai.execute_tool` | `gen_ai.operation.name`, `gen_ai.tool.name`, `gen_ai.conversation.id`, `tracepilot.retry_attempt`, `tracepilot.cache_hit`, `tracepilot.duplicate_call` |

- Token usage and latency are captured **directly from the model API response**—never estimated or invented.
- Exceptions and retryable failures (such as the controlled HTTP 429 recovery demo) are recorded on the failing `gen_ai.execute_tool` child span and captured by Sentry.
- Multi-turn playground runs share a consistent `gen_ai.conversation.id`.

### Sentry Configuration Steps

1. Create a Sentry project (**Node.js** for `server.ts` or **Python / FastAPI** for `/backend`).
2. Copy the project DSN into your `.env` file as `SENTRY_DSN`.
3. Set `SENTRY_TRACES_SAMPLE_RATE=1.0` and `SENTRY_ENVIRONMENT=development`.
4. Run a task in the **Agent Playground** or **Optimization Lab** and open Sentry:
   - **AI Agents Overview** → `tracepilot_research_agent`
   - **Models** → `llama-3.3-70b-versatile` (or active model)
   - **Tools** → `document_search`, `calculator`, `data_lookup`, `text_summarizer`
   - **AI Spans** → inspect durations, status, and token counts
   - **Conversations** → inspect grouped sanitized turns

---

## Local Setup

### 1. Environment Variables

Copy `.env.example` to `.env` (never commit `.env`):

```bash
cp .env.example .env
```

Fill in:
```env
SENTRY_DSN=https://your-key@o0.ingest.sentry.io/0
GROQ_API_KEY=gsk_your_groq_key
GROQ_MODEL=llama-3.3-70b-versatile
```

### 2. Run the Full-Stack Web App (Express + Vite + SQLite)

```bash
npm install
npm run dev
```

Visit `http://localhost:3000`.

### 3. Run the Python FastAPI + Sentry Backend (Optional)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

---

## Automated Tests

```bash
# TypeScript / Node backend tests
npm test

# Python FastAPI backend unit tests
PYTHONPATH=backend python3 -m unittest discover -s backend/tests -v
```

---

## Demo Scenarios

1. **Q3 vs Q4 Cost Reduction Audit** (with controlled 429 failure enabled) — exercises `data_lookup`, `calculator`, and retry capture across both modes.
2. **Sentry GenAI Instrumentation Guide** — tests multi-document retrieval and structured `text_summarizer` extraction.
3. **Incident Postmortem & Pricing Check** (with controlled 429 failure enabled) — highlights failure recovery, pricing lookup, and token bloat computation.
4. **Search Agent SLA Readiness** — structured SQLite lookup paired with exact arithmetic verification.

---

## Security Safeguards

- All API keys (`GROQ_API_KEY`, `GEMINI_API_KEY`, `SENTRY_DSN`) remain strictly server-side.
- Secret redaction scrubs API keys and bearer tokens before persistence or Sentry export.
- All SQLite queries use parameterized prepared statements.
- Arithmetic tool uses a safe recursive-descent parser (Node) and AST whitelist evaluator (Python)—zero `eval()`.
- Request validation via Zod (Node) and Pydantic (Python), plus per-IP rate limiting and upstream timeouts.

---

## Deployment Notes

- **Node Full-Stack (Render / Railway / Cloud Run)**:
  - Build: `npm run build`
  - Start: `NODE_ENV=production npm start`
  - Set `SENTRY_DSN`, `GROQ_API_KEY`, `GROQ_MODEL`, and persistent disk path for `DATABASE_PATH`.
- **Python FastAPI (`/backend`)**:
  - Build: `pip install -r backend/requirements.txt`
  - Start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`

---

## DEV Community Submission Screenshot Checklist

- [ ] **Landing Page**: Hero with "Observe. Diagnose. Optimize." and interactive span anatomy preview.
- [ ] **Agent Playground**: Live task executing with tool steps, final answer, latency, and real token readout.
- [ ] **Execution Traces**: Expanded waterfall showing `gen_ai.invoke_agent` → `gen_ai.chat` → `gen_ai.execute_tool` (including a captured recoverable 429 error span).
- [ ] **Failure Intelligence**: Detected failed tool calls / repeated calls with actionable recommendation.
- [ ] **Optimization Lab**: Side-by-side Baseline vs Optimized comparison table and before-vs-after Recharts bars.
- [ ] **Sentry UI**: Live trace appearing in AI Agents Overview, Models, Tools, AI Spans, and Conversations.
