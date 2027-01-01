import { useEffect, useState } from "react";
import { normalizeSpreadsheetUrl } from "@/lib/invoiceClients";

export function SpreadsheetLinkField({
  clientId,
  clientLabel,
  savedUrl,
  onSave,
  compact = false,
  showOpenLink = true,
}: {
  clientId: string;
  clientLabel: string;
  savedUrl: string;
  onSave: (url: string) => void;
  compact?: boolean;
  showOpenLink?: boolean;
}) {
  const saved = normalizeSpreadsheetUrl(savedUrl);
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(saved);
    setError(null);
  }, [saved, clientId]);

  function commit(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) {
      setDraft("");
      setError(null);
      onSave("");
      return;
    }
    const next = normalizeSpreadsheetUrl(trimmed);
    if (!next) {
      setError("Paste a Google Sheets URL (docs.google.com/spreadsheets/…).");
      return;
    }
    setDraft(next);
    setError(null);
    onSave(next);
  }

  const inputClass = compact
    ? "tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
    : "tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm";

  return (
    <div className="space-y-1 text-xs">
      <label className="block space-y-1">
        <span className="text-[var(--muted)]">{clientLabel} spreadsheet</span>
        <input
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError(null);
          }}
          onBlur={() => commit(draft)}
          placeholder="https://docs.google.com/spreadsheets/d/…/edit"
          aria-label={`${clientLabel} Google Sheets URL`}
          className={inputClass}
        />
      </label>
      {error ? (
        <p className="text-[11px] leading-snug text-[var(--danger)]" role="alert">
          {error}
        </p>
      ) : (
        <p className="text-[10px] leading-snug text-[var(--muted)]">
          Paste this workbook’s Google Sheets link. The Apps Script webhook
          cannot open the sheet.
        </p>
      )}
      {showOpenLink && saved ? (
        <OpenSpreadsheetLink href={saved} label={clientLabel} />
      ) : null}
    </div>
  );
}

export function OpenSpreadsheetLink({
  href,
  label,
}: {
  href: string;
  label: string;
}) {
  const url = normalizeSpreadsheetUrl(href);
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="tap inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-[var(--line)] px-3 text-sm font-semibold text-[var(--day)]"
    >
      Open {label} spreadsheet
    </a>
  );
}
