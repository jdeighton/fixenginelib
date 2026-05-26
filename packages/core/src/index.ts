export { Message, serialize, ParseError, SOH, type IDataDictionary } from './codec/index.js';
export { DataDictionary } from './dictionary/index.js';
export {
  ValidationError,
  collectIssues,
  validateOutbound,
  type ValidationIssue,
  type ValidationReason,
} from './validation/index.js';

export const ENGINE_VERSION = '0.0.0';
