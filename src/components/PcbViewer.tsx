import React, { useCallback, useEffect, useRef, useState } from "react";

// ── Types (mirrors Rust structs) ──────────────────────────────────────────────

export interface PcbSpec {
  name: string;
  version: string;
  board: { width: number; height: number; corner_radius?: number };
  stack_up: { layer_count: number; thickness: number; material: string; copper_oz: number; finish: string };
  design_rules: { min_trace_width: number; min_clearance: number; min_via_drill: number };
  components: PcbComponent[];
  nets: PcbNet[];
  traces: PcbTrace[];
  vias: PcbVia[];
  zones: PcbZone[];
  keepouts: PcbKeepout[];
  silk: SilkItem[];
  manufacturing: { process: string; quantity: number; notes: string[] };
}

export interface PcbComponent {
  ref: string;
  value: string;
  footprint: string;
  layer: string;
  position: { x: number; y: number };
  rotation: number;
  pads: Pad[];
  courtyard: [number, number][];
  silk_outline: { x1: number; y1: number; x2: number; y2: number }[];
  attributes?: Record<string, string>;
}

export interface Pad {
  number: string;
  net?: string;
  type: string;
  shape: string;
  x: number; y: number;
  width: number; height: number;
  drill?: number;
}

export interface PcbNet {
  name: string;
  class: string;
  width?: number;
  pins: string[];
}

export interface PcbTrace {
  net: string;
  layer: string;
  width: number;
  path: [number, number][];
}

export interface PcbVia {
  position: [number, number];
  drill: number;
  size: number;
  net: string;
  via_type: string;
}

export interface PcbZone {
  net: string;
  layer: string;
  clearance: number;
  fill: string;
  polygon: [number, number][];
}

export interface PcbKeepout {
  name: string;
  polygon: [number, number][];
  reason?: string;
}

export interface SilkItem {
  layer: string;
  type: string;
  text?: string;
  font_size?: number;
  points: [number, number][];
  width: number;
}

// ── Layer colours (KiCad standard) ───────────────────────────────────────────

const LAYER_COLORS: Record<string, string> = {
  "F.Cu":          "#C83535",
  "B.Cu":          "#3535C8",
  "In1.Cu":        "#C8A035",
  "In2.Cu":        "#35C8A0",
  "F.Silkscreen":  "#F0F035",
  "B.Silkscreen":  "#3535F0",
  "Edge.Cuts":     "#FFD700",
  "F.Courtyard":   "#FF00FF",
  "B.Courtyard":   "#CC00CC",
  "F.Mask":        "#C83535",
  "B.Mask":        "#3535C8",
  "F.Paste":       "#888888",
  "B.Paste":       "#666666",
  "F.Fab":         "#AAAAAA",
  "B.Fab":         "#888888",
};

const LAYER_RENDER_ORDER = [
  "B.Cu", "In2.Cu", "In1.Cu",
  "F.Cu",
  "B.Mask", "F.Mask",
  "B.Silkscreen", "F.Silkscreen",
  "B.Courtyard", "F.Courtyard",
  "Edge.Cuts",
];

const ALL_TOGGLEABLE_LAYERS = [
  "F.Cu", "B.Cu", "F.Silkscreen", "B.Silkscreen",
  "Edge.Cuts", "F.Courtyard", "B.Courtyard",
];

// ── Props ─────────────────────────────────────────────────────────────────────

