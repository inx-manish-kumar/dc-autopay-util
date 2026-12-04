export type ActionId =
  | "fetchUsers"
  | "fetchStatus"
  | "updateBalance"
  | "clearLogs"
  | "triggerCron";

export type AutoRechargeLogStatus =
  | "INITIATED"
  | "PAYMENT_CREATED"
  | "SUCCESS"
  | "FAILED"
  | "UNKNOWN"
  | "SKIPPED";

export interface WabaUser {
  _id: string;
  firstName?: string;
  lastName?: string;
  phoneNumber: string;
  balance: number;
  rewardBalance: number;
  regularQuantity?: number;
  deliveryType?: string;
  lowBalanceDays: number;
}

export interface AutoRechargePopulatedUser {
  _id?: string;
  firstName?: string;
  lastName?: string;
  phoneNumber?: string;
  balance?: number;
  rewardBalance?: number;
  isMandateActive?: boolean;
}

export interface AutoRechargeFailedRecord {
  _userId?: AutoRechargePopulatedUser | string | null;
  reason?: string;
  error?: string;
  failureReason?: string;
  code?: string;
  [key: string]: unknown;
}

export interface AutoRechargeCheckpoint {
  status?: string;
  totalEligibleUsers?: number;
  totalProcessed?: number;
  successCount?: number;
  failureCount?: number;
  skippedCount?: number;
  lastProcessedUserId?: AutoRechargePopulatedUser | string | null;
  failedRecords?: AutoRechargeFailedRecord[];
  [key: string]: unknown;
}

export interface AutoRechargeSummary {
  total: number;
  initiated: number;
  paymentCreated: number;
  success: number;
  failed: number;
  unknown: number;
  skipped: number;
}

export interface AutoRechargeLogEntry {
  _id?: string;
  _userId?: AutoRechargePopulatedUser | string | null;
  cronRunId?: string;
  status: AutoRechargeLogStatus;
  amount?: number | null;
  quantity?: number | null;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  failureReason?: string | null;
  failureCode?: string | null;
  balanceBefore?: number | null;
  balanceAfter?: number | null;
  attemptedAt?: string | null;
  completedAt?: string | null;
}

export interface AutoRechargeStatusResponse {
  message?: string;
  error?: boolean;
  checkpoint?: AutoRechargeCheckpoint | null;
  cronRunId?: string | null;
  summary?: AutoRechargeSummary;
  data?: AutoRechargeLogEntry[];
}

export interface UpdateBalanceData {
  _id: string;
  balance: number;
  rewardBalance: number;
  lowBalanceDays: number;
}

export interface ClearLogsData {
  deletedCount: number;
  userId: string | null;
}

export interface ApiResponse<T = unknown> {
  message: string;
  data?: T;
  error: boolean;
  networkError?: boolean;
}

export interface ProxyCallResult<T = unknown> {
  ok: boolean;
  status: number;
  latencyMs: number;
  body: ApiResponse<T> | Record<string, unknown>;
  isNetworkError: boolean;
  isProductionForbidden: boolean;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  label: string;
  method: "POST" | "GET";
  endpoint: string;
  targetBaseUrl: string;
  viaProxy: boolean;
  requestPayload: Record<string, unknown> | null;
  status: number | null;
  latencyMs: number;
  ok: boolean;
  is409?: boolean;
  is403?: boolean;
  isNetworkError?: boolean;
  message: string;
  responseBody: unknown;
}
