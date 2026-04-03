import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { PcbSpec } from "./PcbViewer";

// ── Types ─────────────────────────────────────────────────────────────────────

interface SpiceComponent {
  reference: string;
  element_type: string;
  value_raw: string;
  value_si: number | null;
  net_plus: string;
  net_minus: string;
  enabled: boolean;
}

interface SpiceSimParams {
  sim_type: string;
  tran_stop: number | null;
  tran_step: number | null;
  ac_start:  number | null;
  ac_stop:   number | null;
  ac_points: number | null;
  dc_source: string | null;
  dc_start:  number | null;
  dc_stop:   number | null;
  dc_step:   number | null;
  probe_nets: string[];
}

interface WaveformPoint { x: number; y: number; }
interface Waveform {
  name: string;
  x_label: string;
  y_label: string;
  points: WaveformPoint[];
}
interface SpiceResult {
  success: boolean;
  sim_type: string;
  waveforms: Waveform[];
  op_point: [string, number][];
  error: string | null;
  raw_output: string;
}

interface SpicePanelProps {
  spec: PcbSpec | null;
  workingDir: string;
}

// ── Waveform colours ──────────────────────────────────────────────────────────
const WAVE_COLORS = ["#4488FF","#FF4466","#44FF88","#FFAA44","#CC44FF","#44FFCC","#FF8844","#88FF44"];

// ── Component ─────────────────────────────────────────────────────────────────

