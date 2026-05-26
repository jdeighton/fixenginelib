import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import type { Engine } from '@fixenginelib/core';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface AdminPortalOptions {
  port?: number;
  host?: string;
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
    this.registerRoutes();
  }

  async start(): Promise<void> {
    // Serve the Vite-built React SPA from ui/dist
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

    this.fastify.get('/api/sessions', async () => {
      return engine.getSessions().map((session) => ({
        id: session.id,
        status: session.getStatus(),
        config: {
          mode: session.config.mode,
          host: session.config.host,
          port: session.config.port,
          senderCompId: session.config.senderCompId,
          targetCompId: session.config.targetCompId,
          beginString: session.config.beginString,
          heartbeatIntervalSecs: session.config.heartbeatIntervalSecs,
        },
      }));
    });

    this.fastify.get('/api/sessions/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const session = engine.getSession(id);
      if (!session) return reply.code(404).send({ error: 'Session not found' });
      return {
        id: session.id,
        status: session.getStatus(),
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
      if (session.getStatus() !== 'disconnected') {
        return reply.code(409).send({ error: 'Session must be disconnected before resetting sequence numbers' });
      }
      const body = req.body as { outSeqNum?: number; inSeqNum?: number } | undefined ?? {};
      await session.resetSeqNums(body.outSeqNum, body.inSeqNum);
      return { outSeqNum: body.outSeqNum ?? 1, inSeqNum: body.inSeqNum ?? 1 };
    });
  }
}
