use serde::Serialize;
use std::collections::HashMap;

// ─── Types ───────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Clone)]
pub struct GeoBuilding {
    pub name: String,
    pub lat: f64,
    pub lon: f64,
    pub footprint: Vec<[f64; 2]>,
    pub height: Option<f64>,
    pub levels: Option<u32>,
    pub roof_shape: Option<String>,
    pub building_type: Option<String>,
    pub raw_tags: HashMap<String, String>,
}

// ─── Geocoding via Nominatim ─────────────────────────────────────────────────

async fn geocode(query: &str) -> Result<(f64, f64, String), String> {
    let client = reqwest::Client::new();
    let url = format!(
        "https://nominatim.openstreetmap.org/search?q={}&format=json&limit=1",
        urlencod(query)
    );

    let resp = client
        .get(&url)
        .header("User-Agent", "FlashForge/0.1 (3D printing desktop app)")
        .send()
        .await
        .map_err(|e| format!("Nominatim request failed: {}", e))?;

    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Nominatim parse error: {}", e))?;

    let mut results = body.as_array().ok_or("Nominatim returned non-array")?.clone();

    // If no results, retry with a simplified query (just the first part before commas)
    if results.is_empty() {
        let simple = query.split(',').next().unwrap_or(query).trim();
        if simple != query {
            let url2 = format!(
                "https://nominatim.openstreetmap.org/search?q={}&format=json&limit=1",
                urlencod(simple)
            );
            let resp2 = client
                .get(&url2)
                .header("User-Agent", "FlashForge/0.1 (3D printing desktop app)")
                .send()
                .await
                .map_err(|e| format!("Nominatim retry failed: {}", e))?;
            let body2: serde_json::Value = resp2
                .json()
                .await
                .map_err(|e| format!("Nominatim retry parse error: {}", e))?;
            results = body2.as_array().cloned().unwrap_or_default();
        }
    }

    if results.is_empty() {
        return Err(format!("No geocoding results for '{}'", query));
    }

    let first = &results[0];
    let lat = first
        .get("lat")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .ok_or("Missing lat in Nominatim response")?;
    let lon = first
        .get("lon")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .ok_or("Missing lon in Nominatim response")?;
    let display_name = first
        .get("display_name")
        .and_then(|v| v.as_str())
        .unwrap_or(query)
        .to_string();

    Ok((lat, lon, display_name))
}

fn urlencod(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            ' ' => "%20".to_string(),
            '"' => "%22".to_string(),
            '#' => "%23".to_string(),
            '&' => "%26".to_string(),
            '+' => "%2B".to_string(),
            _ if c.is_ascii_alphanumeric() || "-._~,".contains(c) => c.to_string(),
            _ => format!("%{:02X}", c as u8),
        })
        .collect()
}

// ─── Building Footprint via Overpass API ──────────────────────────────────────

async fn fetch_building_footprint(
    lat: f64,
    lon: f64,
    name: &str,
) -> Result<Option<OverpassBuilding>, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    // Strategy 1: Search for named building near coordinates
    let name_escaped = name
        .replace('\\', "\\\\")
        .replace('"', "\\\"");
    let query1 = format!(
        r#"[out:json][timeout:25];(way["name"~"{}",i]["building"](around:500,{},{});relation["name"~"{}",i]["building"](around:500,{},{}););out geom;"#,
        name_escaped, lat, lon, name_escaped, lat, lon
    );

    if let Some(building) = query_overpass(&client, &query1).await? {
        return Ok(Some(building));
    }

    // Strategy 2: Nearest building within 50m
    let query2 = format!(
        r#"[out:json][timeout:25];(way["building"](around:50,{},{}););out geom;"#,
        lat, lon
    );

    query_overpass(&client, &query2).await
}

struct OverpassBuilding {
    nodes: Vec<(f64, f64)>, // (lat, lon) pairs
    tags: HashMap<String, String>,
}

