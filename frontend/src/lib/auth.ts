import axios from "axios";
import api from "./api";
import { getDeviceId } from "./deviceId";
import type { DashboardSectionKey } from "./dashboardSettings";
import { rememberOfflineLogin, restoreOfflineLogin, OfflineLoginError } from "./offlineLogin";
import { rememberAuth } from "./offlineSync";

export type UserRole = "ADMIN" | "MANAGER" | "EMPLOYEE" | "TRUSTEE" | "OWNER" | "TAILOR";

export function roleHasFullAccess(role?: string | null) {
  return role === "ADMIN" || role === "MANAGER" || role === "OWNER";
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: UserRole;
  isActive?: boolean;
  assignedWork?: string | null;
  canEditInventory?: boolean;
  isTailor?: boolean;
  allowedSections?: DashboardSectionKey[] | null;
  branchIds?: string[];
  lastLoginAt?: string | null;
  createdAt?: string;
}

export interface LoginResponse {
  message: string;
  accessToken: string;
  refreshToken: string;
  user: User;
}

function storeSession(session: Pick<LoginResponse, "accessToken" | "refreshToken" | "user">) {
  localStorage.setItem("accessToken", session.accessToken);
  localStorage.setItem("refreshToken", session.refreshToken);
  localStorage.setItem("user", JSON.stringify(session.user));
}

export async function login(email: string, password: string): Promise<LoginResponse> {
  try {
    const response = await api.post<LoginResponse>("/auth/login", {
      email,
      password,
      deviceId: getDeviceId(),
    });
    storeSession(response.data);
    await rememberOfflineLogin(email, password, response.data);
    await rememberAuth();
    return response.data;
  } catch (error) {
    if (!axios.isAxiosError(error) || error.response) throw error;
    const saved = await restoreOfflineLogin(email, password);
    const session: LoginResponse = {
      message: "Signed in on this phone",
      accessToken: saved.accessToken,
      refreshToken: saved.refreshToken,
      user: saved.user as User,
    };
    storeSession(session);
    await rememberAuth();
    return session;
  }
}

export { OfflineLoginError };

export async function logout(): Promise<void> {
  localStorage.removeItem("accessToken");
  localStorage.removeItem("refreshToken");
  localStorage.removeItem("user");
}

export function getCurrentUser(): User | null {
  const userJson = localStorage.getItem("user");
  if (!userJson) return null;
  try {
    return JSON.parse(userJson) as User;
  } catch {
    return null;
  }
}

export const AUTH_USER_UPDATED = "auth-user-updated";

export function updateStoredUser(user: User) {
  localStorage.setItem("user", JSON.stringify(user));
  window.dispatchEvent(new Event(AUTH_USER_UPDATED));
}

export async function refreshCurrentUser() {
  const response = await api.get<{ user: User }>("/auth/me");
  if (response.data.user) {
    updateStoredUser(response.data.user);
  }
  return response.data.user;
}

export function isAuthenticated(): boolean {
  return !!localStorage.getItem("accessToken");
}

export function canManageEmployeeAccounts(user: User | null | undefined) {
  return roleHasFullAccess(user?.role);
}

export function canEditEmployeeAccounts(user: User | null | undefined) {
  return user?.role === "ADMIN" || user?.role === "OWNER";
}

export function canChooseCustomerQueueBranchBar(user: User | null | undefined) {
  return user?.role === "ADMIN" || user?.role === "OWNER";
}
