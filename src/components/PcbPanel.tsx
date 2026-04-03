import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import PcbViewer, { PcbSpec } from "./PcbViewer";
import PcbChatView from "./PcbChatView";
import SchematicView from "./SchematicView";
import SpicePanel from "./SpicePanel";
import Pcb3DView from "./Pcb3DView";
import AutoPlacePanel from "./AutoPlacePanel";

// ── Supporting types ──────────────────────────────────────────────────────────

interface ProjectEntry {
  name: string;
  path: string;
  component_count: number;
  net_count: number;
  modified: number;
}

interface DrcIssue {
  severity: string;
  rule: string;
  description: string;
  location?: [number, number];
  layer?: string;
  component?: string;
}

interface ImportResult {
  spec: PcbSpec;
  warnings: string[];
}

type SubView = "viewer" | "json" | "bom" | "drc";
type MainView = "layout" | "schematic" | "3d" | "sim" | "autoplace";

interface CircuitSpec {
  board?: string;
  modules: { type: string; name?: string; connections: Record<string, string> }[];
}

// ── Panel ─────────────────────────────────────────────────────────────────────

export default function PcbPanel() {
  const [workingDir, setWorkingDir] = useState<string>("");
  const [recentProjects, setRecentProjects] = useState<ProjectEntry[]>([]);
  const [project, setProject] = useState<PcbSpec | null>(null);
  const [circuitSpec, setCircuitSpec] = useState<CircuitSpec | null>(null);
  const [selectedRef, setSelectedRef] = useState<string | null>(null);
  const [mainView, setMainView] = useState<MainView>("layout");
  const [subView, setSubView] = useState<SubView>("viewer");
  const [drcIssues, setDrcIssues] = useState<DrcIssue[]>([]);
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [kicadAvailable, setKicadAvailable] = useState(false);
  const [freeroutingAvailable, setFreeroutingAvailable] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const dirInputRef = useRef<HTMLInputElement>(null);

  // ── Init ───────────────────────────────────────────────────────────────────

  useEffect(() => {
    // Get working dir from main bridge default
    invoke<string>("get_working_dir")
      .then((dir) => {
        setWorkingDir(dir);
        invoke("set_pcb_working_dir", { dir }).catch(() => {});
        return dir;
      })
      .then((dir) => loadRecentProjects(dir))
      .catch(() => {});

    invoke<boolean>("check_kicad_available").then(setKicadAvailable).catch(() => {});
    invoke<boolean>("check_freerouting_available_cmd").then(setFreeroutingAvailable).catch(() => {});

    // Load circuit spec for schematic view
    invoke<string>("get_working_dir").then(async (dir) => {
      try {
        const cs = await invoke<CircuitSpec | null>("read_project_spec", { directory: dir });
        if (cs) setCircuitSpec(cs);
      } catch { /* ignore */ }
    }).catch(() => {});
  }, []);

  // Listen for PCB spec updates from main chat or PCB chat
  useEffect(() => {
    const unsubs = [
      listen<PcbSpec>("pcb:pcb-spec-updated", (ev) => { applySpec(ev.payload); }),
      listen<PcbSpec>("chat:pcb-spec-updated", (ev) => { applySpec(ev.payload); }),
      listen<CircuitSpec>("chat:spec-updated",  (ev) => { setCircuitSpec(ev.payload); }),
    ];
    return () => { unsubs.forEach((p) => p.then((fn) => fn())); };
  }, []);

  // ── Helpers ────────────────────────────────────────────────────────────────

  const loadRecentProjects = async (dir: string) => {
    try {
      const projects = await invoke<ProjectEntry[]>("scan_pcb_projects", { root: dir });
      setRecentProjects(projects);
    } catch { /* ignore */ }
  };

  const applySpec = useCallback((spec: PcbSpec) => {
    setProject(spec);
    setJsonText(JSON.stringify(spec, null, 2));
    setDrcIssues([]);
  }, []);

  const loadProject = async (path: string) => {
    try {
      const spec = await invoke<PcbSpec | null>("read_pcb_spec", { directory: path });
      if (spec) {
        applySpec(spec);
        setWorkingDir(path);
        await invoke("set_pcb_working_dir", { dir: path });
        setStatus(`Loaded: ${spec.name}`);
        setTimeout(() => setStatus(null), 2000);
      }
    } catch (e) {
      setStatus(`Error loading project: ${e}`);
    }
  };

  const handleDirChange = async (dir: string) => {
    setWorkingDir(dir);
    await invoke("set_pcb_working_dir", { dir }).catch(() => {});
    await loadRecentProjects(dir);
    // Try to load a PCB spec from the new dir
    try {
      const spec = await invoke<PcbSpec | null>("read_pcb_spec", { directory: dir });
      if (spec) applySpec(spec);
    } catch { /* no spec yet */ }
    // Load circuit spec for schematic
    try {
      const cs = await invoke<CircuitSpec | null>("read_project_spec", { directory: dir });
      if (cs) setCircuitSpec(cs);
    } catch { /* no circuit spec */ }
  };

  const handleImportCircuitSpec = async () => {
    if (!workingDir) return;
    try {
      const result = await invoke<ImportResult>("import_circuit_spec", {
        pcbDir: workingDir,
        circuitDir: workingDir,
      });
      applySpec(result.spec);
      setImportWarnings(result.warnings);
      setStatus("Circuit spec imported — assign footprints and route traces in chat");
      setTimeout(() => setStatus(null), 4000);
    } catch (e) {
      setStatus(`Import failed: ${e}`);
      setTimeout(() => setStatus(null), 3000);
    }
  };

  const handleRunDrc = async () => {
    if (!project) return;
    setSubView("drc");
    try {
      const issues = await invoke<DrcIssue[]>("run_software_drc", { spec: project });
      setDrcIssues(issues);
    } catch (e) {
      setStatus(`DRC failed: ${e}`);
    }
  };

  const handleExportGerbers = async () => {
    if (!workingDir || !project) return;
    setExporting(true);
    try {
      // First generate KiCad file, then export gerbers
      await invoke("generate_kicad_pcb", { directory: workingDir, spec: project });
      const outDir = await invoke<string>("export_gerbers", { directory: workingDir });
      setStatus(`Gerbers saved to ${outDir}`);
    } catch (e) {
      setStatus(`Export failed: ${e}`);
    } finally {
      setExporting(false);
      setTimeout(() => setStatus(null), 4000);
    }
  };

  const handleExportKicad = async () => {
    if (!workingDir || !project) return;
    setExporting(true);
    try {
      await invoke("generate_kicad_pcb", { directory: workingDir, spec: project });
      setStatus(`KiCad file saved to ${workingDir}/flashforge.kicad_pcb`);
    } catch (e) {
      setStatus(`Export failed: ${e}`);
    } finally {
      setExporting(false);
      setTimeout(() => setStatus(null), 3000);
    }
  };

  const handleExportBom = async () => {
    if (!workingDir || !project) return;
    try {
      const path = await invoke<string>("export_bom_csv", {
        directory: workingDir,
        spec: project,
      });
      setStatus(`BOM saved to ${path}`);
      setTimeout(() => setStatus(null), 3000);
    } catch (e) {
      setStatus(`BOM export failed: ${e}`);
    }
  };

  const handleSaveJson = () => {
    setJsonError(null);
    try {
      const parsed = JSON.parse(jsonText) as PcbSpec;
      setProject(parsed);
      invoke("write_pcb_spec", { directory: workingDir, spec: parsed }).catch(() => {});
      setStatus("Saved");
      setTimeout(() => setStatus(null), 1500);
    } catch (e: unknown) {
      setJsonError(`JSON error: ${e}`);
    }
  };

  const handleSpecUpdated = useCallback(async () => {
    try {
      const spec = await invoke<PcbSpec | null>("read_pcb_spec", { directory: workingDir });
      if (spec) applySpec(spec);
    } catch { /* ignore */ }
  }, [workingDir, applySpec]);

  // ── Render ─────────────────────────────────────────────────────────────────

  const errorCount = drcIssues.filter((i) => i.severity === "error").length;
  const warnCount  = drcIssues.filter((i) => i.severity === "warning").length;

  return (
    <div className="pcb-panel">
      {/* ── Left sidebar ─────────────────────────────────────────────────── */}
      <aside className="pcb-sidebar">
        <div className="pcb-sidebar-section">
          <label className="pcb-sidebar-label">Working Directory</label>
          <input
            ref={dirInputRef}
            className="pcb-dir-input"
            value={workingDir}
            onChange={(e) => setWorkingDir(e.target.value)}
            onBlur={(e) => handleDirChange(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") handleDirChange(workingDir); }}
            placeholder="/path/to/project"
          />
        </div>

        <div className="pcb-sidebar-section">
          <div className="pcb-sidebar-row">
            <label className="pcb-sidebar-label">Recent Projects</label>
            <button
              className="btn btn-xs btn-secondary"
              onClick={() => loadRecentProjects(workingDir)}
              title="Refresh"
            >↺</button>
          </div>
          <div className="pcb-project-list">
            {recentProjects.length === 0 && (
              <span className="pcb-empty-hint">No projects found</span>
            )}
            {recentProjects.map((p) => (
              <button
                key={p.path}
                className={`pcb-project-item ${workingDir === p.path && project?.name === p.name ? "active" : ""}`}
                onClick={() => loadProject(p.path)}
                title={p.path}
              >
                <span className="pcb-proj-name">{p.name}</span>
                <span className="pcb-proj-meta">{p.component_count}C / {p.net_count}N</span>
              </button>
            ))}
          </div>
        </div>

        <div className="pcb-sidebar-section">
          <button
            className="btn btn-sm btn-secondary pcb-full-btn"
            onClick={handleImportCircuitSpec}
          >
            Import Circuit Spec
          </button>
          {importWarnings.length > 0 && (
            <div className="pcb-import-warnings">
              {importWarnings.map((w, i) => (
                <div key={i} className="pcb-import-warn">⚠ {w}</div>
              ))}
            </div>
          )}
        </div>

        {project && (
          <div className="pcb-sidebar-section">
            <div className="pcb-board-summary">
              <div className="pcb-board-stat">
                <span className="pcb-stat-label">Board</span>
                <span>{project.board.width}×{project.board.height} mm</span>
              </div>
              <div className="pcb-board-stat">
                <span className="pcb-stat-label">Layers</span>
                <span>{project.stack_up.layer_count}L {project.stack_up.material}</span>
              </div>
              <div className="pcb-board-stat">
                <span className="pcb-stat-label">Finish</span>
                <span>{project.stack_up.finish}</span>
              </div>
              <div className="pcb-board-stat">
                <span className="pcb-stat-label">Components</span>
                <span>{project.components.length}</span>
              </div>
              <div className="pcb-board-stat">
                <span className="pcb-stat-label">Nets</span>
                <span>{project.nets.length}</span>
              </div>
              <div className="pcb-board-stat">
                <span className="pcb-stat-label">Traces</span>
                <span>{project.traces.length}</span>
              </div>
            </div>
          </div>
        )}

        <div className="pcb-sidebar-section pcb-sidebar-export">
          <label className="pcb-sidebar-label">Export</label>
          <button
            className="btn btn-sm btn-secondary pcb-full-btn"
            onClick={handleExportKicad}
            disabled={!project || exporting}
            title="Generate .kicad_pcb (always available)"
          >
            {exporting ? "…" : "KiCad (.kicad_pcb)"}
          </button>
          <button
            className="btn btn-sm btn-secondary pcb-full-btn"
            onClick={handleExportGerbers}
            disabled={!project || exporting || !kicadAvailable}
            title={kicadAvailable ? "Export Gerber files" : "Requires kicad-cli"}
          >
            {exporting ? "…" : `Gerbers${!kicadAvailable ? " (no kicad-cli)" : ""}`}
          </button>
          <button
            className="btn btn-sm btn-secondary pcb-full-btn"
            onClick={handleExportBom}
            disabled={!project}
            title="Export Bill of Materials CSV"
          >
            BOM (.csv)
          </button>
        </div>

        <div className="pcb-sidebar-section">
          <div className="pcb-tools-info">
            <span className={`pcb-tool-badge ${kicadAvailable ? "available" : "missing"}`}>
              KiCad CLI: {kicadAvailable ? "✓" : "✗"}
            </span>
            <span className={`pcb-tool-badge ${freeroutingAvailable ? "available" : "missing"}`}>
              Freerouting: {freeroutingAvailable ? "✓" : "✗"}
            </span>
          </div>
        </div>

        {status && <div className="pcb-status-bar">{status}</div>}
      </aside>

      {/* ── Centre + Right: main-view area ───────────────────────────────── */}
      <div className="pcb-main-area">
        {/* Top-level view selector */}
        <div className="pcb-main-tabs">
          {([
            { id: "layout",    label: "Layout" },
            { id: "schematic", label: "Schematic" },
            { id: "3d",        label: "3D View" },
            { id: "sim",       label: "SPICE Sim" },
            { id: "autoplace", label: "Auto-Place" },
          ] as { id: MainView; label: string }[]).map((t) => (
            <button
              key={t.id}
              className={`pcb-main-tab ${mainView === t.id ? "active" : ""}`}
              onClick={() => setMainView(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* ── Layout view (viewer pane + chat) ─────────────────────────── */}
        {mainView === "layout" && (
          <div className="pcb-layout-view">
            <div className="pcb-viewer-pane">
              <div className="pcb-sub-tabs">
                {(["viewer", "json", "bom", "drc"] as SubView[]).map((v) => (
                  <button
                    key={v}
                    className={`pcb-sub-tab ${subView === v ? "active" : ""}`}
                    onClick={() => {
                      setSubView(v);
                      if (v === "drc" && project) handleRunDrc();
                    }}
                  >
                    {v === "drc" && drcIssues.length > 0
                      ? `DRC (${errorCount}E ${warnCount}W)`
                      : v.toUpperCase()}
                  </button>
                ))}
              </div>

              <div className="pcb-sub-content">
                {/* VIEWER */}
                {subView === "viewer" && (
                  project
                    ? <PcbViewer
                        spec={project}
                        selectedRef={selectedRef}
                        onSelectComponent={setSelectedRef}
                      />
                    : <div className="pcb-empty-viewer">
                        <div className="pcb-empty-icon">⬛</div>
                        <p>No PCB loaded. Import a circuit spec or describe a board in the chat.</p>
                      </div>
                )}

                {/* JSON EDITOR */}
                {subView === "json" && (
                  <div className="pcb-json-editor">
                    <div className="pcb-json-toolbar">
                      <button className="btn btn-sm btn-primary" onClick={handleSaveJson}>
                        Save & Apply
                      </button>
                      {jsonError && <span className="pcb-json-error">{jsonError}</span>}
                    </div>
                    <textarea
                      className="pcb-json-textarea"
                      value={jsonText}
                      onChange={(e) => { setJsonText(e.target.value); setJsonError(null); }}
                      spellCheck={false}
                    />
                  </div>
                )}

                {/* BOM */}
                {subView === "bom" && (
                  <div className="pcb-bom">
                    {project && project.components.length > 0
                      ? (
                        <table className="pcb-bom-table">
                          <thead>
                            <tr>
                              <th>Ref</th>
                              <th>Value</th>
                              <th>Footprint</th>
                              <th>Layer</th>
                              <th>MPN</th>
                            </tr>
                          </thead>
                          <tbody>
                            {project.components.map((c) => (
                              <tr
                                key={c.ref}
                                className={selectedRef === c.ref ? "selected" : ""}
                                onClick={() => setSelectedRef(c.ref === selectedRef ? null : c.ref)}
                              >
                                <td><code>{c.ref}</code></td>
                                <td>{c.value}</td>
                                <td><code>{c.footprint}</code></td>
                                <td>{c.layer}</td>
                                <td>{c.attributes?.["MPN"] ?? "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )
                      : <div className="pcb-empty-hint">No components. Load or design a PCB first.</div>
                    }
                  </div>
                )}

                {/* DRC */}
                {subView === "drc" && (
                  <div className="pcb-drc">
                    <div className="pcb-drc-toolbar">
                      <button
                        className="btn btn-sm btn-secondary"
                        onClick={handleRunDrc}
                        disabled={!project}
                      >
                        Re-run DRC
                      </button>
                      {kicadAvailable && (
                        <button
                          className="btn btn-sm btn-secondary"
                          onClick={async () => {
                            if (!workingDir) return;
                            try {
                              await invoke("generate_kicad_pcb", { directory: workingDir, spec: project });
                              const issues = await invoke<DrcIssue[]>("run_kicad_drc", { directory: workingDir });
                              setDrcIssues(issues);
                            } catch (e) {
                              setStatus(`KiCad DRC failed: ${e}`);
                            }
                          }}
                          disabled={!project}
                        >
                          KiCad DRC
                        </button>
                      )}
                      <span className="pcb-drc-summary">
                        {errorCount > 0 && <span className="pcb-drc-badge error">{errorCount} errors</span>}
                        {warnCount > 0  && <span className="pcb-drc-badge warning">{warnCount} warnings</span>}
                        {drcIssues.length === 0 && <span className="pcb-drc-clean">No issues</span>}
                      </span>
                    </div>
                    <div className="pcb-drc-list">
                      {drcIssues.map((issue, i) => (
                        <div
                          key={i}
                          className={`pcb-drc-issue ${issue.severity}`}
                          onClick={() => {
                            if (issue.component) {
                              setSelectedRef(issue.component);
                              setSubView("viewer");
                            }
                          }}
                        >
                          <span className={`pcb-drc-icon ${issue.severity}`}>
                            {issue.severity === "error" ? "✗" : "⚠"}
                          </span>
                          <div className="pcb-drc-body">
                            <span className="pcb-drc-rule">{issue.rule}</span>
                            <span className="pcb-drc-desc">{issue.description}</span>
                          </div>
                          {issue.component && (
                            <span className="pcb-drc-comp">{issue.component}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="pcb-chat-pane">
              <PcbChatView
                workingDir={workingDir}
                onSpecUpdated={handleSpecUpdated}
              />
            </div>
          </div>
        )}

        {/* ── Schematic view ───────────────────────────────────────────── */}
        {mainView === "schematic" && (
          <div className="pcb-fullpane">
            <SchematicView
              circuitSpec={circuitSpec}
              workingDir={workingDir}
            />
          </div>
        )}

        {/* ── 3D view ──────────────────────────────────────────────────── */}
        {mainView === "3d" && (
          <div className="pcb-fullpane">
            <Pcb3DView spec={project} />
          </div>
        )}

        {/* ── SPICE simulation ─────────────────────────────────────────── */}
        {mainView === "sim" && (
          <div className="pcb-fullpane">
            <SpicePanel spec={project} workingDir={workingDir} />
          </div>
        )}

        {/* ── Auto-placement ───────────────────────────────────────────── */}
        {mainView === "autoplace" && (
          <div className="pcb-fullpane">
            <AutoPlacePanel
              spec={project}
              workingDir={workingDir}
              onApply={(updated) => {
                applySpec(updated);
                setMainView("layout");
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
