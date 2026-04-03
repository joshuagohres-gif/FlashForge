import { useEffect, useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

interface FpgaTool {
  name: string;
  available: boolean;
  path: string | null;
  version: string | null;
}

interface BoardInfo {
  id: string; name: string; mcu: string; voltage: string;
  digital_pins: number; analog_pins: number; flash_tool: string;
  pins_left: any[]; pins_right: any[];
  board_type?: string;
  fpga_family?: string;
  fpga_device?: string;
  fpga_package?: string;
  lut_count?: number;
  block_ram_kb?: number;
  io_pins?: number;
}

interface HdlFile {
  path: string;
  name: string;
  file_type: string;
  size: number;
}

interface FpgaUtilization {
  luts_used: number; luts_total: number;
  ffs_used: number; ffs_total: number;
  bram_used: number; bram_total: number;
  io_used: number; io_total: number;
}

interface FpgaTiming {
  fmax_mhz: number;
  target_mhz: number;
  met: boolean;
}

interface FpgaBuildResult {
  success: boolean;
  bitstream_path: string | null;
  utilization: FpgaUtilization | null;
  timing: FpgaTiming | null;
  errors: string[];
  log: string;
}

type BuildStage = "idle" | "synthesis" | "pnr" | "bitstream" | "done" | "failed";

export default function FpgaBuildPanel() {
  const [tools, setTools] = useState<FpgaTool[]>([]);
  const [fpgaBoards, setFpgaBoards] = useState<BoardInfo[]>([]);
  const [selectedBoardIdx, setSelectedBoardIdx] = useState(0);
  const [hdlFiles, setHdlFiles] = useState<HdlFile[]>([]);
  const [sourceFiles, setSourceFiles] = useState<string[]>([]);
  const [constraintFile, setConstraintFile] = useState("");
  const [topModule, setTopModule] = useState("top");
  const [clockFreq, setClockFreq] = useState("12");
  const [buildStage, setBuildStage] = useState<BuildStage>("idle");
  const [stageStatus, setStageStatus] = useState<Record<string, string>>({});
  const [buildLog, setBuildLog] = useState("");
  const [buildResult, setBuildResult] = useState<FpgaBuildResult | null>(null);
  const [flashMode, setFlashMode] = useState<"sram" | "flash">("sram");
  const [flashOutput, setFlashOutput] = useState("");
  const [isBuilding, setIsBuilding] = useState(false);
  const [isFlashing, setIsFlashing] = useState(false);

  const selectedBoard = fpgaBoards[selectedBoardIdx] || null;

  // ── Init ──
  useEffect(() => {
    invoke<FpgaTool[]>("detect_fpga_tools").then(setTools).catch(() => {});
    invoke<BoardInfo[]>("list_all_boards").then((boards) => {
      setFpgaBoards(boards.filter((b) => b.board_type === "fpga"));
    });
    invoke<string>("get_working_dir").then((wd) => {
      invoke<HdlFile[]>("find_hdl_files", { directory: wd }).then(setHdlFiles).catch(() => {});
    });
  }, []);

  // ── Build events ──
  useEffect(() => {
    const unlisteners = [
      listen<{ stage: string; status: string }>("fpga:build-stage", (e) => {
        setStageStatus((prev) => ({ ...prev, [e.payload.stage]: e.payload.status }));
        if (e.payload.status === "running") setBuildStage(e.payload.stage as BuildStage);
        if (e.payload.status === "failed") setBuildStage("failed");
      }),
      listen<{ stage: string; output: string }>("fpga:build-output", (e) => {
        setBuildLog((prev) => prev + e.payload.output + "\n");
      }),
    ];
    return () => { unlisteners.forEach((p) => p.then((fn) => fn())); };
  }, []);

  const refreshFiles = useCallback(async () => {
    const wd = await invoke<string>("get_working_dir");
    const files = await invoke<HdlFile[]>("find_hdl_files", { directory: wd });
    setHdlFiles(files);
  }, []);

  const toggleSource = useCallback((path: string) => {
    setSourceFiles((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]
    );
  }, []);

  // ── Build ──
  const runBuild = useCallback(async () => {
    if (!selectedBoard || sourceFiles.length === 0) return;
    setIsBuilding(true);
    setBuildLog("");
    setBuildResult(null);
    setBuildStage("idle");
    setStageStatus({});

    try {
      const wd = await invoke<string>("get_working_dir");
      const result = await invoke<FpgaBuildResult>("build_fpga", {
        config: {
          family: selectedBoard.fpga_family || "ice40",
          device: selectedBoard.fpga_device || selectedBoard.mcu,
          package: selectedBoard.fpga_package || "",
          top_module: topModule,
          source_files: sourceFiles.map((f) => {
            // Make relative to working dir
            return f.startsWith(wd) ? f.slice(wd.length + 1) : f;
          }),
          constraint_file: constraintFile || "pins.pcf",
          working_dir: wd,
          clock_frequency_mhz: parseFloat(clockFreq) || null,
          output_name: "build",
        },
      });
      setBuildResult(result);
      setBuildStage(result.success ? "done" : "failed");
      if (result.success) await refreshFiles();
    } catch (err) {
      setBuildResult({
        success: false, bitstream_path: null, utilization: null,
        timing: null, errors: [String(err)], log: "",
      });
      setBuildStage("failed");
    } finally {
      setIsBuilding(false);
    }
  }, [selectedBoard, sourceFiles, topModule, clockFreq, constraintFile, refreshFiles]);

  // ── Flash ──
  const runFlash = useCallback(async () => {
    if (!selectedBoard || !buildResult?.bitstream_path) return;
    setIsFlashing(true);
    setFlashOutput("");
    try {
      const output = await invoke<string>("flash_fpga", {
        config: {
          family: selectedBoard.fpga_family || "ice40",
          board: selectedBoard.id,
          bitstream_path: buildResult.bitstream_path,
          flash_mode: flashMode,
        },
      });
      setFlashOutput(output);
    } catch (err) {
      setFlashOutput(`Error: ${err}`);
    } finally {
      setIsFlashing(false);
    }
  }, [selectedBoard, buildResult, flashMode]);

  // ── Generate constraints ──
  const genConstraints = useCallback(async () => {
    if (!selectedBoard) return;
    try {
      const wd = await invoke<string>("get_working_dir");
      const path = await invoke<string>("generate_constraints", {
        config: {
          family: selectedBoard.fpga_family || "ice40",
          board_id: selectedBoard.id,
          connections: [],
          working_dir: wd,
          output_file: null,
        },
      });
      setConstraintFile(path);
      await refreshFiles();
    } catch (err) {
      console.error("Failed to generate constraints:", err);
    }
  }, [selectedBoard, refreshFiles]);

  const verilogFiles = hdlFiles.filter((f) => f.file_type === "verilog" || f.file_type === "systemverilog");
  const constraintFiles = hdlFiles.filter((f) => f.file_type === "constraints");
  const bitstreamFiles = hdlFiles.filter((f) => f.file_type === "bitstream");
  const availableTools = tools.filter((t) => t.available);
  const missingTools = tools.filter((t) => !t.available);

  const pipelineStages: { key: string; label: string }[] = [
    { key: "synthesis", label: "Synthesis" },
    { key: "pnr", label: "Place & Route" },
    { key: "bitstream", label: "Bitstream" },
  ];

  const utilBar = (used: number, total: number, label: string) => {
    const pct = total > 0 ? Math.round((used / total) * 100) : 0;
    return (
      <div className="fpga-utilization-bar">
        <div className="fpga-util-header">
          <span className="fpga-util-label">{label}</span>
          <span className="fpga-util-value">{used} / {total} ({pct}%)</span>
        </div>
        <div className="fpga-util-track">
          <div
            className={`fpga-util-fill ${pct > 90 ? "danger" : pct > 70 ? "warning" : ""}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="fpga-build-panel">
      <div className="fpga-header">
        <h2>FPGA Build</h2>
        <div className="fpga-header-right">
          <button className="btn btn-sm btn-secondary" onClick={refreshFiles}>Refresh Files</button>
          <button className="btn btn-sm btn-secondary" onClick={() => invoke<FpgaTool[]>("detect_fpga_tools").then(setTools)}>
            Refresh Tools
          </button>
        </div>
      </div>

      {/* ── Toolchain Status ── */}
      <div className="fpga-section">
        <h3>Toolchain</h3>
        <div className="fpga-tools-grid">
          {tools.map((t) => (
            <div key={t.name} className={`fpga-tool-badge ${t.available ? "available" : "missing"}`}>
              <span className="fpga-tool-name">{t.name}</span>
              {t.available ? (
                <span className="fpga-tool-version">{t.version?.split(' ').pop() || "ok"}</span>
              ) : (
                <span className="fpga-tool-missing">not found</span>
              )}
            </div>
          ))}
        </div>
        {missingTools.length > 0 && availableTools.length === 0 && (
          <p className="fpga-hint">
            Install the open-source FPGA toolchain: yosys, nextpnr, icepack/ecppack, openFPGALoader
          </p>
        )}
      </div>

      {/* ── Build Config ── */}
      <div className="fpga-section">
        <h3>Build Configuration</h3>
        <div className="fpga-config-grid">
          <div className="fpga-config-item">
            <label>Board</label>
            <select
              className="fpga-select"
              value={selectedBoardIdx}
              onChange={(e) => setSelectedBoardIdx(Number(e.target.value))}
            >
              {fpgaBoards.length === 0 && <option>No FPGA boards</option>}
              {fpgaBoards.map((b, i) => (
                <option key={b.id} value={i}>{b.name} ({b.mcu})</option>
              ))}
            </select>
          </div>
          {selectedBoard && (
            <div className="fpga-board-stats">
              <span>{selectedBoard.lut_count?.toLocaleString()} LUTs</span>
              <span>{selectedBoard.block_ram_kb} KB BRAM</span>
              <span>{selectedBoard.io_pins} I/O</span>
              <span>{selectedBoard.fpga_family}</span>
            </div>
          )}
          <div className="fpga-config-item">
            <label>Top Module</label>
            <input
              className="fpga-input"
              value={topModule}
              onChange={(e) => setTopModule(e.target.value)}
              placeholder="top"
            />
          </div>
          <div className="fpga-config-item">
            <label>Clock (MHz)</label>
            <input
              className="fpga-input"
              value={clockFreq}
              onChange={(e) => setClockFreq(e.target.value)}
              placeholder="12"
              type="number"
            />
          </div>
        </div>

        {/* Source files */}
        <div className="fpga-file-section">
          <label>Source Files</label>
          {verilogFiles.length === 0 ? (
            <p className="fpga-hint">No Verilog/VHDL files found in working directory</p>
          ) : (
            <div className="fpga-file-list">
              {verilogFiles.map((f) => (
                <label key={f.path} className="fpga-file-item">
                  <input
                    type="checkbox"
                    checked={sourceFiles.includes(f.path)}
                    onChange={() => toggleSource(f.path)}
                  />
                  <span className="fpga-file-name">{f.name}</span>
                  <span className="fpga-file-type">{f.file_type}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        {/* Constraint file */}
        <div className="fpga-file-section">
          <div className="fpga-constraint-header">
            <label>Constraints</label>
            <button className="btn btn-sm btn-secondary" onClick={genConstraints}>
              Generate
            </button>
          </div>
          {constraintFiles.length === 0 ? (
            <p className="fpga-hint">No constraint files found. Generate or create one.</p>
          ) : (
            <div className="fpga-file-list">
              {constraintFiles.map((f) => (
                <label key={f.path} className="fpga-file-item">
                  <input
                    type="radio"
                    name="constraint"
                    checked={constraintFile === f.path || constraintFile === f.name}
                    onChange={() => setConstraintFile(f.name)}
                  />
                  <span className="fpga-file-name">{f.name}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Pipeline Progress ── */}
      <div className="fpga-section">
        <div className="fpga-pipeline-header">
          <h3>Pipeline</h3>
          <button
            className="btn btn-sm btn-primary"
            onClick={runBuild}
            disabled={isBuilding || sourceFiles.length === 0 || !selectedBoard}
          >
            {isBuilding ? "Building..." : "Build"}
          </button>
        </div>
        <div className="fpga-pipeline">
          {pipelineStages.map((stage, i) => {
            const status = stageStatus[stage.key] || "idle";
            return (
              <div key={stage.key} className="fpga-pipeline-step">
                {i > 0 && <div className={`fpga-pipeline-arrow ${status !== "idle" ? "active" : ""}`} />}
                <div className={`fpga-progress-stage ${status}`}>
                  <span className="fpga-stage-label">{stage.label}</span>
                  {status === "running" && <div className="fpga-stage-spinner" />}
                  {status === "done" && <span className="fpga-stage-check">ok</span>}
                  {status === "failed" && <span className="fpga-stage-fail">fail</span>}
                </div>
              </div>
            );
          })}
        </div>

        {/* Build log */}
        {buildLog && (
          <details className="fpga-log-details">
            <summary>Build Log</summary>
            <pre className="fpga-build-log">{buildLog}</pre>
          </details>
        )}
      </div>

      {/* ── Results ── */}
      {buildResult && (
        <div className="fpga-section">
          <h3>Results</h3>
          {buildResult.errors.length > 0 && (
            <div className="fpga-errors">
              {buildResult.errors.map((e, i) => (
                <div key={i} className="fpga-error-line">{e}</div>
              ))}
            </div>
          )}

          {buildResult.utilization && (
            <div className="fpga-utilization">
              {utilBar(buildResult.utilization.luts_used, buildResult.utilization.luts_total, "LUTs")}
              {utilBar(buildResult.utilization.ffs_used, buildResult.utilization.ffs_total, "Flip-Flops")}
              {utilBar(buildResult.utilization.bram_used, buildResult.utilization.bram_total, "Block RAM")}
              {utilBar(buildResult.utilization.io_used, buildResult.utilization.io_total, "I/O Pins")}
            </div>
          )}

          {buildResult.timing && (
            <div className={`fpga-timing-badge ${buildResult.timing.met ? "met" : "unmet"}`}>
              <span>Fmax: {buildResult.timing.fmax_mhz.toFixed(2)} MHz</span>
              {buildResult.timing.target_mhz > 0 && (
                <span>Target: {buildResult.timing.target_mhz.toFixed(1)} MHz</span>
              )}
              <span className={`fpga-timing-status ${buildResult.timing.met ? "met" : "unmet"}`}>
                {buildResult.timing.met ? "TIMING MET" : "TIMING VIOLATION"}
              </span>
            </div>
          )}

          {buildResult.bitstream_path && (
            <div className="fpga-bitstream-info">
              Bitstream: <code>{buildResult.bitstream_path.split('/').pop()}</code>
            </div>
          )}
        </div>
      )}

      {/* ── Program ── */}
      <div className="fpga-section">
        <h3>Program</h3>
        <div className="fpga-flash-controls">
          <div className="fpga-flash-mode">
            <label className="fpga-radio-label">
              <input
                type="radio"
                name="flashMode"
                checked={flashMode === "sram"}
                onChange={() => setFlashMode("sram")}
              />
              SRAM (volatile)
            </label>
            <label className="fpga-radio-label">
              <input
                type="radio"
                name="flashMode"
                checked={flashMode === "flash"}
                onChange={() => setFlashMode("flash")}
              />
              Flash (persistent)
            </label>
          </div>
          <button
            className="btn btn-sm btn-accent"
            onClick={runFlash}
            disabled={isFlashing || !buildResult?.bitstream_path}
          >
            {isFlashing ? "Programming..." : "Program FPGA"}
          </button>
        </div>
        {flashOutput && (
          <pre className="fpga-flash-output">{flashOutput}</pre>
        )}
      </div>
    </div>
  );
}
