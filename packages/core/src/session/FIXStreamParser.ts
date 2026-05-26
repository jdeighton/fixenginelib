/**
 * Accumulates raw bytes from a TCP stream and emits complete FIX messages.
 * A FIX message ends with the CheckSum field: SOH + "10=" + 3 digits + SOH.
 */
export class FIXStreamParser {
  private buffer = '';

  feed(chunk: string, onMessage: (raw: string) => void): void {
    this.buffer += chunk;

    let start = 0;

    while (true) {
      const sepIdx = this.buffer.indexOf('\x0110=', start);
      if (sepIdx === -1) break;

      const valueStart = sepIdx + 4; // skip \x01, '1', '0', '='
      const valueEnd = valueStart + 3;

      if (valueEnd >= this.buffer.length) break; // checksum value incomplete
      if (this.buffer[valueEnd] !== '\x01') {
        // Not a 3-digit checksum followed by SOH — keep searching
        start = sepIdx + 1;
        continue;
      }

      const value = this.buffer.slice(valueStart, valueEnd);
      if (!/^\d{3}$/.test(value)) {
        start = sepIdx + 1;
        continue;
      }

      const end = valueEnd + 1;
      onMessage(this.buffer.slice(0, end));
      this.buffer = this.buffer.slice(end);
      start = 0;
    }
  }

  reset(): void {
    this.buffer = '';
  }
}
