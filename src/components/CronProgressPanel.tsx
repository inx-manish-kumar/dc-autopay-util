"use client";

import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
} from "lucide-react";
import type {
  AutoRechargeLogEntry,
  AutoRechargeLogStatus,
  AutoRechargePopulatedUser,
  AutoRechargeStatusResponse,
} from "@/types/autopay";

export type StatusScopeFilter = "latest" | "all";
export type StatusValueFilter = "ALL" | AutoRechargeLogStatus;

interface CronProgressPanelProps {
  statusData: AutoRechargeStatusResponse | null;
  loading: boolean;
  errorMessage: string | null;
  lastUpdatedAt: string | null;
  scopeFilter: StatusScopeFilter;
  statusFilter: StatusValueFilter;
  autoPoll: boolean;
  disabled: boolean;
  onScopeChange: (scope: StatusScopeFilter) => void;
  onStatusFilterChange: (status: StatusValueFilter) => void;
  onAutoPollChange: (enabled: boolean) => void;
  onRefresh: () => void;
}

const LOG_STATUS_OPTIONS: Array<{ value: StatusValueFilter; label: string }> = [
  { value: "ALL", label: "All Statuses" },
  { value: "INITIATED", label: "INITIATED" },
  { value: "PAYMENT_CREATED", label: "PAYMENT_CREATED" },
  { value: "SUCCESS", label: "SUCCESS" },
  { value: "FAILED", label: "FAILED" },
  { value: "UNKNOWN", label: "UNKNOWN" },
  { value: "SKIPPED", label: "SKIPPED" },
];

function getLogStatusClasses(status: AutoRechargeLogStatus): string {
  switch (status) {
    case "SUCCESS":
      return "border-emerald-200 bg-emerald-100 text-emerald-900";
    case "PAYMENT_CREATED":
      return "border-sky-200 bg-sky-100 text-sky-900";
    case "INITIATED":
      return "border-indigo-200 bg-indigo-100 text-indigo-900";
    case "FAILED":
      return "border-rose-200 bg-rose-100 text-rose-900";
    case "UNKNOWN":
      return "border-amber-300 bg-amber-100 text-amber-950";
    case "SKIPPED":
      return "border-slate-300 bg-slate-200 text-slate-800";
  }
}

function getCheckpointBadgeClasses(status?: string): string {
  const normalized = (status ?? "").toUpperCase();
  if (
    normalized === "RUNNING" ||
    normalized === "IN_PROGRESS" ||
    normalized === "PROCESSING" ||
    normalized === "STARTED"
  ) {
    return "border-sky-300 bg-sky-100 text-sky-900";
  }
  if (normalized === "COMPLETED" || normalized === "DONE" || normalized === "SUCCESS") {
    return "border-emerald-300 bg-emerald-100 text-emerald-900";
  }
  if (normalized === "FAILED" || normalized === "ERROR") {
    return "border-rose-300 bg-rose-100 text-rose-900";
  }
  return "border-slate-300 bg-slate-100 text-slate-700";
}

