const cache = new Map<number, Intl.NumberFormat>();

export function num(v: number | undefined, digits = 0): string {
  if (v === undefined || Number.isNaN(v)) return "—";
  let f = cache.get(digits);
  if (!f) {
    f = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    cache.set(digits, f);
  }
  return f.format(v);
}

export function signed(v: number | undefined, digits = 2): string {
  if (v === undefined) return "—";
  return (v > 0 ? "+" : "") + num(v, digits);
}

export function hhmm(secondsSinceMidnight: number): string {
  const h = Math.floor(secondsSinceMidnight / 3600) % 24;
  const m = Math.floor(secondsSinceMidnight / 60) % 60;
  const s = Math.floor(secondsSinceMidnight % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
