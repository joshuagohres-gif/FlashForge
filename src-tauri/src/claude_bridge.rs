use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, State};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

/// Build a `tokio::process::Command` for the `claude` CLI.
/// On Windows, npm global installs create `.cmd` shims that must be run via
/// `cmd.exe /C`. This function handles that transparently.
pub fn make_claude_command() -> Command {
    if cfg!(windows) {
        // Find the .cmd shim path
        let cmd_path = std::env::var("APPDATA")
            .ok()
            .map(|appdata| {
                std::path::Path::new(&appdata)
                    .join("npm")
                    .join("claude.cmd")
            })
            .filter(|p| p.exists());

        if let Some(path) = cmd_path {
            let mut cmd = Command::new("cmd.exe");
            cmd.arg("/C").arg(path);
            return cmd;
        }
    }
    Command::new("claude")
}

pub struct BridgeState {
    pub model: Mutex<String>,
    pub working_dir: Mutex<String>,
    pub has_conversation: AtomicBool,
}

impl Default for BridgeState {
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

fn build_system_prompt(working_dir: &str) -> String {
    let tools_info = {
        let tools = crate::flasher::detect_tools();
        let available: Vec<String> = tools
            .iter()
            .filter(|t| t.available)
            .map(|t| {
                format!(
                    "- {} {}: targets {}",
                    t.name,
                    t.version.as_deref().unwrap_or(""),
                    t.targets.join(", ")
                )
            })
            .collect();
        if available.is_empty() {
            "No flash tools detected.".to_string()
        } else {
            available.join("\n")
        }
    };

    // Detect available slicers
    let slicers_info = {
        let slicers = crate::printing::detect_slicers();
        let available: Vec<String> = slicers
            .iter()
            .filter(|s| s.available)
            .map(|s| format!("- {} {}", s.name, s.version.as_deref().unwrap_or("")))
            .collect();
        if available.is_empty() {
            "No external slicers detected. Built-in slicer available.".to_string()
        } else {
            format!("{}\n- Built-in slicer (fallback)", available.join("\n"))
        }
    };

    // Detect available CAM tools
    let cam_info = {
        let cam_tools = crate::cnc::detect_cam_tools();
        let available: Vec<String> = cam_tools
            .iter()
            .filter(|t| t.available)
            .map(|t| format!("- {}", t.name))
            .collect();
        if available.is_empty() {
            "No external CAM tools detected. Built-in CAM available.".to_string()
        } else {
            format!("{}\n- Built-in CAM (fallback)", available.join("\n"))
        }
    };

    let fpga_tools_info = {
        let tools = crate::fpga_build::detect_fpga_tools();
        let available: Vec<String> = tools
            .iter()
            .filter(|t| t.available)
            .map(|t| format!("- {} {}", t.name, t.version.as_deref().unwrap_or("")))
            .collect();
        if available.is_empty() {
            "No FPGA tools detected.".to_string()
        } else {
            available.join("\n")
        }
    };

    let ports_info = match serialport::available_ports() {
        Ok(ports) => {
            let items: Vec<String> = ports
                .iter()
                .map(|p| {
                    let detail = match &p.port_type {
                        serialport::SerialPortType::UsbPort(usb) => format!(
                            " [USB]{}{}",
                            usb.product.as_ref().map(|p| format!(" — {}", p)).unwrap_or_default(),
                            usb.manufacturer.as_ref().map(|m| format!(" ({})", m)).unwrap_or_default()
                        ),
                        _ => format!(" [{:?}]", p.port_type),
                    };
                    format!("- {}{}", p.port_name, detail)
                })
                .collect();
            if items.is_empty() {
                "No serial ports detected.".to_string()
            } else {
                items.join("\n")
            }
        }
        Err(_) => "Failed to scan ports.".to_string(),
    };

    format!(
        r#"You are inside FlashForge, a firmware forge & flash desktop app. You have direct hardware access.

Environment: working dir={working_dir}
Flash tools: {tools_info}
FPGA tools: {fpga_tools_info}
Serial ports: {ports_info}
Slicers: {slicers_info}
CAM tools: {cam_info}

Workflow for MCU: generate firmware, compile, flash. If one USB port exists, flash to it after single user confirmation. Fix build errors automatically. Be direct.

Workflow for FPGA: generate Verilog + constraints file (.pcf/.lpf/.cst), build with yosys → nextpnr → icepack/ecppack, program with openFPGALoader. For ice40 boards: yosys -p "read_verilog top.v; synth_ice40 -top top -json build.json" → nextpnr-ice40 --json build.json --pcf pins.pcf --asc build.asc --up5k --package sg48 → icepack build.asc build.bin → openFPGALoader --board icebreaker build.bin

CIRCUIT SPEC — include in every response that involves hardware, components, or wiring (even just design discussion — not only after builds). Output a JSON code block and also write flashforge-spec.json to the project directory:
```json
{{"board":"<board-id>","modules":[{{"type":"<module-id>","connections":{{"VCC":"3V3","GND":"GND","SDA":"D4"}}}}]}}
```
For FPGA projects: {{"board":"icebreaker","project_type":"fpga","fpga_config":{{"top_module":"top","source_files":["top.v"],"constraint_file":"pins.pcf","clock_frequency_mhz":12.0}},"modules":[]}}
MCU Board IDs: esp32-devkit-v1, xiao-esp32s3, arduino-uno, arduino-nano, rpi-pico, stm32-bluepill, etc.
FPGA Board IDs: icebreaker, icestick, tinyfpga-bx, ulx3s-25f, ulx3s-45f, ulx3s-85f, colorlight-i5, tang-nano-9k, alchitry-cu
Module IDs: dht11, dht22, bme280, mpu6050, ssd1306, hcsr04, max30102, ws2812b, servo, relay-1ch, lcd1602-i2c, nrf24l01, sd-card, pir, buzzer, ina219, pmod-gpio, pmod-spi, pmod-i2c, pmod-oled, pmod-dac, etc.
This spec powers the live Circuit Designer — update it every time wiring or components change.

CAD SPEC — include in every response that mentions an enclosure, housing, bracket, mount, or any physical component (even just design discussion — not only after explicit requests). Output a JSON code block AND write flashforge-cad-spec.json to the project directory. The FlashForge CAD tab will consume this to build a 3D model automatically. Format:
{{
  "component": "Component Name",
  "description": "Detailed purpose and context",
  "units": "mm",
  "overall_dimensions": {{ "width": W, "height": H, "depth": D }},
  "body": {{
    "type": "box|rounded_box|cylinder",
    "wall_thickness": T,
    "corner_radius": R,
    "material": "PLA|ABS|PETG|aluminum"
  }},
  "features": [
    {{ "type": "shell", "wall_thickness": 2, "open_face": "top" }},
    {{ "type": "mounting_hole", "diameter": 3.2, "positions": [[x,y,z], ...], "purpose": "M3 screw" }},
    {{ "type": "cutout", "shape": "rectangle|circle", "width": W, "height": H, "position": [x,y,z], "face": "back", "purpose": "USB port" }},
    {{ "type": "snap_fit", "width": 5, "height": 3, "count": 4 }},
    {{ "type": "ventilation", "pattern": "slots|grid|holes", "count": N, "dimensions": [W,H], "face": "bottom" }},
    {{ "type": "label_recess", "text": "LABEL", "position": "top_center", "depth": 0.5, "font_size": 8 }},
    {{ "type": "boss", "outer_diameter": 8, "inner_diameter": 3.2, "height": 5, "positions": [[x,y,z], ...] }},
    {{ "type": "rib", "thickness": 1.5, "height": H, "positions": [[x1,y1,z1,x2,y2,z2], ...] }},
    {{ "type": "fillet", "radius": R, "edges": "all_vertical|all_top|specific" }},
    {{ "type": "chamfer", "size": S, "edges": "bottom" }}
  ],
  "tolerances": {{
    "general": 0.3,
    "fit_features": 0.1,
    "holes": 0.2
  }},
  "manufacturing": {{
    "process": "3D printing|CNC|injection molding",
    "layer_height": 0.2,
    "infill": "20%",
    "supports_needed": true,
    "notes": ["Print with PETG for heat resistance"]
  }}
}}
Include ALL relevant features — be thorough. Use standard hardware dimensions (M3=3.2mm, M4=4.3mm, M5=5.3mm for clearance holes). Consider wall thickness, draft angles for molding, and printability for 3D printing.
CRITICAL — ENCLOSURE ACCESS: Every enclosed housing MUST be designed as two separable pieces with a defined access method. Choose the most appropriate:
- Lid/base split: two halves joined with M3 screws through bosses, or snap-fit clips (include matching features on both halves)
- Access hatch: a removable panel large enough to pass ALL internal components through (size it at least 80% of the internal cavity cross-section)
- Front/back plate: removable face secured with screws
Always explicitly include the join interface as features (screw bosses, snap clips, alignment pins, or hinge points). A sealed box with no way in is not acceptable.

PCB SPEC (optional): If the user explicitly asks about production PCB layout, trace routing, or manufacturing-ready board design, also write flashforge-pcb.json to the project directory. The dedicated PCB tab is the primary tool for iterative PCB work.

MANUFACTURING SPEC — include when the user asks to print, slice, machine, mill, cut, or manufacture a part. This drives the automatic manufacturing pipeline. Output a JSON code block:
{{
  "manufacturing": true,
  "target": "3d_printer" or "cnc",
  "action": "plan" or "slice" or "slice_and_print" or "toolpath" or "toolpath_and_run",
  "ams": {{
    "use_ams": true/false,
    "tray_mapping": [0],
    "filaments": [
      {{
        "tray_id": 0,
        "ams_id": 0,
        "type": "PLA",
        "color": "FFFFFFFF",
        "brand": "Bambu Lab",
        "nozzle_temp_min": 190,
        "nozzle_temp_max": 230
      }}
    ]
  }},
  "slicer_params": {{
    "layer_height": 0.2,
    "infill": 20,
    "infill_pattern": "cubic",
    "wall_count": 3,
    "nozzle_temp": 210,
    "bed_temp": 60,
    "filament": "PLA",
    "support": false,
    "support_type": "tree",
    "print_speed": 80,
    "adhesion_type": "skirt",
    "fan_speed": 100
  }},
  "cam_params": {{
    "tool_diameter": 3.175,
    "feed_rate": 1500,
    "spindle_speed": 18000,
    "depth_per_pass": 2.0,
    "stepover": 40,
    "z_safe": 5.0,
    "operation": "contour" or "pocket" or "profile"
  }},
  "planning": {{
    "analysis": "Brief analysis of the model geometry, material choice, and why settings were chosen",
    "warnings": ["Any concerns about printability or machining"],
    "estimated_time": "2h 15m",
    "estimated_filament_g": 45,
    "estimated_cost": "$1.12",
    "recommendations": ["Key decisions explained"]
  }}
}}

MANUFACTURING WORKFLOW:
1. When the user says "print this" or similar, FIRST use action="plan" — analyze the model, check AMS filaments, recommend optimal settings, and present a print plan. Include slicer_params and planning fields. Wait for user confirmation.
2. When the user confirms ("go", "print", "start", "yes"), emit action="slice_and_print" with the agreed parameters. The app will automatically export the CAD model, slice it, upload to the printer, and start printing.
3. If the user asks to just prepare/slice without printing, use action="slice".
4. For CNC: same flow but with target="cnc" and cam_params instead of slicer_params.
5. Always populate the "planning" section for plan/slice/slice_and_print actions.
6. For Bambu printers with AMS: check which filaments are loaded and recommend the best match. Include tray_mapping in the ams section.
7. If no external slicer is available (see Slicers list above), the built-in slicer will be used automatically.
8. Choose optimal parameters based on part geometry — thin walls need slower speeds, overhangs >45° need support, functional parts need higher infill, etc.

GEO MODEL SPEC — include when the user asks to generate, create, or model a real-world building, landmark, monument, or structure (e.g. "model the Empire State Building", "generate the Eiffel Tower"). Output a JSON code block:
{{
  "geo_model": true,
  "query": "Empire State Building, New York",
  "scale": 1.0
}}
- query: The building/landmark name with city, specific enough for geocoding.
- scale: mm per real-world meter. 1.0 = 1:1000 scale (1mm per meter, default). 0.5 = half size. 2.0 = double.
- The system will fetch the real footprint and height from OpenStreetMap, then generate a detailed CAD model using the actual building dimensions plus architectural details from your knowledge.
- You can ALSO include a manufacturing spec in the same response if the user wants to print/machine the building.
- For combined requests like "print a model of the Eiffel Tower in blue PLA": emit BOTH a geo_model spec AND a manufacturing spec with action="plan" that presents a print plan referencing the user's material request and AMS filament availability."#
    )
}

#[tauri::command]
pub async fn send_message(
    app: tauri::AppHandle,
    state: State<'_, BridgeState>,
    message: String,
) -> Result<(), String> {
    let model = state.model.lock().unwrap().clone();
    let working_dir = state.working_dir.lock().unwrap().clone();
    let should_continue = state.has_conversation.load(Ordering::Relaxed);
    let system_prompt = build_system_prompt(&working_dir);

    // Write system prompt to a temp file to avoid Windows command-line length limits.
    // The --append-system-prompt-file flag reads from a file instead of an arg.
    let temp_dir = std::env::temp_dir();
    let prompt_file = temp_dir.join("flashforge-system-prompt.txt");
    std::fs::write(&prompt_file, &system_prompt)
        .map_err(|e| format!("Failed to write system prompt file: {}", e))?;

    let mut cmd = make_claude_command();
    cmd.arg("-p")
        .arg(&message)
        .arg("--output-format")
        .arg("stream-json")
        .arg("--verbose")
        .arg("--max-turns")
        .arg("50")
        .arg("--dangerously-skip-permissions");

    if !model.is_empty() {
        cmd.arg("--model").arg(&model);
    }

    cmd.arg("--append-system-prompt-file")
        .arg(prompt_file.to_string_lossy().as_ref());

    if should_continue {
        cmd.arg("--continue");
    }

    cmd.current_dir(&working_dir)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .env("ANTHROPIC_DISABLE_PROMPT_CACHING", "false");

    let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn claude: {}", e))?;

    let stdout = child.stdout.take().ok_or("Failed to capture stdout")?;
    let stderr = child.stderr.take().ok_or("Failed to capture stderr")?;

    // Read stderr in background for error reporting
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
            let _ = app_err.emit("chat:error", json!({ "error": trimmed }));
        }
        trimmed
    });

    // Process stdout line by line (stream-json format)
    let reader = BufReader::new(stdout);
    let mut lines = reader.lines();
    let mut full_text = String::new();

    while let Ok(Some(line)) = lines.next_line().await {
        let line = line.trim().to_string();
        if line.is_empty() {
            continue;
        }

        // Try to parse as JSON
        let parsed: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(_) => {
                // Not JSON — might be raw text output, treat as text
                if !line.is_empty() {
                    let _ = app.emit("chat:text-delta", json!({ "text": format!("{}\n", line) }));
                    full_text.push_str(&line);
                    full_text.push('\n');
                }
                continue;
            }
        };

        handle_stream_event(&parsed, &app, &mut full_text);
    }

    // Wait for process to complete
    let status = child.wait().await.map_err(|e| format!("Process error: {}", e))?;
    let stderr_output = stderr_handle.await.unwrap_or_default();

    if !status.success() && full_text.is_empty() {
        let err_msg = if !stderr_output.is_empty() {
            stderr_output
        } else {
            format!("Claude process exited with code {}", status.code().unwrap_or(-1))
        };
        let _ = app.emit("chat:error", json!({ "error": err_msg }));
        let _ = app.emit("chat:turn-done", json!({}));
        return Err("Claude process failed".to_string());
    }

    // Mark that we now have a conversation to continue
    state.has_conversation.store(true, Ordering::Relaxed);

    // After every turn, find and emit the most current circuit spec so the
    // Circuit Designer and Specs tab update automatically.
    //
    // Two sources, in priority order:
    //  1. JSON code block extracted from the response text  (design conversations
    //     where Claude didn't write a file)
    //  2. flashforge-spec.json on disk  (responses where Claude used file tools)
    //
    // read_project_spec now returns the *most recently modified* spec across the
    // working directory and all immediate subdirectories, so a freshly written
    // weather-station/flashforge-spec.json will win over a stale root-level one.
    let spec = extract_circuit_spec_from_text(&full_text)
        .or_else(|| crate::circuits::read_project_spec(working_dir.clone()));
    if let Some(spec) = spec {
        // Write to disk if the spec came from text extraction (file tools already
        // wrote it otherwise, so this is a no-op in that case).
        let _ = crate::circuits::write_project_spec(working_dir.clone(), spec.clone());
        if let Ok(payload) = serde_json::to_value(&spec) {
            let _ = app.emit("chat:spec-updated", payload);
        }
    }

    // Geo model spec — triggers real-world building model generation
    // Check this BEFORE cad spec so we can skip the cad auto-gen when geo handles it
    let has_geo_spec = extract_geo_model_spec_from_text(&full_text).is_some();

    // Same pattern for CAD spec (flashforge-cad-spec.json)
    // Skip when a geo_model spec is present — geo generation handles the model
    if !has_geo_spec {
        let cad_spec = extract_cad_spec_from_text(&full_text)
            .or_else(|| crate::cad::read_cad_spec_file(&working_dir));
        if let Some(spec) = cad_spec {
            let _ = crate::cad::write_cad_spec_file(&working_dir, &spec);
            let _ = app.emit("chat:cad-spec-updated", spec);
        }
    }

    // PCB spec (flashforge-pcb.json) — emitted when main chat explicitly generates one
    let pcb_spec_val = crate::pcb_bridge::extract_pcb_spec_from_text(&full_text)
        .or_else(|| {
            crate::pcb::read_pcb_spec_file(&working_dir)
                .and_then(|s| serde_json::to_value(s).ok())
        });
    if let Some(spec_val) = pcb_spec_val {
        if let Ok(spec_struct) = serde_json::from_value::<crate::pcb::PcbSpec>(spec_val.clone()) {
            let _ = crate::pcb::write_pcb_spec_file(&working_dir, &spec_struct);
        }
        let _ = app.emit("chat:pcb-spec-updated", spec_val);
    }

    // Manufacturing spec — triggers the automatic print/CNC pipeline
    if let Some(mfg_spec) = extract_manufacturing_spec_from_text(&full_text) {
        let _ = app.emit("chat:manufacturing-spec", mfg_spec);
    }

    // Emit geo model spec (already detected above)
    if let Some(geo_spec) = extract_geo_model_spec_from_text(&full_text) {
        let _ = app.emit("chat:geo-model-spec", geo_spec);
    }

    let _ = app.emit("chat:turn-done", json!({}));
    Ok(())
}

