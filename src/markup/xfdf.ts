// XFDF (ISO 19444-1) for the common annotation types, as Acrobat reads and writes it.
// Pure string code with a tiny XML reader, so it runs in the page, a worker or Bun.
import type { XAnnot } from "../engine/markup";

const ELEMENT: Record<string, string> = {
  Text: "text",
  FreeText: "freetext",
  Line: "line",
  Square: "square",
  Circle: "circle",
  Highlight: "highlight",
  Underline: "underline",
  Squiggly: "squiggly",
  StrikeOut: "strikeout",
  Ink: "ink",
  Stamp: "stamp",
};
const TYPE = Object.fromEntries(Object.entries(ELEMENT).map(([k, v]) => [v, k]));

const FLAGS = ["invisible", "hidden", "print", "nozoom", "norotate", "noview", "readonly", "locked", "togglenoview"];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (v: number) => String(Math.round(v * 1e4) / 1e4);
const hex = (c: number[]) =>
  "#" +
  (c.length === 1 ? [c[0], c[0], c[0]] : c.length === 4 ? [0, 1, 2].map((k) => (1 - c[k]) * (1 - c[3])) : c)
    .map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
const flagNames = (f: number) => FLAGS.filter((_, k) => f & (1 << k)).join(",");

export function toXFDF(list: XAnnot[], fileName = ""): string {
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">', "<annots>"];
  for (const a of list) {
    const el = ELEMENT[a.type];
    if (!el) continue;
    const attrs: [string, string | undefined][] = [
      ["page", String(a.page)],
      ["rect", a.rect.map(num).join(",")],
      ["name", a.name],
      ["color", a.color?.length ? hex(a.color) : undefined],
      ["interior-color", a.interior?.length ? hex(a.interior) : undefined],
      ["opacity", a.opacity === undefined ? undefined : num(a.opacity)],
      ["width", a.width === undefined ? undefined : num(a.width)],
      ["title", a.title],
      ["subject", a.subject],
      ["date", a.modified],
      ["creationdate", a.created],
      ["flags", a.flags ? flagNames(a.flags) : undefined],
      ["inreplyto", a.irt],
      ["replyType", a.irt ? (a.replyType === "Group" ? "group" : "reply") : undefined],
      ["state", a.state],
      ["statemodel", a.stateModel],
      ["icon", a.icon],
      ["coords", a.quads?.map(num).join(",")],
      ["start", a.line ? `${num(a.line[0])},${num(a.line[1])}` : undefined],
      ["end", a.line ? `${num(a.line[2])},${num(a.line[3])}` : undefined],
      ["head", a.head],
      ["tail", a.tail],
      ["justification", a.justification === undefined ? undefined : ["left", "centered", "right"][a.justification]],
      ["intent", a.intent],
    ];
    const head = `<${el} ${attrs
      .filter(([, v]) => v !== undefined && v !== "")
      .map(([k, v]) => `${k}="${esc(v!)}"`)
      .join(" ")}`;
    const body: string[] = [];
    if (a.contents) body.push(`<contents>${esc(a.contents)}</contents>`);
    if (a.da) body.push(`<defaultappearance>${esc(a.da)}</defaultappearance>`);
    if (a.ink?.length) body.push(`<inklist>${a.ink.map((s) => `<gesture>${pairs(s)}</gesture>`).join("")}</inklist>`);
    out.push(body.length ? `${head}>${body.join("")}</${el}>` : `${head}/>`);
  }
  out.push("</annots>");
  if (fileName) out.push(`<f href="${esc(fileName)}"/>`);
  out.push("</xfdf>", "");
  return out.join("\n");
}

const pairs = (s: number[]) => {
  const p: string[] = [];
  for (let k = 0; k + 1 < s.length; k += 2) p.push(`${num(s[k])},${num(s[k + 1])}`);
  return p.join(";");
};

// ---------- reading ----------

interface Node {
  name: string; // local name, lower case
  attrs: Record<string, string>;
  children: Node[];
  text: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e] ?? m),
  );
const local = (n: string) => n.slice(n.indexOf(":") + 1).toLowerCase();

// Enough XML for XFDF: elements, attributes, text, CDATA; comments and PIs skipped.
export function parseXML(xml: string): Node {
  const root: Node = { name: "#root", attrs: {}, children: [], text: "" };
  const stack = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(xml)); ) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) {
      if (stack.length > 1) stack.pop();
    } else if (m[3]) {
      const attrs: Record<string, string> = {};
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[local(a[1])] = decode(a[3] ?? a[4] ?? "");
      const node: Node = { name: local(m[3]), attrs, children: [], text: "" };
      top.children.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6]) top.text += decode(m[6]);
  }
  return root;
}

const nums = (s: string | undefined) => (s ? s.split(/[\s,;]+/).filter(Boolean).map(Number) : undefined);
const rgb = (s: string | undefined) => {
  const m = s?.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return undefined;
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => c / 255);
};
const text = (n: Node): string => n.text + n.children.map(text).join("");

export function fromXFDF(xml: string): XAnnot[] {
  const root = parseXML(xml);
  const find = (n: Node, name: string): Node | undefined => (n.name === name ? n : n.children.map((c) => find(c, name)).find(Boolean));
  const xfdf = find(root, "xfdf");
  if (!xfdf) throw new Error("Not an XFDF file");
  const annots = find(xfdf, "annots");
  const out: XAnnot[] = [];
  for (const n of annots?.children ?? []) {
    const type = TYPE[n.name];
    if (!type) continue;
    const at = n.attrs;
    const child = (name: string) => n.children.find((c) => c.name === name);
    const contents = child("contents") ?? child("contents-richtext");
    const start = nums(at.start);
    const end = nums(at.end);
    const flags = at.flags ? at.flags.split(",").reduce((f, s) => f | (FLAGS.indexOf(s.trim().toLowerCase()) >= 0 ? 1 << FLAGS.indexOf(s.trim().toLowerCase()) : 0), 0) : undefined;
    out.push({
      type,
      page: Number(at.page ?? 0),
      name: at.name ?? "",
      rect: nums(at.rect) ?? [0, 0, 0, 0],
      color: rgb(at.color),
      interior: rgb(at["interior-color"]),
      opacity: at.opacity === undefined ? undefined : Number(at.opacity),
      width: at.width === undefined ? undefined : Number(at.width),
      title: at.title,
      subject: at.subject,
      contents: contents ? text(contents).replace(/\r\n?/g, "\n") : undefined,
      created: at.creationdate,
      modified: at.date,
      flags,
      irt: at.inreplyto,
      replyType: at.inreplyto ? (at.replytype === "group" ? "Group" : "R") : undefined,
      state: at.state,
      stateModel: at.statemodel,
      icon: at.icon,
      quads: nums(at.coords),
      ink: child("inklist")?.children.filter((g) => g.name === "gesture").map((g) => nums(text(g)) ?? []),
      line: start && end ? [...start, ...end] : undefined,
      head: at.head,
      tail: at.tail,
      da: child("defaultappearance") ? text(child("defaultappearance")!) : undefined,
      justification: at.justification ? Math.max(0, ["left", "centered", "right"].indexOf(at.justification)) : undefined,
      intent: at.intent,
    });
  }
  return out;
}
