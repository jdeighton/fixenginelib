import { ParseError } from './errors.js';
import { computeChecksum } from './checksum.js';

export const SOH = '\x01';

export interface IDataDictionary {
  getFieldName(tag: number): string | undefined;
}

export class Message {
  private readonly _tags: Map<number, string>;
  readonly raw: string;
  readonly timestamp: Date;
  readonly direction: 'IN' | 'OUT';
  readonly sessionId: string;
  private readonly _dict?: IDataDictionary;

  private constructor(
    tags: Map<number, string>,
    raw: string,
    timestamp: Date,
    direction: 'IN' | 'OUT',
    sessionId: string,
    dict?: IDataDictionary,
  ) {
    this._tags = tags;
    this.raw = raw;
    this.timestamp = timestamp;
    this.direction = direction;
    this.sessionId = sessionId;
    this._dict = dict;
  }

  get(tag: number): string | undefined {
    return this._tags.get(tag);
  }

  /** Returns the human-readable field name for the tag, or the tag number as a string if no dictionary is available. */
  getDecoded(tag: number): string {
    return this._dict?.getFieldName(tag) ?? String(tag);
  }

  static parse(
    raw: string,
    opts: {
      direction: 'IN' | 'OUT';
      sessionId: string;
      timestamp?: Date;
      dictionary?: IDataDictionary;
    },
  ): Message {
    if (!raw) throw new ParseError('Empty message');

    const fields = raw.split(SOH).filter(Boolean);
    const tags = new Map<number, string>();

    for (const field of fields) {
      const eqIdx = field.indexOf('=');
      if (eqIdx === -1) throw new ParseError(`Invalid field (no '='): "${field}"`);
      const tagStr = field.slice(0, eqIdx);
      const tagNum = Number(tagStr);
      if (!Number.isInteger(tagNum) || tagNum <= 0)
        throw new ParseError(`Invalid tag number: "${tagStr}"`);
      tags.set(tagNum, field.slice(eqIdx + 1));
    }

    if (!tags.has(8)) throw new ParseError('Missing BeginString (tag 8)');
    if (!tags.has(9)) throw new ParseError('Missing BodyLength (tag 9)');
    if (!tags.has(10)) throw new ParseError('Missing CheckSum (tag 10)');

    const checksumSep = raw.lastIndexOf(`${SOH}10=`);
    if (checksumSep === -1) throw new ParseError('CheckSum field delimiter not found');

    const beforeChecksum = raw.slice(0, checksumSep + 1);
    const expected = computeChecksum(beforeChecksum);
    const actual = tags.get(10)!;
    if (actual !== expected) {
      throw new ParseError(`Checksum mismatch: expected ${expected}, got ${actual}`);
    }

    return new Message(
      tags,
      raw,
      opts.timestamp ?? new Date(),
      opts.direction,
      opts.sessionId,
      opts.dictionary,
    );
  }
}
