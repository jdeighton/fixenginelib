import { describe, it, expect } from 'vitest';
import { DataDictionary } from './index.js';

describe('DataDictionary.forVersion("FIX.4.2")', () => {
  const dict = DataDictionary.forVersion('FIX.4.2');

  it('loads without error', () => {
    expect(dict).toBeInstanceOf(DataDictionary);
  });

  it('resolves tag 35 to MsgType', () => {
    expect(dict.getFieldName(35)).toBe('MsgType');
  });

  it('resolves tag 8 to BeginString', () => {
    expect(dict.getFieldName(8)).toBe('BeginString');
  });

  it('resolves tag 49 to SenderCompID', () => {
    expect(dict.getFieldName(49)).toBe('SenderCompID');
  });

  it('resolves tag 54 type', () => {
    expect(dict.getFieldType(54)).toBeTruthy();
  });

  it('resolves tag 54 enum value "1" to Buy', () => {
    expect(dict.getEnumDescription(54, '1')).toBe('BUY');
  });

  it('resolves message name for msgType "D"', () => {
    expect(dict.getMessageName('D')).toBe('NewOrderSingle');
  });

  it('resolves message name for msgType "8"', () => {
    expect(dict.getMessageName('8')).toBe('ExecutionReport');
  });

  it('returns required fields for NewOrderSingle (35=D)', () => {
    const required = dict.getRequiredFields('D');
    expect(required.length).toBeGreaterThan(0);
    expect(required).toContain(11); // ClOrdID
    expect(required).toContain(54); // Side
    expect(required).toContain(55); // Symbol
  });

  it('returns undefined for unknown tag', () => {
    expect(dict.getFieldName(99999)).toBeUndefined();
  });

  it('returns undefined for unknown enum value', () => {
    expect(dict.getEnumDescription(54, 'Z')).toBeUndefined();
  });

  it('returns empty array for unknown msgType', () => {
    expect(dict.getRequiredFields('UNKNOWN')).toEqual([]);
  });
});

describe('DataDictionary.forVersion("FIX.4.4")', () => {
  const dict = DataDictionary.forVersion('FIX.4.4');

  it('loads without error', () => {
    expect(dict).toBeInstanceOf(DataDictionary);
  });

  it('resolves tag 35 to MsgType', () => {
    expect(dict.getFieldName(35)).toBe('MsgType');
  });

  it('getGroupDef(268) returns NoMDEntries group with MDEntryType (269) as delimiter', () => {
    const def = dict.getGroupDef(268);
    expect(def).toBeDefined();
    expect(def!.delimiterTag).toBe(269);
    expect(def!.memberTags.has(269)).toBe(true);
  });

  it('getGroupDef returns undefined for unknown tag', () => {
    expect(dict.getGroupDef(99999)).toBeUndefined();
  });

  it('getGroupDef(268, "X") returns MDUpdateAction (279) as delimiter for MarketDataIncrementalRefresh', () => {
    const def = dict.getGroupDef(268, 'X');
    expect(def?.delimiterTag).toBe(279);
  });

  it('getGroupDef(268, "W") returns MDEntryType (269) as delimiter for MarketDataSnapshotFullRefresh', () => {
    expect(dict.getGroupDef(268, 'W')?.delimiterTag).toBe(269);
  });

  it('getGroupDef(268) with no msgType falls back and returns a definition', () => {
    expect(dict.getGroupDef(268)).toBeDefined();
  });

  it('getGroupDef(268, "UNKNOWN") falls back to flat definition rather than returning undefined', () => {
    expect(dict.getGroupDef(268, 'UNKNOWN')).toBeDefined();
  });
});

describe('DataDictionary.fromFile', () => {
  it('loads a custom XML file from a path', async () => {
    const { fileURLToPath } = await import('node:url');
    const { join, dirname } = await import('node:path');
    const __dirname = dirname(fileURLToPath(import.meta.url));
    const path = join(__dirname, 'specs', 'FIX42.xml');

    const dict = await DataDictionary.fromFile(path);
    expect(dict.getFieldName(35)).toBe('MsgType');
  });
});
