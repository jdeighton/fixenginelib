import { createServer } from 'node:net';
import type { Server } from 'node:net';
import { createServer as createTlsServer } from 'node:tls';
import { Message } from '../codec/Message.js';
import { AsyncQueue } from './AsyncQueue.js';
import { Session } from './Session.js';
import type { SessionConfig } from './types.js';

interface SessionEntry {
  session: Session;
  server?: Server;
}

export class Engine {
  private readonly entries = new Map<string, SessionEntry>();
  private readonly queue = new AsyncQueue<Message>();
  private started = false;

  constructor(configs: SessionConfig[]) {
    for (const cfg of configs) {
      this.createEntry(cfg);
    }
  }

  start(): void {
    this.started = true;
    for (const entry of this.entries.values()) {
      this.activateEntry(entry);
    }
  }

  async stop(): Promise<void> {
    this.started = false;
    const entries = [...this.entries.values()];
    await Promise.all(entries.map(({ session }) => session.disconnect()));
    await Promise.all(
      entries.map(({ server }) =>
        server ? new Promise<void>((r) => server.close(() => r())) : Promise.resolve(),
      ),
    );
    this.queue.close();
  }

  messages(): AsyncIterable<Message> {
    return this.queue;
  }

  /** Add a session at runtime. If the engine is already started, connects or begins listening immediately. */
  addSession(config: SessionConfig): Session {
    const entry = this.createEntry(config);
    if (this.started) {
      this.activateEntry(entry);
    }
    return entry.session;
  }

  /** Disconnect and remove a session by its id. */
  async removeSession(sessionId: string): Promise<void> {
    const entry = this.entries.get(sessionId);
    if (!entry) return;

    await entry.session.disconnect();
    if (entry.server) {
      await new Promise<void>((resolve) => entry.server!.close(() => resolve()));
    }

    this.entries.delete(sessionId);
  }

  getSessions(): Session[] {
    return [...this.entries.values()].map((e) => e.session);
  }

  getSession(sessionId: string): Session | undefined {
    return this.entries.get(sessionId)?.session;
  }

  /**
   * Send an outbound application message on a specific session.
   * The engine adds standard header fields automatically.
   */
  sendMessage(sessionId: string, fields: Map<number, string>): void {
    const session = this.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);
    session.sendMessage(fields);
  }

  private createEntry(config: SessionConfig): SessionEntry {
    const session = new Session(config);
    session.onApplicationMessage = (msg) => this.queue.push(msg);

    let server: Server | undefined;
    if (config.mode === 'server') {
      if (config.tls) {
        const tlsServer = createTlsServer(
          { cert: config.tls.cert, key: config.tls.key, ca: config.tls.ca, requestCert: false },
          (socket) => { void session.acceptSocket(socket); },
        );
        server = tlsServer as unknown as Server;
      } else {
        server = createServer((socket) => { void session.acceptSocket(socket); });
      }
    }

    const entry: SessionEntry = { session, server };
    this.entries.set(session.id, entry);
    return entry;
  }

  private activateEntry(entry: SessionEntry): void {
    if (entry.session.config.mode === 'client') {
      entry.session.connect();
    } else if (entry.server) {
      entry.server.listen(
        entry.session.config.port,
        entry.session.config.host ?? '0.0.0.0',
      );
    }
  }
}
