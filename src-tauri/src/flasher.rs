use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

#[derive(Debug, Serialize)]
pub struct FlashTool {
    pub name: String,
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub targets: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct FlashConfig {
    pub tool: String,
    pub port: String,
    pub firmware_path: String,
    pub baud_rate: Option<u32>,
    pub chip: Option<String>,
    pub extra_args: Option<Vec<String>>,
}

#[derive(Debug, Serialize)]
pub struct FlashResult {
    pub success: bool,
    pub output: String,
    pub error: Option<String>,
}

#[tauri::command]
pub fn detect_tools() -> Vec<FlashTool> {
    let tools = vec![
        ("esptool.py", vec!["esptool.py", "esptool"], vec!["ESP32", "ESP32-S2", "ESP32-S3", "ESP32-C3", "ESP8266"]),
        ("avrdude", vec!["avrdude"], vec!["Arduino Uno", "Arduino Mega", "Arduino Nano", "ATmega328P", "ATmega2560"]),
        ("st-flash", vec!["st-flash"], vec!["STM32F1", "STM32F4", "STM32L4", "STM32H7"]),
        ("openocd", vec!["openocd"], vec!["STM32", "ESP32", "nRF52", "RISC-V"]),
    ];

    tools
        .into_iter()
        .map(|(name, cmds, targets)| {
            let mut found_path = None;
            let mut version = None;

            for cmd in &cmds {
                if let Ok(output) = Command::new("which").arg(cmd).output() {
                    if output.status.success() {
                        found_path =
                            Some(String::from_utf8_lossy(&output.stdout).trim().to_string());

                        // Try to get version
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
                        break;
                    }
                }
            }

            FlashTool {
                name: name.to_string(),
                available: found_path.is_some(),
                path: found_path,
                version,
                targets: targets.into_iter().map(|t| t.to_string()).collect(),
            }
        })
        .collect()
}

#[tauri::command]
pub async fn flash_firmware(config: FlashConfig) -> Result<FlashResult, String> {
    let (cmd, args) = build_flash_command(&config)?;

    let output = Command::new(&cmd)
        .args(&args)
        .output()
        .map_err(|e| format!("Failed to execute {}: {}", cmd, e))?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();

    Ok(FlashResult {
        success: output.status.success(),
        output: format!("{}\n{}", stdout, stderr),
        error: if output.status.success() {
            None
        } else {
            Some(stderr)
        },
    })
}

#[derive(Debug, Serialize)]
pub struct FirmwareFile {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub modified_secs: u64,
}

#[tauri::command]
pub fn find_firmware(directory: String) -> Vec<FirmwareFile> {
    let extensions = ["bin", "hex", "elf", "uf2"];
    let dir = Path::new(&directory);
    if !dir.is_dir() {
        return vec![];
    }

    let mut files: Vec<FirmwareFile> = Vec::new();

    // Walk up to 3 levels deep (project root, build/, out/, etc.)
    fn walk(dir: &Path, depth: u8, exts: &[&str], out: &mut Vec<FirmwareFile>) {
        if depth > 3 {
            return;
        }
        let entries = match std::fs::read_dir(dir) {
            Ok(e) => e,
            Err(_) => return,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                let name = path.file_name().unwrap_or_default().to_string_lossy();
                // Skip hidden dirs and common non-build dirs
                if !name.starts_with('.') && name != "node_modules" && name != "target" {
                    walk(&path, depth + 1, exts, out);
                }
            } else if let Some(ext) = path.extension() {
                let ext_str = ext.to_string_lossy().to_lowercase();
                if exts.contains(&ext_str.as_str()) {
                    if let Ok(meta) = entry.metadata() {
                        let modified = meta
                            .modified()
                            .ok()
                            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                            .map(|d| d.as_secs())
                            .unwrap_or(0);
                        out.push(FirmwareFile {
                            path: path.to_string_lossy().to_string(),
                            name: path
                                .file_name()
                                .unwrap_or_default()
                                .to_string_lossy()
                                .to_string(),
                            size: meta.len(),
                            modified_secs: modified,
                        });
                    }
                }
            }
        }
    }

    walk(dir, 0, &extensions, &mut files);
    // Sort by most recently modified first
    files.sort_by(|a, b| b.modified_secs.cmp(&a.modified_secs));
    files
}

fn build_flash_command(config: &FlashConfig) -> Result<(String, Vec<String>), String> {
    match config.tool.as_str() {
        "esptool.py" => {
            let mut args = vec![
                "--port".to_string(),
                config.port.clone(),
                "--baud".to_string(),
                config.baud_rate.unwrap_or(460800).to_string(),
            ];
            if let Some(chip) = &config.chip {
                args.extend_from_slice(&["--chip".to_string(), chip.clone()]);
            }
            args.extend_from_slice(&[
                "write_flash".to_string(),
                "0x0".to_string(),
                config.firmware_path.clone(),
            ]);
            if let Some(extra) = &config.extra_args {
                args.extend(extra.clone());
            }
            Ok(("esptool.py".to_string(), args))
        }
        "avrdude" => {
            let chip = config.chip.as_deref().unwrap_or("atmega328p");
            let args = vec![
                format!("-p{}", chip),
                "-carduino".to_string(),
                format!("-P{}", config.port),
                format!("-b{}", config.baud_rate.unwrap_or(115200)),
                format!("-Uflash:w:{}:i", config.firmware_path),
            ];
            Ok(("avrdude".to_string(), args))
        }
        "st-flash" => {
            let args = vec![
                "write".to_string(),
                config.firmware_path.clone(),
                "0x08000000".to_string(),
            ];
            Ok(("st-flash".to_string(), args))
        }
        _ => Err(format!("Unknown flash tool: {}", config.tool)),
    }
}
