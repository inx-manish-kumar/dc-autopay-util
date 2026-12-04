"use client";

import { Clock, Terminal, Trash2 } from "lucide-react";
import type { ActivityLogEntry } from "@/types/autopay";

interface ActivityLogPanelProps {
  entries: ActivityLogEntry[];
  onClearHistory: () => void;
}

function getStatusBadge(entry: ActivityLogEntry): {
  label: string;
  classes: string;
} {
  if (entry.isNetworkError || entry.status === null || entry.status === 0) {
    return {
      label: entry.status === 502 ? "502 NET" : "NET ERR",
      classes: "bg-rose-100 text-rose-800 border-rose-200",
    };
  }
  if (entry.status === 409) {
    return {
      label: "409 RUNNING",
      classes: "bg-amber-100 text-amber-900 border-amber-300",
    };
  }
  if (entry.status === 403) {
    return {
      label: "403 PROD BLOCK",
      classes: "bg-rose-100 text-rose-900 border-rose-300",
    };
  }
  if (entry.ok) {
    return {
      label: `${entry.status} OK`,
      classes: "bg-emerald-100 text-emerald-900 border-emerald-200",
    };
  }
  return {
    label: `${entry.status} ERR`,
    classes: "bg-rose-100 text-rose-800 border-rose-200",
  };
}

export function ActivityLogPanel({
  entries,
  onClearHistory,
}: ActivityLogPanelProps) {
  return (
    <aside
      aria-label="Execution Activity Log"
      className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-sm xl:sticky xl:top-28 xl:max-h-[calc(100vh-8rem)]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-slate-600" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">
            Execution Activity Log
          </h2>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-slate-700 tabular-nums">
            {entries.length}
          </span>
        </div>

        <button
          type="button"
          onClick={onClearHistory}
          disabled={entries.length === 0}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          Clear History
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {entries.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-12 text-center">
            <Clock className="h-6 w-6 text-slate-400" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-slate-700">
              No API calls recorded yet
            </p>
            <p className="mt-1 max-w-xs text-xs text-slate-500">
              Run any step on the left to inspect request payloads, HTTP status
              codes, latency, and raw JSON responses.
            </p>
          </div>
        ) : (
          <ol className="space-y-3" aria-live="polite" aria-relevant="additions">
            {entries.map((entry) => {
              const badge = getStatusBadge(entry);
              return (
                <li
                  key={entry.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${badge.classes}`}
                      >
                        {badge.label}
                      </span>
                      <span className="font-semibold text-slate-900">
                        {entry.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500 tabular-nums">
                      <span>{entry.latencyMs} ms</span>
                      <span aria-hidden="true">•</span>
                      <time dateTime={entry.timestamp}>
                        {new Date(entry.timestamp).toLocaleTimeString([], {
                          hour12: false,
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        })}
                      </time>
                    </div>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-600">
                    <span className="rounded bg-slate-200/70 px-1 py-0.5 font-semibold text-slate-800">
                      {entry.method}
                    </span>
                    <span className="break-all">{entry.endpoint}</span>
                    <span className="rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-500 ring-1 ring-slate-200">
                      {entry.viaProxy ? "proxy" : "direct"}
                    </span>
                  </div>

                  <p className="mt-2 text-xs text-slate-700">{entry.message}</p>

                  {entry.requestPayload !== null && (
                    <div className="mt-2">
                      <span className="text-[11px] font-medium text-slate-500">
                        Payload:
                      </span>
                      <pre
                        tabIndex={0}
                        className="mt-1 overflow-x-auto rounded bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
                      >
                        <code>{JSON.stringify(entry.requestPayload)}</code>
                      </pre>
                    </div>
                  )}

                  <details className="mt-2 group">
                    <summary className="cursor-pointer select-none text-[11px] font-medium text-teal-800 hover:text-teal-950">
                      Raw JSON response
                    </summary>
                    <pre
                      tabIndex={0}
                      className="mt-1.5 max-h-56 overflow-auto rounded bg-slate-900 p-2.5 font-mono text-[11px] leading-relaxed text-emerald-100"
                    >
                      <code>{JSON.stringify(entry.responseBody, null, 2)}</code>
                    </pre>
                  </details>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </aside>
  );
}
