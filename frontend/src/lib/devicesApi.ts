import api from "./api";

export type SignedInDevice = {
  id: string;
  requestId: string | null;
  sessionId: string | null;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  employeeRole: string;
  deviceKey: string | null;
  deviceLabel: string;
  userAgent: string | null;
  ipAddress: string | null;
  signedIn: boolean;
  approved: boolean;
  lastSeenAt: string;
  canRemove: boolean;
};

export async function fetchSignedInDevices(): Promise<SignedInDevice[]> {
  const response = await api.get<{ devices: SignedInDevice[] }>("/sign-in-requests/devices");
  return response.data.devices;
}

export async function removeSignedInDevice(id: string): Promise<void> {
  await api.post(`/sign-in-requests/devices/${encodeURIComponent(id)}/remove`);
}
