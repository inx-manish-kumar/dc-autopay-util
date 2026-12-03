"use client";

import { FormEvent, useId, useMemo, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldAlert,
  User,
  Wallet,
} from "lucide-react";
import {
  DEFAULT_API_BASE_URL,
  DEFAULT_QA_PHONE,
  STORAGE_KEYS,
  isValidHttpUrl,
  postTaskRunner,
  sanitizeBaseUrl,
} from "@/lib/autopay-client";
import { useLocalStorageString } from "@/lib/use-local-storage";
import type {
  ActionId,
  ActivityLogEntry,
  ClearLogsData,
  ClearScope,
  LookupMode,
  ProxyCallResult,
  UpdateBalanceData,
  UserTargetPayload,
} from "@/types/autopay";
import { ActivityLogPanel } from "./ActivityLogPanel";
import { ConfirmAllUsersDialog } from "./ConfirmAllUsersDialog";

const BALANCE_PRESETS = [-10, -5, 5, 10] as const;
const AUTO_RECHARGE_THRESHOLD_LITRES = 5;

interface StepFeedback {
  tone: "success" | "error" | "warning";
  status: number | null;
  message: string;
}

function buildTargetPayload(
  lookupMode: LookupMode,
  phoneNumber: string,
  userId: string
): { payload: UserTargetPayload; validationError: string | null } {
  const cleanPhone = phoneNumber.trim();
  const cleanUserId = userId.trim();

  if (lookupMode === "phoneNumber") {
    if (!cleanPhone) {
      return {
        payload: {},
        validationError:
          "Enter a Phone Number in the Target User Context Bar (or switch lookup mode).",
      };
    }
    return { payload: { phoneNumber: cleanPhone }, validationError: null };
  }

  if (lookupMode === "userId") {
    if (!cleanUserId) {
      return {
        payload: {},
        validationError:
          "Enter a User ID in the Target User Context Bar (or switch lookup mode).",
      };
    }
    return { payload: { userId: cleanUserId }, validationError: null };
  }

  if (!cleanPhone && !cleanUserId) {
    return {
      payload: {},
      validationError:
        "Enter at least a Phone Number or User ID in the Target User Context Bar.",
    };
  }

  const payload: UserTargetPayload = {};
  if (cleanPhone) payload.phoneNumber = cleanPhone;
  if (cleanUserId) payload.userId = cleanUserId;
  return { payload, validationError: null };
}

