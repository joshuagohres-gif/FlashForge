use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;
use tauri::Emitter;

/// Find the BambuStudio profile directory (flatpak or native install)
fn find_bambu_profile_dir() -> Option<String> {
    // Check flatpak location first
    let flatpak_base = "/var/lib/flatpak/app/com.bambulab.BambuStudio/x86_64/stable/active/files/share/BambuStudio/profiles/BBL";
    if Path::new(flatpak_base).is_dir() {
        return Some(flatpak_base.to_string());
    }
    // Try glob for versioned flatpak paths
    if let Ok(entries) = std::fs::read_dir("/var/lib/flatpak/app/com.bambulab.BambuStudio/x86_64/stable/") {
        for entry in entries.flatten() {
            let candidate = entry.path().join("files/share/BambuStudio/profiles/BBL");
            if candidate.is_dir() {
                return Some(candidate.to_string_lossy().to_string());
            }
        }
    }
    // Check native install locations
    for dir in &[
        "/usr/share/BambuStudio/resources/profiles/BBL",
        "/opt/BambuStudio/resources/profiles/BBL",
    ] {
        if Path::new(dir).is_dir() {
            return Some(dir.to_string());
        }
    }
    // Check user home
    let home = std::env::var("HOME").unwrap_or_default();
    let user_profiles = format!("{}/.local/share/BambuStudio/resources/profiles/BBL", home);
    if Path::new(&user_profiles).is_dir() {
        return Some(user_profiles);
    }
    None
}

