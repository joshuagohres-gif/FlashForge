use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;
use std::time::Duration;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CadResponse {
    pub success: bool,
    pub json_output: String,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CadProject {
    pub name: String,
    #[serde(default = "default_units")]
    pub units: String,
    pub operations: Vec<serde_json::Value>,
    #[serde(default)]
    pub materials: std::collections::HashMap<String, CadMaterial>,
    #[serde(default)]
    pub metadata: CadMetadata,
}

fn default_units() -> String { "mm".to_string() }

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct CadMetadata {
    pub description: Option<String>,
    pub author: Option<String>,
    pub version: Option<String>,
    pub spec_source: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CadMaterial {
    #[serde(default = "default_color")]
    pub color: String,
    #[serde(default = "default_metalness")]
    pub metalness: f64,
    #[serde(default = "default_roughness")]
    pub roughness: f64,
    #[serde(default = "default_opacity")]
    pub opacity: f64,
}

fn default_color() -> String { "#4488cc".to_string() }
fn default_metalness() -> f64 { 0.3 }
fn default_roughness() -> f64 { 0.6 }
fn default_opacity() -> f64 { 1.0 }

impl Default for CadMaterial {
    fn default() -> Self {
        Self {
            color: default_color(),
            metalness: default_metalness(),
            roughness: default_roughness(),
            opacity: default_opacity(),
        }
    }
}

const CAD_SYSTEM_PROMPT: &str = r##"You are a precision CAD model generator. Output ONLY valid JSON — no markdown fences, no explanation text before or after, no comments. Start your response with { and end with }. The JSON must follow this exact schema:

{
  "name": "Part Name",
  "units": "mm",
  "operations": [ ... ],
  "materials": {
    "body": { "color": "#4488cc", "metalness": 0.3, "roughness": 0.6, "opacity": 1.0 },
    "accent": { "color": "#cc4444", "metalness": 0.5, "roughness": 0.4, "opacity": 1.0 }
  }
}

OPERATION TYPES (use these to build complex professional parts):

PRIMITIVES (all support "center":true and "transform":{"position":[x,y,z],"rotation":{"axis":[0,1,0],"angle":DEG}}):
- {"type":"box","params":{"width":W,"height":H,"depth":D,"center":true},"material":"body","transform":{"position":[x,y,z]}}
- {"type":"rounded_box","params":{"width":W,"height":H,"depth":D,"radius":R,"segments":2},"material":"body","transform":{"position":[x,y,z]}}
- {"type":"cylinder","params":{"radius":R,"height":H,"segments":64,"center":true},"transform":{"position":[x,y,z]}}
- {"type":"sphere","params":{"radius":R,"segments":48},"transform":{"position":[x,y,z]}}
- {"type":"cone","params":{"radius_bottom":R1,"radius_top":R2,"height":H,"segments":64}} (set radius_top=0 for sharp cone, radius_top=radius_bottom for cylinder, any value in between for frustum)
- {"type":"torus","params":{"major_radius":R1,"minor_radius":R2}}
- {"type":"tube","params":{"outer_radius":R1,"inner_radius":R2,"height":H,"segments":64}}
- {"type":"wedge","params":{"width":W,"height":H,"depth":D}}
- {"type":"polygon","params":{"radius":R,"sides":N,"height":H}} (regular polygon extrusion, e.g. sides=6 for hex)

SKETCH-BASED:
- {"type":"extrude","params":{"profile":[[x,y],...], "height":H, "bevel_enabled":false, "bevel_thickness":0, "bevel_size":0}}
- {"type":"revolve","params":{"profile":[[x,y],...], "angle":360, "segments":64}}
- {"type":"loft","params":{"profiles":[[[x,y],...],[[x,y],...]], "steps":32}}
- {"type":"sweep","params":{"profile":[[x,y],...], "path":[[x,y,z],...], "closed":false}}

FEATURES:
- {"type":"hole","params":{"radius":R,"depth":D,"position":[x,y,z],"direction":[0,-1,0]}} (creates cylinder subtract)
- {"type":"counterbore","params":{"hole_radius":R1,"bore_radius":R2,"hole_depth":D1,"bore_depth":D2,"position":[x,y,z]}}
- {"type":"countersink","params":{"hole_radius":R1,"sink_radius":R2,"hole_depth":D,"sink_angle":82,"position":[x,y,z]}}
- {"type":"slot","params":{"width":W,"length":L,"depth":D,"position":[x,y,z],"direction":[1,0,0]}}
- {"type":"pocket","params":{"width":W,"depth_cut":D,"length":L,"corner_radius":R,"position":[x,y,z]}}
- {"type":"boss","params":{"radius":R,"height":H,"position":[x,y,z]}} (cylindrical protrusion)
- {"type":"rib","params":{"width":W,"height":H,"depth":D,"position":[x,y,z]}} (structural rib)
- {"type":"chamfer","params":{"target":IDX,"size":S}} (visual indicator only)
- {"type":"fillet","params":{"target":IDX,"radius":R}} (visual indicator only)
- {"type":"shell","params":{"target":IDX,"thickness":T,"open_faces":["top"]}} (hollow out, visual indicator)
- {"type":"thread","params":{"radius":R,"pitch":P,"height":H,"position":[x,y,z]}} (helical thread)

PATTERNS:
- {"type":"linear_pattern","params":{"target":IDX,"direction":[1,0,0],"count":N,"spacing":S}}
- {"type":"circular_pattern","params":{"target":IDX,"axis":[0,1,0],"center":[0,0,0],"count":N}}
- {"type":"mirror_pattern","params":{"target":IDX,"plane":"YZ"}} (planes: XY, XZ, YZ)

BOOLEANS:
- {"type":"union","params":{"targets":[IDX1,IDX2,...]}}
- {"type":"subtract","params":{"target":IDX,"tool":IDX2}} (removes tool from target)
- {"type":"intersect","params":{"targets":[IDX1,IDX2]}}

TRANSFORMS (modify existing operation by index):
- {"type":"translate","params":{"target":IDX,"vector":[x,y,z]}}
- {"type":"rotate","params":{"target":IDX,"axis":[0,1,0],"angle":DEG}}
- {"type":"scale","params":{"target":IDX,"factors":[sx,sy,sz]}}
- {"type":"mirror","params":{"target":IDX,"plane":"YZ"}}

TEXT:
- {"type":"text_3d","params":{"text":"LABEL","size":10,"height":2,"font":"helvetiker"}}

IDX = zero-based index into the operations array (the Nth element of the "operations" array, 0-based).
All dimensions in millimeters. Use "center":true to center primitives at their local origin.
Use "transform":{"position":[x,y,z]} on any operation to position it in world space.
Use "transform":{"position":[x,y,z],"rotation":{"axis":[0,1,0],"angle":45}} to position AND rotate in one step.
Use "material":"key" to assign materials defined in the materials object.

BOOLEAN SEMANTICS:
- subtract: {"type":"subtract","params":{"target":IDX_A,"tool":IDX_B}} — removes tool shape (B) from target body (A). The result replaces A. B is consumed (hidden).
- union: {"type":"union","params":{"targets":[IDX_A,IDX_B,...]}} — merges all listed shapes into one. All listed shapes are consumed.
- intersect: {"type":"intersect","params":{"targets":[IDX_A,IDX_B]}} — keeps only the overlapping volume. Both shapes consumed.
- IMPORTANT: Always reference the ORIGINAL index of an operation as it appears in the array. Boolean ops do not renumber subsequent indices.

DESIGN GUIDELINES:
- Start with the main body shape, then add features (holes, fillets, patterns)
- Use boolean subtract for cutouts, pockets, and holes
- Use patterns for repeated features (mounting holes, ventilation slots)
- Add materials for visual distinction (body, accent, transparent sections)
- Use realistic dimensions for the described part
- For enclosures: use shell operation to hollow the body, add connector cutouts as subtract, add mounting bosses as boss operations
- For mechanical parts: include threads, chamfers at entry points, counterbores for bolt heads
- For PCB-related parts: standard M3 hole = 3.2mm radius, M3 clearance = 1.75mm radius, standoff height = 5mm
- Ensure all boolean targets/tools reference valid zero-based operation indices
- Place parts so they sit on the XZ ground plane (Y=0 is floor)
- Complex objects should use 15-40 operations — be thorough and detailed
- Always include proper chamfers and fillets on mechanical parts for realism
- For enclosures: wall_thickness shell + subtract for each connector port/button/LED aperture + circular_pattern for vent holes + linear_pattern for mounting screws

COMPLEXITY GUIDELINES (use more operations for better results):
- Simple bracket: 5-8 operations
- PCB enclosure: 15-25 operations (body + shell + ports + vents + mounting + labels)
- Mechanical assembly part: 10-20 operations
- Industrial component: 20-40 operations

When given a SPEC SHEET, interpret it precisely:
- Convert ALL described features into operations — omit nothing
- Respect all stated dimensions and tolerances
- Include all mounting holes, cutouts, ribs, bosses, and patterns mentioned
- Apply appropriate materials and surface finishes
- Add draft angles and manufacturing features where appropriate"##;

#[tauri::command]
pub async fn generate_cad(prompt: String, model: Option<String>) -> Result<CadResponse, String> {
    let model_name = model.unwrap_or_else(|| "claude-sonnet-4-6".to_string());

    let full_prompt = format!("{}\n\nGenerate the CAD model JSON for:\n{}", CAD_SYSTEM_PROMPT, prompt);

    // Route to Claude CLI for any claude-* model
    if model_name.starts_with("claude") {
        return generate_cad_claude(&full_prompt, &model_name).await;
    }

    // Ollama fallback
    let body = serde_json::json!({
        "model": model_name,
        "prompt": full_prompt,
        "stream": false,
        "options": {
            "temperature": 0.1,
            "num_ctx": 8192,
            "num_predict": 4096
        }
    });

    let output = Command::new("curl")
        .args([
            "-s", "-X", "POST",
            "http://localhost:11434/api/generate",
            "-H", "Content-Type: application/json",
            "-d", &body.to_string(),
            "--max-time", "120",
        ])
        .output()
        .map_err(|e| format!("Failed to call Ollama: {}", e))?;

    let response_text = String::from_utf8_lossy(&output.stdout).to_string();

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        return Ok(CadResponse {
            success: false,
            json_output: String::new(),
            error: Some(format!("Ollama error: {}", stderr)),
        });
    }

    let ollama_resp: serde_json::Value =
        serde_json::from_str(&response_text).map_err(|e| format!("Parse error: {}", e))?;

    let generated = ollama_resp["response"]
        .as_str()
        .unwrap_or("")
        .to_string();

    parse_cad_response(generated)
}

/// Call the Claude CLI and extract a CAD JSON response.
async fn generate_cad_claude(prompt: &str, model: &str) -> Result<CadResponse, String> {
    use tokio::io::AsyncWriteExt;

    let mut cmd = crate::claude_bridge::make_claude_command();
    // Use "-p -" to read the prompt from stdin — avoids OS arg-length limits
    // and prevents the CLI from waiting on a TTY for interactive input.
    cmd.args(["-p", "-", "--output-format", "text", "--dangerously-skip-permissions"]);

    if !model.is_empty() {
        cmd.args(["--model", model]);
    }

    cmd.stdin(std::process::Stdio::piped());
    cmd.stdout(std::process::Stdio::piped());
    cmd.stderr(std::process::Stdio::piped());

    let mut child = cmd.spawn()
        .map_err(|e| format!("Claude CLI not available: {}. Ensure 'claude' is in your PATH.", e))?;

    // Write prompt to stdin then close the pipe so the CLI sees EOF.
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(prompt.as_bytes()).await
            .map_err(|e| format!("Failed to write prompt to claude stdin: {}", e))?;
        // Drop closes stdin, signalling EOF to the CLI
    }

    let output = tokio::time::timeout(Duration::from_secs(180), child.wait_with_output())
        .await
        .map_err(|_| "CAD generation timed out after 180 seconds".to_string())?
        .map_err(|e| format!("Claude CLI error: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        return Ok(CadResponse {
            success: false,
            json_output: String::new(),
            error: Some(format!("Claude error: {}", stderr.lines().take(5).collect::<Vec<_>>().join(" "))),
        });
    }

    let text = String::from_utf8_lossy(&output.stdout).to_string();
    parse_cad_response(text)
}

