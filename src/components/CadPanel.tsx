import { useState, useCallback, useRef, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, emit } from "@tauri-apps/api/event";
import CadViewer, { CadViewerHandle, FacePlaneInfo } from "./CadViewer";
import { exportSTL, exportOBJ, exportGLTF, exportPLY, export3MF } from "./CadExporter";
import SketchEditor, { SketchData, extractProfiles } from "./SketchEditor";
import { MATERIAL_PRESETS, getMaterialsByCategory, type MaterialPreset } from "./materials";

interface CadResponse {
  success: boolean;
  json_output: string;
  error: string | null;
}

interface CadOperation {
  type: string;
  params: Record<string, any>;
  material?: string;
  transform?: { position?: number[]; rotation?: { axis: number[]; angle: number } };
  visible?: boolean;
  name?: string;
}

interface CadProject {
  name: string;
  units: string;
  operations: CadOperation[];
  materials: Record<string, { color: string; metalness: number; roughness: number; opacity: number }>;
  metadata?: { description?: string; spec_source?: string };
}

type GenMode = "prompt" | "spec" | "manual" | "sketch";
type ViewMode = "model" | "wireframe";

const OP_ICONS: Record<string, string> = {
  box: "[]", rounded_box: "()", cylinder: "O", sphere: "o", cone: "/\\", torus: "@",
  tube: "0", wedge: "/", polygon: "*", extrude: "E", revolve: "R", loft: "L", sweep: "~",
  hole: "x", counterbore: "X", countersink: "V", slot: "-", pocket: "_", boss: "^", rib: "|",
  thread: "S", chamfer: "C", fillet: "F", shell: "H",
  linear_pattern: ">>", circular_pattern: "@@", mirror_pattern: "||",
  union: "+", subtract: "-", intersect: "&",
  translate: "T", rotate: "R", scale: "Z", mirror: "M", text_3d: "A",
};

const DEFAULT_PROJECT: CadProject = {
  name: "Untitled", units: "mm", operations: [],
  materials: {
    body: { color: "#4488cc", metalness: 0.3, roughness: 0.6, opacity: 1.0 },
    accent: { color: "#cc4444", metalness: 0.5, roughness: 0.4, opacity: 1.0 },
    transparent: { color: "#88ccff", metalness: 0.1, roughness: 0.3, opacity: 0.5 },
    dark: { color: "#333333", metalness: 0.6, roughness: 0.3, opacity: 1.0 },
  },
};

interface CadPanelProps {
  externalSceneRef?: React.RefObject<CadViewerHandle | null>;
}

