import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import { executeAgentRun, getConfigStatus } from './server/agent.ts';
import {
  deleteConversationById,
  deleteExperimentById,
  deleteRunById,
  getConversationMessages,
  getDb,
  getKnowledgeCorpus,
  getRunById,
  insertExperiment,
  listConversations,
  listExperiments,
  listRuns,
  resolveDbPath,
} from './server/db.ts';
import { computeAnalytics, computeDiagnostics, computeOverview, DEMO_SCENARIOS } from './server/diagnostics.ts';
import { initSentry, isSentryActive, sanitizeText } from './server/sentry.ts';

// Initialize Sentry Agent Tracing before route definitions
initSentry();
// Initialize SQLite database & reference knowledge base on boot
getDb();

const runRequestSchema = z.object({
  task: z.string().trim().min(3, 'Task must be at least 3 characters.').max(2000),
  mode: z.enum(['baseline', 'optimized']).default('baseline'),
  conversation_id: z.string().trim().max(80).optional(),
  simulate_failure: z.boolean().optional().default(false),
});

const experimentRequestSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  task: z.string().trim().min(3).max(2000),
  simulate_failure: z.boolean().optional().default(true),
  strategies: z
    .array(z.string().trim().max(80))
    .optional()
    .default([
      'SHA-256 tool result cache',
      'Strict Zod argument validation',
      'Bounded retries (max 1)',
      'Compact prompt & truncated context',
      '5-step stopping condition',
    ]),
});

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Basic security headers compatible with iframe embedding
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // General API rate limit
  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down and try again shortly.' },
  });

  // Stricter rate limit for live AI agent executions
  const executionLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Agent execution rate limit reached (20/min). Please wait before retrying.' },
  });

  app.use('/api', apiLimiter);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      sentry_active: isSentryActive(),
      database_path: path.basename(resolveDbPath()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/config/status', (_req: Request, res: Response) => {
    res.json(getConfigStatus());
  });

  app.get('/api/overview', (_req: Request, res: Response) => {
    res.json(computeOverview());
  });

  app.get('/api/demo-scenarios', (_req: Request, res: Response) => {
    res.json({ scenarios: DEMO_SCENARIOS });
  });

  app.get('/api/knowledge-base', (_req: Request, res: Response) => {
    res.json(getKnowledgeCorpus());
  });

  app.get('/api/runs', (req: Request, res: Response) => {
    const mode = typeof req.query.mode === 'string' ? req.query.mode : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;
    const runs = listRuns({ mode, status, search, limit });
    res.json({ runs });
  });

  app.get('/api/runs/:id', (req: Request, res: Response) => {
    const run = getRunById(String(req.params.id));
    if (!run) {
      res.status(404).json({ error: 'Run not found.' });
      return;
    }
    res.json({ run });
  });

  app.delete('/api/runs/:id', (req: Request, res: Response) => {
    const deleted = deleteRunById(String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'Run not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.get('/api/conversations', (_req: Request, res: Response) => {
    res.json({ conversations: listConversations() });
  });

  app.get('/api/conversations/:id', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const messages = getConversationMessages(id);
    res.json({ conversation_id: id, messages });
  });

  app.delete('/api/conversations/:id', (req: Request, res: Response) => {
    const deleted = deleteConversationById(String(req.params.id));
    res.json({ deleted });
  });

  app.post('/api/agent/run', executionLimiter, async (req: Request, res: Response) => {
    const parsed = runRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request body.' });
      return;
    }

    try {
      const history = parsed.data.conversation_id
        ? getConversationMessages(parsed.data.conversation_id).map((m) => ({
            role: m.role,
            content: m.content,
          }))
        : [];

      const run = await executeAgentRun({
        task: parsed.data.task,
        mode: parsed.data.mode,
        conversationId: parsed.data.conversation_id,
        simulateFailure: parsed.data.simulate_failure,
        history,
      });

      res.status(201).json({ run });
    } catch (err) {
      const msg = sanitizeText(err instanceof Error ? err.message : String(err), 300);
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/diagnostics', (_req: Request, res: Response) => {
    res.json(computeDiagnostics());
  });

  app.get('/api/analytics', (_req: Request, res: Response) => {
    res.json(computeAnalytics());
  });

  app.get('/api/experiments', (_req: Request, res: Response) => {
    res.json({ experiments: listExperiments() });
  });

  app.post('/api/experiments/run', executionLimiter, async (req: Request, res: Response) => {
    const parsed = experimentRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid experiment payload.' });
      return;
    }

    const expId = `exp_${crypto.randomUUID().slice(0, 10)}`;
    const expName = parsed.data.name || parsed.data.task.slice(0, 56);

    try {
      const baselineRun = await executeAgentRun({
        task: parsed.data.task,
        mode: 'baseline',
        conversationId: `${expId}_baseline`,
        simulateFailure: parsed.data.simulate_failure,
        experimentId: expId,
      });

      const optimizedRun = await executeAgentRun({
        task: parsed.data.task,
        mode: 'optimized',
        conversationId: `${expId}_optimized`,
        simulateFailure: parsed.data.simulate_failure,
        experimentId: expId,
      });

      insertExperiment({
        id: expId,
        name: expName,
        task: parsed.data.task,
        simulate_failure: parsed.data.simulate_failure,
        baseline_run_id: baselineRun.id,
        optimized_run_id: optimizedRun.id,
        strategies: parsed.data.strategies,
        created_at: new Date().toISOString(),
      });

      const full = listExperiments().find((e) => e.id === expId);
      res.status(201).json({ experiment: full });
    } catch (err) {
      const msg = sanitizeText(err instanceof Error ? err.message : String(err), 300);
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/experiments/:id', (req: Request, res: Response) => {
    const deleted = deleteExperimentById(String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'Experiment not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // Unknown API route handler
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT || 3000);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`TracePilot AI server listening on http://localhost:${port}`);
  });
}

// Start server only when executed directly (not when imported by test suites)
if (process.argv[1] && process.argv[1].endsWith('server.ts')) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