const KNOWN_OP_TYPES: &[&str] = &[
    // Primitives
    "box", "rounded_box", "cylinder", "sphere", "cone", "torus", "tube", "wedge", "polygon",
    // Sketch-based
    "extrude", "revolve", "loft", "sweep",
    // Features
    "hole", "counterbore", "countersink", "slot", "pocket", "boss", "rib",
    "chamfer", "fillet", "shell", "thread",
    // Patterns
    "linear_pattern", "circular_pattern", "mirror_pattern",
    // Booleans
    "union", "subtract", "intersect",
    // Transforms
    "translate", "rotate", "scale", "mirror",
    // Text
    "text_3d",
];

/// Shared JSON extraction + validation for both Ollama and Claude responses.
fn parse_cad_response(raw: String) -> Result<CadResponse, String> {
    let json_str = extract_json(&raw);
    match serde_json::from_str::<serde_json::Value>(&json_str) {
        Ok(val) => {
            if let Some(ops) = val.get("operations").and_then(|v| v.as_array()) {
                // Warn about unknown op types but still succeed
                let unknown: Vec<String> = ops.iter()
                    .filter_map(|op| op.get("type").and_then(|t| t.as_str()))
                    .filter(|t| !KNOWN_OP_TYPES.contains(t))
                    .map(|t| t.to_string())
                    .collect();
                let warning = if unknown.is_empty() {
                    None
                } else {
                    Some(format!("Unknown operation types (will be skipped): {}", unknown.join(", ")))
                };
                Ok(CadResponse {
                    success: true,
                    json_output: serde_json::to_string_pretty(&val).unwrap_or(json_str),
                    error: warning,
                })
            } else {
                Ok(CadResponse {
                    success: false,
                    json_output: json_str,
                    error: Some("JSON missing 'operations' array".to_string()),
                })
            }
        }
        Err(e) => Ok(CadResponse {
            success: false,
            json_output: raw,
            error: Some(format!("Invalid JSON: {}", e)),
        }),
    }
}

