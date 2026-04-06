use serde::Deserialize;
use std::collections::HashMap;
use std::f64::consts::PI;
use std::io::Write;
use tauri::Emitter;

// ─── Configuration ───────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct BuiltinSliceConfig {
    pub input_file: String,
    pub output_file: String,
    pub layer_height: Option<f64>,
    pub first_layer_height: Option<f64>,
    pub nozzle_diameter: Option<f64>,
    pub wall_count: Option<u8>,
    pub infill_percent: Option<u8>,
    pub infill_pattern: Option<String>,
    pub nozzle_temp: Option<u16>,
    pub bed_temp: Option<u16>,
    pub print_speed: Option<f64>,
    pub travel_speed: Option<f64>,
    pub first_layer_speed: Option<f64>,
    pub filament_diameter: Option<f64>,
    pub retraction_distance: Option<f64>,
    pub retraction_speed: Option<f64>,
    pub top_layers: Option<u8>,
    pub bottom_layers: Option<u8>,
    pub fan_speed: Option<u8>,
    pub support: Option<bool>,
    pub adhesion_type: Option<String>,
    pub brim_width: Option<f64>,
}

// ─── Geometry Types ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Copy)]
struct Vec3 {
    x: f64,
    y: f64,
    z: f64,
}

#[derive(Debug, Clone)]
struct Triangle {
    v0: Vec3,
    v1: Vec3,
    v2: Vec3,
}

type Point2 = [f64; 2];
type Contour = Vec<Point2>;

// ─── STL Parsing ─────────────────────────────────────────────────────────────

fn parse_binary_stl(data: &[u8]) -> Result<(Vec<Triangle>, Vec3, Vec3), String> {
    if data.len() < 84 {
        return Err("STL file too small".into());
    }

    let num_triangles = u32::from_le_bytes([data[80], data[81], data[82], data[83]]) as usize;
    let expected_size = 84 + num_triangles * 50;
    if data.len() < expected_size {
        return Err(format!(
            "STL truncated: expected {} bytes, got {}",
            expected_size,
            data.len()
        ));
    }

    let mut triangles = Vec::with_capacity(num_triangles);
    let mut min = Vec3 {
        x: f64::MAX,
        y: f64::MAX,
        z: f64::MAX,
    };
    let mut max = Vec3 {
        x: f64::MIN,
        y: f64::MIN,
        z: f64::MIN,
    };

    for i in 0..num_triangles {
        let base = 84 + i * 50;
        // Skip 12 bytes of normal, read 3 vertices (each 12 bytes: 3x f32)
        let v0 = read_vertex(data, base + 12);
        let v1 = read_vertex(data, base + 24);
        let v2 = read_vertex(data, base + 36);

        for v in &[v0, v1, v2] {
            min.x = min.x.min(v.x);
            min.y = min.y.min(v.y);
            min.z = min.z.min(v.z);
            max.x = max.x.max(v.x);
            max.y = max.y.max(v.y);
            max.z = max.z.max(v.z);
        }

        triangles.push(Triangle { v0, v1, v2 });
    }

    Ok((triangles, min, max))
}

fn read_vertex(data: &[u8], offset: usize) -> Vec3 {
    Vec3 {
        x: f32::from_le_bytes([
            data[offset],
            data[offset + 1],
            data[offset + 2],
            data[offset + 3],
        ]) as f64,
        y: f32::from_le_bytes([
            data[offset + 4],
            data[offset + 5],
            data[offset + 6],
            data[offset + 7],
        ]) as f64,
        z: f32::from_le_bytes([
            data[offset + 8],
            data[offset + 9],
            data[offset + 10],
            data[offset + 11],
        ]) as f64,
    }
}

// ─── Z-Plane Slicing ─────────────────────────────────────────────────────────

