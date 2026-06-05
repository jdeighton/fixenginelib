import { describe, it, expect, beforeAll } from 'vitest';
import { DataDictionary } from '../dictionary/index.js';
import { Message, serialize } from '../codec/index.js';
import { collectIssues, validateOutbound, ValidationError } from './index.js';

let dict: DataDictionary;

beforeAll(() => {
  dict = DataDictionary.forVersion('FIX.4.2');
});

// Minimal valid NewOrderSingle (35=D) required fields per FIX 4.2:
// ClOrdID(11), HandlInst(21), Symbol(55), Side(54), TransactTime(60), OrdType(40)
function validNewOrderFields(): Map<number, string> {
  return new Map([
    [11, 'ORD001'],
    [21, '1'],
    [55, 'AAPL'],
    [54, '1'],
    [60, '20240115-10:23:41'],
    [40, '1'],
    [38, '100'],
  ]);
}

describe('collectIssues', () => {
  it('returns empty array for valid NewOrderSingle', () => {
    const issues = collectIssues(validNewOrderFields(), 'D', dict);
    expect(issues).toEqual([]);
  });

  it('flags missing required field', () => {
    const tags = validNewOrderFields();
    tags.delete(11); // remove ClOrdID (required)
    const issues = collectIssues(tags, 'D', dict);
    expect(issues.some((i) => i.tag === 11 && i.reason === 'missing_required')).toBe(true);
  });

  it('flags invalid enum value on tag 54 (Side)', () => {
    const tags = validNewOrderFields();
    tags.set(54, 'Z'); // Z is not a valid Side enum value
    const issues = collectIssues(tags, 'D', dict);
    expect(issues.some((i) => i.tag === 54 && i.reason === 'invalid_enum_value')).toBe(true);
  });

  it('flags invalid type for INT field', () => {
    const tags = validNewOrderFields();
    tags.set(34, 'not-a-number'); // MsgSeqNum must be SEQNUM (INT)
    const issues = collectIssues(tags, 'D', dict);
    expect(issues.some((i) => i.tag === 34 && i.reason === 'invalid_type')).toBe(true);
  });

  it('flags invalid BOOLEAN value', () => {
    const tags = validNewOrderFields();
    tags.set(114, 'X'); // LocateReqd is BOOLEAN — must be Y or N
    const issues = collectIssues(tags, 'D', dict);
    expect(issues.some((i) => i.tag === 114 && i.reason === 'invalid_type')).toBe(true);
  });
});

describe('validateOutbound', () => {
  it('does not throw for a valid message', () => {
    expect(() => validateOutbound(validNewOrderFields(), 'D', dict)).not.toThrow();
  });

  it('throws ValidationError when required field is missing', () => {
    const tags = validNewOrderFields();
    tags.delete(55); // remove Symbol
    expect(() => validateOutbound(tags, 'D', dict)).toThrow(ValidationError);
  });

  it('thrown ValidationError has reason: missing_required', () => {
    const tags = validNewOrderFields();
    tags.delete(55);
    try {
      validateOutbound(tags, 'D', dict);
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError);
      expect((e as ValidationError).reason).toBe('missing_required');
    }
  });

  it('throws ValidationError with reason: invalid_enum_value for tag 54 = "Z"', () => {
    const tags = validNewOrderFields();
    tags.set(54, 'Z');
    try {
      validateOutbound(tags, 'D', dict);
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError);
      expect((e as ValidationError).reason).toBe('invalid_enum_value');
    }
  });

  it('ValidationError.issues contains all problems', () => {
    const tags = validNewOrderFields();
    tags.delete(55); // missing Symbol
    tags.set(54, 'Z'); // bad Side
    try {
      validateOutbound(tags, 'D', dict);
      expect.fail('should have thrown');
    } catch (e) {
      expect((e as ValidationError).issues.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('collectIssues — group count', () => {
  it('emits group_count_mismatch when declared count differs from parsed instances', () => {
    const tags = new Map<number, string>([[35, 'W'], [268, '3']]);
    const groups = new Map<number, Record<number, string>[]>([
      [268, [{ 269: '0' }, { 269: '1' }]], // declared 3, got 2
    ]);
    const issues = collectIssues(tags, 'W', dict, groups);
    expect(issues.some((i) => i.tag === 268 && i.reason === 'group_count_mismatch')).toBe(true);
  });

  it('emits no group_count_mismatch when declared count matches parsed instances', () => {
    const tags = new Map<number, string>([[35, 'W'], [268, '2']]);
    const groups = new Map<number, Record<number, string>[]>([
      [268, [{ 269: '0' }, { 269: '1' }]],
    ]);
    const issues = collectIssues(tags, 'W', dict, groups);
    expect(issues.some((i) => i.reason === 'group_count_mismatch')).toBe(false);
  });
});

describe('Message.withValidationErrors (inbound path)', () => {
  it('delivers message with validationErrors populated but message still accessible', () => {
    const fields = new Map([[35, 'D'], [49, 'SENDER'], [56, 'TARGET']]);
    const wire = serialize('FIX.4.2', fields);
    const msg = Message.parse(wire, { direction: 'IN', sessionId: 'S' });

    const issues = collectIssues(msg.tags(), 'D', dict);
    const validated = msg.withValidationErrors(issues);

    expect(validated.validationErrors.length).toBeGreaterThan(0);
    expect(validated.get(35)).toBe('D'); // message still delivered intact
    expect(validated.raw).toBe(wire);
  });

  it('message without errors has empty validationErrors array', () => {
    const wire = serialize('FIX.4.2', new Map([[35, 'D']]));
    const msg = Message.parse(wire, { direction: 'IN', sessionId: 'S' });
    expect(msg.validationErrors).toEqual([]);
  });
});