#[tauri::command]
pub async fn generate_cad_from_spec(spec: String, model: Option<String>) -> Result<CadResponse, String> {
    let prompt = format!(
        "Convert this component specification into a precise CAD model. \
         Implement EVERY feature described. Use exact dimensions. \
         Include all holes, cutouts, fillets, and patterns specified.\n\n\
         SPECIFICATION:\n{}",
        spec
    );
    generate_cad(prompt, model).await
}

// ── CAD spec file helpers (flashforge-cad-spec.json) ─────────────────────────

/// Return the most recently modified flashforge-cad-spec.json in `directory`
/// or any immediate subdirectory. Mirrors the same tie-break logic used for
/// the circuit spec so a freshly-generated subdirectory spec wins over a
/// stale root-level one.
pub fn read_cad_spec_file(directory: &str) -> Option<serde_json::Value> {
    let dir = Path::new(directory);
    let mut best: Option<(std::time::SystemTime, std::path::PathBuf)> = None;

    let mut consider = |path: std::path::PathBuf| {
        if path.exists() {
            let mtime = std::fs::metadata(&path)
                .ok()
                .and_then(|m| m.modified().ok())
                .unwrap_or(std::time::SystemTime::UNIX_EPOCH);
            if best.as_ref().map_or(true, |(t, _)| mtime > *t) {
                best = Some((mtime, path));
            }
        }
    };

    consider(dir.join("flashforge-cad-spec.json"));
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            if entry.path().is_dir() {
                consider(entry.path().join("flashforge-cad-spec.json"));
            }
        }
    }

    best.and_then(|(_, path)| {
        std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
    })
}

