import { t } from '../i18n';

export interface ValidationIssue {
  path: string;
  message: string;
}

/** An error response from the API, carrying its `{ error }` message. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public issues: ValidationIssue[] = [],
    /** machine-readable reason from the API, e.g. EMAIL_NOT_VERIFIED */
    public code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

/**
 * Calls the backend under /api. Always sends the httpOnly login cookie (credentials: 'include').
 * Throws ApiError with the server's readable message; network failures become status 0.
 */
export async function api<T>(method: Method, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'include',
      headers: body === undefined ? { Accept: 'application/json' } : { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, t('error.network'));
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const obj = (data ?? {}) as { error?: unknown; issues?: ValidationIssue[]; code?: unknown };
    const message =
      typeof obj.error === 'string' && obj.error
        ? obj.error
        : res.status === 429
          ? 'Too many requests. Please wait a few minutes and try again.'
          : res.status >= 500 // e.g. 502 from the dev proxy when the API is not running
            ? t('error.network')
            : t('error.generic');
    throw new ApiError(
      res.status,
      message,
      Array.isArray(obj.issues) ? obj.issues : [],
      typeof obj.code === 'string' ? obj.code : undefined,
    );
  }
  return data as T;
}

/** A readable message for any error thrown by a query or mutation. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 403 && err.message === 'Read-only access') return t('error.readOnly');
    return err.message;
  }
  return t('error.generic');
}
