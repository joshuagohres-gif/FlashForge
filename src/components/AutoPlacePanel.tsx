import React, { useCallback, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { PcbSpec } from "./PcbViewer";
import PcbViewer from "./PcbViewer";

// ── Types ─────────────────────────────────────────────────────────────────────

interface AutoPlaceRequest {
  algorithm: "grid" | "grouped" | "force";
  margin: number;
  iterations: number | null;
}

interface CompPlacement {
  reference: string;
  x: number;
  y: number;
  rotation: number;
}

interface PlacementResult {
  placements: CompPlacement[];
}

interface AutoPlacePanelProps {
  spec: PcbSpec | null;
  workingDir: string;
  onApply: (updatedSpec: PcbSpec) => void;
}

// ── Algorithm descriptions ────────────────────────────────────────────────────

const ALGORITHMS: { id: "grid" | "grouped" | "force"; label: string; desc: string }[] = [
  {
    id: "grid",
    label: "Grid",
    desc: "Uniform grid placement — fast, minimal spacing. Good starting point for manual arrangement.",
  },
  {
    id: "grouped",
    label: "Functional Groups",
    desc: "Groups components by function (MCU, sensors, connectors, power) and places each group in a dedicated board zone.",
  },
  {
    id: "force",
    label: "Force-Directed",
    desc: "Physics simulation — nets act as springs (attraction), components repel each other. Minimises total wire length.",
  },
];

// ── Component ─────────────────────────────────────────────────────────────────

export default function AutoPlacePanel({ spec, workingDir, onApply }: AutoPlacePanelProps) {
  const [algorithm, setAlgorithm]   = useState<"grid" | "grouped" | "force">("grouped");
  const [margin, setMargin]         = useState(5.0);
  const [iterations, setIterations] = useState(300);
  const [running, setRunning]       = useState(false);
  const [preview, setPreview]       = useState<PcbSpec | null>(null);
  const [status, setStatus]         = useState<string | null>(null);
  const [selectedRef, setSelectedRef] = useState<string | null>(null);
  const [progress, setProgress]     = useState(0);
  const cancelRef = useRef(false);

  const applyPlacements = useCallback((base: PcbSpec, placements: CompPlacement[]): PcbSpec => {
    const posMap = new Map(placements.map(p => [p.reference, p]));
    return {
      ...base,
      components: base.components.map(c => {
        const p = posMap.get(c.ref);
        if (!p) return c;
        return { ...c, position: { x: p.x, y: p.y }, rotation: p.rotation };
      }),
    };
  }, []);

  const runPlacement = useCallback(async () => {
    if (!spec) return;
    setRunning(true);
    setStatus("Running placement…");
    setProgress(0);
    cancelRef.current = false;

    try {
      // For force-directed, show progress by running in steps
      if (algorithm === "force") {
        const stepSize = 50;
        const totalIter = iterations;
        let lastResult: PlacementResult | null = null;
        for (let done = 0; done < totalIter; done += stepSize) {
          if (cancelRef.current) break;
          const batchIter = Math.min(stepSize, totalIter - done);
          const result: PlacementResult = await invoke<PlacementResult>("auto_place_components", {
            spec: lastResult
              ? applyPlacements(spec, lastResult.placements)
              : spec,
            request: { algorithm, margin, iterations: batchIter },
          });
          lastResult = result;
          setProgress(Math.round(((done + batchIter) / totalIter) * 100));
          if (lastResult) setPreview(applyPlacements(spec, lastResult.placements));
        }
      } else {
        const result = await invoke<PlacementResult>("auto_place_components", {
          spec,
          request: { algorithm, margin, iterations: null },
        });
        setPreview(applyPlacements(spec, result.placements));
        setProgress(100);
      }
      setStatus("Done — review placement below, then Apply.");
    } catch (e) {
      setStatus(`Error: ${e}`);
    } finally {
      setRunning(false);
    }
  }, [spec, algorithm, margin, iterations, applyPlacements]);

  const handleApply = () => {
    if (!preview) return;
    onApply(preview);
    invoke("write_pcb_spec", { directory: workingDir, spec: preview }).catch(() => {});
    setStatus("Applied to PCB layout.");
    setPreview(null);
    setProgress(0);
  };

  const handleDiscard = () => {
    setPreview(null);
    setProgress(0);
    setStatus(null);
  };

  if (!spec) {
    return (
      <div className="autoplace-empty">
        <div className="autoplace-empty-icon">⊞</div>
        <p>Load a PCB project to use auto-placement.</p>
      </div>
    );
  }

  return (
    <div className="autoplace-panel">
      {/* Config column */}
      <div className="autoplace-config">
        <div className="autoplace-section">
          <div className="autoplace-section-title">Algorithm</div>
          <div className="autoplace-algo-list">
            {ALGORITHMS.map(a => (
              <button
                key={a.id}
                className={`autoplace-algo-btn ${algorithm === a.id ? "active" : ""}`}
                onClick={() => setAlgorithm(a.id)}
              >
                <span className="autoplace-algo-label">{a.label}</span>
                <span className="autoplace-algo-desc">{a.desc}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="autoplace-section">
          <div className="autoplace-section-title">Parameters</div>
          <label className="autoplace-param">
            <span>Edge margin (mm)</span>
            <input
              type="number" min="0" max="20" step="0.5"
              className="autoplace-input"
              value={margin}
              onChange={e => setMargin(parseFloat(e.target.value))}
            />
          </label>
          {algorithm === "force" && (
            <label className="autoplace-param">
              <span>Iterations</span>
              <input
                type="number" min="50" max="2000" step="50"
                className="autoplace-input"
                value={iterations}
                onChange={e => setIterations(parseInt(e.target.value))}
              />
            </label>
          )}
        </div>

        <div className="autoplace-section">
          <div className="autoplace-board-info">
            <span>Board: {spec.board.width}×{spec.board.height} mm</span>
            <span>{spec.components.length} components</span>
            <span>{spec.nets.length} nets</span>
          </div>
        </div>

        <div className="autoplace-actions">
          <button
            className="btn btn-primary autoplace-run-btn"
            onClick={runPlacement}
            disabled={running}
          >
            {running ? "Placing…" : "Run Placement"}
          </button>
          {running && (
            <button className="btn btn-sm btn-secondary" onClick={() => { cancelRef.current = true; }}>
              Cancel
            </button>
          )}
        </div>

        {running && (
          <div className="autoplace-progress-bar">
            <div className="autoplace-progress-fill" style={{ width: `${progress}%` }} />
          </div>
        )}

        {status && <div className="autoplace-status">{status}</div>}

        {preview && !running && (
          <div className="autoplace-preview-actions">
            <button className="btn btn-sm btn-primary" onClick={handleApply}>
              ✓ Apply to PCB
            </button>
            <button className="btn btn-sm btn-secondary" onClick={handleDiscard}>
              Discard
            </button>
          </div>
        )}

        {preview && (
          <div className="autoplace-stats">
            <div className="autoplace-section-title">Placement Stats</div>
            {preview.components.map(c => (
              <div key={c.ref} className={`autoplace-stat-row ${selectedRef === c.ref ? "selected" : ""}`}
                onMouseEnter={() => setSelectedRef(c.ref)}
                onMouseLeave={() => setSelectedRef(null)}>
                <span className="autoplace-stat-ref">{c.ref}</span>
                <span className="autoplace-stat-pos">
                  ({c.position.x.toFixed(1)}, {c.position.y.toFixed(1)})
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Preview column */}
      <div className="autoplace-preview">
        <div className="autoplace-preview-label">
          {preview ? "Preview (before Apply)" : "Current layout"}
        </div>
        <PcbViewer
          spec={preview ?? spec}
          selectedRef={selectedRef}
          onSelectComponent={setSelectedRef}
        />
      </div>
    </div>
  );
}
