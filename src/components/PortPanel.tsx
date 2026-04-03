import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

interface PortInfo {
  name: string;
  port_type: string;
  manufacturer: string | null;
  product: string | null;
  serial_number: string | null;
  vid: number | null;
  pid: number | null;
}

export default function PortPanel() {
  const [ports, setPorts] = useState<PortInfo[]>([]);
  const [autoRefresh, setAutoRefresh] = useState(false);

  const refreshPorts = () => {
    invoke<PortInfo[]>("list_ports").then(setPorts).catch(console.error);
  };

  useEffect(() => {
    refreshPorts();
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(refreshPorts, 2000);
    return () => clearInterval(interval);
  }, [autoRefresh]);

  return (
    <div className="port-panel">
      <div className="port-header">
        <h2>Serial Ports</h2>
        <div className="port-controls">
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            Auto-refresh
          </label>
          <button className="btn btn-secondary" onClick={refreshPorts}>
            Refresh
          </button>
        </div>
      </div>

      {ports.length === 0 ? (
        <div className="empty-state">
          <p>No serial ports detected.</p>
          <p className="hint">
            Connect a device and click Refresh, or enable Auto-refresh.
          </p>
        </div>
      ) : (
        <div className="port-list">
          {ports.map((port) => (
            <div key={port.name} className="port-card">
              <div className="port-name">{port.name}</div>
              <div className="port-details">
                <div className="port-detail">
                  <span className="detail-label">Type</span>
                  <span className="detail-value">{port.port_type}</span>
                </div>
                {port.manufacturer && (
                  <div className="port-detail">
                    <span className="detail-label">Manufacturer</span>
                    <span className="detail-value">{port.manufacturer}</span>
                  </div>
                )}
                {port.product && (
                  <div className="port-detail">
                    <span className="detail-label">Product</span>
                    <span className="detail-value">{port.product}</span>
                  </div>
                )}
                {port.serial_number && (
                  <div className="port-detail">
                    <span className="detail-label">Serial #</span>
                    <span className="detail-value">{port.serial_number}</span>
                  </div>
                )}
                {port.vid !== null && (
                  <div className="port-detail">
                    <span className="detail-label">VID:PID</span>
                    <span className="detail-value">
                      {port.vid?.toString(16).padStart(4, "0")}:
                      {port.pid?.toString(16).padStart(4, "0")}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
