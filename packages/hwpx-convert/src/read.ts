/** `.hwpx` bytes → the restricted HTML fragment docs' editor imports. */
import { normalizeHwpxHtml, type BlockAlign } from './normalize'
import { readParagraphInfo } from './outline'

export interface HwpxImport {
  /** Restricted HTML fragment: `h1`–`h6`, `p`, `ul`/`ol`/`li`, inline marks, tables. */
  html: string
  /** Alignment per emitted top-level block; the fragment has nowhere to carry it. */
  align: BlockAlign
  /** Pictures the fragment cannot express, so the caller can report the loss. */
  droppedImages: number
}

/** Copy out a standalone `ArrayBuffer` for the reader. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

/**
 * The upstream reader skips pictures inside paragraph runs: neither its
 * structural-run filter nor `getBinaryData` looks at `hp:run > hp:pic > hc:img`.
 * Both do understand a direct `img` child, so lift each pic's `hc:img` onto the
 * run after parsing and the reader's own rendering picks it up.
 */
function liftRunPictures(node: unknown): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    node.forEach(liftRunPictures)
    return
  }
  const record = node as Record<string, unknown>
  for (const value of Object.values(record)) liftRunPictures(value)
  const pics = record.pic ?? record['hp:pic']
  const first = (Array.isArray(pics) ? pics[0] : pics) as Record<string, unknown> | undefined
  const img = first?.img ?? first?.['hc:img']
  if (img && !record.img && !record['hc:img']) record.img = img
}

type Rec = Record<string, unknown>
const toArr = (v: unknown): Rec[] => (v == null ? [] : Array.isArray(v) ? v : [v]) as Rec[]
const attr = (node: unknown, name: string): number => Number(toArr(node)[0]?.[`@${name}`])

/**
 * Column widths of one `hp:tbl` in hwpunits, from the per-cell `hp:cellSz` the
 * reader drops. Unspanned cells fix their column; a spanned cell's leftover is
 * shared between the columns under it nothing fixed.
 */
function tableColumnWidths(tbl: Rec): number[] | null {
  const widths: number[] = []
  const spanned: Array<{ col: number; colSpan: number; width: number }> = []
  for (const tr of toArr(tbl.tr ?? tbl['hp:tr'])) {
    for (const tc of toArr(tr.tc ?? tr['hp:tc'])) {
      const col = attr(tc.cellAddr ?? tc['hp:cellAddr'], 'colAddr')
      const colSpan = attr(tc.cellSpan ?? tc['hp:cellSpan'], 'colSpan') || 1
      const width = attr(tc.cellSz ?? tc['hp:cellSz'], 'width')
      if (!(col >= 0) || !(width > 0)) continue
      if (colSpan === 1) widths[col] = width
      else spanned.push({ col, colSpan, width })
    }
  }
  for (const { col, colSpan, width } of spanned) {
    const missing: number[] = []
    let known = 0
    for (let c = col; c < col + colSpan; c++) {
      if (widths[c] > 0) known += widths[c]
      else missing.push(c)
    }
    const each = (width - known) / missing.length
    if (each > 0) for (const c of missing) widths[c] = each
  }
  const colCnt = Number(tbl['@colCnt']) || widths.length
  const out = Array.from({ length: colCnt }, (_, c) => widths[c])
  return out.length > 0 && out.every((w) => w > 0) ? out : null
}

/** Every `hp:tbl` in render order: a nested one comes right after its parent. */
function collectTables(node: unknown, out: Rec[]): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const n of node) collectTables(n, out)
    return
  }
  for (const [key, value] of Object.entries(node as Rec)) {
    if (key === 'tbl' || key === 'hp:tbl') {
      for (const tbl of toArr(value)) {
        out.push(tbl)
        collectTables(tbl, out)
      }
    } else collectTables(value, out)
  }
}

/** A `<colgroup>` per `<table>`, matched by document order; untouched if the counts disagree. */
function addColumnWidths(html: string, tables: Rec[]): string {
  if ((html.match(/<table\b[^>]*>/g) ?? []).length !== tables.length) return html
  let i = 0
  return html.replace(/<table\b[^>]*>/g, (tag) => {
    const widths = tableColumnWidths(tables[i++])
    if (!widths) return tag
    const cols = widths.map((w) => `<col style="width:${(w / 100).toFixed(2)}pt">`).join('')
    return `${tag}<colgroup>${cols}</colgroup>`
  })
}

function patchReader(reader: unknown, tables: Rec[]): void {
  const r = reader as { parseXml: (text: string) => unknown }
  const parse = r.parseXml.bind(r)
  r.parseXml = (text) => {
    const xml = parse(text)
    liftRunPictures(xml)
    collectTables(xml, tables)
    return xml
  }
}

/** Read a `.hwpx` package. */
export async function hwpxToHtml(bytes: Uint8Array): Promise<HwpxImport> {
  const { HwpxReader } = await import('neoali-hwpxjs')
  const reader = new HwpxReader()
  const tables: Rec[] = []
  patchReader(reader, tables)
  await reader.loadFromArrayBuffer(toArrayBuffer(bytes))
  // embedImages so the normaliser can count what it drops rather than see a
  // dangling reference; tableHeaderFirstRow so a leading header row arrives as
  // <th> and survives into the editor as a bold, shaded header row.
  const rendered = addColumnWidths(
    await reader.extractHtml({ embedImages: true, tableHeaderFirstRow: true }),
    tables,
  ).replace(/data:application\/octet-stream;base64,(?=SUkq|TU0A)/g, 'data:image/tiff;base64,')

  // Role recovery is best-effort by contract: a package whose header or sections
  // will not parse still imports, just without headings and lists.
  const info = await readParagraphInfo(bytes)
  return normalizeHwpxHtml(rendered, info)
}
