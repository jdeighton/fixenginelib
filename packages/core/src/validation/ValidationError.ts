export type ValidationReason = 'missing_required' | 'invalid_type' | 'invalid_enum_value' | 'group_count_mismatch';

export interface ValidationIssue {
  tag: number;
  fieldName: string;
  reason: ValidationReason;
  value?: string;
}

/**
 * Thrown when outbound message validation fails.
 * Exposes the first issue's properties directly for convenient access,
 * and the full list via `.issues`.
 */
export class ValidationError extends Error {
  readonly issues: ValidationIssue[];
  readonly tag: number;
  readonly fieldName: string;
  readonly reason: ValidationReason;
  readonly value?: string;

  constructor(issues: ValidationIssue[]) {
    const first = issues[0];
    super(`FIX validation failed: ${issues.map((i) => `${i.fieldName} (${i.reason})`).join(', ')}`);
    this.name = 'ValidationError';
    this.issues = issues;
    this.tag = first.tag;
    this.fieldName = first.fieldName;
    this.reason = first.reason;
    this.value = first.value;
  }
}
