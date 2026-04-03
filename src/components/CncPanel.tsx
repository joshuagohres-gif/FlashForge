import { useState, useCallback, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";

interface CncMachine { name: string; ip: string; port: number; machine_type: string; }
interface CncStatus {
  connected: boolean; state: string;
  machine_pos: [number, number, number] | null;
  work_pos: [number, number, number] | null;
  spindle_speed: number | null; feed_rate: number | null;
  error: string | null; raw: string | null;
}
interface CncToolInfo { name: string; available: boolean; path: string | null; }

const MATERIAL_PRESETS: Record<string, { feed: number; spindle: number; depthPerPass: number; stepover: number }> = {
  "Wood (Soft)": { feed: 1500, spindle: 18000, depthPerPass: 2.0, stepover: 40 },
  "Wood (Hard)": { feed: 1000, spindle: 18000, depthPerPass: 1.0, stepover: 35 },
  "Acrylic": { feed: 800, spindle: 16000, depthPerPass: 0.8, stepover: 40 },
  "Aluminum": { feed: 400, spindle: 20000, depthPerPass: 0.3, stepover: 25 },
  "Brass": { feed: 300, spindle: 15000, depthPerPass: 0.2, stepover: 20 },
  "FR-4 (PCB)": { feed: 600, spindle: 20000, depthPerPass: 0.5, stepover: 30 },
  "Carbon Fiber": { feed: 500, spindle: 18000, depthPerPass: 0.5, stepover: 30 },
  "Delrin/POM": { feed: 1200, spindle: 18000, depthPerPass: 1.5, stepover: 40 },
};

export default function CncPanel() {
  const [machines, setMachines] = useState<CncMachine[]>([]);
  const [selectedMachine, setSelectedMachine] = useState<CncMachine | null>(null);
  const [manualIp, setManualIp] = useState("");
  const [manualPort, setManualPort] = useState(2222);
  const [status, setStatus] = useState<CncStatus | null>(null);
  const [polling, setPolling] = useState(false);
  const [camTools, setCamTools] = useState<CncToolInfo[]>([]);
  const [discovering, setDiscovering] = useState(false);

  // Job settings
  const [inputFile, setInputFile] = useState("");
  const [material, setMaterial] = useState("Wood (Soft)");
  const [toolDiameter, setToolDiameter] = useState(3.175);
  const [feedRate, setFeedRate] = useState(1500);
  const [spindleSpeed, setSpindleSpeed] = useState(18000);
  const [depthPerPass, setDepthPerPass] = useState(2.0);
  const [stepover, setStepover] = useState(40);
  const [zSafe, setZSafe] = useState(5.0);

  // Manual control
  const [jogStep, setJogStep] = useState(1);
  const [gcode, setGcode] = useState("");
  const [gcodeResult, setGcodeResult] = useState("");
  const [log, setLog] = useState("");

  // Upload/run
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    invoke<CncToolInfo[]>("detect_cam_tools").then(setCamTools).catch(() => {});
  }, []);

  // Apply material preset
  useEffect(() => {
    const preset = MATERIAL_PRESETS[material];
    if (preset) {
      setFeedRate(preset.feed);
      setSpindleSpeed(preset.spindle);
      setDepthPerPass(preset.depthPerPass);
      setStepover(preset.stepover);
    }
  }, [material]);

  // Discovery
  const discover = useCallback(async () => {
    setDiscovering(true);
    setLog((prev) => prev + "Discovering CNC machines on network...\n");
    try {
      const found = await invoke<CncMachine[]>("discover_cnc");
      setMachines(found);
      if (found.length > 0) {
        setSelectedMachine(found[0]);
        setLog((prev) => prev + `Found: ${found.map((m) => `${m.name} (${m.ip}:${m.port})`).join(", ")}\n`);
      } else {
        setLog((prev) => prev + "No machines found. Try manual connection.\n");
      }
    } catch (err) {
      setLog((prev) => prev + `Discovery error: ${err}\n`);
    } finally {
      setDiscovering(false);
    }
  }, []);

  // Connect manually
  const connectManual = useCallback(() => {
    const machine: CncMachine = { name: "Carvera Air", ip: manualIp, port: manualPort, machine_type: "carvera" };
    setSelectedMachine(machine);
    setMachines((prev) => [...prev.filter((m) => m.ip !== manualIp), machine]);
    setPolling(true);
  }, [manualIp, manualPort]);

  // Poll status
  useEffect(() => {
    if (!polling || !selectedMachine) return;
    const poll = () => {
      invoke<CncStatus>("cnc_status", {
        config: { ip: selectedMachine.ip, port: selectedMachine.port },
      }).then(setStatus).catch(() => {});
    };
    poll();
    const interval = setInterval(poll, 2000);
    return () => clearInterval(interval);
  }, [polling, selectedMachine]);

  // Send command
  const sendCommand = useCallback(async (cmd: string) => {
    if (!selectedMachine) return;
    try {
      const result = await invoke<string>("cnc_send_command", {
        config: { ip: selectedMachine.ip, port: selectedMachine.port, command: cmd },
      });
      setLog((prev) => prev + `> ${cmd}\n${result}\n`);
      return result;
    } catch (err) {
      setLog((prev) => prev + `> ${cmd}\nError: ${err}\n`);
    }
  }, [selectedMachine]);

  // Jog
  const jog = useCallback((axis: string, dir: number) => {
    sendCommand(`G91`); // relative mode
    sendCommand(`G0 ${axis}${(dir * jogStep).toFixed(3)} F1000`);
    sendCommand(`G90`); // back to absolute
  }, [sendCommand, jogStep]);

  // Upload and run
  const handleUploadAndRun = useCallback(async () => {
    if (!selectedMachine || !inputFile) return;
    setUploading(true);
    const remoteName = inputFile.split("/").pop() || "job.gcode";
    setLog((prev) => prev + `Uploading ${remoteName}...\n`);
    try {
      const result = await invoke<string>("cnc_upload_file", {
        config: {
          ip: selectedMachine.ip, port: selectedMachine.port,
          file_path: inputFile, remote_name: remoteName,
        },
      });
      setLog((prev) => prev + result + "\n");
      setLog((prev) => prev + `Running ${remoteName}...\n`);
      const runResult = await invoke<string>("cnc_run_file", {
        config: { ip: selectedMachine.ip, port: selectedMachine.port, filename: remoteName },
      });
      setLog((prev) => prev + runResult + "\n");
    } catch (err) {
      setLog((prev) => prev + `Error: ${err}\n`);
    } finally {
      setUploading(false);
    }
  }, [selectedMachine, inputFile]);

  const isConnected = status?.connected && status?.state !== "disconnected";

  return (
    <div className="cnc-panel">
      <div className="cnc-header">
        <h2>CNC Machining</h2>
        <span className="cnc-machine-badge">Makera Carvera Air</span>
      </div>

      <div className="cnc-workspace">
        {/* Left: Connection + DRO */}
        <div className="cnc-sidebar">
          <div className="cnc-section">
            <h3>Machine Connection</h3>
            <button className="btn btn-sm btn-primary" onClick={discover} disabled={discovering} style={{ width: "100%", marginBottom: 8 }}>
              {discovering ? "Scanning..." : "Auto-Discover"}
            </button>
            {machines.map((m, i) => (
              <button key={i} className={`cnc-machine-btn ${selectedMachine?.ip === m.ip ? "active" : ""}`}
                onClick={() => { setSelectedMachine(m); setPolling(true); }}>
                <span className="cnc-machine-name">{m.name}</span>
                <span className="cnc-machine-addr">{m.ip}:{m.port}</span>
              </button>
            ))}
            <div className="cnc-manual-conn">
              <input className="cnc-input" value={manualIp} onChange={(e) => setManualIp(e.target.value)}
                placeholder="IP address" />
              <input className="cnc-input cnc-port-input" type="number" value={manualPort}
                onChange={(e) => setManualPort(Number(e.target.value))} />
              <button className="btn btn-sm btn-secondary" onClick={connectManual}
                disabled={!manualIp}>Connect</button>
            </div>
          </div>

          {/* DRO (Digital Readout) */}
          {isConnected && status && (
            <div className="cnc-section cnc-dro">
              <h3>Position</h3>
              <div className={`cnc-state cnc-state-${status.state.toLowerCase()}`}>{status.state}</div>
              <div className="cnc-dro-grid">
                {(["X", "Y", "Z"] as const).map((axis, i) => (
                  <div key={axis} className="cnc-dro-row">
                    <span className={`cnc-dro-axis cnc-axis-${axis.toLowerCase()}`}>{axis}</span>
                    <span className="cnc-dro-mpos">{status.machine_pos?.[i]?.toFixed(3) ?? "0.000"}</span>
                    <span className="cnc-dro-wpos">{status.work_pos?.[i]?.toFixed(3) ?? "0.000"}</span>
                  </div>
                ))}
                <div className="cnc-dro-labels">
                  <span></span><span>Machine</span><span>Work</span>
                </div>
              </div>
            </div>
          )}

          {/* Jog controls */}
          {isConnected && (
            <div className="cnc-section">
              <h3>Jog</h3>
              <div className="cnc-jog-steps">
                {[0.1, 1, 5, 10].map((s) => (
                  <button key={s} className={`cnc-jog-step-btn ${jogStep === s ? "active" : ""}`}
                    onClick={() => setJogStep(s)}>{s}mm</button>
                ))}
              </div>
              <div className="cnc-jog-grid">
                <div /><button className="cnc-jog-btn" onClick={() => jog("Y", 1)}>Y+</button><div />
                <button className="cnc-jog-btn" onClick={() => jog("X", -1)}>X-</button>
                <button className="cnc-jog-btn cnc-home-btn" onClick={() => sendCommand("G28")}>H</button>
                <button className="cnc-jog-btn" onClick={() => jog("X", 1)}>X+</button>
                <div /><button className="cnc-jog-btn" onClick={() => jog("Y", -1)}>Y-</button><div />
              </div>
              <div className="cnc-jog-z">
                <button className="cnc-jog-btn" onClick={() => jog("Z", 1)}>Z+</button>
                <button className="cnc-jog-btn" onClick={() => jog("Z", -1)}>Z-</button>
              </div>
              <div className="cnc-quick-actions">
                <button className="btn btn-sm btn-secondary" onClick={() => sendCommand("G28")}>Home All</button>
                <button className="btn btn-sm btn-secondary" onClick={() => sendCommand("G10 L20 P1 X0 Y0 Z0")}>Zero WCS</button>
                <button className="btn btn-sm btn-secondary" onClick={() => sendCommand("M5")}>Spindle Off</button>
                <button className="btn btn-sm btn-danger" onClick={() => sendCommand("M112")}>E-Stop</button>
              </div>
            </div>
          )}
        </div>

        {/* Center: Job settings */}
        <div className="cnc-center">
          <div className="cnc-section">
            <h3>G-code File</h3>
            <input className="cnc-input cnc-file-input" value={inputFile}
              onChange={(e) => setInputFile(e.target.value)}
              placeholder="Path to .gcode or .nc file" />
          </div>

          <div className="cnc-section">
            <h3>Machining Parameters</h3>
            <div className="cnc-settings-grid">
              <div className="cnc-setting">
                <label>Material</label>
                <select className="cnc-select" value={material} onChange={(e) => setMaterial(e.target.value)}>
                  {Object.keys(MATERIAL_PRESETS).map((m) => <option key={m}>{m}</option>)}
                </select>
              </div>
              <div className="cnc-setting">
                <label>Tool Diameter</label>
                <div className="cnc-input-group">
                  <select className="cnc-select" value={toolDiameter}
                    onChange={(e) => setToolDiameter(parseFloat(e.target.value))}>
                    <option value={0.8}>0.8mm</option>
                    <option value={1.0}>1.0mm</option>
                    <option value={1.5}>1.5mm</option>
                    <option value={2.0}>2.0mm</option>
                    <option value={3.175}>3.175mm (1/8")</option>
                    <option value={4.0}>4.0mm</option>
                    <option value={6.0}>6.0mm</option>
                    <option value={6.35}>6.35mm (1/4")</option>
                  </select>
                </div>
              </div>
              <div className="cnc-setting">
                <label>Feed Rate</label>
                <div className="cnc-input-group">
                  <input type="number" className="cnc-input" value={feedRate}
                    onChange={(e) => setFeedRate(Number(e.target.value))} />
                  <span>mm/min</span>
                </div>
              </div>
              <div className="cnc-setting">
                <label>Spindle Speed</label>
                <div className="cnc-input-group">
                  <input type="number" className="cnc-input" value={spindleSpeed}
                    onChange={(e) => setSpindleSpeed(Number(e.target.value))} />
                  <span>RPM</span>
                </div>
              </div>
              <div className="cnc-setting">
                <label>Depth per Pass</label>
                <div className="cnc-input-group">
                  <input type="number" className="cnc-input" value={depthPerPass} step={0.1}
                    onChange={(e) => setDepthPerPass(parseFloat(e.target.value))} />
                  <span>mm</span>
                </div>
              </div>
              <div className="cnc-setting">
                <label>Stepover</label>
                <div className="cnc-input-group">
                  <input type="number" className="cnc-input" value={stepover} min={5} max={80}
                    onChange={(e) => setStepover(Number(e.target.value))} />
                  <span>%</span>
                </div>
              </div>
              <div className="cnc-setting">
                <label>Z Safe Height</label>
                <div className="cnc-input-group">
                  <input type="number" className="cnc-input" value={zSafe} step={0.5}
                    onChange={(e) => setZSafe(parseFloat(e.target.value))} />
                  <span>mm</span>
                </div>
              </div>
            </div>
          </div>

          {/* Upload and run */}
          <div className="cnc-pipeline">
            <button className="btn btn-primary cnc-pipeline-btn" onClick={handleUploadAndRun}
              disabled={uploading || !inputFile || !isConnected}>
              {uploading ? "Uploading..." : "Upload & Run"}
            </button>
          </div>

          {/* Manual G-code */}
          {isConnected && (
            <div className="cnc-section">
              <h3>Manual G-code</h3>
              <div className="cnc-gcode-input">
                <input className="cnc-input" value={gcode}
                  onChange={(e) => setGcode(e.target.value)}
                  placeholder="G0 X10 Y10"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && gcode.trim()) {
                      sendCommand(gcode.trim());
                      setGcode("");
                    }
                  }} />
                <button className="btn btn-sm btn-secondary" onClick={() => {
                  if (gcode.trim()) { sendCommand(gcode.trim()); setGcode(""); }
                }}>Send</button>
              </div>
            </div>
          )}

          {/* CAM tools */}
          <div className="cnc-section">
            <h3>CAM Tools</h3>
            <div className="cnc-cam-tools">
              {camTools.map((t) => (
                <div key={t.name} className={`cnc-cam-tool ${t.available ? "available" : "missing"}`}>
                  <span>{t.name}</span>
                  <span className="cnc-cam-status">{t.available ? "installed" : "not found"}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Log */}
        <div className="cnc-log-panel">
          <div className="cnc-log-header">
            <h3>Console</h3>
            <button className="btn btn-sm btn-secondary" onClick={() => setLog("")}>Clear</button>
          </div>
          <pre className="cnc-log">{log || "Ready.\n"}</pre>
        </div>
      </div>
    </div>
  );
}
