import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { SessionStore } from './types.js';

export class FileSessionStore implements SessionStore {
  private readonly filePath: string;

  constructor(logDir: string, senderCompId: string, targetCompId: string) {
    mkdirSync(logDir, { recursive: true });
    this.filePath = `${logDir}/${senderCompId}-${targetCompId}.seqnums.json`;
  }

  async load(): Promise<{ outSeqNum: number; inSeqNum: number }> {
    try {
      const data = readFileSync(this.filePath, 'utf8');
      return JSON.parse(data) as { outSeqNum: number; inSeqNum: number };
    } catch {
      return { outSeqNum: 1, inSeqNum: 1 };
    }
  }

  async save(state: { outSeqNum: number; inSeqNum: number }): Promise<void> {
    writeFileSync(this.filePath, JSON.stringify(state));
  }
}
