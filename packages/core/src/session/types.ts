import type { SecureContextOptions } from 'node:tls';
import type { DataDictionary } from '../dictionary/DataDictionary.js';

export type BeginString = 'FIX.4.2' | 'FIX.4.4';

export interface TlsConfig extends Pick<SecureContextOptions, 'cert' | 'key' | 'ca' | 'passphrase'> {
  /** Skip peer certificate verification. Defaults to true (verify). */
  rejectUnauthorized?: boolean;
}

export interface SessionStore {
  load(): Promise<{ outSeqNum: number; inSeqNum: number }>;
  save(state: { outSeqNum: number; inSeqNum: number }): Promise<void>;
}

export interface SessionConfig {
  mode: 'client' | 'server';
  /** Client mode: remote host to connect to. Server mode: local bind address (default '0.0.0.0'). */
  host?: string;
  port: number;
  senderCompId: string;
  targetCompId: string;
  beginString: BeginString;
  heartbeatIntervalSecs: number;
  logDir?: string;
  dataDictionary?: DataDictionary;
  store?: SessionStore;
  /** When present, upgrades the connection to TLS. */
  tls?: TlsConfig;
}

export type SessionStatus = 'disconnected' | 'connecting' | 'logon_sent' | 'active' | 'logout_sent';