function StepBanner({ feedback }: { feedback: StepFeedback | null }) {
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
      className={`mt-4 flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm ${styles}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {feedback.status !== null && (
            <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-xs font-semibold ring-1 ring-black/10">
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
  const phoneInputId = useId();
  const userIdInputId = useId();
  const amountInputId = useId();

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

  // Target user context state (persisted in localStorage)
  const [lookupModeRaw, setLookupModeRaw] = useLocalStorageString(
    STORAGE_KEYS.lookupMode,
    "phoneNumber"
  );
  const lookupMode: LookupMode =
    lookupModeRaw === "userId" || lookupModeRaw === "both"
      ? lookupModeRaw
      : "phoneNumber";
  const setLookupMode = (next: LookupMode) => setLookupModeRaw(next);
  const [phoneNumber, setPhoneNumber] = useLocalStorageString(
    STORAGE_KEYS.phoneNumber,
    DEFAULT_QA_PHONE
  );
  const [userId, setUserId] = useLocalStorageString(STORAGE_KEYS.userId, "");

  // Step 1 state
  const [amountInput, setAmountInput] = useState<string>("-10");
  const [walletData, setWalletData] = useState<UpdateBalanceData | null>(null);
  const [step1Feedback, setStep1Feedback] = useState<StepFeedback | null>(null);

  // Step 2 state
  const [clearScope, setClearScope] = useState<ClearScope>("selected");
  const [confirmAllOpen, setConfirmAllOpen] = useState<boolean>(false);
  const [clearResult, setClearResult] = useState<ClearLogsData | null>(null);
  const [step2Feedback, setStep2Feedback] = useState<StepFeedback | null>(null);

  // Step 3 state
  const [cronConflict409, setCronConflict409] = useState<string | null>(null);
  const [step3Feedback, setStep3Feedback] = useState<StepFeedback | null>(null);

  // Reset & Re-run state
  const [resetFlowStatus, setResetFlowStatus] = useState<string | null>(null);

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

  const targetUserPreview = useMemo(() => {
    return buildTargetPayload(lookupMode, phoneNumber, userId);
  }, [lookupMode, phoneNumber, userId]);

  function appendActivityLog(entry: Omit<ActivityLogEntry, "id" | "timestamp">) {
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
  }

  async function executeRunnerCall<T>(params: {
    label: string;
    endpoint: string;
    payload: Record<string, unknown>;
  }): Promise<ProxyCallResult<T>> {
    const cleanBase = sanitizeBaseUrl(baseUrl);
    const result = await postTaskRunner<T>({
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

    appendActivityLog({
      label: params.label,
      method: "POST",
      endpoint: params.endpoint,
      targetBaseUrl: cleanBase,
      viaProxy,
      requestPayload: params.payload,
      status: result.status,
      latencyMs: result.latencyMs,
      ok: result.ok,
      is409: result.status === 409,
      is403: result.status === 403,
      isNetworkError: result.isNetworkError,
      message: bodyMessage,
      responseBody: result.body,
    });

    return result;
  }

  async function handleUpdateBalance(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isBusy) return;

    if (!baseUrlValid) {
      setStep1Feedback({
        tone: "error",
        status: null,
        message: "Configure a valid http:// or https:// Backend Base URL first.",
      });
      return;
    }

    const { payload: targetPayload, validationError } = targetUserPreview;
    if (validationError) {
      setStep1Feedback({
        tone: "error",
        status: null,
        message: validationError,
      });
      return;
    }

    const parsedAmount = Number(amountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount === 0) {
      setStep1Feedback({
        tone: "error",
        status: null,
        message: "Enter a non-zero numeric delta in litres (e.g. -10 or +5).",
      });
      return;
    }

    setInFlight("updateBalance");
    setStep1Feedback(null);

    try {
      const requestPayload = {
        ...targetPayload,
        amount: parsedAmount,
      };

      const res = await executeRunnerCall<UpdateBalanceData>({
        label: "Update User Balance",
        endpoint: "/api/v3/taskRunner/updateUserBalance",
        payload: requestPayload,
      });

      if (res.ok && res.body && "data" in res.body && res.body.data) {
        const data = res.body.data as UpdateBalanceData;
        setWalletData(data);
        setStep1Feedback({
          tone: "success",
          status: res.status,
          message:
            (res.body.message as string) || "Wallet balance updated successfully.",
        });
      } else {
        setStep1Feedback({
          tone: "error",
          status: res.status,
          message:
            (res.body?.message as string) ||
            "Failed to update wallet balance.",
        });
      }
    } finally {
      setInFlight(null);
    }
  }

  async function runClearLogs(scope: ClearScope): Promise<boolean> {
    if (!baseUrlValid) {
      setStep2Feedback({
        tone: "error",
        status: null,
        message: "Configure a valid http:// or https:// Backend Base URL first.",
      });
      return false;
    }

    let requestPayload: Record<string, unknown> = {};
    if (scope === "selected") {
      const { payload, validationError } = targetUserPreview;
      if (validationError) {
        setStep2Feedback({
          tone: "error",
          status: null,
          message: validationError,
        });
        return false;
      }
      requestPayload = { ...payload };
    }

    setStep2Feedback(null);

    const res = await executeRunnerCall<ClearLogsData>({
      label:
        scope === "all"
          ? "Clear AUTO_RECHARGE Logs (All Users)"
          : "Clear AUTO_RECHARGE Logs (Selected User)",
      endpoint: "/api/v3/taskRunner/clearAutoRechargeLogs",
      payload: requestPayload,
    });

    if (res.ok && res.body && "data" in res.body && res.body.data) {
      setClearResult(res.body.data as ClearLogsData);
      setStep2Feedback({
        tone: "success",
        status: res.status,
        message:
          (res.body.message as string) || "AUTO_RECHARGE logs cleared.",
      });
      return true;
    }

    setStep2Feedback({
      tone: "error",
      status: res.status,
      message:
        (res.body?.message as string) || "Failed to clear AUTO_RECHARGE logs.",
    });
    return false;
  }

  async function handleClearLogsSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isBusy) return;

    if (clearScope === "all") {
      setConfirmAllOpen(true);
      return;
    }

    setInFlight("clearLogs");
    try {
      await runClearLogs("selected");
    } finally {
      setInFlight(null);
    }
  }

  async function handleConfirmClearAll() {
    setConfirmAllOpen(false);
    if (isBusy) return;
    setInFlight("clearLogs");
    try {
      await runClearLogs("all");
    } finally {
      setInFlight(null);
    }
  }

  async function runTriggerCron(): Promise<boolean> {
    if (!baseUrlValid) {
      setStep3Feedback({
        tone: "error",
        status: null,
        message: "Configure a valid http:// or https:// Backend Base URL first.",
      });
      return false;
    }

    setStep3Feedback(null);
    setCronConflict409(null);

    const res = await executeRunnerCall<undefined>({
      label: "Trigger Auto-Recharge Cron",
      endpoint: "/api/v3/taskRunner/manualAutoRecharge",
      payload: {},
    });

    if (res.status === 409) {
      const msg =
        (res.body?.message as string) || "Auto-recharge cron is already running";
      setCronConflict409(msg);
      setStep3Feedback({
        tone: "warning",
        status: 409,
        message: msg,
      });
      return false;
    }

    if (res.ok) {
      setStep3Feedback({
        tone: "success",
        status: res.status,
        message:
          (res.body?.message as string) ||
          "Auto-recharge cron triggered manually in background",
      });
      return true;
    }

    setStep3Feedback({
      tone: "error",
      status: res.status,
      message:
        (res.body?.message as string) || "Failed to trigger auto-recharge cron.",
    });
    return false;
  }

  async function handleTriggerCronClick() {
    if (isBusy) return;
    setInFlight("triggerCron");
    try {
      await runTriggerCron();
    } finally {
      setInFlight(null);
    }
  }

  async function handleResetAndRerun() {
    if (isBusy) return;

    if (!baseUrlValid) {
      setResetFlowStatus(
        "Stopped: enter a valid http:// or https:// Backend Base URL first."
      );
      return;
    }

    if (targetUserPreview.validationError) {
      setStep2Feedback({
        tone: "error",
        status: null,
        message: targetUserPreview.validationError,
      });
      setResetFlowStatus(
        "Stopped: target user identifier is required to clear logs safely."
      );
      return;
    }

    setInFlight("resetAndRerun");
    setResetFlowStatus("Step 1/2: Clearing AUTO_RECHARGE logs for target user...");

    try {
      const cleared = await runClearLogs("selected");
      if (!cleared) {
        setResetFlowStatus(
          "Stopped after Step 1/2: clearAutoRechargeLogs did not succeed."
        );
        return;
      }

      setResetFlowStatus("Step 2/2: Triggering manualAutoRecharge cron...");
      const triggered = await runTriggerCron();
      if (triggered) {
        setResetFlowStatus(
          "Completed: logs cleared for target user and auto-recharge cron triggered."
        );
      } else {
        setResetFlowStatus(
          "Step 1/2 cleared logs, but Step 2/2 cron trigger returned non-200 (check Step 3 & log)."
        );
      }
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
        className="border-b-2 border-amber-500 bg-slate-950 px-4 py-2.5 text-amber-300"
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
          <div className="flex items-center gap-2 font-semibold tracking-wide">
            <ShieldAlert
              className="h-4 w-4 shrink-0 text-amber-400"
              aria-hidden="true"
            />
            <span>NON-PRODUCTION QA TOOL ONLY</span>
          </div>
          <p className="text-slate-300">
            Internal Dearcows Autopay test harness. Production backends reject
            these endpoints with{" "}
            <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-amber-300">
              HTTP 403
            </code>
            .
          </p>
        </div>
      </div>

      {/* Header with Backend Environment & Proxy Configuration */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-white shadow-sm">
                <RefreshCw className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                  Dearcows Autopay Auto-Recharge QA Console
                </h1>
                <p className="text-xs text-slate-600 sm:text-sm">
                  3-step workflow to test low-balance triggers, log resets, and
                  manual cron execution
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:min-w-[440px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={baseUrlInputId}
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
              >
                <Server className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                Backend Base URL
              </label>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setBaseUrl("http://localhost:8080")}
                  className={`min-h-7 rounded px-2 py-0.5 text-[11px] font-medium transition ${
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
                    onClick={() => setBaseUrl(DEFAULT_API_BASE_URL)}
                    className={`min-h-7 rounded px-2 py-0.5 text-[11px] font-medium transition ${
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

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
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
                aria-describedby="backend-url-hint"
                className={`min-h-10 flex-1 rounded-lg border px-3 py-1.5 font-mono text-sm text-slate-900 shadow-xs ${
                  baseUrlValid
                    ? "border-slate-300 bg-white"
                    : "border-rose-500 bg-rose-50"
                }`}
              />

              <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 select-none">
                <input
                  type="checkbox"
                  checked={viaProxy}
                  onChange={(e) => setViaProxy(e.target.checked)}
                  className="h-4 w-4 accent-teal-700"
                />
                <span>Use Next.js Proxy</span>
              </label>
            </div>

            <p id="backend-url-hint" className="text-[11px] text-slate-500">
              {baseUrlValid ? (
                <>
                  Routing via{" "}
                  <code className="font-mono text-slate-700">
                    {viaProxy
                      ? `/api/proxy → ${sanitizeBaseUrl(baseUrl)}`
                      : sanitizeBaseUrl(baseUrl)}
                  </code>{" "}
                  (persisted in localStorage)
                </>
              ) : (
                <span className="font-medium text-rose-700">
                  Enter a valid http:// or https:// URL (e.g.
                  http://localhost:8080)
                </span>
              )}
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Explicit HTTP 403 Production Block Alert */}
        {productionAlert && (
          <div
            role="alert"
            className="mb-6 flex flex-wrap items-start justify-between gap-3 rounded-xl border-2 border-rose-500 bg-rose-50 p-4 text-rose-950 shadow-sm"
          >
            <div className="flex items-start gap-3">
              <AlertOctagon
                className="mt-0.5 h-5 w-5 shrink-0 text-rose-600"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-sm font-bold text-rose-900">
                  HTTP 403 Forbidden — Production Server Detected
                </h2>
                <p className="mt-1 text-sm text-rose-800">
                  Endpoint{" "}
                  <code className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-xs">
                    {productionAlert.endpoint}
                  </code>{" "}
                  returned <strong>403</strong>:{" "}
                  <span>{productionAlert.message}</span>. Switch Backend Base
                  URL to a non-production (local or staging) server before
                  continuing.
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

        {/* Target User Context Bar */}
        <section
          aria-labelledby="target-context-heading"
          className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <h2
                id="target-context-heading"
                className="text-sm font-semibold text-slate-900 sm:text-base"
              >
                Target User Context Bar
              </h2>
            </div>

            <button
              type="button"
              onClick={handleResetAndRerun}
              disabled={isBusy}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
            >
              {inFlight === "resetAndRerun" ? (
                <Loader2
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              )}
              Reset &amp; Re-Run Cron
            </button>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-12">
            {/* Lookup mode radio selector */}
            <fieldset className="md:col-span-4">
              <legend className="text-xs font-semibold text-slate-700">
                Identifier Sent in Requests
              </legend>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1">
                {(
                  [
                    { value: "phoneNumber", label: "Phone" },
                    { value: "userId", label: "User ID" },
                    { value: "both", label: "Both" },
                  ] as const
                ).map((option) => (
                  <label
                    key={option.value}
                    className={`flex min-h-9 cursor-pointer items-center justify-center rounded-md px-2 text-xs font-medium transition select-none ${
                      lookupMode === option.value
                        ? "bg-white text-teal-800 shadow-xs ring-1 ring-slate-200"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <input
                      type="radio"
                      name="lookupMode"
                      value={option.value}
                      checked={lookupMode === option.value}
                      onChange={() => setLookupMode(option.value)}
                      className="sr-only"
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </fieldset>

            {/* Phone number input */}
            <div className="md:col-span-4">
              <label
                htmlFor={phoneInputId}
                className="block text-xs font-semibold text-slate-700"
              >
                phoneNumber{" "}
                {lookupMode === "userId" && (
                  <span className="font-normal text-slate-400">(inactive)</span>
                )}
              </label>
              <input
                id={phoneInputId}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="6378259689"
                className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-xs"
              />
            </div>

            {/* User ID input */}
            <div className="md:col-span-4">
              <label
                htmlFor={userIdInputId}
                className="block text-xs font-semibold text-slate-700"
              >
                userId{" "}
                {lookupMode === "phoneNumber" && (
                  <span className="font-normal text-slate-400">(inactive)</span>
                )}
              </label>
              <input
                id={userIdInputId}
                type="text"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                placeholder="Mongo ObjectId (optional)"
                className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-xs"
              />
            </div>
          </div>

          {/* Quick-fill balance delta presets + payload preview */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600">
                Quick-fill delta:
              </span>
              {BALANCE_PRESETS.map((preset) => {
                const label = `${preset > 0 ? `+${preset}` : preset} L`;
                const isSelected = Number(amountInput) === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={isBusy}
                    onClick={() => setAmountInput(String(preset))}
                    className={`min-h-8 rounded-md border px-2.5 py-1 font-mono text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      isSelected
                        ? "border-teal-700 bg-teal-50 text-teal-800"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="text-xs text-slate-600">
              Active target filter:{" "}
              <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-800">
                {targetUserPreview.validationError
                  ? "incomplete"
                  : JSON.stringify(targetUserPreview.payload)}
              </code>
            </div>
          </div>

          {resetFlowStatus && (
            <p
              role="status"
              className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700"
            >
              {resetFlowStatus}
            </p>
          )}
        </section>

        {/* Main 2-column layout: 3-Step Guided Workflow + Activity Log */}
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_440px]">
          <div className="space-y-6">
            {/* Step 1: Adjust Wallet Balance */}
            <section
              aria-labelledby="step-1-heading"
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-700 font-mono text-sm font-bold text-white">
                  1
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2
                      id="step-1-heading"
                      className="text-base font-semibold text-slate-900"
                    >
                      Adjust Wallet Balance
                    </h2>
                    <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                      POST /api/v3/taskRunner/updateUserBalance
                    </code>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    Apply a delta in <strong>litres</strong> (positive to credit,
                    negative to deduct). Drop balance to{" "}
                    <code className="rounded bg-amber-50 px-1 font-mono text-xs font-semibold text-amber-900">
                      &lt;= {AUTO_RECHARGE_THRESHOLD_LITRES} L
                    </code>{" "}
                    so the auto-recharge cron picks up the user.
                  </p>
                </div>
              </div>

              <form onSubmit={handleUpdateBalance} className="mt-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <label
                      htmlFor={amountInputId}
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Delta Amount (litres)
                    </label>
                    <span
                      id="amount-hint"
                      className="mt-0.5 block text-xs text-slate-500"
                    >
                      Example: -10 deducts 10 L; +10 adds 10 L
                    </span>
                    <input
                      id={amountInputId}
                      type="number"
                      step="any"
                      required
                      aria-describedby="amount-hint"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-xs"
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {BALANCE_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={isBusy}
                        onClick={() => setAmountInput(String(preset))}
                        className={`min-h-11 rounded-lg border px-3 font-mono text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                          Number(amountInput) === preset
                            ? "border-teal-700 bg-teal-50 text-teal-800"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {preset > 0 ? `+${preset}` : preset}
                      </button>
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {inFlight === "updateBalance" ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Wallet className="h-4 w-4" aria-hidden="true" />
                    )}
                    Update Balance
                  </button>
                </div>
              </form>

              <StepBanner feedback={step1Feedback} />

              {/* Live Returned Wallet Snapshot */}
              {walletData && (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                        Returned Wallet Snapshot
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          walletData.balance <= AUTO_RECHARGE_THRESHOLD_LITRES
                            ? "bg-emerald-100 text-emerald-900"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {walletData.balance <= AUTO_RECHARGE_THRESHOLD_LITRES
                          ? `Eligible for Auto-Recharge (<= ${AUTO_RECHARGE_THRESHOLD_LITRES} L)`
                          : `Above Threshold (> ${AUTO_RECHARGE_THRESHOLD_LITRES} L)`}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setUserId(walletData._id);
                        setLookupMode("userId");
                      }}
                      className="min-h-8 rounded border border-slate-300 bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      Use _id ({walletData._id.slice(0, 8)}…)
                    </button>
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <dt className="text-[11px] font-medium text-slate-500">
                        balance
                      </dt>
                      <dd className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                        {walletData.balance} L
                      </dd>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <dt className="text-[11px] font-medium text-slate-500">
                        rewardBalance
                      </dt>
                      <dd className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                        {walletData.rewardBalance} L
                      </dd>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <dt className="text-[11px] font-medium text-slate-500">
                        lowBalanceDays
                      </dt>
                      <dd className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                        {walletData.lowBalanceDays}
                      </dd>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <dt className="text-[11px] font-medium text-slate-500">
                        _id
                      </dt>
                      <dd
                        className="mt-1 truncate font-mono text-xs font-semibold text-slate-800"
                        title={walletData._id}
                      >
                        {walletData._id}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
            </section>

            {/* Step 2: Clear AUTO_RECHARGE Records */}
            <section
              aria-labelledby="step-2-heading"
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-700 font-mono text-sm font-bold text-white">
                  2
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2
                      id="step-2-heading"
                      className="text-base font-semibold text-slate-900"
                    >
                      Clear <code>AUTO_RECHARGE</code> Logs
                    </h2>
                    <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                      POST /api/v3/taskRunner/clearAutoRechargeLogs
                    </code>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    Removes prior <code>AUTO_RECHARGE</code> entries so cooldown
                    or idempotency checks allow re-testing.{" "}
                    <code>MANDATE_SETUP</code>, <code>MANDATE_UPDATE</code>, and{" "}
                    <code>MANDATE_CANCELLED</code> history stays intact.
                  </p>
                </div>
              </div>

              <form onSubmit={handleClearLogsSubmit} className="mt-5 space-y-4">
                <fieldset>
                  <legend className="text-xs font-semibold text-slate-700">
                    Deletion Scope
                  </legend>
                  <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
                    <label
                      className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${
                        clearScope === "selected"
                          ? "border-teal-600 bg-teal-50/60"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="clearScope"
                        value="selected"
                        checked={clearScope === "selected"}
                        onChange={() => setClearScope("selected")}
                        className="mt-1 h-4 w-4 accent-teal-700"
                      />
                      <div>
                        <span className="block text-sm font-semibold text-slate-900">
                          Selected User Only
                        </span>
                        <span className="block text-xs text-slate-600">
                          Uses active identifier from Context Bar
                        </span>
                      </div>
                    </label>

                    <label
                      className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${
                        clearScope === "all"
                          ? "border-rose-500 bg-rose-50/70"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="clearScope"
                        value="all"
                        checked={clearScope === "all"}
                        onChange={() => setClearScope("all")}
                        className="mt-1 h-4 w-4 accent-rose-600"
                      />
                      <div>
                        <span className="block text-sm font-semibold text-slate-900">
                          All Users (Confirmation Required)
                        </span>
                        <span className="block text-xs text-slate-600">
                          Sends empty filter <code>{"{}"}</code>
                        </span>
                      </div>
                    </label>
                  </div>
                </fieldset>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-600">
                    Request body:{" "}
                    <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-800">
                      {clearScope === "all"
                        ? "{}"
                        : targetUserPreview.validationError
                          ? "incomplete target"
                          : JSON.stringify(targetUserPreview.payload)}
                    </code>
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy}
                    className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      clearScope === "all"
                        ? "bg-rose-600 hover:bg-rose-700"
                        : "bg-slate-900 hover:bg-slate-800"
                    }`}
                  >
                    {inFlight === "clearLogs" ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Database className="h-4 w-4" aria-hidden="true" />
                    )}
                    {clearScope === "all"
                      ? "Clear All Users' Logs…"
                      : "Clear Selected User Logs"}
                  </button>
                </div>
              </form>

              <StepBanner feedback={step2Feedback} />

              {clearResult && (
                <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
                  <div>
                    <span className="text-xs font-medium text-slate-500">
                      deletedCount
                    </span>
                    <p className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                      {clearResult.deletedCount}
                    </p>
                  </div>
                  <div className="h-8 w-px bg-slate-200" aria-hidden="true" />
                  <div>
                    <span className="text-xs font-medium text-slate-500">
                      userId
                    </span>
                    <p className="font-mono text-xs font-semibold text-slate-800">
                      {clearResult.userId ?? "null (all users)"}
                    </p>
                  </div>
                </div>
              )}
            </section>

            {/* Step 3: Trigger Auto-Recharge Cron Manually */}
            <section
              aria-labelledby="step-3-heading"
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-700 font-mono text-sm font-bold text-white">
                  3
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2
                      id="step-3-heading"
                      className="text-base font-semibold text-slate-900"
                    >
                      Trigger Auto-Recharge Cron
                    </h2>
                    <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                      POST /api/v3/taskRunner/manualAutoRecharge
                    </code>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    Starts the auto-recharge job manually in the background. On
                    non-production servers, the backend safety filter restricts
                    execution to test phone{" "}
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-800">
                      {DEFAULT_QA_PHONE}
                    </code>
                    .
                  </p>
                </div>
              </div>

              {cronConflict409 && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-3 rounded-xl border border-amber-400 bg-amber-50 p-3.5 text-amber-950"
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
                      re-triggering.
                    </p>
                  </div>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  Sends empty JSON body <code>{"{}"}</code> and returns
                  immediately while cron runs in background.
                </span>

                <button
                  type="button"
                  onClick={handleTriggerCronClick}
                  disabled={isBusy}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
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

              <StepBanner feedback={step3Feedback} />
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
        onConfirm={handleConfirmClearAll}
        onCancel={() => setConfirmAllOpen(false)}
      />
    </div>
  );
}
