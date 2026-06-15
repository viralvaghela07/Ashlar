export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
  get offline() {
    return this.status === 0;
  }
}

const unreachable = () => new ApiError(0, navigator.onLine ? 'Ashlar cannot be reached right now.' : 'You are offline.');

let onSignedOut = () => {};
export const whenSignedOut = (handler: () => void) => {
  onSignedOut = handler;
};

/**
 * The session is an HttpOnly cookie, so there is no token in here to steal. The custom header is what the server's
 * CSRF check looks for. `background` marks polling, which must not keep an unattended session alive.
 */
async function request<T>(method: string, path: string, body?: unknown, background = false): Promise<T> {
  let response: Response;
  const isForm = body instanceof FormData;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'ashlar',
        ...(background ? { 'X-Background': '1' } : {}),
        ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw unreachable();
  }
  let data: unknown = null;
  if (response.headers.get('content-type')?.includes('json')) {
    try {
      data = await response.json();
    } catch {
      // The connection broke off in the middle. Handing on "nothing" as the answer would crash the screen that asked.
      if (response.ok) throw unreachable();
    }
  }
  if (response.ok) return data as T;
  if (response.status === 401 && !path.startsWith('/auth/')) onSignedOut();
  const message = (data as { message?: string } | null)?.message;
  throw new ApiError(response.status, message ?? 'Ashlar cannot be reached right now.');
}

export const api = {
  get: <T>(path: string, options?: { background?: boolean }) => request<T>('GET', path, undefined, options?.background),
  post: <T = unknown>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T = unknown>(path: string, body: unknown = {}) => request<T>('PUT', path, body),
  del: <T = unknown>(path: string) => request<T>('DELETE', path),
};

/** "phone: is not a valid phone number" -> which field, and what to say next to it. */
export function fieldError(error: unknown): { field: string; message: string } | null {
  const match = error instanceof ApiError && error.status === 400 ? /^([a-zA-Z]+): (.+)$/.exec(error.message) : null;
  return match ? { field: match[1]!, message: `This ${match[2]}.` } : null;
}
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');
