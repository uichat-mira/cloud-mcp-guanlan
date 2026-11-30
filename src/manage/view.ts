export const managementTabs = [
  { id: "subscriptions", label: "我的新闻源" },
  { id: "discover", label: "发现来源" },
  { id: "interests", label: "关注点" },
  { id: "account", label: "账号设置" },
] as const;

export type ManagementTab = typeof managementTabs[number]["id"];
export type ManagementDialog = "subscription" | "health";
export type ManagementView = {
  tab: ManagementTab;
  notice?: "updated" | "unchanged" | "removed";
  dialog?: { kind: ManagementDialog; source: string };
};

export function parseManagementView(params: URLSearchParams): ManagementView | null {
  const allowed = new Set(["tab", "notice", "dialog", "source"]);
  let invalid = false;
  params.forEach((_value, key) => {
    if (!allowed.has(key) || params.getAll(key).length !== 1) invalid = true;
  });
  if (invalid) return null;
  const tab = params.get("tab") ?? "subscriptions";
  if (!managementTabs.some(item => item.id === tab)) return null;
  const notice = params.get("notice");
  if (notice !== null && notice !== "updated" && notice !== "unchanged" && notice !== "removed") return null;
  const kind = params.get("dialog");
  const source = params.get("source");
  if (kind !== null || source !== null) {
    if ((kind !== "subscription" && kind !== "health") || !source || source.length > 2048 ||
        (tab !== "subscriptions" && tab !== "discover")) return null;
    return { tab: tab as ManagementTab, ...(notice ? { notice } : {}), dialog: { kind, source } };
  }
  return { tab: tab as ManagementTab, ...(notice ? { notice } : {}) };
}

export function managementHref(tab: ManagementTab, dialog?: ManagementView["dialog"]): string {
  const params = new URLSearchParams({ tab });
  if (dialog) {
    params.set("dialog", dialog.kind);
    params.set("source", dialog.source);
  }
  return "/manage?" + params.toString();
}
