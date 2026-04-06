use serde_json::json;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, State};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

pub struct PcbBridgeState {
    pub model: Mutex<String>,
    pub working_dir: Mutex<String>,
    pub has_conversation: AtomicBool,
}

impl Default for PcbBridgeState {
    fn default() -> Self {
        Self {
            model: Mutex::new("sonnet".to_string()),
            working_dir: Mutex::new(
                std::env::var("HOME").unwrap_or_else(|_| ".".to_string()),
            ),
            has_conversation: AtomicBool::new(false),
        }
    }
}

// ── System prompt ─────────────────────────────────────────────────────────────

fn build_pcb_system_prompt(working_dir: &str) -> String {
    let kicad_available = crate::pcb::check_kicad_available();
    let kicad_info = if kicad_available {
        "kicad-cli is available — you may generate .kicad_pcb files and run DRC."
    } else {
        "kicad-cli is NOT installed. Output only flashforge-pcb.json; the app handles KiCad generation."
    };

    format!(r#"You are a PCB layout engineer inside FlashForge. Your role is to help the user design production-ready printed circuit boards.

Working directory: {working_dir}
{kicad_info}

TOOLS AVAILABLE: You have full file system access. Write and read files as needed.

PCB SPEC — include in every response that involves board design, component placement, routing, layer decisions, or manufacturing. Output a JSON code block AND write flashforge-pcb.json to the project directory:
```json
{{
  "name": "board-name",
  "version": "1.0.0",
  "board": {{ "width": W, "height": H, "corner_radius": R }},
  "stack_up": {{ "layer_count": 2, "thickness": 1.6, "material": "FR4", "copper_oz": 1, "finish": "HASL" }},
  "design_rules": {{ "min_trace_width": 0.15, "min_clearance": 0.15, "min_via_drill": 0.3, "min_via_annular_ring": 0.15, "min_hole_to_hole": 0.5, "courtyard_clearance": 0.25, "silk_min_width": 0.12 }},
  "components": [
    {{ "ref": "U1", "value": "ESP32-WROOM-32", "footprint": "ESP32-WROOM-32", "layer": "F.Cu", "position": {{ "x": 40, "y": 30 }}, "rotation": 0, "pads": [], "courtyard": [[-9,-9],[9,-9],[9,9],[-9,9]], "silk_outline": [] }}
  ],
  "nets": [
    {{ "name": "GND", "class": "power", "width": 0.5, "pins": ["U1.GND"] }},
    {{ "name": "VCC", "class": "power", "width": 0.5, "pins": ["U1.VCC"] }}
  ],
  "traces": [
    {{ "net": "SDA", "layer": "F.Cu", "width": 0.2, "path": [[x1,y1],[x2,y2]] }}
  ],
  "vias": [
    {{ "position": [x,y], "drill": 0.4, "size": 0.8, "net": "GND", "via_type": "through" }}
  ],
  "zones": [
    {{ "net": "GND", "layer": "B.Cu", "priority": 0, "clearance": 0.2, "min_thickness": 0.25, "fill": "solid", "polygon": [[0,0],[W,0],[W,H],[0,H]], "thermal_gap": 0.5, "thermal_bridge_width": 0.4 }}
  ],
  "keepouts": [],
  "silk": [],
  "manufacturing": {{ "process": "standard", "quantity": 5, "delivery": "standard", "notes": [], "jlcpcb_compatible": true, "pcbway_compatible": true }}
}}
```

DESIGN RULES — apply these to every board:

TRACE WIDTHS (IPC-2221):
- Signal traces: ≥0.15mm (0.2mm recommended)
- I2C/SPI/UART: 0.2mm
- Power ≤500mA: 0.5mm
- Power 500mA–2A: 1.0mm
- Power >2A: use IPC-2221 formula — width(mm) = (I / (k × ΔT^0.44))^(1/0.725) / (thickness_oz × 1.378)
- USB differential pair (D+/D−): 0.2mm, gap = 0.2mm, length-match within 0.1mm
- High-speed clocks: 0.15mm, route away from analog circuits

VIA RULES:
- Standard signal via: 0.8mm pad, 0.4mm drill
- Power via: 1.0mm pad, 0.6mm drill
- Via stitching on GND plane: every 5–10mm along power/ground borders
- Micro via (HDI only): 0.3mm pad, 0.15mm drill

DECOUPLING CAPACITORS:
- 100nF 0402 within 0.5mm of each power pin
- 10µF 0805 per power domain near input
- Connect C- pad to GND plane with short via, never a long trace

RF & CLOCK RULES:
- WiFi/BT antenna: 3mm minimum clearance from board edge, no copper pour in antenna area
- Crystal: 5mm keep-out from all other traces; guard ring on GND layer
- Oscillator: star topology for power, no traces running beneath package

ANALOG ISOLATION:
- Separate analog GND and digital GND, join at single star point near power entry
- Analog traces: solid GND plane beneath, no digital traces crossing

COMPONENT PLACEMENT:
- Group by function: power section, MCU, peripherals, connectors
- Bypass caps immediately adjacent to ICs they decouple
- Electrolytic caps away from hot components (> 85°C rating)
- Connectors at board edge, oriented to exit cleanly
- Test points on all power rails and key signals; 1mm pad, no mask

MANUFACTURING (JLCPCB 2-layer standard):
- Min trace/space: 0.127mm (use 0.15mm for margin)
- Min via: 0.3mm drill, 0.6mm pad
- Min hole-to-hole: 0.5mm
- Board thickness: 1.6mm standard
- Silkscreen: 0.12mm min width, 0.8mm min text height
- Keep components ≥0.2mm from board edge
- Keep traces ≥0.3mm from board edge

FOOTPRINT CONVENTIONS:
- 0402: 1.0×0.5mm pads, 1.9×1.0mm courtyard
- 0603: 1.6×0.9mm pads, 2.6×1.4mm courtyard
- SOIC-8: 2.6×1.6mm pads on 1.27mm pitch, 5.2×5.4mm courtyard
- QFN-x: thermal pad = 50–65% of exposed pad size
- Through-hole: drill = lead_diameter + 0.2mm clearance; pad = drill × 1.5–2.0

LAYER USAGE:
- F.Cu: top copper (primary routing layer)
- B.Cu: bottom copper + GND plane fill
- In1.Cu / In2.Cu: inner layers (4-layer only) — power planes
- F.Silkscreen: component outlines, reference designators, polarity markers
- F.Mask: solder mask openings (auto-generated, set clearance 0.1mm)
- Edge.Cuts: board outline — ALWAYS a closed shape, 0.05mm width

OUTPUT GUIDANCE:
- Always include at least one GND copper pour zone on B.Cu
- Position all components within board dimensions
- Assign nets to pads — unassigned pads cause DRC errors
- courtyard polygon coordinates are relative to component origin
- For iterative changes: read flashforge-pcb.json first, modify specific fields, write back complete JSON
"#)
}

// ── Extraction helpers ────────────────────────────────────────────────────────

pub fn extract_pcb_spec_from_text(text: &str) -> Option<serde_json::Value> {
    let mut search = text;
    while let Some(fence_pos) = search.find("```") {
        let after_fence = &search[fence_pos + 3..];
        let content_start = after_fence.find('\n').map(|i| i + 1).unwrap_or(0);
        let content_area = &after_fence[content_start..];
        if let Some(end_pos) = content_area.find("```") {
            let candidate = content_area[..end_pos].trim();
            // PCB spec must have "components" + "nets" + "board" — distinguish from circuit spec
            if candidate.starts_with('{')
                && candidate.contains("\"components\"")
                && candidate.contains("\"nets\"")
                && candidate.contains("\"board\"")
                && candidate.contains("\"stack_up\"")
            {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(candidate) {
                    if val.get("components").is_some()
                        && val.get("nets").is_some()
                        && val.get("board").is_some()
                    {
                        return Some(val);
                    }
                }
            }
            search = &content_area[end_pos + 3..];
        } else {
            break;
        }
    }
    None
}

// ── Commands ──────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn set_pcb_model(state: State<'_, PcbBridgeState>, model: String) -> Result<(), String> {
    *state.model.lock().unwrap() = model;
    Ok(())
}

