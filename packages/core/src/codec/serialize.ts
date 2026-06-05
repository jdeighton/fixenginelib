import { SOH } from './Message.js';
import { computeChecksum } from './checksum.js';

/**
 * Serialize a set of FIX fields to a valid wire string.
 * Tags 8, 9, and 10 are computed automatically — any supplied values are ignored.
 * Fields are written in Map insertion order, so pass them in the intended order.
 * If groups is provided, group instances are emitted immediately after their NoX tag.
 */
export function serialize(
  beginString: string,
  fields: Map<number, string>,
  groups?: Map<number, Record<number, string>[]>,
): string {
  const bodyParts: string[] = [];

  for (const [tag, value] of fields) {
    if (tag === 8 || tag === 9 || tag === 10) continue;
    bodyParts.push(`${tag}=${value}${SOH}`);
    if (groups?.has(tag)) {
      for (const instance of groups.get(tag)!) {
        for (const [memberTag, memberValue] of Object.entries(instance)) {
          bodyParts.push(`${memberTag}=${memberValue}${SOH}`);
        }
      }
    }
  }

  const body = bodyParts.join('');
  const header = `8=${beginString}${SOH}9=${body.length}${SOH}`;
  const withoutChecksum = header + body;
  const checksum = computeChecksum(withoutChecksum);

  return `${withoutChecksum}10=${checksum}${SOH}`;
}
