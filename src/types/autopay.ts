export type LookupMode = "phoneNumber" | "userId" | "both";

export type ClearScope = "selected" | "all";

export type ActionId =
  | "updateBalance"
  | "clearLogs"
  | "triggerCron"
  | "resetAndRerun";

export interface UserTargetPayload {
  userId?: string;
  phoneNumber?: string;
}

export interface UpdateBalanceRequest extends UserTargetPayload {
  amount: number;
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
  requestPayload: Record<string, unknown>;
  status: number | null;
  latencyMs: number;
  ok: boolean;
  is409?: boolean;
  is403?: boolean;
  isNetworkError?: boolean;
  message: string;
  responseBody: unknown;
}
