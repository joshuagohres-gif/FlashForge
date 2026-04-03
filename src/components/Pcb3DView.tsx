import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { PcbSpec } from "./PcbViewer";

// ── Component height table (mm) ───────────────────────────────────────────────

function estimateHeight(footprint: string, value: string): number {
  const fp = footprint.toLowerCase();
  const v  = value.toLowerCase();
  if (fp.includes("0402") || fp.includes("0201")) return 0.5;
  if (fp.includes("0603")) return 0.8;
  if (fp.includes("0805")) return 1.2;
  if (fp.includes("1206")) return 1.6;
  if (fp.includes("qfn")  || fp.includes("dfn"))  return 1.0;
  if (fp.includes("soic") || fp.includes("so-8"))  return 2.0;
  if (fp.includes("tqfp") || fp.includes("lqfp"))  return 1.4;
  if (fp.includes("bga"))  return 1.2;
  if (fp.includes("to-92") || fp.includes("to92")) return 5.0;
  if (fp.includes("to-220"))  return 10.0;
  if (fp.includes("pinheader") || fp.includes("2x")) return 8.5;
  if (fp.includes("1x0") || fp.includes("1x0") || fp.includes("1x")) return 8.5;
  if (fp.includes("esp32") || fp.includes("xiao") || fp.includes("arduino") || fp.includes("rpi")) return 12.0;
  if (fp.includes("oled") || fp.includes("ssd1306") || fp.includes("lcd")) return 6.0;
  if (fp.includes("relay")) return 10.0;
  if (v.includes("elec") || fp.includes("elec")) return 8.0;
  if (fp.includes("crystal") || fp.includes("xtal")) return 3.0;
  return 3.0; // default
}

function estimateBounds(footprint: string): [number, number] {
  const fp = footprint.toLowerCase();
  if (fp.includes("0402")) return [1.2, 0.7];
  if (fp.includes("0603")) return [2.0, 1.2];
  if (fp.includes("0805")) return [2.5, 1.6];
  if (fp.includes("1206")) return [3.8, 2.2];
  if (fp.includes("qfn-48") || fp.includes("qfn48")) return [7.0, 7.0];
  if (fp.includes("qfn-24") || fp.includes("qfn24")) return [4.0, 4.0];
  if (fp.includes("soic-8")) return [5.2, 5.0];
  if (fp.includes("soic-16"))return [10.5, 5.0];
  if (fp.includes("tqfp-44"))return [12.0, 12.0];
  if (fp.includes("esp32-wroom")) return [18.0, 25.4];
  if (fp.includes("esp32")) return [25.5, 18.0];
  if (fp.includes("xiao"))  return [17.5, 21.0];
  if (fp.includes("arduino-uno")) return [68.6, 53.4];
  if (fp.includes("arduino-nano")) return [18.0, 43.2];
  if (fp.includes("rpi-pico"))  return [21.0, 51.0];
  if (fp.includes("pinheader") && fp.includes("1x04")) return [2.54 * 4, 6.0];
  if (fp.includes("pinheader") && fp.includes("1x07")) return [2.54 * 7, 6.0];
  if (fp.includes("relay")) return [19.0, 15.3];
  if (fp.includes("oled") || fp.includes("ssd1306")) return [26.0, 13.0];
  return [6.0, 6.0];
}

// ── Materials ─────────────────────────────────────────────────────────────────

const PCB_GREEN   = new THREE.MeshStandardMaterial({ color: 0x1a5c1a, roughness: 0.6, metalness: 0.1 });
const ENIG_GOLD   = new THREE.MeshStandardMaterial({ color: 0xD4AF37, roughness: 0.2, metalness: 0.9 });
const HASL_SILVER = new THREE.MeshStandardMaterial({ color: 0xC0C0C0, roughness: 0.3, metalness: 0.8 });
const SILK_WHITE  = new THREE.MeshStandardMaterial({ color: 0xEEEEEE, roughness: 1.0, metalness: 0.0 });
const COMP_DARK   = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.7, metalness: 0.1 });
const COMP_GREEN  = new THREE.MeshStandardMaterial({ color: 0x336633, roughness: 0.6, metalness: 0.0 });
const VIA_DRILL   = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 1.0, metalness: 0.0 });
const COPPER_RED  = new THREE.MeshStandardMaterial({ color: 0xC83535, roughness: 0.3, metalness: 0.7, transparent: true, opacity: 0.7 });
const COPPER_BLUE = new THREE.MeshStandardMaterial({ color: 0x3535C8, roughness: 0.3, metalness: 0.7, transparent: true, opacity: 0.7 });

