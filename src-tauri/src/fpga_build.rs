use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;
use tauri::Emitter;

#[derive(Debug, Clone, Serialize)]
pub struct FpgaTool {
    pub name: String,
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct FpgaBuildConfig {
    pub family: String,           // "ice40", "ecp5", "gowin"
    pub device: String,           // "up5k", "25k", "GW1NR-9C"
    pub package: String,          // "sg48", "CABGA381", "QFN88"
    pub top_module: String,       // "top"
    pub source_files: Vec<String>,// ["blink.v", "pll.v"]
    pub constraint_file: String,  // "pins.pcf"
    pub working_dir: String,
    pub clock_frequency_mhz: Option<f64>,
    pub output_name: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct FpgaFlashConfig {
    pub family: String,
    pub board: Option<String>,    // board name for openFPGALoader
    pub bitstream_path: String,
    pub flash_mode: String,       // "sram" or "flash"
}

#[derive(Debug, Serialize)]
pub struct FpgaBuildResult {
    pub success: bool,
    pub bitstream_path: Option<String>,
    pub utilization: Option<FpgaUtilization>,
    pub timing: Option<FpgaTiming>,
    pub errors: Vec<String>,
    pub log: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct FpgaUtilization {
    pub luts_used: u32,
    pub luts_total: u32,
    pub ffs_used: u32,
    pub ffs_total: u32,
    pub bram_used: u32,
    pub bram_total: u32,
    pub io_used: u32,
    pub io_total: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct FpgaTiming {
    pub fmax_mhz: f64,
    pub target_mhz: f64,
    pub met: bool,
}

#[derive(Debug, Serialize)]
pub struct HdlFile {
    pub path: String,
    pub name: String,
    pub file_type: String, // "verilog", "systemverilog", "vhdl", "constraints", "bitstream"
    pub size: u64,
}

#[derive(Debug, Deserialize)]
pub struct ConstraintGenConfig {
    pub family: String,
    pub board_id: String,
    pub connections: Vec<ConstraintMapping>,
    pub working_dir: String,
    pub output_file: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ConstraintMapping {
    pub signal: String,
    pub pin: String,
    pub io_standard: Option<String>,
}

#[tauri::command]
pub fn detect_fpga_tools() -> Vec<FpgaTool> {
    let tools = vec![
        ("yosys", "yosys"),
        ("nextpnr-ice40", "nextpnr-ice40"),
        ("nextpnr-ecp5", "nextpnr-ecp5"),
        ("nextpnr-gowin", "nextpnr-gowin"),
        ("icepack", "icepack"),
        ("ecppack", "ecppack"),
        ("gowin_pack", "gowin_pack"),
        ("openFPGALoader", "openFPGALoader"),
    ];

    tools
        .into_iter()
        .map(|(name, cmd)| {
            let mut found_path = None;
            let mut version = None;

            if let Ok(output) = Command::new("which").arg(cmd).output() {
                if output.status.success() {
                    found_path = Some(String::from_utf8_lossy(&output.stdout).trim().to_string());

                    let ver_output = Command::new(cmd).arg("--version").output().ok();
                    if let Some(ver) = ver_output {
                        let ver_str = String::from_utf8_lossy(&ver.stdout);
                        let err_str = String::from_utf8_lossy(&ver.stderr);
                        let combined = if ver_str.trim().is_empty() {
                            err_str.to_string()
                        } else {
                            ver_str.to_string()
                        };
                        version = combined.lines().next().map(|l| l.trim().to_string());
                    }
                }
            }

            FpgaTool {
                name: name.to_string(),
                available: found_path.is_some(),
                path: found_path,
                version,
            }
        })
        .collect()
}

#[tauri::command]
pub async fn build_fpga(
    app: tauri::AppHandle,
    config: FpgaBuildConfig,
) -> Result<FpgaBuildResult, String> {
    let work_dir = Path::new(&config.working_dir);
    let output_name = config.output_name.as_deref().unwrap_or("build");
    let mut full_log = String::new();
    let mut errors = Vec::new();

    // ── Stage 1: Synthesis (yosys) ──
    let _ = app.emit("fpga:build-stage", serde_json::json!({ "stage": "synthesis", "status": "running" }));

    let json_path = work_dir.join(format!("{}.json", output_name));
    let mut yosys_script = String::new();
    for src in &config.source_files {
        let ext = Path::new(src).extension().and_then(|e| e.to_str()).unwrap_or("v");
        match ext {
            "sv" => yosys_script.push_str(&format!("read_verilog -sv {}\n", src)),
            "vhd" | "vhdl" => yosys_script.push_str(&format!("read_vhdl {}\n", src)),
            _ => yosys_script.push_str(&format!("read_verilog {}\n", src)),
        }
    }

    let synth_cmd = match config.family.as_str() {
        "ice40" => format!("synth_ice40 -top {} -json {}", config.top_module, json_path.display()),
        "ecp5" => format!("synth_ecp5 -top {} -json {}", config.top_module, json_path.display()),
        "gowin" => format!("synth_gowin -top {} -json {}", config.top_module, json_path.display()),
        _ => return Err(format!("Unknown FPGA family: {}", config.family)),
    };
    yosys_script.push_str(&synth_cmd);

    let yosys_output = Command::new("yosys")
        .arg("-p")
        .arg(&yosys_script)
        .current_dir(work_dir)
        .output()
        .map_err(|e| format!("Failed to run yosys: {}", e))?;

    let yosys_stdout = String::from_utf8_lossy(&yosys_output.stdout).to_string();
    let yosys_stderr = String::from_utf8_lossy(&yosys_output.stderr).to_string();
    full_log.push_str("=== SYNTHESIS (yosys) ===\n");
    full_log.push_str(&yosys_stdout);
    full_log.push_str(&yosys_stderr);

    let _ = app.emit("fpga:build-output", serde_json::json!({ "stage": "synthesis", "output": &yosys_stdout }));

    if !yosys_output.status.success() {
        errors.push(format!("Synthesis failed: {}", yosys_stderr.lines().last().unwrap_or("unknown error")));
        let _ = app.emit("fpga:build-stage", serde_json::json!({ "stage": "synthesis", "status": "failed" }));
        return Ok(FpgaBuildResult {
            success: false, bitstream_path: None, utilization: None,
            timing: None, errors, log: full_log,
        });
    }
    let _ = app.emit("fpga:build-stage", serde_json::json!({ "stage": "synthesis", "status": "done" }));

    // ── Stage 2: Place & Route (nextpnr) ──
    let _ = app.emit("fpga:build-stage", serde_json::json!({ "stage": "pnr", "status": "running" }));

    let pnr_output_path = work_dir.join(format!("{}_pnr.json", output_name));
    let constraint_path = work_dir.join(&config.constraint_file);

    let (pnr_cmd, pnr_args) = match config.family.as_str() {
        "ice40" => {
            let mut args = vec![
                "--json".to_string(), json_path.to_string_lossy().to_string(),
                "--asc".to_string(), work_dir.join(format!("{}.asc", output_name)).to_string_lossy().to_string(),
                "--package".to_string(), config.package.to_lowercase(),
            ];
            // Map device name to nextpnr device flag
            let device = config.device.to_lowercase();
            if device.contains("up5k") { args.extend(["--up5k".to_string()]); }
            else if device.contains("hx8k") { args.extend(["--hx8k".to_string()]); }
            else if device.contains("hx1k") { args.extend(["--hx1k".to_string()]); }
            else if device.contains("lp8k") { args.extend(["--lp8k".to_string()]); }
            else { args.extend([format!("--{}", device)]); }
            if constraint_path.exists() {
                args.extend(["--pcf".to_string(), constraint_path.to_string_lossy().to_string()]);
            }
            if let Some(freq) = config.clock_frequency_mhz {
                args.extend(["--freq".to_string(), freq.to_string()]);
            }
            ("nextpnr-ice40".to_string(), args)
        }
        "ecp5" => {
            let mut args = vec![
                "--json".to_string(), json_path.to_string_lossy().to_string(),
                "--textcfg".to_string(), work_dir.join(format!("{}.config", output_name)).to_string_lossy().to_string(),
                "--package".to_string(), config.package.to_uppercase(),
            ];
            let device = config.device.to_lowercase();
            if device.contains("25") { args.extend(["--25k".to_string()]); }
            else if device.contains("45") { args.extend(["--45k".to_string()]); }
            else if device.contains("85") { args.extend(["--85k".to_string()]); }
            else if device.contains("12") { args.extend(["--12k".to_string()]); }
            if constraint_path.exists() {
                args.extend(["--lpf".to_string(), constraint_path.to_string_lossy().to_string()]);
            }
            if let Some(freq) = config.clock_frequency_mhz {
                args.extend(["--freq".to_string(), freq.to_string()]);
            }
            ("nextpnr-ecp5".to_string(), args)
        }
        "gowin" => {
            let mut args = vec![
                "--json".to_string(), json_path.to_string_lossy().to_string(),
                "--write".to_string(), pnr_output_path.to_string_lossy().to_string(),
                "--device".to_string(), config.device.clone(),
            ];
            if constraint_path.exists() {
                args.extend(["--cst".to_string(), constraint_path.to_string_lossy().to_string()]);
            }
            if let Some(freq) = config.clock_frequency_mhz {
                args.extend(["--freq".to_string(), freq.to_string()]);
            }
            ("nextpnr-gowin".to_string(), args)
        }
        _ => return Err(format!("Unknown FPGA family: {}", config.family)),
    };

    let pnr_output = Command::new(&pnr_cmd)
        .args(&pnr_args)
        .current_dir(work_dir)
        .output()
        .map_err(|e| format!("Failed to run {}: {}", pnr_cmd, e))?;

    let pnr_stdout = String::from_utf8_lossy(&pnr_output.stdout).to_string();
    let pnr_stderr = String::from_utf8_lossy(&pnr_output.stderr).to_string();
    let pnr_combined = format!("{}\n{}", pnr_stdout, pnr_stderr);
    full_log.push_str("\n=== PLACE & ROUTE ===\n");
    full_log.push_str(&pnr_combined);

    let _ = app.emit("fpga:build-output", serde_json::json!({ "stage": "pnr", "output": &pnr_combined }));

    // Parse utilization from nextpnr output
    let utilization = parse_utilization(&pnr_combined);
    let timing = parse_timing(&pnr_combined, config.clock_frequency_mhz.unwrap_or(0.0));

    if !pnr_output.status.success() {
        errors.push(format!("Place & Route failed: {}", pnr_stderr.lines().last().unwrap_or("unknown error")));
        let _ = app.emit("fpga:build-stage", serde_json::json!({ "stage": "pnr", "status": "failed" }));
        return Ok(FpgaBuildResult {
            success: false, bitstream_path: None, utilization, timing,
            errors, log: full_log,
        });
    }
    let _ = app.emit("fpga:build-stage", serde_json::json!({ "stage": "pnr", "status": "done" }));

    // ── Stage 3: Bitstream generation ──
    let _ = app.emit("fpga:build-stage", serde_json::json!({ "stage": "bitstream", "status": "running" }));

    let (pack_cmd, pack_args, bitstream_path) = match config.family.as_str() {
        "ice40" => {
            let asc = work_dir.join(format!("{}.asc", output_name));
            let bin = work_dir.join(format!("{}.bin", output_name));
            ("icepack".to_string(),
             vec![asc.to_string_lossy().to_string(), bin.to_string_lossy().to_string()],
             bin)
        }
        "ecp5" => {
            let cfg = work_dir.join(format!("{}.config", output_name));
            let bit = work_dir.join(format!("{}.bit", output_name));
            ("ecppack".to_string(),
             vec![cfg.to_string_lossy().to_string(), bit.to_string_lossy().to_string()],
             bit)
        }
        "gowin" => {
            let pnr_json = pnr_output_path;
            let bit = work_dir.join(format!("{}.fs", output_name));
            ("gowin_pack".to_string(),
             vec!["-d".to_string(), config.device.clone(),
                  "-o".to_string(), bit.to_string_lossy().to_string(),
                  pnr_json.to_string_lossy().to_string()],
             bit)
        }
        _ => return Err(format!("Unknown FPGA family: {}", config.family)),
    };

    let pack_output = Command::new(&pack_cmd)
        .args(&pack_args)
        .current_dir(work_dir)
        .output()
        .map_err(|e| format!("Failed to run {}: {}", pack_cmd, e))?;

    let pack_stdout = String::from_utf8_lossy(&pack_output.stdout).to_string();
    let pack_stderr = String::from_utf8_lossy(&pack_output.stderr).to_string();
    full_log.push_str("\n=== BITSTREAM ===\n");
    full_log.push_str(&pack_stdout);
    full_log.push_str(&pack_stderr);

    if !pack_output.status.success() {
        errors.push(format!("Bitstream generation failed: {}", pack_stderr));
        let _ = app.emit("fpga:build-stage", serde_json::json!({ "stage": "bitstream", "status": "failed" }));
        return Ok(FpgaBuildResult {
            success: false, bitstream_path: None, utilization, timing,
            errors, log: full_log,
        });
    }
    let _ = app.emit("fpga:build-stage", serde_json::json!({ "stage": "bitstream", "status": "done" }));

    Ok(FpgaBuildResult {
        success: true,
        bitstream_path: Some(bitstream_path.to_string_lossy().to_string()),
        utilization,
        timing,
        errors,
        log: full_log,
    })
}

#[tauri::command]
pub async fn flash_fpga(config: FpgaFlashConfig) -> Result<String, String> {
    let mut args = Vec::new();

    // Board flag
    if let Some(board) = &config.board {
        args.push("--board".to_string());
        args.push(board.clone());
    }

    // Flash mode
    if config.flash_mode == "flash" {
        args.push("--write-flash".to_string());
    } else {
        args.push("--write-sram".to_string());
    }

    args.push(config.bitstream_path.clone());

    let output = Command::new("openFPGALoader")
        .args(&args)
        .output()
        .map_err(|e| format!("Failed to run openFPGALoader: {}", e))?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();

    if output.status.success() {
        Ok(format!("{}\n{}", stdout, stderr))
    } else {
        Err(format!("Programming failed:\n{}\n{}", stdout, stderr))
    }
}

#[tauri::command]
pub fn find_hdl_files(directory: String) -> Vec<HdlFile> {
    let dir = Path::new(&directory);
    if !dir.is_dir() {
        return vec![];
    }

    let mut files = Vec::new();
    walk_hdl(dir, 0, &mut files);
    files.sort_by(|a, b| a.name.cmp(&b.name));
    files
}

fn walk_hdl(dir: &Path, depth: u8, out: &mut Vec<HdlFile>) {
    if depth > 3 { return; }
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let name = path.file_name().unwrap_or_default().to_string_lossy();
            if !name.starts_with('.') && name != "node_modules" && name != "target" {
                walk_hdl(&path, depth + 1, out);
            }
        } else if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            let file_type = match ext.to_lowercase().as_str() {
                "v" => "verilog",
                "sv" => "systemverilog",
                "vhd" | "vhdl" => "vhdl",
                "pcf" | "lpf" | "cst" => "constraints",
                "bin" | "bit" | "fs" | "asc" => "bitstream",
                _ => continue,
            };
            if let Ok(meta) = entry.metadata() {
                out.push(HdlFile {
                    path: path.to_string_lossy().to_string(),
                    name: path.file_name().unwrap_or_default().to_string_lossy().to_string(),
                    file_type: file_type.to_string(),
                    size: meta.len(),
                });
            }
        }
    }
}

#[tauri::command]
pub fn generate_constraints(config: ConstraintGenConfig) -> Result<String, String> {
    let content = match config.family.as_str() {
        "ice40" => {
            // PCF format
            let mut pcf = String::from("# Pin constraints generated by FlashForge\n\n");
            for m in &config.connections {
                pcf.push_str(&format!("set_io {} {}\n", m.signal, m.pin));
            }
            pcf
        }
        "ecp5" => {
            // LPF format
            let mut lpf = String::from("# Pin constraints generated by FlashForge\n\n");
            for m in &config.connections {
                let io_std = m.io_standard.as_deref().unwrap_or("LVCMOS33");
                lpf.push_str(&format!(
                    "LOCATE COMP \"{}\" SITE \"{}\";\nIOATTR \"{}\" \"IO_TYPE={}\";\n\n",
                    m.signal, m.pin, m.signal, io_std
                ));
            }
            lpf
        }
        "gowin" => {
            // CST format
            let mut cst = String::from("// Pin constraints generated by FlashForge\n\n");
            for m in &config.connections {
                cst.push_str(&format!("IO_LOC \"{}\" {};\n", m.signal, m.pin));
                if let Some(io_std) = &m.io_standard {
                    cst.push_str(&format!("IO_PORT \"{}\" IO_TYPE={};\n", m.signal, io_std));
                }
            }
            cst
        }
        _ => return Err(format!("Unknown FPGA family: {}", config.family)),
    };

    let filename = config.output_file.unwrap_or_else(|| {
        match config.family.as_str() {
            "ice40" => "pins.pcf".to_string(),
            "ecp5" => "pins.lpf".to_string(),
            "gowin" => "pins.cst".to_string(),
            _ => "pins.txt".to_string(),
        }
    });

    let path = Path::new(&config.working_dir).join(&filename);
    std::fs::write(&path, &content).map_err(|e| format!("Failed to write {}: {}", filename, e))?;

    Ok(path.to_string_lossy().to_string())
}

// ── Output parsing helpers ──

fn parse_utilization(output: &str) -> Option<FpgaUtilization> {
    let mut luts_used = 0u32;
    let mut luts_total = 0u32;
    let mut ffs_used = 0u32;
    let mut ffs_total = 0u32;
    let mut bram_used = 0u32;
    let mut bram_total = 0u32;
    let mut io_used = 0u32;
    let mut io_total = 0u32;
    let mut found = false;

    for line in output.lines() {
        let line = line.trim();
        // nextpnr outputs lines like: "Info:    ICESTORM_LC:   123/ 5280    2%"
        // or "Info:    Total LUT4s:   123/ 5280    2%"
        if line.contains("ICESTORM_LC:") || line.contains("Total LUT4s:") || line.contains("LUT4") || line.contains("TRELLIS_SLICE:") || line.contains("SLICE:") {
            if let Some((used, total)) = parse_ratio(line) {
                luts_used = used;
                luts_total = total;
                found = true;
            }
        }
        if line.contains("DFF") || line.contains("_FF:") {
            if let Some((used, total)) = parse_ratio(line) {
                ffs_used = used;
                ffs_total = total;
            }
        }
        if line.contains("BRAM") || line.contains("SB_RAM") || line.contains("EBR") || line.contains("SPRAM") {
            if let Some((used, total)) = parse_ratio(line) {
                bram_used = used;
                bram_total = total;
            }
        }
        if line.contains("SB_IO:") || line.contains("_IO:") || line.contains("IOB:") {
            if let Some((used, total)) = parse_ratio(line) {
                io_used = used;
                io_total = total;
            }
        }
    }

    if found {
        Some(FpgaUtilization { luts_used, luts_total, ffs_used, ffs_total, bram_used, bram_total, io_used, io_total })
    } else {
        None
    }
}

fn parse_ratio(line: &str) -> Option<(u32, u32)> {
    // Match patterns like "123/ 5280" or "123/5280"
    let parts: Vec<&str> = line.split('/').collect();
    if parts.len() < 2 { return None; }

    // Get the number just before the /
    let before = parts[0].split_whitespace().last()?;
    let used: u32 = before.trim().parse().ok()?;

    // Get the number just after the /
    let after_part = parts[1].trim();
    let total_str = after_part.split_whitespace().next()?;
    let total: u32 = total_str.trim().parse().ok()?;

    Some((used, total))
}

fn parse_timing(output: &str, target_mhz: f64) -> Option<FpgaTiming> {
    // nextpnr outputs: "Info: Max frequency for clock 'clk': 123.45 MHz"
    for line in output.lines() {
        if line.contains("Max frequency") && line.contains("MHz") {
            let parts: Vec<&str> = line.split_whitespace().collect();
            for (i, part) in parts.iter().enumerate() {
                if *part == "MHz" && i > 0 {
                    if let Ok(fmax) = parts[i - 1].parse::<f64>() {
                        return Some(FpgaTiming {
                            fmax_mhz: fmax,
                            target_mhz,
                            met: target_mhz <= 0.0 || fmax >= target_mhz,
                        });
                    }
                }
            }
        }
    }
    None
}
