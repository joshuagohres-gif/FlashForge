import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

// ── Types ─────────────────────────────────────────────────────────────────────

interface CircuitSpec {
  board?: string;
  modules: CircuitModule[];
  project_type?: string;
  fpga_config?: unknown;
}

interface CircuitModule {
  type: string;
  name?: string;
  connections: Record<string, string>;
}

export interface SchematicSymbol {
  ref: string;
  type: string;
  name: string;
  pins: { label: string; net: string }[];
  x: number;
  y: number;
  width: number;
  height: number;
  category: string;
}

export interface SchematicNet {
  name: string;
  class: string;
  pins: string[]; // "ref.pin"
}

interface SchematicViewProps {
  workingDir: string;
  circuitSpec: CircuitSpec | null;
}

// ── Category colours ──────────────────────────────────────────────────────────

const CATEGORY_COLORS: Record<string, { fill: string; stroke: string; text: string }> = {
  mcu:       { fill: "#1a2a3a", stroke: "#4488cc", text: "#88bbee" },
  sensor:    { fill: "#1a2a1a", stroke: "#44aa44", text: "#88cc88" },
  display:   { fill: "#2a1a2a", stroke: "#cc44cc", text: "#ee88ee" },
  power:     { fill: "#2a2010", stroke: "#cc8844", text: "#eeaa66" },
  connector: { fill: "#1a1a2a", stroke: "#8888cc", text: "#aaaaee" },
  passive:   { fill: "#1e1e1e", stroke: "#666666", text: "#aaaaaa" },
  other:     { fill: "#1e1e1e", stroke: "#888888", text: "#cccccc" },
};

const NET_COLORS: Record<string, string> = {
  GND: "#4CAF50", VCC: "#FF6666", "3V3": "#FF8844", "5V": "#FF6633",
  SDA: "#44AAFF", SCL: "#44DDFF", MOSI: "#FFDD44", MISO: "#FFcc44",
  SCK: "#FFBB44", SS: "#FF9944", TX: "#BB88FF", RX: "#9966FF",
};

const POWER_NETS = new Set(["GND", "VCC", "3V3", "5V", "12V", "3.3V", "VBAT", "VSYS", "VDD"]);

// ── Helpers ───────────────────────────────────────────────────────────────────

function categorize(moduleType: string): string {
  const t = moduleType.toLowerCase();
  if (["esp32-devkit-v1","xiao-esp32s3","arduino-uno","arduino-nano","rpi-pico","stm32-bluepill"].includes(t)) return "mcu";
  if (["bme280","bmp280","dht11","dht22","mpu6050","hcsr04","max30102","bh1750","pir","ds18b20"].includes(t)) return "sensor";
  if (["ssd1306","oled-128x64","lcd1602-i2c"].includes(t)) return "display";
  if (["relay-1ch","buzzer","servo","ws2812b"].includes(t)) return "other";
  if (["nrf24l01","sd-card"].includes(t)) return "connector";
  return "other";
}

function buildSymbols(spec: CircuitSpec): SchematicSymbol[] {
  const symbols: SchematicSymbol[] = [];
  const PIN_HEIGHT = 20;
  const SYMBOL_MIN_W = 120;
  const PAD = 16;

  // Board/MCU symbol
  if (spec.board) {
    const pinCount = 0;
    symbols.push({
      ref: "U1", type: spec.board, name: spec.board,
      pins: [], x: 0, y: 0,
      width: SYMBOL_MIN_W, height: Math.max(50, pinCount * PIN_HEIGHT + PAD * 2),
      category: "mcu",
    });
  }

  // Module symbols
  spec.modules.forEach((mod, idx) => {
    const ref = `U${idx + 2}`;
    const pins = Object.entries(mod.connections).map(([label, net]) => ({ label, net }));
    const h = Math.max(50, pins.length * PIN_HEIGHT + PAD * 2);
    const w = Math.max(SYMBOL_MIN_W, 140);
    symbols.push({
      ref, type: mod.type, name: mod.name ?? mod.type,
      pins, x: 0, y: 0, width: w, height: h,
      category: categorize(mod.type),
    });
  });

  return symbols;
}

