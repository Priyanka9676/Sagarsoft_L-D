import JSZip from 'jszip'

/**
 * Reads an .xlsx workbook (a zip of XML files) far enough to show it on screen: sheet names, cell text, dates,
 * percentages and merged cells. Colours, fonts, charts and pictures are not read; download the file for those.
 */

/** The most of one sheet that is drawn; a bigger sheet says so and is read in full by downloading it. */
export const MAX_ROWS = 500
export const MAX_COLUMNS = 50

export interface SheetCell { text: string; numeric?: boolean; colSpan?: number; rowSpan?: number }
/** `null` is a cell covered by a merged one: nothing is drawn for it. */
export interface Sheet { name: string; rows: (SheetCell | null)[][]; truncated: boolean }

type NumberKind = 'date' | 'percent' | 'plain'

const all = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS('*', tag))

async function xmlOf(zip: JSZip, path: string) {
  const file = zip.file(path)
  return file ? new DOMParser().parseFromString(await file.async('string'), 'application/xml') : null
}

/** A string item's text: its runs joined, without the phonetic guides some editors store beside them. */
const textOf = (node: Element) =>
  all(node, 't').filter((t) => t.parentElement?.localName !== 'rPh').map((t) => t.textContent ?? '').join('')

/** What each cell style says a number means (Excel stores dates and percentages as plain numbers). */
function numberKinds(styles: Document | null): NumberKind[] {
  if (!styles) return []
  const custom = new Map(all(styles, 'numFmt').map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? '']))
  const kindOf = (id: number): NumberKind => {
    if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return 'date'
    if (id === 9 || id === 10) return 'percent'
    const code = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')
    if (code.includes('%')) return 'percent'
    return /[ymdhs]/i.test(code) ? 'date' : 'plain'
  }
  const cellXfs = all(styles, 'cellXfs')[0]
  return cellXfs ? all(cellXfs, 'xf').map((xf) => kindOf(Number(xf.getAttribute('numFmtId') ?? 0))) : []
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const two = (n: number) => String(n).padStart(2, '0')

/** "1 Oct 2026" / "1 Oct 2026 14:30" / "14:30" from an Excel day number. */
function dateText(serial: number, date1904: boolean) {
  const minutes = Math.round((serial + (date1904 ? 1462 : 0) - 25569) * 1440)
  const d = new Date(minutes * 60_000)
  const time = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`
  if (!date1904 && serial < 1) return time
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
  return time === '00:00' ? day : `${day} ${time}`
}

function cellOf(c: Element, shared: string[], kinds: NumberKind[], date1904: boolean): SheetCell {
  const type = c.getAttribute('t') ?? 'n'
  if (type === 'inlineStr') return { text: textOf(c) }
  const value = all(c, 'v')[0]?.textContent ?? ''
  if (value === '') return { text: '' }
  if (type === 's') return { text: shared[Number(value)] ?? '' }
  if (type === 'b') return { text: value === '1' ? 'TRUE' : 'FALSE' }
  if (type !== 'n') return { text: value }
  const n = Number(value)
  const kind = kinds[Number(c.getAttribute('s') ?? 0)] ?? 'plain'
  if (kind === 'date') return { text: dateText(n, date1904), numeric: true }
  // 15 significant digits is what Excel itself shows; it hides 0.1 + 0.2 = 0.30000000000000004
  const shown = Number((kind === 'percent' ? n * 100 : n).toPrecision(15))
  return { text: kind === 'percent' ? `${shown}%` : String(shown), numeric: true }
}

/** "C7" -> { row: 6, column: 2 } */
function position(ref: string) {
  const [, letters = '', digits = '1'] = /^([A-Z]+)(\d+)$/.exec(ref) ?? []
  const column = [...letters].reduce((total, ch) => total * 26 + ch.charCodeAt(0) - 64, 0) - 1
  return { row: Number(digits) - 1, column }
}

function sheetOf(name: string, xml: Document, shared: string[], kinds: NumberKind[], date1904: boolean): Sheet {
  const found = new Map<string, SheetCell>()
  let height = 0
  let width = 0
  let truncated = false
  all(xml, 'row').forEach((row, rowIndex) => {
    all(row, 'c').forEach((c, columnIndex) => {
      const ref = c.getAttribute('r')
      const at = ref ? position(ref) : { row: rowIndex, column: columnIndex }
      const cell = cellOf(c, shared, kinds, date1904)
      if (cell.text === '') return // styled but empty cells must not widen the table
      if (at.row >= MAX_ROWS || at.column >= MAX_COLUMNS) { truncated = true; return }
      found.set(`${at.row}:${at.column}`, cell)
      height = Math.max(height, at.row + 1)
      width = Math.max(width, at.column + 1)
    })
  })

  const rows: (SheetCell | null)[][] = Array.from({ length: height }, (_, r) =>
    Array.from({ length: width }, (_cell, c) => found.get(`${r}:${c}`) ?? { text: '' }))

  all(xml, 'mergeCell').forEach((merge) => {
    const [from, to] = (merge.getAttribute('ref') ?? '').split(':')
    if (!from || !to) return
    const start = position(from)
    const end = position(to)
    const first = rows[start.row]?.[start.column]
    if (!first) return
    const lastRow = Math.min(end.row, height - 1)
    const lastColumn = Math.min(end.column, width - 1)
    for (let r = start.row; r <= lastRow; r++) for (let c = start.column; c <= lastColumn; c++) rows[r][c] = null
    rows[start.row][start.column] = { ...first, colSpan: lastColumn - start.column + 1, rowSpan: lastRow - start.row + 1 }
  })

  return { name, rows, truncated }
}

export async function readXlsx(data: ArrayBuffer): Promise<Sheet[]> {
  const zip = await JSZip.loadAsync(data)
  const workbook = await xmlOf(zip, 'xl/workbook.xml')
  const rels = await xmlOf(zip, 'xl/_rels/workbook.xml.rels')
  if (!workbook || !rels) throw new Error('Not an Excel workbook')

  const targets = new Map(all(rels, 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target') ?? '']))
  const sharedXml = await xmlOf(zip, 'xl/sharedStrings.xml')
  const shared = sharedXml ? all(sharedXml, 'si').map(textOf) : []
  const kinds = numberKinds(await xmlOf(zip, 'xl/styles.xml'))
  const date1904 = ['1', 'true'].includes(all(workbook, 'workbookPr')[0]?.getAttribute('date1904') ?? '')

  const sheets: Sheet[] = []
  for (const entry of all(workbook, 'sheet')) {
    if ((entry.getAttribute('state') ?? 'visible') !== 'visible') continue
    const id = Array.from(entry.attributes).find((a) => a.localName === 'id' && a.name !== 'id')?.value ?? null
    const target = targets.get(id) ?? ''
    const xml = await xmlOf(zip, target.startsWith('/') ? target.slice(1) : `xl/${target}`)
    if (xml) sheets.push(sheetOf(entry.getAttribute('name') ?? `Sheet${sheets.length + 1}`, xml, shared, kinds, date1904))
  }
  return sheets
}
