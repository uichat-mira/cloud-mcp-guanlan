import type { ManagementSnapshot } from "../manage/service";

export type SubscriptionMutation = {
  level: "account" | "consumer";
  op: "upsert" | "remove";
  sourceId: string;
  intervalHours?: number;
};

export class ManagementApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function request<T>(path: string, body?: URLSearchParams): Promise<{ data: T; preview: boolean }> {
  const response = await fetch(path, {
    credentials: "same-origin", redirect: "error", cache: "no-store",
    ...(body ? { method: "POST", body } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new ManagementApiError(typeof data === "object" && data !== null && "message" in data && typeof data.message === "string" ? data.message : "观澜暂时无法完成请求，请重试。", response.status);
  }
  return { data: data as T, preview: response.headers.get("X-Guanlan-Preview") === "readonly" };
}

export const readSnapshot = () => request<ManagementSnapshot>("/manage/data");
export const changeSubscription = (mutation: SubscriptionMutation) => {
  const body = new URLSearchParams({
    level: mutation.level, op: mutation.op, sourceId: mutation.sourceId,
  });
  if (mutation.intervalHours !== undefined) body.set("intervalHours", String(mutation.intervalHours));
  return request<{ notice: "updated" | "unchanged" | "removed" }>("/manage/subscriptions", body);
};
export const logout = () => request<{ ok: true }>("/manage/logout", new URLSearchParams());