function formatUserLabel(
  userRef: AutoRechargePopulatedUser | string | null | undefined
): { name: string; phone: string | null; meta: AutoRechargePopulatedUser | null } {
  if (!userRef) {
    return { name: "Unknown user", phone: null, meta: null };
  }
  if (typeof userRef === "string") {
    return { name: userRef, phone: null, meta: null };
  }
  const fullName = `${userRef.firstName ?? ""} ${userRef.lastName ?? ""}`.trim();
  return {
    name: fullName || userRef.phoneNumber || userRef._id || "User",
    phone: userRef.phoneNumber ?? null,
    meta: userRef,
  };
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function CronProgressPanel({
  statusData,
  loading,
  errorMessage,
  lastUpdatedAt,
  scopeFilter,
  statusFilter,
  autoPoll,
  disabled,
  onScopeChange,
  onStatusFilterChange,
  onAutoPollChange,
  onRefresh,
}: CronProgressPanelProps) {
  const checkpoint = statusData?.checkpoint ?? null;
  const summary = statusData?.summary ?? null;
  const records: AutoRechargeLogEntry[] = Array.isArray(statusData?.data)
    ? statusData.data
    : [];

  const totalEligible = checkpoint?.totalEligibleUsers ?? 0;
  const totalProcessed = checkpoint?.totalProcessed ?? 0;
  const progressPct =
    totalEligible > 0
      ? Math.min(100, Math.round((totalProcessed / totalEligible) * 100))
      : 0;

  const failedRecords = Array.isArray(checkpoint?.failedRecords)
    ? checkpoint.failedRecords
    : [];

  return (
    <section
      aria-labelledby="cron-progress-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      {/* Top row: Title + Filters + Auto-Poll + Refresh */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <h2
              id="cron-progress-heading"
              className="text-base font-semibold text-slate-900"
            >
              Auto-Recharge Cron Progress
            </h2>
            {checkpoint?.status && (
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold ${getCheckpointBadgeClasses(
                  checkpoint.status
                )}`}
              >
                {checkpoint.status}
              </span>
            )}
            {statusData?.cronRunId && (
              <span
                className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700"
                title={`cronRunId: ${statusData.cronRunId}`}
              >
                run: {statusData.cronRunId}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Live checkpoint &amp; per-user <code>AutoRechargeLog</code> status
            from{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
              GET /api/v3/taskRunner/getAutoRechargeStatus
            </code>
            {lastUpdatedAt && (
              <span className="ml-2 font-mono text-[11px] text-slate-500">
                (updated {formatTime(lastUpdatedAt)})
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Scope toggle */}
          <div
            role="group"
            aria-label="Run scope filter"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
          >
            <button
              type="button"
              onClick={() => onScopeChange("latest")}
              className={`min-h-8 rounded-md px-2.5 text-xs font-medium transition ${
                scopeFilter === "latest"
                  ? "bg-white text-teal-800 shadow-xs ring-1 ring-slate-200"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Latest Run
            </button>
            <button
              type="button"
              onClick={() => onScopeChange("all")}
              className={`min-h-8 rounded-md px-2.5 text-xs font-medium transition ${
                scopeFilter === "all"
                  ? "bg-white text-teal-800 shadow-xs ring-1 ring-slate-200"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              All Runs
            </button>
          </div>

          {/* Status dropdown */}
          <label className="sr-only" htmlFor="cron-status-filter">
            Filter logs by status
          </label>
          <select
            id="cron-status-filter"
            value={statusFilter}
            onChange={(e) =>
              onStatusFilterChange(e.target.value as StatusValueFilter)
            }
            className="min-h-9 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
          >
            {LOG_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {/* Auto-Poll toggle */}
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 select-none">
            <input
              type="checkbox"
              checked={autoPoll}
              onChange={(e) => onAutoPollChange(e.target.checked)}
              className="h-3.5 w-3.5 accent-teal-700"
            />
            <span>Auto-Poll (3s)</span>
          </label>

          {/* Refresh button */}
          <button
            type="button"
            onClick={onRefresh}
            disabled={disabled}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Refresh Status
          </button>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Checkpoint & Progress Bar */}
      {checkpoint && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
              <span>
                Processed:{" "}
                <strong className="text-slate-900">
                  {totalProcessed} / {totalEligible}
                </strong>
                {totalEligible > 0 && (
                  <span className="ml-1 text-slate-500">({progressPct}%)</span>
                )}
              </span>
              <span className="text-emerald-800">
                Success: <strong>{checkpoint.successCount ?? 0}</strong>
              </span>
              <span className="text-rose-800">
                Failed: <strong>{checkpoint.failureCount ?? 0}</strong>
              </span>
              <span className="text-slate-700">
                Skipped: <strong>{checkpoint.skippedCount ?? 0}</strong>
              </span>
            </div>

            {checkpoint.lastProcessedUserId && (
              <span className="text-[11px] text-slate-600">
                Last user:{" "}
                <strong className="text-slate-800">
                  {formatUserLabel(checkpoint.lastProcessedUserId).name}
                </strong>
              </span>
            )}
          </div>

          <progress
            value={totalEligible > 0 ? totalProcessed : 0}
            max={totalEligible > 0 ? totalEligible : 1}
            aria-label="Cron processing progress"
            className="mt-2 h-2 w-full overflow-hidden rounded-full accent-teal-700"
          />

          {failedRecords.length > 0 && (
            <div className="mt-2.5 rounded-lg border border-rose-200 bg-rose-50/80 px-3 py-2 text-xs text-rose-900">
              <span className="font-semibold">
                Checkpoint failedRecords ({failedRecords.length}):
              </span>
              <ul className="mt-1 space-y-0.5">
                {failedRecords.map((rec, idx) => {
                  const userInfo = formatUserLabel(rec._userId);
                  const detail =
                    rec.failureReason || rec.reason || rec.error || "Failed";
                  return (
                    <li key={`${userInfo.name}-${idx}`} className="font-mono text-[11px]">
                      • {userInfo.name}
                      {userInfo.phone ? ` (${userInfo.phone})` : ""}:{" "}
                      {String(detail)}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Summary Counts Pills */}
      {summary && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums">
            <span className="rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-800">
              total: {summary.total}
            </span>
            <span className="rounded-md bg-indigo-50 px-2 py-1 font-semibold text-indigo-900">
              INITIATED: {summary.initiated}
            </span>
            <span className="rounded-md bg-sky-50 px-2 py-1 font-semibold text-sky-900">
              PAYMENT_CREATED: {summary.paymentCreated}
            </span>
            <span className="rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-900">
              SUCCESS: {summary.success}
            </span>
            <span className="rounded-md bg-rose-50 px-2 py-1 font-semibold text-rose-900">
              FAILED: {summary.failed}
            </span>
            <span className="rounded-md bg-amber-50 px-2 py-1 font-semibold text-amber-950">
              UNKNOWN: {summary.unknown}
            </span>
            <span className="rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-700">
              SKIPPED: {summary.skipped}
            </span>
          </div>

          <p className="text-[11px] text-slate-500">
            <code>PAYMENT_CREATED</code> = awaiting Razorpay debit/webhook;{" "}
            <code>SUCCESS</code> = wallet credited.
          </p>
        </div>
      )}

      {/* AutoRechargeLog Records Table */}
      <div className="mt-3">
        {loading && !statusData ? (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-200 bg-slate-50 py-8 text-xs text-slate-600">
            <Loader2
              className="h-4 w-4 animate-spin text-teal-700"
              aria-hidden="true"
            />
            <span>Loading cron progress…</span>
          </div>
        ) : records.length === 0 ? (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-xs text-slate-600">
            <CheckCircle2 className="h-4 w-4 text-slate-400" aria-hidden="true" />
            <span>
              No <code>AutoRechargeLog</code> entries match the current filter.
            </span>
          </div>
        ) : (
          <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <caption className="sr-only">
                Auto-recharge log entries for the selected scope and status
              </caption>
              <thead className="sticky top-0 bg-slate-100 text-[11px] font-semibold tracking-wide text-slate-700 uppercase">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    User
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Qty / Amt
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Balance
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Razorpay IDs
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Time / Error
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {records.map((entry, idx) => {
                  const user = formatUserLabel(entry._userId);
                  return (
                    <tr
                      key={entry._id ?? `${user.name}-${idx}`}
                      className="align-top hover:bg-slate-50/70"
                    >
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">
                          {user.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-600">
                          {user.phone && <span>{user.phone}</span>}
                          {user.meta?.isMandateActive !== undefined && (
                            <span
                              className={`rounded px-1 py-0.5 text-[10px] font-semibold ${
                                user.meta.isMandateActive
                                  ? "bg-emerald-50 text-emerald-800"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {user.meta.isMandateActive
                                ? "mandate active"
                                : "no mandate"}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${getLogStatusClasses(
                            entry.status
                          )}`}
                        >
                          {entry.status}
                        </span>
                      </td>

                      <td className="px-3 py-2.5 font-mono tabular-nums text-slate-800">
                        <div>{entry.quantity ?? "—"} L</div>
                        <div className="text-[11px] text-slate-500">
                          ₹{entry.amount ?? "—"}
                        </div>
                      </td>

                      <td className="px-3 py-2.5 font-mono tabular-nums text-slate-800">
                        {entry.balanceBefore !== null &&
                        entry.balanceBefore !== undefined ? (
                          <span>
                            {entry.balanceBefore} →{" "}
                            <strong>{entry.balanceAfter ?? "—"}</strong> L
                          </span>
                        ) : (
                          <span>
                            {user.meta?.balance !== undefined
                              ? `${user.meta.balance} L`
                              : "—"}
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                        {entry.razorpayOrderId && (
                          <div className="truncate max-w-36" title={entry.razorpayOrderId}>
                            ord: {entry.razorpayOrderId}
                          </div>
                        )}
                        {entry.razorpayPaymentId && (
                          <div className="truncate max-w-36" title={entry.razorpayPaymentId}>
                            pay: {entry.razorpayPaymentId}
                          </div>
                        )}
                        {!entry.razorpayOrderId && !entry.razorpayPaymentId && "—"}
                      </td>

                      <td className="px-3 py-2.5 text-[11px] text-slate-600">
                        <div className="font-mono tabular-nums">
                          {formatTime(entry.attemptedAt)}
                          {entry.completedAt
                            ? ` → ${formatTime(entry.completedAt)}`
                            : ""}
                        </div>
                        {(entry.failureCode || entry.failureReason) && (
                          <div className="mt-1 rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[11px] text-rose-800">
                            {entry.failureCode ? `[${entry.failureCode}] ` : ""}
                            {entry.failureReason ?? ""}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
