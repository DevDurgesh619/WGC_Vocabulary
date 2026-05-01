// =============================================================================
// docx walker — yields paragraphs and tables in document order.
// =============================================================================
// Why we don't just use mammoth: it emits HTML, which is fine for paragraphs
// but loses the row/cell structure of tables in a way that's painful to
// reconstruct. Walking the raw OOXML preserves order and table structure
// without much extra code.
// =============================================================================

import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";

export type Block =
  | { kind: "paragraph"; text: string }
  | { kind: "table"; rows: string[][] };

export async function readDocxBlocks(path: string): Promise<Block[]> {
  const data = await readFile(path);
  const zip = await JSZip.loadAsync(data);
  const docXml = await zip.file("word/document.xml")!.async("string");

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    preserveOrder: true, // <-- crucial: keeps body children in source order
    trimValues: false,
  });

  const tree = parser.parse(docXml) as XmlNode[];
  const body = findFirstChild(tree, "w:document")?.["w:document"];
  if (!body) return [];

  const bodyChildren = findFirstChild(body as XmlNode[], "w:body")?.["w:body"];
  if (!bodyChildren) return [];

  const blocks: Block[] = [];
  for (const child of bodyChildren as XmlNode[]) {
    if ("w:p" in child) {
      const text = paragraphText(child["w:p"] as XmlNode[]);
      // Drop true blank paragraphs but keep ones that are intentionally empty
      // inside tables; we filter table-cell paragraphs separately.
      if (text.trim().length > 0) blocks.push({ kind: "paragraph", text });
    } else if ("w:tbl" in child) {
      const rows = parseTable(child["w:tbl"] as XmlNode[]);
      if (rows.length > 0) blocks.push({ kind: "table", rows });
    }
  }
  return blocks;
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

type XmlNode = Record<string, unknown>;

function findFirstChild(arr: XmlNode[], tag: string): XmlNode | undefined {
  return arr.find((n) => tag in n);
}

function paragraphText(pNodes: XmlNode[]): string {
  let buf = "";
  for (const n of pNodes) {
    if ("w:r" in n) {
      buf += runText(n["w:r"] as XmlNode[]);
    } else if ("w:hyperlink" in n) {
      // Hyperlinks wrap runs; recurse.
      const inner = (n["w:hyperlink"] as XmlNode[]).filter(
        (x) => "w:r" in x,
      ) as XmlNode[];
      for (const r of inner) buf += runText(r["w:r"] as XmlNode[]);
    }
  }
  return buf;
}

function runText(rNodes: XmlNode[]): string {
  let buf = "";
  for (const n of rNodes) {
    if ("w:t" in n) {
      const t = n["w:t"] as XmlNode[];
      for (const x of t) {
        if ("#text" in x) buf += String(x["#text"]);
      }
    } else if ("w:tab" in n) {
      buf += "\t";
    } else if ("w:br" in n) {
      buf += "\n";
    }
  }
  return buf;
}

function parseTable(tblNodes: XmlNode[]): string[][] {
  const rows: string[][] = [];
  for (const n of tblNodes) {
    if ("w:tr" in n) {
      const cells: string[] = [];
      for (const tc of n["w:tr"] as XmlNode[]) {
        if (!("w:tc" in tc)) continue;
        let cellText = "";
        for (const child of tc["w:tc"] as XmlNode[]) {
          if ("w:p" in child) {
            const ptext = paragraphText(child["w:p"] as XmlNode[]);
            if (cellText.length > 0 && ptext.length > 0) cellText += "\n";
            cellText += ptext;
          }
        }
        cells.push(cellText.trim());
      }
      if (cells.length > 0) rows.push(cells);
    }
  }
  return rows;
}
