import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { MAX_ROWS, readXlsx } from '../features/learning-management/content/readXlsx'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

async function workbook(rows: string, merges = '') {
  const zip = new JSZip()
  zip.file('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="History" sheetId="1" r:id="rId1"/></sheets></workbook>`)
  zip.file('xl/_rels/workbook.xml.rels', `<Relationships><Relationship Id="rId1" Target="/xl/worksheets/sheet1.xml"/></Relationships>`)
  zip.file('xl/sharedStrings.xml', `<sst xmlns="${MAIN}"><si><t>Training History</t></si><si><r><t>Course </t></r><r><t>Name</t></r></si></sst>`)
  zip.file('xl/styles.xml', `<styleSheet xmlns="${MAIN}"><numFmts><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="9"/></cellXfs></styleSheet>`)
  zip.file('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}"><sheetData>${rows}</sheetData>${merges}</worksheet>`)
  return zip.generateAsync({ type: 'arraybuffer' })
}

describe('readXlsx', () => {
  it('reads text, dates, percentages and merged cells', async () => {
    const [sheet] = await readXlsx(await workbook(
      '<row r="1"><c r="A1" t="s"><v>0</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="inlineStr"><is><t>Done</t></is></c><c r="C2" s="1"><v>46296</v></c></row>' +
      '<row r="4"><c r="B4" s="2"><v>0.85</v></c><c r="C4"><v>0.30000000000000004</v></c></row>',
      '<mergeCells><mergeCell ref="A1:C1"/></mergeCells>',
    ))

    expect(sheet.name).toBe('History')
    expect(sheet.rows[0]).toEqual([{ text: 'Training History', colSpan: 3, rowSpan: 1 }, null, null])
    expect(sheet.rows[1].map((c) => c?.text)).toEqual(['Course Name', 'Done', '1 Oct 2026'])
    expect(sheet.rows[2].map((c) => c?.text)).toEqual(['', '', ''])
    expect(sheet.rows[3].map((c) => c?.text)).toEqual(['', '85%', '0.3'])
    expect(sheet.truncated).toBe(false)
  })

  it('stops at the row limit and says so', async () => {
    const [sheet] = await readXlsx(await workbook(`<row r="1"><c r="A1"><v>1</v></c></row><row r="${MAX_ROWS + 1}"><c r="A${MAX_ROWS + 1}"><v>2</v></c></row>`))

    expect(sheet.rows).toHaveLength(1)
    expect(sheet.truncated).toBe(true)
  })

  it('refuses a file that is not a workbook', async () => {
    const zip = new JSZip()
    zip.file('readme.txt', 'hello')

    await expect(readXlsx(await zip.generateAsync({ type: 'arraybuffer' }))).rejects.toThrow('Not an Excel workbook')
  })
})
