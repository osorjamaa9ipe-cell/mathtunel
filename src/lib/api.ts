import {handleStaticApi, StaticApiError} from './staticBackend';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let useStaticBackend = false;

async function callStatic<T>(
  url: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
  },
): Promise<T> {
  try {
    return await handleStaticApi<T>(url, options);
  } catch (err) {
    if (err instanceof StaticApiError) {
      throw new ApiError(err.message, err.status);
    }
    throw err;
  }
}

export async function apiFetch<T>(
  url: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
  } = {},
): Promise<T> {
  if (useStaticBackend) {
    return callStatic<T>(url, options);
  }

  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const res = await fetch(url, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  let isValidJson = false;
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
      isValidJson = true;
    } catch {
      data = {};
    }
  }

  // Static-only hosting (e.g. Deploy Preview) returns non-JSON 404 or SPA index.html for /api/*
  if ((res.status === 404 || res.ok) && !isValidJson) {
    useStaticBackend = true;
    return callStatic<T>(url, options);
  }

  if (!res.ok) {
    const message =
      typeof data.error === 'string'
        ? data.error
        : `Хүсэлт амжилтгүй боллоо (${res.status})`;
    throw new ApiError(message, res.status);
  }

  return data as T;
}

