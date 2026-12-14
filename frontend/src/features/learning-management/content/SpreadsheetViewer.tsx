import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { FileCard } from './FileCard'
import { MAX_COLUMNS, MAX_ROWS, readXlsx, type Sheet } from './readXlsx'

/** An Excel (.xlsx) file as a table, one sheet at a time. Read in the browser; nothing leaves it. */
export function SpreadsheetViewer({ url, name }: { url: string; name: string }) {
  const [sheets, setSheets] = useState<Sheet[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    let cancelled = false // a new file gets a fresh viewer (callers key it by URL)
    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.arrayBuffer()
      })
      .then(readXlsx)
      .then((read) => { if (!cancelled) setSheets(read) })
      .catch((err) => {
        console.error(`Spreadsheet preview failed for ${url}:`, err) // the card hides the reason; keep it findable
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [url])

  if (failed) return <FileCard name={name} note="The document could not be loaded for preview." />
  if (!sheets) {
    return (
      <div className="doc-loading">
        <Loader2 size={16} className="spin" /> Loading document…
      </div>
    )
  }
  const sheet = sheets[active]
  return (
    <div>
      {sheets.length > 1 && (
        <div className="doc-sheet-tabs" role="tablist" aria-label="Sheets">
          {sheets.map((s, i) => (
            <button key={s.name} type="button" role="tab" aria-selected={i === active}
              className={`doc-sheet-tab${i === active ? ' is-active' : ''}`} onClick={() => setActive(i)}>
              {s.name}
            </button>
          ))}
        </div>
      )}
      <div className="doc-pages doc-sheet light-scope">
        {sheet && sheet.rows.length > 0 ? (
          <table>
            <tbody>
              {sheet.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => cell && (
                    <td key={c} colSpan={cell.colSpan} rowSpan={cell.rowSpan} className={cell.numeric ? 'is-numeric' : undefined}>
                      {cell.text}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="doc-card-note">This sheet is empty.</div>}
      </div>
      {sheet?.truncated && (
        <div className="doc-card-note">Showing the first {MAX_ROWS} rows and {MAX_COLUMNS} columns. Download the file to see everything.</div>
      )}
    </div>
  )
}
