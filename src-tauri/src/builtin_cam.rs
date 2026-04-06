use serde::Deserialize;
use std::io::Write;
use tauri::Emitter;

// ─── Configuration ───────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct BuiltinCamConfig {
    pub input_file: String,
    pub output_file: String,
    pub operation: Option<String>,
    pub tool_diameter: Option<f64>,
    pub feed_rate: Option<f64>,
    pub plunge_rate: Option<f64>,
    pub spindle_speed: Option<u32>,
    pub depth_per_pass: Option<f64>,
    pub stepover_percent: Option<f64>,
    pub z_safe: Option<f64>,
    pub stock_top: Option<f64>,
    pub cut_depth: Option<f64>,
    pub climb_milling: Option<bool>,
}

type Point2 = [f64; 2];
type Contour = Vec<Point2>;

// ─── Reuse STL parsing from builtin_slicer ───────────────────────────────────

#[derive(Debug, Clone, Copy)]
struct Vec3 { x: f64, y: f64, z: f64 }

#[derive(Debug)]
struct Triangle { v0: Vec3, v1: Vec3, v2: Vec3 }

fn read_vertex(data: &[u8], offset: usize) -> Vec3 {
    Vec3 {
        x: f32::from_le_bytes([data[offset], data[offset+1], data[offset+2], data[offset+3]]) as f64,
        y: f32::from_le_bytes([data[offset+4], data[offset+5], data[offset+6], data[offset+7]]) as f64,
        z: f32::from_le_bytes([data[offset+8], data[offset+9], data[offset+10], data[offset+11]]) as f64,
    }
}

fn parse_binary_stl(data: &[u8]) -> Result<(Vec<Triangle>, Vec3, Vec3), String> {
    if data.len() < 84 { return Err("STL file too small".into()); }
    let num_triangles = u32::from_le_bytes([data[80], data[81], data[82], data[83]]) as usize;
    if data.len() < 84 + num_triangles * 50 {
        return Err("STL truncated".into());
    }

    let mut triangles = Vec::with_capacity(num_triangles);
    let mut min = Vec3 { x: f64::MAX, y: f64::MAX, z: f64::MAX };
    let mut max = Vec3 { x: f64::MIN, y: f64::MIN, z: f64::MIN };

    for i in 0..num_triangles {
        let base = 84 + i * 50;
        let v0 = read_vertex(data, base + 12);
        let v1 = read_vertex(data, base + 24);
        let v2 = read_vertex(data, base + 36);
        for v in &[v0, v1, v2] {
            min.x = min.x.min(v.x); min.y = min.y.min(v.y); min.z = min.z.min(v.z);
            max.x = max.x.max(v.x); max.y = max.y.max(v.y); max.z = max.z.max(v.z);
        }
        triangles.push(Triangle { v0, v1, v2 });
    }
    Ok((triangles, min, max))
}

// ─── Z-plane intersection (same algorithm as slicer) ─────────────────────────

fn intersect_triangle_z(tri: &Triangle, z: f64) -> Option<(Point2, Point2)> {
    let verts = [tri.v0, tri.v1, tri.v2];
    let mut above = Vec::new();
    let mut below = Vec::new();
    let mut on_plane = Vec::new();

    for (i, v) in verts.iter().enumerate() {
        let dz = v.z - z;
        if dz.abs() < 1e-9 { on_plane.push(i); }
        else if dz > 0.0 { above.push(i); }
        else { below.push(i); }
    }

    if on_plane.len() == 2 {
        let a = &verts[on_plane[0]]; let b = &verts[on_plane[1]];
        return Some(([a.x, a.y], [b.x, b.y]));
    }

    if on_plane.len() == 1 {
        let on_v = &verts[on_plane[0]];
        let others: Vec<usize> = (0..3).filter(|i| *i != on_plane[0]).collect();
        let a = &verts[others[0]]; let b = &verts[others[1]];
        if (a.z - z).signum() != (b.z - z).signum() {
            let t = (z - a.z) / (b.z - a.z);
            return Some(([on_v.x, on_v.y], [a.x + t*(b.x-a.x), a.y + t*(b.y-a.y)]));
        }
        return None;
    }

    if above.is_empty() || below.is_empty() { return None; }

    let mut pts = Vec::new();
    for &(i, j) in &[(0,1),(1,2),(2,0)] {
        let a = &verts[i]; let b = &verts[j];
        if (a.z - z).signum() != (b.z - z).signum() {
            let t = (z - a.z) / (b.z - a.z);
            pts.push([a.x + t*(b.x-a.x), a.y + t*(b.y-a.y)]);
        }
    }
    if pts.len() >= 2 { Some((pts[0], pts[1])) } else { None }
}