export default function CadPanel({ externalSceneRef }: CadPanelProps = {}) {
  const [project, setProject] = useState<CadProject>({ ...DEFAULT_PROJECT });
  const [genMode, setGenMode] = useState<GenMode>("prompt");
  const [prompt, setPrompt] = useState("");
  const [specText, setSpecText] = useState("");
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [selectedOp, setSelectedOp] = useState<number | null>(null);
  const [showEdges, setShowEdges] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [sectionEnabled, setSectionEnabled] = useState(false);
  const [sectionPos, setSectionPos] = useState(50);
  const [sectionAxis, setSectionAxis] = useState<"x" | "y" | "z">("y");
  const [models, setModels] = useState<string[]>(["claude-sonnet-4-6"]);
  const [selectedModel, setSelectedModel] = useState("claude-sonnet-4-6");
  const [showJson, setShowJson] = useState(false);
  const [history, setHistory] = useState<{ label: string; json: string }[]>([]);
  const [sketchData, setSketchData] = useState<SketchData | null>(null);
  const [sketchExtrudeHeight, setSketchExtrudeHeight] = useState(10);
  const [sketchOp, setSketchOp] = useState<"extrude" | "cut" | "revolve">("extrude");
  const [showMaterialBrowser, setShowMaterialBrowser] = useState(false);
  const [materialSearch, setMaterialSearch] = useState("");
  const [faceSelectMode, setFaceSelectMode] = useState(false);
  const [sketchFacePlane, setSketchFacePlane] = useState<{ origin: number[]; normal: number[]; xAxis: number[]; opIndex: number; faceOutline?: number[][] } | null>(null);
  const [pendingProfile, setPendingProfile] = useState<number[][] | null>(null);
  const [depthInputMode, setDepthInputMode] = useState(false);
  const viewerRef = useRef<CadViewerHandle>(null);

  const [autoGenLabel, setAutoGenLabel] = useState<string | null>(null);

  // Sync external scene ref for ManufacturingOrchestrator access
  useEffect(() => {
    if (externalSceneRef && 'current' in externalSceneRef) {
      (externalSceneRef as React.MutableRefObject<CadViewerHandle | null>).current = viewerRef.current;
    }
  });

  // Keep a ref so the event listener always sees the current model without re-registering
  const selectedModelRef = useRef(selectedModel);
  useEffect(() => { selectedModelRef.current = selectedModel; }, [selectedModel]);

  // Load models on mount; adopt the backend's first model as the default
  useEffect(() => {
    invoke<string[]>("list_cad_models").then((m) => {
      setModels(m);
      if (m.length > 0) setSelectedModel(m[0]);
    }).catch(() => {});
  }, []);

  // Auto-generate CAD model whenever the LLM emits a CAD spec
  useEffect(() => {
    const unsub = listen<Record<string, unknown>>("chat:cad-spec-updated", async (event) => {
      const spec = event.payload;
      if (!spec || (!spec.component && !spec.overall_dimensions)) return;

      const specJson = JSON.stringify(spec, null, 2);
      const label = (spec.component as string) || "spec";
      setAutoGenLabel(`Generating "${label}"…`);
      setGenerating(true);
      setGenError(null);

      try {
        const resp = await invoke<CadResponse>("generate_cad_from_spec", {
          spec: specJson,
          model: selectedModelRef.current || null,
        });
        if (resp.success) {
          const data = JSON.parse(resp.json_output);
          setProject({
            name: data.name || label,
            units: data.units || "mm",
            operations: data.operations || [],
            materials: { ...DEFAULT_PROJECT.materials, ...(data.materials || {}) },
            metadata: data.metadata,
          });
          setHistory((prev) => [
            { label: label.slice(0, 40), json: resp.json_output },
            ...prev,
          ].slice(0, 30));
          setSelectedOp(null);
          setSpecText(specJson);
          setGenMode("spec");
        } else {
          setGenError(resp.error || "Auto-generation failed");
        }
      } catch (err) {
        setGenError(`Auto-gen error: ${err}`);
      } finally {
        setGenerating(false);
        setAutoGenLabel(null);
      }
    });
    return () => { unsub.then((fn) => fn()); };
  }, []); // register once — uses selectedModelRef for current model

  // Auto-generate from geo model spec (real-world buildings from OSM data)
  useEffect(() => {
    const unsub = listen<{ geo_model: boolean; query: string; scale?: number }>(
      "chat:geo-model-spec",
      async (event) => {
        const { query, scale } = event.payload;
        if (!query) return;

        setAutoGenLabel(`Fetching geo data for "${query}"…`);
        setGenerating(true);
        setGenError(null);

        try {
          const resp = await invoke<CadResponse>("generate_cad_from_geo", {
            query,
            model: selectedModelRef.current || null,
            scale: scale || null,
          });
          if (resp.success) {
            const data = JSON.parse(resp.json_output);
            setProject({
              name: data.name || query,
              units: data.units || "mm",
              operations: data.operations || [],
              materials: { ...DEFAULT_PROJECT.materials, ...(data.materials || {}) },
              metadata: data.metadata,
            });
            setHistory((prev) => [
              { label: `Geo: ${query.slice(0, 35)}`, json: resp.json_output },
              ...prev,
            ].slice(0, 30));
            setSelectedOp(null);
            // Notify orchestrator that the geo model is ready
            await emit("geo-model-ready", { query });
          } else {
            setGenError(resp.error || "Geo model generation failed");
          }
        } catch (err) {
          setGenError(`Geo model error: ${err}`);
        } finally {
          setGenerating(false);
          setAutoGenLabel(null);
        }
      }
    );
    return () => { unsub.then((fn) => fn()); };
  }, []);

  const viewerJson = JSON.stringify(project);

  // ── Generation ──
  const handleGenerate = useCallback(async () => {
    if (generating) return;
    setGenerating(true);
    setGenError(null);
    try {
      let resp: CadResponse;
      if (genMode === "spec") {
        resp = await invoke<CadResponse>("generate_cad_from_spec", {
          spec: specText.trim(),
          model: selectedModel || null,
        });
      } else {
        resp = await invoke<CadResponse>("generate_cad", {
          prompt: prompt.trim(),
          model: selectedModel || null,
        });
      }
      if (resp.success) {
        try {
          const data = JSON.parse(resp.json_output);
          setProject({
            name: data.name || "Generated",
            units: data.units || "mm",
            operations: data.operations || [],
            materials: { ...DEFAULT_PROJECT.materials, ...(data.materials || {}) },
            metadata: data.metadata || { description: genMode === "spec" ? specText : prompt },
          });
          setHistory((prev) => [
            { label: genMode === "spec" ? "Spec: " + specText.slice(0, 40) : prompt.slice(0, 40), json: resp.json_output },
            ...prev,
          ].slice(0, 30));
          setSelectedOp(null);
        } catch (e) {
          setGenError(`Parse error: ${e}`);
        }
      } else {
        setGenError(resp.error || "Generation failed");
      }
    } catch (err) {
      setGenError(`${err}`);
    } finally {
      setGenerating(false);
    }
  }, [genMode, prompt, specText, generating, selectedModel]);

  // ── Operation editing ──
  const updateOp = useCallback((idx: number, changes: Partial<CadOperation>) => {
    setProject((prev) => {
      const ops = [...prev.operations];
      ops[idx] = { ...ops[idx], ...changes };
      return { ...prev, operations: ops };
    });
  }, []);

  const removeOp = useCallback((idx: number) => {
    setProject((prev) => ({
      ...prev,
      operations: prev.operations.filter((_, i) => i !== idx),
    }));
    setSelectedOp(null);
  }, []);

  const moveOp = useCallback((idx: number, dir: -1 | 1) => {
    setProject((prev) => {
      const ops = [...prev.operations];
      const newIdx = idx + dir;
      if (newIdx < 0 || newIdx >= ops.length) return prev;
      [ops[idx], ops[newIdx]] = [ops[newIdx], ops[idx]];
      return { ...prev, operations: ops };
    });
    setSelectedOp((prev) => prev !== null ? prev + dir : null);
  }, []);

  const addOp = useCallback((type: string) => {
    const defaultParams: Record<string, any> = {
      box: { width: 20, height: 20, depth: 20, center: true },
      cylinder: { radius: 10, height: 20, segments: 64, center: true },
      sphere: { radius: 10, segments: 48 },
      hole: { radius: 3, depth: 25, position: [0, 10, 0], direction: [0, -1, 0] },
    };
    const newOp: CadOperation = {
      type,
      params: defaultParams[type] || {},
      material: "body",
      visible: true,
    };
    setProject((prev) => ({ ...prev, operations: [...prev.operations, newOp] }));
    setSelectedOp(project.operations.length);
  }, [project.operations.length]);

  // ── Sketch to 3D ──
  const applySketchProfile = useCallback((
    profile: number[][],
    sketchPlane?: string,
    facePlane?: { origin: number[]; normal: number[]; xAxis: number[]; opIndex: number; faceOutline?: number[][] }
  ) => {
    if (profile.length < 3) return;

    // If on a face, enter interactive depth mode instead of immediately applying
    if (facePlane || sketchFacePlane) {
      setPendingProfile(profile);
      setDepthInputMode(true);
      return;
    }

    // Non-face sketch: apply directly
    const extrudeOp: CadOperation = {
      type: sketchOp === "revolve" ? "revolve" : "extrude",
      params: sketchOp === "revolve"
        ? { profile, angle: 360, segments: 64 }
        : { profile, height: sketchExtrudeHeight, bevel_enabled: false },
      material: "body",
      visible: true,
      name: `Sketch ${sketchOp}`,
    };

    setProject((prev) => ({
      ...prev,
      operations: [...prev.operations, extrudeOp],
    }));
    setSelectedOp(project.operations.length);
    setGenMode("manual");
  }, [sketchOp, sketchExtrudeHeight, project.operations.length, sketchFacePlane]);

  // ── Commit face operation (after user sets depth) ──
  const commitFaceOperation = useCallback(() => {
    if (!pendingProfile || pendingProfile.length < 3 || !sketchFacePlane) return;

    const facePlane = sketchFacePlane;
    const n = facePlane.normal;
    const dir = sketchOp === "cut" ? [-n[0], -n[1], -n[2]] : n;

    const extrudeOp: CadOperation = {
      type: "extrude",
      params: { profile: pendingProfile, height: sketchExtrudeHeight, bevel_enabled: false },
      material: "body",
      visible: true,
      name: `Sketch ${sketchOp}`,
      transform: { position: facePlane.origin },
    };

    // Compute rotation to align extrude direction with face normal
    const fromDir = [0, 0, 1];
    const cross = [
      fromDir[1] * dir[2] - fromDir[2] * dir[1],
      fromDir[2] * dir[0] - fromDir[0] * dir[2],
      fromDir[0] * dir[1] - fromDir[1] * dir[0],
    ];
    const dot = fromDir[0] * dir[0] + fromDir[1] * dir[1] + fromDir[2] * dir[2];
    const crossLen = Math.sqrt(cross[0] ** 2 + cross[1] ** 2 + cross[2] ** 2);
    if (crossLen > 0.001) {
      const angle = Math.atan2(crossLen, dot) * (180 / Math.PI);
      extrudeOp.transform!.rotation = {
        axis: [cross[0] / crossLen, cross[1] / crossLen, cross[2] / crossLen],
        angle,
      };
    } else if (dot < 0) {
      extrudeOp.transform!.rotation = { axis: [1, 0, 0], angle: 180 };
    }

    const ops: CadOperation[] = [extrudeOp];
    const extIdx = project.operations.length;

    if (sketchOp === "cut" && facePlane.opIndex >= 0) {
      ops.push({
        type: "subtract",
        params: { target: facePlane.opIndex, tool: extIdx },
        material: "body",
        visible: true,
        name: `Pocket (from face)`,
      });
    } else if (sketchOp === "extrude" && facePlane.opIndex >= 0) {
      ops.push({
        type: "union",
        params: { targets: [facePlane.opIndex, extIdx] },
        material: "body",
        visible: true,
        name: `Pad (from face)`,
      });
    }

    setProject((prev) => ({
      ...prev,
      operations: [...prev.operations, ...ops],
    }));
    setSelectedOp(project.operations.length);
    setPendingProfile(null);
    setDepthInputMode(false);
    setSketchFacePlane(null);
    setFaceSelectMode(false);
    setGenMode("manual");
  }, [pendingProfile, sketchFacePlane, sketchOp, sketchExtrudeHeight, project.operations.length]);

  // ── Apply material preset ──
  const applyMaterialPreset = useCallback((preset: MaterialPreset) => {
    const key = preset.name.toLowerCase().replace(/[^a-z0-9]/g, "_");
    setProject((prev) => ({
      ...prev,
      materials: {
        ...prev.materials,
        [key]: {
          color: preset.color,
          metalness: preset.metalness,
          roughness: preset.roughness,
          opacity: preset.opacity,
        },
      },
    }));
    if (selectedOp !== null) {
      updateOp(selectedOp, { material: key });
    }
    setShowMaterialBrowser(false);
  }, [selectedOp, updateOp]);

  // ── Save / Load ──
  const saveProject = useCallback(async () => {
    try {
      const wd = await invoke<string>("get_working_dir");
      await invoke("save_cad_project", { directory: wd, project });
    } catch (e) { console.error(e); }
  }, [project]);

  const loadProject = useCallback(async () => {
    try {
      const wd = await invoke<string>("get_working_dir");
      const loaded = await invoke<CadProject | null>("load_cad_project", { directory: wd });
      if (loaded) setProject(loaded);
    } catch (e) { console.error(e); }
  }, []);

  const selectedOperation = selectedOp !== null ? project.operations[selectedOp] : null;

  return (
    <div className="cad-panel cad-modeler">
      {/* ── Toolbar ── */}
      <div className="cad-toolbar">
        <div className="cad-toolbar-left">
          <h2>CAD Modeler</h2>
          <input
            className="cad-project-name"
            value={project.name}
            onChange={(e) => setProject((p) => ({ ...p, name: e.target.value }))}
          />
          <span className="cad-units-badge">{project.units}</span>
          <span className="cad-ops-count">{project.operations.length} ops</span>
        </div>
        <div className="cad-toolbar-center">
          {(["front", "back", "left", "right", "top", "iso"] as const).map((v) => (
            <button key={v} className="btn btn-sm btn-secondary cad-view-btn"
              onClick={() => viewerRef.current?.setViewAngle(v)}>{v}</button>
          ))}
          <span className="cad-toolbar-sep" />
          <button className={`btn btn-sm ${showEdges ? "btn-accent" : "btn-secondary"}`}
            onClick={() => setShowEdges(!showEdges)}>Edges</button>
          <button className={`btn btn-sm ${showGrid ? "btn-accent" : "btn-secondary"}`}
            onClick={() => setShowGrid(!showGrid)}>Grid</button>
          <button className={`btn btn-sm ${sectionEnabled ? "btn-accent" : "btn-secondary"}`}
            onClick={() => setSectionEnabled(!sectionEnabled)}>Section</button>
          <span className="cad-toolbar-sep" />
          <button className={`btn btn-sm ${faceSelectMode ? "btn-accent" : "btn-secondary"}`}
            onClick={() => {
              if (faceSelectMode) {
                setFaceSelectMode(false);
                setSketchFacePlane(null);
              } else {
                setFaceSelectMode(true);
              }
            }}
            disabled={project.operations.length === 0}
            title="Select a face to sketch on">
            {faceSelectMode ? "Cancel Select" : "Sketch on Face"}
          </button>
        </div>
        <div className="cad-toolbar-right">
          <button className="btn btn-sm btn-secondary" onClick={loadProject}>Load</button>
          <button className="btn btn-sm btn-secondary" onClick={saveProject}>Save</button>
          {project.operations.length > 0 && (
            <div className="cad-export-dropdown">
              <button className="btn btn-sm btn-secondary" onClick={() => { const s = viewerRef.current?.getScene(); if (s) exportSTL(s); }}>STL</button>
              <button className="btn btn-sm btn-secondary" onClick={() => { const s = viewerRef.current?.getScene(); if (s) export3MF(s); }}>3MF</button>
              <button className="btn btn-sm btn-secondary" onClick={() => { const s = viewerRef.current?.getScene(); if (s) exportGLTF(s); }}>GLB</button>
            </div>
          )}
        </div>
      </div>

      {/* ── Auto-gen status banner ── */}
      {autoGenLabel && (
        <div style={{
          padding: "6px 16px", background: "var(--bg-tertiary)", borderBottom: "1px solid var(--border)",
          fontSize: 12, color: "var(--accent)", fontFamily: "var(--font-mono)",
          display: "flex", alignItems: "center", gap: 8,
        }}>
          <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "var(--accent)", animation: "pulse 1s infinite" }} />
          {autoGenLabel}
        </div>
      )}

      {/* ── Main workspace ── */}
      <div className="cad-workspace">
        {/* Left: Generation + Operation Tree */}
        <div className="cad-left-panel">
          {/* Generation mode tabs */}
          <div className="cad-gen-tabs">
            <button className={`cad-gen-tab ${genMode === "prompt" ? "active" : ""}`}
              onClick={() => setGenMode("prompt")}>Prompt</button>
            <button className={`cad-gen-tab ${genMode === "spec" ? "active" : ""}`}
              onClick={() => setGenMode("spec")}>Spec Sheet</button>
            <button className={`cad-gen-tab ${genMode === "manual" ? "active" : ""}`}
              onClick={() => setGenMode("manual")}>Manual</button>
            <button className={`cad-gen-tab ${genMode === "sketch" ? "active" : ""}`}
              onClick={() => setGenMode("sketch")}>Sketch</button>
          </div>

          {/* Model selector */}
          {genMode !== "manual" && (
            <select className="cad-model-select" value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}>
              {models.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          )}

          {/* Prompt mode */}
          {genMode === "prompt" && (
            <>
              <textarea
                className="cad-prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe a component...\n\nExamples:\n- An Arduino Uno enclosure with snap-fit lid, mounting holes, USB and barrel jack cutouts\n- A 20-tooth spur gear, module 2, 10mm bore, 15mm thick\n- A flanged bearing housing for 8mm shaft"
                rows={4}
                disabled={generating}
                onKeyDown={(e) => { if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); handleGenerate(); } }}
              />
              <button className="btn btn-primary cad-gen-btn" onClick={handleGenerate}
                disabled={generating || !prompt.trim()}>
                {generating ? "Generating..." : "Generate Model"}
              </button>
            </>
          )}

          {/* Spec sheet mode */}
          {genMode === "spec" && (
            <>
              <textarea
                className="cad-prompt cad-spec-input"
                value={specText}
                onChange={(e) => setSpecText(e.target.value)}
                placeholder={`Paste a component specification...\n\nExample:\nComponent: Sensor Housing\nDimensions: 45 x 30 x 25 mm\nWall thickness: 2mm\nCorner radius: 3mm\nFeatures:\n- 4x M3 mounting holes at corners (5mm inset)\n- Cable entry hole 8mm dia on back face\n- Snap-fit lid with 0.3mm tolerance\n- Ventilation slots on bottom (3x 15mm)\n- Label recess on top: "SENSOR v2.1"\nMaterial: ABS, color #2a5599`}
                rows={8}
                disabled={generating}
                onKeyDown={(e) => { if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); handleGenerate(); } }}
              />
              <button className="btn btn-primary cad-gen-btn" onClick={handleGenerate}
                disabled={generating || !specText.trim()}>
                {generating ? "Generating from Spec..." : "Build from Spec"}
              </button>
            </>
          )}

          {/* Manual mode: add operations */}
          {genMode === "manual" && (
            <div className="cad-manual-ops">
              <div className="cad-op-category">Primitives</div>
              {["box", "rounded_box", "cylinder", "sphere", "cone", "torus", "tube", "polygon"].map((t) => (
                <button key={t} className="cad-add-op-btn" onClick={() => addOp(t)}>
                  <span className="cad-op-icon">{OP_ICONS[t]}</span>{t.replace("_", " ")}
                </button>
              ))}
              <div className="cad-op-category">Features</div>
              {["hole", "slot", "pocket", "boss", "rib", "thread"].map((t) => (
                <button key={t} className="cad-add-op-btn" onClick={() => addOp(t)}>
                  <span className="cad-op-icon">{OP_ICONS[t]}</span>{t}
                </button>
              ))}
              <div className="cad-op-category">Sketch</div>
              {["extrude", "revolve", "sweep"].map((t) => (
                <button key={t} className="cad-add-op-btn" onClick={() => addOp(t)}>
                  <span className="cad-op-icon">{OP_ICONS[t]}</span>{t}
                </button>
              ))}
            </div>
          )}

          {/* Sketch mode */}
          {genMode === "sketch" && (
            <div className="cad-sketch-container">
              <div className="cad-sketch-controls">
                <select className="cad-prop-select" value={sketchOp}
                  onChange={(e) => setSketchOp(e.target.value as any)}>
                  <option value="extrude">Extrude</option>
                  <option value="cut">Cut</option>
                  <option value="revolve">Revolve</option>
                </select>
                {sketchOp !== "revolve" && (
                  <div className="cad-sketch-height">
                    <label>Height</label>
                    <input type="number" value={sketchExtrudeHeight} step="any"
                      className="cad-param-input"
                      onChange={(e) => setSketchExtrudeHeight(parseFloat(e.target.value) || 10)} />
                    <span>mm</span>
                  </div>
                )}
              </div>
              <SketchEditor
                onProfileReady={applySketchProfile}
                onSketchChange={setSketchData}
                initialSketch={sketchData || undefined}
                facePlane={sketchFacePlane || undefined}
              />
            </div>
          )}

          {genError && <div className="cad-gen-error">{genError}</div>}

          {/* Operation tree */}
          <div className="cad-op-tree">
            <div className="cad-op-tree-header">
              <span>Operations</span>
              <button className="btn btn-sm btn-secondary" onClick={() => setShowJson(!showJson)}>
                {showJson ? "Tree" : "JSON"}
              </button>
            </div>
            {showJson ? (
              <pre className="cad-json-preview">{JSON.stringify(project, null, 2)}</pre>
            ) : (
              <div className="cad-op-list">
                {project.operations.map((op, i) => (
                  <div key={i}
                    className={`cad-op-item ${i === selectedOp ? "selected" : ""} ${op.visible === false ? "hidden-op" : ""}`}
                    onClick={() => setSelectedOp(i === selectedOp ? null : i)}>
                    <span className="cad-op-icon">{OP_ICONS[op.type] || "?"}</span>
                    <span className="cad-op-name">{op.name || op.type.replace("_", " ")}</span>
                    <span className="cad-op-idx">#{i}</span>
                    <div className="cad-op-actions">
                      <button className="cad-op-vis-btn"
                        onClick={(e) => { e.stopPropagation(); updateOp(i, { visible: op.visible === false ? true : false }); }}>
                        {op.visible === false ? "H" : "V"}
                      </button>
                      <button className="cad-op-del-btn"
                        onClick={(e) => { e.stopPropagation(); removeOp(i); }}>x</button>
                    </div>
                  </div>
                ))}
                {project.operations.length === 0 && (
                  <div className="cad-op-empty">No operations. Generate or add manually.</div>
                )}
              </div>
            )}
          </div>

          {/* History */}
          {history.length > 0 && (
            <div className="cad-history">
              <h4>History</h4>
              {history.map((item, i) => (
                <button key={i} className="cad-history-item" onClick={() => {
                  try {
                    const data = JSON.parse(item.json);
                    setProject({
                      name: data.name || "Loaded",
                      units: data.units || "mm",
                      operations: data.operations || [],
                      materials: { ...DEFAULT_PROJECT.materials, ...(data.materials || {}) },
                    });
                  } catch {}
                }}>
                  <span className="cad-history-prompt">{item.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Center: 3D Viewer */}
        <div className="cad-viewer-container">
          {faceSelectMode && (
            <div className="cad-face-select-banner">
              Click a face on the 3D model to place a sketch plane
              <button className="btn btn-sm btn-secondary" onClick={() => { setFaceSelectMode(false); }}>Cancel</button>
            </div>
          )}
          {sketchFacePlane && genMode === "sketch" && !depthInputMode && (
            <div className="cad-face-info-banner">
              Sketching on face #{sketchFacePlane.opIndex} — normal: [{sketchFacePlane.normal.map(n => n.toFixed(2)).join(", ")}]
            </div>
          )}
          {depthInputMode && sketchFacePlane && (
            <div className="cad-depth-control">
              <div className="cad-depth-header">
                <span className="cad-depth-title">
                  {sketchOp === "cut" ? "Cut Depth" : "Extrude Height"}
                </span>
                <span className="cad-depth-direction">
                  {sketchOp === "cut" ? "(into body)" : "(outward from face)"}
                </span>
              </div>
              <div className="cad-depth-inputs">
                <input
                  type="range"
                  className="cad-depth-slider"
                  min={0.5}
                  max={200}
                  step={0.5}
                  value={sketchExtrudeHeight}
                  onChange={(e) => setSketchExtrudeHeight(parseFloat(e.target.value))}
                />
                <div className="cad-depth-value">
                  <input
                    type="number"
                    className="cad-depth-number"
                    value={sketchExtrudeHeight}
                    step="any"
                    min={0.1}
                    onChange={(e) => setSketchExtrudeHeight(parseFloat(e.target.value) || 1)}
                  />
                  <span>mm</span>
                </div>
              </div>
              <div className="cad-depth-actions">
                <button className="btn btn-sm btn-primary" onClick={commitFaceOperation}>
                  {sketchOp === "cut" ? "Cut" : "Extrude"}
                </button>
                <button className="btn btn-sm btn-secondary" onClick={() => {
                  setPendingProfile(null);
                  setDepthInputMode(false);
                }}>Cancel</button>
              </div>
            </div>
          )}
          {sectionEnabled && (
            <div className="cad-section-controls">
              <select value={sectionAxis} onChange={(e) => setSectionAxis(e.target.value as any)}>
                <option value="x">X</option><option value="y">Y</option><option value="z">Z</option>
              </select>
              <input type="range" min={-200} max={200} value={sectionPos}
                onChange={(e) => setSectionPos(Number(e.target.value))} />
              <span>{sectionPos}mm</span>
            </div>
          )}
          {project.operations.length > 0 ? (
            <CadViewer
              ref={viewerRef}
              cadJson={viewerJson}
              showEdges={showEdges}
              showGrid={showGrid}
              sectionPlane={sectionEnabled ? { enabled: true, position: sectionPos, axis: sectionAxis } : undefined}
              selectedOpIndex={selectedOp}
              onSelectOp={faceSelectMode ? undefined : setSelectedOp}
              faceSelectMode={faceSelectMode}
              onFaceSelected={(face) => {
                setSketchFacePlane(face);
                setFaceSelectMode(false);
                setGenMode("sketch");
              }}
            />
          ) : (
            <div className="cad-viewer-empty">
              <div className="cad-viewer-empty-icon">3D</div>
              <p>Generate a CAD model or add operations manually</p>
              <p className="hint">
                Supports box, rounded box, cylinder, sphere, cone, torus, tube, polygon, extrude, revolve, sweep, loft,
                holes, counterbores, slots, pockets, threads, patterns, booleans, and more
              </p>
            </div>
          )}
        </div>

        {/* Right: Properties */}
        <div className="cad-right-panel">
          {selectedOperation ? (
            <>
              <div className="cad-props-header">
                <h3>{selectedOperation.type.replace("_", " ")}</h3>
                <span className="cad-props-idx">#{selectedOp}</span>
              </div>

              {/* Name */}
              <div className="cad-prop-group">
                <label>Name</label>
                <input className="cad-prop-input" value={selectedOperation.name || ""}
                  onChange={(e) => updateOp(selectedOp!, { name: e.target.value })}
                  placeholder={selectedOperation.type} />
              </div>

              {/* Parameters */}
              <div className="cad-prop-group">
                <label>Parameters</label>
                {Object.entries(selectedOperation.params).map(([key, val]) => (
                  <div key={key} className="cad-param-row">
                    <span className="cad-param-label">{key}</span>
                    {typeof val === "number" ? (
                      <input className="cad-param-input" type="number" value={val} step="any"
                        onChange={(e) => {
                          const newParams = { ...selectedOperation.params, [key]: parseFloat(e.target.value) || 0 };
                          updateOp(selectedOp!, { params: newParams });
                        }} />
                    ) : typeof val === "boolean" ? (
                      <input type="checkbox" checked={val}
                        onChange={(e) => {
                          const newParams = { ...selectedOperation.params, [key]: e.target.checked };
                          updateOp(selectedOp!, { params: newParams });
                        }} />
                    ) : Array.isArray(val) ? (
                      <input className="cad-param-input" value={JSON.stringify(val)}
                        onChange={(e) => {
                          try {
                            const newParams = { ...selectedOperation.params, [key]: JSON.parse(e.target.value) };
                            updateOp(selectedOp!, { params: newParams });
                          } catch {}
                        }} />
                    ) : (
                      <input className="cad-param-input" value={String(val)}
                        onChange={(e) => {
                          const num = parseFloat(e.target.value);
                          const newVal = isNaN(num) ? e.target.value : num;
                          const newParams = { ...selectedOperation.params, [key]: newVal };
                          updateOp(selectedOp!, { params: newParams });
                        }} />
                    )}
                  </div>
                ))}
              </div>

              {/* Material */}
              <div className="cad-prop-group">
                <label>Material</label>
                <select className="cad-prop-select" value={selectedOperation.material || "body"}
                  onChange={(e) => updateOp(selectedOp!, { material: e.target.value })}>
                  {Object.keys(project.materials).map((k) => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                </select>
                {selectedOperation.material && project.materials[selectedOperation.material] && (
                  <div className="cad-material-preview">
                    <span className="cad-material-swatch"
                      style={{ background: project.materials[selectedOperation.material].color }} />
                    <span>{project.materials[selectedOperation.material].color}</span>
                  </div>
                )}
              </div>

              {/* Transform */}
              <div className="cad-prop-group">
                <label>Position</label>
                <div className="cad-transform-inputs">
                  {["X", "Y", "Z"].map((axis, i) => (
                    <div key={axis} className="cad-axis-input">
                      <span className="cad-axis-label">{axis}</span>
                      <input className="cad-param-input" type="number" step="any"
                        value={selectedOperation.transform?.position?.[i] || 0}
                        onChange={(e) => {
                          const pos = [...(selectedOperation.transform?.position || [0, 0, 0])];
                          pos[i] = parseFloat(e.target.value) || 0;
                          updateOp(selectedOp!, {
                            transform: { ...selectedOperation.transform, position: pos },
                          });
                        }} />
                    </div>
                  ))}
                </div>
              </div>

              {/* Move/Delete */}
              <div className="cad-prop-actions">
                <button className="btn btn-sm btn-secondary" onClick={() => moveOp(selectedOp!, -1)}
                  disabled={selectedOp === 0}>Up</button>
                <button className="btn btn-sm btn-secondary" onClick={() => moveOp(selectedOp!, 1)}
                  disabled={selectedOp === project.operations.length - 1}>Down</button>
                <button className="btn btn-sm btn-danger" onClick={() => removeOp(selectedOp!)}>Delete</button>
              </div>
            </>
          ) : (
            <div className="cad-props-empty">
              <p>Select an operation to edit its properties</p>
              <p className="hint">Click on a part in the viewport or the operation tree</p>
            </div>
          )}

          {/* Materials editor */}
          <div className="cad-materials-section">
            <div className="cad-materials-header">
              <h4>Materials</h4>
              <button className="btn btn-sm btn-secondary" onClick={() => setShowMaterialBrowser(!showMaterialBrowser)}>
                {showMaterialBrowser ? "Close" : "Library"}
              </button>
            </div>
            {Object.entries(project.materials).map(([key, mat]) => (
              <div key={key} className="cad-material-row">
                <input type="color" value={mat.color}
                  onChange={(e) => {
                    setProject((p) => ({
                      ...p,
                      materials: { ...p.materials, [key]: { ...mat, color: e.target.value } },
                    }));
                  }} />
                <span className="cad-material-name">{key}</span>
              </div>
            ))}

            {/* Material browser */}
            {showMaterialBrowser && (
              <div className="cad-material-browser">
                <input className="cad-material-search" type="text" placeholder="Search materials..."
                  value={materialSearch} onChange={(e) => setMaterialSearch(e.target.value)} />
                <div className="cad-material-list">
                  {Object.entries(getMaterialsByCategory())
                    .map(([cat, mats]) => {
                      const filtered = materialSearch
                        ? mats.filter((m) =>
                            m.name.toLowerCase().includes(materialSearch.toLowerCase()) ||
                            m.category.toLowerCase().includes(materialSearch.toLowerCase()) ||
                            m.description.toLowerCase().includes(materialSearch.toLowerCase()))
                        : mats;
                      if (filtered.length === 0) return null;
                      return (
                        <div key={cat}>
                          <div className="cad-material-cat">{cat}</div>
                          {filtered.map((mat) => (
                            <button key={mat.name} className="cad-material-preset-btn"
                              onClick={() => applyMaterialPreset(mat)}>
                              <span className="cad-material-swatch" style={{ background: mat.color, opacity: mat.opacity }} />
                              <div className="cad-material-preset-info">
                                <span className="cad-material-preset-name">{mat.name}</span>
                                <span className="cad-material-preset-desc">{mat.description}</span>
                                {mat.density && (
                                  <span className="cad-material-preset-props">
                                    {mat.density}g/cm3
                                    {mat.yieldStrength ? ` · ${mat.yieldStrength}MPa yield` : ""}
                                  </span>
                                )}
                              </div>
                            </button>
                          ))}
                        </div>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
