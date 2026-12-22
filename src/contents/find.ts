// Reads the shown document's text a few pages at a time, so the worker can answer render
// requests in between, then works out its contents. Resolves null if the document changed.
import type { FoundContents, LinkInfo, PageLines } from "../engine/types";
import { headings, isContentsPage, linkedContents, printedContents, resolveContents, type PageLink } from "./detect";

const STEP = 4;

export interface Source {
  textLines(from: number, count: number): Promise<PageLines[]>;
  links(page: number): Promise<LinkInfo[]>;
  labels: string[];
  live(): boolean; // false once another document shows or this one changed
}

export async function findContents(src: Source): Promise<FoundContents | null> {
  const pages: PageLines[] = [];
  while (pages.length < src.labels.length) {
    const next = await src.textLines(pages.length, STEP);
    if (!src.live() || !next.length) return null;
    pages.push(...next);
  }
  const scanned = pages.filter((p) => !p.lines.length).length > pages.length / 2;
  const linksOn = async (page: number): Promise<PageLink[]> =>
    (await src.links(page)).flatMap((l) => (l.page !== undefined && l.page >= 0 ? [{ page, rect: l.rect, to: l.page, toY: l.y || undefined }] : []));

  const rows = printedContents(pages);
  const links: PageLink[] = [];
  if (rows.length) {
    for (const page of new Set(rows.map((r) => r.page))) links.push(...(await linksOn(page)));
    const printed = resolveContents(rows, pages, links, src.labels);
    if (printed.length) return src.live() ? { nodes: printed, scanned } : null;
  }
  const start = pages.slice(0, 20).findIndex(isContentsPage);
  if (!rows.length && start >= 0) {
    for (let page = start; page < pages.length; page++) {
      const more = await linksOn(page);
      if (more.length < 5) break;
      links.push(...more);
    }
    const linked = linkedContents(pages, links);
    if (linked.length) return src.live() ? { nodes: linked, scanned } : null;
  }
  return src.live() ? { nodes: headings(pages), scanned } : null;
}
