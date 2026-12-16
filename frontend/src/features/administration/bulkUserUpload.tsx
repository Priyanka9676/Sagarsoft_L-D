import { useState } from "react";
import { Button, Upload } from "antd";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { downloadUserTemplate, importUsers } from "../../api/admin";
import { ApiError } from "../../api/client";
import type { UserImportResult } from "../../api/types";
import { BrandModal } from "../../components/ui/BrandModal";
import { useNotify } from "../../hooks/useNotify";
import "./bulkUpload.css";

/** What the bulk upload shares between the Bulk Upload tab and the popup on the Users tab. */

const MAX_BYTES = 5 * 1024 * 1024; // the server refuses larger files

export interface RowProblem {
  row: number | null;
  messages: string[];
}

/**
 * The 422 of a refused upload lists every problem as a string: "Row 4: Location can contain ..." for a row, or a bare
 * sentence for the file as a whole ("The file has no rows to import."). Grouped per row, in row order; file-level
 * problems (row = null) come first.
 */
export function groupProblems(errors: string[]): RowProblem[] {
  const byRow = new Map<number | null, string[]>();
  for (const text of errors) {
    const m = /^Row (\d+):\s*(.*)$/s.exec(text);
    const row = m ? Number(m[1]) : null;
    const list = byRow.get(row) ?? [];
    list.push(m ? m[2] : text);
    byRow.set(row, list);
  }
  return [...byRow.entries()]
    .map(([row, messages]) => ({ row, messages }))
    .sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * The popup of a saved upload, in the app's brand popup look: a tick, "Bulk Upload Complete" with the file and its row
 * count, and the server's Created, Updated and Skipped counts. Open while `result` is set; "Go to Users" leaves for the list.
 */
export function ImportSuccessModal({
  result,
  fileName,
  onClose,
  onGoToUsers,
}: {
  result: UserImportResult | null;
  fileName?: string;
  onClose: () => void;
  onGoToUsers: () => void;
}) {
  const cards = [
    { label: "Created", n: result?.created, tone: "is-created" },
    { label: "Updated", n: result?.updated, tone: "is-updated" },
    { label: "Skipped", n: result?.skipped, tone: "is-skipped" },
  ];
  const rows = result ? result.created + result.updated + result.skipped : 0;
  return (
    <BrandModal
      open={!!result}
      width={560}
      destroyOnHidden
      onCancel={onClose}
      title="Bulk Upload Complete"
      subtitle={fileName ? `${fileName} · ${plural(rows, "row", "rows")}` : undefined}
      icon={<CheckCircle2 size={20} />}
      footer={
        <div className="d-flex justify-content-end">
          <Button type="primary" size="large" onClick={onGoToUsers}>
            Go to Users
          </Button>
        </div>
      }
    >
      <ul className="bu-result" aria-label="Bulk Upload Result">
        {cards.map(({ label, n, tone }) => (
          <li key={label} className={tone}>
            <span className="bu-result-label">{label}</span>
            <span className="bu-result-n">{n}</span>
          </li>
        ))}
      </ul>
      {!!result?.corrections?.length && (
        <>
          <p className="bu-fixed-title">
            {plural(result.corrections.length, "value was", "values were")} corrected to match the lists
          </p>
          <ul className="bu-fixed" aria-label="Corrected Values">
            {result.corrections.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </>
      )}
    </BrandModal>
  );
}

/**
 * The state of one bulk upload: the chosen file, the request in flight, the problems a refused file came back with and
 * the counts of a saved one (`result`, shown by ImportSuccessModal until `dismissResult`). `onSaved` runs after a saved import.
 */
export function useBulkUserUpload(onSaved?: () => void) {
  const notify = useNotify();
  const [result, setResult] = useState<UserImportResult | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [resultFileName, setResultFileName] = useState(""); // the file of `result`: `file` is let go of when it is sent
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [problems, setProblems] = useState<RowProblem[] | null>(null);

  const pick = (f: File) => {
    if (!/\.xlsx$/i.test(f.name))
      notify.error(new Error("Upload the Excel template as an .xlsx file."));
    else if (f.size > MAX_BYTES)
      notify.error(new Error("The file must be 5 MB or smaller."));
    else {
      setFile(f);
      setProblems(null);
    }
    return Upload.LIST_IGNORE; // never auto-upload: the file is sent on Submit
  };

  const template = async () => {
    setDownloading(true);
    try {
      await downloadUserTemplate();
    } catch (e) {
      notify.error(e);
    } finally {
      setDownloading(false);
    }
  };

  const submit = async () => {
    if (!file) return;
    const sending = file;
    setResultFileName(sending.name);
    setFile(null); // the state lets go of the file as it is sent; a corrected file has to be picked again after a refusal
    setProblems(null);
    setBusy(true);
    try {
      setResult(await importUsers(sending));
      onSaved?.();
    } catch (e) {
      const errors =
        e instanceof ApiError &&
        e.status === 422 &&
        Array.isArray(e.extra.errors)
          ? (e.extra.errors as unknown[]).filter(
              (x): x is string => typeof x === "string",
            )
          : [];
      if (errors.length)
        setProblems(groupProblems(errors)); // the file on disk is about to be corrected, so the corrected one is picked again
      else notify.error(e);
    } finally {
      setBusy(false);
    }
  };

  return {
    file,
    busy,
    downloading,
    problems,
    result,
    resultFileName,
    pick,
    template,
    submit,
    dismissResult: () => setResult(null),
    removeFile: () => setFile(null),
    reset: () => {
      setFile(null);
      setProblems(null);
    },
  };
}
/** The red card of a refused file: how many errors, then every one of them under its Excel row number. */
export function ProblemsCard({ problems }: { problems: RowProblem[] }) {
  const count = problems.reduce((n, p) => n + p.messages.length, 0);
  const rowCount = problems.filter((p) => p.row !== null).length;
  return (
    <div
      role="alert"
      className="rounded-3 mt-3"
      style={{ background: "var(--tone-fff6f6)", border: "1px solid var(--tone-f3c9c9)" }}
    >
      <div
        className="d-flex align-items-start gap-2 p-3"
        style={{ borderBottom: "1px solid var(--tone-f3c9c9)" }}
      >
        <AlertCircle
          size={20}
          style={{ color: "var(--tone-c0392b)" }}
          aria-hidden="true"
          className="flex-shrink-0 mt-1"
        />
        <div>
          <div style={{ fontWeight: 700, color: "var(--tone-8e2a20)" }}>
            {count} {count === 1 ? "error" : "errors"}
            {rowCount > 0 && (
              <>
                {" "}
                in {rowCount} {rowCount === 1 ? "row" : "rows"}
              </>
            )}{" "}
            — nothing was imported
          </div>
          <div style={{ color: "var(--tone-7b4a46)", fontSize: "0.85rem" }}>
            Fix every error in the Excel file, save it, then upload it again.
          </div>
        </div>
      </div>
      <ul
        className="list-unstyled m-0"
        style={{ maxHeight: 260, overflowY: "auto" }}
        aria-label="Errors in the File"
      >
        {problems.map((p) => (
          <li
            key={p.row ?? "file"}
            className="d-flex gap-3 px-3 py-2"
            style={{ borderTop: "1px solid var(--tone-f8dcdc)" }}
          >
            <span
              className="flex-shrink-0 text-center"
              style={{
                minWidth: 64,
                fontWeight: 700,
                fontSize: "0.8rem",
                color: "var(--tone-8e2a20)",
                background: "var(--tone-fde8e8)",
                borderRadius: 6,
                padding: "2px 8px",
                alignSelf: "flex-start",
              }}
            >
              {p.row === null ? "File" : `Row ${p.row}`}
            </span>
            <div style={{ minWidth: 0 }}>
              {p.messages.map((m, i) => (
                <div key={i} style={{ overflowWrap: "anywhere" }}>
                  {m}
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
