"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Database,
  Loader2,
  Play,
  RefreshCw,
  Server,
  ShieldAlert,
  Users,
} from "lucide-react";
import {
  DEFAULT_API_BASE_URL,
  DEFAULT_QA_PHONE,
  STORAGE_KEYS,
  callTaskRunner,
  isValidHttpUrl,
  sanitizeBaseUrl,
} from "@/lib/autopay-client";
import { useLocalStorageString } from "@/lib/use-local-storage";
import type {
  ActionId,
  ActivityLogEntry,
  AutoRechargeStatusResponse,
  ClearLogsData,
  ProxyCallResult,
  UpdateBalanceData,
  WabaUser,
} from "@/types/autopay";
import { ActivityLogPanel } from "./ActivityLogPanel";
import { ConfirmAllUsersDialog } from "./ConfirmAllUsersDialog";
import {
  CronProgressPanel,
  type StatusScopeFilter,
  type StatusValueFilter,
} from "./CronProgressPanel";

const AUTO_RECHARGE_THRESHOLD_LITRES = 5;
const AUTO_POLL_INTERVAL_MS = 3000;

interface StepFeedback {
  tone: "success" | "error" | "warning";
  status: number | null;
  message: string;
}

function parseSignedAmount(raw: string): {
  amount: number | null;
  error: string | null;
} {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) {
    return {
      amount: null,
      error: "Enter a delta such as +10 or -10.",
    };
  }
  if (!/^[+-]?\d+(\.\d+)?$/.test(cleaned)) {
    return {
      amount: null,
      error: "Invalid number. Use format like +10, -10, or -5.5.",
    };
  }
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed === 0) {
    return {
      amount: null,
      error: "Amount must be non-zero (e.g. +10 or -10).",
    };
  }
  return { amount: parsed, error: null };
}

function buildStatusEndpoint(
  scope: StatusScopeFilter,
  statusFilter: StatusValueFilter
): string {
  const params = new URLSearchParams();
  if (scope === "all") {
    params.set("scope", "all");
  }
  if (statusFilter !== "ALL") {
    params.set("status", statusFilter);
  }
  const qs = params.toString();
  return qs
    ? `/api/v3/taskRunner/getAutoRechargeStatus?${qs}`
    : "/api/v3/taskRunner/getAutoRechargeStatus";
}

function StepBanner({
  feedback,
  compact = false,
}: {
  feedback: StepFeedback | null;
  compact?: boolean;
}) {
  if (!feedback) return null;

  const styles =
    feedback.tone === "success"
      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
      : feedback.tone === "warning"
        ? "border-amber-300 bg-amber-50 text-amber-950"
        : "border-rose-200 bg-rose-50 text-rose-900";

  const Icon =
    feedback.tone === "success"
      ? CheckCircle2
      : feedback.tone === "warning"
        ? AlertTriangle
        : AlertOctagon;

  return (
    <div
      role={feedback.tone === "error" ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-lg border px-3 py-2 ${
        compact ? "text-xs" : "mt-4 text-sm"
      } ${styles}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {feedback.status !== null && (
            <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] font-semibold ring-1 ring-black/10">
              {feedback.status === 0 ? "NETWORK" : `HTTP ${feedback.status}`}
            </span>
          )}
          <span className="font-medium break-words">{feedback.message}</span>
        </div>
      </div>
    </div>
  );
}

