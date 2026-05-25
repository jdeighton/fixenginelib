export function computeChecksum(str: string): string {
  let sum = 0;
  for (let i = 0; i < str.length; i++) {
    sum = (sum + str.charCodeAt(i)) & 0xff;
  }
  return String(sum).padStart(3, '0');
}
