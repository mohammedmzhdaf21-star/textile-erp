import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getCurrentUser } from "../lib/auth";
import {
  fetchSignedInDevices,
  removeSignedInDevice,
  type SignedInDevice,
} from "../lib/devicesApi";
import SignInApprovalsPanel from "../components/SignInApprovalsPanel";

export default function DevicesPage() {
  const { t } = useTranslation();
  const user = getCurrentUser();
  const [devices, setDevices] = useState<SignedInDevice[]>([]);
  const [loading, setLoading] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadDevices = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setDevices(await fetchSignedInDevices());
    } catch (err: any) {
      setError(err?.response?.data?.error || t("devices.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void loadDevices();
    }, 10000);
    return () => window.clearInterval(intervalId);
  }, [loadDevices]);

  async function handleRemove(device: SignedInDevice) {
    if (!window.confirm(t("devices.removeConfirm", { name: device.employeeName, device: device.deviceLabel }))) {
      return;
    }
    setRemovingId(device.id);
    setError("");
    setMessage("");
    try {
      await removeSignedInDevice(device.id);
      setMessage(t("devices.removed", { name: device.employeeName }));
      await loadDevices();
    } catch (err: any) {
      setError(err?.response?.data?.error || t("devices.removeFailed"));
    } finally {
      setRemovingId(null);
    }
  }

  if (user?.role !== "ADMIN") {
    return (
      <div className="rounded-3xl border border-red-200 bg-red-50 p-6 text-red-800">
        {t("devices.adminOnly")}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-black">{t("devices.title")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-gray-600">{t("devices.subtitle")}</p>
        </div>
        <button type="button" className="btn-secondary" onClick={() => void loadDevices()} disabled={loading}>
          {loading ? t("common.loading") : t("common.refresh")}
        </button>
      </div>

      <SignInApprovalsPanel />

      {message ? <p className="text-sm font-medium text-green-700">{message}</p> : null}
      {error ? <p className="text-sm font-medium text-red-600">{error}</p> : null}

      <section className="space-y-3">
        {devices.length === 0 && !loading ? (
          <p className="rounded-2xl border border-gray-200 bg-white px-4 py-5 text-sm text-gray-600">
            {t("devices.empty")}
          </p>
        ) : null}
        {devices.map((device) => (
          <div
            key={device.id}
            className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <div className="text-base font-semibold text-black">{device.employeeName}</div>
              <div className="text-sm text-gray-600">
                {device.employeeEmail} · {device.employeeRole}
              </div>
              <div className="mt-2 text-sm font-medium text-black">
                {t("devices.deviceOnAccount", { device: device.deviceLabel })}
              </div>
              <div className="mt-1 text-xs text-gray-500">
                {device.signedIn ? t("devices.signedInNow") : t("devices.approvedNotSignedIn")}
                {device.ipAddress ? ` · ${device.ipAddress}` : ""}
                {` · ${new Date(device.lastSeenAt).toLocaleString()}`}
              </div>
            </div>
            {device.canRemove ? (
              <button
                type="button"
                onClick={() => void handleRemove(device)}
                disabled={removingId === device.id}
                className="rounded-xl border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-40"
              >
                {removingId === device.id ? t("common.removing") : t("devices.remove")}
              </button>
            ) : (
              <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                {t("devices.systemAdmin")}
              </span>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
