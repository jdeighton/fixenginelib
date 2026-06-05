import type { DataDictionary } from '../dictionary/DataDictionary.js';
import { ValidationError, type ValidationIssue } from './ValidationError.js';

const INT_RE = /^-?\d+$/;
const FLOAT_RE = /^-?\d+(\.\d+)?$/;

const TYPE_VALIDATORS: Record<string, (v: string) => boolean> = {
  INT: (v) => INT_RE.test(v),
  SEQNUM: (v) => INT_RE.test(v) && Number(v) > 0,
  NUMINGROUP: (v) => INT_RE.test(v) && Number(v) >= 0,
  LENGTH: (v) => INT_RE.test(v) && Number(v) >= 0,
  FLOAT: (v) => FLOAT_RE.test(v),
  PRICE: (v) => FLOAT_RE.test(v),
  PRICEOFFSET: (v) => FLOAT_RE.test(v),
  QTY: (v) => FLOAT_RE.test(v),
  AMT: (v) => FLOAT_RE.test(v),
  PERCENTAGE: (v) => FLOAT_RE.test(v),
  BOOLEAN: (v) => v === 'Y' || v === 'N',
  CHAR: (v) => v.length === 1,
};

/**
 * Validate a set of FIX tags against the dictionary for the given message type.
 * Returns a (possibly empty) array of validation issues.
 */
export function collectIssues(
  tags: ReadonlyMap<number, string>,
  msgType: string,
  dict: DataDictionary,
  groups?: ReadonlyMap<number, Record<number, string>[]>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // Required field check
  for (const tag of dict.getRequiredFields(msgType)) {
    if (!tags.has(tag)) {
      issues.push({
        tag,
        fieldName: dict.getFieldName(tag) ?? String(tag),
        reason: 'missing_required',
      });
    }
  }

  // Type and enum check for each present field
  for (const [tag, value] of tags) {
    const type = dict.getFieldType(tag);
    const name = dict.getFieldName(tag);
    if (!name) continue; // unknown tag, skip

    // Type validation
    const typeValidator = type ? TYPE_VALIDATORS[type] : undefined;
    if (typeValidator && !typeValidator(value)) {
      issues.push({ tag, fieldName: name, reason: 'invalid_type', value });
      continue; // skip enum check if type is wrong
    }

    // Enum validation
    const enumValues = dict.getEnumValues(tag);
    if (enumValues && !enumValues.includes(value)) {
      issues.push({ tag, fieldName: name, reason: 'invalid_enum_value', value });
    }
  }

  // Group count check
  if (groups) {
    for (const [noXTag, instances] of groups) {
      const declared = parseInt(tags.get(noXTag) ?? '', 10);
      if (!isNaN(declared) && declared !== instances.length) {
        issues.push({
          tag: noXTag,
          fieldName: dict.getFieldName(noXTag) ?? String(noXTag),
          reason: 'group_count_mismatch',
          value: String(declared),
        });
      }
    }
  }

  return issues;
}

/**
 * Validate an outbound message. Throws ValidationError if any issues are found.
 */
export function validateOutbound(
  tags: ReadonlyMap<number, string>,
  msgType: string,
  dict: DataDictionary,
  groups?: ReadonlyMap<number, Record<number, string>[]>,
): void {
  const issues = collectIssues(tags, msgType, dict, groups);
  if (issues.length > 0) throw new ValidationError(issues);
}
