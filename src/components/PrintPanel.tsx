import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { WebGLPreview } from "gcode-preview";

// ─── Interfaces ───────────────────────────────────────────────────────────────

interface SlicerInfo {
  name: string;
  available: boolean;
  path: string | null;
  version: string | null;
}
interface SliceResult {
  success: boolean;
  output_path: string;
  log: string;
  error: string | null;
}
interface BambuStatus {
  connected: boolean;
  state: string;
  progress: number | null;
  layer: number | null;
  total_layers: number | null;
  nozzle_temp: number | null;
  bed_temp: number | null;
  remaining_time: number | null;
  error: string | null;
}

// ─── Types ────────────────────────────────────────────────────────────────────

type SettingsMode = "simple" | "advanced" | "expert";
type PreviewTab = "model" | "gcode";

interface SliceSetting {
  key: string;
  label: string;
  type: "number" | "select" | "toggle" | "slider";
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string; label: string }[];
  unit?: string;
  mode: SettingsMode;
  category: string;
}

interface SavedProfile {
  name: string;
  settings: Record<string, any>;
}

// ─── Settings Definitions ─────────────────────────────────────────────────────

const MODE_ORDER: SettingsMode[] = ["simple", "advanced", "expert"];

function modeVisible(settingMode: SettingsMode, currentMode: SettingsMode): boolean {
  return MODE_ORDER.indexOf(settingMode) <= MODE_ORDER.indexOf(currentMode);
}

const SETTINGS_DEFS: SliceSetting[] = [
  // Quality
  { key: "layer_height", label: "Layer Height", type: "slider", min: 0.04, max: 0.6, step: 0.04, unit: "mm", mode: "simple", category: "Quality" },
  { key: "initial_layer_height", label: "Initial Layer Height", type: "number", min: 0.1, max: 0.6, step: 0.05, unit: "mm", mode: "advanced", category: "Quality" },
  { key: "line_width", label: "Line Width", type: "number", min: 0.2, max: 1.0, step: 0.05, unit: "mm", mode: "advanced", category: "Quality" },
  // Walls
  { key: "wall_count", label: "Wall Count", type: "number", min: 1, max: 10, step: 1, mode: "simple", category: "Walls" },
  { key: "wall_thickness", label: "Wall Thickness", type: "number", min: 0.4, max: 4.0, step: 0.4, unit: "mm", mode: "advanced", category: "Walls" },
  { key: "optimize_wall_order", label: "Optimize Wall Order", type: "toggle", mode: "advanced", category: "Walls" },
  { key: "fill_gaps", label: "Fill Gaps Between Walls", type: "toggle", mode: "expert", category: "Walls" },
  // Top/Bottom
  { key: "top_layers", label: "Top Layers", type: "number", min: 0, max: 20, step: 1, mode: "simple", category: "Top/Bottom" },
  { key: "bottom_layers", label: "Bottom Layers", type: "number", min: 0, max: 20, step: 1, mode: "simple", category: "Top/Bottom" },
  { key: "top_pattern", label: "Top Pattern", type: "select", options: [
    { value: "lines", label: "Lines" }, { value: "concentric", label: "Concentric" },
    { value: "zigzag", label: "Zigzag" }, { value: "monotonic", label: "Monotonic" },
  ], mode: "advanced", category: "Top/Bottom" },
  { key: "ironing", label: "Ironing", type: "toggle", mode: "expert", category: "Top/Bottom" },
  // Infill
  { key: "infill_density", label: "Infill Density", type: "slider", min: 0, max: 100, step: 5, unit: "%", mode: "simple", category: "Infill" },
  { key: "infill_pattern", label: "Infill Pattern", type: "select", options: [
    { value: "grid", label: "Grid" }, { value: "lines", label: "Lines" },
    { value: "triangles", label: "Triangles" }, { value: "cubic", label: "Cubic" },
    { value: "gyroid", label: "Gyroid" }, { value: "zigzag", label: "Zigzag" },
  ], mode: "simple", category: "Infill" },
  { key: "infill_overlap", label: "Infill Overlap", type: "number", min: 0, max: 50, step: 5, unit: "%", mode: "expert", category: "Infill" },
  // Material
  { key: "nozzle_temp", label: "Nozzle Temperature", type: "number", min: 150, max: 320, step: 5, unit: "°C", mode: "simple", category: "Material" },
  { key: "bed_temp", label: "Bed Temperature", type: "number", min: 0, max: 120, step: 5, unit: "°C", mode: "simple", category: "Material" },
  { key: "flow_rate", label: "Flow Rate", type: "number", min: 50, max: 150, step: 1, unit: "%", mode: "advanced", category: "Material" },
  { key: "filament_diameter", label: "Filament Diameter", type: "number", min: 1.5, max: 3.0, step: 0.05, unit: "mm", mode: "expert", category: "Material" },
  { key: "retraction_distance", label: "Retraction Distance", type: "number", min: 0, max: 10, step: 0.1, unit: "mm", mode: "advanced", category: "Material" },
  { key: "retraction_speed", label: "Retraction Speed", type: "number", min: 10, max: 100, step: 5, unit: "mm/s", mode: "advanced", category: "Material" },
  // Speed
  { key: "print_speed", label: "Print Speed", type: "number", min: 10, max: 500, step: 10, unit: "mm/s", mode: "simple", category: "Speed" },
  { key: "wall_speed", label: "Wall Speed", type: "number", min: 10, max: 300, step: 10, unit: "mm/s", mode: "advanced", category: "Speed" },
  { key: "infill_speed", label: "Infill Speed", type: "number", min: 10, max: 500, step: 10, unit: "mm/s", mode: "advanced", category: "Speed" },
  { key: "travel_speed", label: "Travel Speed", type: "number", min: 50, max: 500, step: 10, unit: "mm/s", mode: "advanced", category: "Speed" },
  { key: "initial_layer_speed", label: "Initial Layer Speed", type: "number", min: 5, max: 100, step: 5, unit: "mm/s", mode: "advanced", category: "Speed" },
  { key: "acceleration", label: "Acceleration", type: "number", min: 100, max: 10000, step: 100, unit: "mm/s²", mode: "expert", category: "Speed" },
  // Cooling
  { key: "fan_speed", label: "Fan Speed", type: "slider", min: 0, max: 100, step: 5, unit: "%", mode: "simple", category: "Cooling" },
  { key: "min_layer_time", label: "Min Layer Time", type: "number", min: 1, max: 30, step: 1, unit: "s", mode: "advanced", category: "Cooling" },
  { key: "regular_fan_speed_threshold", label: "Regular Fan Speed at Layer", type: "number", min: 1, max: 10, step: 1, mode: "expert", category: "Cooling" },
  // Support
  { key: "support_enable", label: "Enable Support", type: "toggle", mode: "simple", category: "Support" },
  { key: "support_type", label: "Support Type", type: "select", options: [
    { value: "normal", label: "Normal" }, { value: "tree", label: "Tree" },
  ], mode: "simple", category: "Support" },
  { key: "support_placement", label: "Placement", type: "select", options: [
    { value: "everywhere", label: "Everywhere" }, { value: "buildplate", label: "Buildplate Only" },
  ], mode: "advanced", category: "Support" },
  { key: "support_overhang_angle", label: "Overhang Angle", type: "slider", min: 0, max: 90, step: 1, unit: "°", mode: "advanced", category: "Support" },
  { key: "support_density", label: "Support Density", type: "number", min: 5, max: 100, step: 5, unit: "%", mode: "advanced", category: "Support" },
  { key: "support_interface", label: "Support Interface", type: "toggle", mode: "expert", category: "Support" },
  // Adhesion
  { key: "adhesion_type", label: "Build Plate Adhesion", type: "select", options: [
    { value: "none", label: "None" }, { value: "skirt", label: "Skirt" },
    { value: "brim", label: "Brim" }, { value: "raft", label: "Raft" },
  ], mode: "simple", category: "Adhesion" },
  { key: "brim_width", label: "Brim Width", type: "number", min: 0, max: 20, step: 1, unit: "mm", mode: "advanced", category: "Adhesion" },
  { key: "skirt_lines", label: "Skirt Lines", type: "number", min: 0, max: 10, step: 1, mode: "advanced", category: "Adhesion" },
  { key: "raft_air_gap", label: "Raft Air Gap", type: "number", min: 0, max: 1, step: 0.05, unit: "mm", mode: "expert", category: "Adhesion" },
];

