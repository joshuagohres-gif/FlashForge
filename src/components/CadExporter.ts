import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { PLYExporter } from "three/examples/jsm/exporters/PLYExporter.js";

function getCadMeshes(scene: THREE.Scene): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.userData.cadPart) {
      meshes.push(obj);
    }
  });
  return meshes;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadText(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  downloadBlob(blob, filename);
}

function downloadBinary(data: ArrayBuffer | DataView | Uint8Array, filename: string, mime: string) {
  const buffer = data instanceof DataView ? data.buffer as ArrayBuffer : data instanceof Uint8Array ? data.buffer as ArrayBuffer : data;
  const blob = new Blob([buffer], { type: mime });
  downloadBlob(blob, filename);
}

// ── STL Binary (in-memory, no download) ──
export function getSTLBinary(scene: THREE.Scene): Uint8Array {
  const exporter = new STLExporter();
  const result = exporter.parse(scene, { binary: true }) as DataView;
  return new Uint8Array(result.buffer as ArrayBuffer);
}

// ── STL Export ──
export function exportSTL(scene: THREE.Scene, filename = "model.stl") {
  const exporter = new STLExporter();
  // Binary STL is smaller and more compatible
  const result = exporter.parse(scene, { binary: true });
  downloadBinary(result as DataView, filename, "application/octet-stream");
}

// ── OBJ Export ──
export function exportOBJ(scene: THREE.Scene, filename = "model.obj") {
  const exporter = new OBJExporter();
  const result = exporter.parse(scene);
  downloadText(result, filename, "text/plain");
}

// ── GLTF/GLB Export ──
export async function exportGLTF(scene: THREE.Scene, filename = "model.glb") {
  const exporter = new GLTFExporter();
  const cadGroup = new THREE.Group();
  getCadMeshes(scene).forEach((m) => cadGroup.add(m.clone()));

  return new Promise<void>((resolve) => {
    exporter.parse(
      cadGroup,
      (result) => {
        if (result instanceof ArrayBuffer) {
          downloadBinary(result, filename, "model/gltf-binary");
        } else {
          downloadText(JSON.stringify(result, null, 2), filename.replace(".glb", ".gltf"), "model/gltf+json");
        }
        resolve();
      },
      (error) => {
        console.error("GLTF export error:", error);
        resolve();
      },
      { binary: true }
    );
  });
}

// ── PLY Export ──
export function exportPLY(scene: THREE.Scene, filename = "model.ply") {
  const exporter = new PLYExporter();
  const cadGroup = new THREE.Group();
  getCadMeshes(scene).forEach((m) => cadGroup.add(m.clone()));

  exporter.parse(
    cadGroup,
    (result) => {
      if (typeof result === "string") {
        downloadText(result, filename, "application/x-ply");
      } else {
        downloadBinary(result, filename, "application/x-ply");
      }
    },
    { binary: true }
  );
}

// ── 3MF Export ──
export function export3MF(scene: THREE.Scene, filename = "model.3mf") {
  const meshes = getCadMeshes(scene);
  if (meshes.length === 0) return;

  // 3MF is a ZIP containing XML files
  // We'll build the XML manually and use a minimal ZIP implementation

  let vertexOffset = 0;
  let allVertices = "";
  let allTriangles = "";

  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const pos = geo.getAttribute("position");
    const index = geo.getIndex();

    // Apply world transform to vertices
    const matrix = mesh.matrixWorld;

    if (!pos) continue;

    const localOffset = vertexOffset;

    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
      v.applyMatrix4(matrix);
      allVertices += `        <vertex x="${v.x.toFixed(6)}" y="${v.y.toFixed(6)}" z="${v.z.toFixed(6)}" />\n`;
      vertexOffset++;
    }

    if (index) {
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i) + localOffset;
        const b = index.getX(i + 1) + localOffset;
        const c = index.getX(i + 2) + localOffset;
        allTriangles += `        <triangle v1="${a}" v2="${b}" v3="${c}" />\n`;
      }
    } else {
      for (let i = 0; i < pos.count; i += 3) {
        const a = i + localOffset;
        const b = i + 1 + localOffset;
        const c = i + 2 + localOffset;
        allTriangles += `        <triangle v1="${a}" v2="${b}" v3="${c}" />\n`;
      }
    }
  }

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US"
  xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <object id="1" type="model">
      <mesh>
        <vertices>