// ── Component ─────────────────────────────────────────────────────────────────

interface Pcb3DViewProps {
  spec: PcbSpec | null;
}

export default function Pcb3DView({ spec }: Pcb3DViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef  = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef     = useRef<THREE.Scene | null>(null);
  const cameraRef    = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef  = useRef<OrbitControls | null>(null);
  const animFrameRef = useRef<number>(0);
  const [showSilk, setShowSilk]   = useState(true);
  const [showComp, setShowComp]   = useState(true);
  const [showCopper, setShowCopper] = useState(true);
  const [exploded, setExploded]   = useState(false);

  // ── Scene build ─────────────────────────────────────────────────────────────

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1a1a);
    sceneRef.current = scene;

    // Camera
    const camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.1, 2000);
    const bw = spec?.board.width ?? 100;
    const bh = spec?.board.height ?? 80;
    camera.position.set(bw / 2, Math.max(bw, bh) * 0.8, bh * 0.9);
    camera.lookAt(bw / 2, 0, bh / 2);
    cameraRef.current = camera;

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(bw / 2, 0, bh / 2);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controlsRef.current = controls;

    // Lights
    const ambient = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambient);
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(bw, bh * 1.5, bw);
    sun.castShadow = true;
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0x8888ff, 0.3);
    fill.position.set(-bw, bh, -bh);
    scene.add(fill);

    // Grid helper
    const grid = new THREE.GridHelper(Math.max(bw, bh) * 2.5, 20, 0x333333, 0x222222);
    grid.position.set(bw / 2, -1.7, bh / 2);
    scene.add(grid);

    buildScene(scene, spec, showSilk, showComp, showCopper, exploded);

    // Animate
    const animate = () => {
      animFrameRef.current = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // Resize observer
    const ro = new ResizeObserver(() => {
      if (!container) return;
      renderer.setSize(container.clientWidth, container.clientHeight);
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
    });
    ro.observe(container);

    return () => {
      cancelAnimationFrame(animFrameRef.current);
      ro.disconnect();
      renderer.dispose();
      if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec]);

  // Rebuild visible objects when toggles change
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    // Clear non-light/grid objects and rebuild
    const toRemove: THREE.Object3D[] = [];
    scene.traverse(obj => { if (obj.userData.pcbObject) toRemove.push(obj); });
    toRemove.forEach(obj => { scene.remove(obj); (obj as THREE.Mesh).geometry?.dispose(); });
    buildScene(scene, spec, showSilk, showComp, showCopper, exploded);
  }, [spec, showSilk, showComp, showCopper, exploded]);

  const resetCamera = () => {
    const bw = spec?.board.width ?? 100;
    const bh = spec?.board.height ?? 80;
    cameraRef.current?.position.set(bw / 2, Math.max(bw, bh) * 0.8, bh * 0.9);
    controlsRef.current?.target.set(bw / 2, 0, bh / 2);
    controlsRef.current?.update();
  };

  return (
    <div className="pcb3d-container" ref={containerRef}>
      <div className="pcb3d-toolbar">
        <button className="btn btn-xs btn-secondary" onClick={resetCamera}>Reset View</button>
        <label className="pcb3d-toggle">
          <input type="checkbox" checked={showComp} onChange={e => setShowComp(e.target.checked)} />
          Components
        </label>
        <label className="pcb3d-toggle">
          <input type="checkbox" checked={showSilk} onChange={e => setShowSilk(e.target.checked)} />
          Silkscreen
        </label>
        <label className="pcb3d-toggle">
          <input type="checkbox" checked={showCopper} onChange={e => setShowCopper(e.target.checked)} />
          Copper
        </label>
        <label className="pcb3d-toggle">
          <input type="checkbox" checked={exploded} onChange={e => setExploded(e.target.checked)} />
          Exploded
        </label>
      </div>
      {!spec && (
        <div className="pcb3d-empty">
          <span>No PCB loaded</span>
        </div>
      )}
    </div>
  );
}

