import type { AppData } from "./shared/types";

export const apiRequest = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {})
    }
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({ error: response.statusText }));
    throw new Error(payload.error || "Request failed.");
  }

  return response.json() as Promise<T>;
};

export const getFinanceData = () => apiRequest<AppData>("/api/data");

export type MutateFinanceData = (path: string, init?: RequestInit) => Promise<AppData>;