/// Intersect a triangle with a horizontal plane at height z.
/// Returns Some((p1, p2)) if the triangle crosses the plane.
fn intersect_triangle_z(tri: &Triangle, z: f64) -> Option<(Point2, Point2)> {
    let verts = [tri.v0, tri.v1, tri.v2];
    let mut above = Vec::new();
    let mut below = Vec::new();
    let mut on_plane = Vec::new();

    for (i, v) in verts.iter().enumerate() {
        let dz = v.z - z;
        if dz.abs() < 1e-9 {
            on_plane.push(i);
        } else if dz > 0.0 {
            above.push(i);
        } else {
            below.push(i);
        }
    }

    // Edge case: two vertices on the plane — that edge is the intersection
    if on_plane.len() == 2 {
        let a = &verts[on_plane[0]];
        let b = &verts[on_plane[1]];
        return Some(([a.x, a.y], [b.x, b.y]));
    }

    // Need at least one above and one below (or on-plane + split)
    if on_plane.len() == 1 {
        // One vertex on plane, need the other two to be on opposite sides
        let on_v = &verts[on_plane[0]];
        let others: Vec<usize> = (0..3).filter(|i| *i != on_plane[0]).collect();
        let a = &verts[others[0]];
        let b = &verts[others[1]];
        if (a.z - z).signum() != (b.z - z).signum() {
            let t = (z - a.z) / (b.z - a.z);
            let ix = a.x + t * (b.x - a.x);
            let iy = a.y + t * (b.y - a.y);
            return Some(([on_v.x, on_v.y], [ix, iy]));
        }
        return None;
    }

    if above.is_empty() || below.is_empty() {
        return None;
    }

    // Standard case: find two intersection points on edges crossing z
    let mut pts = Vec::new();
    let edges = [(0, 1), (1, 2), (2, 0)];
    for &(i, j) in &edges {
        let a = &verts[i];
        let b = &verts[j];
        if (a.z - z).signum() != (b.z - z).signum() {
            let t = (z - a.z) / (b.z - a.z);
            let ix = a.x + t * (b.x - a.x);
            let iy = a.y + t * (b.y - a.y);
            pts.push([ix, iy]);
        }
    }

    if pts.len() >= 2 {
        Some((pts[0], pts[1]))
    } else {
        None
    }
}

/// Slice all triangles at height z, build closed contour polygons.
fn slice_at_z(triangles: &[Triangle], z: f64) -> Vec<Contour> {
    // Collect all line segments
    let mut segments: Vec<(Point2, Point2)> = Vec::new();
    for tri in triangles {
        if let Some(seg) = intersect_triangle_z(tri, z) {
            // Skip degenerate segments
            let dx = seg.0[0] - seg.1[0];
            let dy = seg.0[1] - seg.1[1];
            if dx * dx + dy * dy > 1e-12 {
                segments.push(seg);
            }
        }
    }

    if segments.is_empty() {
        return Vec::new();
    }

    // Build contours by chaining segments via endpoint matching
    chain_segments_into_contours(segments)
}

/// Hash a 2D point to a grid key for fast endpoint lookup (0.001mm tolerance).
fn point_key(p: &Point2) -> (i64, i64) {
    ((p[0] * 1000.0).round() as i64, (p[1] * 1000.0).round() as i64)
}

/// Chain line segments into closed contour polygons.
fn chain_segments_into_contours(segments: Vec<(Point2, Point2)>) -> Vec<Contour> {
    let mut adj: HashMap<(i64, i64), Vec<(usize, bool)>> = HashMap::new();
    for (i, seg) in segments.iter().enumerate() {
        let k0 = point_key(&seg.0);
        let k1 = point_key(&seg.1);
        adj.entry(k0).or_default().push((i, false)); // false = start
        adj.entry(k1).or_default().push((i, true)); // true = end
    }

    let mut used = vec![false; segments.len()];
    let mut contours = Vec::new();

    for start_idx in 0..segments.len() {
        if used[start_idx] {
            continue;
        }

        used[start_idx] = true;
        let mut contour = vec![segments[start_idx].0, segments[start_idx].1];
        let start_key = point_key(&contour[0]);

        // Walk forward from the last point
        loop {
            let last = contour.last().unwrap();
            let key = point_key(last);

            // Check if we've closed the loop
            if contour.len() > 2 && key == start_key {
                break;
            }

            // Find an unused segment connected to this point
            let mut found = false;
            if let Some(neighbors) = adj.get(&key) {
                for &(seg_idx, is_end) in neighbors {
                    if used[seg_idx] {
                        continue;
                    }
                    used[seg_idx] = true;
                    let next_pt = if is_end {
                        segments[seg_idx].0
                    } else {
                        segments[seg_idx].1
                    };
                    contour.push(next_pt);
                    found = true;
                    break;
                }
            }

            if !found {
                break;
            }
        }

        if contour.len() >= 3 {
            contours.push(contour);
        }
    }

    contours
}