pub fn write_cad_spec_file(directory: &str, spec: &serde_json::Value) -> Result<(), String> {
    let path = Path::new(directory).join("flashforge-cad-spec.json");
    let content = serde_json::to_string_pretty(spec)
        .map_err(|e| format!("Serialize error: {}", e))?;
    std::fs::write(&path, content).map_err(|e| format!("Write error: {}", e))?;
    Ok(())
}

#[tauri::command]
pub fn read_cad_spec(directory: String) -> Option<serde_json::Value> {
    read_cad_spec_file(&directory)
}

#[tauri::command]
pub fn write_cad_spec(directory: String, spec: serde_json::Value) -> Result<(), String> {
    write_cad_spec_file(&directory, &spec)
}

// ─────────────────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn save_cad_project(directory: String, project: CadProject) -> Result<String, String> {
    let path = Path::new(&directory).join("flashforge-cad.json");
    let content = serde_json::to_string_pretty(&project)
        .map_err(|e| format!("Serialize error: {}", e))?;
    std::fs::write(&path, &content)
        .map_err(|e| format!("Write error: {}", e))?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn load_cad_project(directory: String) -> Option<CadProject> {
    let path = Path::new(&directory).join("flashforge-cad.json");
    if !path.exists() { return None; }
    let content = std::fs::read_to_string(&path).ok()?;
    serde_json::from_str(&content).ok()
}

#[tauri::command]
pub fn list_cad_models() -> Vec<String> {
    // Claude models always listed first — these use the Claude CLI backend
    let mut models: Vec<String> = vec![
        "claude-sonnet-4-6".to_string(),
        "claude-opus-4-6".to_string(),
        "claude-haiku-4-5-20251001".to_string(),
    ];

    // Append any local Ollama models (optional fallback)
    if let Some(out) = Command::new("ollama").arg("list").output().ok() {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            let mut ollama: Vec<String> = text.lines()
                .skip(1)
                .filter_map(|line| {
                    let name = line.split_whitespace().next()?;
                    Some(name.to_string())
                })
                .collect();
            ollama.sort();
            models.extend(ollama);
        }
    }

    models
}

// ── Geo-Aware CAD Generation ─────────────────────────────────────────────────

/// Convert GeoBuilding data into CAD operations JSON — no LLM round-trip.
///
/// CadViewer coordinate conventions:
/// Famous landmark profiles — hand-crafted CAD operations for iconic buildings
/// where OSM data is insufficient or the building has a distinctive shape that
/// generic tiers can't capture.
fn try_famous_building_profile(geo: &crate::geo::GeoBuilding) -> Option<serde_json::Value> {
    let name_lower = geo.name.to_lowercase();

    // Match on building name
    let profile = if name_lower.contains("taipei 101") || name_lower.contains("台北101") {
        Some(build_taipei_101())
    } else if name_lower.contains("eiffel") {
        Some(build_eiffel_tower())
    } else if name_lower.contains("chrysler") && name_lower.contains("building") {
        Some(build_chrysler_building())
    } else if name_lower.contains("one world trade") || name_lower.contains("freedom tower") {
        Some(build_one_wtc())
    } else {
        None
    };

    profile.map(|(ops, mats, height_m)| {
        serde_json::json!({
            "name": geo.name,
            "units": "mm",
            "operations": ops,
            "materials": mats,
            "metadata": {
                "source": "FlashForge landmark profile",
                "height_m": height_m.to_string(),
                "location": format!("{:.4}, {:.4}", geo.lat, geo.lon)
            }
        })
    })
}

