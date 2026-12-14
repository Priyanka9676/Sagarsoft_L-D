/** The card shown for files a browser can't display itself (old .doc / .xls / .ppt) or when rendering failed. */
export function FileCard({ name, note }: { name: string; note?: string }) {
  const ext = name.slice(name.lastIndexOf('.') + 1).toUpperCase().slice(0, 4) || 'FILE'
  return (
    <div className="doc-card">
      <span className="doc-card-badge">{ext}</span>
      <div className="doc-card-meta">
        <div className="doc-card-name text-truncate">{name}</div>
        <div className="doc-card-note">{note ?? 'This file type cannot be previewed in the browser.'}</div>
      </div>
    </div>
  )
}
