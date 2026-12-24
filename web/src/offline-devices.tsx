import { useData } from "./api";
import { confirmAction } from "./dialog";
import { currentDevice } from "./offline-store";
import { manilaTime, ReportTable } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Device = { deviceId: string; branchId: string; branch: string; staffId: string; staff: string; preparedAt: string | null; expiresAt: string; uses: string[] };

// Devices that can still work without a connection. Stopping one does not reach a device that is offline or lost.
export function OfflineDevices(props: ViewProps) {
  const devices = useData<Device[]>("/offline-devices" + (props.branchId ? "?branch=" + props.branchId : ""), props.token, props.revision);
  const save = useSave(props);
  const here = currentDevice();
  async function stop(device: Device) {
    if (!await confirmAction({ title: "Stop offline use on this device?", detail: "Sales it has not sent yet will be held for review instead of posting. Records that already reached the clinic stay as they are.",
      action: "Stop offline use", cancel: "Keep it" })) return;
    void save.save("/offline-devices/stop", "POST", { deviceId: device.deviceId, branchId: device.branchId, staffId: device.staffId }, "Offline use stopped for that device.");
  }
  return <section className="panel item-detail"><h2>Devices ready for offline use</h2>
    <p className="muted">Permission ends by itself 12 hours after a device is prepared. If one is lost or stolen, stop it here, then compare that counter&apos;s cash with its posted sales.</p>
    <RequestMessage error={devices?.error || save.error} loading={!devices} />
    {devices?.data && (devices.data.length === 0 ? <p>No device can work offline right now.</p>
      : <ReportTable title="Offline devices" headings={["Device", "Staff", "Branch", "Can do", "Until", "Stop"]} rows={devices.data.map((device) => [
        <span className="mono">{device.deviceId.slice(0, 8).toUpperCase()}{device.deviceId === here && " (this one)"}</span>, device.staff, device.branch,
        device.uses.map((use) => use === "sale" ? "Cash sales" : "Stock counts").join(", "), manilaTime(device.expiresAt),
        <button className="secondary" disabled={save.busy} aria-label={`Stop offline use for ${device.staff}, device ${device.deviceId.slice(0, 8).toUpperCase()}`} onClick={() => void stop(device)}>Stop</button>])} />)}
  </section>;
}