/// Taipei 101: 508m, 8-segment pagoda tower + podium + spire
fn build_taipei_101() -> (Vec<serde_json::Value>, serde_json::Value, f64) {
    let mut ops = Vec::new();
    let base_w = 60.0; // mm at 1:1000

    // Podium (floors 1-5): wide base
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": base_w, "height": 25.0, "depth": base_w },
        "material": "body",
        "transform": { "position": [0, 12.5, 0] },
        "visible": true
    }));

    // 8 pagoda segments (floors 6-90): each segment tapers inward
    let segment_h = 42.0; // ~42mm each, 8 segments = 336mm
    let mut y = 25.0;
    for i in 0..8 {
        let taper = 1.0 - (i as f64 * 0.035); // each segment slightly narrower
        let w = 42.0 * taper;
        // Each segment has a slight flare at the bottom (pagoda style)
        ops.push(serde_json::json!({
            "type": "box",
            "params": { "width": w + 2.0, "height": 3.0, "depth": w + 2.0 },
            "material": "accent",
            "transform": { "position": [0, y + 1.5, 0] },
            "visible": true
        }));
        ops.push(serde_json::json!({
            "type": "box",
            "params": { "width": w, "height": segment_h, "depth": w },
            "material": "body",
            "transform": { "position": [0, y + segment_h / 2.0, 0] },
            "visible": true
        }));
        y += segment_h;
    }

    // Upper tower (floors 91-101)
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 22.0, "height": 50.0, "depth": 22.0 },
        "material": "body",
        "transform": { "position": [0, y + 25.0, 0] },
        "visible": true
    }));
    y += 50.0;

    // Spire: 60m = 60mm
    ops.push(serde_json::json!({
        "type": "cylinder",
        "params": { "radiusTop": 0.3, "radiusBottom": 4.0, "height": 60.0 },
        "material": "metal",
        "transform": { "position": [0, y + 30.0, 0] },
        "visible": true
    }));

    // Base plate
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 70.0, "height": 1.0, "depth": 70.0 },
        "material": "base",
        "transform": { "position": [0, -0.5, 0] },
        "visible": true
    }));

    let mats = serde_json::json!({
        "body": { "color": "#4a8faa", "metalness": 0.4, "roughness": 0.4, "opacity": 1.0 },
        "accent": { "color": "#2a6080", "metalness": 0.5, "roughness": 0.3, "opacity": 1.0 },
        "metal": { "color": "#cccccc", "metalness": 0.9, "roughness": 0.15, "opacity": 1.0 },
        "base": { "color": "#3a3a3a", "metalness": 0.0, "roughness": 0.9, "opacity": 1.0 }
    });

    (ops, mats, 508.0)
}

/// Eiffel Tower: 330m, lattice approximated as tapered sections
fn build_eiffel_tower() -> (Vec<serde_json::Value>, serde_json::Value, f64) {
    let mut ops = Vec::new();

    // 4 legs at the base (simplified as angled boxes)
    let leg_spread = 50.0; // mm
    let leg_h = 115.0; // first platform height
    for &(dx, dz) in &[(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
        ops.push(serde_json::json!({
            "type": "box",
            "params": { "width": 8.0, "height": leg_h, "depth": 8.0 },
            "material": "body",
            "transform": { "position": [dx * leg_spread / 2.0 * 0.5, leg_h / 2.0, dz * leg_spread / 2.0 * 0.5] },
            "visible": true
        }));
    }

    // First platform
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 45.0, "height": 4.0, "depth": 45.0 },
        "material": "body",
        "transform": { "position": [0, 115.0, 0] },
        "visible": true
    }));

    // Middle section (tapered)
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 28.0, "height": 50.0, "depth": 28.0 },
        "material": "body",
        "transform": { "position": [0, 141.0, 0] },
        "visible": true
    }));

    // Second platform
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 22.0, "height": 3.0, "depth": 22.0 },
        "material": "body",
        "transform": { "position": [0, 167.5, 0] },
        "visible": true
    }));

    // Upper section
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 12.0, "height": 100.0, "depth": 12.0 },
        "material": "body",
        "transform": { "position": [0, 220.0, 0] },
        "visible": true
    }));

    // Top platform + antenna
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 8.0, "height": 3.0, "depth": 8.0 },
        "material": "body",
        "transform": { "position": [0, 271.5, 0] },
        "visible": true
    }));
    ops.push(serde_json::json!({
        "type": "cylinder",
        "params": { "radiusTop": 0.2, "radiusBottom": 2.0, "height": 57.0 },
        "material": "metal",
        "transform": { "position": [0, 301.5, 0] },
        "visible": true
    }));

    // Base plate
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 60.0, "height": 1.0, "depth": 60.0 },
        "material": "base",
        "transform": { "position": [0, -0.5, 0] },
        "visible": true
    }));

    let mats = serde_json::json!({
        "body": { "color": "#6b5c4a", "metalness": 0.6, "roughness": 0.5, "opacity": 1.0 },
        "metal": { "color": "#888888", "metalness": 0.8, "roughness": 0.3, "opacity": 1.0 },
        "base": { "color": "#3a3a3a", "metalness": 0.0, "roughness": 0.9, "opacity": 1.0 }
    });

    (ops, mats, 330.0)
}

