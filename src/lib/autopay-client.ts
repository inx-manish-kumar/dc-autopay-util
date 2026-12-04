import type { ApiResponse, ProxyCallResult } from "@/types/autopay";

export const DEFAULT_API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || "http://localhost:8080";

export const DEFAULT_QA_PHONE = "6378259689";

export const STORAGE_KEYS = {
  baseUrl: "dc_qa_api_base_url",
  viaProxy: "dc_qa_via_proxy",
} as const;

export function sanitizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function isValidHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(sanitizeBaseUrl(url));
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function callTaskRunner<T>(options: {
  method: "GET" | "POST";
  endpoint: string;
  payload?: Record<string, unknown>;
  baseUrl: string;
  viaProxy: boolean;
}): Promise<ProxyCallResult<T>> {
  const { method, endpoint, payload, baseUrl, viaProxy } = options;
  const cleanBase = sanitizeBaseUrl(baseUrl) || DEFAULT_API_BASE_URL;
  const normalizedEndpoint = endpoint.startsWith("/")
    ? endpoint
    : `/${endpoint}`;

  const fetchUrl = viaProxy
    ? `/api/proxy${normalizedEndpoint}`
    : `${cleanBase}${normalizedEndpoint}`;

  const headers: Record<string, string> = {
    accept: "application/json",
  };
  if (method === "POST") {
    headers["content-type"] = "application/json";
  }
  if (viaProxy) {
    headers["x-target-base-url"] = cleanBase;
  }

  const startedAt = performance.now();

  try {
    const response = await fetch(fetchUrl, {
      method,
      headers,
      body: method === "POST" ? JSON.stringify(payload ?? {}) : undefined,
      cache: "no-store",
    });

    const latencyMs = Math.round(performance.now() - startedAt);
    const rawText = await response.text();

    let body: ApiResponse<T> | Record<string, unknown>;
    try {
      body = rawText
        ? (JSON.parse(rawText) as ApiResponse<T>)
        : {
            message: response.statusText || `HTTP ${response.status}`,
            error: !response.ok,
          };
    } catch {
      body = {
        message: rawText || response.statusText || `HTTP ${response.status}`,
        error: !response.ok,
      };
    }

    const isProxyNetworkFailure =
      viaProxy &&
      response.status === 502 &&
      Boolean((body as ApiResponse<T>).networkError);

    return {
      ok: response.ok && !(body as ApiResponse<T>).error,
      status: response.status,
      latencyMs,
      body,
      isNetworkError: isProxyNetworkFailure,
      isProductionForbidden: response.status === 403,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - startedAt);
    const message =
      err instanceof Error ? err.message : "Network request failed";
    return {
      ok: false,
      status: 0,
      latencyMs,
      body: {
        message: `Network error calling ${fetchUrl}: ${message}`,
        error: true,
        networkError: true,
      },
      isNetworkError: true,
      isProductionForbidden: false,
    };
  }
}
