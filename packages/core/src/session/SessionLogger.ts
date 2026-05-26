import { createWriteStream, mkdirSync } from 'node:fs';
import type { WriteStream } from 'node:fs';
import { join } from 'node:path';

function yyyymmdd(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

export class SessionLogger {
  private readonly logDir: string;
  private readonly sessionId: string;
  private stream: WriteStream | null = null;
  private currentDate = '';

  constructor(logDir: string, senderCompId: string, targetCompId: string) {
    this.logDir = logDir;
    this.sessionId = `${senderCompId}-${targetCompId}`;
    mkdirSync(logDir, { recursive: true });
  }

  getLogDir(): string { return this.logDir; }
  getSessionId(): string { return this.sessionId; }

  log(direction: 'IN' | 'OUT', raw: string, timestamp: Date = new Date()): void {
    const date = yyyymmdd(timestamp);
    if (date !== this.currentDate) {
      this.stream?.end();
      const path = join(this.logDir, `${this.sessionId}-${date}.log`);
      this.stream = createWriteStream(path, { flags: 'a' });
      this.currentDate = date;
    }
    this.stream!.write(`${timestamp.toISOString()} ${direction}  ${raw}\n`);
  }

  close(): void {
    this.stream?.end();
    this.stream = null;
  }
}
