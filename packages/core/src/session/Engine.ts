import { createServer } from 'node:net';
import type { Server } from 'node:net';
import { createServer as createTlsServer } from 'node:tls';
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
        const bindHost = session.config.host ?? '0.0.0.0';
        const { port, tls } = session.config;

        if (tls) {
          const server = createTlsServer(
            { cert: tls.cert, key: tls.key, ca: tls.ca, requestCert: false },
            (socket) => { void session.acceptSocket(socket); },
          );
          // tls.Server extends net.Server so the cast is safe
          this.servers.push(server as unknown as Server);
          server.listen(port, bindHost);
        } else {
          const server = createServer((socket) => { void session.acceptSocket(socket); });
          this.servers.push(server);
          server.listen(port, bindHost);
        }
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
