export const managementTabs = [
  { id: "subscriptions", label: "订阅" },
  { id: "discover", label: "发现" },
  { id: "interests", label: "关注" },
  { id: "account", label: "账号" },
  { id: "applications", label: "应用" },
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