async fn query_overpass(
    client: &reqwest::Client,
    query: &str,
) -> Result<Option<OverpassBuilding>, String> {
    let resp = client
        .post("https://overpass-api.de/api/interpreter")
        .header("User-Agent", "FlashForge/0.1")
        .form(&[("data", query)])
        .send()
        .await
        .map_err(|e| format!("Overpass request failed: {}", e))?;

    // Check for non-JSON responses (server busy returns HTML)
    let status = resp.status();
    let text = resp.text().await
        .map_err(|e| format!("Overpass read error: {}", e))?;

    if !status.is_success() || text.trim_start().starts_with('<') {
        // Server returned HTML error — likely too busy
        return Err(format!("Overpass server busy (HTTP {}). Try again in a moment.", status));
    }

    let body: serde_json::Value = serde_json::from_str(&text)
        .map_err(|e| format!("Overpass JSON parse error: {}", e))?;

    let elements = match body.get("elements").and_then(|e| e.as_array()) {
        Some(arr) if !arr.is_empty() => arr,
        _ => return Ok(None),
    };

    // Find the element with the most geometry data
    let mut best: Option<OverpassBuilding> = None;
    let mut best_node_count = 0;

    for elem in elements {
        let mut nodes = Vec::new();

        // way elements have "geometry" array
        if let Some(geom) = elem.get("geometry").and_then(|g| g.as_array()) {
            for node in geom {
                if let (Some(lat), Some(lon)) = (
                    node.get("lat").and_then(|v| v.as_f64()),
                    node.get("lon").and_then(|v| v.as_f64()),
                ) {
                    nodes.push((lat, lon));
                }
            }
        }

        // relation members may have outer ways with geometry
        if nodes.is_empty() {
            if let Some(members) = elem.get("members").and_then(|m| m.as_array()) {
                for member in members {
                    if member.get("role").and_then(|r| r.as_str()) == Some("outer") {
                        if let Some(geom) = member.get("geometry").and_then(|g| g.as_array()) {
                            for node in geom {
                                if let (Some(lat), Some(lon)) = (
                                    node.get("lat").and_then(|v| v.as_f64()),
                                    node.get("lon").and_then(|v| v.as_f64()),
                                ) {
                                    nodes.push((lat, lon));
                                }
                            }
                        }
                    }
                }
            }
        }

        if nodes.len() > best_node_count {
            let mut tags = HashMap::new();
            if let Some(tag_obj) = elem.get("tags").and_then(|t| t.as_object()) {
                for (k, v) in tag_obj {
                    if let Some(s) = v.as_str() {
                        tags.insert(k.clone(), s.to_string());
                    }
                }
            }
            best_node_count = nodes.len();
            best = Some(OverpassBuilding { nodes, tags });
        }
    }

    Ok(best)
}

// ─── Coordinate Conversion ───────────────────────────────────────────────────

fn latlon_to_local_xy(
    nodes: &[(f64, f64)],
    center_lat: f64,
    center_lon: f64,
    scale: f64,
) -> Vec<[f64; 2]> {
    let lat_rad = center_lat.to_radians();
    let meters_per_deg_lon = 111320.0 * lat_rad.cos();
    let meters_per_deg_lat = 111320.0;

    nodes
        .iter()
        .map(|(lat, lon)| {
            let x = (lon - center_lon) * meters_per_deg_lon * scale;
            let y = (lat - center_lat) * meters_per_deg_lat * scale;
            [x, y]
        })
        .collect()
}

// ─── Main Entry Point ────────────────────────────────────────────────────────

#[tauri::command]
pub async fn fetch_building_geo(query: String, scale: Option<f64>) -> Result<GeoBuilding, String> {
    let scale = scale.unwrap_or(1.0); // 1.0 = 1mm per real-world meter (1:1000 scale)

    // Step 1: Geocode the query
    let (lat, lon, display_name) = geocode(&query).await?;

    // Step 2: Fetch building footprint from Overpass
    // Extract a short name for the Overpass search
    let short_name = query
        .split(',')
        .next()
        .unwrap_or(&query)
        .trim();

    let building_data = fetch_building_footprint(lat, lon, short_name).await?;

    match building_data {
        Some(building) => {
            // Convert footprint to local XY at scale
            let footprint = latlon_to_local_xy(&building.nodes, lat, lon, scale);

            // Extract height
            let height = building
                .tags
                .get("height")
                .and_then(|h| h.trim_end_matches('m').trim().parse::<f64>().ok())
                .map(|h| h * scale);

            let levels = building
                .tags
                .get("building:levels")
                .and_then(|l| l.parse::<u32>().ok());

            // If no explicit height, estimate from levels
            let height = height.or_else(|| levels.map(|l| l as f64 * 3.5 * scale));

            let roof_shape = building.tags.get("roof:shape").cloned();
            let building_type = building
                .tags
                .get("building")
                .cloned()
                .or_else(|| building.tags.get("building:use").cloned());

            Ok(GeoBuilding {
                name: building
                    .tags
                    .get("name")
                    .cloned()
                    .unwrap_or(display_name),
                lat,
                lon,
                footprint,
                height,
                levels,
                roof_shape,
                building_type,
                raw_tags: building.tags,
            })
        }
        None => {
            // No OSM building data found — return empty footprint
            // The CAD generator will fall back to Claude's knowledge
            Ok(GeoBuilding {
                name: display_name,
                lat,
                lon,
                footprint: Vec::new(),
                height: None,
                levels: None,
                roof_shape: None,
                building_type: None,
                raw_tags: HashMap::new(),
            })
        }
    }
}
