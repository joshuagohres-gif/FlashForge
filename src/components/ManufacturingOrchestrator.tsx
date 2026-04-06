import { useState, useEffect, useRef, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCadScene } from "./CadSceneContext";
import { getSTLBinary } from "./CadExporter";

// ─── Types ───────────────────────────────────────────────────────────────────

interface ManufacturingSpec {
  manufacturing: boolean;
  target: "3d_printer" | "cnc";
  action: "plan" | "slice" | "slice_and_print" | "toolpath" | "toolpath_and_run";
  printer?: {
    type?: string;
    model?: string;
    ip?: string;
    access_code?: string;
    serial_number?: string;
  };
  cnc?: {
    ip?: string;
    port?: number;
  };
  ams?: {
    use_ams?: boolean;
    tray_mapping?: number[];
    filaments?: Array<{
      tray_id: number;
      ams_id: number;
      type: string;
      color: string;
      brand: string;
      nozzle_temp_min: number;
      nozzle_temp_max: number;
    }>;
  };
  slicer_params?: Record<string, any>;
  cam_params?: Record<string, any>;
  planning?: {
    analysis?: string;
    warnings?: string[];
    estimated_time?: string;
    estimated_filament_g?: number;
    estimated_cost?: string;
    recommendations?: string[];
  };
}

type PipelineStep = "idle" | "exporting" | "slicing" | "toolpath" | "uploading" | "starting" | "printing" | "machining" | "done" | "error";