${allVertices}        </vertices>
        <triangles>
${allTriangles}        </triangles>
      </mesh>
    </object>
  </resources>
  <build>
    <item objectid="1" />
  </build>
</model>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0"
    Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`;

  // Build ZIP manually (minimal implementation for 3MF)
  const zip = buildMinimalZip([
    { name: "[Content_Types].xml", data: new TextEncoder().encode(contentTypes) },
    { name: "_rels/.rels", data: new TextEncoder().encode(rels) },
    { name: "3D/3dmodel.model", data: new TextEncoder().encode(modelXml) },
  ]);

  downloadBinary(zip, filename, "application/vnd.ms-package.3dmanufacturing-3dmodel+xml");
}

// Minimal ZIP file builder (no compression, just stored)
interface ZipEntry { name: string; data: Uint8Array; }

function buildMinimalZip(entries: ZipEntry[]): ArrayBuffer {
  const parts: Uint8Array[] = [];
  const centralDir: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = new TextEncoder().encode(entry.name);

    // Local file header
    const localHeader = new ArrayBuffer(30 + nameBytes.length);
    const lv = new DataView(localHeader);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0, true); // flags
    lv.setUint16(8, 0, true); // compression (stored)
    lv.setUint16(10, 0, true); // mod time
    lv.setUint16(12, 0, true); // mod date
    lv.setUint32(14, crc32(entry.data), true); // crc32
    lv.setUint32(18, entry.data.length, true); // compressed size
    lv.setUint32(22, entry.data.length, true); // uncompressed size
    lv.setUint16(26, nameBytes.length, true); // name length
    lv.setUint16(28, 0, true); // extra length
    new Uint8Array(localHeader).set(nameBytes, 30);

    const localHeaderBytes = new Uint8Array(localHeader);
    parts.push(localHeaderBytes);
    parts.push(entry.data);

    // Central directory entry
    const cdEntry = new ArrayBuffer(46 + nameBytes.length);
    const cv = new DataView(cdEntry);
    cv.setUint32(0, 0x02014b50, true); // signature
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0, true); // flags
    cv.setUint16(10, 0, true); // compression
    cv.setUint16(12, 0, true); // mod time
    cv.setUint16(14, 0, true); // mod date
    cv.setUint32(16, crc32(entry.data), true);
    cv.setUint32(20, entry.data.length, true);
    cv.setUint32(24, entry.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // extra length
    cv.setUint16(32, 0, true); // comment length
    cv.setUint16(34, 0, true); // disk number
    cv.setUint16(36, 0, true); // internal attrs
    cv.setUint32(38, 0, true); // external attrs
    cv.setUint32(42, offset, true); // local header offset
    new Uint8Array(cdEntry).set(nameBytes, 46);

    centralDir.push(new Uint8Array(cdEntry));
    offset += localHeaderBytes.length + entry.data.length;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const cd of centralDir) {
    parts.push(cd);
    cdSize += cd.length;
  }

  // End of central directory
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);
  ev.setUint16(20, 0, true);
  parts.push(new Uint8Array(eocd));

  // Concatenate all parts
  const totalLength = parts.reduce((sum, p) => sum + p.length, 0);
  const result = new Uint8Array(totalLength);
  let pos = 0;
  for (const part of parts) {
    result.set(part, pos);
    pos += part.length;
  }
  return result.buffer;
}

// CRC32 for ZIP
function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