fn slice_at_z(triangles: &[Triangle], z: f64) -> Vec<Contour> {
    use std::collections::HashMap;

    let mut segments: Vec<(Point2, Point2)> = Vec::new();
    for tri in triangles {
        if let Some(seg) = intersect_triangle_z(tri, z) {
            let dx = seg.0[0] - seg.1[0]; let dy = seg.0[1] - seg.1[1];
            if dx*dx + dy*dy > 1e-12 { segments.push(seg); }
        }
    }
    if segments.is_empty() { return Vec::new(); }

    // Chain segments into contours (same as slicer)
    let point_key = |p: &Point2| -> (i64,i64) {
        ((p[0]*1000.0).round() as i64, (p[1]*1000.0).round() as i64)
    };

    let mut adj: HashMap<(i64,i64), Vec<(usize, bool)>> = HashMap::new();
    for (i, seg) in segments.iter().enumerate() {
        adj.entry(point_key(&seg.0)).or_default().push((i, false));
        adj.entry(point_key(&seg.1)).or_default().push((i, true));
    }

    let mut used = vec![false; segments.len()];
    let mut contours = Vec::new();

    for start_idx in 0..segments.len() {
        if used[start_idx] { continue; }
        used[start_idx] = true;
        let mut contour = vec![segments[start_idx].0, segments[start_idx].1];
        let start_key = point_key(&contour[0]);

        loop {
            let last = contour.last().unwrap();
            let key = point_key(last);
            if contour.len() > 2 && key == start_key { break; }
            let mut found = false;
            if let Some(neighbors) = adj.get(&key) {
                for &(seg_idx, is_end) in neighbors {
                    if used[seg_idx] { continue; }
                    used[seg_idx] = true;
                    let next = if is_end { segments[seg_idx].0 } else { segments[seg_idx].1 };
                    contour.push(next);
                    found = true;
                    break;
                }
            }
            if !found { break; }
        }
        if contour.len() >= 3 { contours.push(contour); }
    }
    contours
}

// ─── Polygon offset ──────────────────────────────────────────────────────────

fn signed_area(contour: &Contour) -> f64 {
    let n = contour.len();
    let mut area = 0.0;
    for i in 0..n {
        let j = (i + 1) % n;
        area += contour[i][0] * contour[j][1] - contour[j][0] * contour[i][1];
    }
    area / 2.0
}