export default function SpicePanel({ spec, workingDir }: SpicePanelProps) {
  const [components, setComponents] = useState<SpiceComponent[]>([]);
  const [params, setParams] = useState<SpiceSimParams>({
    sim_type: "op",
    tran_stop: 1e-3, tran_step: 1e-6,
    ac_start: 1.0, ac_stop: 1e6, ac_points: 100,
    dc_source: null, dc_start: 0, dc_stop: 5, dc_step: 0.1,
    probe_nets: [],
  });
  const [result, setResult] = useState<SpiceResult | null>(null);
  const [running, setRunning] = useState(false);
  const [ngspiceAvail, setNgspiceAvail] = useState<boolean | null>(null);
  const [netlistPath, setNetlistPath] = useState<string | null>(null);
  const [selectedWaves, setSelectedWaves] = useState<Set<string>>(new Set());
  const [showRaw, setShowRaw] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    invoke<boolean>("check_ngspice_available").then(setNgspiceAvail).catch(() => setNgspiceAvail(false));
  }, []);

  useEffect(() => {
    if (!spec) { setComponents([]); return; }
    invoke<SpiceComponent[]>("build_spice_components", { spec })
      .then(setComponents)
      .catch(() => {});
  }, [spec]);

  // Auto-select first few waves when result arrives
  useEffect(() => {
    if (result?.waveforms.length) {
      setSelectedWaves(new Set(result.waveforms.slice(0, 4).map(w => w.name)));
    }
  }, [result]);

  // Draw waveform canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#111318";
    ctx.fillRect(0, 0, W, H);

    if (!result?.success || result.waveforms.length === 0) {
      ctx.fillStyle = "#444";
      ctx.font = "13px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(
        result?.error ? "Simulation error — check output below" : "Run a simulation to see waveforms",
        W / 2, H / 2
      );
      return;
    }

    const toPlot = result.waveforms.filter(w => selectedWaves.has(w.name));
    if (toPlot.length === 0) {
      ctx.fillStyle = "#444"; ctx.font = "13px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("Select signals below", W / 2, H / 2);
      return;
    }

    const PAD_L = 56, PAD_R = 16, PAD_T = 16, PAD_B = 36;
    const plotW = W - PAD_L - PAD_R;
    const plotH = H - PAD_T - PAD_B;

    // Global x range
    const allX = toPlot.flatMap(w => w.points.map(p => p.x));
    const allY = toPlot.flatMap(w => w.points.map(p => p.y));
    const xMin = Math.min(...allX); const xMax = Math.max(...allX);
    const yMin = Math.min(...allY); const yMax = Math.max(...allY);
    const yPad = (yMax - yMin) * 0.1 || 0.1;

    const toPlotX = (x: number) => PAD_L + ((x - xMin) / (xMax - xMin || 1)) * plotW;
    const toPlotY = (y: number) => PAD_T + plotH - ((y - (yMin - yPad)) / (yMax - yMin + 2 * yPad || 1)) * plotH;

    // Grid
    ctx.strokeStyle = "#1e2128"; ctx.lineWidth = 0.5;
    for (let i = 0; i <= 5; i++) {
      const y = PAD_T + (i / 5) * plotH;
      ctx.beginPath(); ctx.moveTo(PAD_L, y); ctx.lineTo(PAD_L + plotW, y); ctx.stroke();
      const val = yMax + yPad - (i / 5) * (yMax - yMin + 2 * yPad);
      ctx.fillStyle = "#555"; ctx.font = "9px monospace"; ctx.textAlign = "right";
      ctx.fillText(formatSI(val), PAD_L - 4, y + 3);
    }
    for (let i = 0; i <= 5; i++) {
      const x = PAD_L + (i / 5) * plotW;
      ctx.beginPath(); ctx.moveTo(x, PAD_T); ctx.lineTo(x, PAD_T + plotH); ctx.stroke();
      const val = xMin + (i / 5) * (xMax - xMin);
      ctx.fillStyle = "#555"; ctx.font = "9px monospace"; ctx.textAlign = "center";
      ctx.fillText(formatSI(val), x, PAD_T + plotH + 12);
    }

    // Axes
    ctx.strokeStyle = "#444"; ctx.lineWidth = 1;
    ctx.strokeRect(PAD_L, PAD_T, plotW, plotH);

    // Waveforms
    toPlot.forEach((waveform, wi) => {
      const color = WAVE_COLORS[wi % WAVE_COLORS.length];
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.setLineDash([]);
      ctx.beginPath();
      waveform.points.forEach((p, i) => {
        const px = toPlotX(p.x);
        const py = toPlotY(p.y);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
      // Legend label
      ctx.fillStyle = color; ctx.font = "9px monospace"; ctx.textAlign = "left";
      ctx.fillText(waveform.name, PAD_L + 6, PAD_T + 12 + wi * 12);
    });

    // Axis labels
    ctx.fillStyle = "#666"; ctx.font = "9px monospace"; ctx.textAlign = "center";
    ctx.fillText(toPlot[0]?.x_label ?? "x", W / 2, H - 4);
  }, [result, selectedWaves]);

  const handleGenNetlist = useCallback(async () => {
    if (!spec || !workingDir) return;
    try {
      const path = await invoke<string>("generate_spice_netlist", {
        directory: workingDir, spec, components, params,
      });
      setNetlistPath(path);
    } catch (e) {
      alert(`Netlist generation failed: ${e}`);
    }
  }, [spec, workingDir, components, params]);

  const handleRun = useCallback(async () => {
    if (!workingDir) return;
    setRunning(true);
    setResult(null);
    try {
      await handleGenNetlist();
      const res = await invoke<SpiceResult>("run_spice_simulation", { directory: workingDir, params });
      setResult(res);
    } catch (e) {
      setResult({ success: false, sim_type: params.sim_type, waveforms: [], op_point: [], error: String(e), raw_output: "" });
    } finally {
      setRunning(false);
    }
  }, [workingDir, params, handleGenNetlist]);

  const toggleProbe = (net: string) => {
    setParams(p => {
      const probes = p.probe_nets.includes(net)
        ? p.probe_nets.filter(n => n !== net)
        : [...p.probe_nets, net];
      return { ...p, probe_nets: probes };
    });
  };

  const toggleWave = (name: string) => {
    setSelectedWaves(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });
  };

  const toggleComponent = (ref: string) => {
    setComponents(prev => prev.map(c => c.reference === ref ? { ...c, enabled: !c.enabled } : c));
  };

  if (!spec) {
    return (
      <div className="spice-empty">
        <div className="spice-empty-icon">∿</div>
        <p>Load a PCB project first to run SPICE simulation.</p>
      </div>
    );
  }

  const availableNets = spec.nets.map(n => n.name);

  return (
    <div className="spice-panel">
      {/* Left: config */}
      <div className="spice-config">
        <div className="spice-section">
          <div className="spice-section-title">
            Analysis
            <span className={`spice-tool-badge ${ngspiceAvail ? "ok" : "missing"}`}>
              ngspice: {ngspiceAvail === null ? "?" : ngspiceAvail ? "✓" : "✗"}
            </span>
          </div>
          <div className="spice-sim-types">
            {["op", "tran", "ac"].map(t => (
              <button key={t} className={`spice-sim-btn ${params.sim_type === t ? "active" : ""}`}
                onClick={() => setParams(p => ({ ...p, sim_type: t }))}>
                {t === "op" ? "DC Op" : t === "tran" ? "Transient" : "AC Sweep"}
              </button>
            ))}
          </div>

          {params.sim_type === "tran" && (
            <div className="spice-params">
              <label>Stop time (s)<input className="spice-input" type="number" value={params.tran_stop ?? ""} step="1e-6"
                onChange={e => setParams(p => ({ ...p, tran_stop: parseFloat(e.target.value) }))} /></label>
              <label>Step (s)<input className="spice-input" type="number" value={params.tran_step ?? ""} step="1e-9"
                onChange={e => setParams(p => ({ ...p, tran_step: parseFloat(e.target.value) }))} /></label>
            </div>
          )}
          {params.sim_type === "ac" && (
            <div className="spice-params">
              <label>Start (Hz)<input className="spice-input" type="number" value={params.ac_start ?? ""} onChange={e => setParams(p => ({ ...p, ac_start: parseFloat(e.target.value) }))} /></label>
              <label>Stop (Hz)<input className="spice-input" type="number" value={params.ac_stop ?? ""} onChange={e => setParams(p => ({ ...p, ac_stop: parseFloat(e.target.value) }))} /></label>
              <label>Points/dec<input className="spice-input" type="number" value={params.ac_points ?? ""} onChange={e => setParams(p => ({ ...p, ac_points: parseInt(e.target.value) }))} /></label>
            </div>
          )}
        </div>

        <div className="spice-section">
          <div className="spice-section-title">Probe Nets</div>
          <div className="spice-net-list">
            {availableNets.map(net => (
              <button key={net} className={`spice-net-btn ${params.probe_nets.includes(net) ? "active" : ""}`}
                onClick={() => toggleProbe(net)}>{net}</button>
            ))}
          </div>
        </div>

        <div className="spice-section spice-section-actions">
          <button className="btn btn-sm btn-secondary" onClick={handleGenNetlist} disabled={running}>
            Gen Netlist
          </button>
          <button className="btn btn-sm btn-primary" onClick={handleRun} disabled={running || !ngspiceAvail}>
            {running ? "Running…" : ngspiceAvail ? "Run Sim" : "No ngspice"}
          </button>
          {netlistPath && <span className="spice-netlist-path">{netlistPath}</span>}
        </div>

        <div className="spice-section">
          <div className="spice-section-title">Components</div>
          <div className="spice-comp-list">
            {components.filter(c => c.element_type !== "X").map(c => (
              <div key={c.reference} className={`spice-comp-row ${c.enabled ? "" : "disabled"}`}
                onClick={() => toggleComponent(c.reference)}>
                <span className={`spice-elem-type spice-elem-${c.element_type}`}>{c.element_type}</span>
                <span className="spice-comp-ref">{c.reference}</span>
                <span className="spice-comp-val">{c.value_raw}</span>
                <span className="spice-comp-nets">{c.net_plus}→{c.net_minus}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right: results */}
      <div className="spice-results">
        <canvas ref={canvasRef} className="spice-canvas" width={640} height={320} />

        {result?.waveforms && result.waveforms.length > 0 && (
          <div className="spice-wave-selector">
            {result.waveforms.map((w, i) => (
              <button key={w.name}
                className={`spice-wave-btn ${selectedWaves.has(w.name) ? "active" : ""}`}
                style={{ borderColor: WAVE_COLORS[i % WAVE_COLORS.length] }}
                onClick={() => toggleWave(w.name)}>
                {w.name}
              </button>
            ))}
          </div>
        )}

        {result?.op_point && result.op_point.length > 0 && (
          <div className="spice-op-table">
            <div className="spice-section-title">Operating Point</div>
            {result.op_point.map(([name, val]) => (
              <div key={name} className="spice-op-row">
                <span className="spice-op-name">{name}</span>
                <span className="spice-op-val">{formatSI(val)}</span>
              </div>
            ))}
          </div>
        )}

        {result?.error && (
          <div className="spice-error">{result.error}</div>
        )}

        {result && (
          <div className="spice-raw-toggle">
            <button className="btn btn-xs btn-secondary" onClick={() => setShowRaw(s => !s)}>
              {showRaw ? "Hide" : "Show"} raw output
            </button>
            {showRaw && <pre className="spice-raw">{result.raw_output}</pre>}
          </div>
        )}
      </div>
    </div>
  );
}

function formatSI(val: number): string {
  const abs = Math.abs(val);
  if (abs === 0) return "0";
  if (abs >= 1e9)  return (val / 1e9).toFixed(3) + "G";
  if (abs >= 1e6)  return (val / 1e6).toFixed(3) + "M";
  if (abs >= 1e3)  return (val / 1e3).toFixed(3) + "k";
  if (abs >= 1)    return val.toFixed(4);
  if (abs >= 1e-3) return (val * 1e3).toFixed(3) + "m";
  if (abs >= 1e-6) return (val * 1e6).toFixed(3) + "µ";
  if (abs >= 1e-9) return (val * 1e9).toFixed(3) + "n";
  return val.toExponential(3);
}
