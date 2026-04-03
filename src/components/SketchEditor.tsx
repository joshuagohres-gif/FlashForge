import React, { useState, useCallback, useRef, useEffect } from "react";

// ── Sketch Data Types ──
export interface SketchPoint { x: number; y: number; }
export interface SketchElement {
  id: string;
  type: "line" | "rect" | "circle" | "arc" | "polygon" | "spline";
  points: SketchPoint[];
  construction: boolean;
  params?: Record<string, number>;
}
export interface SketchData {
  elements: SketchElement[];
  plane: "XY" | "XZ" | "YZ" | "face";
  gridSize: number;
  facePlane?: { origin: number[]; normal: number[]; xAxis: number[]; opIndex: number; faceOutline?: number[][] };
}

export interface SketchDimension {
  id: string;
  type: "linear" | "horizontal" | "vertical" | "radius" | "diameter" | "angle";
  elementId: string;
  param?: string;        // which param this constrains
  value: number;
  offsetPx: number;      // pixel offset for the dimension line from geometry
  dragging?: boolean;
}

type Tool = "select" | "line" | "rect" | "circle" | "arc" | "polygon" | "spline";

interface SketchEditorProps {
  onProfileReady?: (profile: number[][], plane?: SketchData["plane"], facePlane?: SketchData["facePlane"]) => void;
  onSketchChange?: (sketch: SketchData) => void;
  initialSketch?: SketchData;
  facePlane?: { origin: number[]; normal: number[]; xAxis: number[]; opIndex: number; faceOutline?: number[][] };
}

let sketchIdCounter = 0;
const nextId = () => `sk-${++sketchIdCounter}`;

export function extractProfiles(elements: SketchElement[]): number[][][] {
  const profiles: number[][][] = [];
  const nonConstruction = elements.filter((e) => !e.construction);

  for (const el of nonConstruction) {
    switch (el.type) {
      case "line": {
        if (el.points.length >= 2) {
          profiles.push(el.points.map((p) => [p.x, p.y]));
        }
        break;
      }
      case "rect": {
        if (el.points.length >= 2) {
          const [a, b] = el.points;
          profiles.push([
            [a.x, a.y], [b.x, a.y], [b.x, b.y], [a.x, b.y], [a.x, a.y],
          ]);
        }
        break;
      }
      case "circle": {
        if (el.points.length >= 1 && el.params?.radius) {
          const c = el.points[0];
          const r = el.params.radius;
          const n = 64;
          const pts: number[][] = [];
          for (let i = 0; i <= n; i++) {
            const angle = (i / n) * Math.PI * 2;
            pts.push([c.x + Math.cos(angle) * r, c.y + Math.sin(angle) * r]);
          }
          profiles.push(pts);
        }
        break;
      }
      case "arc": {
        if (el.points.length >= 2 && el.params?.radius) {
          const [start, end] = el.points;
          const r = el.params.radius;
          const cx = (start.x + end.x) / 2;
          const cy = (start.y + end.y) / 2;
          const startAngle = Math.atan2(start.y - cy, start.x - cx);
          const endAngle = Math.atan2(end.y - cy, end.x - cx);
          const n = 32;
          const pts: number[][] = [];
          for (let i = 0; i <= n; i++) {
            const t = i / n;
            const angle = startAngle + t * (endAngle - startAngle);
            pts.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
          }
          profiles.push(pts);
        }
        break;
      }
      case "polygon": {
        if (el.points.length >= 1 && el.params?.sides && el.params?.radius) {
          const c = el.points[0];
          const r = el.params.radius;
          const sides = el.params.sides;
          const pts: number[][] = [];
          for (let i = 0; i <= sides; i++) {
            const angle = (i / sides) * Math.PI * 2 - Math.PI / 2;
            pts.push([c.x + Math.cos(angle) * r, c.y + Math.sin(angle) * r]);
          }
          profiles.push(pts);
        }
        break;
      }
      case "spline": {
        if (el.points.length >= 2) {
          profiles.push(el.points.map((p) => [p.x, p.y]));
        }
        break;
      }
    }
  }
  return profiles;
}

