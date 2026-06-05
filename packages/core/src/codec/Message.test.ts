import { describe, it, expect } from 'vitest';
import { Message, ParseError, SOH } from './index.js';
import { serialize } from './serialize.js';
import { DataDictionary } from '../dictionary/index.js';

const OPTS = { direction: 'IN' as const, sessionId: 'SENDER-TARGET' };

function buildWire(fields: Map<number, string>): string {
  return serialize('FIX.4.2', fields);
}

describe('serialize — groups', () => {
  it('round-trips: serialize with groups then parse with dict recovers instances', () => {
    const dict44 = DataDictionary.forVersion('FIX.4.4');
    const fields = new Map([[35, 'W'], [268, '2']]);
    const outGroups = new Map<number, Record<number, string>[]>([
      [268, [{ 269: '0', 270: '100.5' }, { 269: '1', 270: '101.0' }]],
    ]);
    const wire = serialize('FIX.4.4', fields, outGroups);
    const msg = Message.parse(wire, { direction: 'OUT', sessionId: 'S', dictionary: dict44 });
    const instances = msg.groups().get(268);
    expect(instances?.length).toBe(2);
    expect(instances?.[0][269]).toBe('0');
    expect(instances?.[1][269]).toBe('1');
  });

  it('emits group instance fields in wire order after the NoX tag', () => {
    const fields = new Map([[35, 'W'], [268, '2']]);
    const groups = new Map<number, Record<number, string>[]>([
      [268, [{ 269: '0', 270: '100.5' }, { 269: '1', 270: '101.0' }]],
    ]);
    const wire = serialize('FIX.4.4', fields, groups);
    const idx268 = wire.indexOf('268=2');
    const idx269a = wire.indexOf('269=0');
    const idx269b = wire.indexOf('269=1');
    expect(idx268).toBeGreaterThan(-1);
    expect(idx269a).toBeGreaterThan(idx268);
    expect(idx269b).toBeGreaterThan(idx269a);
  });
});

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

// FIX44: NoMDEntries=268, MDEntryType=269, MDEntryPx=270, MDEntrySize=271
function buildMarketDataWire(): string {
  // 35=W  268=2  269=0  270=100.5  271=500  269=1  270=101.0  271=200
  const parts = [
    '8=FIX.4.4', '9=999', '35=W', '268=2',
    '269=0', '270=100.5', '271=500',
    '269=1', '270=101.0', '271=200',
    '10=000',
  ];
  const raw = parts.join(SOH) + SOH;
  // recompute checksum & bodylength via serialize round-trip isn't practical here;
  // build manually with correct values using the codec
  const fields = new Map<number, string>([
    [35, 'W'], [268, '2'],
    [269, '0'], [270, '100.5'], [271, '500'],
    [269, '1'], [270, '101.0'], [271, '200'],
  ]);
  // Map deduplicates — build raw directly instead
  const body = `35=W${SOH}268=2${SOH}269=0${SOH}270=100.5${SOH}271=500${SOH}269=1${SOH}270=101.0${SOH}271=200${SOH}`;
  const header = `8=FIX.4.4${SOH}9=${body.length}${SOH}`;
  const withoutChecksum = header + body;
  const sum = withoutChecksum.split('').reduce((a, c) => a + c.charCodeAt(0), 0) % 256;
  return `${withoutChecksum}10=${String(sum).padStart(3, '0')}${SOH}`;
}

// FIX44: NoMDEntries=268, MDUpdateAction=279, DeleteReason=285
function buildIncrementalRefreshWire(): string {
  // 35=X  268=1  279=0  285=0
  const body = `35=X${SOH}268=1${SOH}279=0${SOH}285=0${SOH}`;
  const header = `8=FIX.4.4${SOH}9=${body.length}${SOH}`;
  const withoutChecksum = header + body;
  const sum = withoutChecksum.split('').reduce((a, c) => a + c.charCodeAt(0), 0) % 256;
  return `${withoutChecksum}10=${String(sum).padStart(3, '0')}${SOH}`;
}

describe('Message.parse — groups', () => {
  const dict44 = DataDictionary.forVersion('FIX.4.4');

  it('returns an empty groups map when no dictionary is provided', () => {
    const wire = buildWire(new Map([[35, 'D'], [49, 'SENDER'], [56, 'TARGET']]));
    const msg = Message.parse(wire, OPTS);
    expect(msg.groups().size).toBe(0);
  });

  it('extracts two MDEntry group instances from a 35=W wire when dictionary provided', () => {
    const wire = buildMarketDataWire();
    const msg = Message.parse(wire, { direction: 'IN', sessionId: 'S', dictionary: dict44 });
    expect(msg.groups().get(268)?.length).toBe(2);
  });

  it('group member tags (269, 270, 271) are absent from scalar tags()', () => {
    const wire = buildMarketDataWire();
    const msg = Message.parse(wire, { direction: 'IN', sessionId: 'S', dictionary: dict44 });
    expect(msg.tags().has(269)).toBe(false);
    expect(msg.tags().has(270)).toBe(false);
    expect(msg.tags().has(271)).toBe(false);
  });

  it('NoMDEntries count tag (268) is still present in scalar tags()', () => {
    const wire = buildMarketDataWire();
    const msg = Message.parse(wire, { direction: 'IN', sessionId: 'S', dictionary: dict44 });
    expect(msg.get(268)).toBe('2');
  });

  it('35=W parse still produces instances with MDEntryType (269) as delimiter key (no regression)', () => {
    const wire = buildMarketDataWire();
    const msg = Message.parse(wire, { direction: 'IN', sessionId: 'S', dictionary: dict44 });
    const instances = msg.groups().get(268);
    expect(instances?.length).toBe(2);
    expect(instances?.[0][269]).toBeDefined();
    expect(instances?.[1][269]).toBeDefined();
  });

  it('35=X parse: group instance uses MDUpdateAction (279) as delimiter key', () => {
    const wire = buildIncrementalRefreshWire();
    const msg = Message.parse(wire, { direction: 'IN', sessionId: 'S', dictionary: dict44 });
    const instances = msg.groups().get(268);
    expect(instances?.length).toBe(1);
    expect(instances?.[0][279]).toBe('0');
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
