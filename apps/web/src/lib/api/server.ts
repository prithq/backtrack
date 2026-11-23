import { cookies } from "next/headers";

import { API_URL, ApiError } from "./client";

/**
 * Server-side API access.
 *
 * The session cookie is forwarded explicitly so a server render reads the same
 * workspace the browser sees. Never cache a response that depends on a session.
 */
export async function serverApiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const cookieStore = await cookies();

  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Accept: "application/json",
      Cookie: cookieStore.toString(),
      ...init.headers
    }
  });

  if (response.status === 204) {
    return undefined as T;
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError("The API returned an unreadable response.", response.status, "BAD_RESPONSE");
  }

  if (!response.ok) {
    const error = payload as { message?: string; code?: string };
    throw new ApiError(
      error.message ?? "The request could not be completed.",
      response.status,
      error.code ?? "UNKNOWN"
    );
  }

  return (payload as { success: true; data: T }).data;
}

/**
 * Better Auth endpoints return their payload directly rather than through the
 * API envelope. Used only for the server-side session probe.
 */
export async function serverAuthFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const cookieStore = await cookies();

  const response = await fetch(`${API_URL}/api/auth${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Accept: "application/json",
      Cookie: cookieStore.toString(),
      ...init.headers
    }
  });

  if (response.status === 204) {
    return undefined as T;
  }

  if (!response.ok) {
    throw new ApiError(
      "Your session could not be verified.",
      response.status,
      "AUTH_UNAVAILABLE"
    );
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError("The auth service returned an unreadable response.", 502, "BAD_RESPONSE");
  }
}
