import type { DataDictionary } from '../dictionary/DataDictionary.js';

export type BeginString = 'FIX.4.2' | 'FIX.4.4';

export interface SessionConfig {
  mode: 'client';
  host: string;
  port: number;
  senderCompId: string;
  targetCompId: string;
  beginString: BeginString;
  heartbeatIntervalSecs: number;
  logDir?: string;
  dataDictionary?: DataDictionary;
}

export type SessionStatus = 'disconnected' | 'connecting' | 'logon_sent' | 'active' | 'logout_sent';
