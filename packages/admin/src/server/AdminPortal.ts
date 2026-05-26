import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import type { Engine, Session } from '@fixenginelib/core';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface AdminPortalOptions {
  port?: number;
  host?: string;
}

interface LogEntry {
  timestamp: string;
  direction: 'IN' | 'OUT';
  raw: string;
}

function parseLogLine(line: string): LogEntry | null {
  const match = /^(\S+) (IN|OUT)  (.+)$/.exec(line);
  if (!match) return null;
  return { timestamp: match[1], direction: match[2] as 'IN' | 'OUT', raw: match[3] };
}

function readSessionLog(session: Session): LogEntry[] {
  const logDir = session.logger.getLogDir();
  const sessionId = session.logger.getSessionId();
  if (!existsSync(logDir)) return [];

  const files = readdirSync(logDir)
    .filter((f) => f.startsWith(sessionId) && f.endsWith('.log'))
    .sort();

  const entries: LogEntry[] = [];
  for (const file of files) {
    const content = readFileSync(join(logDir, file), 'utf8');
    for (const line of content.split('\n')) {
      const entry = parseLogLine(line.trim());
      if (entry) entries.push(entry);
    }
  }
  return entries;
}

function sessionDto(session: Session) {
  return {
    id: session.id,
    status: session.getStatus(),
    outSeqNum: session.getOutSeqNum(),
    inSeqNum: session.getInSeqNum(),
    config: {
      mode: session.config.mode,
      host: session.config.host,
      port: session.config.port,
      senderCompId: session.config.senderCompId,
      targetCompId: session.config.targetCompId,
      beginString: session.config.beginString,
      heartbeatIntervalSecs: session.config.heartbeatIntervalSecs,
    },
  };
}

export class AdminPortal {
  private readonly fastify;
  private readonly engine: Engine;
  private readonly port: number;
  private readonly host: string;

  constructor(engine: Engine, options: AdminPortalOptions = {}) {
    this.engine = engine;
    this.port = options.port ?? 8080;
    this.host = options.host ?? '127.0.0.1';
    this.fastify = Fastify({ logger: false });
  }

  async start(): Promise<void> {
    // WebSocket plugin must be awaited before routes are registered so that
    // req.params is populated inside WebSocket handlers (Fastify v5 behaviour).
    await this.fastify.register(fastifyWebsocket);
    this.registerRoutes();
    const uiDistPath = join(__dirname, '../../ui/dist');
    await this.fastify.register(fastifyStatic, {
      root: uiDistPath,
      prefix: '/',
    });
    await this.fastify.listen({ port: this.port, host: this.host });
  }

  async stop(): Promise<void> {
    await this.fastify.close();
  }

  private registerRoutes(): void {
    const engine = this.engine;

    this.fastify.get('/api/sessions', async () =>
      engine.getSessions().map(sessionDto),
    );

    this.fastify.get('/api/sessions/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const session = engine.getSession(id);
      if (!session) return reply.code(404).send({ error: 'Session not found' });
      return sessionDto(session);
    });

    this.fastify.post('/api/sessions/:id/connect', async (req, reply) => {
      const { id } = req.params as { id: string };
      const session = engine.getSession(id);
      if (!session) return reply.code(404).send({ error: 'Session not found' });
      if (session.config.mode !== 'client') return reply.code(400).send({ error: 'Not a client session' });
      session.connect();
      return { status: session.getStatus() };
    });

    this.fastify.post('/api/sessions/:id/disconnect', async (req, reply) => {
      const { id } = req.params as { id: string };
      const session = engine.getSession(id);
      if (!session) return reply.code(404).send({ error: 'Session not found' });
      await session.disconnect();
      return { status: session.getStatus() };
    });

    this.fastify.post('/api/sessions/:id/seq', async (req, reply) => {
      const { id } = req.params as { id: string };
      const session = engine.getSession(id);
      if (!session) return reply.code(404).send({ error: 'Session not found' });
      // Disconnect gracefully first so the reset is safe regardless of current state.
      if (session.getStatus() !== 'disconnected') {
        await session.disconnect();
      }
      const body = req.body as { outSeqNum?: number; inSeqNum?: number } | undefined ?? {};
      await session.resetSeqNums(body.outSeqNum, body.inSeqNum);
      return { outSeqNum: body.outSeqNum ?? 1, inSeqNum: body.inSeqNum ?? 1 };
    });

    // Paginated message history from log files
    this.fastify.get('/api/sessions/:id/messages', async (req, reply) => {
      const { id } = req.params as { id: string };
      const session = engine.getSession(id);
      if (!session) return reply.code(404).send({ error: 'Session not found' });

      const query = req.query as { page?: string; limit?: string };
      const limit = Math.min(Number(query.limit ?? 100), 500);
      const page = Math.max(Number(query.page ?? 1), 1);

      const all = readSessionLog(session);
      const total = all.length;
      const start = (page - 1) * limit;
      const items = all.slice(start, start + limit);

      return { total, page, limit, items };
    });

    // Live tail via WebSocket
    this.fastify.get('/api/sessions/:id/messages/stream', { websocket: true }, (socket, req) => {
      const { id } = req.params as { id: string };
      const session = engine.getSession(id);
      if (!session) {
        socket.send(JSON.stringify({ error: 'Session not found' }));
        socket.close();
        return;
      }

      const handler = (direction: 'IN' | 'OUT', raw: string, timestamp: Date) => {
        socket.send(JSON.stringify({
          timestamp: timestamp.toISOString(),
          direction,
          raw,
        }));
      };

      session.onRawFIXMessage = handler;
      socket.on('close', () => {
        if (session.onRawFIXMessage === handler) {
          session.onRawFIXMessage = undefined;
        }
      });
    });
  }
}