fn offset_polygon(contour: &Contour, distance: f64) -> Option<Contour> {
    let n = contour.len();
    if n < 3 { return None; }

    let area = signed_area(contour);
    let pts: Vec<Point2> = if area < 0.0 { contour.iter().rev().cloned().collect() } else { contour.clone() };
    let n = pts.len();
    let mut result = Vec::with_capacity(n);

    for i in 0..n {
        let prev = if i == 0 { n-1 } else { i-1 };
        let next = (i+1) % n;

        let e1x = pts[i][0] - pts[prev][0]; let e1y = pts[i][1] - pts[prev][1];
        let l1 = (e1x*e1x + e1y*e1y).sqrt();
        if l1 < 1e-12 { continue; }
        let n1x = -e1y/l1; let n1y = e1x/l1;

        let e2x = pts[next][0] - pts[i][0]; let e2y = pts[next][1] - pts[i][1];
        let l2 = (e2x*e2x + e2y*e2y).sqrt();
        if l2 < 1e-12 { continue; }
        let n2x = -e2y/l2; let n2y = e2x/l2;

        let nx = n1x + n2x; let ny = n1y + n2y;
        let nl = (nx*nx + ny*ny).sqrt();
        if nl < 1e-12 { continue; }

        let dot = n1x * nx/nl + n1y * ny/nl;
        let scale = if dot.abs() > 0.1 { distance / dot } else { distance };
        result.push([pts[i][0] + nx/nl * scale, pts[i][1] + ny/nl * scale]);
    }

    if result.len() < 3 { return None; }
    let a = signed_area(&result);
    if a.abs() < 1.0 { return None; }
    if area < 0.0 { result.reverse(); }
    Some(result)
}

// ─── Infill for pocket clearing ──────────────────────────────────────────────

fn generate_raster_lines(boundary: &Contour, spacing: f64, angle_deg: f64) -> Vec<(Point2, Point2)> {
    if boundary.len() < 3 || spacing < 0.01 { return Vec::new(); }
    let angle = angle_deg.to_radians();
    let (cos_a, sin_a) = (angle.cos(), angle.sin());

    let mut min_u = f64::MAX; let mut max_u = f64::MIN;
    let rotated: Vec<[f64;2]> = boundary.iter().map(|p| {
        let u = p[0]*cos_a + p[1]*sin_a;
        min_u = min_u.min(u); max_u = max_u.max(u);
        [u, -p[0]*sin_a + p[1]*cos_a]
    }).collect();

    let mut lines = Vec::new();
    let mut u = min_u + spacing/2.0;
    while u < max_u {
        let mut ints = Vec::new();
        let n = rotated.len();
        for i in 0..n {
            let j = (i+1)%n;
            if (rotated[i][0]-u) * (rotated[j][0]-u) < 0.0 {
                let t = (u-rotated[i][0]) / (rotated[j][0]-rotated[i][0]);
                ints.push(rotated[i][1] + t*(rotated[j][1]-rotated[i][1]));
            }
        }
        ints.sort_by(|a,b| a.partial_cmp(b).unwrap());
        let mut k = 0;
        while k+1 < ints.len() {
            let (v0, v1) = (ints[k], ints[k+1]);
            lines.push((
                [u*cos_a - v0*sin_a, u*sin_a + v0*cos_a],
                [u*cos_a - v1*sin_a, u*sin_a + v1*cos_a],
            ));
            k += 2;
        }
        u += spacing;
    }
    lines
}

// ─── G-code Generation ───────────────────────────────────────────────────────

struct CncGcodeState {
    x: f64, y: f64, z: f64,
}

impl CncGcodeState {
    fn rapid_xy(&mut self, buf: &mut Vec<u8>, x: f64, y: f64) {
        let _ = writeln!(buf, "G0 X{:.3} Y{:.3}", x, y);
        self.x = x; self.y = y;
    }
    fn rapid_z(&mut self, buf: &mut Vec<u8>, z: f64) {
        let _ = writeln!(buf, "G0 Z{:.3}", z);
        self.z = z;
    }
    fn feed_xy(&mut self, buf: &mut Vec<u8>, x: f64, y: f64, f: f64) {
        let _ = writeln!(buf, "G1 X{:.3} Y{:.3} F{:.0}", x, y, f);
        self.x = x; self.y = y;
    }
    fn plunge_z(&mut self, buf: &mut Vec<u8>, z: f64, f: f64) {
        let _ = writeln!(buf, "G1 Z{:.3} F{:.0}", z, f);
        self.z = z;
    }
    fn ramp_to(&mut self, buf: &mut Vec<u8>, x: f64, y: f64, z: f64, f: f64) {
        let _ = writeln!(buf, "G1 X{:.3} Y{:.3} Z{:.3} F{:.0}", x, y, z, f);
        self.x = x; self.y = y; self.z = z;
    }
}