/// Chrysler Building: 319m, art deco crown with triangular windows + eagle gargoyles
fn build_chrysler_building() -> (Vec<serde_json::Value>, serde_json::Value, f64) {
    let mut ops = Vec::new();

    // Base (floors 1-30)
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 60.0, "height": 120.0, "depth": 40.0 },
        "material": "body",
        "transform": { "position": [0, 60.0, 0] },
        "visible": true
    }));
    // Setback (floors 31-60)
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 38.0, "height": 100.0, "depth": 28.0 },
        "material": "body",
        "transform": { "position": [0, 170.0, 0] },
        "visible": true
    }));
    // Crown section — 7 stacked arches getting narrower
    let mut y = 220.0;
    for i in 0..7 {
        let w = 26.0 - i as f64 * 3.0;
        let h = 8.0;
        ops.push(serde_json::json!({
            "type": "box",
            "params": { "width": w, "height": h, "depth": w },
            "material": "crown",
            "transform": { "position": [0, y + h / 2.0, 0] },
            "visible": true
        }));
        y += h;
    }
    // Spire
    ops.push(serde_json::json!({
        "type": "cylinder",
        "params": { "radiusTop": 0.2, "radiusBottom": 3.0, "height": 43.0 },
        "material": "metal",
        "transform": { "position": [0, y + 21.5, 0] },
        "visible": true
    }));
    // Base plate
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 65.0, "height": 1.0, "depth": 45.0 },
        "material": "base",
        "transform": { "position": [0, -0.5, 0] },
        "visible": true
    }));

    let mats = serde_json::json!({
        "body": { "color": "#d4c9a8", "metalness": 0.1, "roughness": 0.7, "opacity": 1.0 },
        "crown": { "color": "#c0c0c0", "metalness": 0.8, "roughness": 0.2, "opacity": 1.0 },
        "metal": { "color": "#e0e0e0", "metalness": 0.9, "roughness": 0.15, "opacity": 1.0 },
        "base": { "color": "#3a3a3a", "metalness": 0.0, "roughness": 0.9, "opacity": 1.0 }
    });

    (ops, mats, 319.0)
}

/// One World Trade Center: 541m, tapered square twisted 45°
fn build_one_wtc() -> (Vec<serde_json::Value>, serde_json::Value, f64) {
    let mut ops = Vec::new();

    // Podium base
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 63.0, "height": 60.0, "depth": 63.0 },
        "material": "body",
        "transform": { "position": [0, 30.0, 0] },
        "visible": true
    }));
    // Main tower — tapers from 63m base to ~45m at top
    // Approximate with 4 sections
    let sections = [(63.0, 120.0), (56.0, 120.0), (50.0, 120.0), (45.0, 61.0)];
    let mut y = 60.0;
    for &(w, h) in &sections {
        ops.push(serde_json::json!({
            "type": "box",
            "params": { "width": w, "height": h, "depth": w },
            "material": "glass",
            "transform": { "position": [0, y + h / 2.0, 0] },
            "visible": true
        }));
        y += h;
    }
    // Antenna/spire
    ops.push(serde_json::json!({
        "type": "cylinder",
        "params": { "radiusTop": 0.3, "radiusBottom": 3.0, "height": 60.0 },
        "material": "metal",
        "transform": { "position": [0, y + 30.0, 0] },
        "visible": true
    }));
    // Base plate
    ops.push(serde_json::json!({
        "type": "box",
        "params": { "width": 70.0, "height": 1.0, "depth": 70.0 },
        "material": "base",
        "transform": { "position": [0, -0.5, 0] },
        "visible": true
    }));

    let mats = serde_json::json!({
        "body": { "color": "#e0e0e0", "metalness": 0.1, "roughness": 0.6, "opacity": 1.0 },
        "glass": { "color": "#8ab4d0", "metalness": 0.5, "roughness": 0.1, "opacity": 0.9 },
        "metal": { "color": "#cccccc", "metalness": 0.9, "roughness": 0.2, "opacity": 1.0 },
        "base": { "color": "#3a3a3a", "metalness": 0.0, "roughness": 0.9, "opacity": 1.0 }
    });

    (ops, mats, 541.0)
}