#[derive(Debug, Serialize)]
pub struct SlicerInfo {
    pub name: String,
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SliceConfig {
    pub slicer: String,
    pub input_file: String,
    pub output_file: String,
    pub config_file: Option<String>,
    // Quality
    pub layer_height: Option<f64>,
    pub initial_layer_height: Option<f64>,
    pub line_width: Option<f64>,
    // Walls
    pub wall_count: Option<u8>,
    // Infill
    pub infill: Option<u8>,
    pub infill_pattern: Option<String>,
    // Material
    pub nozzle_temp: Option<u16>,
    pub bed_temp: Option<u16>,
    pub nozzle_diameter: Option<f64>,
    pub filament: Option<String>,
    pub flow_rate: Option<u8>,
    pub retraction_distance: Option<f64>,
    pub retraction_speed: Option<u16>,
    // Speed
    pub print_speed: Option<u16>,
    pub wall_speed: Option<u16>,
    pub infill_speed: Option<u16>,
    pub travel_speed: Option<u16>,
    pub initial_layer_speed: Option<u16>,
    // Cooling
    pub fan_speed: Option<u8>,
    pub min_layer_time: Option<u8>,
    // Support
    pub support: Option<bool>,
    pub support_type: Option<String>,
    pub support_angle: Option<u8>,
    pub support_density: Option<u8>,
    // Adhesion
    pub adhesion_type: Option<String>,
    pub brim_width: Option<f64>,
    // Top/Bottom
    pub top_layers: Option<u8>,
    pub bottom_layers: Option<u8>,
    // Special
    pub ironing: Option<bool>,
    pub vase_mode: Option<bool>,
}

#[derive(Debug, Serialize)]
pub struct SliceResult {
    pub success: bool,
    pub output_path: String,
    pub gcode_path: Option<String>,
    pub log: String,
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct BambuConfig {
    pub printer_ip: String,
    pub access_code: String,
    pub serial_number: String,
}

#[derive(Debug, Deserialize)]
pub struct BambuPrintConfig {
    pub printer_ip: String,
    pub access_code: String,
    pub serial_number: String,
    pub file_path: String,
    pub filename: String,
    pub bed_leveling: Option<bool>,
    pub flow_cali: Option<bool>,
    pub vibration_cali: Option<bool>,
    pub use_ams: Option<bool>,
    pub ams_mapping: Option<Vec<u8>>,
}

#[derive(Debug, Deserialize)]
pub struct BambuControlConfig {
    pub printer_ip: String,
    pub access_code: String,
    pub serial_number: String,
    pub command: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct AmsTray {
    pub id: u8,
    pub tray_type: String,
    pub tray_color: String,
    pub tray_sub_brands: String,
    pub tray_id_name: String,
    pub nozzle_temp_min: u16,
    pub nozzle_temp_max: u16,
    pub bed_temp: u16,
    pub remain: i8,
    pub tag_uid: String,
    pub k: f64,
}

#[derive(Debug, Serialize, Clone)]
pub struct AmsUnit {
    pub id: u8,
    pub temp: f64,
    pub humidity: u8,
    pub trays: Vec<AmsTray>,
}

#[derive(Debug, Serialize)]
pub struct BambuStatus {
    pub connected: bool,
    pub state: String,
    pub progress: Option<u8>,
    pub layer: Option<u32>,
    pub total_layers: Option<u32>,
    pub nozzle_temp: Option<f64>,
    pub bed_temp: Option<f64>,
    pub remaining_time: Option<u32>,
    pub error: Option<String>,
    pub raw: Option<String>,
    // AMS fields
    pub ams_units: Vec<AmsUnit>,
    pub ams_status: Option<u8>,
    pub tray_now: Option<u8>,
    pub vt_tray: Option<AmsTray>,
}

#[tauri::command]
pub fn detect_slicers() -> Vec<SlicerInfo> {
    let slicers = vec![
        ("PrusaSlicer", vec!["prusa-slicer", "prusaslicer", "PrusaSlicer"]),
        ("BambuStudio", vec!["bambu-studio", "BambuStudio", "bambustudio"]),
        ("OrcaSlicer", vec!["OrcaSlicer", "orca-slicer", "orcaslicer"]),
        ("CuraEngine", vec!["CuraEngine", "curaengine"]),
    ];

    slicers
        .into_iter()
        .map(|(name, cmds)| {
            let mut found_path = None;
            let mut version = None;
            for cmd in &cmds {
                if let Ok(output) = Command::new("which").arg(cmd).output() {
                    if output.status.success() {
                        found_path = Some(String::from_utf8_lossy(&output.stdout).trim().to_string());
                        // Try --version first, then --help for version extraction
                        let ver = Command::new(cmd).arg("--version").output().ok()
                            .or_else(|| Command::new(cmd).arg("--help").output().ok());
                        if let Some(v) = ver {
                            let s = String::from_utf8_lossy(&v.stdout);
                            let e = String::from_utf8_lossy(&v.stderr);
                            let combined = if s.trim().is_empty() { e.to_string() } else { s.to_string() };
                            // Look for version-like patterns in output
                            for line in combined.lines() {
                                let l = line.trim();
                                if l.contains("version") || l.contains("Version") ||
                                   l.starts_with("BambuStudio") || l.starts_with("PrusaSlicer") ||
                                   l.starts_with("OrcaSlicer") || l.starts_with("Slic3r") {
                                    version = Some(l.to_string());
                                    break;
                                }
                            }
                            if version.is_none() {
                                version = combined.lines().next().map(|l| l.trim().to_string());
                            }
                        }
                        break;
                    }
                }
            }
            SlicerInfo {
                name: name.to_string(),
                available: found_path.is_some(),
                path: found_path,
                version,
            }
        })
        .collect()
}

#[tauri::command]
pub async fn slice_model(app: tauri::AppHandle, config: SliceConfig) -> Result<SliceResult, String> {
    let _ = app.emit("print:slice-start", serde_json::json!({}));

    let (cmd, args) = match config.slicer.as_str() {
        "PrusaSlicer" | "prusa-slicer" => {
            let mut args = vec![
                "-g".to_string(),
                config.input_file.clone(),
                "-o".to_string(),
                config.output_file.clone(),
            ];
            if let Some(cf) = &config.config_file { args.extend(["--load".into(), cf.clone()]); }
            // Quality
            if let Some(v) = config.layer_height { args.extend(["--layer-height".into(), v.to_string()]); }
            if let Some(v) = config.initial_layer_height { args.extend(["--first-layer-height".into(), v.to_string()]); }
            if let Some(v) = config.line_width { args.extend(["--extrusion-width".into(), format!("{}mm", v)]); }
            // Walls
            if let Some(v) = config.wall_count { args.extend(["--perimeters".into(), v.to_string()]); }
            // Top/Bottom
            if let Some(v) = config.top_layers { args.extend(["--top-solid-layers".into(), v.to_string()]); }
            if let Some(v) = config.bottom_layers { args.extend(["--bottom-solid-layers".into(), v.to_string()]); }
            // Infill
            if let Some(v) = config.infill { args.extend(["--fill-density".into(), format!("{}%", v)]); }
            if let Some(ref v) = config.infill_pattern { args.extend(["--fill-pattern".into(), v.to_lowercase()]); }
            // Material
            if let Some(v) = config.nozzle_temp { args.extend(["--temperature".into(), v.to_string()]); }
            if let Some(v) = config.bed_temp { args.extend(["--bed-temperature".into(), v.to_string()]); }
            if let Some(v) = config.nozzle_diameter { args.extend(["--nozzle-diameter".into(), v.to_string()]); }
            if let Some(v) = config.flow_rate { args.extend(["--extrusion-multiplier".into(), format!("{}", v as f64 / 100.0)]); }
            if let Some(v) = config.retraction_distance { args.extend(["--retract-length".into(), v.to_string()]); }
            if let Some(v) = config.retraction_speed { args.extend(["--retract-speed".into(), v.to_string()]); }
            // Speed
            if let Some(v) = config.print_speed { args.extend(["--perimeter-speed".into(), v.to_string()]); }
            if let Some(v) = config.infill_speed { args.extend(["--infill-speed".into(), v.to_string()]); }
            if let Some(v) = config.travel_speed { args.extend(["--travel-speed".into(), v.to_string()]); }
            if let Some(v) = config.initial_layer_speed { args.extend(["--first-layer-speed".into(), v.to_string()]); }
            // Cooling
            if let Some(v) = config.fan_speed { args.extend(["--max-fan-speed".into(), v.to_string()]); }
            if let Some(v) = config.min_layer_time { args.extend(["--slowdown-below-layer-time".into(), v.to_string()]); }
            // Support
            if config.support.unwrap_or(false) { args.push("--support-material".into()); }
            if let Some(v) = config.support_angle { args.extend(["--support-material-threshold".into(), v.to_string()]); }
            // Adhesion
            if let Some(ref v) = config.adhesion_type {
                match v.as_str() {
                    "skirt" => { args.extend(["--skirts".into(), "1".into()]); }
                    "brim" => { args.extend(["--brim-width".into(), config.brim_width.unwrap_or(5.0).to_string()]); }
                    "raft" => { args.push("--raft-layers=3".into()); }
                    _ => {}
                }
            }
            // Special
            if config.vase_mode.unwrap_or(false) { args.push("--spiral-vase".into()); }
            if config.ironing.unwrap_or(false) { args.push("--ironing".into()); }
            ("prusa-slicer".to_string(), args)
        }
        "BambuStudio" | "bambu-studio" => {
            let mut args = vec![
                "--slice".to_string(), "0".to_string(),
                "--export-3mf".to_string(), config.output_file.clone(),
            ];

            // Auto-load H2S profiles if no config file specified
            if let Some(cf) = &config.config_file {
                args.extend(["--load-settings".into(), cf.clone()]);
            } else {
                // Find flatpak BambuStudio profile directory
                let profile_base = find_bambu_profile_dir();
                if let Some(base) = &profile_base {
                    let nozzle = config.nozzle_diameter.unwrap_or(0.4);
                    let nozzle_str = if nozzle == 0.2 { "0.2" } else if nozzle == 0.6 { "0.6" } else if nozzle == 0.8 { "0.8" } else { "0.4" };

                    let machine_profile = format!("{}/machine/Bambu Lab H2S {} nozzle.json", base, nozzle_str);
                    let machine_base = format!("{}/machine/Bambu Lab H2S.json", base);

                    // Load machine settings
                    let mut settings = Vec::new();
                    if std::path::Path::new(&machine_base).exists() {
                        settings.push(machine_base);
                    }
                    if std::path::Path::new(&machine_profile).exists() {
                        settings.push(machine_profile);
                    }

                    // Find matching process profile (layer height based)
                    let lh = config.layer_height.unwrap_or(0.2);
                    let lh_str = if lh <= 0.08 { "0.08mm" } else if lh <= 0.12 { "0.12mm" } else if lh <= 0.16 { "0.16mm" } else if lh <= 0.20 { "0.20mm" } else if lh <= 0.24 { "0.24mm" } else { "0.28mm" };
                    let process_pattern = format!("{}/process/{} ", base, lh_str);
                    if let Ok(entries) = std::fs::read_dir(format!("{}/process", base)) {
                        for entry in entries.flatten() {
                            let name = entry.file_name().to_string_lossy().to_string();
                            if name.starts_with(lh_str) && name.contains("H2S") {
                                settings.push(entry.path().to_string_lossy().to_string());
                                break;
                            }
                        }
                    }

                    // Find filament profile
                    let fil = config.filament.as_deref().unwrap_or("PLA");
                    let fil_upper = fil.to_uppercase();
                    if let Ok(entries) = std::fs::read_dir(format!("{}/filament", base)) {
                        for entry in entries.flatten() {
                            let name = entry.file_name().to_string_lossy().to_string();
                            if name.contains(&fil_upper) && name.contains("H2S") && name.ends_with(".json") {
                                args.extend(["--load-filaments".into(), entry.path().to_string_lossy().to_string()]);
                                break;
                            }
                        }
                    }

                    if !settings.is_empty() {
                        args.extend(["--load-settings".into(), settings.join(";")]);
                    }
                }
            }

            args.push(config.input_file.clone());
            ("bambu-studio".to_string(), args)
        }
        "OrcaSlicer" | "orca-slicer" => {
            let mut args = vec![
                "--slice".to_string(),
                config.input_file.clone(),
                "--output".to_string(),
                config.output_file.clone(),
            ];
            ("OrcaSlicer".to_string(), args)
        }
        _ => return Err(format!("Unknown slicer: {}", config.slicer)),
    };

    let output = Command::new(&cmd)
        .args(&args)
        .output()
        .map_err(|e| format!("Failed to run {}: {}", cmd, e))?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    let log = format!("{}\n{}", stdout, stderr);

    let _ = app.emit("print:slice-done", serde_json::json!({ "success": output.status.success() }));

    // Determine gcode path (for G-code preview)
    let gcode_path = if config.output_file.ends_with(".gcode") || config.output_file.ends_with(".g") {
        Some(config.output_file.clone())
    } else {
        // For 3MF output, check if a .gcode was also generated alongside
        let gcode_candidate = config.output_file.replace(".3mf", ".gcode");
        if std::path::Path::new(&gcode_candidate).exists() {
            Some(gcode_candidate)
        } else {
            None
        }
    };

    Ok(SliceResult {
        success: output.status.success(),
        output_path: config.output_file,
        gcode_path,
        log,
        error: if output.status.success() { None } else { Some(stderr) },
    })
}

#[tauri::command]
pub async fn bambu_upload(config: BambuPrintConfig) -> Result<String, String> {
    // Use curl for FTPS upload (implicit TLS on port 990)
    let url = format!("ftps://{}:990/{}", config.printer_ip, config.filename);
    let output = Command::new("curl")
        .args([
            "-s", "--ssl-reqd", "--insecure",
            "-u", &format!("bblp:{}", config.access_code),
            "-T", &config.file_path,
            &url,
            "--connect-timeout", "10",
            "--max-time", "300",
        ])
        .output()
        .map_err(|e| format!("curl FTPS upload failed: {}", e))?;

    if output.status.success() {
        Ok(format!("Uploaded {} to printer", config.filename))
    } else {
        let err = String::from_utf8_lossy(&output.stderr).to_string();
        Err(format!("Upload failed: {}", err))
    }
}

#[tauri::command]
pub async fn bambu_print(config: BambuPrintConfig) -> Result<String, String> {
    let topic = format!("device/{}/request", config.serial_number);
    let use_ams = config.use_ams.unwrap_or(false);
    let mut print_obj = serde_json::json!({
        "sequence_id": "0",
        "command": "project_file",
        "param": "Metadata/plate_1.gcode",
        "subtask_name": config.filename,
        "url": format!("ftp:///{}", config.filename),
        "bed_leveling": config.bed_leveling.unwrap_or(true),
        "flow_cali": config.flow_cali.unwrap_or(true),
        "vibration_cali": config.vibration_cali.unwrap_or(true),
        "layer_inspect": false,
        "use_ams": use_ams,
        "timelapse": false
    });

    // Include AMS tray mapping when AMS is active
    if use_ams {
        if let Some(mapping) = &config.ams_mapping {
            let ams_mapping: Vec<serde_json::Value> = mapping.iter()
                .map(|tray_id| serde_json::json!(tray_id))
                .collect();
            print_obj.as_object_mut().unwrap().insert(
                "ams_mapping".to_string(),
                serde_json::Value::Array(ams_mapping),
            );
        }
    }

    let payload = serde_json::json!({ "print": print_obj });

    let output = Command::new("mosquitto_pub")
        .args([
            "-h", &config.printer_ip,
            "-p", "8883",
            "-u", "bblp",
            "-P", &config.access_code,
            "-t", &topic,
            "-m", &payload.to_string(),
            "--cafile", "/dev/null",
            "--insecure",
            "--tls-version", "tlsv1.2",
        ])
        .output()
        .map_err(|e| format!("MQTT publish failed: {}. Install mosquitto-clients.", e))?;

    if output.status.success() {
        Ok("Print started".to_string())
    } else {
        let err = String::from_utf8_lossy(&output.stderr).to_string();
        Err(format!("MQTT error: {}", err))
    }
}

#[tauri::command]
pub async fn bambu_status(config: BambuConfig) -> Result<BambuStatus, String> {
    let topic = format!("device/{}/report", config.serial_number);

    // First request a full status push
    let req_topic = format!("device/{}/request", config.serial_number);
    let pushall = serde_json::json!({
        "pushing": {"sequence_id": "0", "command": "pushall", "version": 1, "push_target": 1}
    });
    let _ = Command::new("mosquitto_pub")
        .args([
            "-h", &config.printer_ip, "-p", "8883",
            "-u", "bblp", "-P", &config.access_code,
            "-t", &req_topic, "-m", &pushall.to_string(),
            "--cafile", "/dev/null", "--insecure", "--tls-version", "tlsv1.2",
        ])
        .output();

    // Subscribe for one message with timeout
    let output = Command::new("mosquitto_sub")
        .args([
            "-h", &config.printer_ip, "-p", "8883",
            "-u", "bblp", "-P", &config.access_code,
            "-t", &topic, "-C", "1",
            "-W", "5",
            "--cafile", "/dev/null", "--insecure", "--tls-version", "tlsv1.2",
        ])
        .output()
        .map_err(|e| format!("MQTT subscribe failed: {}. Install mosquitto-clients.", e))?;

    if !output.status.success() {
        return Ok(BambuStatus {
            connected: false, state: "disconnected".into(),
            progress: None, layer: None, total_layers: None,
            nozzle_temp: None, bed_temp: None, remaining_time: None,
            error: Some("Could not connect to printer".into()), raw: None,
            ams_units: Vec::new(), ams_status: None, tray_now: None, vt_tray: None,
        });
    }

    let msg = String::from_utf8_lossy(&output.stdout).to_string();
    let parsed: serde_json::Value = serde_json::from_str(&msg).unwrap_or_default();

    let print_data = parsed.get("print").unwrap_or(&parsed);

    // Parse AMS units and trays
    let ams_units = parse_ams_units(print_data);
    let ams_status = print_data.get("ams_status").and_then(|v| v.as_u64()).map(|v| v as u8);
    let tray_now = print_data.get("ams").and_then(|a| a.get("tray_now"))
        .and_then(|v| v.as_str().or_else(|| v.as_u64().map(|_| "")).and_then(|s| s.parse::<u8>().ok()))
        .or_else(|| print_data.get("ams").and_then(|a| a.get("tray_now")).and_then(|v| v.as_u64()).map(|v| v as u8));

    // Parse external/virtual tray
    let vt_tray = print_data.get("vt_tray").and_then(|vt| parse_single_tray(vt, 254));

    Ok(BambuStatus {
        connected: true,
        state: print_data.get("gcode_state").and_then(|v| v.as_str()).unwrap_or("unknown").to_string(),
        progress: print_data.get("mc_percent").and_then(|v| v.as_u64()).map(|v| v as u8),
        layer: print_data.get("layer_num").and_then(|v| v.as_u64()).map(|v| v as u32),
        total_layers: print_data.get("total_layer_num").and_then(|v| v.as_u64()).map(|v| v as u32),
        nozzle_temp: print_data.get("nozzle_temper").and_then(|v| v.as_f64()),
        bed_temp: print_data.get("bed_temper").and_then(|v| v.as_f64()),
        remaining_time: print_data.get("mc_remaining_time").and_then(|v| v.as_u64()).map(|v| v as u32),
        error: None,
        raw: Some(msg),
        ams_units,
        ams_status,
        tray_now,
        vt_tray,
    })
}

#[tauri::command]
pub async fn bambu_control(config: BambuControlConfig) -> Result<String, String> {
    let topic = format!("device/{}/request", config.serial_number);
    let payload = serde_json::json!({
        "print": {
            "sequence_id": "0",
            "command": match config.command.as_str() {
                "pause" => "print_pause",
                "resume" => "print_resume",
                "stop" => "print_stop",
                other => other,
            }
        }
    });

    let output = Command::new("mosquitto_pub")
        .args([
            "-h", &config.printer_ip, "-p", "8883",
            "-u", "bblp", "-P", &config.access_code,
            "-t", &topic, "-m", &payload.to_string(),
            "--cafile", "/dev/null", "--insecure", "--tls-version", "tlsv1.2",
        ])
        .output()
        .map_err(|e| format!("MQTT error: {}", e))?;

    if output.status.success() {
        Ok(format!("Command '{}' sent", config.command))
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

// ─── AMS Parsing Helpers ─────────────────────────────────────────────────────

fn parse_single_tray(tray_val: &serde_json::Value, fallback_id: u8) -> Option<AmsTray> {
    if !tray_val.is_object() {
        return None;
    }
    Some(AmsTray {
        id: tray_val.get("id").and_then(|v| v.as_str().and_then(|s| s.parse().ok()))
            .or_else(|| tray_val.get("id").and_then(|v| v.as_u64()).map(|v| v as u8))
            .unwrap_or(fallback_id),
        tray_type: tray_val.get("tray_type").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        tray_color: tray_val.get("tray_color").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        tray_sub_brands: tray_val.get("tray_sub_brands").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        tray_id_name: tray_val.get("tray_id_name").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        nozzle_temp_min: tray_val.get("nozzle_temp_min").and_then(|v| v.as_u64()).unwrap_or(0) as u16,
        nozzle_temp_max: tray_val.get("nozzle_temp_max").and_then(|v| v.as_u64()).unwrap_or(0) as u16,
        bed_temp: tray_val.get("bed_temp").and_then(|v| v.as_u64()).unwrap_or(0) as u16,
        remain: tray_val.get("remain").and_then(|v| v.as_i64()).unwrap_or(-1) as i8,
        tag_uid: tray_val.get("tag_uid").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        k: tray_val.get("k").and_then(|v| v.as_f64()).unwrap_or(0.0),
    })
}

fn parse_ams_units(print_data: &serde_json::Value) -> Vec<AmsUnit> {
    let mut units = Vec::new();
    if let Some(ams_obj) = print_data.get("ams") {
        if let Some(ams_arr) = ams_obj.get("ams").and_then(|a| a.as_array()) {
            for unit_val in ams_arr {
                let id = unit_val.get("id").and_then(|v| v.as_str().and_then(|s| s.parse().ok()))
                    .or_else(|| unit_val.get("id").and_then(|v| v.as_u64()).map(|v| v as u8))
                    .unwrap_or(0);
                let temp = unit_val.get("temp").and_then(|v| v.as_f64())
                    .or_else(|| unit_val.get("temp").and_then(|v| v.as_str()).and_then(|s| s.parse().ok()))
                    .unwrap_or(0.0);
                let humidity = unit_val.get("humidity").and_then(|v| v.as_str().and_then(|s| s.parse().ok()))
                    .or_else(|| unit_val.get("humidity").and_then(|v| v.as_u64()).map(|v| v as u8))
                    .unwrap_or(0);

                let mut trays = Vec::new();
                if let Some(tray_arr) = unit_val.get("tray").and_then(|t| t.as_array()) {
                    for tray_val in tray_arr {
                        if let Some(tray) = parse_single_tray(tray_val, trays.len() as u8) {
                            trays.push(tray);
                        }
                    }
                }

                units.push(AmsUnit { id, temp, humidity, trays });
            }
        }
    }
    units
}

// ─── AMS Filament Setting ────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct AmsFilamentConfig {
    pub printer_ip: String,
    pub access_code: String,
    pub serial_number: String,
    pub ams_id: u8,
    pub tray_id: u8,
    pub tray_type: String,
    pub tray_color: String,
    pub nozzle_temp_min: u16,
    pub nozzle_temp_max: u16,
}

#[tauri::command]
pub async fn bambu_ams_filament_setting(config: AmsFilamentConfig) -> Result<String, String> {
    let topic = format!("device/{}/request", config.serial_number);
    let payload = serde_json::json!({
        "print": {
            "sequence_id": "0",
            "command": "ams_filament_setting",
            "ams_id": config.ams_id,
            "tray_id": config.tray_id,
            "tray_type": config.tray_type,
            "tray_color": config.tray_color,
            "nozzle_temp_min": config.nozzle_temp_min,
            "nozzle_temp_max": config.nozzle_temp_max,
        }
    });

    let output = Command::new("mosquitto_pub")
        .args([
            "-h", &config.printer_ip,
            "-p", "8883",
            "-u", "bblp",
            "-P", &config.access_code,
            "-t", &topic,
            "-m", &payload.to_string(),
            "--cafile", "/dev/null",
            "--insecure",
            "--tls-version", "tlsv1.2",
        ])
        .output()
        .map_err(|e| format!("MQTT error: {}", e))?;

    if output.status.success() {
        Ok(format!("Filament setting updated for AMS {} tray {}", config.ams_id, config.tray_id))
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

// ─── Save STL to Temp ────────────────────────────────────────────────────────

#[tauri::command]
pub fn save_stl_to_temp(data: Vec<u8>) -> Result<String, String> {
    let temp_dir = std::env::temp_dir();
    let filename = format!("flashforge-export-{}.stl", std::process::id());
    let path = temp_dir.join(&filename);
    std::fs::write(&path, &data).map_err(|e| format!("Failed to write temp STL: {}", e))?;
    Ok(path.to_string_lossy().to_string())
}

// ─── Print Estimates ─────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
pub struct PrintEstimate {
    pub time_seconds: u64,
    pub time_display: String,
    pub filament_mm: f64,
    pub filament_grams: f64,
    pub filament_cost: f64,
    pub layer_count: u32,
    pub line_count: u64,
}

#[tauri::command]
pub fn parse_gcode_estimates(gcode_path: String, filament_density: Option<f64>, cost_per_kg: Option<f64>) -> Result<PrintEstimate, String> {
    let content = std::fs::read_to_string(&gcode_path)
        .map_err(|e| format!("Failed to read {}: {}", gcode_path, e))?;

    let mut total_e: f64 = 0.0;
    let mut max_z: f64 = 0.0;
    let mut layer_count: u32 = 0;
    let mut line_count: u64 = 0;
    let mut time_seconds: u64 = 0;
    let mut last_e: f64 = 0.0;
    let mut absolute_e = true;

    for line in content.lines() {
        let l = line.trim();
        if l.is_empty() || l.starts_with(';') {
            // Parse slicer comments for estimated time
            if l.contains("estimated printing time") || l.contains("TIME:") {
                if let Some(time_str) = l.split('=').last().or_else(|| l.split(':').last()) {
                    time_seconds = parse_time_estimate(time_str.trim()).unwrap_or(time_seconds);
                }
            }
            if l.starts_with(";LAYER_COUNT:") || l.starts_with("; total layers") {
                if let Some(n) = l.split(':').last().or_else(|| l.split('=').last()) {
                    layer_count = n.trim().parse().unwrap_or(layer_count);
                }
            }
            continue;
        }

        line_count += 1;

        // Parse G-code commands
        if l.starts_with("M82") { absolute_e = true; }
        if l.starts_with("M83") { absolute_e = false; }

        if l.starts_with("G0 ") || l.starts_with("G1 ") || l.starts_with("G0") || l.starts_with("G1") {
            for part in l.split_whitespace() {
                if part.starts_with('Z') || part.starts_with('z') {
                    if let Ok(z) = part[1..].parse::<f64>() {
                        if z > max_z { max_z = z; }
                    }
                }
                if part.starts_with('E') || part.starts_with('e') {
                    if let Ok(e) = part[1..].parse::<f64>() {
                        if absolute_e {
                            if e > last_e {
                                total_e += e - last_e;
                            }
                            last_e = e;
                        } else {
                            if e > 0.0 { total_e += e; }
                        }
                    }
                }
            }
        }

        // Count layers from Z changes or layer comments
        if l.starts_with(";LAYER:") || l.starts_with("; layer") {
            layer_count = layer_count.max(
                l.split(':').last()
                    .or_else(|| l.split(' ').last())
                    .and_then(|s| s.trim().parse::<u32>().ok())
                    .map(|n| n + 1)
                    .unwrap_or(layer_count)
            );
        }
    }

    // Estimate layer count from Z height if not found in comments
    let layer_h = 0.2; // default estimate
    if layer_count == 0 && max_z > 0.0 {
        layer_count = (max_z / layer_h).ceil() as u32;
    }

    // Calculate filament weight and cost
    let filament_diameter = 1.75; // mm
    let filament_radius = filament_diameter / 2.0;
    let volume_mm3 = total_e * std::f64::consts::PI * filament_radius * filament_radius;
    let volume_cm3 = volume_mm3 / 1000.0;
    let density = filament_density.unwrap_or(1.24); // PLA default
    let weight_g = volume_cm3 * density;
    let cost = weight_g / 1000.0 * cost_per_kg.unwrap_or(25.0); // $25/kg default

    // Format time
    let hours = time_seconds / 3600;
    let minutes = (time_seconds % 3600) / 60;
    let time_display = if hours > 0 {
        format!("{}h {}m", hours, minutes)
    } else {
        format!("{}m", minutes)
    };

    Ok(PrintEstimate {
        time_seconds,
        time_display,
        filament_mm: total_e,
        filament_grams: weight_g,
        filament_cost: (cost * 100.0).round() / 100.0,
        layer_count,
        line_count,
    })
}

fn parse_time_estimate(s: &str) -> Option<u64> {
    let mut total: u64 = 0;
    let parts: Vec<&str> = s.split_whitespace().collect();
    for part in parts {
        let p = part.trim_end_matches(',');
        if p.ends_with('h') {
            total += p.trim_end_matches('h').parse::<u64>().unwrap_or(0) * 3600;
        } else if p.ends_with('m') {
            total += p.trim_end_matches('m').parse::<u64>().unwrap_or(0) * 60;
        } else if p.ends_with('s') {
            total += p.trim_end_matches('s').parse::<u64>().unwrap_or(0);
        }
    }
    if total > 0 { Some(total) } else { None }
}

#[tauri::command]
pub fn read_gcode_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read {}: {}", path, e))
}

#[tauri::command]
pub fn save_print_profile(name: String, settings: serde_json::Value) -> Result<(), String> {
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
    let dir = format!("{}/.config/flashforge/print-profiles", home);
    std::fs::create_dir_all(&dir).map_err(|e| format!("mkdir: {}", e))?;
    let path = format!("{}/{}.json", dir, name.replace(' ', "_").to_lowercase());
    let content = serde_json::to_string_pretty(&settings)
        .map_err(|e| format!("Serialize: {}", e))?;
    std::fs::write(&path, content).map_err(|e| format!("Write: {}", e))?;
    Ok(())
}

#[tauri::command]
pub fn load_print_profiles() -> Vec<serde_json::Value> {
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
    let dir = format!("{}/.config/flashforge/print-profiles", home);
    let mut profiles = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            if entry.path().extension().map(|e| e == "json").unwrap_or(false) {
                if let Ok(content) = std::fs::read_to_string(entry.path()) {
                    if let Ok(val) = serde_json::from_str::<serde_json::Value>(&content) {
                        profiles.push(val);
                    }
                }
            }
        }
    }
    profiles
}
