// "D:20240131094500+05'30'" → epoch ms
export function parsePdfDate(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const m = /^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Z+-])?(\d{2})?'?(\d{2})?/.exec(s);
  if (!m) return undefined;
  const [, y, mo = "01", d = "01", h = "00", mi = "00", sec = "00", tz, th = "00", tm = "00"] = m;
  let t = Date.UTC(+y, +mo - 1, +d, +h, +mi, +sec);
  if (tz === "+" || tz === "-") t -= (tz === "+" ? 1 : -1) * (+th * 60 + +tm) * 60000;
  return t;
}