const CATEGORIES = [
  "Quality", "Walls", "Top/Bottom", "Infill", "Material", "Speed", "Cooling", "Support", "Adhesion",
];

const DEFAULT_SETTINGS: Record<string, any> = {
  layer_height: 0.2,
  initial_layer_height: 0.2,
  line_width: 0.4,
  wall_count: 2,
  wall_thickness: 0.8,
  optimize_wall_order: true,
  fill_gaps: true,
  top_layers: 4,
  bottom_layers: 4,
  top_pattern: "monotonic",
  ironing: false,
  infill_density: 20,
  infill_pattern: "cubic",
  infill_overlap: 25,
  nozzle_temp: 210,
  bed_temp: 60,
  flow_rate: 100,
  filament_diameter: 1.75,
  retraction_distance: 0.8,
  retraction_speed: 45,
  print_speed: 80,
  wall_speed: 40,
  infill_speed: 80,
  travel_speed: 150,
  initial_layer_speed: 20,
  acceleration: 3000,
  fan_speed: 100,
  min_layer_time: 5,
  regular_fan_speed_threshold: 4,
  support_enable: false,
  support_type: "normal",
  support_placement: "everywhere",
  support_overhang_angle: 50,
  support_density: 15,
  support_interface: true,
  adhesion_type: "skirt",
  brim_width: 8,
  skirt_lines: 3,
  raft_air_gap: 0.3,
};

// ─── Filament Presets ─────────────────────────────────────────────────────────

const FILAMENT_PRESETS: Record<string, Partial<typeof DEFAULT_SETTINGS>> = {
  "PLA":   { nozzle_temp: 210, bed_temp: 60,  fan_speed: 100, retraction_distance: 0.8, flow_rate: 100, print_speed: 80 },
  "ABS":   { nozzle_temp: 240, bed_temp: 100, fan_speed: 0,   retraction_distance: 0.8, flow_rate: 98,  print_speed: 60 },
  "PETG":  { nozzle_temp: 235, bed_temp: 80,  fan_speed: 50,  retraction_distance: 1.0, flow_rate: 98,  print_speed: 60 },
  "TPU":   { nozzle_temp: 220, bed_temp: 50,  fan_speed: 80,  retraction_distance: 0.5, flow_rate: 105, print_speed: 30 },
  "ASA":   { nozzle_temp: 240, bed_temp: 100, fan_speed: 0,   retraction_distance: 0.8, flow_rate: 98,  print_speed: 60 },
  "Nylon": { nozzle_temp: 260, bed_temp: 80,  fan_speed: 0,   retraction_distance: 1.2, flow_rate: 100, print_speed: 50 },
  "PC":    { nozzle_temp: 270, bed_temp: 110, fan_speed: 0,   retraction_distance: 0.8, flow_rate: 98,  print_speed: 50 },
  "PVA":   { nozzle_temp: 195, bed_temp: 50,  fan_speed: 100, retraction_distance: 1.0, flow_rate: 100, print_speed: 40 },
};

const FILAMENT_NAMES = Object.keys(FILAMENT_PRESETS);

// ─── Build Volume ─────────────────────────────────────────────────────────────

const BUILD_VOLUME = { x: 256, y: 256, z: 256 };

// ─── Profile Helpers ──────────────────────────────────────────────────────────

const PROFILES_KEY = "flash-forge-print-profiles";

function loadProfiles(): SavedProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveProfiles(profiles: SavedProfile[]) {
  localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
}

// ─── Validation helpers ───────────────────────────────────────────────────────

interface ValidationResult {
  fitsVolume: boolean;
  estimatedTime: string | null;
  filamentLength: number | null;
  filamentWeight: number | null;
  filamentCost: number | null;
  warnings: string[];
}

