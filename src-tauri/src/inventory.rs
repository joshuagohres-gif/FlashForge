use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

// ── Data model ────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InventoryItem {
    pub id: String,
    pub name: String,
    pub category: String,
    pub mpn: String,          // Manufacturer Part Number
    pub package: String,      // e.g. "0402", "SOT-23", "DIP-8"
    pub quantity: u32,
    pub low_stock_threshold: u32,
    pub notes: String,
    pub added_at: u64,        // Unix ms
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct InventorySettings {
    /// When true, AI design tools are asked to only use components from inventory
    pub use_inventory_only: bool,
    /// Prompt string injected into AI system prompts when use_inventory_only is true
    pub inventory_note: String,
}

// ── Storage paths ─────────────────────────────────────────────────────────────

fn inventory_dir() -> Result<PathBuf, String> {
    // Use $HOME/.config/flash-forge (XDG-compatible, no extra crate needed)
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map_err(|_| "Cannot determine home directory")?;
    let dir = PathBuf::from(home).join(".config").join("flash-forge");
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create config dir: {}", e))?;
    Ok(dir)
}

fn inventory_path() -> Result<PathBuf, String> {
    Ok(inventory_dir()?.join("inventory.json"))
}

fn settings_path() -> Result<PathBuf, String> {
    Ok(inventory_dir()?.join("inventory-settings.json"))
}

// ── Commands ──────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn load_inventory() -> Result<Vec<InventoryItem>, String> {
    let path = inventory_path()?;
    if !path.exists() {
        return Ok(vec![]);
    }
    let data = fs::read_to_string(&path).map_err(|e| format!("Read error: {}", e))?;
    serde_json::from_str(&data).map_err(|e| format!("Parse error: {}", e))
}

#[tauri::command]
pub fn save_inventory(items: Vec<InventoryItem>) -> Result<(), String> {
    let path = inventory_path()?;
    let data = serde_json::to_string_pretty(&items).map_err(|e| format!("Serialize error: {}", e))?;
    fs::write(&path, data).map_err(|e| format!("Write error: {}", e))
}

#[tauri::command]
pub fn load_inventory_settings() -> Result<InventorySettings, String> {
    let path = settings_path()?;
    if !path.exists() {
        return Ok(InventorySettings::default());
    }
    let data = fs::read_to_string(&path).map_err(|e| format!("Read error: {}", e))?;
    serde_json::from_str(&data).map_err(|e| format!("Parse error: {}", e))
}

#[tauri::command]
pub fn save_inventory_settings(settings: InventorySettings) -> Result<(), String> {
    let path = settings_path()?;
    let data = serde_json::to_string_pretty(&settings).map_err(|e| format!("Serialize error: {}", e))?;
    fs::write(&path, data).map_err(|e| format!("Write error: {}", e))
}
