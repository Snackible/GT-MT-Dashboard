// Minimal read-only .xlsx reader (cell values only), so no spreadsheet library is needed.
import { inflateRawSync } from "node:zlib";

// An .xlsx is a zip: walk its central directory and return a reader for each entry.
function unzip(buf) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("Not an .xlsx file");
  const files = new Map();
  let p = buf.readUInt32LE(end + 16);
  for (let i = buf.readUInt16LE(end + 10); i > 0; i--) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    files.set(name, () => {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const raw = buf.subarray(start, start + size);
      return (method === 8 ? inflateRawSync(raw) : raw).toString("utf8");
    });
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return files;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) =>
  s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENTITIES[e] ?? m,
  );
const textOf = (xml) => decode([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));
const colIndex = (ref) => [...ref.match(/^[A-Z]+/)[0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

/** Returns { "<tab name>": rows[][] }. Numbers come back as numbers, everything else as strings. */
export function readXlsx(buf) {
  const files = unzip(buf);
  const read = (name) => (files.has(name) ? files.get(name)() : "");
  const shared = [...read("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const targets = new Map([...read("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\s[^>]*>/g)].map(([t]) => [attr(t, "Id"), attr(t, "Target")]));
  const tabs = {};
  for (const [tag] of read("xl/workbook.xml").matchAll(/<sheet\s[^>]*>/g)) {
    const xml = read("xl/" + targets.get(attr(tag, "r:id")).replace(/^\/?(xl\/)?/, ""));
    const rows = [];
    for (const [, body] of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row = [];
      for (const [, open, inner] of (body || "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        if (!inner) continue;
        const type = attr(open, "t");
        const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let value;
        if (type === "inlineStr") value = textOf(inner);
        else if (v === undefined) continue;
        else if (type === "s") value = shared[+v];
        else if (type === "str" || type === "e") value = decode(v);
        else value = Number(v);
        row[colIndex(attr(open, "r"))] = value;
      }
      rows.push(row);
    }
    tabs[decode(attr(tag, "name"))] = rows;
  }
  return tabs;
}
