import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import {
  flushOfflineQueue,
  isNetworkFailure,
  readOfflineResponse,
  refreshAccessToken,
  rememberAuth,
  rememberSuccessfulRead,
  saveOfflineWrite,
  withQueuedActions,
} from "./offlineSync";

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || "/api";

export const api = axios.create({
  baseURL: apiBaseUrl.replace(/\/$/, ""),
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("accessToken");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
    void rememberAuth();
  }
  return config;
});

api.interceptors.response.use(
  async (response) => {
    const method = (response.config.method ?? "get").toLowerCase();
    if (method === "get") {
      try {
        const rawUrl = response.config.url ?? "/";
        const fullUrl = rawUrl.startsWith("/api")
          ? rawUrl
          : `${response.config.baseURL || ""}${rawUrl.startsWith("/") ? rawUrl : `/${rawUrl}`}`;
        response.data = await withQueuedActions(fullUrl, response.data);
        await rememberSuccessfulRead(response.config, response.data);
      } catch {
        // The screen still works when the on-device copy cannot be written.
      }
    }
    void flushOfflineQueue();
    return response;
  },
  async (error: AxiosError) => {
    const config = error.config as InternalAxiosRequestConfig | undefined;
    if (config && isNetworkFailure(error)) {
      const method = (config.method ?? "get").toLowerCase();
      if (method === "get") {
        const data = await readOfflineResponse(config).catch(() => undefined);
        if (data !== undefined) {
          return { data, status: 200, statusText: "OK", headers: {}, config };
        }
      } else {
        const data = await saveOfflineWrite(config).catch(() => null);
        if (data) {
          return { data, status: 200, statusText: "Saved Offline", headers: {}, config };
        }
      }
    }
    const retryConfig = config as (InternalAxiosRequestConfig & { _retried?: boolean }) | undefined;
    const url = retryConfig?.url || "";
    if (
      error.response?.status === 401 &&
      retryConfig &&
      !retryConfig._retried &&
      !url.includes("/auth/login") &&
      !url.includes("/auth/refresh")
    ) {
      retryConfig._retried = true;
      const refreshed = await refreshAccessToken().catch(() => false);
      if (refreshed) {
        retryConfig.headers.Authorization = `Bearer ${localStorage.getItem("accessToken")}`;
        return api.request(retryConfig);
      }
    }
    if (error.response?.status === 401 && navigator.onLine) {
      if (!url.includes("/auth/login") && window.location.pathname !== "/login") {
        localStorage.removeItem("accessToken");
        localStorage.removeItem("refreshToken");
        localStorage.removeItem("user");
        window.location.href = "/login";
      }
    }
    return Promise.reject(error);
  }
);

export default api;