// ── Scene builder (pure function, no React) ───────────────────────────────────

function buildScene(
  scene: THREE.Scene,
  spec: PcbSpec | null,
  showSilk: boolean,
  showComp: boolean,
  showCopper: boolean,
  exploded: boolean,
) {
  const tag = (obj: THREE.Object3D) => { obj.userData.pcbObject = true; return obj; };

  const PCB_THICKNESS = spec?.stack_up?.thickness ?? 1.6;
  const bw = spec?.board.width ?? 100;
  const bh = spec?.board.height ?? 80;
  const padMat = spec?.stack_up?.finish === "ENIG" ? ENIG_GOLD : HASL_SILVER;

  // ── Board body ──────────────────────────────────────────────────────────────
  const boardGeo = new THREE.BoxGeometry(bw, PCB_THICKNESS, bh);
  const boardMesh = new THREE.Mesh(boardGeo, PCB_GREEN.clone());
  boardMesh.position.set(bw / 2, 0, bh / 2);
  boardMesh.receiveShadow = true;
  scene.add(tag(boardMesh));

  // Board outline (Edge.Cuts highlight)
  const edgeGeo = new THREE.EdgesGeometry(boardGeo);
  const edgeMat = new THREE.LineBasicMaterial({ color: 0xFFD700 });
  const edgeLine = new THREE.LineSegments(edgeGeo, edgeMat);
  edgeLine.position.copy(boardMesh.position);
  scene.add(tag(edgeLine));

  if (!spec) return;

  const yBase = PCB_THICKNESS / 2;
  const explodeStep = exploded ? 8 : 0;

  // ── Copper zones on B.Cu ────────────────────────────────────────────────────
  if (showCopper) {
    for (const zone of spec.zones) {
      if (zone.polygon.length < 3) continue;
      const shape = new THREE.Shape();
      shape.moveTo(zone.polygon[0][0], zone.polygon[0][1]);
      for (let i = 1; i < zone.polygon.length; i++) {
        shape.lineTo(zone.polygon[i][0], zone.polygon[i][1]);
      }
      shape.closePath();
      const geo = new THREE.ShapeGeometry(shape);
      const mat = zone.layer.includes("B.") ? COPPER_BLUE.clone() : COPPER_RED.clone();
      const mesh = new THREE.Mesh(geo, mat);
      const yOff = zone.layer.includes("B.") ? -(PCB_THICKNESS / 2) - 0.01 - explodeStep : yBase + 0.01 + explodeStep;
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(0, yOff, 0);
      scene.add(tag(mesh));
    }

    // Traces
    for (const trace of spec.traces) {
      if (trace.path.length < 2) continue;
      const yOff = trace.layer.includes("B.") ? -(yBase) - explodeStep : yBase + explodeStep;
      const mat  = trace.layer.includes("B.") ? COPPER_BLUE.clone() : COPPER_RED.clone();
      for (let i = 0; i < trace.path.length - 1; i++) {
        const [x0, z0] = trace.path[i];
        const [x1, z1] = trace.path[i + 1];
        const dx = x1 - x0; const dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        if (len < 0.01) continue;
        const geo = new THREE.BoxGeometry(len, 0.035, trace.width);
        const m = new THREE.Mesh(geo, mat);
        m.position.set((x0 + x1) / 2, yOff, (z0 + z1) / 2);
        m.rotation.y = -Math.atan2(dz, dx);
        scene.add(tag(m));
      }
    }
  }

  // ── Vias ────────────────────────────────────────────────────────────────────
  for (const via of spec.vias) {
    const viaR = via.size / 2;
    const drillR = via.drill / 2;
    const outer = new THREE.CylinderGeometry(viaR, viaR, PCB_THICKNESS + 0.1, 16);
    const outerMesh = new THREE.Mesh(outer, padMat.clone());
    outerMesh.position.set(via.position[0], 0, via.position[1]);
    scene.add(tag(outerMesh));
    // Drill hole
    const drill = new THREE.CylinderGeometry(drillR, drillR, PCB_THICKNESS + 0.2, 12);
    const drillMesh = new THREE.Mesh(drill, VIA_DRILL.clone());
    drillMesh.position.copy(outerMesh.position);
    scene.add(tag(drillMesh));
  }

  // ── Components ──────────────────────────────────────────────────────────────
  if (showComp) {
    for (const comp of spec.components) {
      const [compW, compD] = estimateBounds(comp.footprint);
      const compH = estimateHeight(comp.footprint, comp.value);
      const isBottom = comp.layer === "B.Cu";
      const yOff = isBottom
        ? -(yBase + compH / 2) - explodeStep
        : yBase + compH / 2 + explodeStep * 0.5;

      // Body
      const isModule = compW > 15 || compD > 15;
      const bodyMat = isModule ? COMP_GREEN.clone() : COMP_DARK.clone();
      const bodyGeo = new THREE.BoxGeometry(compW, compH, compD);
      const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
      bodyMesh.position.set(comp.position.x, yOff, comp.position.y);
      if (comp.rotation !== 0) {
        bodyMesh.rotation.y = -(comp.rotation * Math.PI) / 180;
      }
      bodyMesh.castShadow = true;
      bodyMesh.userData.ref = comp.ref;
      scene.add(tag(bodyMesh));

      // Pads
      for (const pad of comp.pads.slice(0, 8)) {
        if (pad.type === "np_thru_hole") continue;
        const padH = 0.04;
        const padGeo = new THREE.BoxGeometry(
          Math.max(pad.width, 0.2),
          padH,
          Math.max(pad.height, 0.2)
        );
        const padMesh = new THREE.Mesh(padGeo, padMat.clone());
        const worldPx = comp.position.x + pad.x;
        const worldPy = comp.position.y + pad.y;
        padMesh.position.set(worldPx, isBottom ? -(yBase) - explodeStep : yBase + explodeStep, worldPy);
        scene.add(tag(padMesh));

        if (pad.type === "thru_hole" && pad.drill) {
          const hGeo = new THREE.CylinderGeometry(pad.drill / 2, pad.drill / 2, PCB_THICKNESS + 0.2, 10);
          const hMesh = new THREE.Mesh(hGeo, VIA_DRILL.clone());
          hMesh.position.set(worldPx, 0, worldPy);
          scene.add(tag(hMesh));
        }
      }

      // Silkscreen outline (thin box wireframe)
      if (showSilk && comp.silk_outline.length > 0) {
        for (const seg of comp.silk_outline) {
          const dx = seg.x2 - seg.x1; const dz = seg.y2 - seg.y1;
          const len = Math.hypot(dx, dz);
          if (len < 0.01) continue;
          const silkGeo = new THREE.BoxGeometry(len, 0.01, 0.12);
          const silkMesh = new THREE.Mesh(silkGeo, SILK_WHITE.clone());
          const wx = comp.position.x + (seg.x1 + seg.x2) / 2;
          const wy_silk = isBottom ? -(yBase) - 0.02 - explodeStep : yBase + 0.02 + explodeStep;
          const wz = comp.position.y + (seg.y1 + seg.y2) / 2;
          silkMesh.position.set(wx, wy_silk, wz);
          silkMesh.rotation.y = -Math.atan2(dz, dx);
          scene.add(tag(silkMesh));
        }
      }
    }
  }

  // ── Keepout zones (translucent red) ─────────────────────────────────────────
  for (const ko of spec.keepouts) {
    if (ko.polygon.length < 3) continue;
    const shape = new THREE.Shape();
    shape.moveTo(ko.polygon[0][0], ko.polygon[0][1]);
    for (let i = 1; i < ko.polygon.length; i++) shape.lineTo(ko.polygon[i][0], ko.polygon[i][1]);
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    const mat = new THREE.MeshBasicMaterial({ color: 0xff4444, transparent: true, opacity: 0.12, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, yBase + 0.5, 0);
    scene.add(tag(mesh));
  }
}
