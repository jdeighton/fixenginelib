import { createConnection } from 'node:net';
import type { Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import { EventEmitter } from 'node:events';
import { Message } from '../codec/Message.js';
import { serialize } from '../codec/serialize.js';
import { DataDictionary } from '../dictionary/DataDictionary.js';
import { FIXStreamParser } from './FIXStreamParser.js';
import { FileSessionStore } from './FileSessionStore.js';
import { SessionLogger } from './SessionLogger.js';
import type { SessionConfig, SessionStatus, SessionStore, SeqMismatchPolicy, TlsConfig } from './types.js';

/** Session-layer message types — never surfaced to the host application. */
const SESSION_MSG_TYPES = new Set(['0', '1', '2', '4', '5', 'A']);

function tlsConfigToConnectOptions(cfg: TlsConfig) {
  return {
    cert: cfg.cert,
    key: cfg.key,
    ca: cfg.ca,
    rejectUnauthorized: cfg.rejectUnauthorized ?? true,
    passphrase: cfg.passphrase,
  };
}

function fixTimestamp(d: Date = new Date()): string {
  return d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 17);
}

export class Session extends EventEmitter {
  readonly id: string;
  readonly config: SessionConfig;

  private status: SessionStatus = 'disconnected';
  private socket: Socket | null = null;
  private parser = new FIXStreamParser();
  readonly logger: SessionLogger;
  private dict: DataDictionary;
  private store: SessionStore;

  private outSeqNum = 1;
  private inSeqNum = 1;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  private logoutResolve: (() => void) | null = null;
  private intentionalDisconnect = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  /** Called by Engine to deliver Application Messages to the host queue. */
  onApplicationMessage?: (msg: Message) => void;
  /** Called on every inbound or outbound raw FIX message (for live tailing). */
  onRawFIXMessage?: (direction: 'IN' | 'OUT', raw: string, timestamp: Date) => void;

  constructor(config: SessionConfig) {
    super();
    this.config = config;
    this.id = `${config.senderCompId}-${config.targetCompId}-${config.beginString}`;
    this.dict = config.dataDictionary ?? DataDictionary.forVersion(config.beginString);
    const logDir = config.logDir ?? './logs';
    this.logger = new SessionLogger(logDir, config.senderCompId, config.targetCompId);
    this.store = config.store ?? new FileSessionStore(logDir, config.senderCompId, config.targetCompId);
  }

  getStatus(): SessionStatus { return this.status; }
  getOutSeqNum(): number { return this.outSeqNum; }
  getInSeqNum(): number { return this.inSeqNum; }

  /**
   * Send an outbound application message. The session adds standard header fields
   * (SenderCompID, TargetCompID, MsgSeqNum, SendingTime) automatically.
   * Throws if the session is not active.
   */
  sendMessage(fields: Map<number, string>): void {
    if (this.status !== 'active') {
      throw new Error(`Cannot send: session ${this.id} is not active (status: ${this.status})`);
    }
    this.send(fields);
  }

  /** Reset in-memory and persisted sequence numbers. Only valid when disconnected. */
  async resetSeqNums(outSeqNum = 1, inSeqNum = 1): Promise<void> {
    this.outSeqNum = outSeqNum;
    this.inSeqNum = inSeqNum;
    await this.store.save({ outSeqNum, inSeqNum });
  }

  connect(): void {
    this.intentionalDisconnect = false;
    this.reconnectAttempts = 0;
    this.doConnect();
  }

  async acceptSocket(socket: Socket): Promise<void> {
    if (this.status !== 'disconnected') {
      socket.destroy();
      return;
    }
    this.parser.reset();
    const stored = await this.store.load();
    this.outSeqNum = stored.outSeqNum;
    this.inSeqNum = stored.inSeqNum;
    this.status = 'connecting';
    this.emit('status', this.status);
    this.attachSocket(socket);
  }

  async disconnect(): Promise<void> {
    this.intentionalDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.status === 'disconnected') return;

