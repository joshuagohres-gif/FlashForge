use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

// ── File names ────────────────────────────────────────────────────────────────
const PCB_SPEC_FILE: &str = "flashforge-pcb.json";
const PCB_KICAD_FILE: &str = "flashforge.kicad_pcb";

// ── Data model ────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PcbSpec {
    pub name: String,
    #[serde(default = "default_version")]
    pub version: String,
    pub board: BoardShape,
    #[serde(default)]
    pub stack_up: StackUp,
    #[serde(default)]
    pub design_rules: DesignRules,
    #[serde(default)]
    pub components: Vec<PcbComponent>,
    #[serde(default)]
    pub nets: Vec<PcbNet>,
    #[serde(default)]
    pub traces: Vec<PcbTrace>,
    #[serde(default)]
    pub vias: Vec<PcbVia>,
    #[serde(default)]
    pub zones: Vec<PcbZone>,
    #[serde(default)]
    pub keepouts: Vec<PcbKeepout>,
    #[serde(default)]
    pub silk: Vec<SilkItem>,
    #[serde(default)]
    pub manufacturing: ManufacturingSpec,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_circuit_spec: Option<String>,
}

fn default_version() -> String { "1.0.0".to_string() }

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoardShape {
    pub width: f64,
    pub height: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub corner_radius: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outline_polygon: Option<Vec<[f64; 2]>>,
}

