import { NextRequest, NextResponse } from "next/server";

const DEFAULT_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || "http://localhost:8080";

function normalizeBaseUrl(rawUrl: string | null): URL | null {
  const candidate = (rawUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function handleProxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const targetHeader = request.headers.get("x-target-base-url");
  const baseUrl = normalizeBaseUrl(targetHeader);

  if (!baseUrl) {
    return NextResponse.json(
      {
        message: `Invalid backend base URL: "${targetHeader ?? ""}". Expected http:// or https:// URL.`,
        error: true,
      },
      { status: 400 }
    );
  }

  const joinedPath = path.map((segment) => encodeURIComponent(segment)).join("/");
  const basePath = baseUrl.pathname.replace(/\/+$/, "");
  const targetUrl = new URL(baseUrl.origin);
  targetUrl.pathname = `${basePath}/${joinedPath}`;
  targetUrl.search = request.nextUrl.search;

  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) {
    headers.set("content-type", contentType);
  } else {
    headers.set("content-type", "application/json");
  }
  headers.set("accept", "application/json");

  let bodyText: string | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    try {
      bodyText = await request.text();
    } catch {
      bodyText = undefined;
    }
  }

  try {
    const upstreamResponse = await fetch(targetUrl.toString(), {
      method: request.method,
      headers,
      body: bodyText && bodyText.length > 0 ? bodyText : undefined,
      cache: "no-store",
    });

    const rawResponseText = await upstreamResponse.text();
    let parsedJson: unknown = null;

    if (rawResponseText.length > 0) {
      try {
        parsedJson = JSON.parse(rawResponseText);
      } catch {
        parsedJson = {
          message: rawResponseText,
          error: !upstreamResponse.ok,
        };
      }
    } else {
      parsedJson = {
        message: upstreamResponse.statusText || `HTTP ${upstreamResponse.status}`,
        error: !upstreamResponse.ok,
      };
    }

    return NextResponse.json(parsedJson, {
      status: upstreamResponse.status,
      headers: {
        "x-proxied-target": targetUrl.toString(),
      },
    });
  } catch (err) {
    const detail =
      err instanceof Error ? err.message : "Unknown network error";
    return NextResponse.json(
      {
        message: `Unable to reach backend at ${targetUrl.origin} (${detail})`,
        error: true,
        networkError: true,
        targetUrl: targetUrl.toString(),
      },
      { status: 502 }
    );
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return handleProxy(request, context);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return handleProxy(request, context);
}