    if (this.status === 'active') {
      await new Promise<void>((resolve) => {
        this.logoutResolve = resolve;
        this.sendLogout();
        this.status = 'logout_sent';
        this.emit('status', this.status);
        // Fallback: force close after 2s if no Logout response
        setTimeout(() => resolve(), 2000);
      });
    }

    this.socket?.destroy();
    this.socket = null;
  }

  // ── Private: connection lifecycle ─────────────────────────────────────────

  private doConnect(): void {
    if (this.status !== 'disconnected') return;
    this.status = 'connecting';
    this.emit('status', this.status);

    const host = this.config.host ?? '127.0.0.1';
    const { port } = this.config;

    if (this.config.tls) {
      const socket = tlsConnect({ host, port, ...tlsConfigToConnectOptions(this.config.tls) });
      socket.on('secureConnect', () => { void this.onConnected(); });
      this.attachSocket(socket);
    } else {
      const socket = createConnection({ host, port });
      socket.on('connect', () => { void this.onConnected(); });
      this.attachSocket(socket);
    }
  }

  private attachSocket(socket: Socket): void {
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => this.parser.feed(chunk, (raw) => this.onRawMessage(raw)));
    socket.on('close', () => this.onDisconnected());
    socket.on('error', (err) => {
      this.emit('error', err);
      this.onDisconnected();
    });
  }

  private async onConnected(): Promise<void> {
    this.parser.reset();
    const stored = await this.store.load();
    this.outSeqNum = stored.outSeqNum;
    this.inSeqNum = stored.inSeqNum;
    this.sendLogon();
    this.status = 'logon_sent';
    this.emit('status', this.status);
  }

  private onDisconnected(): void {
    this.stopHeartbeat();
    this.parser.reset();
    this.socket = null;
    this.status = 'disconnected';
    this.emit('status', this.status);

    if (!this.intentionalDisconnect && this.config.mode === 'client' && this.config.reconnect) {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    const cfg = this.config.reconnect!;
    const maxAttempts = cfg.maxAttempts ?? 0;

    if (maxAttempts > 0 && this.reconnectAttempts >= maxAttempts) {
      this.emit('reconnect_exhausted');
      return;
    }

    const baseDelay = cfg.delayMs ?? 1000;
    const factor = cfg.backoffFactor ?? 2;
    const maxDelay = cfg.maxDelayMs ?? 30000;
    const delayMs = Math.min(baseDelay * Math.pow(factor, this.reconnectAttempts), maxDelay);

    this.reconnectAttempts++;
    this.emit('reconnect_scheduled', { attempt: this.reconnectAttempts, delayMs });

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.doConnect();
    }, delayMs);
  }

  private onRawMessage(raw: string): void {
    const now = new Date();
    this.logger.log('IN', raw, now);
    this.onRawFIXMessage?.('IN', raw, now);

    let msg: Message;
    try {
      msg = Message.parse(raw, {
        direction: 'IN',
        sessionId: this.id,
        timestamp: now,
        dictionary: this.dict,
      });
    } catch {
      this.emit('error', new Error(`Failed to parse inbound message: ${raw.slice(0, 80)}`));
      return;
    }

    const receivedSeqNum = Number(msg.get(34) ?? 0);
    const msgType = msg.get(35) ?? '';

    // Only enforce sequence number ordering once the session is active
    if (this.status === 'active' && msgType !== 'A') {
      if (receivedSeqNum < this.inSeqNum) {
        // Duplicate or replayed — send Logout
        this.sendLogout();
        this.socket?.destroy();
        return;
      }

      if (receivedSeqNum > this.inSeqNum) {
        // Gap detected — apply configured policy
        const policy: SeqMismatchPolicy = this.config.seqMismatch ?? 'resend';
        this.handleSeqMismatch(receivedSeqNum, policy);
        if (policy !== 'reset') return; // don't process this message further
      }
    }

    this.inSeqNum = receivedSeqNum + 1;
    void this.store.save({ outSeqNum: this.outSeqNum, inSeqNum: this.inSeqNum });

    if (SESSION_MSG_TYPES.has(msgType)) {
      this.handleSessionMessage(msgType, msg);
    } else {
      this.onApplicationMessage?.(msg);
    }
  }

  private handleSeqMismatch(receivedSeqNum: number, policy: SeqMismatchPolicy): void {
    this.emit('seq_mismatch', { expected: this.inSeqNum, received: receivedSeqNum, policy });

    switch (policy) {
      case 'reject':
        this.sendLogout();
        this.socket?.destroy();
        break;
      case 'resend':
        // Request retransmission from expected seq num up to received
        this.send(new Map<number, string>([
          [35, '2'],         // ResendRequest
          [7, String(this.inSeqNum)],  // BeginSeqNo
          [16, '0'],         // EndSeqNo (0 = up to current)
        ]));
        break;
      case 'reset':
        // Silently accept the gap and continue from received seq num
        this.inSeqNum = receivedSeqNum;
        break;
    }
  }

  // ── Private: session-layer message handling ────────────────────────────────

  private handleSessionMessage(msgType: string, msg: Message): void {
    switch (msgType) {
      case 'A': // Logon
        if (this.status === 'logon_sent') {
          // Client mode: received Logon response from server
          this.reconnectAttempts = 0; // successful connect resets counter
          this.status = 'active';
          this.emit('status', this.status);
          this.startHeartbeat();
        } else if (this.status === 'connecting') {
          // Server mode: received Logon from client — respond and go active
          this.sendLogon();
          this.status = 'active';
          this.emit('status', this.status);
          this.startHeartbeat();
        }
        break;
      case '0': // Heartbeat — nothing to do
        break;
      case '1': // TestRequest — respond with Heartbeat containing TestReqID
        this.send(
          new Map<number, string>([
            [35, '0'],
            [112, msg.get(112) ?? ''],
          ]),
        );
        break;
      case '2': // ResendRequest — acknowledge (SequenceReset gap-fill)
        // Send a SequenceReset gap-fill covering the requested range
        this.send(new Map<number, string>([
          [35, '4'],
          [123, 'Y'],                         // GapFillFlag
          [36, String(this.outSeqNum)],        // NewSeqNo
        ]));
        break;
      case '5': // Logout
        if (this.status === 'logout_sent') {
          // We sent Logout first; counterparty confirmed
          this.logoutResolve?.();
          this.logoutResolve = null;
        } else {
          // Counterparty-initiated logout — echo back
          this.send(new Map<number, string>([[35, '5']]));
          this.socket?.destroy();
        }
        break;
    }
  }

  // ── Private: sending messages ──────────────────────────────────────────────

  private send(fields: Map<number, string>): void {
    const sessionFields = new Map<number, string>([
      [49, this.config.senderCompId],
      [56, this.config.targetCompId],
      [34, String(this.outSeqNum++)],
      [52, fixTimestamp()],
      ...fields,
    ]);

    const raw = serialize(this.config.beginString, sessionFields);
    const now = new Date();
    this.logger.log('OUT', raw, now);
    this.onRawFIXMessage?.('OUT', raw, now);
    this.socket?.write(raw);
    void this.store.save({ outSeqNum: this.outSeqNum, inSeqNum: this.inSeqNum });
  }

  private sendLogon(): void {
    this.send(
      new Map<number, string>([
        [35, 'A'],
        [98, '0'], // EncryptMethod = None
        [108, String(this.config.heartbeatIntervalSecs)],
      ]),
    );
  }

  private sendLogout(): void {
    this.send(new Map<number, string>([[35, '5']]));
  }

  // ── Private: heartbeat timer ───────────────────────────────────────────────

  private startHeartbeat(): void {
    this.heartbeatTimer = setInterval(() => {
      if (this.status === 'active') {
        this.send(new Map<number, string>([[35, '0']]));
      }
    }, this.config.heartbeatIntervalSecs * 1000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
}