export default function SketchEditor({ onProfileReady, onSketchChange, initialSketch, facePlane }: SketchEditorProps) {
  const [elements, setElements] = useState<SketchElement[]>(initialSketch?.elements || []);
  const [tool, setTool] = useState<Tool>("select");
  const [gridSize, setGridSize] = useState(initialSketch?.gridSize || 5);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [snapToPoint, setSnapToPoint] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  const [plane, setPlane] = useState<"XY" | "XZ" | "YZ" | "face">(initialSketch?.plane || "XY");
  const [construction, setConstruction] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawingPoints, setDrawingPoints] = useState<SketchPoint[]>([]);
  const [mousePos, setMousePos] = useState<SketchPoint>({ x: 0, y: 0 });
  const [pan, setPan] = useState({ x: 300, y: 250 });
  const [zoom, setZoom] = useState(3); // pixels per mm
  const [isPanning, setIsPanning] = useState(false);
  const panStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const [polygonSides, setPolygonSides] = useState(6);
  const [undoStack, setUndoStack] = useState<SketchElement[][]>([]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [editingDim, setEditingDim] = useState<{ id: string; param: string } | null>(null);
  const [dimInput, setDimInput] = useState("");
  const [dimensions, setDimensions] = useState<SketchDimension[]>([]);
  const [dimTool, setDimTool] = useState(false); // dimension mode
  const [draggingDim, setDraggingDim] = useState<string | null>(null);

  // Apply face plane if provided
  useEffect(() => {
    if (facePlane) {
      setPlane("face" as any);
    }
  }, [facePlane]);

  // ── Coordinate conversion ──
  const screenToSketch = useCallback((sx: number, sy: number): SketchPoint => {
    const x = (sx - pan.x) / zoom;
    const y = -(sy - pan.y) / zoom; // flip Y for math coords
    return { x, y };
  }, [pan, zoom]);

  const sketchToScreen = useCallback((p: SketchPoint) => ({
    x: p.x * zoom + pan.x,
    y: -p.y * zoom + pan.y,
  }), [pan, zoom]);

  const snap = useCallback((p: SketchPoint): SketchPoint => {
    let { x, y } = p;

    // Snap to existing points
    if (snapToPoint) {
      for (const el of elements) {
        for (const ep of el.points) {
          const dx = ep.x - x, dy = ep.y - y;
          if (Math.sqrt(dx * dx + dy * dy) < gridSize * 0.8) {
            return { x: ep.x, y: ep.y };
          }
        }
      }
    }

    // Snap to grid
    if (snapToGrid) {
      x = Math.round(x / gridSize) * gridSize;
      y = Math.round(y / gridSize) * gridSize;
    }
    return { x, y };
  }, [elements, snapToGrid, snapToPoint, gridSize]);

  // ── Notify changes ──
  useEffect(() => {
    onSketchChange?.({ elements, plane, gridSize });
  }, [elements, plane, gridSize]);

  // ── Mouse handlers ──
  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;

    if (isPanning) {
      setPan({
        x: panStart.current.panX + (e.clientX - panStart.current.x),
        y: panStart.current.panY + (e.clientY - panStart.current.y),
      });
      return;
    }

    const raw = screenToSketch(e.clientX - rect.left, e.clientY - rect.top);
    setMousePos(snap(raw));
  }, [isPanning, screenToSketch, snap]);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      setIsPanning(true);
      panStart.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
      return;
    }
    if (e.button !== 0 || tool === "select") return;

    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const raw = screenToSketch(e.clientX - rect.left, e.clientY - rect.top);
    const pt = snap(raw);

    if (tool === "rect") {
      if (drawingPoints.length === 0) {
        setDrawingPoints([pt]);
      } else {
        finishShape([drawingPoints[0], pt]);
      }
    } else if (tool === "circle") {
      if (drawingPoints.length === 0) {
        setDrawingPoints([pt]);
      } else {
        const center = drawingPoints[0];
        const dx = pt.x - center.x, dy = pt.y - center.y;
        const radius = Math.sqrt(dx * dx + dy * dy);
        if (radius > 0.01) {
          finishShape([center], { radius });
        }
      }
    } else if (tool === "line" || tool === "spline") {
      // Double-click or close to first point finishes
      if (drawingPoints.length > 0) {
        const first = drawingPoints[0];
        const dx = pt.x - first.x, dy = pt.y - first.y;
        if (drawingPoints.length >= 2 && Math.sqrt(dx * dx + dy * dy) < gridSize * 1.2) {
          finishShape([...drawingPoints, first]); // close the path
          return;
        }
      }
      setDrawingPoints((prev) => [...prev, pt]);
    } else if (tool === "polygon") {
      if (drawingPoints.length === 0) {
        setDrawingPoints([pt]);
      } else {
        const center = drawingPoints[0];
        const dx = pt.x - center.x, dy = pt.y - center.y;
        const radius = Math.sqrt(dx * dx + dy * dy);
        finishShape([center], { sides: polygonSides, radius });
      }
    } else if (tool === "arc") {
      if (drawingPoints.length < 2) {
        setDrawingPoints((prev) => [...prev, pt]);
      }
      if (drawingPoints.length === 1) {
        const start = drawingPoints[0];
        const dx = pt.x - start.x, dy = pt.y - start.y;
        const radius = Math.sqrt(dx * dx + dy * dy) / 2;
        finishShape([start, pt], { radius });
      }
    }
  }, [tool, drawingPoints, snap, screenToSketch, pan, gridSize, polygonSides]);

  const handleMouseUp = useCallback(() => { setIsPanning(false); }, []);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const newZoom = Math.max(0.5, Math.min(20, zoom * (e.deltaY > 0 ? 0.9 : 1.1)));
    // Zoom toward cursor
    const factor = newZoom / zoom;
    setPan({
      x: mx - (mx - pan.x) * factor,
      y: my - (my - pan.y) * factor,
    });
    setZoom(newZoom);
  }, [zoom, pan]);

  const handleDoubleClick = useCallback(() => {
    if ((tool === "line" || tool === "spline") && drawingPoints.length >= 2) {
      finishShape(drawingPoints);
    }
  }, [tool, drawingPoints]);

  // ── Finish shape ──
  const finishShape = useCallback((points: SketchPoint[], params?: Record<string, number>) => {
    setUndoStack((prev) => [...prev, elements].slice(-30));
    const newEl: SketchElement = {
      id: nextId(),
      type: tool as SketchElement["type"],
      points,
      construction,
      params,
    };
    setElements((prev) => [...prev, newEl]);
    setDrawingPoints([]);
  }, [tool, construction, elements]);

  // ── Actions ──
  const undo = useCallback(() => {
    if (undoStack.length === 0) return;
    setElements(undoStack[undoStack.length - 1]);
    setUndoStack((prev) => prev.slice(0, -1));
  }, [undoStack]);

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    setUndoStack((prev) => [...prev, elements].slice(-30));
    setElements((prev) => prev.filter((e) => e.id !== selectedId));
    setSelectedId(null);
  }, [selectedId, elements]);

  const clearAll = useCallback(() => {
    setUndoStack((prev) => [...prev, elements].slice(-30));
    setElements([]);
    setDrawingPoints([]);
    setSelectedId(null);
  }, [elements]);

  const cancelDraw = useCallback(() => { setDrawingPoints([]); }, []);

  const useProfile = useCallback(() => {
    const profiles = extractProfiles(elements);
    if (profiles.length > 0 && onProfileReady) {
      const longest = profiles.reduce((a, b) => a.length > b.length ? a : b, profiles[0]);
      const currentPlane = facePlane ? "face" as const : plane;
      onProfileReady(longest, currentPlane, facePlane || undefined);
    }
  }, [elements, onProfileReady, plane, facePlane]);

  // ── Keyboard ──
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { cancelDraw(); setTool("select"); }
      if (e.key === "Delete" || e.key === "Backspace") deleteSelected();
      if (e.key === "z" && e.ctrlKey) undo();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [cancelDraw, deleteSelected, undo]);

  // ── Dimension editing ──
  const applyDimension = useCallback(() => {
    if (!editingDim) return;
    const val = parseFloat(dimInput);
    if (isNaN(val) || val <= 0) { setEditingDim(null); return; }
    setElements((prev) => prev.map((el) => {
      if (el.id !== editingDim.id) return el;
      if (editingDim.param === "length" && el.type === "line" && el.points.length >= 2) {
        const [a, b] = el.points;
        const dx = b.x - a.x, dy = b.y - a.y;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len === 0) return el;
        const scale = val / len;
        return { ...el, points: [a, { x: a.x + dx * scale, y: a.y + dy * scale }, ...el.points.slice(2)] };
      }
      if (editingDim.param === "radius") {
        return { ...el, params: { ...el.params, radius: val } };
      }
      if (editingDim.param === "width" && el.type === "rect" && el.points.length >= 2) {
        const [a] = el.points;
        return { ...el, points: [a, { x: a.x + val, y: el.points[1].y }] };
      }
      if (editingDim.param === "height" && el.type === "rect" && el.points.length >= 2) {
        const [a] = el.points;
        return { ...el, points: [a, { x: el.points[1].x, y: a.y + val }] };
      }
      return el;
    }));
    setEditingDim(null);
  }, [editingDim, dimInput]);

  // ── Rendering helpers ──
  const renderGrid = () => {
    const lines: React.JSX.Element[] = [];
    const extent = 500; // mm
    const step = gridSize;
    for (let v = -extent; v <= extent; v += step) {
      const s1 = sketchToScreen({ x: v, y: -extent });
      const s2 = sketchToScreen({ x: v, y: extent });
      lines.push(<line key={`gv${v}`} x1={s1.x} y1={s1.y} x2={s2.x} y2={s2.y}
        stroke={v === 0 ? "#334" : "#1a1e24"} strokeWidth={v === 0 ? 1.5 : 0.5} />);
      const s3 = sketchToScreen({ x: -extent, y: v });
      const s4 = sketchToScreen({ x: extent, y: v });
      lines.push(<line key={`gh${v}`} x1={s3.x} y1={s3.y} x2={s4.x} y2={s4.y}
        stroke={v === 0 ? "#334" : "#1a1e24"} strokeWidth={v === 0 ? 1.5 : 0.5} />);
    }
    return lines;
  };

  const renderElement = (el: SketchElement) => {
    const isSelected = el.id === selectedId;
    const stroke = el.construction ? "#665522" : isSelected ? "#58a6ff" : "#4488cc";
    const dash = el.construction ? "6 3" : "none";
    const sw = isSelected ? 2.5 : 1.5;

    switch (el.type) {
      case "line":
      case "spline": {
        if (el.points.length < 2) return null;
        const d = el.points.map((p, i) => {
          const s = sketchToScreen(p);
          return `${i === 0 ? "M" : "L"} ${s.x} ${s.y}`;
        }).join(" ");
        return (
          <g key={el.id} onClick={(e) => { e.stopPropagation(); setSelectedId(el.id); }}>
            <path d={d} fill="none" stroke="transparent" strokeWidth={10} style={{ cursor: "pointer" }} />
            <path d={d} fill="none" stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />
            {el.points.map((p, i) => {
              const s = sketchToScreen(p);
              return <circle key={i} cx={s.x} cy={s.y} r={3} fill={stroke} />;
            })}
            {showDimensions && el.points.length >= 2 && (() => {
              const segs: React.JSX.Element[] = [];
              for (let j = 0; j < el.points.length - 1; j++) {
                const len = Math.sqrt(
                  Math.pow(el.points[j+1].x - el.points[j].x, 2) +
                  Math.pow(el.points[j+1].y - el.points[j].y, 2)
                );
                if (len > 0.1) {
                  segs.push(renderLinearDimension(
                    el.id, `seg_${j}`, el.points[j], el.points[j+1], len, "aligned", DIM_OFFSET
                  )!);
                }
              }
              return segs;
            })()}
          </g>
        );
      }
      case "rect": {
        if (el.points.length < 2) return null;
        const [a, b] = el.points;
        const corners = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a];
        const d = corners.map((p, i) => {
          const s = sketchToScreen(p);
          return `${i === 0 ? "M" : "L"} ${s.x} ${s.y}`;
        }).join(" ") + " Z";
        return (
          <g key={el.id} onClick={(e) => { e.stopPropagation(); setSelectedId(el.id); }}>
            <path d={d} fill="rgba(68,136,204,0.06)" stroke={stroke} strokeWidth={sw} strokeDasharray={dash} style={{ cursor: "pointer" }} />
            {showDimensions && (
              <>
                {renderLinearDimension(el.id, "width", a, { x: b.x, y: a.y }, Math.abs(b.x - a.x), "horizontal", -DIM_OFFSET)}
                {renderLinearDimension(el.id, "height", { x: b.x, y: a.y }, b, Math.abs(b.y - a.y), "vertical", DIM_OFFSET)}
              </>
            )}
          </g>
        );
      }
      case "circle": {
        if (!el.points[0] || !el.params?.radius) return null;
        const s = sketchToScreen(el.points[0]);
        const r = el.params.radius * zoom;
        return (
          <g key={el.id} onClick={(e) => { e.stopPropagation(); setSelectedId(el.id); }}>
            <circle cx={s.x} cy={s.y} r={r} fill="rgba(68,136,204,0.06)" stroke={stroke}
              strokeWidth={sw} strokeDasharray={dash} style={{ cursor: "pointer" }} />
            <circle cx={s.x} cy={s.y} r={3} fill={stroke} />
            {showDimensions && (
              renderRadiusDimension(el.id, el.points[0], el.params.radius)
            )}
          </g>
        );
      }
      case "polygon": {
        if (!el.points[0] || !el.params?.sides || !el.params?.radius) return null;
        const c = el.points[0];
        const r = el.params.radius;
        const sides = el.params.sides;
        const pts: SketchPoint[] = [];
        for (let i = 0; i <= sides; i++) {
          const angle = (i / sides) * Math.PI * 2 - Math.PI / 2;
          pts.push({ x: c.x + Math.cos(angle) * r, y: c.y + Math.sin(angle) * r });
        }
        const d = pts.map((p, i) => {
          const s = sketchToScreen(p);
          return `${i === 0 ? "M" : "L"} ${s.x} ${s.y}`;
        }).join(" ") + " Z";
        return (
          <g key={el.id} onClick={(e) => { e.stopPropagation(); setSelectedId(el.id); }}>
            <path d={d} fill="rgba(68,136,204,0.06)" stroke={stroke} strokeWidth={sw} strokeDasharray={dash} style={{ cursor: "pointer" }} />
            <circle cx={sketchToScreen(c).x} cy={sketchToScreen(c).y} r={3} fill={stroke} />
            {showDimensions && el.params?.radius && renderRadiusDimension(el.id, c, el.params.radius)}
          </g>
        );
      }
      case "arc": {
        if (el.points.length < 2 || !el.params?.radius) return null;
        const [start, end] = el.points;
        const s1 = sketchToScreen(start), s2 = sketchToScreen(end);
        const r = el.params.radius * zoom;
        return (
          <g key={el.id} onClick={(e) => { e.stopPropagation(); setSelectedId(el.id); }}>
            <path d={`M ${s1.x} ${s1.y} A ${r} ${r} 0 0 1 ${s2.x} ${s2.y}`}
              fill="none" stroke={stroke} strokeWidth={sw} strokeDasharray={dash} style={{ cursor: "pointer" }} />
          </g>
        );
      }
      default: return null;
    }
  };

  // ── ISO/ASME-style dimension rendering ──
  const ARROW_SIZE = 8; // px
  const DIM_OFFSET = 25; // px default offset from geometry
  const EXT_GAP = 3; // px gap from geometry to extension line
  const EXT_OVERSHOOT = 4; // px extension line past dimension line

  const renderArrowhead = (x: number, y: number, angle: number, color: string) => {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const x1 = x - ARROW_SIZE * cos + ARROW_SIZE * 0.35 * sin;
    const y1 = y - ARROW_SIZE * sin - ARROW_SIZE * 0.35 * cos;
    const x2 = x - ARROW_SIZE * cos - ARROW_SIZE * 0.35 * sin;
    const y2 = y - ARROW_SIZE * sin + ARROW_SIZE * 0.35 * cos;
    return <polygon points={`${x},${y} ${x1},${y1} ${x2},${y2}`} fill={color} />;
  };

  const renderLinearDimension = (
    elId: string, param: string, from: SketchPoint, to: SketchPoint,
    value: number, direction: "aligned" | "horizontal" | "vertical",
    customOffset?: number
  ) => {
    const sf = sketchToScreen(from), st = sketchToScreen(to);
    const offset = customOffset ?? DIM_OFFSET;
    const dimColor = "#c0a040";
    const isEditing = editingDim?.id === elId && editingDim?.param === param;

    let dx: number, dy: number, nx: number, ny: number;
    if (direction === "horizontal") {
      dx = 1; dy = 0; nx = 0; ny = -1;
    } else if (direction === "vertical") {
      dx = 0; dy = 1; nx = -1; ny = 0;
    } else {
      dx = st.x - sf.x; dy = st.y - sf.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1) return null;
      dx /= len; dy /= len;
      nx = -dy; ny = dx;
    }

    // Dimension line endpoints (offset from geometry along normal)
    const d1x = sf.x + nx * offset, d1y = sf.y + ny * offset;
    const d2x = st.x + nx * offset, d2y = st.y + ny * offset;

    // Extension line endpoints
    const ext1Start = { x: sf.x + nx * EXT_GAP, y: sf.y + ny * EXT_GAP };
    const ext1End = { x: d1x + nx * EXT_OVERSHOOT, y: d1y + ny * EXT_OVERSHOOT };
    const ext2Start = { x: st.x + nx * EXT_GAP, y: st.y + ny * EXT_GAP };
    const ext2End = { x: d2x + nx * EXT_OVERSHOOT, y: d2y + ny * EXT_OVERSHOOT };

    // Midpoint for text
    const mx = (d1x + d2x) / 2, my = (d1y + d2y) / 2;

    // Arrow angles
    const arrowAngle1 = Math.atan2(d2y - d1y, d2x - d1x);
    const arrowAngle2 = arrowAngle1 + Math.PI;

    const textStr = value.toFixed(value < 1 ? 2 : 1);

    return (
      <g className="sketch-dimension" key={`dim-${elId}-${param}`}
        onClick={(e) => {
          e.stopPropagation();
          setEditingDim({ id: elId, param });
          setDimInput(String(value.toFixed(2)));
        }}
        style={{ cursor: "pointer" }}>
        {/* Extension lines */}
        <line x1={ext1Start.x} y1={ext1Start.y} x2={ext1End.x} y2={ext1End.y}
          stroke={dimColor} strokeWidth={0.7} opacity={0.7} />
        <line x1={ext2Start.x} y1={ext2Start.y} x2={ext2End.x} y2={ext2End.y}
          stroke={dimColor} strokeWidth={0.7} opacity={0.7} />
        {/* Dimension line (two halves with gap for text) */}
        <line x1={d1x} y1={d1y} x2={mx - 18} y2={my + (d1y === d2y ? 0 : (my - d1y) * 18 / (mx - d1x || 1))}
          stroke={dimColor} strokeWidth={0.8} />
        <line x1={mx + 18} y1={my + (d1y === d2y ? 0 : 0)} x2={d2x} y2={d2y}
          stroke={dimColor} strokeWidth={0.8} />
        {/* Arrowheads */}
        {renderArrowhead(d1x, d1y, arrowAngle1, dimColor)}
        {renderArrowhead(d2x, d2y, arrowAngle2, dimColor)}
        {/* Background rect for text */}
        <rect x={mx - 20} y={my - 8} width={40} height={14} rx={2}
          fill="#0d1117" opacity={0.85} />
        {/* Dimension text */}
        <text x={mx} y={my + 3} fontSize={10} fill={isEditing ? "#58a6ff" : dimColor}
          fontFamily="monospace" fontWeight={500} textAnchor="middle"
          style={{ pointerEvents: "none" }}>
          {textStr}
        </text>
      </g>
    );
  };

  const renderRadiusDimension = (elId: string, center: SketchPoint, radius: number) => {
    const sc = sketchToScreen(center);
    const r = radius * zoom;
    const dimColor = "#c0a040";
    const isEditing = editingDim?.id === elId && editingDim?.param === "radius";
    // Leader line from center to edge at 45 degrees
    const angle = -Math.PI / 4;
    const ex = sc.x + Math.cos(angle) * r;
    const ey = sc.y + Math.sin(angle) * r;
    const textX = sc.x + Math.cos(angle) * (r * 0.5 + 15);
    const textY = sc.y + Math.sin(angle) * (r * 0.5 + 15);
    const textStr = `R${radius.toFixed(radius < 1 ? 2 : 1)}`;
    return (
      <g className="sketch-dimension" key={`dim-${elId}-radius`}
        onClick={(e) => {
          e.stopPropagation();
          setEditingDim({ id: elId, param: "radius" });
          setDimInput(String(radius.toFixed(2)));
        }}
        style={{ cursor: "pointer" }}>
        {/* Leader line */}
        <line x1={sc.x} y1={sc.y} x2={ex} y2={ey}
          stroke={dimColor} strokeWidth={0.8} />
        {/* Arrow at circle edge */}
        {renderArrowhead(ex, ey, angle + Math.PI, dimColor)}
        {/* Center mark */}
        <line x1={sc.x - 4} y1={sc.y} x2={sc.x + 4} y2={sc.y} stroke={dimColor} strokeWidth={0.7} />
        <line x1={sc.x} y1={sc.y - 4} x2={sc.x} y2={sc.y + 4} stroke={dimColor} strokeWidth={0.7} />
        {/* Background + text */}
        <rect x={textX - 16} y={textY - 8} width={32 + textStr.length * 4} height={14} rx={2}
          fill="#0d1117" opacity={0.85} />
        <text x={textX} y={textY + 3} fontSize={10} fill={isEditing ? "#58a6ff" : dimColor}
          fontFamily="monospace" fontWeight={500} textAnchor="middle">
          {textStr}
        </text>
      </g>
    );
  };

  const renderAngleDimension = (elId: string, vertex: SketchPoint, p1: SketchPoint, p2: SketchPoint) => {
    const sv = sketchToScreen(vertex);
    const s1 = sketchToScreen(p1);
    const s2 = sketchToScreen(p2);
    const dimColor = "#c0a040";
    const a1 = Math.atan2(s1.y - sv.y, s1.x - sv.x);
    const a2 = Math.atan2(s2.y - sv.y, s2.x - sv.x);
    let angle = ((a2 - a1) * 180) / Math.PI;
    if (angle < 0) angle += 360;
    if (angle > 180) angle = 360 - angle;
    const r = 30; // arc radius in pixels
    const midAngle = (a1 + a2) / 2;
    const largeArc = Math.abs(a2 - a1) > Math.PI ? 1 : 0;
    const arcX1 = sv.x + Math.cos(a1) * r;
    const arcY1 = sv.y + Math.sin(a1) * r;
    const arcX2 = sv.x + Math.cos(a2) * r;
    const arcY2 = sv.y + Math.sin(a2) * r;
    const textX = sv.x + Math.cos(midAngle) * (r + 12);
    const textY = sv.y + Math.sin(midAngle) * (r + 12);
    return (
      <g className="sketch-dimension" key={`dim-${elId}-angle`}>
        <path d={`M ${arcX1} ${arcY1} A ${r} ${r} 0 ${largeArc} 1 ${arcX2} ${arcY2}`}
          fill="none" stroke={dimColor} strokeWidth={0.8} />
        <text x={textX} y={textY + 3} fontSize={9} fill={dimColor}
          fontFamily="monospace" textAnchor="middle">{angle.toFixed(1)}°</text>
      </g>
    );
  };

  // Preview shape while drawing
  const renderPreview = () => {
    if (drawingPoints.length === 0) return null;
    const lastPt = drawingPoints[drawingPoints.length - 1];
    const ms = sketchToScreen(mousePos);

    if (tool === "line" || tool === "spline") {
      const allPts = [...drawingPoints, mousePos];
      const d = allPts.map((p, i) => {
        const s = sketchToScreen(p);
        return `${i === 0 ? "M" : "L"} ${s.x} ${s.y}`;
      }).join(" ");
      return (
        <g>
          <path d={d} fill="none" stroke="#58a6ff" strokeWidth={1} strokeDasharray="4 3" opacity={0.7} />
          {allPts.map((p, i) => {
            const s = sketchToScreen(p);
            return <circle key={i} cx={s.x} cy={s.y} r={2.5} fill="#58a6ff" opacity={0.7} />;
          })}
        </g>
      );
    }
    if (tool === "rect") {
      const a = sketchToScreen(drawingPoints[0]);
      const w = ms.x - a.x, h = ms.y - a.y;
      return <rect x={Math.min(a.x, ms.x)} y={Math.min(a.y, ms.y)} width={Math.abs(w)} height={Math.abs(h)}
        fill="rgba(88,166,255,0.06)" stroke="#58a6ff" strokeWidth={1} strokeDasharray="4 3" />;
    }
    if (tool === "circle") {
      const c = sketchToScreen(drawingPoints[0]);
      const dx = ms.x - c.x, dy = ms.y - c.y;
      const r = Math.sqrt(dx * dx + dy * dy);
      return <circle cx={c.x} cy={c.y} r={r} fill="rgba(88,166,255,0.06)" stroke="#58a6ff"
        strokeWidth={1} strokeDasharray="4 3" />;
    }
    if (tool === "polygon") {
      const c = sketchToScreen(drawingPoints[0]);
      const dx = ms.x - c.x, dy = ms.y - c.y;
      const r = Math.sqrt(dx * dx + dy * dy);
      const pts: string[] = [];
      for (let i = 0; i <= polygonSides; i++) {
        const angle = (i / polygonSides) * Math.PI * 2 - Math.PI / 2;
        pts.push(`${c.x + Math.cos(angle) * r},${c.y - Math.sin(angle) * r}`);
      }
      return <polygon points={pts.join(" ")} fill="rgba(88,166,255,0.06)" stroke="#58a6ff"
        strokeWidth={1} strokeDasharray="4 3" />;
    }
    return null;
  };

  // Cursor crosshair
  const cursorScreen = sketchToScreen(mousePos);

  const profiles = extractProfiles(elements);
  const hasProfile = profiles.length > 0;

  return (
    <div className="sketch-editor">
      {/* Toolbar */}
      <div className="sketch-toolbar">
        <div className="sketch-toolbar-group">
          {([["select", "Sel"], ["line", "Line"], ["rect", "Rect"], ["circle", "Circ"], ["arc", "Arc"], ["polygon", "Poly"], ["spline", "Spline"]] as [Tool, string][]).map(([t, label]) => (
            <button key={t} className={`sketch-tool-btn ${tool === t ? "active" : ""}`}
              onClick={() => { setTool(t); setDrawingPoints([]); }}>{label}</button>
          ))}
        </div>
        <span className="sketch-toolbar-sep" />
        {tool === "polygon" && (
          <div className="sketch-sides-input">
            <label>Sides</label>
            <input type="number" min={3} max={32} value={polygonSides}
              onChange={(e) => setPolygonSides(Math.max(3, Math.min(32, parseInt(e.target.value) || 6)))} />
          </div>
        )}
        <button className={`sketch-tool-btn ${dimTool ? "active" : ""}`}
          onClick={() => setDimTool(!dimTool)} title="Add dimension constraint">Dim</button>
        <button className={`sketch-tool-btn ${construction ? "active" : ""}`}
          onClick={() => setConstruction(!construction)} title="Construction geometry">Const</button>
        <button className={`sketch-tool-btn ${snapToGrid ? "active" : ""}`}
          onClick={() => setSnapToGrid(!snapToGrid)}>Snap</button>
        <button className={`sketch-tool-btn ${showDimensions ? "active" : ""}`}
          onClick={() => setShowDimensions(!showDimensions)}>Dims</button>
        <span className="sketch-toolbar-sep" />
        <select className="sketch-plane-select" value={facePlane ? "face" : plane} onChange={(e) => setPlane(e.target.value as any)}
          disabled={!!facePlane}>
          <option value="XY">XY Plane</option>
          <option value="XZ">XZ Plane</option>
          <option value="YZ">YZ Plane</option>
          {facePlane && <option value="face">Face #{facePlane.opIndex}</option>}
        </select>
        <select className="sketch-grid-select" value={gridSize} onChange={(e) => setGridSize(Number(e.target.value))}>
          <option value={1}>1mm</option>
          <option value={2}>2mm</option>
          <option value={5}>5mm</option>
          <option value={10}>10mm</option>
          <option value={25}>25mm</option>
        </select>
        <span className="sketch-toolbar-sep" />
        <button className="sketch-tool-btn" onClick={undo} title="Undo (Ctrl+Z)">Undo</button>
        <button className="sketch-tool-btn" onClick={clearAll}>Clear</button>
        {hasProfile && (
          <button className="sketch-tool-btn sketch-use-btn" onClick={useProfile}>
            Use Profile ({profiles.length})
          </button>
        )}
      </div>

      {/* Status bar */}
      <div className="sketch-status">
        <span>X: {mousePos.x.toFixed(1)}</span>
        <span>Y: {mousePos.y.toFixed(1)}</span>
        <span>{elements.length} elements</span>
        <span>{profiles.length} profiles</span>
        {facePlane && <span className="sketch-face-label">Face #{facePlane.opIndex}</span>}
        {drawingPoints.length > 0 && <span className="sketch-drawing-hint">
          {tool === "line" || tool === "spline" ? "Click to add points, double-click or close to finish" :
           tool === "rect" || tool === "circle" ? "Click to set second corner/radius" :
           tool === "polygon" ? "Click to set radius" : "Click to continue"}
        </span>}
        {tool === "select" && selectedId && <span>Selected: {selectedId}</span>}
      </div>

      {/* Canvas */}
      <svg ref={svgRef} className="sketch-canvas"
        onMouseMove={handleMouseMove} onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp} onMouseLeave={handleMouseUp}
        onWheel={handleWheel} onDoubleClick={handleDoubleClick}
        onContextMenu={(e) => { e.preventDefault(); cancelDraw(); }}
        onClick={() => { if (tool === "select") setSelectedId(null); }}>

        {/* Grid */}
        {renderGrid()}

        {/* Origin marker */}
        <circle cx={pan.x} cy={pan.y} r={4} fill="none" stroke="#445" strokeWidth={1} />

        {/* Face outline reference (projected from 3D face) */}
        {facePlane?.faceOutline && facePlane.faceOutline.length >= 3 && (() => {
          const pts = facePlane.faceOutline!.map((p) => sketchToScreen({ x: p[0], y: p[1] }));
          const d = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ") + " Z";
          return (
            <g opacity={0.5}>
              <path d={d} fill="rgba(63,185,80,0.04)" stroke="#3fb950" strokeWidth={1.5}
                strokeDasharray="6 3" pointerEvents="none" />
              {pts.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={2} fill="#3fb950" opacity={0.6} />
              ))}
            </g>
          );
        })()}

        {/* Existing elements */}
        {elements.map(renderElement)}

        {/* Drawing preview */}
        {renderPreview()}

        {/* Cursor crosshair */}
        {tool !== "select" && (
          <g opacity={0.4}>
            <line x1={cursorScreen.x - 15} y1={cursorScreen.y} x2={cursorScreen.x + 15} y2={cursorScreen.y} stroke="#58a6ff" strokeWidth={0.5} />
            <line x1={cursorScreen.x} y1={cursorScreen.y - 15} x2={cursorScreen.x} y2={cursorScreen.y + 15} stroke="#58a6ff" strokeWidth={0.5} />
          </g>
        )}

        {/* Snap indicator */}
        {tool !== "select" && snapToGrid && (
          <circle cx={cursorScreen.x} cy={cursorScreen.y} r={4} fill="none" stroke="#58a6ff" strokeWidth={1} opacity={0.6} />
        )}
      </svg>

      {/* Dimension input overlay */}
      {editingDim && (
        <div className="sketch-dim-overlay">
          <label>{editingDim.param}</label>
          <input type="number" value={dimInput} autoFocus
            onChange={(e) => setDimInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") applyDimension(); if (e.key === "Escape") setEditingDim(null); }}
          />
          <button onClick={applyDimension}>Set</button>
          <button onClick={() => setEditingDim(null)}>Cancel</button>
        </div>
      )}
    </div>
  );
}
