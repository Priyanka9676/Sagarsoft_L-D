import { useNavigate } from 'react-router-dom'
import { Button, Spin, Upload } from 'antd'
import { CheckCircle2, Download, FileSpreadsheet, Info, Upload as UploadIcon, X } from 'lucide-react'
import { TenantLoader } from '../../components/ui/TenantLoader'
import { ImportSuccessModal, ProblemsCard, useBulkUserUpload } from './bulkUserUpload'
import './bulkUpload.css'

// The column names, exactly as the server's template has them (names and order): the first row of the file must match.
const HEADERS = ['Employee Name', 'Employee Code', 'EmailID', 'Location', 'Department', 'Designation', 'Gender', 'Status'] as const

/** A column name inside a sentence. */
const C = ({ children }: { children: string }) => <span className="bu-col">{children}</span>
const E = ({ children }: { children: string }) => <code className="bu-value">{children}</code> // a value, as typed in the cell

const sizeText = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)

/**
 * Admin Panel > Bulk Upload: on the left the upload itself (Download template, the file, Submit, and the problems of a
 * refused file), on the right what the file must hold (the template's column headers in order, and what each column
 * accepts). A file with any problem is refused whole, with every problem listed by Excel row.
 */
export default function BulkUploadTab() {
  const upload = useBulkUserUpload()
  const { file, busy, downloading, problems, result, resultFileName, pick, template, submit, removeFile, dismissResult } = upload
  const navigate = useNavigate()
  const pickProps = { accept: '.xlsx', showUploadList: false, multiple: false, beforeUpload: pick, disabled: busy } as const

  return (
    <div className="bu">
      <div className="bu-grid">
        <section className="bu-card">
          <header className="bu-head">
            <span className="bu-head-icon" aria-hidden="true">
              <FileSpreadsheet size={18} />
            </span>
            <h2 className="bu-title">Upload File</h2>
            <Button className="ms-auto" icon={<Download size={14} aria-hidden="true" />} onClick={template} loading={downloading} disabled={busy || !!file}>
              Download Template
            </Button>
          </header>

          {busy ? (
            // while the file is sent: a plain box (not a drop zone, so the status isn't read out as a button's name)
            <div className="bu-drop-static">
              <div className="bu-drop-body">
                <div className="d-flex align-items-center gap-2" role="status">
                  <Spin size="small" indicator={<TenantLoader size="sm" />} />
                  <strong className="bu-drop-busy">Importing {resultFileName || 'users'}…</strong>
                </div>
                <Button size="small" disabled>
                  Choose File
                </Button>
              </div>
            </div>
          ) : (
            <Upload.Dragger {...pickProps} className={`bu-drop${file ? ' has-file' : ''}`}>
              {file ? (
                <div className="bu-file" onClick={(e) => e.stopPropagation()}>
                  <span className="bu-file-icon" aria-hidden="true">
                    <CheckCircle2 size={20} />
                  </span>
                  <div className="bu-file-text">
                    <strong>{file.name}</strong>
                    <span>{sizeText(file.size)}</span>
                  </div>
                  <Upload {...pickProps}>
                    <Button size="small">Replace</Button>
                  </Upload>
                  <Button size="small" type="text" aria-label="Remove File" icon={<X size={14} />} onClick={removeFile} />
                </div>
              ) : (
                <div className="bu-drop-body">
                  <span className="bu-drop-icon" aria-hidden="true">
                    <UploadIcon size={20} />
                  </span>
                  <Button>{problems ? 'Upload the Corrected File' : 'Choose File'}</Button>
                  <span className="bu-drop-empty">No file chosen</span>
                  <span className="bu-drop-hint">Drag &amp; drop, or click to browse • .xlsx • up to 5 MB</span>
                </div>
              )}
            </Upload.Dragger>
          )}

          <div className="bu-actions">
            <Button type="primary" icon={<UploadIcon size={14} aria-hidden="true" />} onClick={submit} loading={busy} disabled={!file && !busy}>
              {busy ? 'Importing…' : 'Submit'}
            </Button>
          </div>

          {/* the problems of a refused file, under the upload */}
          {problems && <ProblemsCard problems={problems} />}
        </section>

        <section className="bu-card bu-rules">
          <p className="bu-lead">The .xlsx file's first row must contain exactly these column headers:</p>
          <ol className="bu-headers" aria-label="Template Columns">
            {HEADERS.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ol>

          <ul className="bu-list">
            <li>
              <C>Employee Code</C> / <C>EmailID</C>: every row needs at least one. An existing employee with that code or email is updated; otherwise a new
              employee is created.
            </li>
            <li>
              <C>Employee Name</C> and <C>Status</C> (<E>Active</E> or <E>Inactive</E>) are required on every row. The name is letters only, one space between
              words, up to 150 characters.
            </li>
          </ul>

          <p className="bu-subhead">Optional columns: leave the cell empty to skip it. If it is filled, it is checked:</p>
          <ul className="bu-list bu-defs" aria-label="Optional Columns">
            <li>
              <C>Location</C>
              <span>
                letters, numbers and hyphens only, one space between words, up to 120 characters (e.g. <E>Hyderabad</E>).
              </span>
            </li>
            <li>
              <C>Department</C>
              <span>
                letters, numbers and hyphens only, one space between words, up to 120 characters (e.g. <E>Human Resources</E>).
              </span>
            </li>
            <li>
              <C>Designation</C>
              <span>
                letters, numbers and hyphens only, one space between words, up to 120 characters (e.g. <E>Sales Executive</E>).
              </span>
            </li>
            <li>
              <C>Gender</C>
              <span>
                <E>Male</E>, <E>Female</E> or <E>Other</E>, in capitals or small letters.
              </span>
            </li>
          </ul>

          <ul className="bu-notes">
            <li>
              <Info size={15} aria-hidden="true" />
              <span>If any row has a problem, nothing is imported and each problem is listed with its row number.</span>
            </li>
            <li>
              <Info size={15} aria-hidden="true" />
              <span>
                A new employee created by this upload gets the default password <E>kanvas-employee</E>. You can reset it in the Users tab.
              </span>
            </li>
          </ul>
        </section>
      </div>

      {/* a saved upload: an alert popup with the counts from the response */}
      <ImportSuccessModal
        result={result}
        fileName={resultFileName}
        onClose={dismissResult}
        onGoToUsers={() => {
          dismissResult()
          navigate('/admin')
        }}
      />
    </div>
  )
}
