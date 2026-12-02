import { getDocumentProxy } from 'unpdf';

type Item = { str: string; x: number; y: number; width: number; size: number; font: string };
type Cell = { x: number; text: string };
type Line = { page: number; x: number; y: number; size: number; text: string; cells: Cell[] };

const COLUMN_GAP = 8;
const ALIGN = 4;

/** Rebuilds a readable Markdown version of a PDF from its layout: headings, paragraphs, lists, tables, bold. */
export async function pdfToMarkdown(data: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(data);
  const pages: Item[][] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    pages.push(content.items.map(toItem).filter((it): it is Item => it !== null));
  }

  const all = pages.flat();
  if (all.length === 0) return '';
  const bodySize = mostCommon(all, (it) => it.size);
  const bodyFont = mostCommon(all, (it) => it.font);
  const lines = pages.flatMap((items, page) => toLines(items, page, bodyFont));
  const left = Math.min(...lines.map((l) => l.x));
  const headingSizes = [...new Set(lines.map((l) => l.size).filter((s) => s > bodySize * 1.12))];
  headingSizes.sort((a, b) => b - a);
  const isHeading = (l: Line) => headingSizes.includes(l.size);

  const blocks: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const prev = lines[i - 1];
    const last = blocks.length - 1;

    if (isHeading(line)) {
      const level = Math.min(headingSizes.indexOf(line.size) + 1, 3);
      blocks.push(`${'#'.repeat(level)} ${line.text.replace(/\*\*/g, '')}`);
    } else if (line.cells.length >= 3) {
      const table = readTable(lines, i);
      blocks.push(table.markdown);
      i = table.end;
    } else if (line.x > left + 6) {
      const continues =
        prev?.page === line.page && blocks[last]?.startsWith('- ') && !/[.!?:]$/.test(prev.text);
      if (continues) blocks[last] += ` ${line.text}`;
      else blocks.push(`- ${line.text}`);
    } else {
      const sameParagraph =
        prev?.page === line.page &&
        !isHeading(prev) &&
        prev.x <= left + 6 &&
        !blocks[last]?.startsWith('|') &&
        prev.y - line.y < line.size * 1.9;
      if (sameParagraph) blocks[last] += ` ${line.text}`;
      else blocks.push(line.text);
    }
  }

  // Keep list items together, separate everything else by a blank line.
  return blocks
    .map((block, i) =>
      i > 0 && block.startsWith('- ') && blocks[i - 1]!.startsWith('- ')
        ? `\n${block}`
        : `\n\n${block}`,
    )
    .join('')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** A table starts at a line with 3+ columns; wrapped cells are merged, a larger gap starts a new row. */
function readTable(lines: Line[], start: number): { markdown: string; end: number } {
  const header = lines[start]!;
  const columns = header.cells.map((c) => c.x);
  const columnOf = (x: number) => columns.findIndex((cx) => Math.abs(cx - x) <= ALIGN);
  const rows: string[][] = [header.cells.map((c) => c.text.replace(/\*\*/g, ''))];

  let end = start;
  let rowTop = header.y;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!;
    const prev = lines[i - 1]!;
    const aligned = line.cells.every((c) => columnOf(c.x) >= 0);
    if (line.page !== header.page || !aligned || prev.y - line.y > line.size * 3) break;

    const newRow = rowTop - line.y > line.size * 1.9 || rows.length === 1;
    if (newRow) {
      rows.push(columns.map(() => ''));
      rowTop = line.y;
    }
    const row = rows.at(-1)!;
    for (const cell of line.cells) {
      const col = columnOf(cell.x);
      row[col] = row[col] ? `${row[col]} ${cell.text}` : cell.text;
    }
    end = i;
  }

  const toRow = (cells: string[]) => `| ${cells.map((c) => c.replace(/\|/g, '/')).join(' | ')} |`;
  const markdown = [
    toRow(rows[0]!),
    toRow(columns.map(() => '---')),
    ...rows.slice(1).map(toRow),
  ].join('\n');
  return { markdown, end };
}

/** Groups items into visual lines and cells; text in another font than the body becomes **bold**. */
function toLines(items: Item[], page: number, bodyFont: string): Line[] {
  const rows = new Map<number, Item[]>();
  for (const it of items) {
    const key = Math.round(it.y);
    rows.set(key, [...(rows.get(key) ?? []), it]);
  }
  return [...rows.entries()]
    .sort(([a], [b]) => b - a)
    .map(([y, row]) => {
      row.sort((a, b) => a.x - b.x);
      const cells: Cell[] = [];
      let end = -Infinity;
      for (const it of row) {
        const gap = it.x - end;
        const str =
          it.font !== bodyFont && it.str.trim().length > 1 ? `**${it.str.trim()}**` : it.str;
        const cell = cells.at(-1);
        if (!cell || gap > COLUMN_GAP) cells.push({ x: it.x, text: str });
        else cell.text += (gap > 1 ? ' ' : '') + str;
        end = it.x + it.width;
      }
      for (const cell of cells) cell.text = cell.text.replace(/\*\*\s*\*\*/g, ' ').trim();
      return {
        page,
        x: row[0]!.x,
        y,
        size: Math.max(...row.map((it) => it.size)),
        text: cells.map((c) => c.text).join(' '),
        cells,
      };
    });
}

function toItem(raw: unknown): Item | null {
  const it = raw as {
    str?: string;
    transform?: number[];
    width?: number;
    height?: number;
    fontName?: string;
  };
  if (!it.str?.trim() || !it.transform) return null;
  return {
    str: it.str,
    x: it.transform[4] ?? 0,
    y: it.transform[5] ?? 0,
    width: it.width ?? 0,
    size: Math.round((it.height ?? 0) * 10) / 10,
    font: it.fontName ?? '',
  };
}

function mostCommon<T, K>(items: T[], key: (item: T) => K): K {
  const counts = new Map<K, number>();
  for (const it of items) counts.set(key(it), (counts.get(key(it)) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
}
