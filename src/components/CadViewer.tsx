import { useEffect, useRef, useImperativeHandle, forwardRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { SUBTRACTION, ADDITION, INTERSECTION, Evaluator, Brush } from "three-bvh-csg";

export interface FacePlaneInfo {
  origin: number[];
  normal: number[];
  xAxis: number[];
  opIndex: number;
  faceOutline?: number[][]; // projected 2D outline of the face for sketch reference
}

interface CadViewerProps {
  cadJson: string;
  showEdges?: boolean;
  showGrid?: boolean;
  sectionPlane?: { enabled: boolean; position: number; axis: "x" | "y" | "z" };
  selectedOpIndex?: number | null;
  onSelectOp?: (index: number | null) => void;
  faceSelectMode?: boolean;
  onFaceSelected?: (face: FacePlaneInfo) => void;
}

export interface CadViewerHandle {
  getScene(): THREE.Scene | null;
  resetCamera(): void;
  setViewAngle(angle: "front" | "back" | "left" | "right" | "top" | "bottom" | "iso"): void;
}

const CadViewer = forwardRef<CadViewerHandle, CadViewerProps>(function CadViewer(
  { cadJson, showEdges = true, showGrid = true, sectionPlane, selectedOpIndex, onSelectOp, faceSelectMode, onFaceSelected },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const animFrameRef = useRef<number>(0);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const clippingPlaneRef = useRef<THREE.Plane>(new THREE.Plane(new THREE.Vector3(0, -1, 0), 50));
  const edgeGroupRef = useRef<THREE.Group>(new THREE.Group());
  const measureGroupRef = useRef<THREE.Group>(new THREE.Group());
  const raycasterRef = useRef(new THREE.Raycaster());
  const mouseRef = useRef(new THREE.Vector2());
  const faceHighlightRef = useRef<THREE.Mesh | null>(null);
  const faceSelectModeRef = useRef(false);
  const onFaceSelectedRef = useRef(onFaceSelected);
  const onSelectOpRef = useRef(onSelectOp);

  useImperativeHandle(ref, () => ({
    getScene: () => sceneRef.current,
    resetCamera: () => {
      if (sceneRef.current && cameraRef.current) fitCameraToScene(sceneRef.current, cameraRef.current, controlsRef.current);
    },
    setViewAngle: (angle: string) => {
      const camera = cameraRef.current;
      const scene = sceneRef.current;
      if (!camera || !scene) return;
      const box = new THREE.Box3();
      scene.traverse((obj) => { if (obj instanceof THREE.Mesh && obj.userData.cadPart) box.expandByObject(obj); });
      if (box.isEmpty()) return;
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const dist = Math.max(size.x, size.y, size.z) * 2;
      const views: Record<string, [number, number, number]> = {
        front: [0, 0, dist], back: [0, 0, -dist],
        left: [-dist, 0, 0], right: [dist, 0, 0],
        top: [0, dist, 0.01], bottom: [0, -dist, 0.01],
        iso: [dist * 0.7, dist * 0.5, dist * 0.7],
      };
      const [x, y, z] = views[angle] || views.iso;
      camera.position.set(center.x + x, center.y + y, center.z + z);
      camera.lookAt(center);
      camera.updateProjectionMatrix();
      controlsRef.current?.target.copy(center);
    },
  }));

  // Keep refs in sync with props (avoids stale closures in event handlers)
  useEffect(() => { faceSelectModeRef.current = !!faceSelectMode; }, [faceSelectMode]);
  useEffect(() => { onFaceSelectedRef.current = onFaceSelected; }, [onFaceSelected]);
  useEffect(() => { onSelectOpRef.current = onSelectOp; }, [onSelectOp]);

  // Initialize Three.js
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1f28);

    const camera = new THREE.PerspectiveCamera(50, container.clientWidth / container.clientHeight, 0.1, 50000);
    camera.position.set(150, 120, 200);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.localClippingEnabled = true;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.8;

    // Professional lighting
    const ambientLight = new THREE.AmbientLight(0x404060, 0.5);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.0);
    keyLight.position.set(200, 400, 300);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 10;
    keyLight.shadow.camera.far = 2000;
    keyLight.shadow.camera.left = -500;
    keyLight.shadow.camera.right = 500;
    keyLight.shadow.camera.top = 500;
    keyLight.shadow.camera.bottom = -500;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x8888cc, 0.4);
    fillLight.position.set(-150, 100, -200);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xaaccff, 0.3);
    rimLight.position.set(0, -50, -200);
    scene.add(rimLight);

    const hemiLight = new THREE.HemisphereLight(0x606080, 0x202030, 0.4);
    scene.add(hemiLight);

    // Grid
    const gridHelper = new THREE.GridHelper(1000, 100, 0x303040, 0x202030);
    scene.add(gridHelper);
    gridRef.current = gridHelper;

    // Axes
    const axesHelper = new THREE.AxesHelper(80);
    scene.add(axesHelper);

    // Edge group
    scene.add(edgeGroupRef.current);
    scene.add(measureGroupRef.current);

    rendererRef.current = renderer;
    sceneRef.current = scene;
    cameraRef.current = camera;
    controlsRef.current = controls;

    const animate = () => {
      animFrameRef.current = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    const observer = new ResizeObserver(handleResize);
    observer.observe(container);

    // Click to select
    // Face highlight on hover for face select mode
    const handleMouseMove2 = (e: MouseEvent) => {
      if (!faceSelectModeRef.current) {
        if (faceHighlightRef.current) { scene.remove(faceHighlightRef.current); faceHighlightRef.current = null; }
        container.style.cursor = "";
        return;
      }
      const rect = container.getBoundingClientRect();
      mouseRef.current.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseRef.current.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycasterRef.current.setFromCamera(mouseRef.current, camera);
      const meshes: THREE.Object3D[] = [];
      scene.traverse((obj) => { if (obj instanceof THREE.Mesh && obj.userData.cadPart) meshes.push(obj); });
      const intersects = raycasterRef.current.intersectObjects(meshes);

      // Remove old highlight
      if (faceHighlightRef.current) { scene.remove(faceHighlightRef.current); faceHighlightRef.current = null; }

      if (intersects.length > 0 && intersects[0].face) {
        const hit = intersects[0];
        const face = hit.face!;
        // Show a small plane indicator at the hit point along the face normal
        const normal = face.normal.clone();
        if (hit.object instanceof THREE.Mesh) {
          normal.transformDirection(hit.object.matrixWorld);
        }
        const planeGeo = new THREE.PlaneGeometry(30, 30);
        const planeMat = new THREE.MeshBasicMaterial({
          color: 0x58a6ff, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false,
        });
        const planeMesh = new THREE.Mesh(planeGeo, planeMat);
        planeMesh.position.copy(hit.point);
        planeMesh.lookAt(hit.point.clone().add(normal));
        scene.add(planeMesh);
        faceHighlightRef.current = planeMesh;
        container.style.cursor = "crosshair";
      } else {
        container.style.cursor = "default";
      }
    };
    renderer.domElement.addEventListener("mousemove", handleMouseMove2);

    const handleClick = (e: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      mouseRef.current.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseRef.current.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycasterRef.current.setFromCamera(mouseRef.current, camera);
      const meshes: THREE.Object3D[] = [];
      scene.traverse((obj) => { if (obj instanceof THREE.Mesh && obj.userData.cadPart) meshes.push(obj); });
      const intersects = raycasterRef.current.intersectObjects(meshes);

      if (faceSelectModeRef.current && onFaceSelectedRef.current && intersects.length > 0 && intersects[0].face) {
        const hit = intersects[0];
        const face = hit.face!;
        const normal = face.normal.clone();
        if (hit.object instanceof THREE.Mesh) {
          normal.transformDirection(hit.object.matrixWorld);
        }
        // Compute a stable X axis for the sketch plane (perpendicular to normal)
        const up = Math.abs(normal.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
        const xAxis = new THREE.Vector3().crossVectors(up, normal).normalize();
        // Extract face outline by projecting coplanar vertices onto the sketch plane
        const yAxis = new THREE.Vector3().crossVectors(normal, xAxis).normalize();
        const origin = hit.point.clone();
        let faceOutline: number[][] | undefined;
        if (hit.object instanceof THREE.Mesh) {
          const geo = hit.object.geometry;
          const posAttr = geo.getAttribute("position");
          const idx = geo.getIndex();
          const worldMat = hit.object.matrixWorld;
          // Collect all unique edges from triangles sharing similar normal
          const faceNormal = face.normal.clone().transformDirection(worldMat);
          const edgeVerts: THREE.Vector3[] = [];
          const visited = new Set<string>();
          const addVert = (v: THREE.Vector3) => {
            const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
            if (!visited.has(key)) { visited.add(key); edgeVerts.push(v); }
          };
          // Get all vertices from triangles whose normal is close to the hit face normal
          if (idx) {
            for (let i = 0; i < idx.count; i += 3) {
              const a = new THREE.Vector3().fromBufferAttribute(posAttr, idx.getX(i)).applyMatrix4(worldMat);
              const b = new THREE.Vector3().fromBufferAttribute(posAttr, idx.getX(i + 1)).applyMatrix4(worldMat);
              const c = new THREE.Vector3().fromBufferAttribute(posAttr, idx.getX(i + 2)).applyMatrix4(worldMat);
              const triNormal = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
              if (triNormal.dot(faceNormal) > 0.95) {
                addVert(a); addVert(b); addVert(c);
              }
            }
          }
          // Project onto sketch plane (origin + xAxis + yAxis)
          if (edgeVerts.length >= 3) {
            const projected = edgeVerts.map((v) => {
              const rel = v.clone().sub(origin);
              return [rel.dot(xAxis), rel.dot(yAxis)] as number[];
            });
            // Compute convex hull for a clean outline
            faceOutline = convexHull2D(projected);
          }
        }

        onFaceSelectedRef.current({
          origin: [hit.point.x, hit.point.y, hit.point.z],
          normal: [normal.x, normal.y, normal.z],
          xAxis: [xAxis.x, xAxis.y, xAxis.z],
          opIndex: hit.object.userData.opIndex ?? -1,
          faceOutline,
        });
        return;
      }

      if (onSelectOpRef.current) {
        if (intersects.length > 0) {
          onSelectOpRef.current(intersects[0].object.userData.opIndex ?? null);
          // Center orbit on clicked object
          const hitObj = intersects[0].object;
          if (hitObj instanceof THREE.Mesh) {
            const objBox = new THREE.Box3().setFromObject(hitObj);
            if (!objBox.isEmpty()) {
              const objCenter = objBox.getCenter(new THREE.Vector3());
              controls.target.copy(objCenter);
              controls.update();
            }
          }
        } else {
          onSelectOpRef.current(null);
        }
      }
    };
    renderer.domElement.addEventListener("click", handleClick);

    return () => {
      cancelAnimationFrame(animFrameRef.current);
      observer.disconnect();
      renderer.domElement.removeEventListener("click", handleClick);
      renderer.domElement.removeEventListener("mousemove", handleMouseMove2);
      if (faceHighlightRef.current && scene) { scene.remove(faceHighlightRef.current); faceHighlightRef.current = null; }
      controls.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
    };
  }, []);

  // Toggle grid
  useEffect(() => {
    if (gridRef.current) gridRef.current.visible = showGrid;
  }, [showGrid]);

  // Section plane
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (sectionPlane?.enabled) {
      const normal = new THREE.Vector3(
        sectionPlane.axis === "x" ? -1 : 0,
        sectionPlane.axis === "y" ? -1 : 0,
        sectionPlane.axis === "z" ? -1 : 0
      );
      clippingPlaneRef.current.set(normal, sectionPlane.position);
      renderer.clippingPlanes = [clippingPlaneRef.current];
    } else {
      renderer.clippingPlanes = [];
    }
  }, [sectionPlane]);

  // Update geometry
  useEffect(() => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!scene || !camera || !cadJson) return;

    // Remove old CAD parts and edges
    const toRemove: THREE.Object3D[] = [];
    scene.traverse((obj) => {
      if ((obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) && obj.userData.cadPart) toRemove.push(obj);
    });
    toRemove.forEach((obj) => { if (obj.parent) obj.parent.remove(obj); });
    edgeGroupRef.current.clear();
    measureGroupRef.current.clear();

    try {
      const data = JSON.parse(cadJson);
      const operations = data.operations || [];
      const materialsMap: Record<string, any> = data.materials || {};
      const meshes: (THREE.Mesh | null)[] = [];
      const csgEval = new Evaluator();

      const makeMaterial = (matKey?: string): THREE.MeshStandardMaterial => {
        const def = matKey && materialsMap[matKey] ? materialsMap[matKey] : {};
        return new THREE.MeshStandardMaterial({
          color: new THREE.Color(def.color || "#4488cc"),
          metalness: def.metalness ?? 0.3,
          roughness: def.roughness ?? 0.6,
          transparent: (def.opacity ?? 1.0) < 1.0,
          opacity: def.opacity ?? 1.0,
          side: THREE.DoubleSide,
        });
      };

      for (let i = 0; i < operations.length; i++) {
        const op = operations[i];
        try {
          const result = buildOperation(op, meshes, makeMaterial, csgEval, i);
          if (result) {
            result.userData.cadPart = true;
            result.userData.opIndex = i;
            result.userData.opType = op.type;
            result.castShadow = true;
            result.receiveShadow = true;
            applyTransform(result, op.transform);

            // Highlight selected
            if (i === selectedOpIndex && result.material instanceof THREE.MeshStandardMaterial) {
              result.material = result.material.clone();
              (result.material as THREE.MeshStandardMaterial).emissive = new THREE.Color(0x224466);
              (result.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.4;
            }

            meshes.push(result);
            if (op.visible !== false && !op._hidden) {
              scene.add(result);

              // Add pattern extra clones
              if (result.userData._extraClones) {
                for (const clone of result.userData._extraClones as THREE.Mesh[]) {
                  scene.add(clone);
                }
              }

              // Edge lines — rendered at renderOrder 1 (after mesh at 0) and
              // scaled out by a tiny epsilon so they sit just outside the mesh
              // surface, preventing z-fighting artifacts at sharp edges.
              if (showEdges && result.geometry) {
                const edges = new THREE.EdgesGeometry(result.geometry, 15);
                const lineMat = new THREE.LineBasicMaterial({
                  color: i === selectedOpIndex ? 0x88bbff : 0x444466,
                  linewidth: 1,
                  transparent: true,
                  opacity: 0.5,
                  depthTest: true,
                  polygonOffset: true,
                  polygonOffsetFactor: -1,
                  polygonOffsetUnits: -1,
                });
                const lineSegments = new THREE.LineSegments(edges, lineMat);
                lineSegments.userData.cadPart = true;
                lineSegments.position.copy(result.position);
                lineSegments.rotation.copy(result.rotation);
                // Scale 0.1 % outward so lines never clip into the mesh face
                lineSegments.scale.copy(result.scale).multiplyScalar(1.001);
                lineSegments.renderOrder = 1;
                edgeGroupRef.current.add(lineSegments);
              }
            }
          } else {
            meshes.push(null);
          }
        } catch {
          meshes.push(null);
        }
      }

      // Measurement overlay for selected op
      if (selectedOpIndex !== null && selectedOpIndex !== undefined) {
        const mesh = meshes[selectedOpIndex];
        if (mesh) {
          const box = new THREE.Box3().setFromObject(mesh);
          if (!box.isEmpty()) {
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            // Wireframe bounding box
            const boxHelper = new THREE.Box3Helper(box, new THREE.Color(0x58a6ff));
            boxHelper.userData.cadPart = true;
            measureGroupRef.current.add(boxHelper);
          }
        }
      }

      fitCameraToScene(scene, camera, controlsRef.current);
    } catch {
      // Invalid JSON
    }
  }, [cadJson, showEdges, selectedOpIndex]);

  return <div ref={containerRef} className="cad-viewer" />;
});

