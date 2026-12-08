import {FirebaseApiError, handleFirebaseApi} from './firebaseBackend';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function formatUnexpectedError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof FirebaseApiError) {
    return new ApiError(err.message, err.status);
  }
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as {error?: string};
      const inner = parsed.error ?? '';
      if (inner.includes('Quota exceeded')) {
        return new ApiError(
          'Өгөгдлийн сангийн өдрийн хязгаар түр дүүрсэн байна. Дараа дахин оролдоно уу.',
          503,
        );
      }
      if (
        inner.includes('Missing or insufficient permissions') ||
        inner.includes('PERMISSION_DENIED')
      ) {
        return new ApiError('Энэ үйлдлийг гүйцэтгэх эрх хүрэлцэхгүй байна.', 403);
      }
      if (inner) {
        return new ApiError(inner, 500);
      }
    } catch {
      // fall through
    }
  }
  if (raw.includes('Quota exceeded')) {
    return new ApiError(
      'Өгөгдлийн сангийн өдрийн хязгаар түр дүүрсэн байна. Дараа дахин оролдоно уу.',
      503,
    );
  }
  return new ApiError(raw || 'Хүсэлт амжилтгүй боллоо.', 500);
}

export async function apiFetch<T>(
  url: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
  } = {},
): Promise<T> {
  try {
    return await handleFirebaseApi<T>(url, options);
  } catch (err) {
    throw formatUnexpectedError(err);
  }
}
