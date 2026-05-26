import { Message } from '../codec/Message.js';
import { AsyncQueue } from './AsyncQueue.js';
import { Session } from './Session.js';
import type { SessionConfig } from './types.js';

export class Engine {
  private readonly sessions: Session[] = [];
  private readonly queue = new AsyncQueue<Message>();

  constructor(configs: SessionConfig[]) {
    for (const cfg of configs) {
      this.addSessionInternal(cfg);
    }
  }

  start(): void {
    for (const session of this.sessions) {
      session.connect();
    }
  }

  async stop(): Promise<void> {
    await Promise.all(this.sessions.map((s) => s.disconnect()));
    this.queue.close();
  }

  messages(): AsyncIterable<Message> {
    return this.queue;
  }

  private addSessionInternal(config: SessionConfig): Session {
    const session = new Session(config);
    session.onApplicationMessage = (msg) => this.queue.push(msg);
    this.sessions.push(session);
    return session;
  }
}
