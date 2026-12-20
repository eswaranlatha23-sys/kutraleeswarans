// The API's rules are the truth. The screen previews them, sends the request,
// and shows the server's own message whenever it refuses.

/** One field check from FastAPI's 422 reply. */
export interface FieldProblem {
  loc: (string | number)[];
  msg: string;
}

export class ApiError extends Error {
  status: number; // 0: no reply at all
  fields: FieldProblem[]; // field checks (422) arrive as a list

  constructor(status: number, detail: unknown) {
    super(typeof detail === "string" ? detail : "The server rejected this request.");
    this.status = status;
    this.fields = Array.isArray(detail) ? (detail as FieldProblem[]) : [];
  }
}

/** Anything thrown while saving, as an ApiError. */
export function asApiError(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError(0, null);
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response | undefined;
  try {
    response = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 204) return null as T;
    const data = await response.json();
    if (response.ok) return data as T;
    throw new ApiError(response.status, data.detail);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(response && !response.ok ? response.status : 0, null);
  }
}
