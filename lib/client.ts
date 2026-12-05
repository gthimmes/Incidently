// Browser-side helper for calling the internal API from client components.

export interface ApiResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T;
  error: string;
}

export async function callApi<T = Record<string, unknown>>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  body?: unknown,
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    return {
      ok: res.ok,
      status: res.status,
      data,
      error: res.ok ? "" : (data.error ?? `Request failed (${res.status})`),
    };
  } catch {
    return { ok: false, status: 0, data: {} as T, error: "Could not reach the server" };
  }
}
