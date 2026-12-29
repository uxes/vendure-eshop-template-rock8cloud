const WEIGHTS = [6, 3, 7, 9, 10, 5, 8, 4, 2, 1];
const mod11 = (digits: string) => [...digits.padStart(10, '0')].reduce((n, d, i) => n + Number(d) * WEIGHTS[i], 0) % 11 === 0;
const mod97 = (s: string) => [...s].reduce((n, c) => { for (const d of /\d/.test(c) ? c : String(c.charCodeAt(0) - 55)) n = (n * 10 + Number(d)) % 97; return n; }, 0);

/** Turns "123456-1234567890/0800" or an IBAN into a verified IBAN. A typo fails the checksums and returns undefined. */
export function toIban(input: string): string | undefined {
  const s = input.replace(/\s+/g, '').toUpperCase();
  if (/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return mod97(s.slice(4) + s.slice(0, 4)) === 1 ? s : undefined;
  const m = /^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/.exec(s);
  if (!m || !mod11(m[1] ?? '0') || !mod11(m[2]) || Number(m[2]) === 0) return undefined;
  const bban = m[3] + (m[1] ?? '').padStart(6, '0') + m[2].padStart(10, '0');
  return `CZ${String(98 - mod97(bban + 'CZ00')).padStart(2, '0')}${bban}`;
}