interface PipelineState {
  step: PipelineStep;
  message: string;
  progress: number;
  error?: string;
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function ManufacturingOrchestrator() {
  const cadScene = useCadScene();
  const [pipeline, setPipeline] = useState<PipelineState>({ step: "idle", message: "", progress: 0 });
  const [visible, setVisible] = useState(false);
  const cancelRef = useRef(false);
  const pendingSpecRef = useRef<ManufacturingSpec | null>(null);

  // Check if the CAD scene has any geometry
  const sceneHasGeometry = useCallback(() => {
    const scene = cadScene?.current?.getScene();
    if (!scene) return false;
    let found = false;
    scene.traverse((obj: any) => {
      if (obj.isMesh && obj.userData?.cadPart) found = true;
    });
    return found;
  }, [cadScene]);

  // Listen for manufacturing spec events from chat
  useEffect(() => {
    const unlisten = listen<ManufacturingSpec>("chat:manufacturing-spec", (event) => {
      const spec = event.payload;
      if (!spec.manufacturing) return;

      // "plan" action = Claude presented a plan, no execution yet
      if (spec.action === "plan") {
        return;
      }

      // If no geometry yet (geo model still generating), queue the spec
      if (!sceneHasGeometry()) {
        pendingSpecRef.current = spec;
        setVisible(true);
        setPipeline({ step: "exporting", message: "Waiting for model to generate...", progress: 0 });
        return;
      }

      // Execute the pipeline
      executePipeline(spec);
    });

    return () => { unlisten.then(fn => fn()); };
  }, []);

  // Listen for geo-model-ready — execute any pending manufacturing spec
  useEffect(() => {
    const unlisten = listen("geo-model-ready", () => {
      // Delay to let CadViewer finish rendering the new model
      setTimeout(() => {
        if (pendingSpecRef.current) {
          const spec = pendingSpecRef.current;
          pendingSpecRef.current = null;
          executePipeline(spec);
        }
      }, 2000);
    });
    return () => { unlisten.then(fn => fn()); };
  }, []);

  // Listen for slicer progress
  useEffect(() => {
    const unlisten = listen<{ layer: number; total_layers: number; percent: number }>(
      "print:builtin-slice-progress",
      (event) => {
        const { layer, total_layers, percent } = event.payload;
        setPipeline(prev => {
          if (prev.step !== "slicing") return prev;
          return {
            ...prev,
            message: `Slicing... Layer ${layer + 1}/${total_layers}`,
            progress: percent,
          };
        });
      }
    );
    return () => { unlisten.then(fn => fn()); };
  }, []);

  // Listen for CAM progress
  useEffect(() => {
    const unlisten = listen<{ pass: number; total: number; percent: number }>(
      "cnc:cam-progress",
      (event) => {
        const { pass, total, percent } = event.payload;
        setPipeline(prev => {
          if (prev.step !== "toolpath") return prev;
          return {
            ...prev,
            message: `Generating toolpath... Pass ${pass + 1}/${total}`,
            progress: percent,
          };
        });
      }
    );
    return () => { unlisten.then(fn => fn()); };
  }, []);

  const executePipeline = useCallback(async (spec: ManufacturingSpec) => {
    cancelRef.current = false;
    setVisible(true);

    try {
      // Step 1: Export STL from CAD scene
      setPipeline({ step: "exporting", message: "Exporting model...", progress: 0 });

      const scene = cadScene?.current?.getScene();
      if (!scene) {
        setPipeline({ step: "error", message: "No CAD model loaded", progress: 0, error: "Open the CAD tab and generate a model first." });
        return;
      }

      const stlBytes = getSTLBinary(scene);
      if (stlBytes.length < 84) {
        setPipeline({ step: "error", message: "Model is empty", progress: 0, error: "The CAD scene has no geometry to export." });
        return;
      }

      const stlPath: string = await invoke("save_stl_to_temp", { data: Array.from(stlBytes) });

      if (cancelRef.current) return;

      // Step 2: Slice or generate toolpath
      if (spec.target === "3d_printer") {
        setPipeline({ step: "slicing", message: "Slicing...", progress: 0 });

        const outputPath = stlPath.replace(".stl", ".gcode");
        const sliceConfig: Record<string, any> = {
          slicer: "builtin",
          input_file: stlPath,
          output_file: outputPath,
          ...spec.slicer_params,
        };

        // Try external slicer first if available
        try {
          const slicers: Array<{ name: string; available: boolean }> = await invoke("detect_slicers");
          const available = slicers.find(s => s.available);
          if (available) {
            sliceConfig.slicer = available.name;
          }
        } catch (_) { /* use builtin */ }

        let result: { success: boolean; output_path: string; gcode_path?: string; log: string; error?: string };

        if (sliceConfig.slicer === "builtin") {
          // Use built-in slicer with proper config mapping
          result = await invoke("builtin_slice_model", {
            config: {
              input_file: stlPath,
              output_file: outputPath,
              layer_height: spec.slicer_params?.layer_height,
              nozzle_diameter: spec.slicer_params?.nozzle_diameter,
              wall_count: spec.slicer_params?.wall_count,
              infill_percent: spec.slicer_params?.infill,
              infill_pattern: spec.slicer_params?.infill_pattern,
              nozzle_temp: spec.slicer_params?.nozzle_temp,
              bed_temp: spec.slicer_params?.bed_temp,
              print_speed: spec.slicer_params?.print_speed,
              filament_diameter: spec.slicer_params?.filament_diameter,
              fan_speed: spec.slicer_params?.fan_speed,
              support: spec.slicer_params?.support,
              adhesion_type: spec.slicer_params?.adhesion_type,
            },
          });
        } else {
          result = await invoke("slice_model", { config: sliceConfig });
        }

        if (!result.success) {
          setPipeline({ step: "error", message: "Slicing failed", progress: 0, error: result.error || result.log });
          return;
        }

        if (cancelRef.current) return;

        // Parse estimates
        setPipeline({ step: "slicing", message: "Analyzing G-code...", progress: 95 });
        try {
          const estimates: { time_display: string; filament_grams: number; filament_cost: number; layer_count: number } =
            await invoke("parse_gcode_estimates", {
              gcodePath: result.gcode_path || result.output_path,
            });

          setPipeline({
            step: "slicing",
            message: `Sliced: ${estimates.layer_count} layers, ${estimates.time_display}, ${estimates.filament_grams.toFixed(1)}g ($${estimates.filament_cost.toFixed(2)})`,
            progress: 100,
          });
        } catch (_) {
          setPipeline({ step: "slicing", message: "Slicing complete", progress: 100 });
        }

        // Step 3: Upload and print if requested
        if (spec.action === "slice_and_print" && spec.printer?.ip) {
          if (cancelRef.current) return;

          setPipeline({ step: "uploading", message: "Uploading to printer...", progress: 0 });

          const filename = `flashforge-${Date.now()}.gcode`;
          const filePath = result.gcode_path || result.output_path;

          await invoke("bambu_upload", {
            config: {
              printer_ip: spec.printer.ip,
              access_code: spec.printer.access_code || "",
              serial_number: spec.printer.serial_number || "",
              file_path: filePath,
              filename,
            },
          });

          if (cancelRef.current) return;

          setPipeline({ step: "starting", message: "Starting print...", progress: 50 });

          await invoke("bambu_print", {
            config: {
              printer_ip: spec.printer.ip,
              access_code: spec.printer.access_code || "",
              serial_number: spec.printer.serial_number || "",
              file_path: filePath,
              filename,
              bed_leveling: true,
              flow_cali: true,
              vibration_cali: true,
              use_ams: spec.ams?.use_ams || false,
              ams_mapping: spec.ams?.tray_mapping,
            },
          });

          setPipeline({ step: "done", message: "Print started!", progress: 100 });
        } else if (spec.action === "slice") {
          setPipeline({ step: "done", message: "Slicing complete — G-code ready", progress: 100 });
        } else {
          setPipeline({ step: "done", message: "Slicing complete", progress: 100 });
        }

      } else if (spec.target === "cnc") {
        // CNC toolpath generation
        setPipeline({ step: "toolpath", message: "Generating toolpath...", progress: 0 });

        const outputPath = stlPath.replace(".stl", ".nc");

        const result: { success: boolean; output_path: string; log: string; error?: string } =
          await invoke("builtin_generate_toolpath", {
            config: {
              input_file: stlPath,
              output_file: outputPath,
              operation: spec.cam_params?.operation,
              tool_diameter: spec.cam_params?.tool_diameter,
              feed_rate: spec.cam_params?.feed_rate,
              spindle_speed: spec.cam_params?.spindle_speed,
              depth_per_pass: spec.cam_params?.depth_per_pass,
              stepover_percent: spec.cam_params?.stepover,
              z_safe: spec.cam_params?.z_safe,
            },
          });

        if (!result.success) {
          setPipeline({ step: "error", message: "Toolpath generation failed", progress: 0, error: result.error || result.log });
          return;
        }

        if (cancelRef.current) return;

        // Upload and run if requested
        if (spec.action === "toolpath_and_run" && spec.cnc?.ip) {
          setPipeline({ step: "uploading", message: "Uploading to CNC...", progress: 50 });

          const filename = `flashforge-${Date.now()}.nc`;
          await invoke("cnc_upload_file", {
            config: {
              ip: spec.cnc.ip,
              port: spec.cnc.port || 2222,
              file_path: result.output_path,
              filename,
            },
          });

          if (cancelRef.current) return;

          setPipeline({ step: "machining", message: "Starting machining...", progress: 75 });

          await invoke("cnc_run_file", {
            config: {
              ip: spec.cnc.ip,
              port: spec.cnc.port || 2222,
              filename,
            },
          });

          setPipeline({ step: "done", message: "Machining started!", progress: 100 });
        } else {
          setPipeline({ step: "done", message: "Toolpath generated — G-code ready", progress: 100 });
        }
      }

    } catch (err: any) {
      setPipeline({
        step: "error",
        message: "Pipeline failed",
        progress: 0,
        error: typeof err === "string" ? err : err?.message || JSON.stringify(err),
      });
    }
  }, [cadScene]);

  const handleCancel = useCallback(() => {
    cancelRef.current = true;
    setPipeline({ step: "idle", message: "", progress: 0 });
    setVisible(false);
  }, []);

  const handleDismiss = useCallback(() => {
    setPipeline({ step: "idle", message: "", progress: 0 });
    setVisible(false);
  }, []);

  if (!visible || pipeline.step === "idle") return null;

  const stepLabels: Record<string, string> = {
    exporting: "Exporting Model",
    slicing: "Slicing",
    toolpath: "Generating Toolpath",
    uploading: "Uploading",
    starting: "Starting Job",
    printing: "Printing",
    machining: "Machining",
    done: "Complete",
    error: "Error",
  };

  const isActive = !["done", "error"].includes(pipeline.step);

  return (
    <div style={{
      position: "fixed",
      bottom: 16,
      right: 16,
      width: 360,
      background: "#1a1a2e",
      border: "1px solid #333",
      borderRadius: 8,
      padding: 16,
      zIndex: 9999,
      color: "#eee",
      fontFamily: "inherit",
      boxShadow: "0 4px 24px rgba(0,0,0,0.5)",
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <span style={{ fontWeight: 600, fontSize: 14 }}>
          {pipeline.step === "error" ? "⛔" : pipeline.step === "done" ? "✅" : "⚙️"}{" "}
          {stepLabels[pipeline.step] || "Manufacturing"}
        </span>
        {!isActive && (
          <button
            onClick={handleDismiss}
            style={{ background: "none", border: "none", color: "#888", cursor: "pointer", fontSize: 16 }}
          >
            ✕
          </button>
        )}
      </div>

      <div style={{ fontSize: 13, color: "#ccc", marginBottom: 8 }}>
        {pipeline.message}
      </div>

      {pipeline.error && (
        <div style={{
          fontSize: 12, color: "#ff6b6b", background: "#2a1a1a",
          padding: 8, borderRadius: 4, marginBottom: 8, maxHeight: 80, overflow: "auto",
        }}>
          {pipeline.error}
        </div>
      )}

      {isActive && (
        <>
          <div style={{
            height: 4, background: "#333", borderRadius: 2, overflow: "hidden", marginBottom: 8,
          }}>
            <div style={{
              height: "100%",
              width: `${pipeline.progress}%`,
              background: "#4dabf7",
              borderRadius: 2,
              transition: "width 0.3s ease",
            }} />
          </div>
          <button
            onClick={handleCancel}
            style={{
              width: "100%", padding: "6px 12px", background: "#333",
              border: "1px solid #555", borderRadius: 4, color: "#ccc",
              cursor: "pointer", fontSize: 12,
            }}
          >
            Cancel
          </button>
        </>
      )}
    </div>
  );
}
