use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::net::{TcpStream, UdpSocket};
use std::time::Duration;

#[derive(Debug, Serialize, Clone)]
pub struct CncMachine {
    pub name: String,
    pub ip: String,
    pub port: u16,
    pub machine_type: String,
}

#[derive(Debug, Serialize)]
pub struct CncStatus {
    pub connected: bool,
    pub state: String,
    pub machine_pos: Option<[f64; 3]>,
    pub work_pos: Option<[f64; 3]>,
    pub spindle_speed: Option<u32>,
    pub feed_rate: Option<f64>,
    pub error: Option<String>,
    pub raw: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CncConnectConfig {
    pub ip: String,
    pub port: u16,
}

#[derive(Debug, Deserialize)]
pub struct CncCommandConfig {
    pub ip: String,
    pub port: u16,
    pub command: String,
}

#[derive(Debug, Deserialize)]
pub struct CncUploadConfig {
    pub ip: String,
    pub port: u16,
    pub file_path: String,
    pub remote_name: String,
}

#[derive(Debug, Deserialize)]
pub struct CncRunConfig {
    pub ip: String,
    pub port: u16,
    pub filename: String,
}

#[derive(Debug, Serialize)]
pub struct CncToolInfo {
    pub name: String,
    pub available: bool,
    pub path: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CamConfig {
    pub tool: String,
    pub input_file: String,
    pub output_file: String,
    pub tool_diameter: Option<f64>,
    pub stepover: Option<f64>,
    pub depth_per_pass: Option<f64>,
    pub feed_rate: Option<f64>,
    pub spindle_speed: Option<u32>,
    pub z_safe: Option<f64>,
}

#[derive(Debug, Serialize)]
pub struct CamResult {
    pub success: bool,
    pub output_path: String,
    pub log: String,
    pub error: Option<String>,
}

#[tauri::command]
pub fn discover_cnc() -> Vec<CncMachine> {
    let mut machines = Vec::new();

    let socket = match UdpSocket::bind("0.0.0.0:0") {
        Ok(s) => s,
        Err(_) => return machines,
    };
    socket.set_read_timeout(Some(Duration::from_secs(3))).ok();
    socket.set_broadcast(true).ok();

    // Listen on port 3333 for Carvera broadcasts
    let listener = match UdpSocket::bind("0.0.0.0:3333") {
        Ok(s) => s,
        Err(_) => {
            // Port might be in use; try receiving on the unbound socket instead
            return machines;
        }
    };
    listener.set_read_timeout(Some(Duration::from_secs(3))).ok();

    let mut buf = [0u8; 1024];
    let deadline = std::time::Instant::now() + Duration::from_secs(3);

    while std::time::Instant::now() < deadline {
        match listener.recv_from(&mut buf) {
            Ok((n, _addr)) => {
                let msg = String::from_utf8_lossy(&buf[..n]).to_string();
                // Format: NAME,IP,PORT
                let parts: Vec<&str> = msg.trim().split(',').collect();
                if parts.len() >= 3 {
                    if let Ok(port) = parts[2].trim().parse::<u16>() {
                        machines.push(CncMachine {
                            name: parts[0].trim().to_string(),
                            ip: parts[1].trim().to_string(),
                            port,
                            machine_type: "carvera".to_string(),
                        });
                    }
                }
            }
            Err(_) => break,
        }
    }

    machines
}

#[tauri::command]
pub fn cnc_status(config: CncConnectConfig) -> CncStatus {
    let mut stream = match TcpStream::connect_timeout(
        &format!("{}:{}", config.ip, config.port).parse().unwrap(),
        Duration::from_secs(3),
    ) {
        Ok(s) => s,
        Err(e) => {
            return CncStatus {
                connected: false,
                state: "disconnected".into(),
                machine_pos: None, work_pos: None,
                spindle_speed: None, feed_rate: None,
                error: Some(format!("Connection failed: {}", e)),
                raw: None,
            };
        }
    };

    stream.set_read_timeout(Some(Duration::from_secs(2))).ok();
    stream.set_write_timeout(Some(Duration::from_secs(2))).ok();

    // Send status query
    if stream.write_all(b"?\n").is_err() {
        return CncStatus {
            connected: false, state: "error".into(),
            machine_pos: None, work_pos: None,
            spindle_speed: None, feed_rate: None,
            error: Some("Write failed".into()), raw: None,
        };
    }

    let mut buf = [0u8; 4096];
    let mut response = String::new();
    // Read until we get a status line starting with '<'
    for _ in 0..10 {
        match stream.read(&mut buf) {
            Ok(n) if n > 0 => {
                response.push_str(&String::from_utf8_lossy(&buf[..n]));
                if response.contains('<') && response.contains('>') {
                    break;
                }
            }
            _ => break,
        }
    }

    parse_smoothie_status(&response)
}

fn parse_smoothie_status(raw: &str) -> CncStatus {
    // Format: <Idle|MPos:0.000,0.000,0.000|WPos:0.000,0.000,0.000>
    let trimmed = raw.trim();
    let start = trimmed.find('<');
    let end = trimmed.find('>');

    if start.is_none() || end.is_none() {
        return CncStatus {
            connected: true, state: "unknown".into(),
            machine_pos: None, work_pos: None,
            spindle_speed: None, feed_rate: None,
            error: None, raw: Some(trimmed.to_string()),
        };
    }

    let inner = &trimmed[start.unwrap() + 1..end.unwrap()];
    let parts: Vec<&str> = inner.split('|').collect();

    let state = parts.first().unwrap_or(&"unknown").to_string();
    let mut mpos = None;
    let mut wpos = None;

    for part in &parts[1..] {
        if part.starts_with("MPos:") {
            let coords: Vec<f64> = part[5..].split(',')
                .filter_map(|s| s.parse().ok())
                .collect();
            if coords.len() >= 3 {
                mpos = Some([coords[0], coords[1], coords[2]]);
            }
        } else if part.starts_with("WPos:") {
            let coords: Vec<f64> = part[5..].split(',')
                .filter_map(|s| s.parse().ok())
                .collect();
            if coords.len() >= 3 {
                wpos = Some([coords[0], coords[1], coords[2]]);
            }
        }
    }

    CncStatus {
        connected: true, state, machine_pos: mpos, work_pos: wpos,
        spindle_speed: None, feed_rate: None,
        error: None, raw: Some(trimmed.to_string()),
    }
}

#[tauri::command]
pub fn cnc_send_command(config: CncCommandConfig) -> Result<String, String> {
    let mut stream = TcpStream::connect_timeout(
        &format!("{}:{}", config.ip, config.port).parse().unwrap(),
        Duration::from_secs(3),
    ).map_err(|e| format!("Connection failed: {}", e))?;

    stream.set_read_timeout(Some(Duration::from_secs(2))).ok();
    stream.set_write_timeout(Some(Duration::from_secs(2))).ok();

    stream.write_all(format!("{}\n", config.command).as_bytes())
        .map_err(|e| format!("Write failed: {}", e))?;

    let mut buf = [0u8; 4096];
    let mut response = String::new();
    match stream.read(&mut buf) {
        Ok(n) if n > 0 => response = String::from_utf8_lossy(&buf[..n]).to_string(),
        _ => {}
    }

    Ok(response)
}

#[tauri::command]
pub fn cnc_run_file(config: CncRunConfig) -> Result<String, String> {
    let cmd = format!("play /sd/gcodes/{}", config.filename);
    cnc_send_command(CncCommandConfig {
        ip: config.ip,
        port: config.port,
        command: cmd,
    })
}

#[tauri::command]
pub fn cnc_upload_file(config: CncUploadConfig) -> Result<String, String> {
    // Read the file
    let content = std::fs::read_to_string(&config.file_path)
        .map_err(|e| format!("Failed to read {}: {}", config.file_path, e))?;

    let mut stream = TcpStream::connect_timeout(
        &format!("{}:{}", config.ip, config.port).parse().unwrap(),
        Duration::from_secs(5),
    ).map_err(|e| format!("Connection failed: {}", e))?;

    stream.set_read_timeout(Some(Duration::from_secs(30))).ok();
    stream.set_write_timeout(Some(Duration::from_secs(30))).ok();

    // Send upload command
    let upload_cmd = format!("upload /sd/gcodes/{}\n", config.remote_name);
    stream.write_all(upload_cmd.as_bytes())
        .map_err(|e| format!("Write failed: {}", e))?;

    // Wait for XMODEM ready signal
    std::thread::sleep(Duration::from_millis(500));

    // Simple file transfer: send content in chunks
    // Note: Full XMODEM requires block framing. For now, use the simpler
    // approach of sending raw data after the upload command.
    // The Carvera expects XMODEM, but some firmware versions accept raw data too.
    let data = content.as_bytes();
    let chunk_size = 8192;
    for chunk in data.chunks(chunk_size) {
        stream.write_all(chunk)
            .map_err(|e| format!("Transfer failed: {}", e))?;
    }

    // Read response
    let mut buf = [0u8; 1024];
    let mut response = String::new();
    match stream.read(&mut buf) {
        Ok(n) if n > 0 => response = String::from_utf8_lossy(&buf[..n]).to_string(),
        _ => {}
    }

    Ok(format!("Uploaded {} ({} bytes)\n{}", config.remote_name, data.len(), response))
}

#[tauri::command]
pub fn detect_cam_tools() -> Vec<CncToolInfo> {
    let tools = vec![
        ("PyCAM", vec!["pycam"]),
        ("OpenCAMLib", vec!["python3 -c \"import opencamlib\""]),
        ("dxf2gcode", vec!["dxf2gcode", "headless-dxf2gcode"]),
    ];

    tools
        .into_iter()
        .map(|(name, cmds)| {
            let mut found_path = None;
            for cmd in &cmds {
                if cmd.contains(' ') {
                    // Python import check
                    if let Ok(output) = std::process::Command::new("sh").arg("-c").arg(cmd).output() {
                        if output.status.success() {
                            found_path = Some("python3".to_string());
                            break;
                        }
                    }
                } else if let Ok(output) = std::process::Command::new("which").arg(cmd).output() {
                    if output.status.success() {
                        found_path = Some(String::from_utf8_lossy(&output.stdout).trim().to_string());
                        break;
                    }
                }
            }
            CncToolInfo {
                name: name.to_string(),
                available: found_path.is_some(),
                path: found_path,
            }
        })
        .collect()
}

#[tauri::command]
pub async fn generate_toolpath(config: CamConfig) -> Result<CamResult, String> {
    match config.tool.as_str() {
        "pycam" | "PyCAM" => {
            let mut args = vec![
                config.input_file.clone(),
                config.output_file.clone(),
            ];
            let output = std::process::Command::new("pycam")
                .args(&args)
                .output()
                .map_err(|e| format!("PyCAM failed: {}", e))?;

            let log = format!("{}\n{}",
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr));

            Ok(CamResult {
                success: output.status.success(),
                output_path: config.output_file,
                log,
                error: if output.status.success() { None } else {
                    Some(String::from_utf8_lossy(&output.stderr).to_string())
                },
            })
        }
        _ => Err(format!("Unknown CAM tool: {}", config.tool)),
    }
}