function buildNets(symbols: SchematicSymbol[]): SchematicNet[] {
  const netMap = new Map<string, SchematicNet>();
  for (const sym of symbols) {
    for (const pin of sym.pins) {
      if (!netMap.has(pin.net)) {
        netMap.set(pin.net, {
          name: pin.net,
          class: POWER_NETS.has(pin.net) ? "power" : "signal",
          pins: [],
        });
      }
      netMap.get(pin.net)!.pins.push(`${sym.ref}.${pin.label}`);
    }
  }
  return Array.from(netMap.values());
}

/** Auto-layout: group by category, arrange in rows. */
function autoLayout(symbols: SchematicSymbol[]): SchematicSymbol[] {
  const MARGIN = 40;
  const GAP_X  = 60;
  const GAP_Y  = 50;
  const ORDER  = ["mcu", "sensor", "display", "connector", "power", "other"];

  // Group
  const groups: Map<string, SchematicSymbol[]> = new Map();
  for (const cat of ORDER) groups.set(cat, []);
  for (const sym of symbols) {
    (groups.get(sym.category) ?? groups.get("other")!).push(sym);
  }

  const placed = [...symbols];
  let curX = MARGIN;
  let curY = MARGIN;
  let rowH = 0;
  const MAX_ROW_W = 900;

  for (const cat of ORDER) {
    const group = groups.get(cat) ?? [];
    if (group.length === 0) continue;
    for (const sym of group) {
      const idx = placed.findIndex(s => s.ref === sym.ref);
      if (curX + sym.width > MAX_ROW_W) {
        curY += rowH + GAP_Y;
        curX = MARGIN;
        rowH = 0;
      }
      placed[idx] = { ...placed[idx], x: curX, y: curY };
      curX += sym.width + GAP_X;
      rowH = Math.max(rowH, sym.height);
    }
    curX = MARGIN;
    curY += rowH + GAP_Y * 1.5;
    rowH = 0;
  }
  return placed;
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function SchematicView({ workingDir, circuitSpec }: SchematicViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [symbols, setSymbols] = useState<SchematicSymbol[]>([]);
  const [nets, setNets] = useState<SchematicNet[]>([]);
  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [selectedRef, setSelectedRef] = useState<string | null>(null);
  const [hoveredNet, setHoveredNet] = useState<string | null>(null);
  const isDragging = useRef(false);
  const dragTarget  = useRef<string | null>(null);
  const lastMouse   = useRef({ x: 0, y: 0 });
  const symbolsRef  = useRef(symbols);
  symbolsRef.current = symbols;

  // Load from spec + saved layout
  useEffect(() => {
    if (!circuitSpec) return;
    const raw = buildSymbols(circuitSpec);
    const withNets = buildNets(raw);
    setNets(withNets);

    invoke<unknown>("load_schematic_layout", { directory: workingDir }).then((saved) => {
      if (saved && typeof saved === "object") {
        const positions = saved as Record<string, { x: number; y: number }>;
        const positioned = raw.map(sym => ({
          ...sym,
          x: positions[sym.ref]?.x ?? sym.x,
          y: positions[sym.ref]?.y ?? sym.y,
        }));
        const needsLayout = positioned.every(s => s.x === 0 && s.y === 0);
        setSymbols(needsLayout ? autoLayout(positioned) : positioned);
      } else {
        setSymbols(autoLayout(raw));
      }
    }).catch(() => setSymbols(autoLayout(raw)));
  }, [circuitSpec, workingDir]);

  // Save layout when symbols change (debounced)
  useEffect(() => {
    if (symbols.length === 0) return;
    const t = setTimeout(() => {
      const positions: Record<string, { x: number; y: number }> = {};
      for (const s of symbols) positions[s.ref] = { x: s.x, y: s.y };
      invoke("save_schematic_layout", { directory: workingDir, layout: positions }).catch(() => {});
    }, 800);
    return () => clearTimeout(t);
  }, [symbols, workingDir]);

  // Coordinate transforms
  const toCanvas = useCallback((wx: number, wy: number): [number, number] => [
    pan.x + wx * zoom, pan.y + wy * zoom,
  ], [pan, zoom]);

  const toWorld = useCallback((cx: number, cy: number): [number, number] => [
    (cx - pan.x) / zoom, (cy - pan.y) / zoom,
  ], [pan, zoom]);

  // Draw
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#111318";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Grid
    ctx.strokeStyle = "#1e2128";
    ctx.lineWidth = 0.5;
    const gridSpacing = 20 * zoom;
    const startX = pan.x % gridSpacing;
    const startY = pan.y % gridSpacing;
    for (let gx = startX; gx < canvas.width; gx += gridSpacing) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, canvas.height); ctx.stroke();
    }
    for (let gy = startY; gy < canvas.height; gy += gridSpacing) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(canvas.width, gy); ctx.stroke();
    }

    if (symbols.length === 0) {
      ctx.fillStyle = "#555";
      ctx.font = "14px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("No circuit spec loaded — return to Chat and design a circuit", canvas.width / 2, canvas.height / 2);
      return;
    }

    // Draw net wires between pin stub ends
    const PIN_STUB = 20 * zoom;
    const PIN_HEIGHT = 20 * zoom;
    const PAD = 16 * zoom;

    // Collect world positions of each pin stub end
    const pinPositions = new Map<string, [number, number]>();
    for (const sym of symbols) {
      const [sx, sy] = toCanvas(sym.x, sym.y);
      const w = sym.width * zoom;
      const h = sym.height * zoom;
      const totalPinH = sym.pins.length * PIN_HEIGHT;
      const pinStartY = sy + (h - totalPinH) / 2 + PIN_HEIGHT / 2;
      sym.pins.forEach((pin, i) => {
        const py = pinStartY + i * PIN_HEIGHT;
        // Even pins on left, odd on right
        const onLeft = i % 2 === 0;
        const stubEndX = onLeft ? sx - PIN_STUB : sx + w + PIN_STUB;
        pinPositions.set(`${sym.ref}.${pin.label}`, [stubEndX, py]);
      });
    }

    // Draw wires for each net (avoid power nets — they get labels instead)
    for (const net of nets) {
      if (net.pins.length < 2) continue;
      const isHovered = hoveredNet === net.name;
      const netColor = NET_COLORS[net.name] ?? (net.class === "power" ? "#FF6666" : "#8888aa");
      const lineWidth = net.class === "power" ? 2.0 : 1.0;
      ctx.strokeStyle = isHovered ? "#ffffff" : netColor;
      ctx.lineWidth = lineWidth * zoom;
      ctx.setLineDash(POWER_NETS.has(net.name) ? [4 * zoom, 4 * zoom] : []);

      if (POWER_NETS.has(net.name)) {
        // Power nets: just draw label flags at each pin
        for (const pinKey of net.pins) {
          const pos = pinPositions.get(pinKey);
          if (!pos) continue;
          const [px, py] = pos;
          ctx.fillStyle = NET_COLORS[net.name] ?? "#FF6666";
          ctx.font = `bold ${10 * zoom}px monospace`;
          ctx.textAlign = "center";
          ctx.fillText(net.name, px, py - 6 * zoom);
          ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py - 3 * zoom); ctx.stroke();
        }
      } else {
        // Signal nets: route L-shaped wire between first two pins
        if (net.pins.length >= 2) {
          const p0 = pinPositions.get(net.pins[0]);
          const p1 = pinPositions.get(net.pins[1]);
          if (p0 && p1) {
            const midX = (p0[0] + p1[0]) / 2;
            ctx.beginPath();
            ctx.moveTo(p0[0], p0[1]);
            ctx.lineTo(midX, p0[1]);
            ctx.lineTo(midX, p1[1]);
            ctx.lineTo(p1[0], p1[1]);
            ctx.stroke();
            // Junction dots for multi-pin nets
            if (net.pins.length > 2) {
              ctx.beginPath();
              ctx.arc(midX, p0[1], 3 * zoom, 0, Math.PI * 2);
              ctx.fillStyle = ctx.strokeStyle;
              ctx.fill();
            }
            // Additional pins dashed to midpoint
            for (let i = 2; i < net.pins.length; i++) {
              const pi = pinPositions.get(net.pins[i]);
              if (!pi) continue;
              ctx.beginPath(); ctx.moveTo(pi[0], pi[1]); ctx.lineTo(midX, pi[1]); ctx.lineTo(midX, p0[1]); ctx.stroke();
            }
          }
        }
      }
      ctx.setLineDash([]);
    }

    // Draw symbols
    for (const sym of symbols) {
      const colors = CATEGORY_COLORS[sym.category] ?? CATEGORY_COLORS.other;
      const [sx, sy] = toCanvas(sym.x, sym.y);
      const w = sym.width * zoom;
      const h = sym.height * zoom;
      const isSelected = sym.ref === selectedRef;

      // Body
      ctx.fillStyle = colors.fill;
      ctx.strokeStyle = isSelected ? "#FFD700" : colors.stroke;
      ctx.lineWidth = (isSelected ? 2.0 : 1.0);
      ctx.beginPath();
      ctx.roundRect(sx, sy, w, h, 4 * zoom);
      ctx.fill();
      ctx.stroke();

      // Ref + type labels
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${11 * zoom}px monospace`;
      ctx.textAlign = "center";
      ctx.fillText(sym.ref, sx + w / 2, sy + 14 * zoom);
      ctx.fillStyle = colors.text;
      ctx.font = `${9 * zoom}px sans-serif`;
      ctx.fillText(sym.name.length > 18 ? sym.name.slice(0, 17) + "…" : sym.name, sx + w / 2, sy + 26 * zoom);

      // Pin stubs
      const totalPinH = sym.pins.length * PIN_HEIGHT;
      const pinStartY = sy + (h - totalPinH) / 2 + PIN_HEIGHT / 2;

      sym.pins.forEach((pin, i) => {
        const py = pinStartY + i * PIN_HEIGHT;
        const onLeft = i % 2 === 0;
        const stubX0 = onLeft ? sx : sx + w;
        const stubX1 = onLeft ? sx - PIN_STUB : sx + w + PIN_STUB;
        const netColor = NET_COLORS[pin.net] ?? colors.stroke;
        const isHovPin = hoveredNet === pin.net;
        ctx.strokeStyle = isHovPin ? "#ffffff" : netColor;
        ctx.lineWidth = 1.0;
        ctx.beginPath(); ctx.moveTo(stubX0, py); ctx.lineTo(stubX1, py); ctx.stroke();

        ctx.fillStyle = isHovPin ? "#ffffff" : netColor;
        ctx.font = `${8.5 * zoom}px monospace`;
        ctx.textAlign = onLeft ? "right" : "left";
        ctx.fillText(pin.label, onLeft ? stubX0 - 3 * zoom : stubX0 + 3 * zoom, py + 3 * zoom);
      });
    }
  }, [symbols, nets, zoom, pan, selectedRef, hoveredNet, toCanvas]);

  // Interaction
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const rect = canvasRef.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const [wx, wy] = toWorld(mx, my);
    const nz = Math.max(0.3, Math.min(zoom * factor, 5));
    setPan({ x: mx - wx * nz, y: my - wy * nz });
    setZoom(nz);
  };

  const hitTestSymbol = (wx: number, wy: number): string | null => {
    for (const sym of [...symbolsRef.current].reverse()) {
      if (wx >= sym.x && wx <= sym.x + sym.width && wy >= sym.y && wy <= sym.y + sym.height) {
        return sym.ref;
      }
    }
    return null;
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const [wx, wy] = toWorld(e.clientX - rect.left, e.clientY - rect.top);
    const hit = hitTestSymbol(wx, wy);
    dragTarget.current = hit;
    isDragging.current = true;
    lastMouse.current = { x: e.clientX, y: e.clientY };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;

    if (isDragging.current) {
      const dx = e.clientX - lastMouse.current.x;
      const dy = e.clientY - lastMouse.current.y;
      lastMouse.current = { x: e.clientX, y: e.clientY };

      if (dragTarget.current) {
        const worldDx = dx / zoom;
        const worldDy = dy / zoom;
        setSymbols(prev => prev.map(s =>
          s.ref === dragTarget.current ? { ...s, x: s.x + worldDx, y: s.y + worldDy } : s
        ));
      } else {
        setPan(p => ({ x: p.x + dx, y: p.y + dy }));
      }
      return;
    }

    // Hover: detect net under cursor
    const [wx, wy] = toWorld(cx, cy);
    let found: string | null = null;
    for (const net of nets) {
      for (const pinKey of net.pins) {
        const [compRef, pinLabel] = pinKey.split(".");
        const sym = symbolsRef.current.find(s => s.ref === compRef);
        if (!sym) continue;
        const pin = sym.pins.find(p => p.label === pinLabel);
        if (!pin) continue;
        const PIN_HEIGHT = 20; const PAD = 16;
        const totalPinH = sym.pins.length * PIN_HEIGHT;
        const pinStartY = sym.y + (sym.height - totalPinH) / 2 + PIN_HEIGHT / 2;
        const pinIdx = sym.pins.indexOf(pin);
        const py = pinStartY + pinIdx * PIN_HEIGHT;
        if (Math.abs(wy - py) < 6 && wx >= sym.x - 25 && wx <= sym.x + sym.width + 25) {
          found = net.name; break;
        }
      }
      if (found) break;
    }
    setHoveredNet(found);
  };

  const handleMouseUp = () => { isDragging.current = false; dragTarget.current = null; };

  const handleClick = (e: React.MouseEvent) => {
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > 3) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const [wx, wy] = toWorld(e.clientX - rect.left, e.clientY - rect.top);
    const hit = hitTestSymbol(wx, wy);
    setSelectedRef(hit);
  };

  const fitAll = () => {
    if (symbols.length === 0) return;
    const container = containerRef.current;
    if (!container) return;
    const minX = Math.min(...symbols.map(s => s.x));
    const minY = Math.min(...symbols.map(s => s.y));
    const maxX = Math.max(...symbols.map(s => s.x + s.width));
    const maxY = Math.max(...symbols.map(s => s.y + s.height));
    const contentW = maxX - minX + 80;
    const contentH = maxY - minY + 80;
    const nz = Math.min(container.clientWidth / contentW, container.clientHeight / contentH, 3);
    setZoom(nz);
    setPan({ x: (container.clientWidth - contentW * nz) / 2 - minX * nz + 40 * nz, y: (container.clientHeight - contentH * nz) / 2 - minY * nz + 40 * nz });
  };

  const resetLayout = () => { if (circuitSpec) setSymbols(autoLayout(buildSymbols(circuitSpec))); };

  const selectedSym = symbols.find(s => s.ref === selectedRef) ?? null;

  return (
    <div className="schematic-view" ref={containerRef}>
      <div className="schematic-toolbar">
        <button className="btn btn-xs btn-secondary" onClick={() => setZoom(z => Math.min(z * 1.2, 5))}>+</button>
        <button className="btn btn-xs btn-secondary" onClick={() => setZoom(z => Math.max(z * 0.83, 0.3))}>−</button>
        <button className="btn btn-xs btn-secondary" onClick={fitAll}>Fit</button>
        <button className="btn btn-xs btn-secondary" onClick={resetLayout}>Auto Layout</button>
        <span className="schematic-info">
          {symbols.length} components · {nets.length} nets
          {hoveredNet && <span className="schematic-net-hover"> · net: <strong>{hoveredNet}</strong></span>}
        </span>
      </div>
      <canvas
        ref={canvasRef}
        className="schematic-canvas"
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onClick={handleClick}
      />
      {selectedSym && (
        <div className="schematic-info-panel">
          <div className="schematic-info-header">
            <strong>{selectedSym.ref}</strong>
            <span>{selectedSym.name}</span>
            <button onClick={() => setSelectedRef(null)}>×</button>
          </div>
          <div className="schematic-info-table">
            <div><span>Type</span><span>{selectedSym.type}</span></div>
            <div><span>Category</span><span>{selectedSym.category}</span></div>
            <div><span>Pins</span><span>{selectedSym.pins.length}</span></div>
          </div>
          <div className="schematic-pin-list">
            {selectedSym.pins.map(p => (
              <div key={p.label} className="schematic-pin-row">
                <span className="schematic-pin-label">{p.label}</span>
                <span className="schematic-pin-net"
                  style={{ color: NET_COLORS[p.net] ?? "#aaa" }}
                  onMouseEnter={() => setHoveredNet(p.net)}
                  onMouseLeave={() => setHoveredNet(null)}
                >{p.net}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
