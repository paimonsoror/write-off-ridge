/** 12345 -> "12,345". Cheaper than Intl for per-frame use. */
export function group(value: number): string {
  const digits = String(Math.abs(Math.trunc(value)));
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ',';
    out += digits[i];
  }
  return value <= -1 ? `-${out}` : out;
}

/** Rounds down, so a car stopped just short of the line never reads as having reached it. */
export function metres(value: number): string {
  return `${group(Math.floor(Math.max(0, value)))} m`;
}

/** Jumps are judged to the nearest metre, so they are shown that way too. */
export function jumpLength(value: number): string {
  return `${group(Math.round(Math.max(0, value)))} m`;
}

/** 102.34 -> "1:42.3" */
export function lapTime(seconds: number): string {
  const tenths = Math.floor(Math.max(0, seconds) * 10 + 1e-6);
  const minutes = Math.floor(tenths / 600);
  const rest = tenths - minutes * 600;
  return `${minutes}:${String(Math.floor(rest / 10)).padStart(2, '0')}.${rest % 10}`;
}