export function QaDashboard() {
  const baseUrlInputId = useId();
  const serverPanelId = useId();

  // Backend config state (persisted in localStorage)
  const [baseUrl, setBaseUrl] = useLocalStorageString(
    STORAGE_KEYS.baseUrl,
    DEFAULT_API_BASE_URL
  );
  const [viaProxyRaw, setViaProxyRaw] = useLocalStorageString(
    STORAGE_KEYS.viaProxy,
    "true"
  );
  const viaProxy = viaProxyRaw !== "false";
  const setViaProxy = (next: boolean) => setViaProxyRaw(String(next));
  const [serverPanelOpen, setServerPanelOpen] = useState<boolean>(false);

  // WABA users state
  const [users, setUsers] = useState<WabaUser[]>([]);
  const [usersLoading, setUsersLoading] = useState<boolean>(true);
  const [usersFeedback, setUsersFeedback] = useState<StepFeedback | null>(null);
  const [amountDrafts, setAmountDrafts] = useState<Record<string, string>>({});
  const [rowFeedback, setRowFeedback] = useState<Record<string, StepFeedback>>(
    {}
  );
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);

  // Cron progress state
  const [statusData, setStatusData] =
    useState<AutoRechargeStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState<boolean>(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusUpdatedAt, setStatusUpdatedAt] = useState<string | null>(null);
  const [scopeFilter, setScopeFilter] = useState<StatusScopeFilter>("latest");
  const [statusFilter, setStatusFilter] = useState<StatusValueFilter>("ALL");
  const [autoPoll, setAutoPoll] = useState<boolean>(false);
  const lastSuccessCountRef = useRef<number>(0);

  // Clear logs state
  const [confirmAllOpen, setConfirmAllOpen] = useState<boolean>(false);
  const [clearResult, setClearResult] = useState<ClearLogsData | null>(null);
  const [clearFeedback, setClearFeedback] = useState<StepFeedback | null>(null);

  // Trigger cron state
  const [cronConflict409, setCronConflict409] = useState<string | null>(null);
  const [cronFeedback, setCronFeedback] = useState<StepFeedback | null>(null);

  // Production 403 alert state
  const [productionAlert, setProductionAlert] = useState<{
    endpoint: string;
    message: string;
    timestamp: string;
  } | null>(null);

  // Execution log & in-flight state
  const [inFlight, setInFlight] = useState<ActionId | null>(null);
  const [activityLog, setActivityLog] = useState<ActivityLogEntry[]>([]);

  const baseUrlValid = useMemo(() => isValidHttpUrl(baseUrl), [baseUrl]);
  const isBusy = inFlight !== null;

  // Filter strictly for users whose lastName includes "WABA" (case-insensitive)
  const wabaUsers = useMemo(
    () =>
      users.filter((user) =>
        (user.lastName ?? "").toLowerCase().includes("waba")
      ),
    [users]
  );

  const appendActivityLog = useCallback(
    (entry: Omit<ActivityLogEntry, "id" | "timestamp">) => {
      const id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

      setActivityLog((prev) => [
        {
          ...entry,
          id,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ]);
    },
    []
  );

  const executeRunnerCall = useCallback(
    async <T,>(params: {
      label: string;
      method: "GET" | "POST";
      endpoint: string;
      payload?: Record<string, unknown>;
      overrideBaseUrl?: string;
      silentLog?: boolean;
    }): Promise<ProxyCallResult<T>> => {
      const cleanBase = sanitizeBaseUrl(params.overrideBaseUrl ?? baseUrl);
      const result = await callTaskRunner<T>({
        method: params.method,
        endpoint: params.endpoint,
        payload: params.payload,
        baseUrl: cleanBase,
        viaProxy,
      });

      const bodyMessage =
        typeof result.body?.message === "string"
          ? result.body.message
          : result.ok
            ? "Request succeeded"
            : `Request failed (HTTP ${result.status})`;

      if (result.isProductionForbidden) {
        setProductionAlert({
          endpoint: params.endpoint,
          message: bodyMessage,
          timestamp: new Date().toISOString(),
        });
      }

      if (!params.silentLog) {
        appendActivityLog({
          label: params.label,
          method: params.method,
          endpoint: params.endpoint,
          targetBaseUrl: cleanBase,
          viaProxy,
          requestPayload:
            params.method === "POST" ? (params.payload ?? {}) : null,
          status: result.status,
          latencyMs: result.latencyMs,
          ok: result.ok,
          is409: result.status === 409,
          is403: result.status === 403,
          isNetworkError: result.isNetworkError,
          message: bodyMessage,
          responseBody: result.body,
        });
      }

      return result;
    },
    [appendActivityLog, baseUrl, viaProxy]
  );

  const fetchWabaUsers = useCallback(
    async (options?: { overrideBaseUrl?: string; silentLog?: boolean }) => {
      const targetUrl = options?.overrideBaseUrl ?? baseUrl;
      if (!isValidHttpUrl(targetUrl)) {
        setUsersLoading(false);
        setUsersFeedback({
          tone: "error",
          status: null,
          message: "Configure a valid http:// or https:// Backend Base URL.",
        });
        return;
      }

      if (!options?.silentLog) {
        setUsersFeedback(null);
      }

      const res = await executeRunnerCall<WabaUser[]>({
        label: "Fetch WABA Users",
        method: "GET",
        endpoint: "/api/v3/taskRunner/getWabaUsers",
        overrideBaseUrl: targetUrl,
        silentLog: options?.silentLog,
      });

      if (
        res.ok &&
        res.body &&
        "data" in res.body &&
        Array.isArray(res.body.data)
      ) {
        const fetched = res.body.data as WabaUser[];
        setUsers(fetched);
        if (!options?.silentLog) {
          setUsersFeedback({
            tone: "success",
            status: res.status,
            message:
              (res.body.message as string) ||
              `Loaded ${fetched.length} WABA test user(s).`,
          });
        }
      } else if (!options?.silentLog) {
        setUsersFeedback({
          tone: "error",
          status: res.status,
          message:
            (res.body?.message as string) || "Failed to fetch WABA users.",
        });
      }
      setUsersLoading(false);
    },
    [baseUrl, executeRunnerCall]
  );

  const fetchCronStatus = useCallback(
    async (options?: {
      overrideBaseUrl?: string;
      scope?: StatusScopeFilter;
      status?: StatusValueFilter;
      silentLog?: boolean;
    }) => {
      const targetUrl = options?.overrideBaseUrl ?? baseUrl;
      const scope = options?.scope ?? scopeFilter;
      const status = options?.status ?? statusFilter;

      if (!isValidHttpUrl(targetUrl)) {
        setStatusLoading(false);
        setStatusError("Configure a valid http:// or https:// Backend Base URL.");
        return;
      }

      const endpoint = buildStatusEndpoint(scope, status);
      const res = await executeRunnerCall<AutoRechargeStatusResponse>({
        label: "Fetch Cron Progress",
        method: "GET",
        endpoint,
        overrideBaseUrl: targetUrl,
        silentLog: options?.silentLog,
      });

      if (res.ok && res.body) {
        const parsed = res.body as AutoRechargeStatusResponse;
        setStatusData(parsed);
        setStatusError(null);
        setStatusUpdatedAt(new Date().toISOString());

        const nextSuccessCount = parsed.summary?.success ?? 0;
        if (nextSuccessCount > lastSuccessCountRef.current) {
          lastSuccessCountRef.current = nextSuccessCount;
          void fetchWabaUsers({ overrideBaseUrl: targetUrl, silentLog: true });
        } else {
          lastSuccessCountRef.current = nextSuccessCount;
        }
      } else {
        setStatusError(
          (res.body?.message as string) ||
            "Failed to fetch auto-recharge cron status."
        );
      }
      setStatusLoading(false);
    },
    [baseUrl, executeRunnerCall, fetchWabaUsers, scopeFilter, statusFilter]
  );

  // Auto-load WABA users and cron status once on initial mount
  const didInitialFetch = useRef(false);
  useEffect(() => {
    if (didInitialFetch.current) return;
    didInitialFetch.current = true;
    void fetchWabaUsers();
    void fetchCronStatus();
  }, [fetchWabaUsers, fetchCronStatus]);

  // Background auto-polling every 3s when enabled
  useEffect(() => {
    if (!autoPoll || !baseUrlValid) return;

    const timer = window.setInterval(() => {
      void fetchCronStatus({ silentLog: true });
    }, AUTO_POLL_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [autoPoll, baseUrlValid, fetchCronStatus]);

  async function handleReloadAll(overrideBaseUrl?: string) {
    if (isBusy) return;
    setInFlight("fetchUsers");
    setUsersLoading(true);
    setStatusLoading(true);
    try {
      await Promise.all([
        fetchWabaUsers({ overrideBaseUrl }),
        fetchCronStatus({ overrideBaseUrl }),
      ]);
    } finally {
      setInFlight(null);
    }
  }

  async function handleRefreshUsersClick(overrideBaseUrl?: string) {
    if (isBusy) return;
    setInFlight("fetchUsers");
    setUsersLoading(true);
    try {
      await fetchWabaUsers({ overrideBaseUrl });
    } finally {
      setInFlight(null);
    }
  }

  async function handleRefreshStatusClick() {
    if (isBusy) return;
    setInFlight("fetchStatus");
    setStatusLoading(true);
    try {
      await fetchCronStatus();
    } finally {
      setInFlight(null);
    }
  }

  function handleScopeChange(nextScope: StatusScopeFilter) {
    setScopeFilter(nextScope);
    setStatusLoading(true);
    void fetchCronStatus({ scope: nextScope, status: statusFilter });
  }

  function handleStatusFilterChange(nextStatus: StatusValueFilter) {
    setStatusFilter(nextStatus);
    setStatusLoading(true);
    void fetchCronStatus({ scope: scopeFilter, status: nextStatus });
  }

  async function handleUpdateUserBalance(
    e: FormEvent<HTMLFormElement>,
    user: WabaUser
  ) {
    e.preventDefault();
    if (isBusy) return;

    if (!baseUrlValid) {
      setRowFeedback((prev) => ({
        ...prev,
        [user._id]: {
          tone: "error",
          status: null,
          message: "Configure a valid Backend Base URL first.",
        },
      }));
      return;
    }

    const rawDraft = amountDrafts[user._id] ?? "";
    const { amount, error } = parseSignedAmount(rawDraft);
    if (error || amount === null) {
      setRowFeedback((prev) => ({
        ...prev,
        [user._id]: {
          tone: "error",
          status: null,
          message: error ?? "Invalid amount.",
        },
      }));
      return;
    }

    setInFlight("updateBalance");
    setUpdatingUserId(user._id);
    setRowFeedback((prev) => {
      const next = { ...prev };
      delete next[user._id];
      return next;
    });

    try {
      const payload = {
        userId: user._id,
        amount,
      };

      const fullName =
        `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() ||
        user.phoneNumber;

      const res = await executeRunnerCall<UpdateBalanceData>({
        label: `Update Balance (${fullName})`,
        method: "POST",
        endpoint: "/api/v3/taskRunner/updateUserBalance",
        payload,
      });

      if (res.ok && res.body && "data" in res.body && res.body.data) {
        const updated = res.body.data as UpdateBalanceData;
        setUsers((prev) =>
          prev.map((item) =>
            item._id === user._id
              ? {
                  ...item,
                  balance: updated.balance,
                  rewardBalance: updated.rewardBalance,
                  lowBalanceDays: updated.lowBalanceDays,
                }
              : item
          )
        );
        setAmountDrafts((prev) => ({ ...prev, [user._id]: "" }));
        setRowFeedback((prev) => ({
          ...prev,
          [user._id]: {
            tone: "success",
            status: res.status,
            message: `Updated (${amount > 0 ? `+${amount}` : amount} L) → balance is now ${updated.balance} L.`,
          },
        }));
      } else {
        setRowFeedback((prev) => ({
          ...prev,
          [user._id]: {
            tone: "error",
            status: res.status,
            message:
              (res.body?.message as string) ||
              "Failed to update wallet balance.",
          },
        }));
      }
    } finally {
      setUpdatingUserId(null);
      setInFlight(null);
    }
  }

  async function handleConfirmClearAll() {
    setConfirmAllOpen(false);
    if (isBusy) return;

    if (!baseUrlValid) {
      setClearFeedback({
        tone: "error",
        status: null,
        message: "Configure a valid http:// or https:// Backend Base URL first.",
      });
      return;
    }

    setInFlight("clearLogs");
    setClearFeedback(null);

    try {
      const res = await executeRunnerCall<ClearLogsData>({
        label: "Clear AUTO_RECHARGE Logs (All Users)",
        method: "POST",
        endpoint: "/api/v3/taskRunner/clearAutoRechargeLogs",
        payload: {},
      });

      if (res.ok && res.body && "data" in res.body && res.body.data) {
        const data = res.body.data as ClearLogsData;
        setClearResult(data);
        setClearFeedback({
          tone: "success",
          status: res.status,
          message: `${(res.body.message as string) || "AUTO_RECHARGE logs cleared"} (deletedCount: ${data.deletedCount}).`,
        });
        void fetchCronStatus({ silentLog: true });
      } else {
        setClearFeedback({
          tone: "error",
          status: res.status,
          message:
            (res.body?.message as string) ||
            "Failed to clear AUTO_RECHARGE logs.",
        });
      }
    } finally {
      setInFlight(null);
    }
  }

  async function handleTriggerCronClick() {
    if (isBusy) return;

    if (!baseUrlValid) {
      setCronFeedback({
        tone: "error",
        status: null,
        message: "Configure a valid http:// or https:// Backend Base URL first.",
      });
      return;
    }

    setInFlight("triggerCron");
    setCronFeedback(null);
    setCronConflict409(null);

    try {
      const res = await executeRunnerCall<undefined>({
        label: "Trigger Auto-Recharge Cron",
        method: "POST",
        endpoint: "/api/v3/taskRunner/manualAutoRecharge",
        payload: {},
      });

      if (res.status === 409) {
        const msg =
          (res.body?.message as string) ||
          "Auto-recharge cron is already running";
        setCronConflict409(msg);
        setCronFeedback({
          tone: "warning",
          status: 409,
          message: msg,
        });
        setAutoPoll(true);
        void fetchCronStatus();
        return;
      }

      if (res.ok) {
        setCronFeedback({
          tone: "success",
          status: res.status,
          message:
            (res.body?.message as string) ||
            "Auto-recharge cron triggered manually in background",
        });
        setAutoPoll(true);
        void fetchCronStatus();
        return;
      }

      setCronFeedback({
        tone: "error",
        status: res.status,
        message:
          (res.body?.message as string) ||
          "Failed to trigger auto-recharge cron.",
      });
    } finally {
      setInFlight(null);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Prominent Non-Prod Safety Banner */}
      <div
        role="region"
        aria-label="Non-production environment warning"
        className="border-b-2 border-amber-500 bg-slate-950 px-4 py-2 text-amber-300"
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-semibold tracking-wide">
            <ShieldAlert
              className="h-4 w-4 shrink-0 text-amber-400"
              aria-hidden="true"
            />
            <span>NON-PRODUCTION QA TOOL ONLY</span>
          </div>
          <p className="text-slate-300">
            Production backends reject these endpoints with{" "}
            <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-amber-300">
              HTTP 403
            </code>
            . Cron safety filter targets test phone{" "}
            <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-amber-200">
              {DEFAULT_QA_PHONE}
            </code>
            .
          </p>
        </div>
      </div>

      {/* Sticky Header: Title + Server Config Toggle on Left, Primary Cron & Log Actions on Right */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 shadow-xs backdrop-blur">
        <div className="mx-auto max-w-7xl px-4 py-3.5 sm:px-6">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            {/* Left: App title + compact Server URL trigger */}
            <div className="flex items-start gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white shadow-sm">
                <RefreshCw className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                  Dearcows Autopay Auto-Recharge QA Console
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono ${
                      baseUrlValid
                        ? "border-slate-200 bg-slate-50 text-slate-700"
                        : "border-rose-300 bg-rose-50 text-rose-800"
                    }`}
                  >
                    <Server
                      className="h-3 w-3 text-teal-700"
                      aria-hidden="true"
                    />
                    {baseUrlValid
                      ? sanitizeBaseUrl(baseUrl)
                      : "Invalid Server URL"}
                    <span className="text-slate-400">•</span>
                    <span>{viaProxy ? "proxy" : "direct"}</span>
                  </span>

                  <button
                    type="button"
                    aria-expanded={serverPanelOpen}
                    aria-controls={serverPanelId}
                    onClick={() => setServerPanelOpen((prev) => !prev)}
                    className="inline-flex min-h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <span>Change Backend URL</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        serverPanelOpen ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Always-accessible Clear Logs & Trigger Cron Buttons */}
            <div className="flex flex-col gap-1.5 sm:items-end">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmAllOpen(true)}
                  disabled={isBusy}
                  title="POST /api/v3/taskRunner/clearAutoRechargeLogs ({}) — preserves mandate history"
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
                >
                  {inFlight === "clearLogs" ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Database className="h-4 w-4" aria-hidden="true" />
                  )}
                  Clear AUTO_RECHARGE Logs
                </button>

                <button
                  type="button"
                  onClick={() => void handleTriggerCronClick()}
                  disabled={isBusy}
                  title="POST /api/v3/taskRunner/manualAutoRecharge ({})"
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
                >
                  {inFlight === "triggerCron" ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Play className="h-4 w-4" aria-hidden="true" />
                  )}
                  Trigger Auto-Recharge Cron
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                <span>
                  Clear sends <code>{"{}"}</code> (mandates preserved)
                  {clearResult !== null && (
                    <>
                      {" "}
                      • Last deleted:{" "}
                      <strong className="font-mono text-slate-800">
                        {clearResult.deletedCount}
                      </strong>
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Collapsible Backend Base URL & Proxy Settings Drawer */}
          {serverPanelOpen && (
            <form
              id={serverPanelId}
              onSubmit={(e) => {
                e.preventDefault();
                setServerPanelOpen(false);
                void handleReloadAll();
              }}
              className="mt-3 flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-end"
            >
              <div className="flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={baseUrlInputId}
                    className="text-xs font-semibold text-slate-700"
                  >
                    Backend Base URL (persisted in localStorage)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setBaseUrl("http://localhost:8080");
                        void handleReloadAll("http://localhost:8080");
                      }}
                      className={`min-h-6 rounded px-2 py-0.5 text-[11px] font-medium transition disabled:opacity-50 ${
                        sanitizeBaseUrl(baseUrl) === "http://localhost:8080"
                          ? "bg-teal-700 text-white"
                          : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      Local :8080
                    </button>
                    {DEFAULT_API_BASE_URL !== "http://localhost:8080" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setBaseUrl(DEFAULT_API_BASE_URL);
                          void handleReloadAll(DEFAULT_API_BASE_URL);
                        }}
                        className={`min-h-6 rounded px-2 py-0.5 text-[11px] font-medium transition disabled:opacity-50 ${
                          sanitizeBaseUrl(baseUrl) ===
                          sanitizeBaseUrl(DEFAULT_API_BASE_URL)
                            ? "bg-teal-700 text-white"
                            : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        Env Default
                      </button>
                    )}
                  </div>
                </div>
                <input
                  id={baseUrlInputId}
                  type="url"
                  inputMode="url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder="http://localhost:8080"
                  aria-invalid={!baseUrlValid}
                  className={`mt-1.5 min-h-9 w-full rounded-lg border px-3 py-1 font-mono text-sm text-slate-900 shadow-xs ${
                    baseUrlValid
                      ? "border-slate-300 bg-white"
                      : "border-rose-500 bg-rose-50"
                  }`}
                />
              </div>

              <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 select-none">
                <input
                  type="checkbox"
                  checked={viaProxy}
                  onChange={(e) => setViaProxy(e.target.checked)}
                  className="h-4 w-4 accent-teal-700"
                />
                <span>Use Next.js Proxy</span>
              </label>

              <button
                type="submit"
                disabled={isBusy || !baseUrlValid}
                className="min-h-9 rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Apply &amp; Load
              </button>
            </form>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        {/* Explicit HTTP 403 Production Block Alert */}
        {productionAlert && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-start justify-between gap-3 rounded-xl border-2 border-rose-500 bg-rose-50 p-4 text-rose-950 shadow-sm"
          >
            <div className="flex items-start gap-3">
              <AlertOctagon
                className="mt-0.5 h-5 w-5 shrink-0 text-rose-600"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-sm font-bold text-rose-900">
                  HTTP 403 Forbidden — Non-Prod Guardrail Triggered
                </h2>
                <p className="mt-1 text-sm text-rose-800">
                  Endpoint{" "}
                  <code className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-xs">
                    {productionAlert.endpoint}
                  </code>{" "}
                  returned <strong>403</strong>:{" "}
                  <span>{productionAlert.message}</span>. Ensure the target
                  server is non-production (and{" "}
                  <code className="rounded bg-rose-100 px-1 py-0.5 font-mono text-xs">
                    WA_TEST_MODE !== &apos;false&apos;
                  </code>{" "}
                  for WABA users).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setProductionAlert(null)}
              className="min-h-8 rounded-md border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Inline Status Banners for Header Actions (Clear Logs + Trigger Cron + 409) */}
        {(clearFeedback || cronFeedback || cronConflict409) && (
          <div className="mb-5 space-y-2.5">
            {cronConflict409 && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-xl border border-amber-400 bg-amber-50 p-3.5 text-amber-950"
              >
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
                  aria-hidden="true"
                />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-amber-200 px-2 py-0.5 font-mono text-xs font-bold text-amber-950">
                      409 Already Running
                    </span>
                    <span className="text-sm font-semibold">
                      {cronConflict409}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-amber-900">
                    Wait for the active background cron run to finish before
                    re-triggering. Auto-Poll is active below.
                  </p>
                </div>
              </div>
            )}

            <div className="grid gap-2.5 sm:grid-cols-2">
              {clearFeedback && <StepBanner feedback={clearFeedback} compact />}
              {cronFeedback && !cronConflict409 && (
                <StepBanner feedback={cronFeedback} compact />
              )}
            </div>
          </div>
        )}

        {/* Main 2-column layout: Cron Progress + WABA Users on Left, Activity Log on Right */}
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className="space-y-6">
            <CronProgressPanel
              statusData={statusData}
              loading={statusLoading || inFlight === "fetchStatus"}
              errorMessage={statusError}
              lastUpdatedAt={statusUpdatedAt}
              scopeFilter={scopeFilter}
              statusFilter={statusFilter}
              autoPoll={autoPoll}
              disabled={isBusy}
              onScopeChange={handleScopeChange}
              onStatusFilterChange={handleStatusFilterChange}
              onAutoPollChange={setAutoPoll}
              onRefresh={() => void handleRefreshStatusClick()}
            />

            <section
              aria-labelledby="waba-users-heading"
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2
                      id="waba-users-heading"
                      className="text-base font-semibold text-slate-900"
                    >
                      WABA Test Users &amp; Wallet Balances
                    </h2>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-700 tabular-nums">
                      {wabaUsers.length} user{wabaUsers.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    Accounts whose <code>lastName</code> includes{" "}
                    <code>&quot;WABA&quot;</code> (case-insensitive) via{" "}
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
                      GET /api/v3/taskRunner/getWabaUsers
                    </code>
                    . Enter <code>+amount</code> or <code>-amount</code> per
                    user (cron triggers at{" "}
                    <code className="rounded bg-amber-50 px-1 font-mono text-xs font-semibold text-amber-900">
                      &lt;= {AUTO_RECHARGE_THRESHOLD_LITRES} L
                    </code>
                    ).
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleRefreshUsersClick()}
                  disabled={isBusy}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {inFlight === "fetchUsers" || usersLoading ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  )}
                  Refresh Users
                </button>
              </div>

              <StepBanner feedback={usersFeedback} />

              <div className="mt-5">
                {usersLoading && users.length === 0 ? (
                  <div className="flex items-center justify-center gap-2.5 rounded-xl border border-dashed border-slate-200 bg-slate-50 py-10 text-sm text-slate-600">
                    <Loader2
                      className="h-4 w-4 animate-spin text-teal-700"
                      aria-hidden="true"
                    />
                    <span>Loading WABA test users…</span>
                  </div>
                ) : wabaUsers.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center">
                    <Users
                      className="h-6 w-6 text-slate-400"
                      aria-hidden="true"
                    />
                    <p className="mt-2 text-sm font-medium text-slate-700">
                      No WABA users loaded
                    </p>
                    <p className="mt-1 max-w-md text-xs text-slate-500">
                      Verify the Backend Base URL is running in non-production
                      with <code>WA_TEST_MODE !== &apos;false&apos;</code> and
                      test accounts whose <code>lastName</code> matches{" "}
                      <code>/WABA/i</code>, then click Refresh Users.
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {wabaUsers.map((user) => {
                      const fullName =
                        `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() ||
                        "Unnamed User";
                      const isEligible =
                        user.balance <= AUTO_RECHARGE_THRESHOLD_LITRES;
                      const inputId = `delta-${user._id}`;
                      const hintId = `delta-hint-${user._id}`;
                      const feedback = rowFeedback[user._id];
                      const isRowUpdating = updatingUserId === user._id;

                      return (
                        <li
                          key={user._id}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                        >
                          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                            {/* User identity & balance metrics */}
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-slate-900">
                                  {fullName}
                                </span>
                                <span className="rounded bg-slate-200/80 px-2 py-0.5 font-mono text-xs font-medium text-slate-800">
                                  {user.phoneNumber}
                                </span>
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                    isEligible
                                      ? "bg-emerald-100 text-emerald-900"
                                      : "bg-amber-100 text-amber-900"
                                  }`}
                                >
                                  {isEligible
                                    ? `<= ${AUTO_RECHARGE_THRESHOLD_LITRES} L (Auto-Recharge Eligible)`
                                    : `> ${AUTO_RECHARGE_THRESHOLD_LITRES} L`}
                                </span>
                              </div>

                              <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                                <div>
                                  <dt className="inline text-slate-500">
                                    balance:{" "}
                                  </dt>
                                  <dd className="inline font-mono text-sm font-bold text-slate-900 tabular-nums">
                                    {user.balance} L
                                  </dd>
                                </div>
                                <div>
                                  <dt className="inline text-slate-500">
                                    reward:{" "}
                                  </dt>
                                  <dd className="inline font-mono font-semibold text-slate-800 tabular-nums">
                                    {user.rewardBalance} L
                                  </dd>
                                </div>
                                <div>
                                  <dt className="inline text-slate-500">
                                    regularQty:{" "}
                                  </dt>
                                  <dd className="inline font-mono font-semibold text-slate-800 tabular-nums">
                                    {user.regularQuantity ?? "—"}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="inline text-slate-500">
                                    deliveryType:{" "}
                                  </dt>
                                  <dd className="inline font-mono font-semibold text-slate-800">
                                    {user.deliveryType ?? "—"}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="inline text-slate-500">
                                    lowBalanceDays:{" "}
                                  </dt>
                                  <dd className="inline font-mono font-semibold text-slate-800 tabular-nums">
                                    {user.lowBalanceDays}
                                  </dd>
                                </div>
                                <div className="max-w-full truncate">
                                  <dt className="inline text-slate-500">
                                    _id:{" "}
                                  </dt>
                                  <dd
                                    className="inline font-mono text-[11px] text-slate-600"
                                    title={user._id}
                                  >
                                    {user._id}
                                  </dd>
                                </div>
                              </dl>
                            </div>

                            {/* Per-user signed balance delta text input */}
                            <form
                              onSubmit={(e) =>
                                void handleUpdateUserBalance(e, user)
                              }
                              className="flex shrink-0 flex-col gap-1.5 sm:flex-row sm:items-end"
                            >
                              <div>
                                <label
                                  htmlFor={inputId}
                                  className="block text-[11px] font-semibold text-slate-700"
                                >
                                  Modify Balance (L)
                                </label>
                                <span id={hintId} className="sr-only">
                                  Enter a positive or negative delta in litres,
                                  such as +10 or -10
                                </span>
                                <input
                                  id={inputId}
                                  type="text"
                                  inputMode="decimal"
                                  autoCorrect="off"
                                  autoCapitalize="off"
                                  spellCheck={false}
                                  aria-describedby={hintId}
                                  placeholder="+10 or -10"
                                  value={amountDrafts[user._id] ?? ""}
                                  onChange={(e) =>
                                    setAmountDrafts((prev) => ({
                                      ...prev,
                                      [user._id]: e.target.value,
                                    }))
                                  }
                                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 shadow-xs sm:w-36"
                                />
                              </div>

                              <button
                                type="submit"
                                disabled={isBusy}
                                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {isRowUpdating && (
                                  <Loader2
                                    className="h-3.5 w-3.5 animate-spin"
                                    aria-hidden="true"
                                  />
                                )}
                                Update Balance
                              </button>
                            </form>
                          </div>

                          {feedback && (
                            <div
                              role={
                                feedback.tone === "error" ? "alert" : "status"
                              }
                              className={`mt-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                                feedback.tone === "success"
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                                  : "border-rose-200 bg-rose-50 text-rose-900"
                              }`}
                            >
                              {feedback.tone === "success" ? (
                                <CheckCircle2
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                              ) : (
                                <AlertOctagon
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              {feedback.status !== null && (
                                <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] font-semibold ring-1 ring-black/10">
                                  {feedback.status === 0
                                    ? "NETWORK"
                                    : `HTTP ${feedback.status}`}
                                </span>
                              )}
                              <span>{feedback.message}</span>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          </div>

          {/* Right/Bottom Panel: Execution Activity Log */}
          <ActivityLogPanel
            entries={activityLog}
            onClearHistory={() => setActivityLog([])}
          />
        </div>
      </main>

      <ConfirmAllUsersDialog
        open={confirmAllOpen}
        onConfirm={() => void handleConfirmClearAll()}
        onCancel={() => setConfirmAllOpen(false)}
      />
    </div>
  );
}
