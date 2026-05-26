import { createServer } from 'node:net';
import type { Server } from 'node:net';
import { Message } from '../codec/Message.js';
import { AsyncQueue } from './AsyncQueue.js';
import { Session } from './Session.js';
import type { SessionConfig } from './types.js';

export class Engine {
  private readonly sessions: Session[] = [];
  private readonly servers: Server[] = [];
  private readonly queue = new AsyncQueue<Message>();

  constructor(configs: SessionConfig[]) {
    for (const cfg of configs) {
      const session = new Session(cfg);
      session.onApplicationMessage = (msg) => this.queue.push(msg);
      this.sessions.push(session);
    }
  }

  start(): void {
    for (const session of this.sessions) {
      if (session.config.mode === 'client') {
        session.connect();
      } else {
        const server = createServer((socket) => { void session.acceptSocket(socket); });
        server.listen(session.config.port, session.config.host ?? '0.0.0.0');
        this.servers.push(server);
      }
    }
  }

  async stop(): Promise<void> {
    await Promise.all(this.sessions.map((s) => s.disconnect()));
    await Promise.all(this.servers.map((s) => new Promise<void>((r) => s.close(() => r()))));
    this.queue.close();
  }

  messages(): AsyncIterable<Message> {
    return this.queue;
  }
}