// ─── Contour Classification ──────────────────────────────────────────────────

/// Signed area of a polygon. Positive = CCW (outer), negative = CW (hole).
fn signed_area(contour: &Contour) -> f64 {
    let n = contour.len();
    let mut area = 0.0;
    for i in 0..n {
        let j = (i + 1) % n;
        area += contour[i][0] * contour[j][1];
        area -= contour[j][0] * contour[i][1];
    }
    area / 2.0
}

fn is_outer_contour(contour: &Contour) -> bool {
    signed_area(contour) > 0.0
}

// ─── Polygon Offset (Simplified) ─────────────────────────────────────────────

/// Offset a polygon inward by `distance`. Positive distance = shrink.
/// Returns None if the offset collapses the polygon.
fn offset_polygon(contour: &Contour, distance: f64) -> Option<Contour> {
    let n = contour.len();
    if n < 3 {
        return None;
    }

    // Ensure the contour is CCW for inward offset
    let area = signed_area(contour);
    let pts: Vec<Point2> = if area < 0.0 {
        contour.iter().rev().cloned().collect()
    } else {
        contour.clone()
    };

    let n = pts.len();
    let mut offset_pts = Vec::with_capacity(n);

    for i in 0..n {
        let prev = if i == 0 { n - 1 } else { i - 1 };
        let next = (i + 1) % n;

        // Edge normals (pointing inward for CCW polygon)
        let e1x = pts[i][0] - pts[prev][0];
        let e1y = pts[i][1] - pts[prev][1];
        let l1 = (e1x * e1x + e1y * e1y).sqrt();
        if l1 < 1e-12 {
            continue;
        }
        let n1x = -e1y / l1;
        let n1y = e1x / l1;

        let e2x = pts[next][0] - pts[i][0];
        let e2y = pts[next][1] - pts[i][1];
        let l2 = (e2x * e2x + e2y * e2y).sqrt();
        if l2 < 1e-12 {
            continue;
        }
        let n2x = -e2y / l2;
        let n2y = e2x / l2;

        // Average normal at vertex
        let nx = n1x + n2x;
        let ny = n1y + n2y;
        let nl = (nx * nx + ny * ny).sqrt();
        if nl < 1e-12 {
            continue;
        }

        // Scale factor to maintain correct offset distance
        let dot = n1x * nx / nl + n1y * ny / nl;
        let scale = if dot.abs() > 0.1 {
            distance / dot
        } else {
            distance // Clamp at sharp corners
        };

        offset_pts.push([pts[i][0] + nx / nl * scale, pts[i][1] + ny / nl * scale]);
    }

    if offset_pts.len() < 3 {
        return None;
    }

    // Check if the offset polygon is still valid (positive area)
    let offset_area = signed_area(&offset_pts);
    if offset_area.abs() < 1.0 {
        return None; // Collapsed
    }

    // Restore original winding
    if area < 0.0 {
        offset_pts.reverse();
    }

    Some(offset_pts)
}

// ─── Infill Generation ───────────────────────────────────────────────────────