///   - `box`: {width, height, depth} — Y-up, centered at origin
///   - `cylinder`/`cone`: {radiusTop, radiusBottom, height} — Y-up, centered
///   - `extrude`: profile in XY, extrudes along +Z → needs -90° X rotation for Y-up
fn geo_to_cad_json(geo: &crate::geo::GeoBuilding) -> serde_json::Value {
    // Check for a known landmark profile first
    if let Some(result) = try_famous_building_profile(geo) {
        return result;
    }

    let mut operations = Vec::new();
    let total_height = geo.height.unwrap_or_else(|| {
        geo.levels.map(|l| l as f64 * 3.5).unwrap_or(50.0)
    });
    let levels = geo.levels.unwrap_or((total_height / 3.5).round() as u32);
    let is_tall = levels > 20;

    // Read building color from OSM tag, or default
    let body_color = geo.raw_tags.get("building:colour")
        .map(|c| color_name_to_hex(c))
        .unwrap_or_else(|| "#b8a088".to_string());

    if !geo.footprint.is_empty() {
        // Center the footprint at origin
        let cx: f64 = geo.footprint.iter().map(|p| p[0]).sum::<f64>() / geo.footprint.len() as f64;
        let cy: f64 = geo.footprint.iter().map(|p| p[1]).sum::<f64>() / geo.footprint.len() as f64;

        let centered: Vec<[f64; 2]> = geo.footprint.iter()
            .map(|p| [p[0] - cx, p[1] - cy])
            .collect();

        // Compute bounding box
        let min_x = centered.iter().map(|p| p[0]).fold(f64::MAX, f64::min);
        let max_x = centered.iter().map(|p| p[0]).fold(f64::MIN, f64::max);
        let min_z = centered.iter().map(|p| p[1]).fold(f64::MAX, f64::min);
        let max_z = centered.iter().map(|p| p[1]).fold(f64::MIN, f64::max);
        let width = max_x - min_x;
        let depth = max_z - min_z;

        if is_tall {
            // ── Tall building: tiered setback silhouette ──
            // Each tier is a box centered at its Y midpoint. No thin decorative
            // elements that cause z-fighting.
            let tiers: Vec<(f64, f64)> = if levels > 80 {
                vec![
                    (0.35, 1.0),   // base: full footprint
                    (0.25, 0.70),  // middle setback
                    (0.18, 0.45),  // upper tower
                    (0.12, 0.25),  // narrow tower
                    (0.10, 0.0),   // 0.0 = spire marker
                ]
            } else if levels > 40 {
                vec![(0.45, 1.0), (0.30, 0.65), (0.25, 0.35)]
            } else {
                vec![(0.60, 1.0), (0.40, 0.60)]
            };

            let mut y_base = 0.0_f64;
            for &(h_frac, w_frac) in &tiers {
                let tier_h = total_height * h_frac;
                if w_frac <= 0.0 {
                    // Spire: tapered cylinder
                    let r = width.min(depth) * 0.06;
                    operations.push(serde_json::json!({
                        "type": "cylinder",
                        "params": {
                            "radiusTop": 0.15,
                            "radiusBottom": r,
                            "height": tier_h
                        },
                        "material": "metal",
                        "transform": { "position": [0, y_base + tier_h / 2.0, 0] },
                        "visible": true
                    }));
                } else {
                    operations.push(serde_json::json!({
                        "type": "box",
                        "params": { "width": width * w_frac, "height": tier_h, "depth": depth * w_frac },
                        "material": "body",
                        "transform": { "position": [0, y_base + tier_h / 2.0, 0] },
                        "visible": true
                    }));
                }
                y_base += tier_h;
            }
        } else {
            // ── Short/medium building: single extrusion from footprint ���─
            let profile: Vec<Vec<f64>> = centered.iter().map(|p| vec![p[0], p[1]]).collect();
            operations.push(serde_json::json!({
                "type": "extrude",
                "params": { "profile": profile, "height": total_height },
                "material": "body",
                "transform": {
                    "position": [0, 0, 0],
                    "rotation": { "axis": [1, 0, 0], "angle": -90 }
                },
                "visible": true
            }));

            // Roof only for distinctive shapes
            match geo.roof_shape.as_deref() {
                Some("dome") => {
                    operations.push(serde_json::json!({
                        "type": "sphere",
                        "params": { "radius": width.min(depth) / 2.0 },
                        "material": "body",
                        "transform": { "position": [0, total_height, 0] },
                        "visible": true
                    }));
                }
                Some("pyramidal") | Some("pyramid") => {
                    operations.push(serde_json::json!({
                        "type": "cone",
                        "params": {
                            "radiusBottom": width.min(depth) / 2.0,
                            "radiusTop": 0.0,
                            "height": total_height * 0.15
                        },
                        "material": "body",
                        "transform": { "position": [0, total_height + total_height * 0.075, 0] },
                        "visible": true
                    }));
                }
                _ => {} // flat roof - no extra geometry
            }
        }

        // Base plate
        operations.push(serde_json::json!({
            "type": "box",
            "params": { "width": width + 4.0, "height": 1.0, "depth": depth + 4.0 },
            "material": "base",
            "transform": { "position": [0, -0.5, 0] },
            "visible": true
        }));
    } else {
        // No footprint - simple box
        operations.push(serde_json::json!({
            "type": "box",
            "params": { "width": 20.0, "height": total_height, "depth": 20.0 },
            "material": "body",
            "transform": { "position": [0, total_height / 2.0, 0] },
            "visible": true
        }));
        operations.push(serde_json::json!({
            "type": "box",
            "params": { "width": 24.0, "height": 1.0, "depth": 24.0 },
            "material": "base",
            "transform": { "position": [0, -0.5, 0] },
            "visible": true
        }));
    }

    serde_json::json!({
        "name": geo.name,
        "units": "mm",
        "operations": operations,
        "materials": {
            "body": { "color": body_color, "metalness": 0.15, "roughness": 0.65, "opacity": 1.0 },
            "base": { "color": "#3a3a3a", "metalness": 0.0, "roughness": 0.9, "opacity": 1.0 },
            "metal": { "color": "#b0b0b0", "metalness": 0.9, "roughness": 0.2, "opacity": 1.0 }
        },
        "metadata": {
            "source": "OpenStreetMap",
            "building_levels": geo.levels,
            "height_m": geo.raw_tags.get("height").cloned(),
            "architecture": geo.raw_tags.get("building:architecture").cloned(),
            "location": format!("{:.4}, {:.4}", geo.lat, geo.lon)
        }
    })
}