impl Default for BoardShape {
    fn default() -> Self {
        Self { width: 100.0, height: 80.0, corner_radius: None, outline_polygon: None }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StackUp {
    pub layer_count: u8,
    pub thickness: f64,
    pub material: String,
    pub copper_oz: u8,
    pub finish: String,
}

impl Default for StackUp {
    fn default() -> Self {
        Self {
            layer_count: 2,
            thickness: 1.6,
            material: "FR4".to_string(),
            copper_oz: 1,
            finish: "HASL".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesignRules {
    pub min_trace_width: f64,
    pub min_clearance: f64,
    pub min_via_drill: f64,
    pub min_via_annular_ring: f64,
    pub min_hole_to_hole: f64,
    pub courtyard_clearance: f64,
    pub silk_min_width: f64,
}

impl Default for DesignRules {
    fn default() -> Self {
        Self {
            min_trace_width: 0.15,
            min_clearance: 0.15,
            min_via_drill: 0.3,
            min_via_annular_ring: 0.15,
            min_hole_to_hole: 0.5,
            courtyard_clearance: 0.25,
            silk_min_width: 0.12,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PcbComponent {
    #[serde(rename = "ref")]
    pub reference: String,
    pub value: String,
    pub footprint: String,
    #[serde(default = "default_fcu")]
    pub layer: String,
    pub position: Position,
    #[serde(default)]
    pub rotation: f64,
    #[serde(default)]
    pub pads: Vec<Pad>,
    #[serde(default)]
    pub courtyard: Vec<[f64; 2]>,
    #[serde(default)]
    pub silk_outline: Vec<SilkOutlineSegment>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attributes: Option<std::collections::HashMap<String, String>>,
}

fn default_fcu() -> String { "F.Cu".to_string() }

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Position {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Pad {
    pub number: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub net: Option<String>,
    #[serde(rename = "type")]
    pub pad_type: String,
    pub shape: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub drill: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SilkOutlineSegment {
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PcbNet {
    pub name: String,
    #[serde(default = "default_signal")]
    pub class: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clearance: Option<f64>,
    #[serde(default)]
    pub pins: Vec<String>,
}

fn default_signal() -> String { "signal".to_string() }

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PcbTrace {
    pub net: String,
    pub layer: String,
    pub width: f64,
    pub path: Vec<[f64; 2]>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PcbVia {
    pub position: [f64; 2],
    pub drill: f64,
    pub size: f64,
    pub net: String,
    #[serde(default = "default_through")]
    pub via_type: String,
}

fn default_through() -> String { "through".to_string() }

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PcbZone {
    pub net: String,
    pub layer: String,
    #[serde(default)]
    pub priority: u32,
    pub clearance: f64,
    pub min_thickness: f64,
    #[serde(default = "default_solid")]
    pub fill: String,
    pub polygon: Vec<[f64; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thermal_gap: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thermal_bridge_width: Option<f64>,
}

fn default_solid() -> String { "solid".to_string() }

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PcbKeepout {
    pub name: String,
    pub polygon: Vec<[f64; 2]>,
    #[serde(default = "default_true")]
    pub no_copper: bool,
    #[serde(default = "default_true")]
    pub no_via: bool,
    #[serde(default)]
    pub no_silk: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

fn default_true() -> bool { true }

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SilkItem {
    pub layer: String,
    #[serde(rename = "type")]
    pub item_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_size: Option<f64>,
    #[serde(default)]
    pub points: Vec<[f64; 2]>,
    pub width: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManufacturingSpec {
    pub process: String,
    pub quantity: u32,
    pub delivery: String,
    #[serde(default)]
    pub notes: Vec<String>,
    #[serde(default)]
    pub jlcpcb_compatible: bool,
    #[serde(default)]
    pub pcbway_compatible: bool,
}

impl Default for ManufacturingSpec {
    fn default() -> Self {
        Self {
            process: "standard".to_string(),
            quantity: 5,
            delivery: "standard".to_string(),
            notes: vec![],
            jlcpcb_compatible: true,
            pcbway_compatible: true,
        }
    }
}

// ── Project scan ──────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize)]
pub struct ProjectEntry {
    pub name: String,
    pub path: String,
    pub component_count: usize,
    pub net_count: usize,
    pub modified: u64, // seconds since epoch
}

#[tauri::command]
pub fn scan_pcb_projects(root: String) -> Vec<ProjectEntry> {
    let dir = Path::new(&root);
    let mut entries: Vec<ProjectEntry> = Vec::new();

    let mut try_path = |path: std::path::PathBuf| {
        if !path.exists() { return; }
        if let Ok(content) = std::fs::read_to_string(&path) {
            if let Ok(spec) = serde_json::from_str::<PcbSpec>(&content) {
                let modified = std::fs::metadata(&path)
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                let dir_path = path.parent().unwrap_or(Path::new("."));
                entries.push(ProjectEntry {
                    name: spec.name.clone(),
                    path: dir_path.to_string_lossy().to_string(),
                    component_count: spec.components.len(),
                    net_count: spec.nets.len(),
                    modified,
                });
            }
        }
    };

    try_path(dir.join(PCB_SPEC_FILE));
    if let Ok(read_dir) = std::fs::read_dir(dir) {
        for entry in read_dir.flatten() {
            if entry.path().is_dir() {
                try_path(entry.path().join(PCB_SPEC_FILE));
            }
        }
    }

    entries.sort_by(|a, b| b.modified.cmp(&a.modified));
    entries
}

// ── File I/O ──────────────────────────────────────────────────────────────────

pub fn read_pcb_spec_file(directory: &str) -> Option<PcbSpec> {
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

    consider(dir.join(PCB_SPEC_FILE));
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            if entry.path().is_dir() {
                consider(entry.path().join(PCB_SPEC_FILE));
            }
        }
    }

    best.and_then(|(_, path)| {
        std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
    })
}

pub fn write_pcb_spec_file(directory: &str, spec: &PcbSpec) -> Result<(), String> {
    let path = Path::new(directory).join(PCB_SPEC_FILE);
    let content = serde_json::to_string_pretty(spec)
        .map_err(|e| format!("Serialize error: {}", e))?;
    std::fs::write(&path, content).map_err(|e| format!("Write error: {}", e))?;
    Ok(())
}

#[tauri::command]
pub fn read_pcb_spec(directory: String) -> Option<PcbSpec> {
    read_pcb_spec_file(&directory)
}

#[tauri::command]
pub fn write_pcb_spec(directory: String, spec: PcbSpec) -> Result<(), String> {
    write_pcb_spec_file(&directory, &spec)
}

// ── Circuit spec → PCB skeleton ───────────────────────────────────────────────

fn footprint_for_module(module_type: &str) -> &'static str {
    match module_type {
        "esp32-devkit-v1"   => "ESP32-DEVKIT-V1_38pin",
        "xiao-esp32s3"      => "Seeed_XIAO-ESP32S3",
        "arduino-uno"       => "Arduino_UNO_Shield",
        "arduino-nano"      => "Arduino_Nano_30pin",
        "rpi-pico"          => "RaspberryPi_Pico_SMD",
        "stm32-bluepill"    => "STM32_BluePill_40pin",
        "bme280"            => "Bosch_BME280_LGA-8_2.5x2.5mm",
        "bmp280"            => "Bosch_BMP280_LGA-8_2.5x2.5mm",
        "dht11"             => "Connector_PinHeader_2.54mm_1x03",
        "dht22"             => "Connector_PinHeader_2.54mm_1x03",
        "ssd1306"           => "Connector_PinHeader_2.54mm_1x07",
        "mpu6050"           => "InvenSense_MPU-6050_QFN-24_4x4mm",
        "hcsr04"            => "Connector_PinHeader_2.54mm_1x04",
        "max30102"           => "MAXIM_MAX30102_OLGA-14_2.8x5.6mm",
        "ws2812b"           => "LED_WS2812B_PLCC4_5x5mm",
        "servo"             => "Connector_PinHeader_2.54mm_1x03",
        "relay-1ch"         => "Relay_SPDT_Omron_G5LE-1_PTH",
        "lcd1602-i2c"       => "Connector_PinHeader_2.54mm_1x04",
        "nrf24l01"          => "Connector_PinHeader_2.54mm_2x04_P2.54mm",
        "sd-card"           => "Molex_MicroSD_502774-0893_SMD",
        "pir"               => "Connector_PinHeader_2.54mm_1x03",
        "buzzer"            => "Buzzer_12x9.5mm_SMD",
        "ina219"            => "Texas_INA219_SOIC-8_3.9x4.9mm",
        "bh1750"            => "Rohm_BH1750_WSOF-6",
        "ds18b20"           => "Connector_PinHeader_2.54mm_1x03",
        "oled-128x64"       => "Connector_PinHeader_2.54mm_1x04",
        _                   => "Connector_PinHeader_2.54mm_1x04",
    }
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ImportResult {
    pub spec: PcbSpec,
    pub warnings: Vec<String>,
}

#[tauri::command]
pub fn import_circuit_spec(pcb_dir: String, circuit_dir: String) -> Result<ImportResult, String> {
    let circuit_spec = crate::circuits::read_project_spec(circuit_dir.clone())
        .ok_or("No circuit spec found in the specified directory")?;

    let board_name = circuit_spec.board.clone().unwrap_or_else(|| "unknown".to_string());
    let mut warnings: Vec<String> = Vec::new();
    let mut components: Vec<PcbComponent> = Vec::new();
    let mut nets: Vec<PcbNet> = Vec::new();

    // Add power nets
    nets.push(PcbNet { name: "GND".to_string(), class: "power".to_string(), width: Some(0.5), clearance: None, pins: vec![] });
    nets.push(PcbNet { name: "VCC".to_string(), class: "power".to_string(), width: Some(0.5), clearance: None, pins: vec![] });
    nets.push(PcbNet { name: "3V3".to_string(), class: "power".to_string(), width: Some(0.5), clearance: None, pins: vec![] });
    nets.push(PcbNet { name: "5V".to_string(),  class: "power".to_string(), width: Some(0.5), clearance: None, pins: vec![] });

    // Place MCU board first at centre
    let board_footprint = footprint_for_module(&board_name);
    components.push(PcbComponent {
        reference: "U1".to_string(),
        value: board_name.clone(),
        footprint: board_footprint.to_string(),
        layer: "F.Cu".to_string(),
        position: Position { x: 50.0, y: 40.0 },
        rotation: 0.0,
        pads: vec![],
        courtyard: vec![],
        silk_outline: vec![],
        attributes: None,
    });

    // Grid placement for peripheral modules
    let cols = 3usize;
    for (idx, module) in circuit_spec.modules.iter().enumerate() {
        let ref_str = format!("U{}", idx + 2);
        let footprint = footprint_for_module(&module.module_type);
        if footprint == "Connector_PinHeader_2.54mm_1x04" && !["lcd1602-i2c", "oled-128x64", "hcsr04"].contains(&module.module_type.as_str()) {
            warnings.push(format!(
                "{} ({}): no specific footprint — assigned generic 4-pin header",
                ref_str, module.module_type
            ));
        }

        let col = idx % cols;
        let row = idx / cols;
        let x = 10.0 + col as f64 * 30.0;
        let y = 80.0 + row as f64 * 20.0;

        // Collect connection nets
        for (pin, net) in &module.connections {
            let net_name = net.clone();
            if !nets.iter().any(|n| n.name == net_name) {
                nets.push(PcbNet {
                    name: net_name.clone(),
                    class: "signal".to_string(),
                    width: None,
                    clearance: None,
                    pins: vec![],
                });
            }
            if let Some(net_entry) = nets.iter_mut().find(|n| n.name == net_name) {
                net_entry.pins.push(format!("{}.{}", ref_str, pin));
            }
        }

        components.push(PcbComponent {
            reference: ref_str,
            value: module.name.clone().unwrap_or_else(|| module.module_type.clone()),
            footprint: footprint.to_string(),
            layer: "F.Cu".to_string(),
            position: Position { x, y },
            rotation: 0.0,
            pads: vec![],
            courtyard: vec![],
            silk_outline: vec![],
            attributes: None,
        });
    }

    let board_w = 100.0f64.max(components.len() as f64 * 12.0);
    let board_h = 80.0f64 + (circuit_spec.modules.len() / cols + 1) as f64 * 22.0;

    let spec = PcbSpec {
        name: format!("{}-pcb", board_name),
        version: "1.0.0".to_string(),
        board: BoardShape { width: board_w.min(200.0), height: board_h.min(160.0), corner_radius: Some(2.0), outline_polygon: None },
        stack_up: StackUp::default(),
        design_rules: DesignRules::default(),
        components,
        nets,
        traces: vec![],
        vias: vec![],
        zones: vec![
            PcbZone {
                net: "GND".to_string(),
                layer: "B.Cu".to_string(),
                priority: 0,
                clearance: 0.2,
                min_thickness: 0.25,
                fill: "solid".to_string(),
                polygon: vec![
                    [0.0, 0.0],
                    [board_w.min(200.0), 0.0],
                    [board_w.min(200.0), board_h.min(160.0)],
                    [0.0, board_h.min(160.0)],
                ],
                thermal_gap: Some(0.5),
                thermal_bridge_width: Some(0.4),
            },
        ],
        keepouts: vec![],
        silk: vec![],
        manufacturing: ManufacturingSpec::default(),
        source_circuit_spec: Some(format!("{}/flashforge-spec.json", circuit_dir)),
    };

    Ok(ImportResult { spec, warnings })
}

// ── KiCad CLI ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn check_kicad_available() -> bool {
    Command::new("kicad-cli")
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn check_freerouting_available() -> bool {
    Command::new("freerouting")
        .arg("--help")
        .output()
        .is_ok()
}

#[tauri::command]
pub fn check_freerouting_available_cmd() -> bool {
    check_freerouting_available()
}

#[tauri::command]
pub fn export_gerbers(directory: String) -> Result<String, String> {
    let kicad_file = Path::new(&directory).join(PCB_KICAD_FILE);
    if !kicad_file.exists() {
        return Err(format!("No KiCad PCB file found at {}", kicad_file.display()));
    }
    let out_dir = Path::new(&directory).join("gerbers");
    std::fs::create_dir_all(&out_dir).map_err(|e| format!("mkdir: {}", e))?;

    let status = Command::new("kicad-cli")
        .args([
            "pcb", "export", "gerbers",
            "--output", out_dir.to_str().unwrap(),
            "--layers", "F.Cu,B.Cu,F.Silkscreen,B.Silkscreen,F.Mask,B.Mask,Edge.Cuts",
            kicad_file.to_str().unwrap(),
        ])
        .status()
        .map_err(|e| format!("kicad-cli not found: {}", e))?;

    if !status.success() {
        return Err("kicad-cli gerber export failed".to_string());
    }

    // Drill files
    let _ = Command::new("kicad-cli")
        .args([
            "pcb", "export", "drill",
            "--output", out_dir.to_str().unwrap(),
            kicad_file.to_str().unwrap(),
        ])
        .status();

    Ok(out_dir.to_string_lossy().to_string())
}

#[tauri::command]
pub fn export_bom_csv(directory: String, spec: PcbSpec) -> Result<String, String> {
    let mut csv = "Reference,Value,Footprint,Quantity,MPN,Supplier\n".to_string();
    for comp in &spec.components {
        let mpn = comp.attributes.as_ref()
            .and_then(|a| a.get("MPN"))
            .map(|s| s.as_str())
            .unwrap_or("");
        let supplier = comp.attributes.as_ref()
            .and_then(|a| a.get("supplier"))
            .map(|s| s.as_str())
            .unwrap_or("");
        csv.push_str(&format!(
            "{},{},{},1,{},{}\n",
            comp.reference, comp.value, comp.footprint, mpn, supplier
        ));
    }
    let path = Path::new(&directory).join("bom.csv");
    std::fs::write(&path, &csv).map_err(|e| format!("Write error: {}", e))?;
    Ok(path.to_string_lossy().to_string())
}

// ── Software DRC ──────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrcIssue {
    pub severity: String,   // "error" | "warning" | "info"
    pub rule: String,
    pub description: String,
    pub location: Option<[f64; 2]>,
    pub layer: Option<String>,
    pub component: Option<String>,
}

#[tauri::command]
pub fn run_software_drc(spec: PcbSpec) -> Vec<DrcIssue> {
    let mut issues: Vec<DrcIssue> = Vec::new();
    let dr = &spec.design_rules;

    // Check trace widths
    for trace in &spec.traces {
        if trace.width < dr.min_trace_width {
            issues.push(DrcIssue {
                severity: "error".to_string(),
                rule: "min_trace_width".to_string(),
                description: format!(
                    "Trace on {} width {:.3}mm < minimum {:.3}mm",
                    trace.layer, trace.width, dr.min_trace_width
                ),
                location: trace.path.first().copied(),
                layer: Some(trace.layer.clone()),
                component: None,
            });
        }
    }

    // Check via sizes
    for via in &spec.vias {
        if via.drill < dr.min_via_drill {
            issues.push(DrcIssue {
                severity: "error".to_string(),
                rule: "min_via_drill".to_string(),
                description: format!(
                    "Via drill {:.3}mm < minimum {:.3}mm",
                    via.drill, dr.min_via_drill
                ),
                location: Some(via.position),
                layer: None,
                component: None,
            });
        }
        let annular = (via.size - via.drill) / 2.0;
        if annular < dr.min_via_annular_ring {
            issues.push(DrcIssue {
                severity: "error".to_string(),
                rule: "min_via_annular_ring".to_string(),
                description: format!(
                    "Via annular ring {:.3}mm < minimum {:.3}mm",
                    annular, dr.min_via_annular_ring
                ),
                location: Some(via.position),
                layer: None,
                component: None,
            });
        }
    }

    // Unrouted nets — nets with ≥2 pins but zero traces
    for net in &spec.nets {
        if net.pins.len() < 2 { continue; }
        let routed = spec.traces.iter().any(|t| t.net == net.name)
            || spec.vias.iter().any(|v| v.net == net.name)
            || spec.zones.iter().any(|z| z.net == net.name);
        if !routed {
            issues.push(DrcIssue {
                severity: "warning".to_string(),
                rule: "unrouted_net".to_string(),
                description: format!("Net '{}' has {} pins but no traces", net.name, net.pins.len()),
                location: None,
                layer: None,
                component: None,
            });
        }
    }

    // Overlapping courtyards (simple bounding-box check)
    for i in 0..spec.components.len() {
        let ci = &spec.components[i];
        if ci.courtyard.is_empty() { continue; }
        let (cxi, cyi) = (ci.position.x, ci.position.y);
        let (iminx, imaxx, iminy, imaxy) = bbox(&ci.courtyard, cxi, cyi);
        for j in (i + 1)..spec.components.len() {
            let cj = &spec.components[j];
            if cj.courtyard.is_empty() { continue; }
            if ci.layer != cj.layer { continue; }
            let (cxj, cyj) = (cj.position.x, cj.position.y);
            let (jminx, jmaxx, jminy, jmaxy) = bbox(&cj.courtyard, cxj, cyj);
            if iminx < jmaxx && imaxx > jminx && iminy < jmaxy && imaxy > jminy {
                issues.push(DrcIssue {
                    severity: "error".to_string(),
                    rule: "courtyard_overlap".to_string(),
                    description: format!(
                        "Courtyard overlap between {} and {}",
                        ci.reference, cj.reference
                    ),
                    location: Some([cxi, cyi]),
                    layer: Some(ci.layer.clone()),
                    component: Some(ci.reference.clone()),
                });
            }
        }
    }

    // Missing board outline
    if spec.board.width <= 0.0 || spec.board.height <= 0.0 {
        issues.push(DrcIssue {
            severity: "error".to_string(),
            rule: "missing_board_outline".to_string(),
            description: "Board dimensions are zero or negative".to_string(),
            location: None,
            layer: Some("Edge.Cuts".to_string()),
            component: None,
        });
    }

    // Components outside board
    for comp in &spec.components {
        let m = 2.0; // margin for courtyard
        if comp.position.x < -m
            || comp.position.x > spec.board.width + m
            || comp.position.y < -m
            || comp.position.y > spec.board.height + m
        {
            issues.push(DrcIssue {
                severity: "warning".to_string(),
                rule: "component_outside_board".to_string(),
                description: format!(
                    "{} at ({:.1}, {:.1}) is outside board boundary",
                    comp.reference, comp.position.x, comp.position.y
                ),
                location: Some([comp.position.x, comp.position.y]),
                layer: Some(comp.layer.clone()),
                component: Some(comp.reference.clone()),
            });
        }
    }

    issues
}

fn bbox(poly: &[[f64; 2]], ox: f64, oy: f64) -> (f64, f64, f64, f64) {
    let xs: Vec<f64> = poly.iter().map(|p| p[0] + ox).collect();
    let ys: Vec<f64> = poly.iter().map(|p| p[1] + oy).collect();
    let minx = xs.iter().cloned().fold(f64::INFINITY, f64::min);
    let maxx = xs.iter().cloned().fold(f64::NEG_INFINITY, f64::max);
    let miny = ys.iter().cloned().fold(f64::INFINITY, f64::min);
    let maxy = ys.iter().cloned().fold(f64::NEG_INFINITY, f64::max);
    (minx, maxx, miny, maxy)
}

#[tauri::command]
pub fn run_kicad_drc(directory: String) -> Result<Vec<DrcIssue>, String> {
    let kicad_file = Path::new(&directory).join(PCB_KICAD_FILE);
    if !kicad_file.exists() {
        return Err(format!("No .kicad_pcb found — generate it first"));
    }
    let report_path = Path::new(&directory).join("drc_report.json");
    let status = Command::new("kicad-cli")
        .args([
            "pcb", "drc",
            "--output", report_path.to_str().unwrap(),
            "--format", "json",
            kicad_file.to_str().unwrap(),
        ])
        .status()
        .map_err(|e| format!("kicad-cli not found: {}", e))?;

    if !status.success() {
        return Err("kicad-cli DRC failed".to_string());
    }

    let raw = std::fs::read_to_string(&report_path)
        .map_err(|e| format!("Could not read DRC report: {}", e))?;
    let json: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|e| format!("Parse DRC report: {}", e))?;

    let mut issues: Vec<DrcIssue> = Vec::new();
    if let Some(violations) = json.get("violations").and_then(|v| v.as_array()) {
        for v in violations {
            let severity = v.get("type").and_then(|t| t.as_str()).unwrap_or("error").to_string();
            let description = v.get("description").and_then(|d| d.as_str()).unwrap_or("").to_string();
            issues.push(DrcIssue {
                severity,
                rule: "kicad_drc".to_string(),
                description,
                location: None,
                layer: None,
                component: None,
            });
        }
    }
    Ok(issues)
}

// ── KiCad PCB file generator (pure Rust, no kicad-cli needed) ─────────────────

#[tauri::command]
pub fn generate_kicad_pcb(directory: String, spec: PcbSpec) -> Result<(), String> {
    let mut s = String::with_capacity(64 * 1024);

    s.push_str("(kicad_pcb (version 20221018) (generator flashforge)\n");

    // General
    s.push_str(&format!(
        "  (general\n    (thickness {})\n  )\n",
        spec.stack_up.thickness
    ));

    // Layers
    s.push_str("  (layers\n");
    let layers = [
        (0,  "F.Cu",          "signal"),
        (31, "B.Cu",          "signal"),
        (32, "B.Adhes",       "user"),
        (33, "F.Adhes",       "user"),
        (34, "B.Paste",       "user"),
        (35, "F.Paste",       "user"),
        (36, "B.Silkscreen",  "user"),
        (37, "F.Silkscreen",  "user"),
        (38, "B.Mask",        "user"),
        (39, "F.Mask",        "user"),
        (44, "Edge.Cuts",     "user"),
        (49, "F.Courtyard",   "user"),
        (50, "B.Courtyard",   "user"),
        (51, "F.Fab",         "user"),
        (52, "B.Fab",         "user"),
    ];
    for (num, name, ltype) in &layers {
        s.push_str(&format!("    ({} \"{}\" {})\n", num, name, ltype));
    }
    s.push_str("  )\n");

    // Setup
    s.push_str(&format!(
        "  (setup\n    (pad_to_mask_clearance 0.1)\n    (solder_mask_min_width 0.05)\n  )\n"
    ));

    // Nets
    s.push_str("  (net 0 \"\")\n");
    for (i, net) in spec.nets.iter().enumerate() {
        s.push_str(&format!("  (net {} \"{}\")\n", i + 1, net.name));
    }

    let net_index = |name: &str| -> usize {
        spec.nets.iter().position(|n| n.name == name).map(|i| i + 1).unwrap_or(0)
    };

    // Board outline
    let w = spec.board.width;
    let h = spec.board.height;
    let r = spec.board.corner_radius.unwrap_or(0.0);
    if r > 0.0 {
        // Rounded rectangle outline via arcs + lines
        let segs = [
            ([r, 0.0],     [w - r, 0.0]),
            ([w, r],       [w, h - r]),
            ([w - r, h],   [r, h]),
            ([0.0, h - r], [0.0, r]),
        ];
        for ([x1, y1], [x2, y2]) in &segs {
            s.push_str(&format!(
                "  (gr_line (start {} {}) (end {} {}) (layer \"Edge.Cuts\") (width 0.05))\n",
                x1, y1, x2, y2
            ));
        }
        let corners = [
            ([w - r, r],   90.0f64),
            ([r, r],       180.0f64),
            ([r, h - r],   270.0f64),
            ([w - r, h - r], 0.0f64),
        ];
        for ([cx, cy], start_angle) in &corners {
            s.push_str(&format!(
                "  (gr_arc (start {} {}) (mid {} {}) (end {} {}) (layer \"Edge.Cuts\") (width 0.05))\n",
                cx, cy,
                cx + r * (start_angle + 45.0_f64).to_radians().cos(),
                cy - r * (start_angle + 45.0_f64).to_radians().sin(),
                cx + r * (start_angle + 90.0_f64).to_radians().cos(),
                cy - r * (start_angle + 90.0_f64).to_radians().sin(),
            ));
        }
    } else {
        // Sharp rectangle
        let pts = [[0.0, 0.0], [w, 0.0], [w, h], [0.0, h], [0.0, 0.0]];
        for i in 0..4 {
            s.push_str(&format!(
                "  (gr_line (start {} {}) (end {} {}) (layer \"Edge.Cuts\") (width 0.05))\n",
                pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]
            ));
        }
    }

    // Footprints
    for comp in &spec.components {
        s.push_str(&format!(
            "  (footprint \"flashforge:{}\" (layer \"{}\") (at {} {}{})\n",
            comp.footprint, comp.layer,
            comp.position.x, comp.position.y,
            if comp.rotation != 0.0 { format!(" {}", comp.rotation) } else { String::new() }
        ));
        s.push_str(&format!(
            "    (reference \"{}\" (at 0 -2) (layer \"F.Silkscreen\"))\n",
            comp.reference
        ));
        s.push_str(&format!(
            "    (value \"{}\" (at 0 2) (layer \"F.Fab\"))\n",
            comp.value
        ));
        for pad in &comp.pads {
            let net_idx = pad.net.as_deref().map(net_index).unwrap_or(0);
            s.push_str(&format!(
                "    (pad \"{}\" {} {} (at {} {}) (size {} {}) (layers \"{}\")\n",
                pad.number, pad.pad_type, pad.shape,
                pad.x, pad.y, pad.width, pad.height, comp.layer
            ));
            if let Some(d) = pad.drill {
                s.push_str(&format!("      (drill {})\n", d));
            }
            if net_idx > 0 {
                s.push_str(&format!(
                    "      (net {} \"{}\")\n",
                    net_idx,
                    pad.net.as_deref().unwrap_or("")
                ));
            }
            s.push_str("    )\n");
        }
        s.push_str("  )\n");
    }

    // Traces
    for trace in &spec.traces {
        let ni = net_index(&trace.net);
        for w in trace.path.windows(2) {
            s.push_str(&format!(
                "  (segment (start {} {}) (end {} {}) (width {}) (layer \"{}\") (net {}))\n",
                w[0][0], w[0][1], w[1][0], w[1][1], trace.width, trace.layer, ni
            ));
        }
    }

    // Vias
    for via in &spec.vias {
        let ni = net_index(&via.net);
        s.push_str(&format!(
            "  (via (at {} {}) (size {}) (drill {}) (layers \"F.Cu\" \"B.Cu\") (net {}))\n",
            via.position[0], via.position[1], via.size, via.drill, ni
        ));
    }

    // Zones
    for zone in &spec.zones {
        let ni = net_index(&zone.net);
        s.push_str(&format!(
            "  (zone (net {}) (net_name \"{}\") (layer \"{}\") (hatch edge 0.508)\n",
            ni, zone.net, zone.layer
        ));
        s.push_str(&format!(
            "    (connect_pads (clearance {}))\n    (min_thickness {})\n",
            zone.clearance, zone.min_thickness
        ));
        if let Some(tg) = zone.thermal_gap {
            s.push_str(&format!(
                "    (fill yes (thermal_gap {}) (thermal_bridge_width {}))\n",
                tg,
                zone.thermal_bridge_width.unwrap_or(0.4)
            ));
        }
        s.push_str("    (polygon (pts\n");
        for pt in &zone.polygon {
            s.push_str(&format!("      (xy {} {})\n", pt[0], pt[1]));
        }
        s.push_str("    ))\n  )\n");
    }

    s.push_str(")\n");

    let path = Path::new(&directory).join(PCB_KICAD_FILE);
    std::fs::write(&path, &s).map_err(|e| format!("Write error: {}", e))?;
    Ok(())
}

// ── SPICE netlist generation ──────────────────────────────────────────────────

/// Parse a human-readable component value into a float (e.g. "10k" → 10000.0, "100nF" → 100e-9).
fn parse_value(s: &str) -> Option<f64> {
    let s = s.trim();
    // Try suffixes in decreasing length order
    let multipliers: &[(&str, f64)] = &[
        ("meg", 1e6), ("MEG", 1e6),
        ("G", 1e9),  ("g", 1e9),
        ("M", 1e6),  ("m", 1e-3),
        ("k", 1e3),  ("K", 1e3),
        ("u", 1e-6), ("U", 1e-6), ("µ", 1e-6),
        ("n", 1e-9), ("N", 1e-9),
        ("p", 1e-12),("P", 1e-12),
        ("f", 1e-15),
        ("T", 1e12),
    ];
    // Strip unit suffix (F, H, Ω, R, ohm) at end
    let unit_stripped = s.trim_end_matches(['F', 'H', 'R', 'Ω', 'f', 'h']);
    for (suffix, mult) in multipliers {
        if let Some(num_str) = unit_stripped.strip_suffix(suffix) {
            if let Ok(v) = num_str.trim().parse::<f64>() {
                return Some(v * mult);
            }
        }
    }
    unit_stripped.trim().parse::<f64>().ok()
}

/// Guess the SPICE element type from reference designator prefix.
fn spice_element_type(reference: &str) -> &'static str {
    match reference.chars().next().map(|c| c.to_ascii_uppercase()) {
        Some('R') => "R",
        Some('C') => "C",
        Some('L') => "L",
        Some('V') => "V",
        Some('I') => "I",
        Some('D') => "D",
        Some('Q') => "Q",
        Some('M') => "M",
        _ => "X", // subcircuit / unknown
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SpiceComponent {
    pub reference: String,
    pub element_type: String, // R, C, L, V, X
    pub value_raw: String,
    pub value_si: Option<f64>,
    pub net_plus: String,
    pub net_minus: String,
    pub enabled: bool,
}

#[tauri::command]
pub fn build_spice_components(spec: PcbSpec) -> Vec<SpiceComponent> {
    let mut items: Vec<SpiceComponent> = Vec::new();
    for comp in &spec.components {
        let etype = spice_element_type(&comp.reference);
        // Collect nets from pads (first two pads = + and - for 2-terminal parts)
        let nets: Vec<String> = comp.pads.iter()
            .filter_map(|p| p.net.clone())
            .take(2)
            .collect();
        let net_plus  = nets.get(0).cloned().unwrap_or_else(|| "0".to_string());
        let net_minus = nets.get(1).cloned().unwrap_or_else(|| "0".to_string());
        let value_si = parse_value(&comp.value);
        items.push(SpiceComponent {
            reference: comp.reference.clone(),
            element_type: etype.to_string(),
            value_raw: comp.value.clone(),
            value_si,
            net_plus,
            net_minus,
            enabled: etype != "X",
        });
    }
    items
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SpiceSimParams {
    pub sim_type: String,          // "dc", "tran", "ac"
    pub tran_stop: Option<f64>,    // seconds, e.g. 1e-3
    pub tran_step: Option<f64>,    // seconds, e.g. 1e-6
    pub ac_start:  Option<f64>,    // Hz
    pub ac_stop:   Option<f64>,    // Hz
    pub ac_points: Option<u32>,
    pub dc_source: Option<String>, // e.g. "VVCC"
    pub dc_start:  Option<f64>,
    pub dc_stop:   Option<f64>,
    pub dc_step:   Option<f64>,
    pub probe_nets: Vec<String>,   // nets to probe
}

#[tauri::command]
pub fn generate_spice_netlist(
    directory: String,
    spec: PcbSpec,
    components: Vec<SpiceComponent>,
    params: SpiceSimParams,
) -> Result<String, String> {
    let mut netlist = String::new();
    netlist.push_str(&format!("* FlashForge SPICE netlist — {}\n", spec.name));
    netlist.push_str("* Generated automatically\n\n");

    // Node 0 = GND — ensure it exists
    let mut has_gnd_source = false;

    for comp in &components {
        if !comp.enabled { continue; }
        let etype = comp.element_type.as_str();
        if etype == "X" || etype == "D" || etype == "Q" || etype == "M" { continue; }

        // Normalise net names: SPICE doesn't like special chars
        let net_plus  = sanitize_net(&comp.net_plus);
        let net_minus = sanitize_net(&comp.net_minus);

        // Value: prefer parsed SI value formatted back, else raw string
        let value_str = comp.value_si
            .map(|v| format!("{:.6e}", v))
            .unwrap_or_else(|| comp.value_raw.clone());

        match etype {
            "V" => {
                netlist.push_str(&format!("{} {} {} DC {}\n",
                    comp.reference, net_plus, net_minus, value_str));
                has_gnd_source = true;
            }
            "R" | "C" | "L" => {
                netlist.push_str(&format!("{} {} {} {}\n",
                    comp.reference, net_plus, net_minus, value_str));
            }
            _ => {}
        }
    }

    // Add power supply stubs for known power nets if no explicit V source
    let power_nets: &[(&str, f64)] = &[
        ("VCC", 5.0), ("3V3", 3.3), ("5V", 5.0), ("12V", 12.0),
        ("VBAT", 3.7), ("VSYS", 3.3), ("VDD", 3.3), ("AVCC", 5.0),
    ];
    if !has_gnd_source {
        for (net_name, voltage) in power_nets {
            let net_norm = sanitize_net(net_name);
            if spec.nets.iter().any(|n| n.name.to_uppercase() == net_name.to_uppercase()) {
                netlist.push_str(&format!("V{} {} 0 DC {}\n", net_norm, net_norm, voltage));
            }
        }
    }

    // Analysis command
    match params.sim_type.as_str() {
        "tran" => {
            let step = params.tran_step.unwrap_or(1e-6);
            let stop = params.tran_stop.unwrap_or(1e-3);
            netlist.push_str(&format!("\n.tran {:.2e} {:.2e}\n", step, stop));
        }
        "ac" => {
            let points = params.ac_points.unwrap_or(100);
            let start  = params.ac_start.unwrap_or(1.0);
            let stop   = params.ac_stop.unwrap_or(1e6);
            netlist.push_str(&format!("\n.ac dec {} {:.2e} {:.2e}\n", points, start, stop));
        }
        _ => {
            // DC operating point
            netlist.push_str("\n.op\n");
        }
    }

    // Print / probe commands
    for net in &params.probe_nets {
        let n = sanitize_net(net);
        netlist.push_str(&format!(".print {} v({})\n", params.sim_type, n));
    }

    netlist.push_str("\n.end\n");

    let path = Path::new(&directory).join("flashforge.cir");
    std::fs::write(&path, &netlist).map_err(|e| format!("Write error: {}", e))?;
    Ok(path.to_string_lossy().to_string())
}

fn sanitize_net(name: &str) -> String {
    let s: String = name.chars().map(|c| if c.is_alphanumeric() || c == '_' { c } else { '_' }).collect();
    if s.to_uppercase() == "GND" || s == "0" { "0".to_string() } else { s }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct WaveformPoint {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Waveform {
    pub name: String,
    pub x_label: String,
    pub y_label: String,
    pub points: Vec<WaveformPoint>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SpiceResult {
    pub success: bool,
    pub sim_type: String,
    pub waveforms: Vec<Waveform>,
    pub op_point: Vec<(String, f64)>,
    pub error: Option<String>,
    pub raw_output: String,
}

#[tauri::command]
pub fn check_ngspice_available() -> bool {
    Command::new("ngspice")
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[tauri::command]
pub fn run_spice_simulation(directory: String, params: SpiceSimParams) -> SpiceResult {
    let cir_path = Path::new(&directory).join("flashforge.cir");
    let raw_path = Path::new(&directory).join("flashforge.raw");

    if !cir_path.exists() {
        return SpiceResult {
            success: false, sim_type: params.sim_type.clone(),
            waveforms: vec![], op_point: vec![],
            error: Some("No netlist found — generate it first".to_string()),
            raw_output: String::new(),
        };
    }

    let output = Command::new("ngspice")
        .args(["-b", "-o", raw_path.to_str().unwrap(), cir_path.to_str().unwrap()])
        .current_dir(&directory)
        .output();

    match output {
        Err(e) => SpiceResult {
            success: false, sim_type: params.sim_type,
            waveforms: vec![], op_point: vec![],
            error: Some(format!("ngspice not found: {}", e)),
            raw_output: String::new(),
        },
        Ok(out) => {
            let stdout = String::from_utf8_lossy(&out.stdout).to_string();
            let stderr = String::from_utf8_lossy(&out.stderr).to_string();
            let combined = format!("{}\n{}", stdout, stderr);

            if !out.status.success() {
                return SpiceResult {
                    success: false, sim_type: params.sim_type,
                    waveforms: vec![], op_point: vec![],
                    error: Some(format!("ngspice error:\n{}", combined)),
                    raw_output: combined,
                };
            }

            // Parse operating point values from stdout (ngspice -b output)
            let mut op_point: Vec<(String, f64)> = Vec::new();
            let mut waveforms: Vec<Waveform> = Vec::new();

            for line in combined.lines() {
                // OP lines look like: "v(node1)  =  1.23456e+00"
                if let Some(eq_pos) = line.find('=') {
                    let name_part = line[..eq_pos].trim().to_string();
                    let val_part  = line[eq_pos + 1..].trim();
                    if let Ok(v) = val_part.parse::<f64>() {
                        op_point.push((name_part, v));
                    }
                }
            }

            // Parse ASCII raw file for transient/AC waveforms
            if raw_path.exists() {
                waveforms = parse_ngspice_raw(&raw_path, &params.sim_type);
            }

            SpiceResult {
                success: true, sim_type: params.sim_type,
                waveforms, op_point, error: None, raw_output: combined,
            }
        }
    }
}

fn parse_ngspice_raw(path: &Path, _sim_type: &str) -> Vec<Waveform> {
    let content = match std::fs::read_to_string(path) { Ok(c) => c, Err(_) => return vec![] };
    let mut waveforms: Vec<Waveform> = Vec::new();
    let mut var_names: Vec<String> = Vec::new();
    let mut in_variables = false;
    let mut in_values    = false;
    let mut n_vars = 0usize;
    let mut x_label = "time".to_string();
    let mut row_buffer: Vec<f64> = Vec::new();
    let mut rows: Vec<Vec<f64>> = Vec::new();

    for line in content.lines() {
        let trimmed = line.trim();

        if trimmed.starts_with("Plotname:") {
            let plot = trimmed.trim_start_matches("Plotname:").trim().to_lowercase();
            x_label = if plot.contains("ac") { "frequency".to_string() }
                      else if plot.contains("dc") { "voltage".to_string() }
                      else { "time".to_string() };
        }
        if trimmed.starts_with("No. Variables:") {
            n_vars = trimmed.split_whitespace().last().and_then(|s| s.parse().ok()).unwrap_or(0);
        }
        if trimmed == "Variables:" { in_variables = true; in_values = false; continue; }
        if trimmed == "Values:"    { in_variables = false; in_values = true;  continue; }

        if in_variables && !trimmed.is_empty() {
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() >= 2 {
                var_names.push(parts[1].to_string());
            }
        }

        if in_values && !trimmed.is_empty() {
            // Values format: index<TAB>val0 OR continuation line with val
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            for p in &parts {
                if let Ok(v) = p.parse::<f64>() {
                    row_buffer.push(v);
                } else {
                    // Complex number (AC) — take real part
                    let real_part: Option<f64> = p.split(',').next().and_then(|r| r.parse().ok());
                    if let Some(rv) = real_part { row_buffer.push(rv); }
                }
            }
            if row_buffer.len() >= n_vars {
                rows.push(row_buffer.drain(..n_vars).collect());
            }
        }
    }

    if rows.is_empty() { return vec![]; }

    let x_col: Vec<f64> = rows.iter().map(|r| r[0]).collect();
    for (i, name) in var_names.iter().enumerate().skip(1) {
        let points: Vec<WaveformPoint> = rows.iter()
            .zip(x_col.iter())
            .filter_map(|(row, &x)| row.get(i).map(|&y| WaveformPoint { x, y }))
            .collect();
        waveforms.push(Waveform {
            name: name.clone(),
            x_label: x_label.clone(),
            y_label: if name.starts_with('v') || name.starts_with('V') { "voltage (V)".to_string() }
                     else { "current (A)".to_string() },
            points,
        });
    }

    waveforms
}

// ── Schematic layout persistence ─────────────────────────────────────────────

const SCHEMATIC_LAYOUT_FILE: &str = "flashforge-schematic-layout.json";

#[tauri::command]
pub fn save_schematic_layout(
    directory: String,
    layout: serde_json::Value,
) -> Result<(), String> {
    let path = Path::new(&directory).join(SCHEMATIC_LAYOUT_FILE);
    let content = serde_json::to_string_pretty(&layout)
        .map_err(|e| format!("Serialize: {}", e))?;
    std::fs::write(&path, content).map_err(|e| format!("Write: {}", e))?;
    Ok(())
}

#[tauri::command]
pub fn load_schematic_layout(directory: String) -> Option<serde_json::Value> {
    let path = Path::new(&directory).join(SCHEMATIC_LAYOUT_FILE);
    std::fs::read_to_string(&path).ok()
        .and_then(|s| serde_json::from_str(&s).ok())
}

// ── Auto-placement ────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AutoPlaceRequest {
    pub algorithm: String,   // "grid" | "grouped" | "force"
    pub margin: f64,         // mm from board edge
    pub iterations: Option<u32>, // for force-directed
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PlacementResult {
    pub placements: Vec<CompPlacement>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CompPlacement {
    pub reference: String,
    pub x: f64,
    pub y: f64,
    pub rotation: f64,
}

#[tauri::command]
pub fn auto_place_components(
    spec: PcbSpec,
    request: AutoPlaceRequest,
) -> Result<PlacementResult, String> {
    match request.algorithm.as_str() {
        "grid"    => Ok(place_grid(&spec, request.margin)),
        "grouped" => Ok(place_grouped(&spec, request.margin)),
        "force"   => Ok(place_force(&spec, request.margin, request.iterations.unwrap_or(200))),
        other     => Err(format!("Unknown algorithm: {}", other)),
    }
}

/// Simple uniform grid placement — just fits all components in a grid.
fn place_grid(spec: &PcbSpec, margin: f64) -> PlacementResult {
    let n = spec.components.len();
    if n == 0 { return PlacementResult { placements: vec![] }; }

    let cols = (n as f64).sqrt().ceil() as usize;
    let usable_w = spec.board.width  - 2.0 * margin;
    let usable_h = spec.board.height - 2.0 * margin;
    let cell_w = usable_w / cols as f64;
    let rows = (n + cols - 1) / cols;
    let cell_h = usable_h / rows as f64;

    let placements = spec.components.iter().enumerate().map(|(i, c)| {
        let col = i % cols;
        let row = i / cols;
        CompPlacement {
            reference: c.reference.clone(),
            x: margin + cell_w * col as f64 + cell_w / 2.0,
            y: margin + cell_h * row as f64 + cell_h / 2.0,
            rotation: c.rotation,
        }
    }).collect();

    PlacementResult { placements }
}

/// Group-based placement — group by functional category, place groups in board zones.
fn place_grouped(spec: &PcbSpec, margin: f64) -> PlacementResult {
    let bw = spec.board.width  - 2.0 * margin;
    let bh = spec.board.height - 2.0 * margin;

    // Categories and their board zones
    // Zone: (x_fraction_start, y_fraction_start, x_fraction_end, y_fraction_end)
    let category_zones: &[(&str, (f64, f64, f64, f64))] = &[
        ("mcu",        (0.3, 0.2, 0.7, 0.8)),  // center
        ("power",      (0.0, 0.0, 0.3, 0.5)),  // top-left
        ("connector",  (0.7, 0.0, 1.0, 1.0)),  // right edge
        ("sensor",     (0.0, 0.5, 0.35, 1.0)), // bottom-left
        ("display",    (0.35, 0.0, 0.7, 0.3)), // top-center
        ("other",      (0.35, 0.7, 0.7, 1.0)), // bottom-center
    ];

    let categorize = |comp: &PcbComponent| -> &'static str {
        let fp = comp.footprint.to_lowercase();
        let val = comp.value.to_lowercase();
        let r = comp.reference.to_ascii_lowercase();
        if r.starts_with('u') && (fp.contains("esp32") || fp.contains("stm32") || fp.contains("arduino") || fp.contains("rpi") || fp.contains("xiao")) { return "mcu"; }
        if fp.contains("connector") || fp.contains("pinheader") || fp.contains("usb") || r.starts_with('j') || r.starts_with('p') { return "connector"; }
        if r.starts_with('u') && (fp.contains("vreg") || val.contains("ldo") || val.contains("buck") || val.contains("boost") || val.starts_with('l') || val.starts_with("ap") || val.starts_with("mp")) { return "power"; }
        if fp.contains("bme") || fp.contains("bmp") || fp.contains("mpu") || fp.contains("max30") || fp.contains("dht") || fp.contains("ssd1306") || fp.contains("oled") { return "sensor"; }
        if fp.contains("oled") || fp.contains("lcd") || fp.contains("display") { return "display"; }
        if r.starts_with('c') { return "power"; } // bulk caps near power
        "other"
    };

    // Assign categories and collect per-zone component lists
    let mut zone_comps: std::collections::HashMap<&str, Vec<&PcbComponent>> = std::collections::HashMap::new();
    for comp in &spec.components {
        zone_comps.entry(categorize(comp)).or_default().push(comp);
    }

    let mut placements: Vec<CompPlacement> = Vec::new();

    for (cat, zone) in category_zones {
        let comps = match zone_comps.get(cat) { Some(v) => v, None => continue };
        if comps.is_empty() { continue; }

        let zx0 = margin + zone.0 * bw;
        let zy0 = margin + zone.1 * bh;
        let zw  = (zone.2 - zone.0) * bw;
        let zh  = (zone.3 - zone.1) * bh;
        let n   = comps.len();
        let cols = ((n as f64).sqrt().ceil() as usize).max(1);
        let rows = (n + cols - 1) / cols;
        let cw = zw / cols as f64;
        let ch = zh / rows.max(1) as f64;

        for (i, comp) in comps.iter().enumerate() {
            let col = i % cols;
            let row = i / cols;
            placements.push(CompPlacement {
                reference: comp.reference.clone(),
                x: zx0 + cw * col as f64 + cw / 2.0,
                y: zy0 + ch * row as f64 + ch / 2.0,
                rotation: comp.rotation,
            });
        }
    }

    // Place any components not assigned
    let placed_refs: std::collections::HashSet<&str> =
        placements.iter().map(|p| p.reference.as_str()).collect();
    let unplaced: Vec<&PcbComponent> = spec.components.iter()
        .filter(|c| !placed_refs.contains(c.reference.as_str())).collect();
    for (i, comp) in unplaced.iter().enumerate() {
        placements.push(CompPlacement {
            reference: comp.reference.clone(),
            x: margin + 5.0 + i as f64 * 12.0,
            y: spec.board.height - margin - 10.0,
            rotation: comp.rotation,
        });
    }

    PlacementResult { placements }
}

/// Force-directed placement — spring repulsion model.
fn place_force(spec: &PcbSpec, margin: f64, iterations: u32) -> PlacementResult {
    if spec.components.is_empty() { return PlacementResult { placements: vec![] }; }

    // Start from current positions or grid if all at origin
    let all_same = spec.components.windows(2).all(|w| {
        (w[0].position.x - w[1].position.x).abs() < 0.1
            && (w[0].position.y - w[1].position.y).abs() < 0.1
    });
    let mut pos: Vec<(f64, f64)> = if all_same {
        let grid = place_grid(spec, margin);
        grid.placements.iter().map(|p| (p.x, p.y)).collect()
    } else {
        spec.components.iter().map(|c| (c.position.x, c.position.y)).collect()
    };

    // Build adjacency: component index → list of (other_index, weight)
    let n = spec.components.len();
    let mut adj: Vec<Vec<(usize, f64)>> = vec![vec![]; n];
    let ref_to_idx: std::collections::HashMap<&str, usize> = spec.components.iter()
        .enumerate().map(|(i, c)| (c.reference.as_str(), i)).collect();

    for net in &spec.nets {
        let comp_indices: Vec<usize> = net.pins.iter()
            .filter_map(|pin| pin.split('.').next())
            .filter_map(|r| ref_to_idx.get(r).copied())
            .collect();
        let weight = if net.class == "power" { 0.3 } else { 1.0 };
        for i in 0..comp_indices.len() {
            for j in (i + 1)..comp_indices.len() {
                let (a, b) = (comp_indices[i], comp_indices[j]);
                adj[a].push((b, weight));
                adj[b].push((a, weight));
            }
        }
    }

    let bw = spec.board.width  - 2.0 * margin;
    let bh = spec.board.height - 2.0 * margin;
    let min_sep = 8.0_f64; // mm between component centres

    let k_att = 0.05_f64;
    let k_rep = 200.0_f64;

    for iter in 0..iterations {
        let cooling = 1.0 - iter as f64 / iterations as f64;
        let max_move = 5.0 * cooling + 0.1;

        let mut forces: Vec<(f64, f64)> = vec![(0.0, 0.0); n];

        // Repulsion between all pairs
        for i in 0..n {
            for j in (i + 1)..n {
                let dx = pos[i].0 - pos[j].0;
                let dy = pos[i].1 - pos[j].1;
                let dist = dx.hypot(dy).max(0.1);
                if dist < min_sep * 3.0 {
                    let f = k_rep / (dist * dist);
                    let (fx, fy) = (f * dx / dist, f * dy / dist);
                    forces[i].0 += fx; forces[i].1 += fy;
                    forces[j].0 -= fx; forces[j].1 -= fy;
                }
            }
        }

        // Attraction along net edges
        for i in 0..n {
            for (j, weight) in adj[i].iter().copied() {
                if j <= i { continue; }
                let dx = pos[j].0 - pos[i].0;
                let dy = pos[j].1 - pos[i].1;
                let dist = dx.hypot(dy).max(0.1);
                let f = k_att * weight * (dist - min_sep).max(0.0);
                let (fx, fy) = (f * dx / dist, f * dy / dist);
                forces[i].0 += fx; forces[i].1 += fy;
                forces[j].0 -= fx; forces[j].1 -= fy;
            }
        }

        // Apply forces with clamped step
        for i in 0..n {
            let mag = forces[i].0.hypot(forces[i].1).max(0.001);
            let step = mag.min(max_move);
            pos[i].0 += forces[i].0 / mag * step;
            pos[i].1 += forces[i].1 / mag * step;
            // Clamp to board
            pos[i].0 = pos[i].0.clamp(margin, margin + bw);
            pos[i].1 = pos[i].1.clamp(margin, margin + bh);
        }
    }

    let placements = spec.components.iter().zip(pos.iter()).map(|(c, &(x, y))| {
        CompPlacement { reference: c.reference.clone(), x, y, rotation: c.rotation }
    }).collect();

    PlacementResult { placements }
}