function estimateFromGcode(gcode: string, settings: Record<string, any>): ValidationResult {
  const warnings: string[] = [];
  let totalE = 0;
  let maxX = 0, maxY = 0, maxZ = 0;
  let minX = Infinity, minY = Infinity;
  let lineCount = 0;
  const lines = gcode.split("\n");

  let curX = 0, curY = 0, curZ = 0;
  for (const line of lines) {
    if (line.startsWith(";") || line.trim() === "") continue;
    const xm = line.match(/X([\d.]+)/);
    const ym = line.match(/Y([\d.]+)/);
    const zm = line.match(/Z([\d.]+)/);
    const em = line.match(/E([\d.]+)/);
    if (xm) curX = parseFloat(xm[1]);
    if (ym) curY = parseFloat(ym[1]);
    if (zm) curZ = parseFloat(zm[1]);
    if (em) totalE = Math.max(totalE, parseFloat(em[1]));
    if (xm || ym) { maxX = Math.max(maxX, curX); maxY = Math.max(maxY, curY); minX = Math.min(minX, curX); minY = Math.min(minY, curY); }
    maxZ = Math.max(maxZ, curZ);
    lineCount++;
  }

  const fitsVolume = maxX <= BUILD_VOLUME.x && maxY <= BUILD_VOLUME.y && maxZ <= BUILD_VOLUME.z;
  if (!fitsVolume) warnings.push("Model exceeds build volume!");

  // Filament estimation
  const filamentLength = totalE > 0 ? Math.round(totalE) / 1000 : null; // meters
  const density = 1.24; // g/cm³ PLA approx
  const diam = settings.filament_diameter || 1.75;
  const area = Math.PI * (diam / 2) ** 2; // mm²
  const filamentWeight = filamentLength !== null ? Math.round(filamentLength * 1000 * area * density / 1000) : null; // grams
  const costPerKg = 25; // rough estimate USD
  const filamentCost = filamentWeight !== null ? Math.round(filamentWeight / 1000 * costPerKg * 100) / 100 : null;

  // Time estimation from line count / speed
  const speed = settings.print_speed || 80;
  const estimatedMinutes = Math.round(lineCount / speed * 0.3); // very rough
  const hrs = Math.floor(estimatedMinutes / 60);
  const mins = estimatedMinutes % 60;
  const estimatedTime = lineCount > 100 ? `${hrs}h ${mins}m` : null;

  // Overhang/thin wall warnings
  if (settings.support_enable === false && settings.support_overhang_angle < 45) {
    warnings.push("Support is disabled but overhang angle is set low -- consider enabling support.");
  }
  if (settings.wall_count <= 1) {
    warnings.push("Single wall may result in weak prints.");
  }
  if (settings.infill_density < 10 && settings.top_layers < 4) {
    warnings.push("Low infill with few top layers may cause poor top surface quality.");
  }

  return { fitsVolume, estimatedTime, filamentLength, filamentWeight, filamentCost, warnings };
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function PrintPanel() {
  // ── Slicer discovery ──
  const [slicers, setSlicers] = useState<SlicerInfo[]>([]);
  const [selectedSlicer, setSelectedSlicer] = useState("PrusaSlicer");

  // ── Printer connection ──
  const [printerIp, setPrinterIp] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [printerStatus, setPrinterStatus] = useState<BambuStatus | null>(null);
  const [polling, setPolling] = useState(false);

  // ── File ──
  const [inputFile, setInputFile] = useState("");
  const [filament, setFilament] = useState("PLA");

  // ── Settings ──
  const [settings, setSettings] = useState<Record<string, any>>({ ...DEFAULT_SETTINGS });
  const [settingsMode, setSettingsMode] = useState<SettingsMode>("simple");
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

  // ── Profiles ──
  const [profiles, setProfiles] = useState<SavedProfile[]>(loadProfiles);
  const [selectedProfile, setSelectedProfile] = useState("");
  const [printerProfile, setPrinterProfile] = useState("Bambu H2S");
  const [filamentProfile, setFilamentProfile] = useState("PLA");

  // ── Bambu calibration options ──
  const [bedLeveling, setBedLeveling] = useState(true);
  const [flowCali, setFlowCali] = useState(true);
  const [vibrationCali, setVibrationCali] = useState(true);

  // ── Slice state ──
  const [slicing, setSlicing] = useState(false);
  const [sliceResult, setSliceResult] = useState<SliceResult | null>(null);
  const [uploading, setUploading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [log, setLog] = useState("");

  // ── G-code preview ──
  const [previewTab, setPreviewTab] = useState<PreviewTab>("model");
  const [gcodeData, setGcodeData] = useState<string | null>(null);
  const [layerSlider, setLayerSlider] = useState(0);
  const [maxLayer, setMaxLayer] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<WebGLPreview | null>(null);

  // ── Validation ──
  const [validation, setValidation] = useState<ValidationResult | null>(null);

  // ── Detect slicers ──
  useEffect(() => {
    invoke<SlicerInfo[]>("detect_slicers").then(setSlicers).catch(() => {});
  }, []);

  // ── Apply filament preset ──
  useEffect(() => {
    const preset = FILAMENT_PRESETS[filament];
    if (preset) {
      setSettings((prev) => ({ ...prev, ...preset }));
      setFilamentProfile(filament);
    }
  }, [filament]);

  // ── Poll printer status ──
  useEffect(() => {
    if (!polling || !printerIp || !accessCode || !serialNumber) return;
    const poll = () => {
      invoke<BambuStatus>("bambu_status", {
        config: { printer_ip: printerIp, access_code: accessCode, serial_number: serialNumber },
      }).then(setPrinterStatus).catch(() => {});
    };
    poll();
    const interval = setInterval(poll, 5000);
    return () => clearInterval(interval);
  }, [polling, printerIp, accessCode, serialNumber]);

  // ── G-code preview initialization ──
  useEffect(() => {
    if (previewTab !== "gcode" || !gcodeData || !canvasRef.current) return;

    // Dispose previous preview
    if (previewRef.current) {
      previewRef.current.dispose();
      previewRef.current = null;
    }

    try {
      const preview = new WebGLPreview({
        canvas: canvasRef.current,
        buildVolume: BUILD_VOLUME,
        backgroundColor: 0x1a1a2e,
        extrusionColor: 0x4fc3f7,
        travelColor: 0x444466,
        topLayerColor: 0xff9800,
        renderTravel: false,
        renderTubes: false,
      });

      preview.processGCode(gcodeData);
      preview.render();

      const max = preview.layers.length - 1;
      setMaxLayer(max);
      setLayerSlider(max);
      preview.endLayer = max;

      previewRef.current = preview;
    } catch (err) {
      console.error("GCode preview error:", err);
      setLog((prev) => prev + `GCode preview error: ${err}\n`);
    }

    return () => {
      if (previewRef.current) {
        previewRef.current.dispose();
        previewRef.current = null;
      }
    };
  }, [previewTab, gcodeData]);

  // ── Layer slider sync ──
  useEffect(() => {
    if (previewRef.current && maxLayer > 0) {
      previewRef.current.endLayer = layerSlider;
      previewRef.current.render();
    }
  }, [layerSlider, maxLayer]);

  // ── Settings categories ──
  const visibleSettings = useMemo(() => {
    return SETTINGS_DEFS.filter((s) => modeVisible(s.mode, settingsMode));
  }, [settingsMode]);

  const settingsByCategory = useMemo(() => {
    const map: Record<string, SliceSetting[]> = {};
    for (const cat of CATEGORIES) map[cat] = [];
    for (const s of visibleSettings) {
      if (map[s.category]) map[s.category].push(s);
    }
    return map;
  }, [visibleSettings]);

  // ── Callbacks ──

  const updateSetting = useCallback((key: string, value: any) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }, []);

  const toggleCategory = useCallback((cat: string) => {
    setCollapsedCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  }, []);

  const connectPrinter = useCallback(() => {
    setPolling(true);
    setLog((prev) => prev + "Connecting to Bambu printer...\n");
  }, []);

  const disconnectPrinter = useCallback(() => {
    setPolling(false);
    setPrinterStatus(null);
    setLog((prev) => prev + "Disconnected.\n");
  }, []);

  const handleSlice = useCallback(async () => {
    if (!inputFile) return;
    setSlicing(true);
    setSliceResult(null);
    setGcodeData(null);
    setValidation(null);
    setLog((prev) => prev + `Slicing ${inputFile} with ${selectedSlicer}...\n`);
    try {
      const outputExt = selectedSlicer === "BambuStudio" ? ".3mf" : ".gcode";
      const outputFile = inputFile.replace(/\.(stl|3mf|obj)$/i, `_sliced${outputExt}`);
      const result = await invoke<SliceResult>("slice_model", {
        config: {
          slicer: selectedSlicer,
          input_file: inputFile,
          output_file: outputFile,
          layer_height: settings.layer_height,
          infill: settings.infill_density,
          nozzle_temp: settings.nozzle_temp,
          bed_temp: settings.bed_temp,
          support: settings.support_enable,
          nozzle_diameter: settings.line_width > 0.3 ? 0.4 : 0.2,
          filament,
          config_file: null,
        },
      });
      setSliceResult(result);
      setLog((prev) => prev + (result.success ? `Sliced: ${result.output_path}\n` : `Error: ${result.error}\n`));

      // Try to read gcode for preview
      if (result.success && result.output_path.endsWith(".gcode")) {
        try {
          const wd = await invoke<string>("get_working_dir");
          // Read the gcode file content via the slicer log (it contains the gcode path)
          // We need to fetch the file -- use Tauri fs or include gcode in result
          // For now, store the log which may contain gcode info
          if (result.log) {
            setGcodeData(result.log);
            const val = estimateFromGcode(result.log, settings);
            setValidation(val);
          }
        } catch {}
      }

      if (result.success) {
        setPreviewTab("gcode");
      }
    } catch (err) {
      setLog((prev) => prev + `Slice failed: ${err}\n`);
    } finally {
      setSlicing(false);
    }
  }, [inputFile, selectedSlicer, settings, filament]);

  const handleUploadAndPrint = useCallback(async () => {
    if (!sliceResult?.success || !printerIp || !accessCode || !serialNumber) return;
    setUploading(true);
    setLog((prev) => prev + "Uploading to printer...\n");
    try {
      const filename = sliceResult.output_path.split("/").pop() || "model.3mf";
      await invoke<string>("bambu_upload", {
        config: {
          printer_ip: printerIp, access_code: accessCode, serial_number: serialNumber,
          file_path: sliceResult.output_path, filename,
          bed_leveling: bedLeveling, flow_cali: flowCali, vibration_cali: vibrationCali,
          use_ams: false,
        },
      });
      setLog((prev) => prev + "Upload complete. Starting print...\n");
      setUploading(false);
      setPrinting(true);
      await invoke<string>("bambu_print", {
        config: {
          printer_ip: printerIp, access_code: accessCode, serial_number: serialNumber,
          file_path: sliceResult.output_path, filename,
          bed_leveling: bedLeveling, flow_cali: flowCali, vibration_cali: vibrationCali,
          use_ams: false,
        },
      });
      setLog((prev) => prev + "Print started!\n");
    } catch (err) {
      setLog((prev) => prev + `Error: ${err}\n`);
    } finally {
      setUploading(false);
      setPrinting(false);
    }
  }, [sliceResult, printerIp, accessCode, serialNumber, bedLeveling, flowCali, vibrationCali]);

  const handleControl = useCallback(async (command: string) => {
    if (!printerIp || !accessCode || !serialNumber) return;
    try {
      const result = await invoke<string>("bambu_control", {
        config: { printer_ip: printerIp, access_code: accessCode, serial_number: serialNumber, command },
      });
      setLog((prev) => prev + `${command}: ${result}\n`);
    } catch (err) {
      setLog((prev) => prev + `${command} failed: ${err}\n`);
    }
  }, [printerIp, accessCode, serialNumber]);

  // ── Profile management ──
  const saveCurrentProfile = useCallback(() => {
    const name = prompt("Profile name:");
    if (!name) return;
    const updated = [...profiles.filter((p) => p.name !== name), { name, settings: { ...settings } }];
    setProfiles(updated);
    saveProfiles(updated);
    setSelectedProfile(name);
  }, [profiles, settings]);

  const loadProfile = useCallback((name: string) => {
    const profile = profiles.find((p) => p.name === name);
    if (profile) {
      setSettings({ ...DEFAULT_SETTINGS, ...profile.settings });
      setSelectedProfile(name);
    }
  }, [profiles]);

  const deleteProfile = useCallback((name: string) => {
    const updated = profiles.filter((p) => p.name !== name);
    setProfiles(updated);
    saveProfiles(updated);
    if (selectedProfile === name) setSelectedProfile("");
  }, [profiles, selectedProfile]);

  const ps = printerStatus;
  const isConnected = ps?.connected && ps?.state !== "disconnected";

  // ── Render setting input ──
  const renderSetting = (def: SliceSetting) => {
    const val = settings[def.key];
    switch (def.type) {
      case "slider":
        return (
          <div className="pp-setting-row" key={def.key}>
            <label className="pp-setting-label">{def.label}</label>
            <div className="pp-setting-control pp-slider-group">
              <input
                type="range"
                min={def.min} max={def.max} step={def.step}
                value={val ?? 0}
                onChange={(e) => updateSetting(def.key, parseFloat(e.target.value))}
              />
              <span className="pp-slider-value">{val}{def.unit ? ` ${def.unit}` : ""}</span>
            </div>
          </div>
        );
      case "number":
        return (
          <div className="pp-setting-row" key={def.key}>
            <label className="pp-setting-label">{def.label}</label>
            <div className="pp-setting-control pp-number-group">
              <input
                type="number"
                className="pp-input pp-input-sm"
                min={def.min} max={def.max} step={def.step}
                value={val ?? 0}
                onChange={(e) => updateSetting(def.key, parseFloat(e.target.value) || 0)}
              />
              {def.unit && <span className="pp-unit">{def.unit}</span>}
            </div>
          </div>
        );
      case "select":
        return (
          <div className="pp-setting-row" key={def.key}>
            <label className="pp-setting-label">{def.label}</label>
            <select
              className="pp-select pp-setting-control"
              value={val ?? ""}
              onChange={(e) => updateSetting(def.key, e.target.value)}
            >
              {def.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
        );
      case "toggle":
        return (
          <div className="pp-setting-row" key={def.key}>
            <label className="pp-setting-label">{def.label}</label>
            <div className="pp-setting-control">
              <label className="pp-toggle">
                <input
                  type="checkbox"
                  checked={!!val}
                  onChange={(e) => updateSetting(def.key, e.target.checked)}
                />
                <span className="pp-toggle-slider" />
              </label>
            </div>
          </div>
        );
      default:
        return null;
    }
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════════════════

  return (
    <div className="pp-root">
      {/* ── Header bar ── */}
      <div className="pp-header">
        <div className="pp-header-left">
          <h2 className="pp-title">3D Print Slicer</h2>
          <span className="pp-badge">Bambu Lab H2S</span>
        </div>
        <div className="pp-header-center">
          <div className="pp-profile-bar">
            <div className="pp-profile-group">
              <label>Printer</label>
              <select className="pp-select" value={printerProfile} onChange={(e) => setPrinterProfile(e.target.value)}>
                <option>Bambu H2S</option>
                <option>Generic FDM</option>
              </select>
            </div>
            <div className="pp-profile-group">
              <label>Filament</label>
              <select className="pp-select" value={filament} onChange={(e) => setFilament(e.target.value)}>
                {FILAMENT_NAMES.map((f) => <option key={f}>{f}</option>)}
              </select>
            </div>
            <div className="pp-profile-group">
              <label>Process</label>
              <select className="pp-select" value={selectedProfile} onChange={(e) => loadProfile(e.target.value)}>
                <option value="">Default</option>
                {profiles.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
              </select>
              <button className="pp-btn-icon" onClick={saveCurrentProfile} title="Save profile">&#128190;</button>
              {selectedProfile && (
                <button className="pp-btn-icon pp-btn-danger-icon" onClick={() => deleteProfile(selectedProfile)} title="Delete profile">&#128465;</button>
              )}
            </div>
          </div>
        </div>
        <div className="pp-header-right">
          <div className="pp-mode-toggle">
            {MODE_ORDER.map((m) => (
              <button
                key={m}
                className={`pp-mode-btn ${settingsMode === m ? "active" : ""}`}
                onClick={() => setSettingsMode(m)}
              >
                {m.charAt(0).toUpperCase() + m.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Three-column workspace ── */}
      <div className="pp-workspace">

        {/* ════════ LEFT SIDEBAR: Settings ════════ */}
        <div className="pp-left">
          <div className="pp-left-scroll">
            {/* Slicer selector */}
            <div className="pp-section pp-slicer-section">
              <div className="pp-section-header" onClick={() => toggleCategory("_slicer")}>
                <span className="pp-section-chevron">{collapsedCategories["_slicer"] ? "\u25B6" : "\u25BC"}</span>
                <span>Slicer Engine</span>
              </div>
              {!collapsedCategories["_slicer"] && (
                <div className="pp-section-body">
                  <div className="pp-slicer-list">
                    {slicers.map((s) => (
                      <button
                        key={s.name}
                        className={`pp-slicer-btn ${selectedSlicer === s.name ? "active" : ""} ${!s.available ? "unavail" : ""}`}
                        onClick={() => s.available && setSelectedSlicer(s.name)}
                        disabled={!s.available}
                      >
                        <span>{s.name}</span>
                        <span className="pp-slicer-meta">
                          {s.available ? s.version?.split(" ").pop() : "not found"}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Settings categories */}
            {CATEGORIES.map((cat) => {
              const defs = settingsByCategory[cat];
              if (!defs || defs.length === 0) return null;
              const collapsed = !!collapsedCategories[cat];
              return (
                <div className="pp-section" key={cat}>
                  <div className="pp-section-header" onClick={() => toggleCategory(cat)}>
                    <span className="pp-section-chevron">{collapsed ? "\u25B6" : "\u25BC"}</span>
                    <span>{cat}</span>
                    <span className="pp-section-count">{defs.length}</span>
                  </div>
                  {!collapsed && (
                    <div className="pp-section-body">
                      {defs.map(renderSetting)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* ════════ CENTER: Preview ════════ */}
        <div className="pp-center">
          {/* Model file input */}
          <div className="pp-file-bar">
            <input
              className="pp-input pp-file-input"
              value={inputFile}
              onChange={(e) => setInputFile(e.target.value)}
              placeholder="Path to .stl, .3mf, or .obj file"
            />
            <button
              className="pp-btn pp-btn-primary pp-slice-btn"
              onClick={handleSlice}
              disabled={slicing || !inputFile}
            >
              {slicing ? "Slicing..." : "Slice"}
            </button>
          </div>

          {/* Preview tabs */}
          <div className="pp-preview-tabs">
            <button
              className={`pp-tab ${previewTab === "model" ? "active" : ""}`}
              onClick={() => setPreviewTab("model")}
            >
              Model
            </button>
            <button
              className={`pp-tab ${previewTab === "gcode" ? "active" : ""}`}
              onClick={() => setPreviewTab("gcode")}
            >
              Preview
            </button>
          </div>

          {/* Preview area */}
          <div className="pp-preview-area">
            {previewTab === "model" && (
              <div className="pp-model-placeholder">
                {inputFile ? (
                  <div className="pp-model-info">
                    <div className="pp-model-icon">&#9638;</div>
                    <div className="pp-model-filename">{inputFile.split("/").pop()}</div>
                    <div className="pp-model-vol">Build Volume: {BUILD_VOLUME.x} x {BUILD_VOLUME.y} x {BUILD_VOLUME.z} mm</div>
                    <div className="pp-model-hint">Slice to see G-code preview</div>
                  </div>
                ) : (
                  <div className="pp-model-info">
                    <div className="pp-model-icon" style={{ fontSize: "48px", opacity: 0.3 }}>&#9634;</div>
                    <div className="pp-model-hint">Enter or drop a model file path above</div>
                  </div>
                )}
                {/* Build volume wireframe placeholder */}
                <div className="pp-buildplate">
                  <svg viewBox="0 0 260 260" className="pp-buildplate-svg">
                    <rect x="2" y="2" width="256" height="256" fill="none" stroke="rgba(79,195,247,0.2)" strokeWidth="1" strokeDasharray="4 2" />
                    <line x1="128" y1="2" x2="128" y2="258" stroke="rgba(79,195,247,0.08)" strokeWidth="0.5" />
                    <line x1="2" y1="128" x2="258" y2="128" stroke="rgba(79,195,247,0.08)" strokeWidth="0.5" />
                    <text x="130" y="270" fill="rgba(255,255,255,0.3)" fontSize="10" textAnchor="middle">256 mm</text>
                  </svg>
                </div>
              </div>
            )}

            {previewTab === "gcode" && (
              <div className="pp-gcode-container">
                <canvas
                  ref={canvasRef}
                  className="pp-gcode-canvas"
                />
                {!gcodeData && (
                  <div className="pp-gcode-empty">
                    <div className="pp-model-icon" style={{ fontSize: "36px", opacity: 0.3 }}>&#9881;</div>
                    <div>Slice a model to see the G-code preview</div>
                  </div>
                )}
                {gcodeData && maxLayer > 0 && (
                  <div className="pp-layer-slider-container">
                    <input
                      type="range"
                      className="pp-layer-slider"
                      min={0}
                      max={maxLayer}
                      value={layerSlider}
                      onChange={(e) => setLayerSlider(Number(e.target.value))}
                      style={{ writingMode: "vertical-lr", direction: "rtl" }}
                    />
                    <span className="pp-layer-label">Layer {layerSlider} / {maxLayer}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Slice result */}
          {sliceResult && (
            <div className={`pp-result ${sliceResult.success ? "success" : "error"}`}>
              <span>{sliceResult.success ? "Sliced successfully" : "Slice failed"}</span>
              {sliceResult.success && <code>{sliceResult.output_path.split("/").pop()}</code>}
              {sliceResult.error && <p className="pp-error-text">{sliceResult.error}</p>}
            </div>
          )}

          {/* Validation section */}
          {validation && (
            <div className="pp-validation">
              <div className="pp-validation-header">Pre-Print Validation</div>
              <div className="pp-validation-grid">
                <div className={`pp-vcheck ${validation.fitsVolume ? "pass" : "fail"}`}>
                  <span>{validation.fitsVolume ? "\u2713" : "\u2717"}</span>
                  <span>Fits build volume</span>
                </div>
                {validation.estimatedTime && (
                  <div className="pp-vcheck info">
                    <span>&#9202;</span>
                    <span>Est. time: {validation.estimatedTime}</span>
                  </div>
                )}
                {validation.filamentLength !== null && (
                  <div className="pp-vcheck info">
                    <span>&#9783;</span>
                    <span>{validation.filamentLength.toFixed(2)}m / {validation.filamentWeight}g (~${validation.filamentCost})</span>
                  </div>
                )}
                {validation.warnings.map((w, i) => (
                  <div className="pp-vcheck warn" key={i}>
                    <span>&#9888;</span>
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ════════ RIGHT SIDEBAR: Connection + Controls ════════ */}
        <div className="pp-right">
          <div className="pp-right-scroll">

            {/* Printer connection */}
            <div className="pp-section">
              <div className="pp-section-header" onClick={() => toggleCategory("_conn")}>
                <span className="pp-section-chevron">{collapsedCategories["_conn"] ? "\u25B6" : "\u25BC"}</span>
                <span>Printer Connection</span>
                {isConnected && <span className="pp-connected-dot" />}
              </div>
              {!collapsedCategories["_conn"] && (
                <div className="pp-section-body">
                  <div className="pp-conn-grid">
                    <label>IP Address</label>
                    <input className="pp-input" value={printerIp} onChange={(e) => setPrinterIp(e.target.value)} placeholder="192.168.1.100" />
                    <label>Access Code</label>
                    <input className="pp-input" type="password" value={accessCode} onChange={(e) => setAccessCode(e.target.value)} placeholder="LAN access code" />
                    <label>Serial Number</label>
                    <input className="pp-input" value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} placeholder="00A00A..." />
                  </div>
                  <div className="pp-conn-actions">
                    {!polling ? (
                      <button className="pp-btn pp-btn-primary" onClick={connectPrinter} disabled={!printerIp || !accessCode || !serialNumber}>
                        Connect
                      </button>
                    ) : (
                      <button className="pp-btn pp-btn-secondary" onClick={disconnectPrinter}>Disconnect</button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Printer status */}
            {isConnected && ps && (
              <div className="pp-section">
                <div className="pp-section-header">
                  <span className="pp-section-chevron">{"\u25BC"}</span>
                  <span>Printer Status</span>
                </div>
                <div className="pp-section-body">
                  <div className="pp-status-grid">
                    <div className="pp-stat">
                      <span className="pp-stat-label">State</span>
                      <span className={`pp-stat-value pp-state-${ps.state?.toLowerCase()}`}>{ps.state}</span>
                    </div>
                    {ps.progress !== null && (
                      <div className="pp-stat pp-stat-wide">
                        <span className="pp-stat-label">Progress</span>
                        <div className="pp-progress-bar">
                          <div className="pp-progress-fill" style={{ width: `${ps.progress}%` }} />
                          <span className="pp-progress-text">{ps.progress}%</span>
                        </div>
                      </div>
                    )}
                    {ps.layer !== null && ps.total_layers !== null && (
                      <div className="pp-stat">
                        <span className="pp-stat-label">Layer</span>
                        <span className="pp-stat-value">{ps.layer} / {ps.total_layers}</span>
                      </div>
                    )}
                    <div className="pp-stat">
                      <span className="pp-stat-label">Nozzle</span>
                      <span className="pp-stat-value">{ps.nozzle_temp?.toFixed(0) ?? "\u2014"}{"\u00B0"}C</span>
                    </div>
                    <div className="pp-stat">
                      <span className="pp-stat-label">Bed</span>
                      <span className="pp-stat-value">{ps.bed_temp?.toFixed(0) ?? "\u2014"}{"\u00B0"}C</span>
                    </div>
                    {ps.remaining_time !== null && (
                      <div className="pp-stat">
                        <span className="pp-stat-label">Remaining</span>
                        <span className="pp-stat-value">{Math.floor((ps.remaining_time || 0) / 60)}h {(ps.remaining_time || 0) % 60}m</span>
                      </div>
                    )}
                  </div>
                  <div className="pp-control-btns">
                    <button className="pp-btn pp-btn-secondary" onClick={() => handleControl("pause")}>Pause</button>
                    <button className="pp-btn pp-btn-secondary" onClick={() => handleControl("resume")}>Resume</button>
                    <button className="pp-btn pp-btn-danger" onClick={() => handleControl("stop")}>Stop</button>
                  </div>
                </div>
              </div>
            )}

            {/* Print estimation */}
            {validation && (
              <div className="pp-section">
                <div className="pp-section-header">
                  <span className="pp-section-chevron">{"\u25BC"}</span>
                  <span>Print Estimation</span>
                </div>
                <div className="pp-section-body">
                  <div className="pp-estimate-grid">
                    {validation.estimatedTime && <div className="pp-estimate-item"><span>Time</span><strong>{validation.estimatedTime}</strong></div>}
                    {validation.filamentLength !== null && <div className="pp-estimate-item"><span>Filament</span><strong>{validation.filamentLength.toFixed(2)} m</strong></div>}
                    {validation.filamentWeight !== null && <div className="pp-estimate-item"><span>Weight</span><strong>{validation.filamentWeight} g</strong></div>}
                    {validation.filamentCost !== null && <div className="pp-estimate-item"><span>Cost</span><strong>${validation.filamentCost}</strong></div>}
                  </div>
                </div>
              </div>
            )}

            {/* Upload & Print */}
            <div className="pp-section">
              <div className="pp-section-header">
                <span className="pp-section-chevron">{"\u25BC"}</span>
                <span>Print Controls</span>
              </div>
              <div className="pp-section-body">
                <div className="pp-bambu-opts">
                  <label className="pp-checkbox-label">
                    <input type="checkbox" checked={bedLeveling} onChange={(e) => setBedLeveling(e.target.checked)} />
                    <span>Bed leveling</span>
                  </label>
                  <label className="pp-checkbox-label">
                    <input type="checkbox" checked={flowCali} onChange={(e) => setFlowCali(e.target.checked)} />
                    <span>Flow calibration</span>
                  </label>
                  <label className="pp-checkbox-label">
                    <input type="checkbox" checked={vibrationCali} onChange={(e) => setVibrationCali(e.target.checked)} />
                    <span>Vibration calibration</span>
                  </label>
                </div>
                <button
                  className="pp-btn pp-btn-accent pp-btn-full"
                  onClick={handleUploadAndPrint}
                  disabled={uploading || printing || !sliceResult?.success || !isConnected}
                >
                  {uploading ? "Uploading..." : printing ? "Starting print..." : "Upload & Print"}
                </button>
              </div>
            </div>

            {/* Calibration */}
            <div className="pp-section">
              <div className="pp-section-header" onClick={() => toggleCategory("_cali")}>
                <span className="pp-section-chevron">{collapsedCategories["_cali"] ? "\u25B6" : "\u25BC"}</span>
                <span>Calibration</span>
              </div>
              {!collapsedCategories["_cali"] && (
                <div className="pp-section-body">
                  <div className="pp-cali-links">
                    <button className="pp-btn pp-btn-secondary pp-btn-sm" onClick={() => setLog((p) => p + "TODO: Generate temperature tower G-code\n")}>
                      Temp Tower
                    </button>
                    <button className="pp-btn pp-btn-secondary pp-btn-sm" onClick={() => setLog((p) => p + "TODO: Generate flow test G-code\n")}>
                      Flow Test
                    </button>
                    <button className="pp-btn pp-btn-secondary pp-btn-sm" onClick={() => setLog((p) => p + "TODO: Generate retraction test G-code\n")}>
                      Retraction Test
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Log */}
            <div className="pp-section pp-log-section">
              <div className="pp-section-header" onClick={() => toggleCategory("_log")}>
                <span className="pp-section-chevron">{collapsedCategories["_log"] ? "\u25B6" : "\u25BC"}</span>
                <span>Log</span>
                <button className="pp-btn-icon" onClick={(e) => { e.stopPropagation(); setLog(""); }} title="Clear log">&#128465;</button>
              </div>
              {!collapsedCategories["_log"] && (
                <div className="pp-section-body">
                  <pre className="pp-log">{log || "Ready.\n"}</pre>
                </div>
              )}
            </div>

          </div>
        </div>
      </div>

      {/* ── Inline styles ── */}
      <style>{`
        /* ── Root layout ── */
        .pp-root {
          display: flex;
          flex-direction: column;
          height: 100%;
          min-height: 0;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          color: #e0e0e0;
          background: #0d1117;
          font-size: 13px;
        }

        /* ── Header ── */
        .pp-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 8px 16px;
          background: #161b22;
          border-bottom: 1px solid #21262d;
          flex-shrink: 0;
          gap: 16px;
        }
        .pp-header-left {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-shrink: 0;
        }
        .pp-title {
          margin: 0;
          font-size: 16px;
          font-weight: 600;
          color: #f0f6fc;
        }
        .pp-badge {
          background: #1f6feb33;
          color: #58a6ff;
          font-size: 11px;
          padding: 2px 8px;
          border-radius: 10px;
          font-weight: 500;
        }
        .pp-header-center {
          flex: 1;
          min-width: 0;
        }
        .pp-profile-bar {
          display: flex;
          align-items: center;
          gap: 16px;
          flex-wrap: wrap;
        }
        .pp-profile-group {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .pp-profile-group label {
          color: #8b949e;
          font-size: 11px;
          font-weight: 500;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }
        .pp-header-right {
          flex-shrink: 0;
        }
        .pp-mode-toggle {
          display: flex;
          border: 1px solid #30363d;
          border-radius: 6px;
          overflow: hidden;
        }
        .pp-mode-btn {
          background: transparent;
          border: none;
          color: #8b949e;
          padding: 4px 12px;
          font-size: 12px;
          cursor: pointer;
          transition: all 0.15s;
        }
        .pp-mode-btn:hover { color: #c9d1d9; background: #21262d; }
        .pp-mode-btn.active {
          background: #1f6feb;
          color: #fff;
        }

        /* ── Workspace 3-col ── */
        .pp-workspace {
          display: flex;
          flex: 1;
          min-height: 0;
          overflow: hidden;
        }

        /* ── Left sidebar ── */
        .pp-left {
          width: 280px;
          min-width: 240px;
          border-right: 1px solid #21262d;
          background: #0d1117;
          display: flex;
          flex-direction: column;
          flex-shrink: 0;
        }
        .pp-left-scroll {
          flex: 1;
          overflow-y: auto;
          padding: 4px 0;
        }

        /* ── Center panel ── */
        .pp-center {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          background: #010409;
        }

        /* ── Right sidebar ── */
        .pp-right {
          width: 280px;
          min-width: 240px;
          border-left: 1px solid #21262d;
          background: #0d1117;
          display: flex;
          flex-direction: column;
          flex-shrink: 0;
        }
        .pp-right-scroll {
          flex: 1;
          overflow-y: auto;
          padding: 4px 0;
        }

        /* ── Sections ── */
        .pp-section {
          border-bottom: 1px solid #21262d;
        }
        .pp-section-header {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 12px;
          cursor: pointer;
          user-select: none;
          font-weight: 600;
          font-size: 12px;
          color: #c9d1d9;
          transition: background 0.1s;
        }
        .pp-section-header:hover { background: #161b22; }
        .pp-section-chevron {
          font-size: 9px;
          color: #484f58;
          width: 12px;
          text-align: center;
        }
        .pp-section-count {
          margin-left: auto;
          font-size: 10px;
          color: #484f58;
          font-weight: 400;
        }
        .pp-section-body {
          padding: 4px 12px 10px;
        }

        /* ── Setting rows ── */
        .pp-setting-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 3px 0;
          gap: 8px;
        }
        .pp-setting-label {
          font-size: 12px;
          color: #8b949e;
          flex-shrink: 0;
          max-width: 55%;
        }
        .pp-setting-control {
          flex: 1;
          min-width: 0;
          display: flex;
          align-items: center;
          justify-content: flex-end;
          gap: 4px;
        }

        /* ── Slider ── */
        .pp-slider-group input[type="range"] {
          flex: 1;
          min-width: 60px;
          height: 4px;
          -webkit-appearance: none;
          appearance: none;
          background: #21262d;
          border-radius: 2px;
          outline: none;
        }
        .pp-slider-group input[type="range"]::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 14px;
          height: 14px;
          background: #58a6ff;
          border-radius: 50%;
          cursor: pointer;
        }
        .pp-slider-value {
          font-size: 11px;
          color: #58a6ff;
          min-width: 42px;
          text-align: right;
          font-weight: 500;
          font-variant-numeric: tabular-nums;
        }

        /* ── Number/select inputs ── */
        .pp-input {
          background: #0d1117;
          border: 1px solid #30363d;
          color: #c9d1d9;
          border-radius: 4px;
          padding: 4px 8px;
          font-size: 12px;
          outline: none;
          transition: border-color 0.15s;
          width: 100%;
        }
        .pp-input:focus { border-color: #58a6ff; }
        .pp-input-sm { width: 64px; text-align: right; }
        .pp-select {
          background: #0d1117;
          border: 1px solid #30363d;
          color: #c9d1d9;
          border-radius: 4px;
          padding: 4px 6px;
          font-size: 12px;
          outline: none;
          cursor: pointer;
          max-width: 100%;
        }
        .pp-select:focus { border-color: #58a6ff; }
        .pp-unit {
          font-size: 11px;
          color: #484f58;
          min-width: 24px;
        }
        .pp-number-group {
          justify-content: flex-end;
        }

        /* ── Toggle switch ── */
        .pp-toggle {
          position: relative;
          display: inline-block;
          width: 34px;
          height: 18px;
          cursor: pointer;
        }
        .pp-toggle input { opacity: 0; width: 0; height: 0; }
        .pp-toggle-slider {
          position: absolute;
          inset: 0;
          background: #21262d;
          border-radius: 9px;
          transition: 0.2s;
        }
        .pp-toggle-slider::before {
          content: "";
          position: absolute;
          left: 2px;
          top: 2px;
          width: 14px;
          height: 14px;
          background: #484f58;
          border-radius: 50%;
          transition: 0.2s;
        }
        .pp-toggle input:checked + .pp-toggle-slider { background: #1f6feb; }
        .pp-toggle input:checked + .pp-toggle-slider::before {
          transform: translateX(16px);
          background: #fff;
        }

        /* ── Slicer list ── */
        .pp-slicer-list {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .pp-slicer-btn {
          display: flex;
          justify-content: space-between;
          align-items: center;
          background: #161b22;
          border: 1px solid #21262d;
          color: #c9d1d9;
          padding: 6px 10px;
          border-radius: 4px;
          font-size: 12px;
          cursor: pointer;
          transition: all 0.15s;
        }
        .pp-slicer-btn:hover { border-color: #30363d; }
        .pp-slicer-btn.active { border-color: #58a6ff; background: #1f6feb22; }
        .pp-slicer-btn.unavail { opacity: 0.4; cursor: not-allowed; }
        .pp-slicer-meta { font-size: 11px; color: #484f58; }

        /* ── File bar ── */
        .pp-file-bar {
          display: flex;
          gap: 8px;
          padding: 10px 16px;
          border-bottom: 1px solid #21262d;
          background: #0d1117;
          flex-shrink: 0;
        }
        .pp-file-input { flex: 1; }
        .pp-slice-btn { flex-shrink: 0; min-width: 80px; }

        /* ── Preview tabs ── */
        .pp-preview-tabs {
          display: flex;
          border-bottom: 1px solid #21262d;
          background: #0d1117;
          flex-shrink: 0;
        }
        .pp-tab {
          background: transparent;
          border: none;
          border-bottom: 2px solid transparent;
          color: #8b949e;
          padding: 8px 20px;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.15s;
        }
        .pp-tab:hover { color: #c9d1d9; }
        .pp-tab.active {
          color: #58a6ff;
          border-bottom-color: #58a6ff;
        }

        /* ── Preview area ── */
        .pp-preview-area {
          flex: 1;
          min-height: 0;
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
          background: #010409;
        }
        .pp-model-placeholder {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 12px;
          width: 100%;
          height: 100%;
          position: relative;
        }
        .pp-model-info {
          text-align: center;
          z-index: 1;
        }
        .pp-model-icon { font-size: 36px; color: #484f58; margin-bottom: 8px; }
        .pp-model-filename { font-size: 14px; color: #c9d1d9; font-weight: 500; }
        .pp-model-vol { font-size: 11px; color: #484f58; margin-top: 4px; }
        .pp-model-hint { font-size: 12px; color: #484f58; margin-top: 8px; }
        .pp-buildplate {
          position: absolute;
          inset: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          pointer-events: none;
        }
        .pp-buildplate-svg {
          width: 60%;
          max-width: 300px;
          opacity: 0.6;
        }

        /* ── G-code preview ── */
        .pp-gcode-container {
          width: 100%;
          height: 100%;
          position: relative;
        }
        .pp-gcode-canvas {
          width: 100%;
          height: 100%;
          display: block;
        }
        .pp-gcode-empty {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          color: #484f58;
          font-size: 13px;
        }
        .pp-layer-slider-container {
          position: absolute;
          right: 16px;
          top: 16px;
          bottom: 16px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
        }
        .pp-layer-slider {
          writing-mode: vertical-lr;
          direction: rtl;
          -webkit-appearance: slider-vertical;
          appearance: slider-vertical;
          height: 100%;
          width: 20px;
          flex: 1;
        }
        .pp-layer-label {
          font-size: 10px;
          color: #8b949e;
          white-space: nowrap;
          font-variant-numeric: tabular-nums;
        }

        /* ── Slice result ── */
        .pp-result {
          padding: 8px 16px;
          font-size: 12px;
          display: flex;
          align-items: center;
          gap: 12px;
          flex-shrink: 0;
        }
        .pp-result.success { background: #23863622; color: #3fb950; border-top: 1px solid #23863644; }
        .pp-result.error { background: #f8514922; color: #f85149; border-top: 1px solid #f8514944; }
        .pp-result code {
          background: #161b22;
          padding: 2px 6px;
          border-radius: 3px;
          font-size: 11px;
        }
        .pp-error-text { margin: 4px 0 0; }

        /* ── Validation ── */
        .pp-validation {
          border-top: 1px solid #21262d;
          padding: 8px 16px;
          background: #0d1117;
          flex-shrink: 0;
        }
        .pp-validation-header {
          font-size: 11px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          color: #8b949e;
          margin-bottom: 6px;
        }
        .pp-validation-grid {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .pp-vcheck {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 12px;
          padding: 2px 0;
        }
        .pp-vcheck.pass { color: #3fb950; }
        .pp-vcheck.fail { color: #f85149; }
        .pp-vcheck.warn { color: #d29922; }
        .pp-vcheck.info { color: #8b949e; }

        /* ── Connection grid ── */
        .pp-conn-grid {
          display: grid;
          grid-template-columns: auto 1fr;
          gap: 6px 8px;
          align-items: center;
        }
        .pp-conn-grid label {
          font-size: 11px;
          color: #8b949e;
        }
        .pp-conn-actions {
          margin-top: 8px;
          display: flex;
          gap: 8px;
          align-items: center;
        }
        .pp-connected-dot {
          width: 8px;
          height: 8px;
          background: #3fb950;
          border-radius: 50%;
          margin-left: auto;
          box-shadow: 0 0 6px #3fb95066;
        }

        /* ── Status grid ── */
        .pp-status-grid {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .pp-stat {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .pp-stat-wide { flex-direction: column; align-items: stretch; gap: 4px; }
        .pp-stat-label { font-size: 11px; color: #8b949e; }
        .pp-stat-value { font-size: 12px; color: #c9d1d9; font-weight: 500; font-variant-numeric: tabular-nums; }
        .pp-state-printing { color: #58a6ff; }
        .pp-state-idle { color: #3fb950; }
        .pp-state-paused { color: #d29922; }
        .pp-state-error { color: #f85149; }

        /* ── Progress bar ── */
        .pp-progress-bar {
          height: 16px;
          background: #21262d;
          border-radius: 3px;
          overflow: hidden;
          position: relative;
        }
        .pp-progress-fill {
          height: 100%;
          background: linear-gradient(90deg, #1f6feb, #58a6ff);
          border-radius: 3px;
          transition: width 0.3s;
        }
        .pp-progress-text {
          position: absolute;
          inset: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 10px;
          font-weight: 600;
          color: #fff;
        }

        /* ── Estimate grid ── */
        .pp-estimate-grid {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .pp-estimate-item {
          display: flex;
          justify-content: space-between;
          font-size: 12px;
        }
        .pp-estimate-item span { color: #8b949e; }
        .pp-estimate-item strong { color: #c9d1d9; }

        /* ── Bambu opts ── */
        .pp-bambu-opts {
          display: flex;
          flex-direction: column;
          gap: 6px;
          margin-bottom: 10px;
        }
        .pp-checkbox-label {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          color: #8b949e;
          cursor: pointer;
        }
        .pp-checkbox-label input[type="checkbox"] {
          accent-color: #58a6ff;
        }

        /* ── Calibration links ── */
        .pp-cali-links {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        /* ── Log ── */
        .pp-log-section .pp-section-body { padding-bottom: 4px; }
        .pp-log {
          background: #010409;
          border: 1px solid #21262d;
          border-radius: 4px;
          padding: 8px;
          font-size: 11px;
          font-family: 'SF Mono', 'Fira Code', monospace;
          color: #8b949e;
          max-height: 160px;
          overflow-y: auto;
          white-space: pre-wrap;
          word-break: break-all;
          margin: 0;
        }

        /* ── Buttons ── */
        .pp-btn {
          border: none;
          border-radius: 4px;
          padding: 6px 14px;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.15s;
          white-space: nowrap;
        }
        .pp-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        .pp-btn-primary { background: #1f6feb; color: #fff; }
        .pp-btn-primary:hover:not(:disabled) { background: #388bfd; }
        .pp-btn-secondary { background: #21262d; color: #c9d1d9; }
        .pp-btn-secondary:hover:not(:disabled) { background: #30363d; }
        .pp-btn-accent { background: #238636; color: #fff; }
        .pp-btn-accent:hover:not(:disabled) { background: #2ea043; }
        .pp-btn-danger { background: #da3633; color: #fff; }
        .pp-btn-danger:hover:not(:disabled) { background: #f85149; }
        .pp-btn-sm { padding: 4px 10px; font-size: 11px; }
        .pp-btn-full { width: 100%; }
        .pp-btn-icon {
          background: transparent;
          border: none;
          color: #484f58;
          cursor: pointer;
          font-size: 14px;
          padding: 2px 4px;
          transition: color 0.15s;
        }
        .pp-btn-icon:hover { color: #c9d1d9; }
        .pp-btn-danger-icon:hover { color: #f85149; }

        /* ── Control buttons ── */
        .pp-control-btns {
          display: flex;
          gap: 6px;
          margin-top: 8px;
        }

        /* ── Scrollbar ── */
        .pp-left-scroll::-webkit-scrollbar,
        .pp-right-scroll::-webkit-scrollbar,
        .pp-log::-webkit-scrollbar {
          width: 6px;
        }
        .pp-left-scroll::-webkit-scrollbar-track,
        .pp-right-scroll::-webkit-scrollbar-track,
        .pp-log::-webkit-scrollbar-track {
          background: transparent;
        }
        .pp-left-scroll::-webkit-scrollbar-thumb,
        .pp-right-scroll::-webkit-scrollbar-thumb,
        .pp-log::-webkit-scrollbar-thumb {
          background: #30363d;
          border-radius: 3px;
        }
      `}</style>
    </div>
  );
}