/// Convert common color names to hex (OSM building:colour values)
fn color_name_to_hex(color: &str) -> String {
    match color.to_lowercase().as_str() {
        "beige" => "#c8b898".to_string(),
        "white" => "#f0f0f0".to_string(),
        "grey" | "gray" => "#999999".to_string(),
        "brown" => "#8b6914".to_string(),
        "red" => "#b03030".to_string(),
        "yellow" => "#d4b030".to_string(),
        "cream" => "#fffdd0".to_string(),
        "sandstone" => "#c2b280".to_string(),
        "brick" => "#a0522d".to_string(),
        "limestone" => "#d4c9a8".to_string(),
        "glass" => "#88bbdd".to_string(),
        s if s.starts_with('#') => s.to_string(),
        _ => "#b8a088".to_string(),
    }
}

#[tauri::command]
pub async fn generate_cad_from_geo(
    query: String,
    _model: Option<String>,
    scale: Option<f64>,
) -> Result<CadResponse, String> {
    let scale_val = scale.unwrap_or(1.0);

    // Fetch geographic data from OSM
    let geo = crate::geo::fetch_building_geo(query.clone(), Some(scale_val)).await?;

    // Directly convert geo data to CAD operations — no LLM round-trip needed
    let cad_json = geo_to_cad_json(&geo);
    let json_output = serde_json::to_string_pretty(&cad_json)
        .map_err(|e| format!("JSON serialize error: {}", e))?;

    Ok(CadResponse {
        success: true,
        json_output,
        error: None,
    })
}

/// Extract JSON from text that might contain markdown code fences or trailing prose.
/// Uses brace-depth counting to find the exact extent of the top-level JSON object.
fn extract_json(text: &str) -> String {
    let trimmed = text.trim();

    // Try to extract from ```json ... ``` or ``` ... ``` first
    if let Some(start) = trimmed.find("```") {
        let after_fence = &trimmed[start + 3..];
        let json_start = after_fence.find('\n').map(|i| i + 1).unwrap_or(0);
        let content = &after_fence[json_start..];
        if let Some(end) = content.find("```") {
            return content[..end].trim().to_string();
        }
    }

    // Find the first '{' and walk brace depth to find the matching '}'
    // This correctly handles trailing prose after the JSON object.
    if let Some(obj_start) = trimmed.find('{') {
        let bytes = trimmed.as_bytes();
        let mut depth: i32 = 0;
        let mut in_string = false;
        let mut escape_next = false;
        for (i, &b) in bytes[obj_start..].iter().enumerate() {
            if escape_next { escape_next = false; continue; }
            if b == b'\\' && in_string { escape_next = true; continue; }
            if b == b'"' { in_string = !in_string; continue; }
            if in_string { continue; }
            if b == b'{' { depth += 1; }
            else if b == b'}' {
                depth -= 1;
                if depth == 0 {
                    return trimmed[obj_start..=obj_start + i].to_string();
                }
            }
        }
        // Brace never closed — return from obj_start to end (let parser report the error)
        return trimmed[obj_start..].to_string();
    }

    trimmed.to_string()
}