export default CadViewer;

// ══════════════════════════════════════════════════════════════
// OPERATION BUILDER
// ══════════════════════════════════════════════════════════════

function buildOperation(
  op: any,
  meshes: (THREE.Mesh | null)[],
  makeMaterial: (key?: string) => THREE.MeshStandardMaterial,
  csgEval: any,
  opIndex: number
): THREE.Mesh | null {
  const p = op.params || {};
  const mat = makeMaterial(op.material);

  switch (op.type) {
    // ── Primitives ──
    case "box": {
      const geo = new THREE.BoxGeometry(p.width || 10, p.height || 10, p.depth || 10);
      if (p.center === false) geo.translate((p.width || 10) / 2, (p.height || 10) / 2, (p.depth || 10) / 2);
      return new THREE.Mesh(geo, mat);
    }

    case "rounded_box": {
      const w = p.width || 10, h = p.height || 10, d = p.depth || 10;
      const r = Math.min(p.radius || 1, Math.min(w, h, d) / 2 - 0.01);

      // Build a properly-closed rounded-rectangle profile in the XY plane.
      // After rotateX(-PI/2) the shape maps to XZ and the extrude axis (+Z)
      // becomes +Y (height).  The previous implementation had a broken path:
      // moveTo started at (-hw, -hd) but the last arc ended at (-hw, -(hd+r)),
      // so the implicit closePath drew an extra fin that extended below the
      // intended bounding box.  No bevel — the rounded corners in the profile
      // already handle edge softening on the vertical edges.
      const hw = w / 2 - r; // half straight-section width
      const hd = d / 2 - r; // half straight-section depth
      const shape = new THREE.Shape();
      shape.moveTo(-hw, -(hd + r));                                  // bottom-edge left
      shape.lineTo( hw, -(hd + r));                                  // bottom-edge right
      shape.quadraticCurveTo( hw + r, -(hd + r),  hw + r, -hd);     // bottom-right arc
      shape.lineTo( hw + r,  hd);                                    // right edge
      shape.quadraticCurveTo( hw + r,  hd + r,  hw,  hd + r);       // top-right arc
      shape.lineTo(-hw,  hd + r);                                    // top edge
      shape.quadraticCurveTo(-(hw + r),  hd + r, -(hw + r),  hd);   // top-left arc
      shape.lineTo(-(hw + r), -hd);                                  // left edge
      shape.quadraticCurveTo(-(hw + r), -(hd + r), -hw, -(hd + r)); // bottom-left arc
      shape.closePath(); // returns to moveTo — correctly closed ✓

      const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      // After rotation the extrude axis is +Y (range 0 → h).
      // Center at origin by default (consistent with BoxGeometry behaviour).
      if (p.center !== false) geo.translate(0, -h / 2, 0);
      return new THREE.Mesh(geo, mat);
    }

    case "cylinder": {
      const geo = new THREE.CylinderGeometry(
        p.radius_top ?? p.radius ?? 5, p.radius_bottom ?? p.radius ?? 5,
        p.height || 10, p.segments || 64
      );
      if (p.center === false) geo.translate(0, (p.height || 10) / 2, 0);
      return new THREE.Mesh(geo, mat);
    }

    case "sphere": {
      const geo = new THREE.SphereGeometry(p.radius || 5, p.segments || 48, p.segments || 48);
      return new THREE.Mesh(geo, mat);
    }

    case "cone": {
      const geo = new THREE.CylinderGeometry(
        p.radius_top || 0, p.radius_bottom || 5, p.height || 10, p.segments || 64
      );
      return new THREE.Mesh(geo, mat);
    }

    case "torus": {
      const geo = new THREE.TorusGeometry(
        p.major_radius || 10, p.minor_radius || 3, 32, 64
      );
      return new THREE.Mesh(geo, mat);
    }

    case "tube": {
      // Hollow cylinder
      const outer = p.outer_radius || 10;
      const inner = p.inner_radius || 8;
      const h = p.height || 10;
      const segs = p.segments || 64;
      const outerGeo = new THREE.CylinderGeometry(outer, outer, h, segs);
      const innerGeo = new THREE.CylinderGeometry(inner, inner, h + 0.1, segs);
      try {
        const outerBrush = new Brush(outerGeo, mat);
        const innerBrush = new Brush(innerGeo, mat);
        const result = csgEval.evaluate(outerBrush, innerBrush, SUBTRACTION);
        result.material = mat;
        return result as THREE.Mesh;
      } catch {
        // Fallback: just show outer cylinder
        return new THREE.Mesh(outerGeo, mat);
      }
    }

    case "wedge": {
      const w = p.width || 10, h = p.height || 10, d = p.depth || 10;
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(w, 0);
      shape.lineTo(0, h);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      return new THREE.Mesh(geo, mat);
    }

    case "polygon": {
      const radius = p.radius || 10;
      const sides = p.sides || 6;
      const h = p.height || 10;
      const shape = new THREE.Shape();
      for (let i = 0; i <= sides; i++) {
        const angle = (i / sides) * Math.PI * 2 - Math.PI / 2;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;
        if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
      }
      const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      if (p.center !== false) geo.translate(0, 0, 0);
      return new THREE.Mesh(geo, mat);
    }

    // ── Sketch-based ──
    case "extrude": {
      if (!p.profile || p.profile.length < 3) return null;
      const shape = new THREE.Shape();
      shape.moveTo(p.profile[0][0], p.profile[0][1]);
      for (let i = 1; i < p.profile.length; i++) {
        if (p.profile[i].length === 4) {
          // Bezier curve point [x, y, cpx, cpy]
          shape.quadraticCurveTo(p.profile[i][2], p.profile[i][3], p.profile[i][0], p.profile[i][1]);
        } else {
          shape.lineTo(p.profile[i][0], p.profile[i][1]);
        }
      }
      shape.closePath();

      // Handle holes
      if (p.holes) {
        for (const hole of p.holes) {
          if (hole.length < 3) continue;
          const holePath = new THREE.Path();
          holePath.moveTo(hole[0][0], hole[0][1]);
          for (let i = 1; i < hole.length; i++) holePath.lineTo(hole[i][0], hole[i][1]);
          holePath.closePath();
          shape.holes.push(holePath);
        }
      }

      const extSettings: THREE.ExtrudeGeometryOptions = {
        depth: p.height || 10,
        bevelEnabled: p.bevel_enabled || false,
        bevelThickness: p.bevel_thickness || 0,
        bevelSize: p.bevel_size || 0,
        bevelSegments: p.bevel_segments || 1,
      };
      const geo = new THREE.ExtrudeGeometry(shape, extSettings);
      return new THREE.Mesh(geo, mat);
    }

    case "revolve": {
      if (!p.profile || p.profile.length < 2) return null;
      const points = p.profile.map((pt: number[]) => new THREE.Vector2(Math.abs(pt[0]), pt[1]));
      const angle = ((p.angle || 360) * Math.PI) / 180;
      const geo = new THREE.LatheGeometry(points, p.segments || 64, 0, angle);
      return new THREE.Mesh(geo, mat);
    }

    case "loft": {
      // Approximate loft between two profiles
      if (!p.profiles || p.profiles.length < 2) return null;
      const steps = p.steps || 32;
      const prof1 = p.profiles[0];
      const prof2 = p.profiles[p.profiles.length - 1];
      const height = p.height || 20;
      const n = Math.min(prof1.length, prof2.length);
      const vertices: number[] = [];
      const indices: number[] = [];
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        for (let i = 0; i < n; i++) {
          const x = prof1[i][0] * (1 - t) + prof2[i][0] * t;
          const z = prof1[i][1] * (1 - t) + prof2[i][1] * t;
          const y = height * t;
          vertices.push(x, y, z);
        }
      }
      for (let s = 0; s < steps; s++) {
        for (let i = 0; i < n - 1; i++) {
          const a = s * n + i, b = a + 1, c = a + n, d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return new THREE.Mesh(geo, mat);
    }

    case "sweep": {
      if (!p.path || p.path.length < 2) return null;
      const isClosed = p.closed || false;
      const pathPoints = p.path.map((pt: number[]) => new THREE.Vector3(pt[0], pt[1], pt[2] || 0));
      const curve = new THREE.CatmullRomCurve3(pathPoints, isClosed);
      const steps = Math.max(p.path.length * 8, 32);

      if (p.profile && p.profile.length >= 3) {
        // Arbitrary 2D profile swept along path using FrenetFrames
        const frames = curve.computeFrenetFrames(steps, isClosed);
        const profPts = p.profile as number[][];
        const n = profPts.length;
        const vertices: number[] = [];
        const indices: number[] = [];
        // For closed curves: don't duplicate the start slice (s < steps only)
        // For open curves: include both endpoints (s <= steps)
        const slices = isClosed ? steps : steps + 1;

        for (let s = 0; s < slices; s++) {
          const t = s / steps;
          const pos = curve.getPoint(t);
          const normal   = frames.normals[Math.min(s, frames.normals.length - 1)];
          const binormal = frames.binormals[Math.min(s, frames.binormals.length - 1)];
          for (let i = 0; i < n; i++) {
            const [pu, pv] = profPts[i];
            vertices.push(
              pos.x + normal.x * pu + binormal.x * pv,
              pos.y + normal.y * pu + binormal.y * pv,
              pos.z + normal.z * pu + binormal.z * pv
            );
          }
        }
        for (let s = 0; s < steps; s++) {
          const sNext = isClosed ? (s + 1) % slices : s + 1;
          for (let i = 0; i < n; i++) {
            const next = (i + 1) % n;
            const a = s * n + i,    b = s * n + next;
            const c = sNext * n + i, d = sNext * n + next;
            indices.push(a, c, b, b, c, d);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return new THREE.Mesh(geo, mat);
      }

      // Fallback: circular profile (TubeGeometry)
      const radius = p.radius || 2;
      const geo = new THREE.TubeGeometry(curve, steps, radius, 16, isClosed);
      return new THREE.Mesh(geo, mat);
    }

    // ── Features (positioned geometry) ──
    case "hole": {
      const r = p.radius || 2;
      const depth = p.depth || 20;
      const dir = p.direction || [0, -1, 0];
      const geo = new THREE.CylinderGeometry(r, r, depth, 32);
      const mesh = new THREE.Mesh(geo, mat);
      // Orient along direction
      const dirVec = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
      const up = new THREE.Vector3(0, 1, 0);
      const q = new THREE.Quaternion().setFromUnitVectors(up, dirVec);
      mesh.quaternion.copy(q);
      if (p.position) mesh.position.set(p.position[0], p.position[1], p.position[2]);
      mesh.userData._isSubtractTool = true;
      return mesh;
    }

    case "counterbore": {
      const hr = p.hole_radius || 1.6;
      const br = p.bore_radius || 3;
      const hd = p.hole_depth || 20;
      const bd = p.bore_depth || 3;
      // Build as a lathe profile: narrow hole depth + wider bore at the top
      const holeGeo = new THREE.CylinderGeometry(hr, hr, hd, 32);
      const boreGeo = new THREE.CylinderGeometry(br, br, bd, 32);
      boreGeo.translate(0, (hd - bd) / 2, 0);
      try {
        const holeBrush = new Brush(holeGeo, mat);
        holeBrush.updateMatrixWorld(true);
        const boreBrush = new Brush(boreGeo, mat);
        boreBrush.updateMatrixWorld(true);
        const combined = csgEval.evaluate(holeBrush, boreBrush, ADDITION);
        combined.material = mat;
        const mesh = combined as THREE.Mesh;
        if (p.position) mesh.position.set(p.position[0], p.position[1], p.position[2]);
        mesh.userData._isSubtractTool = true;
        return mesh;
      } catch {
        const mesh = new THREE.Mesh(holeGeo, mat);
        if (p.position) mesh.position.set(p.position[0], p.position[1], p.position[2]);
        mesh.userData._isSubtractTool = true;
        return mesh;
      }
    }

    case "countersink": {
      const hr = p.hole_radius || 1.6;
      const sr = p.sink_radius || 3;
      const hd = p.hole_depth || 20;
      const geo = new THREE.CylinderGeometry(hr, sr, sr - hr, 32);
      const hole = new THREE.CylinderGeometry(hr, hr, hd, 32);
      hole.translate(0, -(hd / 2 - (sr - hr) / 2), 0);
      const mesh = new THREE.Mesh(geo, mat);
      if (p.position) mesh.position.set(p.position[0], p.position[1], p.position[2]);
      mesh.userData._isSubtractTool = true;
      return mesh;
    }

    case "slot": {
      const w = p.width || 5;
      const l = p.length || 20;
      const d = p.depth || 5;
      const r = w / 2;
      const shape = new THREE.Shape();
      shape.moveTo(-l / 2 + r, -r);
      shape.lineTo(l / 2 - r, -r);
      shape.absarc(l / 2 - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
      shape.lineTo(-l / 2 + r, r);
      shape.absarc(-l / 2 + r, 0, r, Math.PI / 2, Math.PI * 1.5, false);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      if (p.position) mesh.position.set(p.position[0], p.position[1], p.position[2]);
      return mesh;
    }

    case "pocket": {
      const w = p.width || 20;
      const l = p.length || 30;
      const d = p.depth_cut || 5;
      const cr = p.corner_radius || 0;
      let shape: THREE.Shape;
      if (cr > 0) {
        shape = new THREE.Shape();
        const hw = w / 2 - cr, hl = l / 2 - cr;
        shape.moveTo(-hw, -hl - cr);
        shape.lineTo(hw, -hl - cr);
        shape.quadraticCurveTo(hw + cr, -hl - cr, hw + cr, -hl);
        shape.lineTo(hw + cr, hl);
        shape.quadraticCurveTo(hw + cr, hl + cr, hw, hl + cr);
        shape.lineTo(-hw, hl + cr);
        shape.quadraticCurveTo(-hw - cr, hl + cr, -hw - cr, hl);
        shape.lineTo(-hw - cr, -hl);
        shape.quadraticCurveTo(-hw - cr, -hl - cr, -hw, -hl - cr);
      } else {
        shape = new THREE.Shape();
        shape.moveTo(-w / 2, -l / 2);
        shape.lineTo(w / 2, -l / 2);
        shape.lineTo(w / 2, l / 2);
        shape.lineTo(-w / 2, l / 2);
        shape.closePath();
      }
      const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      if (p.position) mesh.position.set(p.position[0], p.position[1], p.position[2]);
      return mesh;
    }

    case "boss": {
      const geo = new THREE.CylinderGeometry(p.radius || 5, p.radius || 5, p.height || 5, 32);
      if (p.center === false) geo.translate(0, (p.height || 5) / 2, 0);
      const mesh = new THREE.Mesh(geo, mat);
      if (p.position) mesh.position.set(p.position[0], p.position[1], p.position[2]);
      return mesh;
    }

    case "rib": {
      const geo = new THREE.BoxGeometry(p.width || 2, p.height || 10, p.depth || 20);
      const mesh = new THREE.Mesh(geo, mat);
      if (p.position) mesh.position.set(p.position[0], p.position[1], p.position[2]);
      return mesh;
    }

    case "thread": {
      // Helical thread using TubeGeometry
      const r = p.radius || 5;
      const pitch = p.pitch || 1.5;
      const h = p.height || 10;
      const turns = h / pitch;
      const points: THREE.Vector3[] = [];
      const steps = Math.ceil(turns * 32);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const angle = t * turns * Math.PI * 2;
        points.push(new THREE.Vector3(Math.cos(angle) * r, t * h, Math.sin(angle) * r));
      }
      const curve = new THREE.CatmullRomCurve3(points);
      const threadRadius = pitch * 0.3;
      const geo = new THREE.TubeGeometry(curve, steps * 2, threadRadius, 8, false);
      const mesh = new THREE.Mesh(geo, mat);
      if (p.position) mesh.position.set(p.position[0], p.position[1], p.position[2]);
      return mesh;
    }

    // ── Patterns ──
    case "linear_pattern": {
      const target = meshes[p.target];
      if (!target) return null;
      const dir = new THREE.Vector3(p.direction?.[0] || 1, p.direction?.[1] || 0, p.direction?.[2] || 0);
      const count = p.count || 3;
      const spacing = p.spacing || 10;
      const group = new THREE.Group();
      for (let i = 0; i < count; i++) {
        const clone = target.clone();
        clone.position.add(dir.clone().multiplyScalar(i * spacing));
        clone.userData.cadPart = true;
        group.add(clone);
      }
      // Return first clone; store extras in userData for caller
      const merged = target.clone();
      const extraClones: THREE.Mesh[] = [];
      for (let i = 1; i < count; i++) {
        const clone = target.clone();
        clone.position.add(dir.clone().multiplyScalar(i * spacing));
        clone.userData.cadPart = true;
        clone.userData.opIndex = opIndex;
        extraClones.push(clone);
      }
      merged.userData._extraClones = extraClones;
      return merged;
    }

    case "circular_pattern": {
      const target = meshes[p.target];
      if (!target) return null;
      const axis = new THREE.Vector3(p.axis?.[0] || 0, p.axis?.[1] || 1, p.axis?.[2] || 0).normalize();
      const center = new THREE.Vector3(p.center?.[0] || 0, p.center?.[1] || 0, p.center?.[2] || 0);
      const count = p.count || 4;
      const merged = target.clone();
      const extraClones: THREE.Mesh[] = [];
      for (let i = 1; i < count; i++) {
        const clone = target.clone();
        const angle = (i / count) * Math.PI * 2;
        clone.position.sub(center);
        clone.position.applyAxisAngle(axis, angle);
        clone.position.add(center);
        clone.rotateOnWorldAxis(axis, angle);
        clone.userData.cadPart = true;
        clone.userData.opIndex = opIndex;
        extraClones.push(clone);
      }
      merged.userData._extraClones = extraClones;
      return merged;
    }

    case "mirror_pattern": {
      const target = meshes[p.target];
      if (!target) return null;
      const mirrored = target.clone();
      mirrored.userData.cadPart = true;
      if (p.plane === "YZ") mirrored.scale.x *= -1;
      else if (p.plane === "XZ") mirrored.scale.y *= -1;
      else if (p.plane === "XY") mirrored.scale.z *= -1;
      return mirrored;
    }

    // ── Booleans (real CSG) ──
    case "union": {
      if (!p.targets || p.targets.length < 2) return null;
      try {
        let result: any = null;
        for (let i = 0; i < p.targets.length; i++) {
          const m = meshes[p.targets[i]];
          if (!m) continue;
          const brush = new Brush(m.geometry.clone(), mat);
          brush.position.copy(m.position);
          brush.rotation.copy(m.rotation);
          brush.scale.copy(m.scale);
          brush.updateMatrixWorld(true);
          if (!result) { result = brush; continue; }
          result = csgEval.evaluate(result, brush, ADDITION);
        }
        if (result) {
          result.material = mat;
          // Hide source meshes
          for (const idx of p.targets) {
            const m = meshes[idx];
            if (m && m.parent) m.parent.remove(m);
          }
          return result as THREE.Mesh;
        }
      } catch {
        // Fallback: return first target
        const first = meshes[p.targets[0]];
        return first ? first.clone() : null;
      }
      return null;
    }

    case "subtract": {
      const target = meshes[p.target];
      const tool = meshes[p.tool];
      if (!target || !tool) return target?.clone() || null;
      try {
        const targetBrush = new Brush(target.geometry.clone(), mat);
        targetBrush.position.copy(target.position);
        targetBrush.rotation.copy(target.rotation);
        targetBrush.scale.copy(target.scale);
        targetBrush.updateMatrixWorld(true);
        const toolBrush = new Brush(tool.geometry.clone(), mat);
        toolBrush.position.copy(tool.position);
        toolBrush.rotation.copy(tool.rotation);
        toolBrush.scale.copy(tool.scale);
        toolBrush.updateMatrixWorld(true);
        const result = csgEval.evaluate(targetBrush, toolBrush, SUBTRACTION);
        result.material = mat;
        if (target.parent) target.parent.remove(target);
        if (tool.parent) tool.parent.remove(tool);
        return result as THREE.Mesh;
      } catch {
        if (tool.parent) tool.parent.remove(tool);
        return target.clone();
      }
    }

    case "intersect": {
      if (!p.targets || p.targets.length < 2) return null;
      try {
        let result: any = null;
        for (let i = 0; i < p.targets.length; i++) {
          const m = meshes[p.targets[i]];
          if (!m) continue;
          const brush = new Brush(m.geometry.clone(), mat);
          brush.position.copy(m.position);
          brush.rotation.copy(m.rotation);
          brush.scale.copy(m.scale);
          brush.updateMatrixWorld(true);
          if (!result) { result = brush; continue; }
          result = csgEval.evaluate(result, brush, INTERSECTION);
        }
        if (result) {
          result.material = mat;
          for (const idx of p.targets) {
            const m = meshes[idx];
            if (m && m.parent) m.parent.remove(m);
          }
          return result as THREE.Mesh;
        }
      } catch {
        const first = meshes[p.targets[0]];
        return first ? first.clone() : null;
      }
      return null;
    }

    // ── Transforms ──
    case "translate": {
      const target = meshes[p.target];
      if (target && p.vector) target.position.add(new THREE.Vector3(p.vector[0], p.vector[1], p.vector[2]));
      return null;
    }
    case "rotate": {
      const target = meshes[p.target];
      if (target && p.axis && p.angle !== undefined) {
        target.rotateOnAxis(new THREE.Vector3(p.axis[0], p.axis[1], p.axis[2]).normalize(), (p.angle * Math.PI) / 180);
      }
      return null;
    }
    case "scale": {
      const target = meshes[p.target];
      if (target) {
        if (p.factors) target.scale.set(p.factors[0], p.factors[1], p.factors[2]);
        else if (p.factor) target.scale.multiplyScalar(p.factor);
      }
      return null;
    }
    case "mirror": {
      const target = meshes[p.target];
      if (target) {
        const mirrored = target.clone();
        mirrored.userData.cadPart = true;
        if (p.plane === "YZ") mirrored.scale.x *= -1;
        else if (p.plane === "XZ") mirrored.scale.y *= -1;
        else if (p.plane === "XY") mirrored.scale.z *= -1;
        return mirrored;
      }
      return null;
    }

    // ── Text ──
    case "text_3d": {
      const text = String(p.text || "TEXT");
      const size = p.size || 10;
      const depth = p.height || 2;
      // Render text onto a canvas and project as a raised panel
      const canvas = document.createElement("canvas");
      const px = Math.ceil(size * 12);
      canvas.width  = Math.max(64, px * text.length);
      canvas.height = Math.max(64, px);
      const ctx2d = canvas.getContext("2d")!;
      ctx2d.fillStyle = "#222222";
      ctx2d.fillRect(0, 0, canvas.width, canvas.height);
      ctx2d.fillStyle = "#ffffff";
      ctx2d.font = `bold ${px * 0.75}px monospace`;
      ctx2d.textBaseline = "middle";
      ctx2d.textAlign = "center";
      ctx2d.fillText(text, canvas.width / 2, canvas.height / 2);
      const texture = new THREE.CanvasTexture(canvas);
      const aspect = canvas.width / canvas.height;
      const panelW = size * aspect;
      const geo = new THREE.BoxGeometry(panelW, size, depth);
      const textMat = new THREE.MeshStandardMaterial({
        map: texture,
        metalness: mat.metalness,
        roughness: mat.roughness,
        color: mat.color,
      });
      const mesh = new THREE.Mesh(geo, textMat);
      if (p.position) mesh.position.set(p.position[0], p.position[1], p.position[2]);
      return mesh;
    }

    // ── Fillet: re-create target as rounded_box using its bounding box ──
    case "fillet": {
      const target = meshes[p.target];
      if (!target) return null;
      const radius = Math.max(0.01, p.radius || 1);
      const bbox = new THREE.Box3().setFromObject(target);
      const sz = bbox.getSize(new THREE.Vector3());
      const worldCenter = bbox.getCenter(new THREE.Vector3());
      const w = sz.x, h = sz.y, d = sz.z;
      const r = Math.min(radius, Math.min(w, h, d) / 2 - 0.01);
      if (r <= 0) return target;
      const hw = w / 2 - r, hd2 = d / 2 - r;
      const shape = new THREE.Shape();
      shape.moveTo(-hw, -(hd2 + r));
      shape.lineTo( hw, -(hd2 + r));
      shape.quadraticCurveTo( hw + r, -(hd2 + r),  hw + r, -hd2);
      shape.lineTo( hw + r,  hd2);
      shape.quadraticCurveTo( hw + r,  hd2 + r,  hw,  hd2 + r);
      shape.lineTo(-hw,  hd2 + r);
      shape.quadraticCurveTo(-(hw + r),  hd2 + r, -(hw + r),  hd2);
      shape.lineTo(-(hw + r), -hd2);
      shape.quadraticCurveTo(-(hw + r), -(hd2 + r), -hw, -(hd2 + r));
      shape.closePath();
      // Build geometry centered at local origin (not at worldCenter) so that
      // setting mesh.position = worldCenter doesn't cause a double-offset.
      const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, -h / 2, 0);   // center in Y; XZ is already symmetric around origin
      const filletMesh = new THREE.Mesh(geo, (target.material as THREE.Material) || mat);
      filletMesh.position.copy(worldCenter);   // world-space center, not target.position
      filletMesh.rotation.copy(target.rotation);
      if (target.parent) target.parent.remove(target);
      return filletMesh;
    }

    // ── Chamfer: re-create target with flat-cut corners ──
    case "chamfer": {
      const target = meshes[p.target];
      if (!target) return null;
      const cSize = Math.max(0.01, p.size || 1);
      const bbox = new THREE.Box3().setFromObject(target);
      const sz = bbox.getSize(new THREE.Vector3());
      const worldCenter = bbox.getCenter(new THREE.Vector3());
      const w = sz.x, h = sz.y, d = sz.z;
      const c = Math.min(cSize, Math.min(w, h, d) / 2 - 0.01);
      if (c <= 0) return target;
      const hw = w / 2 - c, hd2 = d / 2 - c;
      const shape = new THREE.Shape();
      shape.moveTo(-hw, -(hd2 + c));
      shape.lineTo( hw, -(hd2 + c));
      shape.lineTo( hw + c, -hd2);
      shape.lineTo( hw + c,  hd2);
      shape.lineTo( hw,  hd2 + c);
      shape.lineTo(-hw,  hd2 + c);
      shape.lineTo(-(hw + c),  hd2);
      shape.lineTo(-(hw + c), -hd2);
      shape.closePath();
      // Bevel the top/bottom edges too; geo built around local origin (no double-offset)
      const extDepth = Math.max(0.01, h - 2 * c);
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: extDepth,
        bevelEnabled: true,
        bevelThickness: c,
        bevelSize: c,
        bevelSegments: 1,
      });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, -h / 2, 0);   // center Y at local origin; XZ already symmetric
      const chamferMesh = new THREE.Mesh(geo, (target.material as THREE.Material) || mat);
      chamferMesh.position.copy(worldCenter);   // world-space center, not target.position
      chamferMesh.rotation.copy(target.rotation);
      if (target.parent) target.parent.remove(target);
      return chamferMesh;
    }

    // ── Shell: hollow the target using CSG subtraction of a vertex-scaled inner copy ──
    case "shell": {
      const target = meshes[p.target];
      if (!target) return null;
      const thickness = Math.max(0.1, p.thickness || 2);
      const openFaces = (p.open_faces || []) as string[];

      try {
        target.updateMatrixWorld(true);
        // Bake world transform into geometry so CSG works in world space
        const targetGeo = target.geometry.clone();
        targetGeo.applyMatrix4(target.matrixWorld);

        // Bounding box of the now world-space geometry
        const bbox = new THREE.Box3().setFromBufferAttribute(
          targetGeo.getAttribute("position") as THREE.BufferAttribute
        );
        const sz  = bbox.getSize(new THREE.Vector3());
        const geoCenter = bbox.getCenter(new THREE.Vector3());

        const hasTop    = openFaces.some(f => f === "top");
        const hasBottom = openFaces.some(f => f === "bottom");
        const hasLeft   = openFaces.some(f => f === "left");
        const hasRight  = openFaces.some(f => f === "right");
        const hasFront  = openFaces.some(f => f === "front");
        const hasBack   = openFaces.some(f => f === "back");

        // Scale factors: 2×thickness on fully-closed axes, 1×thickness on half-open
        const scaleX = (hasLeft || hasRight)
          ? 1 : Math.max(0.01, 1 - (2 * thickness) / Math.max(0.1, sz.x));
        const scaleY = (hasTop && hasBottom)
          ? 1
          : (hasTop || hasBottom)
          ? Math.max(0.01, 1 - thickness / Math.max(0.1, sz.y))
          : Math.max(0.01, 1 - (2 * thickness) / Math.max(0.1, sz.y));
        const scaleZ = (hasFront || hasBack)
          ? 1 : Math.max(0.01, 1 - (2 * thickness) / Math.max(0.1, sz.z));

        // For open top: shift inner geometry upward by t/2 so it extends through the
        // top face of the outer shell, leaving the top fully open.
        const yShift = (hasTop && !hasBottom) ? thickness / 2 : 0;

        // Scale vertex positions directly around geoCenter — this avoids the bug
        // where applying scale as a brush transform would scale around (0,0,0) rather
        // than the geometry's centroid, causing misalignment on positioned objects.
        const innerGeo = targetGeo.clone();
        const posAttr = innerGeo.getAttribute("position") as THREE.BufferAttribute;
        for (let vi = 0; vi < posAttr.count; vi++) {
          posAttr.setXYZ(
            vi,
            geoCenter.x + (posAttr.getX(vi) - geoCenter.x) * scaleX,
            geoCenter.y + (posAttr.getY(vi) - geoCenter.y) * scaleY + yShift,
            geoCenter.z + (posAttr.getZ(vi) - geoCenter.z) * scaleZ,
          );
        }
        posAttr.needsUpdate = true;
        innerGeo.computeVertexNormals();

        const outerBrush = new Brush(targetGeo, mat);
        outerBrush.updateMatrixWorld(true);
        const innerBrush = new Brush(innerGeo, mat);
        innerBrush.updateMatrixWorld(true);

        const result = csgEval.evaluate(outerBrush, innerBrush, SUBTRACTION);
        result.material = (target.material as THREE.Material) || mat;
        if (target.parent) target.parent.remove(target);
        return result as THREE.Mesh;
      } catch {
        return target;
      }
    }

    default:
      return null;
  }
}