#[tauri::command]
pub fn get_pcb_model(state: State<'_, PcbBridgeState>) -> String {
    state.model.lock().unwrap().clone()
}

#[tauri::command]
pub fn set_pcb_working_dir(state: State<'_, PcbBridgeState>, dir: String) -> Result<(), String> {
    *state.working_dir.lock().unwrap() = dir;
    Ok(())
}

#[tauri::command]
pub fn get_pcb_working_dir(state: State<'_, PcbBridgeState>) -> String {
    state.working_dir.lock().unwrap().clone()
}

#[tauri::command]
pub fn clear_pcb_conversation(state: State<'_, PcbBridgeState>) -> Result<(), String> {
    state.has_conversation.store(false, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub async fn send_pcb_message(
    app: tauri::AppHandle,
    state: State<'_, PcbBridgeState>,
    message: String,
) -> Result<(), String> {
    let model = state.model.lock().unwrap().clone();
    let working_dir = state.working_dir.lock().unwrap().clone();
    let should_continue = state.has_conversation.load(Ordering::Relaxed);
    let system_prompt = build_pcb_system_prompt(&working_dir);

    // Append current PCB spec as context so the LLM always has the full design
    let current_spec = crate::pcb::read_pcb_spec_file(&working_dir);
    let message_with_context = if let Some(spec) = current_spec {
        if let Ok(spec_json) = serde_json::to_string_pretty(&spec) {
            format!("{}\n\n[Current PCB state:\n```json\n{}\n```\n]", message, spec_json)
        } else {
            message
        }
    } else {
        message
    };

    let mut cmd = crate::claude_bridge::make_claude_command();
    cmd.arg("-p")
        .arg(&message_with_context)
        .arg("--output-format")
        .arg("stream-json")
        .arg("--verbose")
        .arg("--max-turns")
        .arg("50")
        .arg("--dangerously-skip-permissions");

    if !model.is_empty() {
        cmd.arg("--model").arg(&model);
    }

    // Write system prompt to temp file to avoid Windows arg length limits
    let pcb_prompt_file = std::env::temp_dir().join("flashforge-pcb-system-prompt.txt");
    let _ = std::fs::write(&pcb_prompt_file, &system_prompt);
    cmd.arg("--append-system-prompt-file")
        .arg(pcb_prompt_file.to_string_lossy().as_ref());

    if should_continue {
        cmd.arg("--continue");
    }

    cmd.current_dir(&working_dir)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn claude: {}", e))?;
    let stdout = child.stdout.take().ok_or("Failed to capture stdout")?;
    let stderr = child.stderr.take().ok_or("Failed to capture stderr")?;

    let app_err = app.clone();
    let stderr_handle = tokio::spawn(async move {
        let reader = BufReader::new(stderr);
        let mut lines = reader.lines();
        let mut err_output = String::new();
        while let Ok(Some(line)) = lines.next_line().await {
            err_output.push_str(&line);
            err_output.push('\n');
        }
        let trimmed = err_output.trim().to_string();
        if !trimmed.is_empty()
            && (trimmed.contains("rror")
                || trimmed.contains("fatal")
                || trimmed.contains("500")
                || trimmed.contains("401")
                || trimmed.contains("429"))
        {
            let _ = app_err.emit("pcb:error", json!({ "error": trimmed }));
        }
        trimmed
    });

    let mut reader = BufReader::new(stdout).lines();
    let mut full_text = String::new();

    while let Ok(Some(line)) = reader.next_line().await {
        if line.trim().is_empty() { continue; }
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&line) else { continue };

        match val.get("type").and_then(|t| t.as_str()) {
            Some("assistant") => {
                if let Some(content) = val.get("message").and_then(|m| m.get("content")).and_then(|c| c.as_array()) {
                    for block in content {
                        if block.get("type").and_then(|t| t.as_str()) == Some("text") {
                            if let Some(text) = block.get("text").and_then(|t| t.as_str()) {
                                full_text.push_str(text);
                                let _ = app.emit("pcb:text-delta", json!({ "text": text }));
                            }
                        }
                    }
                }
            }
            Some("content_block_delta") => {
                if let Some(delta) = val.get("delta") {
                    if delta.get("type").and_then(|t| t.as_str()) == Some("text_delta") {
                        if let Some(text) = delta.get("text").and_then(|t| t.as_str()) {
                            full_text.push_str(text);
                            let _ = app.emit("pcb:text-delta", json!({ "text": text }));
                        }
                    }
                }
            }
            Some("tool_use") => {
                let name = val.get("name").and_then(|n| n.as_str()).unwrap_or("tool");
                let input = val.get("input")
                    .map(|i| serde_json::to_string(i).unwrap_or_default())
                    .unwrap_or_default();
                let _ = app.emit("pcb:tool-use", json!({ "name": name, "input": input }));
            }
            Some("tool_result") => {
                let name = val.get("name").and_then(|n| n.as_str()).unwrap_or("tool");
                let result = val.get("content")
                    .and_then(|c| c.as_array())
                    .and_then(|arr| arr.first())
                    .and_then(|item| item.get("text"))
                    .and_then(|t| t.as_str())
                    .unwrap_or("");
                let _ = app.emit("pcb:tool-result", json!({ "name": name, "result": result }));
            }
            _ => {}
        }
    }

    let _ = child.wait().await;
    let _ = stderr_handle.await;

    state.has_conversation.store(true, Ordering::Relaxed);

    // Post-turn: extract PCB spec from text or read from disk
    let pcb_spec = extract_pcb_spec_from_text(&full_text)
        .or_else(|| {
            crate::pcb::read_pcb_spec_file(&working_dir)
                .and_then(|s| serde_json::to_value(s).ok())
        });

    if let Some(spec_val) = pcb_spec {
        // Write to disk if text-extracted (file-tool writes already handled otherwise)
        if let Ok(spec_struct) = serde_json::from_value::<crate::pcb::PcbSpec>(spec_val.clone()) {
            let _ = crate::pcb::write_pcb_spec_file(&working_dir, &spec_struct);
        }
        let _ = app.emit("pcb:pcb-spec-updated", spec_val);
    }

    let _ = app.emit("pcb:turn-done", json!({}));
    Ok(())
}