/// Generate infill lines inside a boundary polygon.
/// Returns pairs of (start, end) points for the infill pattern.
fn generate_infill(
    boundary: &Contour,
    spacing: f64,
    angle_deg: f64,
) -> Vec<(Point2, Point2)> {
    if boundary.len() < 3 || spacing < 0.01 {
        return Vec::new();
    }

    let angle = angle_deg.to_radians();
    let cos_a = angle.cos();
    let sin_a = angle.sin();

    // Compute bounding box of rotated polygon
    let mut min_u = f64::MAX;
    let mut max_u = f64::MIN;
    let rotated: Vec<[f64; 2]> = boundary
        .iter()
        .map(|p| {
            let u = p[0] * cos_a + p[1] * sin_a;
            let v = -p[0] * sin_a + p[1] * cos_a;
            min_u = min_u.min(u);
            max_u = max_u.max(u);
            [u, v]
        })
        .collect();

    let mut lines = Vec::new();
    let mut u = min_u + spacing / 2.0;

    while u < max_u {
        // Find intersections of the line u=const with all edges
        let mut intersections = Vec::new();
        let n = rotated.len();
        for i in 0..n {
            let j = (i + 1) % n;
            let u0 = rotated[i][0];
            let u1 = rotated[j][0];
            if (u0 - u) * (u1 - u) < 0.0 {
                let t = (u - u0) / (u1 - u0);
                let v = rotated[i][1] + t * (rotated[j][1] - rotated[i][1]);
                intersections.push(v);
            }
        }

        intersections.sort_by(|a, b| a.partial_cmp(b).unwrap());

        // Pair up intersections
        let mut k = 0;
        while k + 1 < intersections.len() {
            let v_start = intersections[k];
            let v_end = intersections[k + 1];

            // Rotate back to XY
            let x0 = u * cos_a - v_start * sin_a;
            let y0 = u * sin_a + v_start * cos_a;
            let x1 = u * cos_a - v_end * sin_a;
            let y1 = u * sin_a + v_end * cos_a;

            lines.push(([x0, y0], [x1, y1]));
            k += 2;
        }

        u += spacing;
    }

    lines
}

// ─── G-code Generation ───────────────────────────────────────────────────────

struct GcodeState {
    x: f64,
    y: f64,
    z: f64,
    e: f64,
    retracted: bool,
    nozzle_diameter: f64,
    layer_height: f64,
    filament_diameter: f64,
    retraction_distance: f64,
    retraction_speed: f64,
    print_speed: f64,
    travel_speed: f64,
}

impl GcodeState {
    /// Calculate extrusion for a given move length.
    fn extrude_for(&self, length: f64) -> f64 {
        let cross_section = self.layer_height * self.nozzle_diameter;
        let filament_area = PI * (self.filament_diameter / 2.0) * (self.filament_diameter / 2.0);
        length * cross_section / filament_area
    }

    fn distance_to(&self, x: f64, y: f64) -> f64 {
        let dx = x - self.x;
        let dy = y - self.y;
        (dx * dx + dy * dy).sqrt()
    }

    fn travel_to(&mut self, buf: &mut Vec<u8>, x: f64, y: f64) {
        let dist = self.distance_to(x, y);
        if dist < 0.01 {
            return;
        }

        // Retract for long travels
        if dist > 1.5 && !self.retracted {
            self.e -= self.retraction_distance;
            let _ = writeln!(
                buf,
                "G1 E{:.5} F{}",
                self.e,
                (self.retraction_speed * 60.0) as u32
            );
            self.retracted = true;
        }

        let _ = writeln!(
            buf,
            "G0 X{:.3} Y{:.3} F{}",
            x,
            y,
            (self.travel_speed * 60.0) as u32
        );
        self.x = x;
        self.y = y;
    }

    fn extrude_to(&mut self, buf: &mut Vec<u8>, x: f64, y: f64, speed: f64) {
        // Unretract if needed
        if self.retracted {
            self.e += self.retraction_distance;
            let _ = writeln!(
                buf,
                "G1 E{:.5} F{}",
                self.e,
                (self.retraction_speed * 60.0) as u32
            );
            self.retracted = false;
        }

        let dist = self.distance_to(x, y);
        self.e += self.extrude_for(dist);
        let _ = writeln!(
            buf,
            "G1 X{:.3} Y{:.3} E{:.5} F{}",
            x,
            y,
            self.e,
            (speed * 60.0) as u32
        );
        self.x = x;
        self.y = y;
    }

    fn move_z(&mut self, buf: &mut Vec<u8>, z: f64) {
        if (z - self.z).abs() > 0.001 {
            let _ = writeln!(buf, "G0 Z{:.3} F600", z);
            self.z = z;
        }
    }
}

// ─── Main Slicer Entry Point ─────────────────────────────────────────────────

