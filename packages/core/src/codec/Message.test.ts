import { describe, it, expect } from 'vitest';
import { Message, ParseError, SOH } from './index.js';
import { serialize } from './serialize.js';

const OPTS = { direction: 'IN' as const, sessionId: 'SENDER-TARGET' };

function buildWire(fields: Map<number, string>): string {
  return serialize('FIX.4.2', fields);
}

describe('serialize', () => {
  it('produces a string starting with BeginString', () => {
    const wire = buildWire(new Map([[35, 'D']]));
    expect(wire.startsWith('8=FIX.4.2' + SOH)).toBe(true);
  });

  it('ends with CheckSum field terminated by SOH', () => {
    const wire = buildWire(new Map([[35, 'D']]));
    expect(wire).toMatch(/10=\d{3}\x01$/);
  });

  it('computes BodyLength equal to byte count of body', () => {
    const wire = buildWire(new Map([[35, 'D'], [49, 'SENDER'], [56, 'TARGET']]));
    const bodyLengthMatch = wire.match(/9=(\d+)\x01/);
    expect(bodyLengthMatch).not.toBeNull();
    const statedLength = Number(bodyLengthMatch![1]);

    const afterBodyLength = wire.slice(wire.indexOf('\x019=') + wire.match(/\x019=\d+\x01/)![0].length);
    const body = afterBodyLength.slice(0, afterBodyLength.lastIndexOf('\x0110=') + 1);
    expect(body.length).toBe(statedLength);
  });

  it('ignores any supplied tag 8, 9, or 10 values and computes them correctly', () => {
    const fields = new Map<number, string>([
      [8, 'IGNORED'],
      [9, '999'],
      [35, 'D'],
      [10, '000'],
    ]);
    const wire = serialize('FIX.4.4', fields);
    expect(wire.startsWith('8=FIX.4.4' + SOH)).toBe(true);
    expect(wire).not.toContain('9=999');
    expect(wire).not.toContain('10=000');
  });
});

describe('Message.parse', () => {
  it('parses a round-tripped message correctly', () => {
    const wire = buildWire(new Map([[35, 'D'], [49, 'SENDER'], [56, 'TARGET'], [11, 'ORD001']]));
    const msg = Message.parse(wire, OPTS);
    expect(msg.get(8)).toBe('FIX.4.2');
    expect(msg.get(35)).toBe('D');
    expect(msg.get(49)).toBe('SENDER');
    expect(msg.get(56)).toBe('TARGET');
    expect(msg.get(11)).toBe('ORD001');
  });

  it('round-trips: msg.raw equals the original wire string', () => {
    const wire = buildWire(new Map([[35, 'A'], [49, 'A'], [56, 'B']]));
    const msg = Message.parse(wire, OPTS);
    expect(msg.raw).toBe(wire);
  });

  it('exposes direction and sessionId from opts', () => {
    const wire = buildWire(new Map([[35, 'D']]));
    const msg = Message.parse(wire, { direction: 'OUT', sessionId: 'my-session' });
    expect(msg.direction).toBe('OUT');
    expect(msg.sessionId).toBe('my-session');
  });

  it('throws ParseError for empty input', () => {
    expect(() => Message.parse('', OPTS)).toThrow(ParseError);
  });

  it('throws ParseError for missing BeginString', () => {
    const noBegin = `9=5${SOH}35=D${SOH}10=100${SOH}`;
    expect(() => Message.parse(noBegin, OPTS)).toThrow(ParseError);
  });

  it('throws ParseError for bad checksum', () => {
    const wire = buildWire(new Map([[35, 'D']]));
    const corrupted = wire.replace(/10=\d{3}/, '10=000');
    expect(() => Message.parse(corrupted, OPTS)).toThrow(ParseError);
  });

  it('throws ParseError for field with no equals sign', () => {
    const malformed = `8=FIX.4.2${SOH}BADFIELD${SOH}`;
    expect(() => Message.parse(malformed, OPTS)).toThrow(ParseError);
  });

  it('returns tag number as string from getDecoded when no dictionary is provided', () => {
    const wire = buildWire(new Map([[35, 'D']]));
    const msg = Message.parse(wire, OPTS);
    expect(msg.getDecoded(35)).toBe('35');
  });

  it('uses dictionary for getDecoded when provided', () => {
    const dict = { getFieldName: (tag: number) => (tag === 35 ? 'MsgType' : undefined) };
    const wire = buildWire(new Map([[35, 'D']]));
    const msg = Message.parse(wire, { ...OPTS, dictionary: dict });
    expect(msg.getDecoded(35)).toBe('MsgType');
    expect(msg.getDecoded(99)).toBe('99');
  });
});
