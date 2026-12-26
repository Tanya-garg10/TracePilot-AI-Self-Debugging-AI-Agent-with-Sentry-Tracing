# TracePilot AI

**A self-debugging AI agent with Sentry tracing. Observe, diagnose, optimize.**

TracePilot AI runs real multi-step research agents and instruments every model call and tool call with Sentry GenAI spans. It stores the telemetry in SQLite, detects failures (failed tools, repeated calls, token bloat), and benchmarks a **Baseline** run against an **Optimized** run using only measured data.

Built for the Sentry Agent Tracing Challenge on DEV Community.

## Features

- **Agent Playground**: run a task live and see tool steps, final answer, latency and token usage.
- **Execution Traces**: span waterfall (`gen_ai.invoke_agent` > `gen_ai.chat` > `gen_ai.execute_tool`).
- **Failure Intelligence**: automatic detection of failed or repeated tool calls, with recommendations.
- **Optimization Lab**: side-by-side Baseline vs Optimized comparison with charts.
- **Analytics**: tokens, latency, estimated cost and tool success rates.
- **Two interchangeable backends** with the same REST API: Node/Express and Python/FastAPI.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Tailwind CSS 4, Recharts, Vite |
| Node backend | Express, `node:sqlite` (WAL), `@sentry/node`, Zod |
| Python backend | FastAPI, `sentry-sdk`, Groq SDK, Pydantic, SQLite |
| LLM providers | Groq (`llama-3.3-70b-versatile`), with Gemini as a server-side fallback |

## Project Structure

```text
â”œâ”€â”€ src/                 React frontend (pages in src/components)
â”œâ”€â”€ server/              Node backend modules (agent, db, diagnostics, pricing, sentry, tools)
â”œâ”€â”€ server.ts            Express server + Vite middleware (port 3000)
â”œâ”€â”€ backend/             Python FastAPI backend
â”‚   â”œâ”€â”€ app/             main, agent, sentry_setup, tools, db, diagnostics
â”‚   â””â”€â”€ tests/
â”œâ”€â”€ tests/               Node test suite
â”œâ”€â”€ .env.example
â””â”€â”€ package.json
```

## Getting Started

### Requirements

- Node.js 22.5 or newer (needed for `node:sqlite`)
- Python 3.10+ (only for the optional Python backend)
- A [Groq API key](https://console.groq.com) or a Gemini API key
- A [Sentry](https://sentry.io) project DSN

### 1. Configure environment

```bash
# macOS / Linux
cp .env.example .env
# Windows PowerShell
Copy-Item .env.example .env
```

Edit `.env`:

| Variable | Description | Default |
| --- | --- | --- |
| `SENTRY_DSN` | Sentry project DSN | none |
| `SENTRY_ENVIRONMENT` | Sentry environment name | `development` |
| `SENTRY_TRACES_SAMPLE_RATE` | Trace sampling rate | `1.0` |
| `GROQ_API_KEY` | Groq key (primary provider) | none |
| `GROQ_MODEL` | Groq model | `llama-3.3-70b-versatile` |
| `GEMINI_API_KEY` | Optional fallback when no Groq key is set | none |
| `GEMINI_MODEL` | Gemini model | `gemini-2.5-flash` |
| `PORT` | Node server port | `3000` |
| `DATABASE_PATH` | Node SQLite file | `./data/tracepilot.db` |
| `PYTHON_DATABASE_PATH` | Python SQLite file | `./data/tracepilot_py.db` |
| `ALLOWED_ORIGINS` | CORS origins, comma separated | `http://localhost:3000,http://localhost:5173` |

Never commit `.env`. It is already in `.gitignore`.

### 2. Run the full-stack app (Node)

```bash
npm install
npm run dev
```

Open http://localhost:3000.

### 3. Run the Python backend (optional)

```bash
cd backend
python -m venv .venv
# macOS / Linux
source .venv/bin/activate
# Windows PowerShell
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Express + Vite dev server |
| `npm run build` | Build the frontend |
| `npm start` | Start the server (set `NODE_ENV=production`) |
| `npm run lint` | Type check with `tsc --noEmit` |
| `npm test` | Run Node tests |

Python tests, from the repository root:

```bash
# macOS / Linux
PYTHONPATH=backend python3 -m unittest discover -s backend/tests -v
# Windows PowerShell
$env:PYTHONPATH="backend"; python -m unittest discover -s backend/tests -v
```

## Sentry Tracing

Both backends initialize Sentry with `sendDefaultPii = false` and scrub API keys and bearer tokens before events are sent. The sample rate comes from `SENTRY_TRACES_SAMPLE_RATE`.

| Span | `op` | Key attributes |
| --- | --- | --- |
| Agent run | `gen_ai.invoke_agent` | `gen_ai.agent.name`, `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.conversation.id` |
| Model call | `gen_ai.chat` | `gen_ai.provider.name`, `gen_ai.request.model`, token usage, `gen_ai.conversation.id` |
| Tool call | `gen_ai.execute_tool` | `gen_ai.tool.name`, `tracepilot.retry_attempt`, `tracepilot.cache_hit`, `tracepilot.duplicate_call` |

- Token counts and latency come from the model API response, not estimates.
- Errors, including the controlled HTTP 429 recovery demo, are recorded on the failing tool span.
- Turns in the same playground conversation share one `gen_ai.conversation.id`.

To view traces: run a task, then open Sentry and check **AI Agents Overview** (`tracepilot_research_agent`), **Models**, **Tools** (`document_search`, `calculator`, `data_lookup`, `text_summarizer`), **AI Spans** and **Conversations**.

## Demo Scenarios

1. **Q3 vs Q4 Cost Reduction Audit** (controlled 429 enabled): `data_lookup`, `calculator` and retry capture.
2. **Sentry GenAI Instrumentation Guide**: multi-document retrieval and structured summarization.
3. **Incident Postmortem & Pricing Check** (controlled 429 enabled): failure recovery and token bloat.
4. **Search Agent SLA Readiness**: SQLite lookup with exact arithmetic verification.

## Security

- API keys and the Sentry DSN stay on the server.
- Secrets are redacted before storage and before export to Sentry.
- All SQL uses parameterized statements.
- The calculator uses a safe parser (recursive descent in Node, AST whitelist in Python). No `eval()`.
- Requests are validated with Zod (Node) and Pydantic (Python), with per-IP rate limiting and upstream timeouts.
- Cost figures are estimates based on list token prices.

## Future Enhancements

- Support more LLM providers (OpenAI, Anthropic) behind the same agent interface.
- Export and import traces, and link each run to its Sentry trace URL.
- Automatic prompt and tool-call optimization suggestions based on past runs.
- Alerts for cost, latency and failure-rate thresholds.
- Multi-user workspaces with authentication.
- Docker setup for running both backends with one command.

## Made By

**Tanya Garg** ([@Tanya-garg10](https://github.com/Tanya-garg10))

## License

Released under the [MIT License](LICENSE).
