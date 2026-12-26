import { secure, keys } from "./storage";

const configured = (process.env.EXPO_PUBLIC_API_URL || "").replace(/\/$/, "");
export const API_URL = configured;
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
let onExpired = () => {};
export function setSessionExpiredHandler(handler: () => void) {
  onExpired = handler;
}
export async function api<T>(
  path: string,
  options: RequestInit = {},
  authenticated = true,
): Promise<T> {
  const isHttps = /^https:\/\//.test(configured);
  const isLocalHttp = /^http:\/\/(127\.0\.0\.1|localhost|192\.168\.|10\.)/i.test(
    configured,
  );
  if (!isHttps && !((__DEV__ || isLocalHttp) && /^http:\/\//.test(configured)))
    throw new Error(
      "Safety services are currently offline. You can still use emergency dialers (112 / 102) directly.",
    );
  const token = authenticated ? await secure.get(keys.token) : null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(`${configured}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
    if (res.status === 204) return undefined as T;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (
        res.status === 401 &&
        authenticated &&
        (await secure.get(keys.token)) === token
      ) {
        await secure.remove(keys.token);
        onExpired();
      }
      const detail = data.detail;
      throw new ApiError(
        res.status,
        typeof detail === "string"
          ? detail
          : `Request failed (${res.status}). Check the entered values or try again.`,
      );
    }
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new Error(
      "Backend unreachable or request timed out. No successful action is confirmed. Check connectivity and retry.",
    );
  } finally {
    clearTimeout(timeout);
  }
}
export const post = <T>(path: string, body: unknown = {}) =>
  api<T>(path, { method: "POST", body: JSON.stringify(body) });
