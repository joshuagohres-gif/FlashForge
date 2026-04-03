use serde::{Deserialize, Serialize};
use std::path::Path;

/// The spec file format that Claude generates alongside firmware.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectSpec {
    pub board: Option<String>,
    pub modules: Vec<SpecModule>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fpga_config: Option<FpgaSpecConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpecModule {
    #[serde(rename = "type")]
    pub module_type: String,
    pub name: Option<String>,
    pub connections: std::collections::HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FpgaSpecConfig {
    pub top_module: String,
    pub source_files: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub constraint_file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clock_frequency_mhz: Option<f64>,
}

#[tauri::command]
pub fn read_project_spec(directory: String) -> Option<ProjectSpec> {
    let dir = Path::new(&directory);

    // Collect all candidate spec files (root + immediate subdirectories) and
    // return the most recently modified one. We no longer short-circuit on the
    // root file because a freshly-written subdirectory spec must take priority
    // over a stale root spec from a previous session.
    let mut best: Option<(std::time::SystemTime, std::path::PathBuf)> = None;

    let mut consider = |path: std::path::PathBuf| {
        if path.exists() {
            let modified = std::fs::metadata(&path)
                .ok()
                .and_then(|m| m.modified().ok())
                .unwrap_or(std::time::SystemTime::UNIX_EPOCH);
            if best.as_ref().map_or(true, |(t, _)| modified > *t) {
                best = Some((modified, path));
            }
        }
    };

    // Root-level spec
    consider(dir.join("flashforge-spec.json"));

    // Immediate subdirectory specs
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            if entry.path().is_dir() {
                consider(entry.path().join("flashforge-spec.json"));
            }
        }
    }

    best.and_then(|(_, path)| read_spec_file(&path))
}

fn read_spec_file(path: &Path) -> Option<ProjectSpec> {
    let content = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&content).ok()
}

#[tauri::command]
pub fn write_project_spec(directory: String, spec: ProjectSpec) -> Result<(), String> {
    let spec_path = Path::new(&directory).join("flashforge-spec.json");
    let content =
        serde_json::to_string_pretty(&spec).map_err(|e| format!("Serialize error: {}", e))?;
    std::fs::write(&spec_path, content).map_err(|e| format!("Write error: {}", e))?;
    Ok(())
}
