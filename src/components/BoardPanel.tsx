import { useEffect, useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";

interface PinDef {
  label: string;
  functions: string[];
  pin_type: string;
}

interface BoardInfo {
  id: string;
  name: string;
  mcu: string;
  voltage: string;
  digital_pins: number;
  analog_pins: number;
  flash_tool: string;
  pins_left: PinDef[];
  pins_right: PinDef[];
  board_type?: string;
  fpga_family?: string;
  fpga_device?: string;
  fpga_package?: string;
  lut_count?: number;
  block_ram_kb?: number;
  io_pins?: number;
}

interface DetectedBoard {
  board: BoardInfo | null;
  port: string;
  vid: number;
  pid: number;
  manufacturer: string | null;
  product: string | null;
}

const PIN_COLORS: Record<string, string> = {
  power: "#e53935",
  gnd: "#424242",
  digital: "#1e88e5",
  analog: "#43a047",
  tx: "#fb8c00",
  rx: "#fdd835",
  i2c: "#8e24aa",
  spi: "#00acc1",
  fpga_io: "#e67e22",
  fpga_clk: "#e74c3c",
  fpga_diff: "#9b59b6",
  jtag: "#1abc9c",
};

const PIN_LABEL_COLORS: Record<string, string> = {
  power: "#ff8a80",
  gnd: "#9e9e9e",
  digital: "#82b1ff",
  analog: "#69f0ae",
  tx: "#ffcc80",
  rx: "#fff59d",
  i2c: "#ce93d8",
  spi: "#80deea",
  fpga_io: "#f0a860",
  fpga_clk: "#f08080",
  fpga_diff: "#c39bd3",
  jtag: "#76d7c4",
};

export default function BoardPanel() {
  const [detected, setDetected] = useState<DetectedBoard[]>([]);
  const [allBoards, setAllBoards] = useState<BoardInfo[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [hoveredPin, setHoveredPin] = useState<PinDef | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [mode, setMode] = useState<"detect" | "browse">("detect");
  const [browseIdx, setBrowseIdx] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  // Per-port board overrides (user corrections)
  const [overrides, setOverrides] = useState<Record<string, string>>({});

  const scan = useCallback(() => {
    invoke<DetectedBoard[]>("detect_board").then((boards) => {
      // Apply user overrides
      const withOverrides = boards.map((d) => {
        const overrideId = overrides[d.port];
        if (overrideId) {
          return d; // We'll resolve the override below
        }
        return d;
      });
      setDetected(withOverrides);
      if (withOverrides.length > 0 && selectedIdx >= withOverrides.length) {
        setSelectedIdx(0);
      }
    });
  }, [selectedIdx, overrides]);

  useEffect(() => {
    scan();
    invoke<BoardInfo[]>("list_all_boards").then(setAllBoards);
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(scan, 3000);
    return () => clearInterval(interval);
  }, [autoRefresh, scan]);

  const current = detected[selectedIdx] || null;

  // Resolve override: if user picked a different board for this port, use that
  const overrideId = current ? overrides[current.port] : undefined;
  const detectedBoard = overrideId
    ? allBoards.find((b) => b.id === overrideId) || current?.board || null
    : current?.board || null;

  const filteredBoards = searchQuery
    ? allBoards.filter(
        (b) =>
          b.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          b.mcu.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : allBoards;

  const board = mode === "detect" ? detectedBoard : filteredBoards[browseIdx] || null;

  const handleOverride = useCallback(
    (boardId: string) => {
      if (!current) return;
      if (boardId === "__auto__") {
        setOverrides((prev) => {
          const next = { ...prev };
          delete next[current.port];
          return next;
        });
      } else {
        setOverrides((prev) => ({ ...prev, [current.port]: boardId }));
      }
      setHoveredPin(null);
    },
    [current]
  );

  return (
    <div className="board-panel">
      <div className="board-header">
        <h2>Board Viewer</h2>
        <div className="board-controls">
          <div className="board-mode-toggle">
            <button
              className={`mode-btn ${mode === "detect" ? "active" : ""}`}
              onClick={() => setMode("detect")}
            >
              Connected{detected.some((d) => d.board) ? ` (${detected.filter((d) => d.board).length})` : ""}
            </button>
            <button
              className={`mode-btn ${mode === "browse" ? "active" : ""}`}
              onClick={() => setMode("browse")}
            >
              Browse All ({allBoards.length})
            </button>
          </div>
          {mode === "detect" && (
            <>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={autoRefresh}
                  onChange={(e) => setAutoRefresh(e.target.checked)}
                />
                Auto-detect
              </label>
              <button className="btn btn-secondary btn-sm" onClick={scan}>
                Scan
              </button>
            </>
          )}
        </div>
      </div>

      {/* Browse mode: board list + search */}
      {mode === "browse" && (
        <div className="board-browser">
          <input
            type="text"
            className="board-search"
            placeholder="Search boards by name or MCU..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setBrowseIdx(0);
            }}
          />
          <div className="board-list">
            {filteredBoards.map((b, i) => (
              <button
                key={b.id}
                className={`board-list-item ${i === browseIdx ? "active" : ""}`}
                onClick={() => {
                  setBrowseIdx(i);
                  setHoveredPin(null);
                }}
              >
                <span className="board-list-name">{b.name}</span>
                <span className="board-list-mcu">{b.mcu}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Detect mode: empty / tabs / unknown */}
      {mode === "detect" && detected.length === 0 && (
        <div className="board-empty">
          <p>No USB devices detected.</p>
          <p className="hint">
            Connect a board, or{" "}
            <button className="link-btn" onClick={() => setMode("browse")}>
              browse all boards
            </button>
            .
          </p>
        </div>
      )}

      {mode === "detect" && detected.length > 1 && (
        <div className="board-tabs">
          {detected.map((d, i) => (
            <button
              key={i}
              className={`board-tab ${i === selectedIdx ? "active" : ""}`}
              onClick={() => setSelectedIdx(i)}
            >
              {d.board?.name || d.product || d.port}
            </button>
          ))}
        </div>
      )}

      {mode === "detect" && current && !board && (
        <div className="board-unknown">
          <h3>Unknown Device</h3>
          <p>
            Connected on <code>{current.port}</code>
          </p>
          <p>
            VID:PID{" "}
            <code>
              {current.vid.toString(16).padStart(4, "0")}:
              {current.pid.toString(16).padStart(4, "0")}
            </code>
          </p>
          {current.product && <p>Product: {current.product}</p>}
          {current.manufacturer && (
            <p>Manufacturer: {current.manufacturer}</p>
          )}
          <p className="hint">
            Board not in database.{" "}
            <button className="link-btn" onClick={() => setMode("browse")}>
              Browse all boards
            </button>
          </p>
        </div>
      )}

      {board && (
        <div className="board-view">
          <div className="board-info-bar">
            <div className="board-info-item">
              <span className="board-info-label">Board</span>
              {mode === "detect" && current ? (
                <select
                  className="board-override-select"
                  value={overrideId || "__auto__"}
                  onChange={(e) => handleOverride(e.target.value)}
                >
                  <option value="__auto__">
                    {current.board?.name || "Unknown"} (auto)
                  </option>
                  <optgroup label="All boards">
                    {allBoards.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              ) : (
                <span className="board-info-value">{board.name}</span>
              )}
            </div>
            <div className="board-info-item">
              <span className="board-info-label">MCU</span>
              <span className="board-info-value">{board.mcu}</span>
            </div>
            <div className="board-info-item">
              <span className="board-info-label">Voltage</span>
              <span className="board-info-value">{board.voltage}</span>
            </div>
            {mode === "detect" && current && (
              <div className="board-info-item">
                <span className="board-info-label">Port</span>
                <span className="board-info-value">{current.port}</span>
              </div>
            )}
            <div className="board-info-item">
              <span className="board-info-label">Flash</span>
              <span className="board-info-value">{board.flash_tool}</span>
            </div>
            {board.board_type === "fpga" ? (
              <>
                <div className="board-info-item">
                  <span className="board-info-label">LUTs</span>
                  <span className="board-info-value">{board.lut_count?.toLocaleString()}</span>
                </div>
                <div className="board-info-item">
                  <span className="board-info-label">BRAM</span>
                  <span className="board-info-value">{board.block_ram_kb} KB</span>
                </div>
                <div className="board-info-item">
                  <span className="board-info-label">I/O Pins</span>
                  <span className="board-info-value">{board.io_pins}</span>
                </div>
                <div className="board-info-item">
                  <span className="board-info-label">Family</span>
                  <span className="board-info-value">{board.fpga_family}</span>
                </div>
              </>
            ) : (
              <div className="board-info-item">
                <span className="board-info-label">I/O</span>
                <span className="board-info-value">
                  {board.digital_pins}D / {board.analog_pins}A
                </span>
              </div>
            )}
            {overrideId && (
              <button
                className="btn btn-sm btn-secondary"
                onClick={() => handleOverride("__auto__")}
                title="Reset to auto-detected board"
              >
                Reset
              </button>
            )}
          </div>

          <div className="board-diagram-container">
            <BoardDiagram
              board={board}
              onPinHover={setHoveredPin}
              hoveredPin={hoveredPin}
            />
          </div>

          {hoveredPin && (
            <div className="pin-tooltip">
              <div
                className="pin-tooltip-dot"
                style={{ background: PIN_COLORS[hoveredPin.pin_type] }}
              />
              <div className="pin-tooltip-content">
                <strong>{hoveredPin.label}</strong>
                <span className="pin-tooltip-type">{hoveredPin.pin_type}</span>
                <div className="pin-tooltip-funcs">
                  {hoveredPin.functions.map((f, i) => (
                    <span key={i} className="pin-func-tag">
                      {f}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="pin-legend">
            {Object.entries(PIN_COLORS).map(([type_, color]) => (
              <div key={type_} className="legend-item">
                <span
                  className="legend-dot"
                  style={{ background: color }}
                />
                <span className="legend-label">{type_}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── SVG Board Diagram ──

interface BoardDiagramProps {
  board: BoardInfo;
  onPinHover: (pin: PinDef | null) => void;
  hoveredPin: PinDef | null;
}

function BoardDiagram({ board, onPinHover, hoveredPin }: BoardDiagramProps) {
  const pinCount = Math.max(board.pins_left.length, board.pins_right.length);
  const pinSpacing = 28;
  const boardWidth = 200;
  const pinExtend = 140;
  const boardHeight = pinCount * pinSpacing + 60;
  const totalWidth = boardWidth + pinExtend * 2 + 40;
  const totalHeight = boardHeight + 40;
  const boardX = (totalWidth - boardWidth) / 2;
  const boardY = 20;
  const pinRadius = 5;

  return (
    <svg
      viewBox={`0 0 ${totalWidth} ${totalHeight}`}
      className="board-svg"
    >
      {/* PCB Board */}
      <rect
        x={boardX}
        y={boardY}
        width={boardWidth}
        height={boardHeight}
        rx={8}
        fill="#1a5c2a"
        stroke="#2e7d32"
        strokeWidth={2}
      />

      {/* Board texture lines */}
      {Array.from({ length: Math.floor(boardHeight / 12) }).map((_, i) => (
        <line
          key={`tex-${i}`}
          x1={boardX + 4}
          y1={boardY + 8 + i * 12}
          x2={boardX + boardWidth - 4}
          y2={boardY + 8 + i * 12}
          stroke="#1e6b30"
          strokeWidth={0.5}
          opacity={0.4}
        />
      ))}

      {/* USB connector */}
      <rect
        x={boardX + boardWidth / 2 - 18}
        y={boardY - 6}
        width={36}
        height={14}
        rx={2}
        fill="#9e9e9e"
        stroke="#757575"
        strokeWidth={1}
      />
      <text
        x={boardX + boardWidth / 2}
        y={boardY + 4}
        textAnchor="middle"
        fontSize={6}
        fill="#424242"
        fontFamily="monospace"
      >
        USB
      </text>

      {/* MCU chip */}
      <rect
        x={boardX + boardWidth / 2 - 32}
        y={boardY + boardHeight / 2 - 24}
        width={64}
        height={48}
        rx={3}
        fill="#212121"
        stroke="#424242"
        strokeWidth={1}
      />
      <text
        x={boardX + boardWidth / 2}
        y={boardY + boardHeight / 2 - 4}
        textAnchor="middle"
        fontSize={7}
        fill="#bdbdbd"
        fontFamily="monospace"
        fontWeight="bold"
      >
        {board.mcu.length > 12 ? board.mcu.slice(0, 12) : board.mcu}
      </text>
      <text
        x={boardX + boardWidth / 2}
        y={boardY + boardHeight / 2 + 8}
        textAnchor="middle"
        fontSize={6}
        fill="#757575"
        fontFamily="monospace"
      >
        {board.voltage}
      </text>

      {/* Board name */}
      <text
        x={boardX + boardWidth / 2}
        y={boardY + boardHeight - 10}
        textAnchor="middle"
        fontSize={8}
        fill="#a5d6a7"
        fontFamily="monospace"
        fontWeight="bold"
      >
        {board.name}
      </text>

      {/* Left pins */}
      {board.pins_left.map((pin, i) => {
        const y = boardY + 40 + i * pinSpacing;
        const isHovered =
          hoveredPin?.label === pin.label &&
          hoveredPin?.pin_type === pin.pin_type;
        const color = PIN_COLORS[pin.pin_type] || "#888";
        const labelColor = PIN_LABEL_COLORS[pin.pin_type] || "#ccc";

        return (
          <g
            key={`l-${i}`}
            onMouseEnter={() => onPinHover(pin)}
            onMouseLeave={() => onPinHover(null)}
            style={{ cursor: "pointer" }}
          >
            {/* Pin trace */}
            <line
              x1={boardX}
              y1={y}
              x2={boardX - 30}
              y2={y}
              stroke={color}
              strokeWidth={isHovered ? 3 : 2}
              opacity={isHovered ? 1 : 0.7}
            />
            {/* Pin dot on board */}
            <circle
              cx={boardX + 8}
              cy={y}
              r={pinRadius}
              fill={color}
              stroke={isHovered ? "#fff" : "none"}
              strokeWidth={1.5}
            />
            {/* Pin dot external */}
            <circle
              cx={boardX - 30}
              cy={y}
              r={pinRadius + (isHovered ? 1 : 0)}
              fill={color}
              stroke={isHovered ? "#fff" : "none"}
              strokeWidth={1.5}
            />
            {/* Label */}
            <text
              x={boardX - 40}
              y={y + 4}
              textAnchor="end"
              fontSize={isHovered ? 12 : 11}
              fill={isHovered ? "#fff" : labelColor}
              fontFamily="monospace"
              fontWeight={isHovered ? "bold" : "normal"}
            >
              {pin.label}
            </text>
            {/* Function hint on hover */}
            {isHovered && pin.functions.length > 0 && (
              <text
                x={boardX - 40}
                y={y + 16}
                textAnchor="end"
                fontSize={8}
                fill="#8b949e"
                fontFamily="monospace"
              >
                {pin.functions.slice(0, 2).join(" | ")}
              </text>
            )}
            {/* Hover highlight */}
            {isHovered && (
              <rect
                x={boardX - pinExtend - 10}
                y={y - 12}
                width={pinExtend + 10}
                height={24}
                fill={color}
                opacity={0.08}
                rx={4}
              />
            )}
          </g>
        );
      })}

      {/* Right pins */}
      {board.pins_right.map((pin, i) => {
        const y = boardY + 40 + i * pinSpacing;
        const isHovered =
          hoveredPin?.label === pin.label &&
          hoveredPin?.pin_type === pin.pin_type;
        const color = PIN_COLORS[pin.pin_type] || "#888";
        const labelColor = PIN_LABEL_COLORS[pin.pin_type] || "#ccc";
        const rightEdge = boardX + boardWidth;

        return (
          <g
            key={`r-${i}`}
            onMouseEnter={() => onPinHover(pin)}
            onMouseLeave={() => onPinHover(null)}
            style={{ cursor: "pointer" }}
          >
            {/* Pin trace */}
            <line
              x1={rightEdge}
              y1={y}
              x2={rightEdge + 30}
              y2={y}
              stroke={color}
              strokeWidth={isHovered ? 3 : 2}
              opacity={isHovered ? 1 : 0.7}
            />
            {/* Pin dot on board */}
            <circle
              cx={rightEdge - 8}
              cy={y}
              r={pinRadius}
              fill={color}
              stroke={isHovered ? "#fff" : "none"}
              strokeWidth={1.5}
            />
            {/* Pin dot external */}
            <circle
              cx={rightEdge + 30}
              cy={y}
              r={pinRadius + (isHovered ? 1 : 0)}
              fill={color}
              stroke={isHovered ? "#fff" : "none"}
              strokeWidth={1.5}
            />
            {/* Label */}
            <text
              x={rightEdge + 40}
              y={y + 4}
              textAnchor="start"
              fontSize={isHovered ? 12 : 11}
              fill={isHovered ? "#fff" : labelColor}
              fontFamily="monospace"
              fontWeight={isHovered ? "bold" : "normal"}
            >
              {pin.label}
            </text>
            {/* Function hint on hover */}
            {isHovered && pin.functions.length > 0 && (
              <text
                x={rightEdge + 40}
                y={y + 16}
                textAnchor="start"
                fontSize={8}
                fill="#8b949e"
                fontFamily="monospace"
              >
                {pin.functions.slice(0, 2).join(" | ")}
              </text>
            )}
            {/* Hover highlight */}
            {isHovered && (
              <rect
                x={rightEdge}
                y={y - 12}
                width={pinExtend + 10}
                height={24}
                fill={color}
                opacity={0.08}
                rx={4}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
