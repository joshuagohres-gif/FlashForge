import { useEffect, useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// ── Circuit spec types ──────────────────────────────────────────────────────

interface SpecModule {
  type: string;
  name?: string;
  connections: Record<string, string>;
}

interface FpgaConfig {
  top_module: string;
  source_files: string[];
  constraint_file?: string;
  clock_frequency_mhz?: number;
}

interface CircuitSpec {
  board: string | null;
  modules: SpecModule[];
  project_type?: string;
  fpga_config?: FpgaConfig;
}

// ── CAD spec types ───────────────────────────────────────────────────────────

type CadSpec = Record<string, unknown>;

// ── PCB spec type ────────────────────────────────────────────────────────────

type PcbSpec = Record<string, unknown>;

// ── Unified record ───────────────────────────────────────────────────────────

type SpecKind = "circuit" | "cad" | "pcb";

interface SpecRecord {
  id: number;
  kind: SpecKind;
  timestamp: Date;
  data: CircuitSpec | CadSpec | PcbSpec;
}

let recordCounter = 0;

// ── Panel ─────────────────────────────────────────────────────────────────────

export default function SpecsPanel() {
  const [history, setHistory] = useState<SpecRecord[]>([]);
  const [selected, setSelected] = useState<SpecRecord | null>(null);
  const [editJson, setEditJson] = useState("");
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveOk, setSaveOk] = useState(false);
  const [viewMode, setViewMode] = useState<"visual" | "json">("visual");
  const [workDir, setWorkDir] = useState("");

  // Load specs from disk on mount
  useEffect(() => {
    invoke<string>("get_working_dir").then(async (dir) => {
      setWorkDir(dir);
      const initialRecords: SpecRecord[] = [];

      // Load circuit spec
      try {
        const circuit = await invoke<CircuitSpec | null>("read_project_spec", { directory: dir });
        if (circuit && (circuit.board || circuit.modules.length > 0)) {
          initialRecords.push({ id: ++recordCounter, kind: "circuit", timestamp: new Date(), data: circuit });
        }
      } catch {}

      // Load CAD spec
      try {
        const cad = await invoke<CadSpec | null>("read_cad_spec", { directory: dir });
        if (cad && (cad.component || cad.overall_dimensions)) {
          initialRecords.push({ id: ++recordCounter, kind: "cad", timestamp: new Date(), data: cad });
        }
      } catch {}

      // Load PCB spec
      try {
        const pcb = await invoke<PcbSpec | null>("read_pcb_spec", { directory: dir });
        if (pcb && pcb.components !== undefined && pcb.nets !== undefined) {
          initialRecords.push({ id: ++recordCounter, kind: "pcb", timestamp: new Date(), data: pcb });
        }
      } catch {}

      if (initialRecords.length > 0) {
        setHistory(initialRecords);
        setSelected(initialRecords[0]);
        setEditJson(JSON.stringify(initialRecords[0].data, null, 2));
      }
    }).catch(() => {});
  }, []);

  // Circuit spec updates from LLM
  useEffect(() => {
    const unsub = listen<CircuitSpec>("chat:spec-updated", (event) => {
      const spec = event.payload;
      if (!spec || (!spec.board && (!spec.modules || spec.modules.length === 0))) return;
      const record: SpecRecord = { id: ++recordCounter, kind: "circuit", timestamp: new Date(), data: spec };
      setHistory((prev) => [record, ...prev]);
      setSelected(record);
      setEditJson(JSON.stringify(spec, null, 2));
      setEditError("");
    });
    return () => { unsub.then((fn) => fn()); };
  }, []);

  // CAD spec updates from LLM
  useEffect(() => {
    const unsub = listen<CadSpec>("chat:cad-spec-updated", (event) => {
      const spec = event.payload;
      if (!spec || (!spec.component && !spec.overall_dimensions)) return;
      const record: SpecRecord = { id: ++recordCounter, kind: "cad", timestamp: new Date(), data: spec };
      setHistory((prev) => [record, ...prev]);
      setSelected(record);
      setEditJson(JSON.stringify(spec, null, 2));
      setEditError("");
    });
    return () => { unsub.then((fn) => fn()); };
  }, []);

  // PCB spec updates (from main chat or PCB chat)
  useEffect(() => {
    const unsubs = [
      listen<PcbSpec>("chat:pcb-spec-updated", (event) => {
        const spec = event.payload;
        if (!spec || spec.components === undefined) return;
        const record: SpecRecord = { id: ++recordCounter, kind: "pcb", timestamp: new Date(), data: spec };
        setHistory((prev) => [record, ...prev]);
        setSelected(record);
        setEditJson(JSON.stringify(spec, null, 2));
        setEditError("");
      }),
      listen<PcbSpec>("pcb:pcb-spec-updated", (event) => {
        const spec = event.payload;
        if (!spec || spec.components === undefined) return;
        const record: SpecRecord = { id: ++recordCounter, kind: "pcb", timestamp: new Date(), data: spec };
        setHistory((prev) => [record, ...prev]);
        setSelected(record);
        setEditJson(JSON.stringify(spec, null, 2));
        setEditError("");
      }),
    ];
    return () => { unsubs.forEach((p) => p.then((fn) => fn())); };
  }, []);

  const selectRecord = useCallback((rec: SpecRecord) => {
    setSelected(rec);
    setEditJson(JSON.stringify(rec.data, null, 2));
    setEditError("");
    setSaveOk(false);
  }, []);

  const handleJsonChange = useCallback((val: string) => {
    setEditJson(val);
    setEditError("");
    setSaveOk(false);
    try { JSON.parse(val); } catch (e: any) { setEditError(e.message); }
  }, []);

  const handleSave = useCallback(async () => {
    if (editError || !workDir || !selected) return;
    let parsed: any;
    try { parsed = JSON.parse(editJson); } catch (e: any) { setEditError(e.message); return; }
    setSaving(true);
    try {
      if (selected.kind === "circuit") {
        await invoke("write_project_spec", { directory: workDir, spec: parsed });
      } else if (selected.kind === "cad") {
        await invoke("write_cad_spec", { directory: workDir, spec: parsed });
      } else {
        await invoke("write_pcb_spec", { directory: workDir, spec: parsed });
      }
      const updated: SpecRecord = { ...selected, data: parsed };
      setSelected(updated);
      setHistory((prev) => prev.map((r) => (r.id === selected.id ? updated : r)));
      setSaveOk(true);
      setTimeout(() => setSaveOk(false), 2000);
    } catch (e: any) {
      setEditError(String(e));
    } finally {
      setSaving(false);
    }
  }, [editJson, editError, workDir, selected]);

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(editJson).catch(() => {});
  }, [editJson]);

  const kindLabel = (k: SpecKind) => k === "circuit" ? "Circuit" : k === "cad" ? "CAD" : "PCB";
  const kindColor = (k: SpecKind) => k === "circuit" ? "var(--accent)" : k === "cad" ? "#ab47bc" : "#FFD700";

  const recordTitle = (rec: SpecRecord) => {
    if (rec.kind === "circuit") {
      const c = rec.data as CircuitSpec;
      return c.board ?? "unknown board";
    }
    const c = rec.data as CadSpec;
    return (c.component as string) ?? "unnamed part";
  };

  const recordSub = (rec: SpecRecord) => {
    if (rec.kind === "circuit") {
      const c = rec.data as CircuitSpec;
      return `${c.modules.length} module${c.modules.length !== 1 ? "s" : ""}`;
    }
    const c = rec.data as CadSpec;
    const feats = Array.isArray(c.features) ? c.features.length : 0;
    return `${feats} feature${feats !== 1 ? "s" : ""}`;
  };

  return (
    <div style={{ display: "flex", height: "100%", background: "var(--bg-primary)", color: "var(--text-primary)", fontFamily: "var(--font-mono)" }}>
      {/* ── History sidebar ── */}
      <div style={{ width: 230, flexShrink: 0, borderRight: "1px solid var(--border)", background: "var(--bg-secondary)", display: "flex", flexDirection: "column" }}>
        <div style={{ padding: "14px 12px 10px", borderBottom: "1px solid var(--border)", fontSize: 11, color: "var(--text-secondary)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
          Session History
        </div>
        <div style={{ flex: 1, overflowY: "auto" }}>
          {history.length === 0 ? (
            <div style={{ padding: "16px 12px", color: "var(--text-muted)", fontSize: 12 }}>
              No specs yet — chat with the AI about a circuit or enclosure.
            </div>
          ) : history.map((rec) => (
            <button
              key={rec.id}
              onClick={() => selectRecord(rec)}
              style={{
                width: "100%", textAlign: "left", padding: "10px 12px",
                background: selected?.id === rec.id ? "var(--bg-tertiary)" : "none",
                border: "none", borderBottom: "1px solid var(--border)",
                color: selected?.id === rec.id ? "var(--text-primary)" : "var(--text-secondary)",
                cursor: "pointer", fontFamily: "var(--font-mono)", fontSize: 12,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
                <span style={{ fontSize: 10, padding: "1px 5px", borderRadius: 3, background: "var(--bg-primary)", color: kindColor(rec.kind), border: `1px solid ${kindColor(rec.kind)}`, flexShrink: 0 }}>
                  {kindLabel(rec.kind)}
                </span>
                <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {recordTitle(rec)}
                </span>
              </div>
              <div style={{ color: "var(--text-muted)", fontSize: 11 }}>{recordSub(rec)}</div>
              <div style={{ color: "var(--text-muted)", fontSize: 10, marginTop: 2 }}>{rec.timestamp.toLocaleTimeString()}</div>
            </button>
          ))}
        </div>
      </div>

      {/* ── Detail pane ── */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", borderBottom: "1px solid var(--border)", background: "var(--bg-secondary)", flexShrink: 0 }}>
          {selected && (
            <span style={{ fontSize: 11, padding: "2px 7px", borderRadius: 3, border: `1px solid ${kindColor(selected.kind)}`, color: kindColor(selected.kind) }}>
              {kindLabel(selected.kind)}
            </span>
          )}
          <span style={{ fontWeight: 700, fontSize: 15 }}>
            {selected ? recordTitle(selected) : "Specs"}
          </span>
          {selected && (
            <span style={{ color: "var(--text-muted)", fontSize: 12 }}>{recordSub(selected)}</span>
          )}
          <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
            {(["visual", "json"] as const).map((m) => (
              <button key={m} onClick={() => setViewMode(m)} style={{
                padding: "4px 10px", fontSize: 12, cursor: "pointer", borderRadius: 4,
                border: "1px solid var(--border)",
                background: viewMode === m ? "var(--bg-tertiary)" : "none",
                color: viewMode === m ? "var(--accent)" : "var(--text-secondary)",
              }}>{m === "visual" ? "Visual" : "JSON"}</button>
            ))}
          </div>
        </div>

        {/* Body */}
        {!selected ? (
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", fontSize: 13 }}>
            No spec loaded
          </div>
        ) : viewMode === "visual" ? (
          selected.kind === "circuit"
            ? <CircuitVisualView spec={selected.data as CircuitSpec} />
            : <CadVisualView spec={selected.data as CadSpec} />
        ) : (
          <JsonEditor
            value={editJson} error={editError} saving={saving} saveOk={saveOk}
            onChange={handleJsonChange} onSave={handleSave} onCopy={handleCopy}
          />
        )}
      </div>
    </div>
  );
}

// ── Circuit visual view ───────────────────────────────────────────────────────

function CircuitVisualView({ spec }: { spec: CircuitSpec }) {
  const pinColor = (pin: string) => {
    const p = pin.toUpperCase();
    if (p === "VCC" || p === "VIN" || p === "3V3" || p === "5V") return "#e53935";
    if (p === "GND") return "#8b949e";
    if (p.startsWith("SDA") || p.startsWith("SCL")) return "#ab47bc";
    if (p.startsWith("MOSI") || p.startsWith("MISO") || p.startsWith("SCK") || p.startsWith("CS")) return "#26c6da";
    return "#42a5f5";
  };

  return (
    <div style={{ flex: 1, overflowY: "auto", padding: 20 }}>
      <SectionLabel>Board</SectionLabel>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "var(--bg-secondary)", border: "1px solid var(--border)", borderRadius: 6, padding: "6px 12px", marginBottom: 20 }}>
        <span style={{ color: "var(--accent)", fontSize: 13, fontWeight: 600 }}>{spec.board ?? "—"}</span>
        {spec.project_type && <Tag>{spec.project_type}</Tag>}
      </div>

      {spec.fpga_config && (
        <>
          <SectionLabel>FPGA Config</SectionLabel>
          <InfoCard style={{ marginBottom: 20 }}>
            <KV k="top module" v={spec.fpga_config.top_module} />
            {spec.fpga_config.constraint_file && <KV k="constraints" v={spec.fpga_config.constraint_file} />}
            {spec.fpga_config.clock_frequency_mhz && <KV k="clock" v={`${spec.fpga_config.clock_frequency_mhz} MHz`} />}
            <KV k="sources" v={spec.fpga_config.source_files.join(", ")} />
          </InfoCard>
        </>
      )}

      {spec.modules.length > 0 && (
        <>
          <SectionLabel>Modules ({spec.modules.length})</SectionLabel>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {spec.modules.map((mod, i) => (
              <div key={i} style={{ background: "var(--bg-secondary)", border: "1px solid var(--border)", borderRadius: 6, overflow: "hidden" }}>
                <div style={{ padding: "7px 12px", background: "var(--bg-tertiary)", borderBottom: "1px solid var(--border)", display: "flex", gap: 8, alignItems: "center" }}>
                  <span style={{ color: "var(--accent)", fontWeight: 600, fontSize: 13 }}>{mod.type}</span>
                  {mod.name && <span style={{ color: "var(--text-muted)", fontSize: 11 }}>({mod.name})</span>}
                </div>
                <div style={{ padding: "8px 12px", display: "flex", flexDirection: "column", gap: 4 }}>
                  {Object.entries(mod.connections).map(([mp, bp]) => (
                    <div key={mp} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                      <span style={{ color: "var(--text-secondary)", minWidth: 60 }}>{mp}</span>
                      <span style={{ color: "var(--text-muted)", fontSize: 10 }}>→</span>
                      <span style={{ color: pinColor(bp), fontWeight: 500, background: "var(--bg-primary)", padding: "1px 6px", borderRadius: 3, fontSize: 11 }}>{bp}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ── CAD spec visual view ──────────────────────────────────────────────────────

function CadVisualView({ spec }: { spec: CadSpec }) {
  const dims = spec.overall_dimensions as Record<string, number> | undefined;
  const body = spec.body as Record<string, unknown> | undefined;
  const features = Array.isArray(spec.features) ? spec.features as Record<string, unknown>[] : [];
  const mfg = spec.manufacturing as Record<string, unknown> | undefined;
  const tol = spec.tolerances as Record<string, number> | undefined;

  return (
    <div style={{ flex: 1, overflowY: "auto", padding: 20 }}>
      {/* Component name + description */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ color: "#ab47bc", fontWeight: 700, fontSize: 16, marginBottom: 4 }}>
          {(spec.component as string) ?? "Unnamed Part"}
        </div>
        {!!spec.description && (
          <div style={{ color: "var(--text-secondary)", fontSize: 13, lineHeight: 1.5 }}>
            {spec.description as string}
          </div>
        )}
      </div>

      {/* Dimensions */}
      {dims && (
        <>
          <SectionLabel>Dimensions ({(spec.units as string) ?? "mm"})</SectionLabel>
          <InfoCard style={{ marginBottom: 20 }}>
            {dims.width !== undefined && <KV k="width" v={`${dims.width} ${spec.units ?? "mm"}`} />}
            {dims.height !== undefined && <KV k="height" v={`${dims.height} ${spec.units ?? "mm"}`} />}
            {dims.depth !== undefined && <KV k="depth" v={`${dims.depth} ${spec.units ?? "mm"}`} />}
          </InfoCard>
        </>
      )}

      {/* Body */}
      {body && (
        <>
          <SectionLabel>Body</SectionLabel>
          <InfoCard style={{ marginBottom: 20 }}>
            {!!body.type && <KV k="shape" v={body.type as string} />}
            {body.wall_thickness !== undefined && <KV k="wall" v={`${body.wall_thickness} mm`} />}
            {body.corner_radius !== undefined && <KV k="radius" v={`${body.corner_radius} mm`} />}
            {!!body.material && <KV k="material" v={body.material as string} />}
          </InfoCard>
        </>
      )}

      {/* Features */}
      {features.length > 0 && (
        <>
          <SectionLabel>Features ({features.length})</SectionLabel>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 20 }}>
            {features.map((f, i) => (
              <div key={i} style={{ background: "var(--bg-secondary)", border: "1px solid var(--border)", borderRadius: 5, padding: "8px 12px", fontSize: 12 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: !!(f.purpose || f.face || f.shape) ? 4 : 0 }}>
                  <span style={{ color: "#ab47bc", fontWeight: 600 }}>{f.type as string}</span>
                  {!!f.shape && <Tag>{f.shape as string}</Tag>}
                  {!!f.face && <Tag>{f.face as string} face</Tag>}
                  {!!f.pattern && <Tag>{f.pattern as string}</Tag>}
                </div>
                {!!f.purpose && <div style={{ color: "var(--text-muted)", fontSize: 11 }}>{f.purpose as string}</div>}
                <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", marginTop: 4 }}>
                  {f.diameter !== undefined && <Dim k="ø" v={`${f.diameter}`} />}
                  {f.width !== undefined && <Dim k="w" v={`${f.width}`} />}
                  {f.height !== undefined && <Dim k="h" v={`${f.height}`} />}
                  {f.depth !== undefined && <Dim k="d" v={`${f.depth}`} />}
                  {f.count !== undefined && <Dim k="count" v={`${f.count}`} />}
                  {f.radius !== undefined && <Dim k="r" v={`${f.radius}`} />}
                  {f.size !== undefined && <Dim k="size" v={`${f.size}`} />}
                  {f.wall_thickness !== undefined && <Dim k="wall" v={`${f.wall_thickness}`} />}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Tolerances */}
      {tol && (
        <>
          <SectionLabel>Tolerances</SectionLabel>
          <InfoCard style={{ marginBottom: 20 }}>
            {Object.entries(tol).map(([k, v]) => <KV key={k} k={k.replace(/_/g, " ")} v={`±${v} mm`} />)}
          </InfoCard>
        </>
      )}

      {/* Manufacturing */}
      {mfg && (
        <>
          <SectionLabel>Manufacturing</SectionLabel>
          <InfoCard style={{ marginBottom: 20 }}>
            {!!mfg.process && <KV k="process" v={mfg.process as string} />}
            {mfg.layer_height !== undefined && <KV k="layer height" v={`${mfg.layer_height} mm`} />}
            {!!mfg.infill && <KV k="infill" v={mfg.infill as string} />}
            {mfg.supports_needed !== undefined && <KV k="supports" v={(mfg.supports_needed as boolean) ? "yes" : "no"} />}
          </InfoCard>
          {Array.isArray(mfg.notes) && (mfg.notes as string[]).map((n, i) => (
            <div key={i} style={{ fontSize: 12, color: "var(--text-secondary)", padding: "4px 0", borderTop: i === 0 ? "1px solid var(--border)" : "none" }}>• {n}</div>
          ))}
        </>
      )}
    </div>
  );
}

// ── JSON editor ───────────────────────────────────────────────────────────────

function JsonEditor({ value, error, saving, saveOk, onChange, onSave, onCopy }: {
  value: string; error: string; saving: boolean; saveOk: boolean;
  onChange: (v: string) => void; onSave: () => void; onCopy: () => void;
}) {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        style={{
          flex: 1, resize: "none", padding: 16, fontFamily: "var(--font-mono)",
          fontSize: 12, lineHeight: 1.6, background: "var(--bg-primary)",
          color: error ? "var(--danger)" : "var(--text-primary)",
          border: "none", outline: "none", borderBottom: "1px solid var(--border)",
        }}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 14px", background: "var(--bg-secondary)", flexShrink: 0 }}>
        {error
          ? <span style={{ color: "var(--danger)", fontSize: 11, flex: 1, fontFamily: "var(--font-mono)" }}>{error}</span>
          : <span style={{ flex: 1 }} />}
        <button onClick={onCopy} style={btnStyle("secondary")}>Copy JSON</button>
        <button onClick={onSave} disabled={!!error || saving} style={btnStyle(saveOk ? "success" : "primary")}>
          {saving ? "Saving…" : saveOk ? "Saved ✓" : "Save & Apply"}
        </button>
      </div>
    </div>
  );
}

// ── Shared micro-components ───────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
      {children}
    </div>
  );
}

function InfoCard({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ background: "var(--bg-secondary)", border: "1px solid var(--border)", borderRadius: 6, padding: "10px 12px", fontSize: 12, display: "flex", flexDirection: "column", gap: 4, ...style }}>
      {children}
    </div>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <span style={{ color: "var(--text-secondary)", marginRight: 6 }}>{k}:</span>
      <span style={{ color: "var(--text-primary)" }}>{v}</span>
    </div>
  );
}

function Dim({ k, v }: { k: string; v: string }) {
  return (
    <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
      <span style={{ color: "var(--text-secondary)" }}>{k} </span>{v}
    </span>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontSize: 10, background: "var(--bg-primary)", border: "1px solid var(--border)", borderRadius: 3, padding: "1px 5px", color: "var(--text-muted)" }}>
      {children}
    </span>
  );
}

function btnStyle(variant: "primary" | "secondary" | "success"): React.CSSProperties {
  const base: React.CSSProperties = {
    padding: "5px 12px", fontSize: 12, cursor: "pointer", borderRadius: 4,
    border: "1px solid var(--border)", fontFamily: "var(--font-mono)",
  };
  if (variant === "primary") return { ...base, background: "var(--accent)", color: "#0d1117", borderColor: "var(--accent)" };
  if (variant === "success") return { ...base, background: "var(--success)", color: "#0d1117", borderColor: "var(--success)" };
  return { ...base, background: "none", color: "var(--text-secondary)" };
}