// ─── Main CAM Entry Point ────────────────────────────────────────────────────

#[tauri::command]
pub async fn builtin_generate_toolpath(
    app: tauri::AppHandle,
    config: BuiltinCamConfig,
) -> Result<crate::cnc::CamResult, String> {
    let data = std::fs::read(&config.input_file)
        .map_err(|e| format!("Failed to read STL: {}", e))?;
    let (triangles, bb_min, bb_max) = parse_binary_stl(&data)?;

    // Resolve parameters
    let operation = config.operation.as_deref().unwrap_or("contour");
    let tool_d = config.tool_diameter.unwrap_or(3.175);
    let tool_r = tool_d / 2.0;
    let feed = config.feed_rate.unwrap_or(1500.0);
    let plunge = config.plunge_rate.unwrap_or(feed / 3.0);
    let spindle = config.spindle_speed.unwrap_or(18000);
    let doc = config.depth_per_pass.unwrap_or(2.0);
    let stepover = config.stepover_percent.unwrap_or(40.0) / 100.0;
    let z_safe = config.z_safe.unwrap_or(5.0);
    let stock_top = config.stock_top.unwrap_or(bb_max.z);
    let cut_depth = config.cut_depth.unwrap_or(bb_max.z - bb_min.z);
    let target_z = stock_top - cut_depth;

    // Compute Z passes
    let mut z_passes = Vec::new();
    let mut z = stock_top - doc;
    while z > target_z {
        z_passes.push(z);
        z -= doc;
    }
    z_passes.push(target_z);

    let total_passes = z_passes.len();

    // ── Build G-code ──

    let mut gcode = Vec::<u8>::new();
    let _ = writeln!(gcode, "; Generated by FlashForge Built-in CAM");
    let _ = writeln!(gcode, "; Operation: {}", operation);
    let _ = writeln!(gcode, "; Tool diameter: {}mm", tool_d);
    let _ = writeln!(gcode, "; Depth passes: {}", total_passes);
    let _ = writeln!(gcode);
    let _ = writeln!(gcode, "G90 ; Absolute positioning");
    let _ = writeln!(gcode, "G21 ; Metric");
    let _ = writeln!(gcode, "G17 ; XY plane");
    let _ = writeln!(gcode);
    let _ = writeln!(gcode, "M3 S{} ; Start spindle", spindle);
    let _ = writeln!(gcode, "G4 P2 ; Dwell for spinup");
    let _ = writeln!(gcode);

    let mut st = CncGcodeState { x: 0.0, y: 0.0, z: z_safe };
    st.rapid_z(&mut gcode, z_safe);

    match operation {
        "contour" | "profile" => {
            // Trace the outer boundary of the model at each Z depth
            for (pass_idx, &cut_z) in z_passes.iter().enumerate() {
                let _ = app.emit("cnc:cam-progress", serde_json::json!({
                    "pass": pass_idx, "total": total_passes,
                    "percent": ((pass_idx+1) as f64 / total_passes as f64 * 100.0) as u8,
                }));

                let contours = slice_at_z(&triangles, cut_z);
                let outers: Vec<&Contour> = contours.iter()
                    .filter(|c| signed_area(c) > 0.0)
                    .collect();

                for contour in &outers {
                    // Offset outward by tool radius for profile cut
                    let offset_dist = if operation == "profile" { -tool_r } else { tool_r };
                    let path = offset_polygon(contour, offset_dist).unwrap_or_else(|| contour.to_vec());

                    if path.is_empty() { continue; }

                    // Move to start above safe height
                    st.rapid_z(&mut gcode, z_safe);
                    st.rapid_xy(&mut gcode, path[0][0], path[0][1]);

                    // Ramp entry: descend in a short linear move
                    if path.len() > 1 {
                        let mid_x = (path[0][0] + path[1][0]) / 2.0;
                        let mid_y = (path[0][1] + path[1][1]) / 2.0;
                        st.plunge_z(&mut gcode, stock_top + 1.0, feed);
                        st.ramp_to(&mut gcode, mid_x, mid_y, cut_z, plunge);
                    } else {
                        st.plunge_z(&mut gcode, cut_z, plunge);
                    }

                    // Trace contour
                    for pt in path.iter().skip(1) {
                        st.feed_xy(&mut gcode, pt[0], pt[1], feed);
                    }
                    // Close
                    st.feed_xy(&mut gcode, path[0][0], path[0][1], feed);
                }
            }
        }

        "pocket" => {
            // Clear material inside the boundary at each Z depth
            let step = tool_d * stepover;

            for (pass_idx, &cut_z) in z_passes.iter().enumerate() {
                let _ = app.emit("cnc:cam-progress", serde_json::json!({
                    "pass": pass_idx, "total": total_passes,
                    "percent": ((pass_idx+1) as f64 / total_passes as f64 * 100.0) as u8,
                }));

                let contours = slice_at_z(&triangles, cut_z);
                let outers: Vec<&Contour> = contours.iter()
                    .filter(|c| signed_area(c) > 0.0)
                    .collect();

                for contour in &outers {
                    // Inset by tool radius for pocket boundary
                    let pocket_boundary = match offset_polygon(contour, tool_r) {
                        Some(b) => b,
                        None => continue,
                    };

                    // Generate raster fill
                    let raster = generate_raster_lines(&pocket_boundary, step, 0.0);

                    if raster.is_empty() { continue; }

                    // Move to safe Z, position at first line
                    st.rapid_z(&mut gcode, z_safe);
                    st.rapid_xy(&mut gcode, raster[0].0[0], raster[0].0[1]);
                    st.plunge_z(&mut gcode, cut_z, plunge);

                    // Zigzag through raster lines
                    for (i, line) in raster.iter().enumerate() {
                        if i > 0 {
                            // Travel to next line start
                            let start = line.0;
                            let dx = (start[0] - st.x).abs();
                            let dy = (start[1] - st.y).abs();
                            if dx + dy > tool_d * 2.0 {
                                st.rapid_z(&mut gcode, z_safe);
                                st.rapid_xy(&mut gcode, start[0], start[1]);
                                st.plunge_z(&mut gcode, cut_z, plunge);
                            } else {
                                st.feed_xy(&mut gcode, start[0], start[1], feed);
                            }
                        }
                        st.feed_xy(&mut gcode, line.1[0], line.1[1], feed);
                    }

                    // Finish with a contour cleanup pass
                    st.rapid_z(&mut gcode, z_safe);
                    st.rapid_xy(&mut gcode, pocket_boundary[0][0], pocket_boundary[0][1]);
                    st.plunge_z(&mut gcode, cut_z, plunge);
                    for pt in pocket_boundary.iter().skip(1) {
                        st.feed_xy(&mut gcode, pt[0], pt[1], feed);
                    }
                    st.feed_xy(&mut gcode, pocket_boundary[0][0], pocket_boundary[0][1], feed);
                }
            }
        }

        _ => return Err(format!("Unknown CAM operation: {}", operation)),
    }

    // End G-code
    let _ = writeln!(gcode);
    let _ = writeln!(gcode, "; End");
    st.rapid_z(&mut gcode, z_safe);
    let _ = writeln!(gcode, "M5 ; Stop spindle");
    let _ = writeln!(gcode, "G0 X0 Y0 ; Return home");
    let _ = writeln!(gcode, "M2 ; End program");

    std::fs::write(&config.output_file, &gcode)
        .map_err(|e| format!("Failed to write G-code: {}", e))?;

    Ok(crate::cnc::CamResult {
        success: true,
        output_path: config.output_file.clone(),
        log: format!("Built-in CAM: {} passes, {} operation, {}mm tool",
            total_passes, operation, tool_d),
        error: None,
    })
}
