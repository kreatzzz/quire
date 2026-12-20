import type { Comment } from "../engine/markup";

export interface Thread {
  root: Comment;
  replies: Comment[]; // oldest first
  status: { state: string; author: string } | null; // latest review state, "None" clears it
}

const time = (c: Comment) => c.created ?? c.modified ?? 0;

// Groups replies (at any depth) under the comment they answer.
export function threads(list: Comment[]): Thread[] {
  const byObj = new Map(list.map((c) => [c.obj, c]));
  const rootOf = (c: Comment) => {
    let cur = c;
    for (let k = 0; k < 32 && cur.irt !== undefined; k++) {
      const up = byObj.get(cur.irt);
      if (!up) return null; // orphan: its parent was deleted
      cur = up;
    }
    return cur;
  };
  const out = new Map<number, Thread>();
  const statusAt = new Map<Thread, number>();
  for (const c of list) if (c.irt === undefined && !c.hidden) out.set(c.obj, { root: c, replies: [], status: null });
  for (const c of list) {
    if (c.irt === undefined) continue;
    const t = rootOf(c);
    const th = t && out.get(t.obj);
    if (!th) continue;
    if (!c.state) th.replies.push(c);
    else if (time(c) >= (statusAt.get(th) ?? -1)) {
      th.status = { state: c.state, author: c.author };
      statusAt.set(th, time(c));
    }
  }
  for (const th of out.values()) {
    th.replies.sort((a, b) => time(a) - time(b));
    if (th.status?.state === "None") th.status = null;
  }
  return [...out.values()];
}

export const KIND_NAMES: Record<string, string> = {
  Highlight: "Highlight",
  Underline: "Underline",
  StrikeOut: "Strike-out",
  Squiggly: "Squiggle",
  Text: "Note",
  Ink: "Drawing",
  FreeText: "Text box",
  Redact: "Redaction mark",
  Square: "Rectangle",
  Circle: "Ellipse",
  Line: "Line",
  Stamp: "Stamp",
};

export const STATES = ["Accepted", "Rejected", "Completed", "Cancelled"] as const;

export function ago(t: number | undefined) {
  if (!t) return "";
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}
