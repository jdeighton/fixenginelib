import { ParseError } from './errors.js';
import { computeChecksum } from './checksum.js';
import type { ValidationIssue } from '../validation/ValidationError.js';
import type { GroupDef } from '../dictionary/parseXml.js';

export const SOH = '\x01';

export interface IDataDictionary {
  getFieldName(tag: number): string | undefined;
  getGroupDef?(noXTag: number, msgType?: string): GroupDef | undefined;
}

export class Message {
  private readonly _tags: Map<number, string>;
  private readonly _groups: Map<number, Record<number, string>[]>;
  readonly raw: string;
  readonly timestamp: Date;
  readonly direction: 'IN' | 'OUT';
  readonly sessionId: string;
  readonly validationErrors: ValidationIssue[];
  private readonly _dict?: IDataDictionary;

  private constructor(
    tags: Map<number, string>,
    groups: Map<number, Record<number, string>[]>,
    raw: string,
    timestamp: Date,
    direction: 'IN' | 'OUT',
    sessionId: string,
    dict?: IDataDictionary,
    validationErrors: ValidationIssue[] = [],
  ) {
    this._tags = tags;
    this._groups = groups;
    this.raw = raw;
    this.timestamp = timestamp;
    this.direction = direction;
    this.sessionId = sessionId;
    this._dict = dict;
    this.validationErrors = validationErrors;
  }

  get(tag: number): string | undefined {
    return this._tags.get(tag);
  }

  /** Returns the human-readable field name for the tag, or the tag number as a string if no dictionary is available. */
  getDecoded(tag: number): string {
    return this._dict?.getFieldName(tag) ?? String(tag);
  }

  /** Returns a new Message with the given validation errors attached. */
  withValidationErrors(errors: ValidationIssue[]): Message {
    return new Message(
      this._tags,
      this._groups,
      this.raw,
      this.timestamp,
      this.direction,
      this.sessionId,
      this._dict,
      errors,
    );
  }

  /** Exposes the internal tag map for use by the validation layer. */
  tags(): ReadonlyMap<number, string> {
    return this._tags;
  }

  groups(): ReadonlyMap<number, Record<number, string>[]> {
    return this._groups;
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

    const rawFields = raw.split(SOH).filter(Boolean);
    const tags = new Map<number, string>();
    const groups = new Map<number, Record<number, string>[]>();
    const dict = opts.dictionary;

    // Pre-scan for MsgType (tag 35) so group resolution is message-type-aware
    let msgType: string | undefined;
    for (const field of rawFields) {
      const eqIdx = field.indexOf('=');
      if (eqIdx !== -1 && Number(field.slice(0, eqIdx)) === 35) {
        msgType = field.slice(eqIdx + 1);
        break;
      }
    }

    let i = 0;
    while (i < rawFields.length) {
      const field = rawFields[i];
      const eqIdx = field.indexOf('=');
      if (eqIdx === -1) throw new ParseError(`Invalid field (no '='): "${field}"`);
      const tagStr = field.slice(0, eqIdx);
      const tagNum = Number(tagStr);
      if (!Number.isInteger(tagNum) || tagNum <= 0)
        throw new ParseError(`Invalid tag number: "${tagStr}"`);
      const value = field.slice(eqIdx + 1);

      const groupDef = dict?.getGroupDef?.(tagNum, msgType);
      if (groupDef) {
        tags.set(tagNum, value);
        const count = Number(value);
        const instances: Record<number, string>[] = [];
        i++;
        while (i < rawFields.length) {
          const gField = rawFields[i];
          const gEq = gField.indexOf('=');
          if (gEq === -1) break;
          const gTag = Number(gField.slice(0, gEq));
          const gVal = gField.slice(gEq + 1);
          if (gTag === groupDef.delimiterTag) {
            if (instances.length >= count) break;
            instances.push({});
          }
          if (groupDef.memberTags.has(gTag)) {
            if (instances.length > 0) instances[instances.length - 1][gTag] = gVal;
            i++;
          } else {
            break;
          }
        }
        groups.set(tagNum, instances);
      } else {
        tags.set(tagNum, value);
        i++;
      }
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
      groups,
      raw,
      opts.timestamp ?? new Date(),
      opts.direction,
      opts.sessionId,
      opts.dictionary,
    );
  }
}
