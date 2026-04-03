import { useEffect, useState, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// ── Types ──
interface PinDef { label: string; functions: string[]; pin_type: string; }
interface BoardInfo {
  id: string; name: string; mcu: string; voltage: string;
  digital_pins: number; analog_pins: number; flash_tool: string;
  pins_left: PinDef[]; pins_right: PinDef[];
  board_type?: string; fpga_family?: string; fpga_device?: string;
  fpga_package?: string; lut_count?: number; block_ram_kb?: number; io_pins?: number;
}
interface ModulePin { label: string; pin_type: string; description: string; }
interface ModuleInfo {
  id: string; name: string; category: string; voltage: string;
  description: string; pins: ModulePin[];
}

interface PlacedBoard {
  instanceId: string;
  board: BoardInfo;
  x: number;
  y: number;
}

interface PlacedModule {
  instanceId: string;
  module: ModuleInfo;
  x: number;
  y: number;
}

// Wire connects a module pin to a board pin
interface Wire {
  boardInstanceId: string;
  boardPin: string;
  moduleInstanceId: string;
  modulePin: string;
  color: string;
}

// Board-to-board wire connects a pin on one board to a pin on another
interface BoardWire {
  fromBoardId: string;
  fromPin: string;
  toBoardId: string;
  toPin: string;
  color: string;
}

interface ProjectSpec {
  board: string | null;
  modules: { type: string; name?: string; connections: Record<string, string> }[];
}
interface DetectedBoard { board: BoardInfo | null; port: string; vid: number; pid: number; }

const WIRE_COLORS: Record<string, string> = {
  power: "#e53935", gnd: "#616161", digital: "#42a5f5", analog: "#66bb6a",
  i2c: "#ab47bc", spi: "#26c6da", tx: "#ffa726", rx: "#ffee58",
  fpga_io: "#e67e22", fpga_clk: "#e74c3c", fpga_diff: "#9b59b6", jtag: "#1abc9c",
};
const PIN_COLORS: Record<string, string> = {
  power: "#e53935", gnd: "#424242", digital: "#1e88e5", analog: "#43a047",
  tx: "#fb8c00", rx: "#fdd835", i2c: "#8e24aa", spi: "#00acc1",
  fpga_io: "#e67e22", fpga_clk: "#e74c3c", fpga_diff: "#9b59b6", jtag: "#1abc9c",
};

const PIN_SPACING = 28;
const BOARD_WIDTH = 180;
const MODULE_WIDTH = 120;
const BUILD_AREA = { x: 0, y: 0, width: 2000, height: 1600 };
const BUILD_PADDING = 20;

let instanceCounter = 0;

type WiringMode =
  | { source: "module"; moduleInstanceId: string; modulePin: string; pinType: string }
  | { source: "board"; boardInstanceId: string; boardPin: string; pinType: string };

export default function CircuitPanel() {
  const [allBoards, setAllBoards] = useState<BoardInfo[]>([]);
  const [allModules, setAllModules] = useState<ModuleInfo[]>([]);
  const [placedBoards, setPlacedBoards] = useState<PlacedBoard[]>([]);
  const [placedModules, setPlacedModules] = useState<PlacedModule[]>([]);
  const [wires, setWires] = useState<Wire[]>([]);
  const [boardWires, setBoardWires] = useState<BoardWire[]>([]);
  const [showAddModule, setShowAddModule] = useState(false);
  const [showAddBoard, setShowAddBoard] = useState(false);
  const [moduleSearch, setModuleSearch] = useState("");
  const [boardSearch, setBoardSearch] = useState("");
  const [wiringMode, setWiringMode] = useState<WiringMode | null>(null);
  const [showSpecDropdown, setShowSpecDropdown] = useState(false);
  const [recentSpecs, setRecentSpecs] = useState<{ name: string; path: string }[]>([]);
  const [hoveredWire, setHoveredWire] = useState<string | null>(null); // "w-idx" or "bw-idx"
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const [dragging, setDragging] = useState<{
    type: "board" | "module"; instanceId: string;
    startX: number; startY: number; origX: number; origY: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const allBoardsRef = useRef<BoardInfo[]>([]);
  const allModulesRef = useRef<ModuleInfo[]>([]);

  // ── Helpers ──
  const clampPos = useCallback((x: number, y: number, w: number, h: number) => ({
    x: Math.max(BUILD_PADDING, Math.min(BUILD_AREA.width - w - BUILD_PADDING, x)),
    y: Math.max(BUILD_PADDING, Math.min(BUILD_AREA.height - h - BUILD_PADDING, y)),
  }), []);

  const getBoardHeight = (b: BoardInfo) => Math.max(b.pins_left.length, b.pins_right.length) * PIN_SPACING + 60;

  // ── applySpec ──
  const applySpec = useCallback(
    (spec: ProjectSpec, boards: BoardInfo[], modules: ModuleInfo[], det?: BoardInfo | null) => {
      // Resolve board — only use what the spec explicitly names
      let primaryBoard: BoardInfo | null = null;
      if (spec.board) {
        primaryBoard = boards.find((b) => b.id === spec.board) || null;
      }
      // Fall back to detected board only if spec has a board field that didn't match
      if (!primaryBoard && spec.board && det) {
        primaryBoard = det;
      }
      // If spec has no board field at all and no modules, skip
      if (!primaryBoard && (!spec.modules || spec.modules.length === 0)) return;
      // If we still have no board but have modules, use the first board as last resort
      if (!primaryBoard && spec.modules && spec.modules.length > 0) {
        primaryBoard = det || boards[0];
      }
      if (!primaryBoard) return;

      // Ensure primary board is placed
      const boardX = BUILD_AREA.width / 2 - BOARD_WIDTH / 2;
      const boardY = BUILD_AREA.height / 2 - 250;
      setPlacedBoards((prev) => {
        if (prev.length === 0) {
          return [{ instanceId: `board-${++instanceCounter}`, board: primaryBoard, x: boardX, y: boardY }];
        }
        // Update first board's type
        return [{ ...prev[0], board: primaryBoard }, ...prev.slice(1)];
      });

      const newModules: PlacedModule[] = [];
      const newWires: Wire[] = [];
      let leftCount = 0, rightCount = 0;
      for (const sm of spec.modules) {
        const md = modules.find((m) => m.id === sm.type);
        if (!md) continue;
        const iid = `auto-${++instanceCounter}`;
        const goRight = rightCount <= leftCount;
        const x = goRight ? boardX + BOARD_WIDTH + 220 : boardX - MODULE_WIDTH - 220;
        const y = boardY + (goRight ? rightCount : leftCount) * 160;
        if (goRight) rightCount++; else leftCount++;
        newModules.push({ instanceId: iid, module: md, x, y });
        for (const [mp, bp] of Object.entries(sm.connections)) {
          const pd = md.pins.find((p) => p.label === mp);
          newWires.push({
            boardInstanceId: "", // filled below
            boardPin: bp, moduleInstanceId: iid, modulePin: mp,
            color: WIRE_COLORS[pd?.pin_type || "digital"] || WIRE_COLORS.digital,
          });
        }
      }
      setPlacedModules(newModules);
      // Fill boardInstanceId from first placed board
      setPlacedBoards((prev) => {
        const bid = prev[0]?.instanceId || "";
        setWires(newWires.map((w) => ({ ...w, boardInstanceId: bid })));
        return prev;
      });
    }, []);

  // ── Init (start empty — AI chat / spec loads will populate) ──
  useEffect(() => {
    Promise.all([
      invoke<BoardInfo[]>("list_all_boards"),
      invoke<ModuleInfo[]>("list_modules"),
      invoke<DetectedBoard[]>("detect_board"),
      invoke<string>("get_working_dir"),
    ]).then(([boards, modules, detected, workDir]) => {
      setAllBoards(boards);
      setAllModules(modules);
      allBoardsRef.current = boards;
      allModulesRef.current = modules;
      // Start with empty canvas — AI chat responses will populate via events
      scanRecentSpecs(workDir);
    });
  }, [applySpec]);

  // ── Auto-reload spec (only when AI finishes a turn) ──
  useEffect(() => {
    let lastSpecHash = "";
    let lastSpecMtime = 0;
    const tryReloadSpec = async () => {
      try {
        const workDir = await invoke<string>("get_working_dir");
        const spec = await invoke<ProjectSpec | null>("read_project_spec", { directory: workDir });
        if (!spec || !spec.modules || spec.modules.length === 0) return;

        // Only apply if the spec content actually changed
        const hash = JSON.stringify(spec);
        if (hash === lastSpecHash) return;
        lastSpecHash = hash;

        // Validate the spec has a real board and real modules before applying
        const boards = allBoardsRef.current;
        const modules = allModulesRef.current;
        if (boards.length === 0 || modules.length === 0) return;

        // Check that the spec references known board/module IDs
        const boardValid = !spec.board || boards.some((b) => b.id === spec.board);
        const modulesValid = spec.modules.some((m) => modules.some((mod) => mod.id === m.type));
        if (!boardValid && !modulesValid) return;

        applySpec(spec, boards, modules);
      } catch {}
    };
    const unlisteners = [
      // chat:spec-updated carries the spec payload directly from the backend — apply
      // it immediately without going through tryReloadSpec's hash/file-IO path.
      listen<ProjectSpec>("chat:spec-updated", (event) => {
        const spec = event.payload;
        const boards = allBoardsRef.current;
        const modules = allModulesRef.current;
        if (!spec || boards.length === 0 || modules.length === 0) return;
        if (!spec.board && (!spec.modules || spec.modules.length === 0)) return;
        applySpec(spec, boards, modules);
      }),
      // Keep these as fallback (e.g. spec written by Claude tools but no text extraction)
      listen("chat:tool-result", () => { setTimeout(tryReloadSpec, 500); }),
      listen("chat:turn-done", () => { setTimeout(tryReloadSpec, 800); }),
    ];
    return () => { unlisteners.forEach((p) => p.then((fn) => fn())); };
  }, [applySpec]);

  // ── Add board ──
  const addBoard = useCallback((boardInfo: BoardInfo) => {
    const bh = getBoardHeight(boardInfo);
    const x = placedBoards.length > 0
      ? placedBoards[placedBoards.length - 1].x + BOARD_WIDTH + 300
      : BUILD_AREA.width / 2 - BOARD_WIDTH / 2;
    const y = BUILD_AREA.height / 2 - bh / 2;
    const clamped = clampPos(x, y, BOARD_WIDTH, bh);
    setPlacedBoards((prev) => [...prev, {
      instanceId: `board-${++instanceCounter}`, board: boardInfo,
      x: clamped.x, y: clamped.y,
    }]);
    setShowAddBoard(false);
    setBoardSearch("");
  }, [placedBoards, clampPos]);

  const removeBoard = useCallback((iid: string) => {
    setPlacedBoards((prev) => prev.filter((b) => b.instanceId !== iid));
    setWires((prev) => prev.filter((w) => w.boardInstanceId !== iid));
    setBoardWires((prev) => prev.filter((w) => w.fromBoardId !== iid && w.toBoardId !== iid));
  }, []);

  // ── Add module ──
  const addModule = useCallback((mod: ModuleInfo) => {
    const primary = placedBoards[0];
    if (!primary) return;
    const rightCount = placedModules.filter((m) => m.x > primary.x).length;
    const leftCount = placedModules.length - rightCount;
    const goRight = rightCount <= leftCount;
    const rawX = goRight ? primary.x + BOARD_WIDTH + 220 : primary.x - MODULE_WIDTH - 220;
    const rawY = primary.y + (goRight ? rightCount : leftCount) * 160;
    const modH = 24 + mod.pins.length * 22 + 8;
    const clamped = clampPos(rawX, rawY, MODULE_WIDTH, modH);
    setPlacedModules((prev) => [...prev, {
      instanceId: `mod-${++instanceCounter}`, module: mod, x: clamped.x, y: clamped.y,
    }]);
    setShowAddModule(false);
    setModuleSearch("");
  }, [placedModules, placedBoards, clampPos]);

  const removeModule = useCallback((id: string) => {
    setPlacedModules((prev) => prev.filter((m) => m.instanceId !== id));
    setWires((prev) => prev.filter((w) => w.moduleInstanceId !== id));
  }, []);

  // ── Wiring ──
  const startModuleWiring = useCallback((mid: string, mp: string, pt: string) => {
    setWiringMode({ source: "module", moduleInstanceId: mid, modulePin: mp, pinType: pt });
  }, []);

  const startBoardWiring = useCallback((bid: string, bp: string, pt: string) => {
    setWiringMode({ source: "board", boardInstanceId: bid, boardPin: bp, pinType: pt });
  }, []);

  const handleBoardPinClick = useCallback((boardInstanceId: string, pinLabel: string, pinType: string) => {
    if (!wiringMode) {
      // Start board-to-board wiring from this pin
      startBoardWiring(boardInstanceId, pinLabel, pinType);
      return;
    }
    if (wiringMode.source === "module") {
      // Connect module → board
      setWires((prev) => {
        const filtered = prev.filter((w) =>
          !(w.moduleInstanceId === wiringMode.moduleInstanceId && w.modulePin === wiringMode.modulePin));
        return [...filtered, {
          boardInstanceId, boardPin: pinLabel,
          moduleInstanceId: wiringMode.moduleInstanceId,
          modulePin: wiringMode.modulePin,
          color: WIRE_COLORS[wiringMode.pinType] || WIRE_COLORS.digital,
        }];
      });
      setWiringMode(null);
    } else if (wiringMode.source === "board") {
      // Board → board wire (must be different boards)
      if (wiringMode.boardInstanceId === boardInstanceId) {
        setWiringMode(null); // same board, cancel
        return;
      }
      setBoardWires((prev) => [...prev, {
        fromBoardId: wiringMode.boardInstanceId,
        fromPin: wiringMode.boardPin,
        toBoardId: boardInstanceId,
        toPin: pinLabel,
        color: WIRE_COLORS[wiringMode.pinType] || WIRE_COLORS.digital,
      }]);
      setWiringMode(null);
    }
  }, [wiringMode, startBoardWiring]);

  const removeWire = useCallback((idx: number) => {
    setWires((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  const removeBoardWire = useCallback((idx: number) => {
    setBoardWires((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  // ── Auto-wire (uses first board) ──
  const autoWire = useCallback(() => {
    const primary = placedBoards[0];
    if (!primary || placedModules.length === 0) return;
    const board = primary.board;
    const allBoardPins = [
      ...board.pins_left.map((p) => ({ ...p, side: "left" as const })),
      ...board.pins_right.map((p) => ({ ...p, side: "right" as const })),
    ];
    const occupied = new Map<string, boolean>();
    for (const bp of allBoardPins) occupied.set(bp.label, false);
    const isSharedPin = (label: string, pinType: string) => {
      if (pinType === "gnd" || pinType === "power" || pinType === "i2c") return true;
      if (pinType === "spi") {
        const u = label.toUpperCase();
        return !(u.includes("CS") || u.includes("SS") || u.includes("NSS"));
      }
      return false;
    };
    const claim = (label: string) => {
      const bp = allBoardPins.find((p) => p.label === label);
      if (bp && !isSharedPin(bp.label, bp.pin_type)) occupied.set(label, true);
    };
    const isAvailable = (label: string) => !occupied.get(label);
    const findBoardPin = (match: (p: PinDef) => boolean) => {
      for (const bp of allBoardPins) { if (isAvailable(bp.label) && match(bp)) return bp; } return null;
    };
    const findGnd = () => allBoardPins.find((p) => p.pin_type === "gnd")?.label || null;
    const findPower = (mv: string) => {
      if (mv.includes("3.3") || mv === "3.3V") {
        const p = allBoardPins.find((p) => p.pin_type === "power" && (p.label === "3V3" || p.label.includes("3V3")));
        if (p) return p.label;
      }
      if (mv.includes("5")) {
        const p = allBoardPins.find((p) => p.pin_type === "power" && (p.label === "5V" || p.label === "VIN" || p.label === "VBUS"));
        if (p) return p.label;
      }
      return allBoardPins.find((p) => p.pin_type === "power")?.label || null;
    };
    const findI2C = (role: string) =>
      allBoardPins.find((p) => p.pin_type === "i2c" &&
        (p.label.toUpperCase().includes(role) || p.functions.some((f) => f.toUpperCase().includes(role))))?.label || null;
    const findDigital = () => {
      const p = findBoardPin((p) => p.pin_type === "digital" &&
        !p.label.toUpperCase().includes("RST") && !p.label.toUpperCase().includes("EN") && !p.label.toUpperCase().includes("BOOT") &&
        !p.functions.some((f) => f.toLowerCase().includes("input only")));
      if (p) { claim(p.label); return p.label; } return null;
    };
    const findPWM = () => {
      const p = findBoardPin((p) => (p.pin_type === "digital" || p.pin_type === "analog") &&
        p.functions.some((f) => f.toUpperCase().includes("PWM")));
      if (p) { claim(p.label); return p.label; } return findDigital();
    };
    const findAnalog = () => {
      const p = findBoardPin((p) => p.pin_type === "analog" || p.functions.some((f) => f.toUpperCase().includes("ADC")));
      if (p) { claim(p.label); return p.label; } return null;
    };
    const findSPI = (role: string) => {
      const isCS = role === "CS";
      const aliases: Record<string, string[]> = {
        SCK: ["SCK", "CLK", "SPI_CLK"], MOSI: ["MOSI", "SPI_MOSI", "SDO"], MISO: ["MISO", "SPI_MISO", "SDI"],
        CS: ["CS", "SS", "NSS", "SPI_CS"],
      };
      const names = aliases[role] || [role];
      for (const bp of allBoardPins) {
        if (isCS && occupied.get(bp.label)) continue;
        if (bp.pin_type === "spi" && (names.some((n) => bp.label.toUpperCase().includes(n)) ||
          bp.functions.some((f) => names.some((n) => f.toUpperCase().includes(n))))) {
          if (isCS) claim(bp.label);
          return bp.label;
        }
      }
      return isCS ? findDigital() : null;
    };
    const findUART = (role: string) => {
      const bType = role === "TX" ? "rx" : "tx";
      const bRole = role === "TX" ? "RX" : "TX";
      const p = findBoardPin((p) => p.pin_type === bType || p.label.toUpperCase().includes(bRole));
      if (p) { claim(p.label); return p.label; } return null;
    };

    const newWires: Wire[] = [];
    for (const pm of placedModules) {
      for (const mpin of pm.module.pins) {
        if (newWires.some((w) => w.moduleInstanceId === pm.instanceId && w.modulePin === mpin.label)) continue;
        let bp: string | null = null;
        const label = mpin.label.toUpperCase();
        const desc = mpin.description.toUpperCase();
        if (mpin.pin_type === "gnd" || label === "GND") bp = findGnd();
        else if (mpin.pin_type === "power" || label === "VCC" || label === "VIN") bp = findPower(pm.module.voltage);
        else if (mpin.pin_type === "i2c") bp = label.includes("SDA") ? findI2C("SDA") : findI2C("SCL");
        else if (mpin.pin_type === "spi") {
          if (label.includes("MOSI") || label === "SDO" || label === "DIN") bp = findSPI("MOSI");
          else if (label.includes("MISO") || label === "SDI") bp = findSPI("MISO");
          else if (label.includes("SCK") || label.includes("CLK")) bp = findSPI("SCK");
          else if (label.includes("CS") || label.includes("SS") || label === "CSN") bp = findSPI("CS");
        }
        else if (mpin.pin_type === "tx" || label === "TX") bp = findUART("TX");
        else if (mpin.pin_type === "rx" || label === "RX") bp = findUART("RX");
        else if (mpin.pin_type === "analog" || label === "AO" || (label === "SIG" && desc.includes("ANALOG"))) bp = findAnalog();
        else if (label === "SIG" && (desc.includes("PWM") || pm.module.id === "servo" || pm.module.id === "buzzer")) bp = findPWM();
        else if (label.startsWith("EN") || label.startsWith("IN") || label === "CE") bp = (desc.includes("PWM") ? findPWM() : findDigital());
        else if (mpin.pin_type === "fpga_io" || mpin.pin_type === "fpga_clk" || mpin.pin_type === "fpga_diff" || mpin.pin_type === "jtag") {
          // FPGA pin types: match by exact type first, then any fpga_io
          const p = findBoardPin((p) => p.pin_type === mpin.pin_type);
          if (p) { claim(p.label); bp = p.label; }
          else {
            const fallback = findBoardPin((p) => p.pin_type === "fpga_io");
            if (fallback) { claim(fallback.label); bp = fallback.label; }
          }
        }
        else if (mpin.pin_type === "digital") {
          // For FPGA boards, digital pins map to fpga_io
          if (board.board_type === "fpga") {
            const p = findBoardPin((p) => p.pin_type === "fpga_io");
            if (p) { claim(p.label); bp = p.label; }
          } else {
            bp = findDigital();
          }
        }
        else {
          if (board.board_type === "fpga") {
            const p = findBoardPin((p) => p.pin_type === "fpga_io");
            if (p) { claim(p.label); bp = p.label; }
          } else {
            bp = findDigital();
          }
        }
        if (bp) newWires.push({
          boardInstanceId: primary.instanceId, boardPin: bp,
          moduleInstanceId: pm.instanceId, modulePin: mpin.label,
          color: WIRE_COLORS[mpin.pin_type] || WIRE_COLORS.digital,
        });
      }
    }
    setWires(newWires);
  }, [placedBoards, placedModules]);

  // ── Spec I/O ──
  const refreshSpec = useCallback(async () => {
    const wd = await invoke<string>("get_working_dir");
    const spec = await invoke<ProjectSpec | null>("read_project_spec", { directory: wd });
    if (spec) applySpec(spec, allBoardsRef.current, allModulesRef.current);
  }, [applySpec]);

  const saveSpec = useCallback(async () => {
    const wd = await invoke<string>("get_working_dir");
    const primary = placedBoards[0];
    const spec: ProjectSpec = {
      board: primary?.board.id || null,
      modules: placedModules.map((pm) => {
        const mw = wires.filter((w) => w.moduleInstanceId === pm.instanceId);
        const connections: Record<string, string> = {};
        for (const w of mw) connections[w.modulePin] = w.boardPin;
        return { type: pm.module.id, name: pm.module.name, connections };
      }),
    };
    await invoke("write_project_spec", { directory: wd, spec });
    // Refresh recent specs list after saving
    scanRecentSpecs(wd);
  }, [placedBoards, placedModules, wires]);

  // ── Clear All ──
  const clearAll = useCallback(() => {
    setPlacedBoards([]);
    setPlacedModules([]);
    setWires([]);
    setBoardWires([]);
    setWiringMode(null);
    setHoveredWire(null);
  }, []);

  // ── Scan for recent spec files ──
  const scanRecentSpecs = useCallback(async (wd: string) => {
    try {
      // Check working dir and immediate subdirs for flashforge-spec.json files
      const specs: { name: string; path: string }[] = [];
      // The main spec
      const mainSpec = await invoke<ProjectSpec | null>("read_project_spec", { directory: wd });
      if (mainSpec) {
        specs.push({ name: `${wd.split("/").pop() || "project"}`, path: wd });
      }
      setRecentSpecs(specs);
    } catch {}
  }, []);

  // ── Load a specific spec ──
  const loadSpecFromPath = useCallback(async (dir: string) => {
    try {
      const spec = await invoke<ProjectSpec | null>("read_project_spec", { directory: dir });
      if (spec) applySpec(spec, allBoardsRef.current, allModulesRef.current);
      setShowSpecDropdown(false);
    } catch {}
  }, [applySpec]);

  // ── Drag / Pan / Zoom ──
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button === 1 || (e.button === 0 && (e.target as HTMLElement).classList.contains("circuit-canvas-bg"))) {
      e.preventDefault();
      setIsPanning(true);
      panStart.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
    }
  }, [pan]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (isPanning) {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const vbW = BUILD_AREA.width / zoom, vbH = BUILD_AREA.height / zoom;
      const dx = ((e.clientX - panStart.current.x) / rect.width) * vbW;
      const dy = ((e.clientY - panStart.current.y) / rect.height) * vbH;
      setPan({
        x: Math.max(0, Math.min(Math.max(0, BUILD_AREA.width - vbW), panStart.current.panX - dx)),
        y: Math.max(0, Math.min(Math.max(0, BUILD_AREA.height - vbH), panStart.current.panY - dy)),
      });
      return;
    }
    if (dragging) {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const vbW = BUILD_AREA.width / zoom, vbH = BUILD_AREA.height / zoom;
      const dx = ((e.clientX - dragging.startX) / rect.width) * vbW;
      const dy = ((e.clientY - dragging.startY) / rect.height) * vbH;
      if (dragging.type === "board") {
        setPlacedBoards((prev) => prev.map((b) => {
          if (b.instanceId !== dragging.instanceId) return b;
          const bh = getBoardHeight(b.board);
          const c = clampPos(dragging.origX + dx, dragging.origY + dy, BOARD_WIDTH, bh);
          return { ...b, x: c.x, y: c.y };
        }));
      } else {
        setPlacedModules((prev) => prev.map((m) => {
          if (m.instanceId !== dragging.instanceId) return m;
          const mh = 24 + m.module.pins.length * 22 + 8;
          const c = clampPos(dragging.origX + dx, dragging.origY + dy, MODULE_WIDTH, mh);
          return { ...m, x: c.x, y: c.y };
        }));
      }
    }
  }, [isPanning, dragging, zoom, clampPos]);

  const handleMouseUp = useCallback(() => { setIsPanning(false); setDragging(null); }, []);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const newZoom = Math.max(0.3, Math.min(5, zoom * (e.deltaY > 0 ? 0.9 : 1.1)));
    const fx = (e.clientX - rect.left) / rect.width, fy = (e.clientY - rect.top) / rect.height;
    const oldW = BUILD_AREA.width / zoom, oldH = BUILD_AREA.height / zoom;
    const newW = BUILD_AREA.width / newZoom, newH = BUILD_AREA.height / newZoom;
    const sx = pan.x + fx * oldW, sy = pan.y + fy * oldH;
    setPan({
      x: Math.max(0, Math.min(Math.max(0, BUILD_AREA.width - newW), sx - fx * newW)),
      y: Math.max(0, Math.min(Math.max(0, BUILD_AREA.height - newH), sy - fy * newH)),
    });
    setZoom(newZoom);
  }, [zoom, pan]);

  const startDragBoard = useCallback((e: React.MouseEvent, pb: PlacedBoard) => {
    if (wiringMode) return;
    e.stopPropagation();
    setDragging({ type: "board", instanceId: pb.instanceId, startX: e.clientX, startY: e.clientY, origX: pb.x, origY: pb.y });
  }, [wiringMode]);

  const startDragModule = useCallback((e: React.MouseEvent, pm: PlacedModule) => {
    if (wiringMode) return;
    e.stopPropagation();
    setDragging({ type: "module", instanceId: pm.instanceId, startX: e.clientX, startY: e.clientY, origX: pm.x, origY: pm.y });
  }, [wiringMode]);

  const resetView = useCallback(() => { setZoom(1); setPan({ x: 0, y: 0 }); }, []);

  // ── Filters ──
  const filteredModules = moduleSearch
    ? allModules.filter((m) => m.name.toLowerCase().includes(moduleSearch.toLowerCase()) ||
        m.category.toLowerCase().includes(moduleSearch.toLowerCase()) || m.id.toLowerCase().includes(moduleSearch.toLowerCase()))
    : allModules;
  const categories = [...new Set(filteredModules.map((m) => m.category))];
  const filteredBoardList = boardSearch
    ? allBoards.filter((b) => b.name.toLowerCase().includes(boardSearch.toLowerCase()) || b.mcu.toLowerCase().includes(boardSearch.toLowerCase()))
    : allBoards;

  const isEmpty = placedBoards.length === 0 && placedModules.length === 0;

  // ── Pin position helpers ──
  const occupiedPins = new Map<string, Set<string>>(); // boardInstanceId → set of pin labels
  for (const w of wires) {
    if (!occupiedPins.has(w.boardInstanceId)) occupiedPins.set(w.boardInstanceId, new Set());
    occupiedPins.get(w.boardInstanceId)!.add(w.boardPin);
  }
  for (const bw of boardWires) {
    if (!occupiedPins.has(bw.fromBoardId)) occupiedPins.set(bw.fromBoardId, new Set());
    if (!occupiedPins.has(bw.toBoardId)) occupiedPins.set(bw.toBoardId, new Set());
    occupiedPins.get(bw.fromBoardId)!.add(bw.fromPin);
    occupiedPins.get(bw.toBoardId)!.add(bw.toPin);
  }

  const boardPinPos = (pb: PlacedBoard, label: string) => {
    const li = pb.board.pins_left.findIndex((p) => p.label === label);
    if (li >= 0) return { x: pb.x, y: pb.y + 40 + li * PIN_SPACING, side: "left" as const };
    const ri = pb.board.pins_right.findIndex((p) => p.label === label);
    if (ri >= 0) return { x: pb.x + BOARD_WIDTH, y: pb.y + 40 + ri * PIN_SPACING, side: "right" as const };
    return null;
  };

  const modulePinPos = (pm: PlacedModule, label: string, nearestBoard: PlacedBoard) => {
    const idx = pm.module.pins.findIndex((p) => p.label === label);
    if (idx < 0) return null;
    const isLeft = pm.x < nearestBoard.x;
    return { x: isLeft ? pm.x + MODULE_WIDTH : pm.x, y: pm.y + 24 + idx * 22, moduleSide: isLeft ? "left" as const : "right" as const };
  };

  const buildWirePath = (
    from: { x: number; y: number },
    to: { x: number; y: number },
  ) => {
    const midX = (from.x + to.x) / 2;
    return `M ${from.x} ${from.y} C ${midX} ${from.y}, ${midX} ${to.y}, ${to.x} ${to.y}`;
  };

  const wt = wiringMode !== null;

  return (
    <div className="circuit-panel">
      <div className="circuit-header">
        <div className="circuit-header-left">
          <h2>Circuit Designer</h2>
          <span className="board-count">{placedBoards.length} board{placedBoards.length !== 1 ? "s" : ""}</span>
        </div>
        <div className="circuit-header-right">
          <div className="zoom-controls">
            <button className="btn btn-sm btn-secondary" onClick={() => setZoom((z) => Math.min(5, z * 1.2))}>+</button>
            <span className="zoom-label">{Math.round(zoom * 100)}%</span>
            <button className="btn btn-sm btn-secondary" onClick={() => setZoom((z) => Math.max(0.3, z / 1.2))}>-</button>
            <button className="btn btn-sm btn-secondary" onClick={resetView}>Fit</button>
          </div>
          <button className="btn btn-sm btn-secondary" onClick={() => setShowAddBoard(true)}>+ Board</button>
          <button className="btn btn-sm btn-primary" onClick={() => setShowAddModule(true)}>+ Module</button>
          <button className="btn btn-sm btn-accent" onClick={autoWire} disabled={placedModules.length === 0}>Auto-Wire</button>
          <div className="circuit-spec-dropdown" style={{ position: "relative" }}>
            <button className="btn btn-sm btn-secondary" onClick={() => setShowSpecDropdown(!showSpecDropdown)}>
              Load Spec
            </button>
            {showSpecDropdown && (
              <div className="circuit-dropdown-menu">
                <button className="circuit-dropdown-item" onClick={() => { refreshSpec(); setShowSpecDropdown(false); }}>
                  Load from working directory
                </button>
                {recentSpecs.length > 0 && (
                  <>
                    <div className="circuit-dropdown-divider" />
                    <div className="circuit-dropdown-label">Recent</div>
                    {recentSpecs.map((s, i) => (
                      <button key={i} className="circuit-dropdown-item" onClick={() => loadSpecFromPath(s.path)}>
                        {s.name}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
          <button className="btn btn-sm btn-secondary" onClick={saveSpec}>Save Spec</button>
          <button className="btn btn-sm btn-danger" onClick={clearAll} disabled={isEmpty}>Clear All</button>
          {placedBoards[0]?.board.board_type === "fpga" && (
            <button className="btn btn-sm btn-secondary" onClick={async () => {
              const wd = await invoke<string>("get_working_dir");
              const board = placedBoards[0].board;
              const connections = wires.map((w) => ({
                signal: w.modulePin.toLowerCase(),
                pin: w.boardPin,
                io_standard: null,
              }));
              try {
                await invoke("generate_constraints", {
                  config: {
                    family: board.fpga_family || "ice40",
                    board_id: board.id,
                    connections,
                    working_dir: wd,
                    output_file: null,
                  },
                });
              } catch (e) { console.error(e); }
            }}>Gen Constraints</button>
          )}
        </div>
      </div>

      {wiringMode && (
        <div className="wiring-banner">
          {wiringMode.source === "module"
            ? <>Click a board pin to connect <strong>
                {placedModules.find((m) => m.instanceId === wiringMode.moduleInstanceId)?.module.name} → {wiringMode.modulePin}
              </strong></>
            : <>Click a pin on <strong>another board</strong> to connect <strong>
                {placedBoards.find((b) => b.instanceId === wiringMode.boardInstanceId)?.board.name} → {wiringMode.boardPin}
              </strong></>
          }
          <button className="btn btn-sm btn-secondary" onClick={() => setWiringMode(null)}>Cancel</button>
        </div>
      )}

      {/* Add Board Modal */}
      {showAddBoard && (
        <div className="module-modal-overlay" onClick={() => setShowAddBoard(false)}>
          <div className="module-modal" onClick={(e) => e.stopPropagation()}>
            <div className="module-modal-header">
              <h3>Add Board</h3>
              <button className="btn btn-sm btn-secondary" onClick={() => setShowAddBoard(false)}>Close</button>
            </div>
            <input type="text" className="board-search" placeholder="Search boards..."
              value={boardSearch} onChange={(e) => setBoardSearch(e.target.value)} autoFocus />
            <div className="module-list">
              {filteredBoardList.map((b) => (
                <button key={b.id} className="module-item" onClick={() => addBoard(b)}>
                  <span className="module-item-name">{b.name}</span>
                  <span className="module-item-desc">{b.mcu} — {b.voltage}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Add Module Modal */}
      {showAddModule && (
        <div className="module-modal-overlay" onClick={() => setShowAddModule(false)}>
          <div className="module-modal" onClick={(e) => e.stopPropagation()}>
            <div className="module-modal-header">
              <h3>Add Module</h3>
              <button className="btn btn-sm btn-secondary" onClick={() => setShowAddModule(false)}>Close</button>
            </div>
            <input type="text" className="board-search" placeholder="Search sensors, displays, actuators..."
              value={moduleSearch} onChange={(e) => setModuleSearch(e.target.value)} autoFocus />
            <div className="module-list">
              {categories.map((cat) => (
                <div key={cat}>
                  <div className="module-category">{cat}</div>
                  {filteredModules.filter((m) => m.category === cat).map((m) => (
                    <button key={m.id} className="module-item" onClick={() => addModule(m)}>
                      <span className="module-item-name">{m.name}</span>
                      <span className="module-item-desc">{m.description}</span>
                      <span className="module-item-pins">{m.pins.map((p) => p.label).join(", ")}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Canvas */}
      <div className="circuit-canvas" ref={containerRef}
        onMouseDown={handleMouseDown} onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp} onMouseLeave={handleMouseUp}
        onWheel={handleWheel} onContextMenu={(e) => e.preventDefault()}>
        {isEmpty && (
          <div className="circuit-empty-overlay">
            <div className="circuit-empty-icon">=</div>
            <p>Circuit designer is empty</p>
            <p className="hint">Use the Chat tab to describe your project and the circuit will populate automatically, or add boards and modules manually.</p>
            <div className="circuit-empty-actions">
              <button className="btn btn-sm btn-secondary" onClick={() => setShowAddBoard(true)}>+ Add Board</button>
              <button className="btn btn-sm btn-primary" onClick={() => setShowAddModule(true)}>+ Add Module</button>
            </div>
          </div>
        )}
        <svg className="circuit-svg-canvas"
          viewBox={`${pan.x} ${pan.y} ${BUILD_AREA.width / zoom} ${BUILD_AREA.height / zoom}`}
          preserveAspectRatio="xMidYMid meet">
          <defs>
            <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#1a1f28" strokeWidth="0.5" />
            </pattern>
          </defs>
          <rect className="circuit-canvas-bg" x={BUILD_AREA.x} y={BUILD_AREA.y}
            width={BUILD_AREA.width} height={BUILD_AREA.height} fill="url(#grid)" />
          <rect x={BUILD_AREA.x} y={BUILD_AREA.y} width={BUILD_AREA.width} height={BUILD_AREA.height}
            fill="none" stroke="#21262d" strokeWidth={2} rx={4} />

          {/* ── Module→Board Wires ── */}
          {wires.map((wire, idx) => {
            const pm = placedModules.find((m) => m.instanceId === wire.moduleInstanceId);
            const pb = placedBoards.find((b) => b.instanceId === wire.boardInstanceId);
            if (!pm || !pb) return null;
            const bp = boardPinPos(pb, wire.boardPin);
            const mp = modulePinPos(pm, wire.modulePin, pb);
            if (!bp || !mp) return null;
            const isHov = hoveredWire === `w-${idx}`;
            const path = buildWirePath(mp, bp);
            return (
              <g key={`w-${idx}`} onMouseEnter={() => setHoveredWire(`w-${idx}`)} onMouseLeave={() => setHoveredWire(null)}
                onClick={(e) => { e.stopPropagation(); removeWire(idx); }} style={{ cursor: "pointer" }}>
                <path d={path} fill="none" stroke="transparent" strokeWidth={12} />
                <path d={path} fill="none" stroke={wire.color} strokeWidth={isHov ? 3.5 : 2} opacity={isHov ? 1 : 0.7} />
              </g>
            );
          })}

          {/* ── Board→Board Wires ── */}
          {boardWires.map((bw, idx) => {
            const fb = placedBoards.find((b) => b.instanceId === bw.fromBoardId);
            const tb = placedBoards.find((b) => b.instanceId === bw.toBoardId);
            if (!fb || !tb) return null;
            const fp = boardPinPos(fb, bw.fromPin);
            const tp = boardPinPos(tb, bw.toPin);
            if (!fp || !tp) return null;
            const isHov = hoveredWire === `bw-${idx}`;
            const path = buildWirePath(fp, tp);
            return (
              <g key={`bw-${idx}`} onMouseEnter={() => setHoveredWire(`bw-${idx}`)} onMouseLeave={() => setHoveredWire(null)}
                onClick={(e) => { e.stopPropagation(); removeBoardWire(idx); }} style={{ cursor: "pointer" }}>
                <path d={path} fill="none" stroke="transparent" strokeWidth={12} />
                <path d={path} fill="none" stroke={bw.color} strokeWidth={isHov ? 3.5 : 2}
                  opacity={isHov ? 1 : 0.7} strokeDasharray={isHov ? "none" : "8 4"} />
              </g>
            );
          })}

          {/* ── Boards ── */}
          {placedBoards.map((pb) => {
            const bh = getBoardHeight(pb.board);
            const occ = occupiedPins.get(pb.instanceId) || new Set();
            const isOnly = placedBoards.length === 1;
            return (
              <g key={pb.instanceId}>
                {/* Board body */}
                <g onMouseDown={(e) => startDragBoard(e, pb)}
                  style={{ cursor: dragging?.instanceId === pb.instanceId ? "grabbing" : "grab" }}>
                  <rect x={pb.x} y={pb.y} width={BOARD_WIDTH} height={bh}
                    rx={8} fill="#1a5c2a" stroke="#2e7d32" strokeWidth={2} />
                  <rect x={pb.x + BOARD_WIDTH / 2 - 16} y={pb.y - 5} width={32} height={12}
                    rx={2} fill="#9e9e9e" stroke="#757575" strokeWidth={1} />
                  <text x={pb.x + BOARD_WIDTH / 2} y={pb.y + 3} textAnchor="middle" fontSize={5} fill="#424242" fontFamily="monospace">USB</text>
                  <rect x={pb.x + BOARD_WIDTH / 2 - 28} y={pb.y + bh / 2 - 18}
                    width={56} height={36} rx={3} fill="#212121" stroke="#424242" strokeWidth={1} />
                  <text x={pb.x + BOARD_WIDTH / 2} y={pb.y + bh / 2 - 2} textAnchor="middle"
                    fontSize={6} fill="#bdbdbd" fontFamily="monospace" fontWeight="bold">
                    {pb.board.mcu.length > 10 ? pb.board.mcu.slice(0, 10) : pb.board.mcu}
                  </text>
                  <text x={pb.x + BOARD_WIDTH / 2} y={pb.y + bh / 2 + 8} textAnchor="middle"
                    fontSize={5} fill="#757575" fontFamily="monospace">{pb.board.voltage}</text>
                  <text x={pb.x + BOARD_WIDTH / 2} y={pb.y + bh - 8} textAnchor="middle"
                    fontSize={7} fill="#a5d6a7" fontFamily="monospace" fontWeight="bold">
                    {pb.board.name.length > 20 ? pb.board.name.slice(0, 20) : pb.board.name}
                  </text>
                </g>
                {/* Remove board (not if only one) */}
                {!isOnly && (
                  <g onClick={(e) => { e.stopPropagation(); removeBoard(pb.instanceId); }} style={{ cursor: "pointer" }}>
                    <circle cx={pb.x + BOARD_WIDTH - 8} cy={pb.y + 8} r={6} fill="#c62828" opacity={0.7} />
                    <text x={pb.x + BOARD_WIDTH - 8} y={pb.y + 11} textAnchor="middle" fontSize={8} fill="#fff">x</text>
                  </g>
                )}
                {/* Left pins */}
                {pb.board.pins_left.map((pin, i) => {
                  const y = pb.y + 40 + i * PIN_SPACING;
                  const color = PIN_COLORS[pin.pin_type] || "#888";
                  const isOcc = occ.has(pin.label);
                  return (
                    <g key={`bl-${i}`}
                      onClick={(e) => { e.stopPropagation(); handleBoardPinClick(pb.instanceId, pin.label, pin.pin_type); }}
                      style={{ cursor: wt ? "crosshair" : "pointer" }}>
                      {isOcc && <circle cx={pb.x + 7} cy={y} r={7} fill="none" stroke={color} strokeWidth={1.5} opacity={0.6} />}
                      <circle cx={pb.x + 7} cy={y} r={4} fill={color} />
                      <line x1={pb.x} y1={y} x2={pb.x - 20} y2={y} stroke={color} strokeWidth={1.5} opacity={0.5} />
                      <text x={pb.x - 24} y={y + 3} textAnchor="end" fontSize={9}
                        fill={isOcc ? "#fff" : wt ? "#fff" : "#8b949e"} fontFamily="monospace"
                        fontWeight={isOcc ? "bold" : "normal"}>{pin.label}</text>
                      {wt && <rect x={pb.x - 65} y={y - 10} width={65} height={20} fill={color} opacity={0.1} rx={3} />}
                    </g>
                  );
                })}
                {/* Right pins */}
                {pb.board.pins_right.map((pin, i) => {
                  const y = pb.y + 40 + i * PIN_SPACING;
                  const color = PIN_COLORS[pin.pin_type] || "#888";
                  const rx = pb.x + BOARD_WIDTH;
                  const isOcc = occ.has(pin.label);
                  return (
                    <g key={`br-${i}`}
                      onClick={(e) => { e.stopPropagation(); handleBoardPinClick(pb.instanceId, pin.label, pin.pin_type); }}
                      style={{ cursor: wt ? "crosshair" : "pointer" }}>
                      {isOcc && <circle cx={rx - 7} cy={y} r={7} fill="none" stroke={color} strokeWidth={1.5} opacity={0.6} />}
                      <circle cx={rx - 7} cy={y} r={4} fill={color} />
                      <line x1={rx} y1={y} x2={rx + 20} y2={y} stroke={color} strokeWidth={1.5} opacity={0.5} />
                      <text x={rx + 24} y={y + 3} textAnchor="start" fontSize={9}
                        fill={isOcc ? "#fff" : wt ? "#fff" : "#8b949e"} fontFamily="monospace"
                        fontWeight={isOcc ? "bold" : "normal"}>{pin.label}</text>
                      {wt && <rect x={rx} y={y - 10} width={65} height={20} fill={color} opacity={0.1} rx={3} />}
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* ── Modules ── */}
          {placedModules.map((pm) => {
            const nearestBoard = placedBoards.reduce((a, b) =>
              Math.abs(pm.x - a.x) < Math.abs(pm.x - b.x) ? a : b);
            const modH = 24 + pm.module.pins.length * 22 + 8;
            const isLeft = pm.x < nearestBoard.x;
            return (
              <g key={pm.instanceId}>
                <g onMouseDown={(e) => startDragModule(e, pm)}
                  style={{ cursor: dragging?.instanceId === pm.instanceId ? "grabbing" : "grab" }}>
                  <rect x={pm.x} y={pm.y} width={MODULE_WIDTH} height={modH}
                    rx={6} fill="#1a237e" stroke="#3949ab" strokeWidth={1.5} />
                  <text x={pm.x + MODULE_WIDTH / 2} y={pm.y + 14} textAnchor="middle"
                    fontSize={8} fill="#e8eaf6" fontFamily="monospace" fontWeight="bold">
                    {pm.module.name.length > 16 ? pm.module.name.slice(0, 16) : pm.module.name}
                  </text>
                </g>
                <g onClick={(e) => { e.stopPropagation(); removeModule(pm.instanceId); }} style={{ cursor: "pointer" }}>
                  <circle cx={pm.x + MODULE_WIDTH - 8} cy={pm.y + 8} r={6} fill="#c62828" opacity={0.7} />
                  <text x={pm.x + MODULE_WIDTH - 8} y={pm.y + 11} textAnchor="middle" fontSize={8} fill="#fff">x</text>
                </g>
                {pm.module.pins.map((pin, pidx) => {
                  const pinY = pm.y + 24 + pidx * 22;
                  const color = PIN_COLORS[pin.pin_type] || "#888";
                  const hasWire = wires.some((w) => w.moduleInstanceId === pm.instanceId && w.modulePin === pin.label);
                  const pinEdgeX = isLeft ? pm.x + MODULE_WIDTH : pm.x;
                  const labelX = isLeft ? pm.x + MODULE_WIDTH - 10 : pm.x + 10;
                  const anchor = isLeft ? "end" : "start";
                  return (
                    <g key={pin.label}
                      onClick={(e) => { if (!hasWire) { e.stopPropagation(); startModuleWiring(pm.instanceId, pin.label, pin.pin_type); } }}
                      style={{ cursor: hasWire ? "default" : "pointer" }}>
                      <circle cx={pinEdgeX} cy={pinY} r={4}
                        fill={hasWire ? color : "#555"} stroke={hasWire ? "none" : color} strokeWidth={1} />
                      <text x={labelX} y={pinY + 3} textAnchor={anchor} fontSize={8}
                        fill={hasWire ? "#e8eaf6" : "#9e9e9e"} fontFamily="monospace">{pin.label}</text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Module cards */}
      {placedModules.length > 0 && (
        <div className="circuit-modules-bar">
          {placedModules.map((pm) => {
            const mw = wires.filter((w) => w.moduleInstanceId === pm.instanceId);
            const unwired = pm.module.pins.filter((p) => !mw.find((w) => w.modulePin === p.label));
            return (
              <div key={pm.instanceId} className="circuit-module-card">
                <div className="circuit-module-name">{pm.module.name}</div>
                <div className="circuit-module-pins">
                  {pm.module.pins.map((pin) => {
                    const wire = mw.find((w) => w.modulePin === pin.label);
                    const targetBoard = wire ? placedBoards.find((b) => b.instanceId === wire.boardInstanceId) : null;
                    return (
                      <div key={pin.label} className={`circuit-pin-row ${wire ? "wired" : "unwired"}`}>
                        <span className="circuit-pin-dot" style={{ background: PIN_COLORS[pin.pin_type] || "#888" }} />
                        <span className="circuit-pin-label">{pin.label}</span>
                        {wire
                          ? <span className="circuit-pin-target">
                              → {wire.boardPin}{placedBoards.length > 1 && targetBoard ? ` (${targetBoard.board.name.slice(0, 10)})` : ""}
                            </span>
                          : <button className="circuit-pin-connect"
                              onClick={() => startModuleWiring(pm.instanceId, pin.label, pin.pin_type)}>wire</button>}
                      </div>
                    );
                  })}
                </div>
                {unwired.length === 0 && <div className="circuit-module-status ok">All wired</div>}
                {unwired.length > 0 && <div className="circuit-module-status warn">{unwired.length} unwired</div>}
              </div>
            );
          })}
        </div>
      )}

      <div className="pin-legend">
        {Object.entries(WIRE_COLORS).map(([t, c]) => (
          <div key={t} className="legend-item">
            <span className="legend-dot" style={{ background: c }} />
            <span className="legend-label">{t}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
