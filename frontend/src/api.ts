export interface Business {
  id: number;
  name: string;
  price: number;
  income_per_minute: number;
  owner_id: number | null;
  owner_username: string | null;
  is_owned_by_me: boolean;
}

export interface CityResponse {
  balance: number;
  businesses: Business[];
}

export interface ApiErrorPayload {
  code: string;
  message: string;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, "") ?? "";

export async function apiRequest<T>(
  path: string,
  token: string | null,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  });
  const data = (await response.json()) as T | ApiErrorPayload;

  if (!response.ok) {
    const error = data as ApiErrorPayload;
    throw new Error(error.message || `Ошибка запроса (${response.status})`);
  }
  return data as T;
}
