export const managementTabs = [
  { id: "subscriptions", label: "我的新闻源" },
  { id: "discover", label: "发现来源" },
  { id: "interests", label: "关注点" },
  { id: "account", label: "账号设置" },
  { id: "applications", label: "应用管理" },
] as const;

export type ManagementTab = typeof managementTabs[number]["id"];

export function isManagementTab(value: string | null): value is ManagementTab {
  return managementTabs.some(item => item.id === value);
}

export function validManagementPageQuery(params: URLSearchParams): boolean {
  let valid = true;
  params.forEach((value, key) => {
    if (params.getAll(key).length !== 1 || (key === "tab" ? !isManagementTab(value) : key !== "utm_source")) valid = false;
  });
  return valid;
}