interface PcbViewerProps {
  spec: PcbSpec;
  selectedRef: string | null;
  onSelectComponent: (ref: string | null) => void;
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function PcbViewer({ spec, selectedRef, onSelectComponent }: PcbViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [zoom, setZoom] = useState(4.0); // px per mm
  const [pan, setPan] = useState({ x: 20, y: 20 }); // canvas offset in px
  const [visibleLayers, setVisibleLayers] = useState<Set<string>>(
    new Set(ALL_TOGGLEABLE_LAYERS)
  );
  const [hoveredNet, setHoveredNet] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<{ text: string; x: number; y: number } | null>(null);

  const isDragging = useRef(false);
  const lastMouse = useRef({ x: 0, y: 0 });

  // ── Coordinate helpers ──────────────────────────────────────────────────────

  const toCanvas = useCallback(
    (wx: number, wy: number): [number, number] => [
      pan.x + wx * zoom,
      pan.y + wy * zoom,
    ],
    [pan, zoom]
  );

  const toWorld = useCallback(
    (cx: number, cy: number): [number, number] => [
      (cx - pan.x) / zoom,
      (cy - pan.y) / zoom,
    ],
    [pan, zoom]
  );

  // ── Fit to board ────────────────────────────────────────────────────────────

  const fitBoard = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const margin = 40;
    const availW = container.clientWidth - margin * 2;
    const availH = container.clientHeight - margin * 2;
    const zx = availW / spec.board.width;
    const zy = availH / spec.board.height;
    const newZoom = Math.min(zx, zy, 20);
    const boardPxW = spec.board.width * newZoom;
    const boardPxH = spec.board.height * newZoom;
    setPan({
      x: (container.clientWidth - boardPxW) / 2,
      y: (container.clientHeight - boardPxH) / 2,
    });
    setZoom(newZoom);
  }, [spec.board]);

  // Fit on mount and spec change
  useEffect(() => { fitBoard(); }, [fitBoard]);

  // ── Draw ───────────────────────────────────────────────────────────────────

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Background
    ctx.fillStyle = "#1a1a1a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const bw = spec.board.width * zoom;
    const bh = spec.board.height * zoom;
    const [bx, by] = [pan.x, pan.y];

    // Board fill
    ctx.fillStyle = "#1a2e1a";
    const r = (spec.board.corner_radius ?? 0) * zoom;
    if (r > 0) {
      ctx.beginPath();
      ctx.moveTo(bx + r, by);
      ctx.lineTo(bx + bw - r, by);
      ctx.arcTo(bx + bw, by, bx + bw, by + r, r);
      ctx.lineTo(bx + bw, by + bh - r);
      ctx.arcTo(bx + bw, by + bh, bx + bw - r, by + bh, r);
      ctx.lineTo(bx + r, by + bh);
      ctx.arcTo(bx, by + bh, bx, by + bh - r, r);
      ctx.lineTo(bx, by + r);
      ctx.arcTo(bx, by, bx + r, by, r);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillRect(bx, by, bw, bh);
    }

    // Render in layer order
    for (const layerName of LAYER_RENDER_ORDER) {
      if (!visibleLayers.has(layerName)) continue;
      const color = LAYER_COLORS[layerName] ?? "#ffffff";

      // Zones
      if (layerName === "B.Cu" || layerName === "F.Cu" || layerName.includes("In")) {
        for (const zone of spec.zones) {
          if (zone.layer !== layerName) continue;
          if (zone.polygon.length < 3) continue;
          ctx.save();
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = color;
          ctx.beginPath();
          const [zx0, zy0] = toCanvas(zone.polygon[0][0], zone.polygon[0][1]);
          ctx.moveTo(zx0, zy0);
          for (let i = 1; i < zone.polygon.length; i++) {
            const [zxi, zyi] = toCanvas(zone.polygon[i][0], zone.polygon[i][1]);
            ctx.lineTo(zxi, zyi);
          }
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      // Traces
      for (const trace of spec.traces) {
        if (trace.layer !== layerName) continue;
        if (trace.path.length < 2) continue;
        const isHovered = hoveredNet === trace.net;
        const lineWidth = Math.max(trace.width * zoom, 0.5);
        ctx.save();
        ctx.strokeStyle = isHovered ? "#ffffff" : color;
        ctx.lineWidth = lineWidth;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        const [tx0, ty0] = toCanvas(trace.path[0][0], trace.path[0][1]);
        ctx.moveTo(tx0, ty0);
        for (let i = 1; i < trace.path.length; i++) {
          const [txi, tyi] = toCanvas(trace.path[i][0], trace.path[i][1]);
          ctx.lineTo(txi, tyi);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // Vias
    for (const via of spec.vias) {
      const [vx, vy] = toCanvas(via.position[0], via.position[1]);
      const outerR = (via.size / 2) * zoom;
      const innerR = (via.drill / 2) * zoom;
      // Annular ring (copper)
      ctx.beginPath();
      ctx.arc(vx, vy, outerR, 0, Math.PI * 2);
      ctx.fillStyle = LAYER_COLORS["F.Cu"];
      ctx.fill();
      // Drill hole
      ctx.beginPath();
      ctx.arc(vx, vy, Math.max(innerR, 1), 0, Math.PI * 2);
      ctx.fillStyle = "#111111";
      ctx.fill();
    }

    // Components — pads + courtyard + silkscreen
    for (const comp of spec.components) {
      const isSelected = comp.ref === selectedRef;
      const [cx, cy] = toCanvas(comp.position.x, comp.position.y);
      const radians = (comp.rotation * Math.PI) / 180;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(radians);

      // Courtyard
      if (visibleLayers.has(comp.layer === "F.Cu" ? "F.Courtyard" : "B.Courtyard")) {
        if (comp.courtyard.length > 0) {
          const cyColor = isSelected
            ? "#FFFF00"
            : comp.layer === "F.Cu"
            ? LAYER_COLORS["F.Courtyard"]
            : LAYER_COLORS["B.Courtyard"];
          ctx.strokeStyle = cyColor;
          ctx.lineWidth = Math.max(0.5, 0.05 * zoom);
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          const [cx0, cy0] = [comp.courtyard[0][0] * zoom, comp.courtyard[0][1] * zoom];
          ctx.moveTo(cx0, cy0);
          for (let i = 1; i < comp.courtyard.length; i++) {
            ctx.lineTo(comp.courtyard[i][0] * zoom, comp.courtyard[i][1] * zoom);
          }
          ctx.closePath();
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          // Fallback: simple bounding box indicator
          ctx.strokeStyle = isSelected ? "#FFFF00" : "#FF00FF44";
          ctx.lineWidth = 0.5;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(-8 * zoom, -5 * zoom, 16 * zoom, 10 * zoom);
          ctx.setLineDash([]);
        }
      }

      // Silk outline
      if (visibleLayers.has(comp.layer === "F.Cu" ? "F.Silkscreen" : "B.Silkscreen")) {
        ctx.strokeStyle = LAYER_COLORS[comp.layer === "F.Cu" ? "F.Silkscreen" : "B.Silkscreen"];
        ctx.lineWidth = Math.max(0.5, 0.12 * zoom);
        for (const seg of comp.silk_outline) {
          ctx.beginPath();
          ctx.moveTo(seg.x1 * zoom, seg.y1 * zoom);
          ctx.lineTo(seg.x2 * zoom, seg.y2 * zoom);
          ctx.stroke();
        }
      }

      // Pads
      for (const pad of comp.pads) {
        const padLayer = comp.layer === "F.Cu" ? "F.Cu" : "B.Cu";
        if (!visibleLayers.has(padLayer)) continue;
        const px = pad.x * zoom;
        const py = pad.y * zoom;
        const pw = pad.width * zoom;
        const ph = pad.height * zoom;
        const isHovPad = pad.net ? hoveredNet === pad.net : false;
        ctx.fillStyle = isHovPad ? "#ffffff" : (LAYER_COLORS[padLayer] ?? "#C83535");

        if (pad.type === "thru_hole") {
          // Annular ring
          const outerR = Math.max(pw, ph) / 2;
          const drillR = ((pad.drill ?? 0.3) * zoom) / 2;
          ctx.beginPath();
          ctx.arc(px, py, outerR, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(px, py, Math.max(drillR, 1), 0, Math.PI * 2);
          ctx.fillStyle = "#111111";
          ctx.fill();
        } else if (pad.shape === "circle") {
          ctx.beginPath();
          ctx.arc(px, py, pw / 2, 0, Math.PI * 2);
          ctx.fill();
        } else if (pad.shape === "roundrect") {
          const rr = Math.min(pw, ph) * 0.25;
          roundRect(ctx, px - pw / 2, py - ph / 2, pw, ph, rr);
          ctx.fill();
        } else {
          // rect / oval → rect
          ctx.fillRect(px - pw / 2, py - ph / 2, pw, ph);
        }
      }

      // Reference label (at 1.5px minimum zoom)
      if (zoom >= 3 && visibleLayers.has(comp.layer === "F.Cu" ? "F.Silkscreen" : "B.Silkscreen")) {
        ctx.fillStyle = isSelected ? "#FFFF00" : "#F0F035CC";
        ctx.font = `${Math.max(7, zoom * 0.8)}px monospace`;
        ctx.textAlign = "center";
        ctx.fillText(comp.ref, 0, -8);
      }

      ctx.restore();
    }

    // Board outline on top (Edge.Cuts)
    if (visibleLayers.has("Edge.Cuts")) {
      ctx.strokeStyle = LAYER_COLORS["Edge.Cuts"];
      ctx.lineWidth = Math.max(1, 0.05 * zoom);
      ctx.setLineDash([]);
      if (r > 0) {
        ctx.beginPath();
        ctx.moveTo(bx + r, by);
        ctx.lineTo(bx + bw - r, by);
        ctx.arcTo(bx + bw, by, bx + bw, by + r, r);
        ctx.lineTo(bx + bw, by + bh - r);
        ctx.arcTo(bx + bw, by + bh, bx + bw - r, by + bh, r);
        ctx.lineTo(bx + r, by + bh);
        ctx.arcTo(bx, by + bh, bx, by + bh - r, r);
        ctx.lineTo(bx, by + r);
        ctx.arcTo(bx, by, bx + r, by, r);
        ctx.closePath();
        ctx.stroke();
      } else {
        ctx.strokeRect(bx, by, bw, bh);
      }
    }

    // Keepout overlays
    for (const ko of spec.keepouts) {
      if (ko.polygon.length < 3) continue;
      ctx.save();
      ctx.globalAlpha = 0.15;
      ctx.fillStyle = "#FF4444";
      ctx.beginPath();
      const [kx0, ky0] = toCanvas(ko.polygon[0][0], ko.polygon[0][1]);
      ctx.moveTo(kx0, ky0);
      for (let i = 1; i < ko.polygon.length; i++) {
        const [kxi, kyi] = toCanvas(ko.polygon[i][0], ko.polygon[i][1]);
        ctx.lineTo(kxi, kyi);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Tooltip
    if (tooltip) {
      const pad = 5;
      ctx.font = "11px monospace";
      const tw = ctx.measureText(tooltip.text).width;
      ctx.fillStyle = "#000000CC";
      ctx.fillRect(tooltip.x + 10, tooltip.y - 20, tw + pad * 2, 22);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(tooltip.text, tooltip.x + 10 + pad, tooltip.y - 4);
    }
  }, [spec, zoom, pan, visibleLayers, selectedRef, hoveredNet, toCanvas, tooltip]);

  // ── Interaction ────────────────────────────────────────────────────────────

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const rect = canvasRef.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const [wx, wy] = toWorld(mx, my);
    const newZoom = Math.min(Math.max(zoom * factor, 0.5), 80);
    setPan({ x: mx - wx * newZoom, y: my - wy * newZoom });
    setZoom(newZoom);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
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
      setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
      return;
    }

    // Hover: find nearest pad/component
    const [wx, wy] = toWorld(cx, cy);
    for (const comp of spec.components) {
      for (const pad of comp.pads) {
        const padWorldX = comp.position.x + pad.x;
        const padWorldY = comp.position.y + pad.y;
        const dist = Math.hypot(wx - padWorldX, wy - padWorldY);
        if (dist < Math.max(pad.width, 1.5)) {
          if (pad.net) {
            setHoveredNet(pad.net);
            setTooltip({ text: `${comp.ref}.${pad.number} — ${pad.net}`, x: cx, y: cy });
          }
          return;
        }
      }
    }
    setHoveredNet(null);
    setTooltip(null);
  };

  const handleMouseUp = () => { isDragging.current = false; };

  const handleClick = (e: React.MouseEvent) => {
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > 4) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const [wx, wy] = toWorld(e.clientX - rect.left, e.clientY - rect.top);

    // Find clicked component by courtyard bbox or proximity
    for (const comp of [...spec.components].reverse()) {
      const dx = wx - comp.position.x;
      const dy = wy - comp.position.y;
      // Simple proximity: within 8mm of component origin
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
        onSelectComponent(comp.ref === selectedRef ? null : comp.ref);
        return;
      }
    }
    onSelectComponent(null);
  };

  // ── Layer toggles ──────────────────────────────────────────────────────────

  const toggleLayer = (layer: string) => {
    setVisibleLayers((prev) => {
      const next = new Set(prev);
      if (next.has(layer)) next.delete(layer); else next.add(layer);
      return next;
    });
  };

  const setPreset = (preset: "all" | "copper" | "top" | "bottom") => {
    const presets: Record<string, string[]> = {
      all:    ALL_TOGGLEABLE_LAYERS,
      copper: ["F.Cu", "B.Cu", "Edge.Cuts"],
      top:    ["F.Cu", "F.Silkscreen", "F.Courtyard", "Edge.Cuts"],
      bottom: ["B.Cu", "B.Silkscreen", "B.Courtyard", "Edge.Cuts"],
    };
    setVisibleLayers(new Set(presets[preset]));
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  const selectedComp = spec.components.find((c) => c.ref === selectedRef) ?? null;

  return (
    <div className="pcb-viewer" ref={containerRef}>
      {/* Toolbar */}
      <div className="pcb-viewer-toolbar">
        <button className="btn btn-xs btn-secondary" onClick={() => setZoom((z) => Math.min(z * 1.3, 80))}>+</button>
        <button className="btn btn-xs btn-secondary" onClick={() => setZoom((z) => Math.max(z * 0.77, 0.5))}>−</button>
        <button className="btn btn-xs btn-secondary" onClick={fitBoard}>Fit</button>
        <span className="pcb-zoom-label">{zoom.toFixed(1)}×</span>
        <div className="pcb-layer-presets">
          <button className="pcb-preset-btn" onClick={() => setPreset("all")}>All</button>
          <button className="pcb-preset-btn" onClick={() => setPreset("copper")}>Cu</button>
          <button className="pcb-preset-btn" onClick={() => setPreset("top")}>Top</button>
          <button className="pcb-preset-btn" onClick={() => setPreset("bottom")}>Bot</button>
        </div>
        <div className="pcb-layer-toggles">
          {ALL_TOGGLEABLE_LAYERS.map((layer) => (
            <button
              key={layer}
              className={`pcb-layer-toggle ${visibleLayers.has(layer) ? "active" : ""}`}
              onClick={() => toggleLayer(layer)}
              title={layer}
            >
              <span
                className="pcb-layer-dot"
                style={{ background: LAYER_COLORS[layer] ?? "#aaa" }}
              />
              {layer.replace("F.", "↑").replace("B.", "↓")}
            </button>
          ))}
        </div>
      </div>

      {/* Canvas */}
      <canvas
        ref={canvasRef}
        className="pcb-canvas"
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onClick={handleClick}
      />

      {/* Board stats overlay */}
      <div className="pcb-stats-overlay">
        <span>{spec.board.width}×{spec.board.height} mm</span>
        <span>{spec.stack_up.layer_count}L {spec.stack_up.material}</span>
        <span>{spec.components.length} comp</span>
        <span>{spec.traces.length} traces</span>
      </div>

      {/* Component info panel */}
      {selectedComp && (
        <div className="pcb-component-info">
          <div className="pcb-comp-info-header">
            <strong>{selectedComp.ref}</strong>
            <span className="pcb-comp-value">{selectedComp.value}</span>
            <button className="pcb-comp-close" onClick={() => onSelectComponent(null)}>×</button>
          </div>
          <div className="pcb-comp-detail">
            <span className="pcb-comp-label">Footprint</span>
            <span>{selectedComp.footprint}</span>
          </div>
          <div className="pcb-comp-detail">
            <span className="pcb-comp-label">Layer</span>
            <span>{selectedComp.layer}</span>
          </div>
          <div className="pcb-comp-detail">
            <span className="pcb-comp-label">Position</span>
            <span>({selectedComp.position.x.toFixed(2)}, {selectedComp.position.y.toFixed(2)}) mm</span>
          </div>
          <div className="pcb-comp-detail">
            <span className="pcb-comp-label">Rotation</span>
            <span>{selectedComp.rotation}°</span>
          </div>
          {selectedComp.pads.length > 0 && (
            <div className="pcb-comp-nets">
              <span className="pcb-comp-label">Nets</span>
              <div className="pcb-comp-net-list">
                {selectedComp.pads.filter((p) => p.net).map((p) => (
                  <span
                    key={p.number}
                    className="pcb-net-chip"
                    onMouseEnter={() => setHoveredNet(p.net!)}
                    onMouseLeave={() => setHoveredNet(null)}
                  >
                    {p.number}:{p.net}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Canvas helpers ────────────────────────────────────────────────────────────

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number,
  w: number, h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}
