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

export interface ReconnectConfig {
  /** Maximum number of reconnect attempts. 0 = infinite (default). */
  maxAttempts?: number;
  /** Initial delay in ms before first reconnect. Default: 1000. */
  delayMs?: number;
  /** Multiply delay by this factor on each failure. Default: 2. */
  backoffFactor?: number;
  /** Maximum delay in ms. Default: 30000. */
  maxDelayMs?: number;
}

/** How to respond to an inbound sequence number gap (received > expected). */
export type SeqMismatchPolicy = 'reject' | 'resend' | 'reset';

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
  /** Client mode only: automatic reconnect policy. */
  reconnect?: ReconnectConfig;
  /** How to handle inbound sequence number gaps. Default: 'resend'. */
  seqMismatch?: SeqMismatchPolicy;
}

export type SessionStatus = 'disconnected' | 'connecting' | 'logon_sent' | 'active' | 'logout_sent';