function applyTransform(mesh: THREE.Mesh, transform: any) {
  if (!transform) return;
  if (transform.position) {
    mesh.position.set(transform.position[0], transform.position[1], transform.position[2]);
  }
  if (transform.rotation) {
    if (transform.rotation.axis && transform.rotation.angle !== undefined) {
      const axis = new THREE.Vector3(transform.rotation.axis[0], transform.rotation.axis[1], transform.rotation.axis[2]).normalize();
      mesh.rotateOnAxis(axis, (transform.rotation.angle * Math.PI) / 180);
    }
  }
  if (transform.scale) {
    if (Array.isArray(transform.scale)) mesh.scale.set(transform.scale[0], transform.scale[1], transform.scale[2]);
    else mesh.scale.multiplyScalar(transform.scale);
  }
}

function fitCameraToScene(scene: THREE.Scene, camera: THREE.PerspectiveCamera, controls?: OrbitControls | null) {
  const box = new THREE.Box3();
  scene.traverse((obj) => { if (obj instanceof THREE.Mesh && obj.userData.cadPart) box.expandByObject(obj); });
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  const dist = maxDim * 2;
  camera.position.set(center.x + dist * 0.7, center.y + dist * 0.5, center.z + dist * 0.7);
  camera.lookAt(center);
  camera.near = Math.max(0.1, dist * 0.01);
  camera.far = dist * 20;
  camera.updateProjectionMatrix();
  if (controls) {
    controls.target.copy(center);
    controls.update();
  }
}

// Simple 2D convex hull (Graham scan)
function convexHull2D(points: number[][]): number[][] {
  if (points.length < 3) return points;
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: number[][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: number[][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}