#[tauri::command]
pub async fn builtin_slice_model(
    app: tauri::AppHandle,
    config: BuiltinSliceConfig,
) -> Result<crate::printing::SliceResult, String> {
    let data =
        std::fs::read(&config.input_file).map_err(|e| format!("Failed to read STL: {}", e))?;

    let (triangles, _bb_min, _bb_max) = parse_binary_stl(&data)?;

    // Resolve parameters with defaults
    let layer_height = config.layer_height.unwrap_or(0.2);
    let first_layer_height = config.first_layer_height.unwrap_or(0.3);
    let nozzle_diameter = config.nozzle_diameter.unwrap_or(0.4);
    let wall_count = config.wall_count.unwrap_or(3) as usize;
    let infill_percent = config.infill_percent.unwrap_or(20) as f64;
    let infill_pattern = config.infill_pattern.as_deref().unwrap_or("lines");
    let nozzle_temp = config.nozzle_temp.unwrap_or(210);
    let bed_temp = config.bed_temp.unwrap_or(60);
    let print_speed = config.print_speed.unwrap_or(60.0);
    let travel_speed = config.travel_speed.unwrap_or(150.0);
    let first_layer_speed = config.first_layer_speed.unwrap_or(20.0);
    let filament_diameter = config.filament_diameter.unwrap_or(1.75);
    let retraction_distance = config.retraction_distance.unwrap_or(1.0);
    let retraction_speed = config.retraction_speed.unwrap_or(45.0);
    let top_layers = config.top_layers.unwrap_or(4) as usize;
    let bottom_layers = config.bottom_layers.unwrap_or(4) as usize;
    let fan_speed = config.fan_speed.unwrap_or(100);
    let adhesion_type = config.adhesion_type.as_deref().unwrap_or("skirt");
    let brim_width = config.brim_width.unwrap_or(8.0);

    // Compute the Z values for each layer
    let z_min = triangles
        .iter()
        .flat_map(|t| [t.v0.z, t.v1.z, t.v2.z])
        .fold(f64::MAX, f64::min);
    let z_max = triangles
        .iter()
        .flat_map(|t| [t.v0.z, t.v1.z, t.v2.z])
        .fold(f64::MIN, f64::max);

    let mut z_levels = Vec::new();
    let mut z = z_min + first_layer_height;
    z_levels.push(z);
    z += layer_height;
    while z <= z_max {
        z_levels.push(z);
        z += layer_height;
    }

    let total_layers = z_levels.len();
    if total_layers == 0 {
        return Err("Model has zero height".into());
    }

    // ── Generate G-code ──

    let mut gcode = Vec::<u8>::new();

    // Header
    let _ = writeln!(gcode, "; Generated by FlashForge Built-in Slicer");
    let _ = writeln!(gcode, "; Layers: {}", total_layers);
    let _ = writeln!(gcode, "; Layer height: {}mm", layer_height);
    let _ = writeln!(gcode, "; Infill: {}%", infill_percent);
    let _ = writeln!(gcode, "; Walls: {}", wall_count);
    let _ = writeln!(gcode, ";TIME:{}", estimate_time(total_layers, print_speed));
    let _ = writeln!(gcode, ";LAYER_COUNT:{}", total_layers);
    let _ = writeln!(gcode);

    // Start G-code
    let _ = writeln!(gcode, "G28 ; Home all axes");
    let _ = writeln!(gcode, "M104 S{} ; Set nozzle temp", nozzle_temp);
    let _ = writeln!(gcode, "M140 S{} ; Set bed temp", bed_temp);
    let _ = writeln!(gcode, "M109 S{} ; Wait for nozzle temp", nozzle_temp);
    let _ = writeln!(gcode, "M190 S{} ; Wait for bed temp", bed_temp);
    let _ = writeln!(gcode, "M82 ; Absolute extrusion");
    let _ = writeln!(gcode, "G92 E0 ; Reset extruder");
    let _ = writeln!(gcode, "G90 ; Absolute positioning");
    let _ = writeln!(gcode);

    // Prime line
    let _ = writeln!(gcode, "; Prime line");
    let _ = writeln!(gcode, "G0 Z0.3 F600");
    let _ = writeln!(gcode, "G0 X5 Y5 F3000");
    let _ = writeln!(gcode, "G1 X5 Y80 E10 F1000");
    let _ = writeln!(gcode, "G1 X5.4 Y80 E10.1 F1000");
    let _ = writeln!(gcode, "G1 X5.4 Y5 E20 F1000");
    let _ = writeln!(gcode, "G92 E0");
    let _ = writeln!(gcode);

    // Fan
    if fan_speed > 0 {
        let _ = writeln!(
            gcode,
            "M106 S{} ; Fan {}%",
            (fan_speed as f64 * 2.55) as u8,
            fan_speed
        );
    }

    let mut state = GcodeState {
        x: 5.4,
        y: 5.0,
        z: 0.3,
        e: 0.0,
        retracted: false,
        nozzle_diameter,
        layer_height,
        filament_diameter,
        retraction_distance,
        retraction_speed,
        print_speed,
        travel_speed,
    };

    // ── Slice each layer ──

    for (layer_idx, &z_val) in z_levels.iter().enumerate() {
        let is_first = layer_idx == 0;
        let is_bottom = layer_idx < bottom_layers;
        let is_top = layer_idx >= total_layers.saturating_sub(top_layers);
        let current_lh = if is_first {
            first_layer_height
        } else {
            layer_height
        };
        let speed = if is_first {
            first_layer_speed
        } else {
            print_speed
        };

        state.layer_height = current_lh;

        let _ = writeln!(gcode, ";LAYER:{}", layer_idx);
        state.move_z(&mut gcode, z_val);

        // Emit progress
        let _ = app.emit(
            "print:builtin-slice-progress",
            serde_json::json!({
                "layer": layer_idx,
                "total_layers": total_layers,
                "percent": ((layer_idx + 1) as f64 / total_layers as f64 * 100.0) as u8,
            }),
        );

        // Get contours at this Z level
        let contours = slice_at_z(&triangles, z_val);

        // Separate outer and hole contours
        let outer_contours: Vec<&Contour> =
            contours.iter().filter(|c| is_outer_contour(c)).collect();

        // Generate brim on first layer
        if is_first && adhesion_type == "brim" {
            let brim_rings = (brim_width / nozzle_diameter).ceil() as usize;
            for contour in &outer_contours {
                for ring in 1..=brim_rings {
                    let offset = -(ring as f64) * nozzle_diameter;
                    if let Some(brim_contour) = offset_polygon(contour, offset) {
                        print_contour(&mut gcode, &mut state, &brim_contour, speed);
                    }
                }
            }
        }

        // Generate skirt on first layer
        if is_first && adhesion_type == "skirt" {
            for contour in &outer_contours {
                if let Some(skirt) = offset_polygon(contour, -5.0) {
                    print_contour(&mut gcode, &mut state, &skirt, speed);
                }
            }
        }

        // Generate walls (perimeters)
        for contour in &contours {
            let is_outer = signed_area(contour) > 0.0;
            let offset_dir = if is_outer { 1.0 } else { -1.0 };

            for wall_idx in 0..wall_count {
                let offset = offset_dir * (nozzle_diameter / 2.0 + wall_idx as f64 * nozzle_diameter);
                if let Some(wall_contour) = offset_polygon(contour, offset) {
                    let wall_speed = if wall_idx == 0 {
                        speed * 0.75 // Outer wall slower
                    } else {
                        speed
                    };
                    print_contour(&mut gcode, &mut state, &wall_contour, wall_speed);
                }
            }
        }

        // Generate infill
        let infill_pct = if is_bottom || is_top {
            100.0
        } else {
            infill_percent
        };

        if infill_pct > 0.0 {
            let infill_spacing = if infill_pct >= 100.0 {
                nozzle_diameter
            } else {
                nozzle_diameter / (infill_pct / 100.0)
            };

            // Infill region = innermost wall offset
            let infill_offset = (wall_count as f64 + 0.5) * nozzle_diameter;

            for contour in &outer_contours {
                if let Some(infill_boundary) = offset_polygon(contour, infill_offset) {
                    let angle = match infill_pattern {
                        "grid" => {
                            // Grid: both 45 and -45 on same layer
                            let lines_a = generate_infill(&infill_boundary, infill_spacing, 45.0);
                            let lines_b = generate_infill(&infill_boundary, infill_spacing, -45.0);
                            print_infill_lines(&mut gcode, &mut state, &lines_a, speed);
                            print_infill_lines(&mut gcode, &mut state, &lines_b, speed);
                            continue; // Skip the single-angle path below
                        }
                        _ => {
                            // Lines: alternate 45/-45 per layer
                            if layer_idx % 2 == 0 {
                                45.0
                            } else {
                                -45.0
                            }
                        }
                    };

                    let lines = generate_infill(&infill_boundary, infill_spacing, angle);
                    print_infill_lines(&mut gcode, &mut state, &lines, speed);
                }
            }
        }
    }

    // End G-code
    let _ = writeln!(gcode);
    let _ = writeln!(gcode, "; End G-code");
    let _ = writeln!(gcode, "G91 ; Relative positioning");
    let _ = writeln!(gcode, "G1 E-2 F1800 ; Retract");
    let _ = writeln!(gcode, "G1 Z5 F600 ; Raise Z");
    let _ = writeln!(gcode, "G90 ; Absolute positioning");
    let _ = writeln!(gcode, "G0 X0 Y200 F3000 ; Move to front");
    let _ = writeln!(gcode, "M104 S0 ; Nozzle off");
    let _ = writeln!(gcode, "M140 S0 ; Bed off");
    let _ = writeln!(gcode, "M106 S0 ; Fan off");
    let _ = writeln!(gcode, "M84 ; Motors off");

    // Write output
    std::fs::write(&config.output_file, &gcode)
        .map_err(|e| format!("Failed to write G-code: {}", e))?;

    Ok(crate::printing::SliceResult {
        success: true,
        output_path: config.output_file.clone(),
        gcode_path: Some(config.output_file),
        log: format!(
            "Built-in slicer: {} layers, {}mm layer height",
            total_layers, layer_height
        ),
        error: None,
    })
}