/// Scan the LLM response text for JSON code blocks that look like a CAD spec
/// (contains "component" and/or "overall_dimensions" keys, but not "board"/"modules").
fn extract_cad_spec_from_text(text: &str) -> Option<serde_json::Value> {
    let mut search = text;
    while let Some(fence_pos) = search.find("```") {
        let after_fence = &search[fence_pos + 3..];
        let content_start = after_fence.find('\n').map(|i| i + 1).unwrap_or(0);
        let content_area = &after_fence[content_start..];
        if let Some(end_pos) = content_area.find("```") {
            let candidate = content_area[..end_pos].trim();
            if candidate.starts_with('{')
                && (candidate.contains("\"component\"")
                    || candidate.contains("\"overall_dimensions\""))
                && !candidate.contains("\"board\"")
                && !candidate.contains("\"modules\"")
            {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(candidate) {
                    if val.get("component").is_some() || val.get("overall_dimensions").is_some() {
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

/// Scan the LLM response text for JSON code blocks that look like a circuit spec
/// (contains "board" and/or "modules" keys). Returns the first valid match.
fn extract_circuit_spec_from_text(text: &str) -> Option<crate::circuits::ProjectSpec> {
    let mut search = text;
    while let Some(fence_pos) = search.find("```") {
        let after_fence = &search[fence_pos + 3..];
        // Skip optional language tag line (e.g. "json\n")
        let content_start = after_fence.find('\n').map(|i| i + 1).unwrap_or(0);
        let content_area = &after_fence[content_start..];
        if let Some(end_pos) = content_area.find("```") {
            let candidate = content_area[..end_pos].trim();
            if candidate.starts_with('{')
                && (candidate.contains("\"board\"") || candidate.contains("\"modules\""))
            {
                if let Ok(spec) =
                    serde_json::from_str::<crate::circuits::ProjectSpec>(candidate)
                {
                    if spec.board.is_some() || !spec.modules.is_empty() {
                        return Some(spec);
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

/// Scan the LLM response text for JSON code blocks that look like a manufacturing spec
/// (contains "manufacturing": true).
fn extract_manufacturing_spec_from_text(text: &str) -> Option<serde_json::Value> {
    let mut search = text;
    while let Some(fence_pos) = search.find("```") {
        let after_fence = &search[fence_pos + 3..];
        let content_start = after_fence.find('\n').map(|i| i + 1).unwrap_or(0);
        let content_area = &after_fence[content_start..];
        if let Some(end_pos) = content_area.find("```") {
            let candidate = content_area[..end_pos].trim();
            if candidate.starts_with('{')
                && candidate.contains("\"manufacturing\"")
                && (candidate.contains("\"slicer_params\"") || candidate.contains("\"cam_params\""))
            {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(candidate) {
                    if val.get("manufacturing").and_then(|v| v.as_bool()).unwrap_or(false) {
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

/// Scan the LLM response text for JSON code blocks that look like a geo model spec
/// (contains "geo_model": true and "query").
fn extract_geo_model_spec_from_text(text: &str) -> Option<serde_json::Value> {
    let mut search = text;
    while let Some(fence_pos) = search.find("```") {
        let after_fence = &search[fence_pos + 3..];
        let content_start = after_fence.find('\n').map(|i| i + 1).unwrap_or(0);
        let content_area = &after_fence[content_start..];
        if let Some(end_pos) = content_area.find("```") {
            let candidate = content_area[..end_pos].trim();
            if candidate.starts_with('{')
                && candidate.contains("\"geo_model\"")
                && candidate.contains("\"query\"")
            {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(candidate) {
                    if val.get("geo_model").and_then(|v| v.as_bool()).unwrap_or(false) {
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

fn handle_stream_event(event: &Value, app: &tauri::AppHandle, full_text: &mut String) {
    let event_type = event.get("type").and_then(|t| t.as_str()).unwrap_or("");

    match event_type {
        // Text content from assistant
        "assistant" => {
            if let Some(msg) = event.get("message") {
                // Could be structured message
                if let Some(text) = msg.get("content").and_then(|c| c.as_str()) {
                    let _ = app.emit("chat:text-delta", json!({ "text": text }));
                    full_text.push_str(text);
                }
            }
            // Direct text field
            if let Some(text) = event.get("text").and_then(|t| t.as_str()) {
                let _ = app.emit("chat:text-delta", json!({ "text": text }));
                full_text.push_str(text);
            }
            // Content blocks
            if let Some(content) = event.get("content") {
                if let Some(arr) = content.as_array() {
                    for block in arr {
                        if block.get("type").and_then(|t| t.as_str()) == Some("text") {
                            if let Some(text) = block.get("text").and_then(|t| t.as_str()) {
                                let _ = app.emit("chat:text-delta", json!({ "text": text }));
                                full_text.push_str(text);
                            }
                        }
                    }
                }
            }
        }

        // Content block events (API-style streaming)
        "content_block_start" => {
            if let Some(block) = event.get("content_block") {
                let block_type = block.get("type").and_then(|t| t.as_str()).unwrap_or("");
                if block_type == "tool_use" {
                    let id = block.get("id").and_then(|v| v.as_str()).unwrap_or("");
                    let name = block.get("name").and_then(|v| v.as_str()).unwrap_or("");
                    let _ = app.emit("chat:tool-start", json!({ "id": id, "name": name }));
                }
            }
        }

        "content_block_delta" => {
            if let Some(delta) = event.get("delta") {
                let delta_type = delta.get("type").and_then(|t| t.as_str()).unwrap_or("");
                if delta_type == "text_delta" {
                    if let Some(text) = delta.get("text").and_then(|t| t.as_str()) {
                        let _ = app.emit("chat:text-delta", json!({ "text": text }));
                        full_text.push_str(text);
                    }
                }
            }
        }

        // Tool use events
        "tool_use" => {
            let id = event.get("id")
                .or_else(|| event.get("tool_use_id"))
                .and_then(|v| v.as_str())
                .unwrap_or("unknown");
            let name = event.get("name")
                .and_then(|v| v.as_str())
                .or_else(|| event.get("tool").and_then(|t| t.get("name")).and_then(|n| n.as_str()))
                .unwrap_or("unknown");
            let input = event.get("input")
                .or_else(|| event.get("tool").and_then(|t| t.get("input")))
                .cloned()
                .unwrap_or(json!({}));

            let _ = app.emit("chat:tool-exec", json!({
                "id": id,
                "name": name,
                "input": input,
            }));
        }

        // Tool results
        "tool_result" => {
            let id = event.get("tool_use_id")
                .or_else(|| event.get("id"))
                .and_then(|v| v.as_str())
                .unwrap_or("unknown");
            let content = event.get("content")
                .or_else(|| event.get("output"))
                .map(|v| {
                    if let Some(s) = v.as_str() {
                        s.to_string()
                    } else {
                        serde_json::to_string_pretty(v).unwrap_or_default()
                    }
                })
                .unwrap_or_default();

            let _ = app.emit("chat:tool-result", json!({
                "id": id,
                "name": event.get("name").and_then(|n| n.as_str()).unwrap_or(""),
                "result": content,
            }));
        }

        // Result/completion
        "result" => {
            // Final result — may contain the full text
            if let Some(text) = event.get("result").and_then(|r| r.as_str()) {
                if full_text.is_empty() {
                    let _ = app.emit("chat:text-delta", json!({ "text": text }));
                    full_text.push_str(text);
                }
            }
            // May also have subtype
            if let Some(subtype) = event.get("subtype").and_then(|s| s.as_str()) {
                if subtype == "tool_result" {
                    let id = event.get("tool_use_id").and_then(|v| v.as_str()).unwrap_or("unknown");
                    let content = event.get("content")
                        .map(|v| serde_json::to_string_pretty(v).unwrap_or_default())
                        .unwrap_or_default();
                    let _ = app.emit("chat:tool-result", json!({
                        "id": id,
                        "name": "",
                        "result": content,
                    }));
                }
            }
        }

        // Message start/stop (API-style)
        "message_start" | "message_stop" | "message_delta" | "ping" => {
            // Ignore these
        }

        _ => {
            // Unknown event type — check for any text content we can extract
            if let Some(text) = event.get("text").and_then(|t| t.as_str()) {
                let _ = app.emit("chat:text-delta", json!({ "text": text }));
                full_text.push_str(text);
            }
        }
    }
}

#[tauri::command]
pub fn set_model(state: State<BridgeState>, model: String) {
    *state.model.lock().unwrap() = model;
}

#[tauri::command]
pub fn get_model(state: State<BridgeState>) -> String {
    state.model.lock().unwrap().clone()
}

#[tauri::command]
pub fn set_working_dir(state: State<BridgeState>, dir: String) {
    *state.working_dir.lock().unwrap() = dir;
}

#[tauri::command]
pub fn get_working_dir(state: State<BridgeState>) -> String {
    state.working_dir.lock().unwrap().clone()
}

#[tauri::command]
pub fn clear_conversation(state: State<BridgeState>) {
    state.has_conversation.store(false, Ordering::Relaxed);
}