// ─── Print Helpers ───────────────────────────────────────────────────────────

fn print_contour(buf: &mut Vec<u8>, state: &mut GcodeState, contour: &Contour, speed: f64) {
    if contour.is_empty() {
        return;
    }
    state.travel_to(buf, contour[0][0], contour[0][1]);
    for pt in contour.iter().skip(1) {
        state.extrude_to(buf, pt[0], pt[1], speed);
    }
    // Close the contour
    state.extrude_to(buf, contour[0][0], contour[0][1], speed);
}

fn print_infill_lines(
    buf: &mut Vec<u8>,
    state: &mut GcodeState,
    lines: &[(Point2, Point2)],
    speed: f64,
) {
    // Sort lines to minimize travel moves (nearest-neighbor)
    let mut remaining: Vec<bool> = vec![true; lines.len()];
    let mut cx = state.x;
    let mut cy = state.y;

    for _ in 0..lines.len() {
        let mut best_idx = None;
        let mut best_dist = f64::MAX;

        for (i, &available) in remaining.iter().enumerate() {
            if !available {
                continue;
            }
            let d1 = (lines[i].0[0] - cx).powi(2) + (lines[i].0[1] - cy).powi(2);
            let d2 = (lines[i].1[0] - cx).powi(2) + (lines[i].1[1] - cy).powi(2);
            let d = d1.min(d2);
            if d < best_dist {
                best_dist = d;
                best_idx = Some((i, d2 < d1));
            }
        }

        if let Some((idx, reversed)) = best_idx {
            remaining[idx] = false;
            let (start, end) = if reversed {
                (lines[idx].1, lines[idx].0)
            } else {
                (lines[idx].0, lines[idx].1)
            };
            state.travel_to(buf, start[0], start[1]);
            state.extrude_to(buf, end[0], end[1], speed);
            cx = end[0];
            cy = end[1];
        }
    }
}

fn estimate_time(total_layers: usize, print_speed: f64) -> u64 {
    // Rough estimate: ~10 seconds per layer at moderate speed
    let seconds_per_layer = 600.0 / print_speed.max(1.0) * 10.0;
    (total_layers as f64 * seconds_per_layer) as u64
}
