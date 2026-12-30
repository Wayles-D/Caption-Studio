/**
 * DRAWING A 3D THING (V2.9.121), with three.js on this device's graphics chip.
 * What it is made of and how it stands come from shared/motionStudio/solid.js;
 * this turns that into shapes, materials and light. Loaded only when a project
 * has something 3D in it (../components/solidSource.js).
 *
 * Everything is built 100 units big; the camera, not the thing, takes its size.
 */
import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { solidEye, solidOutline, LAPTOP } from '../../../shared/motionStudio/solid.js';
import { solidness, traceMask } from './outline.js';

const rad = (d) => (d * Math.PI) / 180;
const svg = new SVGLoader();
/** The largest picture ever drawn of one, on its longest side. */
export const MOST_PIXELS = 2048;

/** The outline (y down) cut out `depth` thick with its edges rounded, standing on its middle. */
function extrude(d, depth, edge, detail = 16) {
  const { paths } = svg.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`);
  const shapes = paths.flatMap((p) => p.toShapes());
  if (!shapes.length) return null;
  const bevel = Math.min(edge, depth * 0.45);
  let g = new THREE.ExtrudeGeometry(shapes, { depth: Math.max(0.01, depth - bevel * 2), curveSegments: detail, bevelEnabled: bevel > 0.01, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 5 });
  g.translate(0, 0, -depth / 2 + bevel);
  // Paths point down, space points up: turned over, each triangle put the right way round again.
  const p = g.attributes.position; const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i += 3) {
    const [bx, by, bz] = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)];
    p.setY(i, -p.getY(i)); p.setXYZ(i + 1, p.getX(i + 2), -p.getY(i + 2), p.getZ(i + 2)); p.setXYZ(i + 2, bx, -by, bz);
  }
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), p.getY(i));
  g = toCreasedNormals(g, 0.6);
  return g;
}

const roundRect = (w, h, r) => { const x = w / 2; const y = h / 2; return `M${-x + r} ${-y}H${x - r}A${r} ${r} 0 0 1 ${x} ${-y + r}V${y - r}A${r} ${r} 0 0 1 ${x - r} ${y}H${-x + r}A${r} ${r} 0 0 1 ${-x} ${y - r}V${-y + r}A${r} ${r} 0 0 1 ${-x + r} ${-y}Z`; };
const flat = (d) => { const g = new THREE.ShapeGeometry(svg.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`).paths.flatMap((p) => p.toShapes()), 12); return g; };
/** Texture places from 0 to 1 across w × h, the way up it is seen. */
const spread = (g, w, h) => { const p = g.attributes.position; const uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5); return g; };

function canvasOf(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
function textureOf(canvas, renderer) {
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); return t;
}
/** A picture filling w × h, cropped like the rest of the app. */
function covered(pic, w, h) {
  const k = Math.min(1536 / Math.max(w, h), Math.max(pic.width / w, pic.height / h)); const c = canvasOf(w * k, h * k); const x = c.getContext('2d');
  const q = Math.max(c.width / pic.width, c.height / pic.height); x.imageSmoothingQuality = 'high';
  x.drawImage(pic.image, (c.width - pic.width * q) / 2, (c.height - pic.height * q) / 2, pic.width * q, pic.height * q);
  return c;
}
/** What a screen shows until a picture is chosen. */
function blankScreen(w, h) {
  const c = canvasOf(w * 8, h * 8); const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, c.width, c.height);
  g.addColorStop(0, '#4A3DFF'); g.addColorStop(1, '#FF6A1F'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); return c;
}

/** The room it stands in: what shiny things reflect. */
function room(renderer) {
  const r = new THREE.Scene(); r.background = new THREE.Color(0x3a3d45);
  const panel = (x, y, z, w, h, c, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); r.add(m); };
  panel(0, 70, 10, 90, 60, 0xffffff, 3.2); panel(-70, 15, 30, 26, 90, 0xfff3e6, 3.5); panel(75, 5, 25, 18, 90, 0xe6f0ff, 3); panel(0, -8, 90, 120, 14, 0xffffff, 1.6); panel(0, -70, 0, 160, 160, 0x15161a, 1); panel(20, 25, -80, 80, 30, 0xffffff, 2);
  const pm = new THREE.PMREMGenerator(renderer); const t = pm.fromScene(r, 0.03).texture; pm.dispose();
  r.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return t;
}

/** One surface in a look. `own` = a picture keeps its colours, so it is lit softly. */
function surface(look, colour, { map = null } = {}) {
  const color = map ? new THREE.Color(0xffffff) : new THREE.Color(colour);
  if (look === 'glow') return new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveMap: map, emissiveIntensity: 1, roughness: 0.6 });
  // A picture keeps its own colours: part of it is simply as bright as it is, the rest takes the light.
  const o = map ? { color: color.setScalar(0.62), map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.42 } : { color, map };
  if (look === 'matte') return new THREE.MeshStandardMaterial({ ...o, roughness: 0.95, metalness: 0, envMapIntensity: 0.85 });
  if (look === 'metal') return new THREE.MeshStandardMaterial({ ...o, roughness: 0.16, metalness: 1, envMapIntensity: 1.25 });
  if (look === 'glass') {
    const m = new THREE.MeshPhysicalMaterial({ ...o, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: map ? 0.75 : 0.26, side: THREE.DoubleSide, envMapIntensity: 1.5, premultipliedAlpha: false });
    // What shines on glass is seen in full, however see-through the glass is.
    m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
      float shine = max(max(totalSpecular.r, totalSpecular.g), totalSpecular.b); float rim = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.5);
      gl_FragColor.a = clamp(opacity + shine * 0.8 + rim * 0.55, 0.0, 1.0);`); };
    return m;
  }
  return new THREE.MeshPhysicalMaterial({ ...o, roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1 });
}

export function createSolidRenderer() {
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Keeps the colours that were picked: only what is brighter than white is brought back.
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.setClearColor(0, 0); renderer.autoClear = false;
  const scene = new THREE.Scene(); scene.environment = room(renderer); scene.environmentIntensity = 0.78;
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 1000);
  const sun = new THREE.DirectionalLight(0xffffff, 2.5); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.4; sun.shadow.radius = 3; scene.add(sun, sun.target);
  const built = new Map(); let lost = false; let lastKey = null; let last = null;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });

  const drop = (b) => { b.root.traverse((o) => { o.geometry?.dispose(); [o.material].flat().filter(Boolean).forEach((m) => { m.map?.dispose(); m.emissiveMap?.dispose(); m.dispose(); }); }); };

  /** The thing itself: { root, pieces: [Object3D placed by the pose], lid } */
  function build(s, layout, pic) {
    const root = new THREE.Group(); const pieces = []; const lit = (m) => { m.castShadow = s.look !== 'glass' && s.look !== 'glow'; m.receiveShadow = m.castShadow; return m; };
    const add = (geometry, material, p = { x: 0, y: 0 }) => { const g = new THREE.Group(); g.position.set(p.x, p.y, 0); if (geometry) g.add(lit(new THREE.Mesh(geometry, material))); root.add(g); pieces.push(g); return g; };
    const picture = (w, h) => textureOf(pic ? covered(pic, w, h) : blankScreen(w, h), renderer);
    const screen = (d, w, h) => new THREE.Mesh(spread(flat(d), w, h), new THREE.MeshBasicMaterial({ map: picture(w, h), toneMapped: false }));
    let lid = null;
    if (s.type === 'text') {
      const face = surface(s.look, s.color); const side = surface(s.look, s.side);
      // A light font has thin strokes: its edges are rounded less, or they would meet.
      const edge = Math.min(s.edge, Number(s.weight) >= 600 ? 5 : 1.6);
      const cut = new Map();
      layout.pieces.forEach((p) => { if (!cut.has(p.d)) cut.set(p.d, extrude(p.d, layout.d, edge)); add(cut.get(p.d), [face, side], p); });
    } else if (s.type === 'picture') {
      const { w, h } = layout; let d = ''; let map = null; let crop = [0, 0, 1]; const edge = Math.min(s.edge, 2);
      if (pic) {
        const k = Math.min(1, 560 / Math.max(pic.width, pic.height)); const c = canvasOf(pic.width * k, pic.height * k); const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(pic.image, 0, 0, c.width, c.height);
        const { mask, cutOut } = solidness(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, s.cut);
        if (cutOut) {
          const f = w / c.width; const line = traceMask(mask, c.width, c.height, { short: Math.max(1.5, (edge * 1.3) / f) }); const spots = [...line.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((q) => [(Number(q[1]) + 0.5) * f - w / 2, (Number(q[2]) + 0.5) * f - h / 2]);
          if (spots.length) {
            // The empty room round a logo is left out: it fills its size and turns round its own middle.
            const [xs, ys] = [0, 1].map((n) => spots.map((q) => q[n])); const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
            crop = [(l + r) / 2, (t + b) / 2, Math.min(w / (r - l || 1), h / (b - t || 1), 20)]; let i = 0;
            d = line.replace(/-?[\d.]+ -?[\d.]+/g, () => { const q = spots[i++]; return `${((q[0] - crop[0]) * crop[2]).toFixed(3)} ${((q[1] - crop[1]) * crop[2]).toFixed(3)}`; });
          }
        }
        const q = Math.min(1, 1536 / Math.max(pic.width, pic.height)); const full = canvasOf(pic.width * q, pic.height * q); const y = full.getContext('2d');
        y.drawImage(pic.image, 0, 0, full.width, full.height);
        // Its colours reach a little past its own edge, so no dark line shows there.
        for (let i = 0; i < 4; i++) y.drawImage(full, 0, 0);
        y.globalCompositeOperation = 'destination-over'; y.fillStyle = s.side; y.fillRect(0, 0, full.width, full.height);
        map = textureOf(full, renderer);
      } else map = textureOf(blankScreen(w, h), renderer);
      const g = extrude(d || roundRect(w, h, Math.min(w, h) * 0.04), layout.d, edge, 8);
      if (g) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) g.attributes.uv.setXY(i, (p.getX(i) / crop[2] + crop[0]) / w + 0.5, (p.getY(i) / crop[2] - crop[1]) / h + 0.5); }
      add(g, [surface(s.look, s.color, { map }), surface(s.look, s.side)]);
    } else if (s.type === 'phone') {
      const { w, h } = layout; const g = add(extrude(roundRect(w, h, 8), 5, 1.1, 20), [surface('glossy', s.color), surface('metal', s.side)]);
      const show = screen(roundRect(w - 2.6, h - 2.6, 6.8), w - 2.6, h - 2.6); show.position.z = 2.53; g.add(show);
      const eye = new THREE.Mesh(flat(roundRect(12, 3.4, 1.69)), new THREE.MeshBasicMaterial({ color: 0x050506 })); eye.position.set(0, h / 2 - 5, 2.56); g.add(eye);
      const bump = lit(new THREE.Mesh(extrude(roundRect(20, 20, 5.5), 1.6, 0.6), [surface('glossy', s.color), surface('glossy', s.color)])); bump.position.set(-w / 2 + 13, h / 2 - 13, -3); g.add(bump);
      for (const [x, y] of [[-4.4, 4.4], [-4.4, -4.4], [4.4, 0]]) { const lens = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 1.4, 40), surface('glossy', '#0A0B10')); lens.rotation.x = Math.PI / 2; lens.position.set(-w / 2 + 13 + x, h / 2 - 13 + y, -4); g.add(lens); }
      for (const [x, y, l] of [[w / 2, 16, 12], [-w / 2, 20, 7], [-w / 2, 10, 7]]) { const b = lit(new THREE.Mesh(new RoundedBoxGeometry(1, l, 1.7, 3, 0.4), surface('metal', s.side))); b.position.set(x, y, 0); g.add(b); }
    } else if (s.type === 'laptop') {
      const L = LAPTOP; const metal = surface('metal', s.side); metal.roughness = 0.38; const g = add(null);
      const base = lit(new THREE.Mesh(new RoundedBoxGeometry(L.w, L.thick, L.base, 5, 1.1), metal)); base.position.set(0, L.hingeY, L.hingeZ + L.base / 2); g.add(base);
      const top = L.hingeY + L.thick / 2; const lay = (d, m, z, y = 0.03) => { const p = new THREE.Mesh(flat(d), m); p.rotation.x = -Math.PI / 2; p.position.set(0, top + y, L.hingeZ + z); p.receiveShadow = true; g.add(p); };
      lay(roundRect(86, 30, 2), surface('matte', '#15171C'), 24); lay(roundRect(34, 21, 2), new THREE.MeshStandardMaterial({ color: new THREE.Color(s.side).multiplyScalar(0.82), roughness: 0.5, metalness: 0.7 }), 54);
      const keys = new THREE.InstancedMesh(new RoundedBoxGeometry(5, 0.7, 4.7, 2, 0.3), surface('matte', '#2A2D35'), 5 * 14); const m = new THREE.Matrix4();
      for (let r = 0; r < 5; r++) for (let c = 0; c < 14; c++) keys.setMatrixAt(r * 14 + c, m.makeTranslation(-39 + c * 6, top + 0.35, L.hingeZ + 12.2 + r * 5.8));
      g.add(keys);
      lid = new THREE.Group(); lid.position.set(0, L.hingeY + L.thick, L.hingeZ); const shell = lit(new THREE.Mesh(new RoundedBoxGeometry(L.w, L.thick, L.lid, 5, 1.1), metal)); shell.position.z = L.lid / 2; lid.add(shell);
      const face = (d, material, y) => { const p = new THREE.Mesh(flat(d), material); p.rotation.x = Math.PI / 2; p.position.set(0, -L.thick / 2 - y, L.lid / 2); lid.add(p); return p; };
      face(roundRect(L.w - 1.6, L.lid - 1.6, 1.6), surface('matte', '#08090C'), 0.03);
      const show = screen(roundRect(L.w - 5, L.lid - 5, 0.8), L.w - 5, L.lid - 5); show.rotation.x = Math.PI / 2; show.position.set(0, -L.thick / 2 - 0.08, L.lid / 2); lid.add(show); g.add(lid);
    } else {
      const m = surface(s.look, s.color); const { w, h, d } = layout;
      if (s.shape === 'ball') add(new THREE.SphereGeometry(50, 96, 64), m);
      else if (s.shape === 'box') add(new RoundedBoxGeometry(w, h, d, 6, Math.min(12, s.edge * 1.6, d * 0.45)), m);
      else if (s.shape === 'donut') add(new THREE.TorusGeometry(34, 16, 48, 120), m);
      else if (s.shape === 'ring') add(new THREE.TorusGeometry(44, 6, 40, 140), m);
      else if (s.shape === 'cone') add(new THREE.ConeGeometry(45, 100, 96), m);
      else if (s.shape === 'gem') { const g = new THREE.IcosahedronGeometry(50, 0); m.flatShading = true; add(g, m); }
      else if (s.shape === 'pill') { const g = new THREE.CapsuleGeometry(21, 58, 24, 64); g.rotateZ(Math.PI / 2); add(g, m); }
      else add(extrude(s.shape === 'coin' ? roundRect(100, 100, 49.99) : solidOutline(s), d, Math.min(s.edge, 6), 32), [m, surface(s.look, s.side)]);
    }
    return { root, pieces, lid };
  }

  const keyOf = (s, layout, picKey) => JSON.stringify([s.type, s.look, s.color, s.side, s.edge, layout.d, s.type === 'text' ? [s.content, s.font, s.weight, s.tracking, s.lineHeight, s.align] : [s.shape, s.d, s.ratio, s.cut, picKey]]);

  /**
   * Draws it into this canvas's top-left corner, `w` × `h` scene pixels of
   * space round its middle at `scale` pixels to one. Returns where it is on the canvas.
   */
  function draw({ solid: s, layout, pose, box, scale, picture = null, pictureKey = '' }) {
    if (lost || renderer.getContext().isContextLost()) { lost = true; return null; }
    const k = Math.min(scale, MOST_PIXELS / Math.max(box.w, box.h)); const pw = Math.max(2, Math.ceil(box.w * k)); const ph = Math.max(2, Math.ceil(box.h * k));
    const key = keyOf(s, layout, picture ? pictureKey : '');
    const full = JSON.stringify([key, s.size, s.light, s.open, pose, pw, ph, box.w]);
    if (full === lastKey) return last;
    let b = built.get(key);
    if (!b) {
      b = build(s, layout, picture); built.set(key, b);
      if (built.size > 24) { const [oldest, was] = built.entries().next().value; drop(was); built.delete(oldest); }
    } else { built.delete(key); built.set(key, b); }
    const u = 100 / s.size; const reach = Math.max(layout.w, layout.h, layout.d);
    b.root.rotation.set(rad(pose.tilt), rad(pose.turn), rad(pose.roll)); b.root.position.set(0, pose.y * u, 0); b.root.scale.setScalar(pose.scale);
    b.pieces.forEach((g, i) => { const l = pose.letters[i] || pose.letters[0]; g.rotation.set(rad(l.rx), rad(l.ry), 0, 'YXZ'); g.scale.set(l.s, l.s, l.s * pose.thick); });
    if (b.lid) b.lid.rotation.x = -rad(s.open);
    const a = rad(s.light); sun.position.set(Math.sin(a) * reach * 1.6, reach * 1.5, Math.cos(a) * reach * 1.6 + reach * 0.3);
    const c = sun.shadow.camera; const span = reach * 0.95; if (c.right !== span) { c.left = c.bottom = -span; c.right = c.top = span; c.near = reach * 0.2; c.far = reach * 5; c.updateProjectionMatrix(); }
    const eye = solidEye(s, layout) * u; camera.position.z = eye; camera.near = eye * 0.08; camera.far = eye * 4; camera.fov = (2 * Math.atan((ph / k) * u / 2 / eye) * 180) / Math.PI; camera.aspect = pw / ph; camera.updateProjectionMatrix();
    if (canvas.width < pw || canvas.height < ph) renderer.setSize(Math.max(canvas.width, pw), Math.max(canvas.height, ph), false);
    renderer.setScissorTest(true); renderer.setViewport(0, canvas.height - ph, pw, ph); // Cleared a little past its edges, or a line of the picture before would show there.
    renderer.setScissor(0, canvas.height - ph - 4, pw + 4, ph + 4); scene.add(b.root); renderer.clear(); renderer.render(scene, camera); scene.remove(b.root);
    lastKey = full; last = { image: canvas, sx: 0, sy: 0, sw: pw, sh: ph, w: pw / k, h: ph / k };
    return last;
  }

  return { draw, canvas, lost: () => lost, dispose: () => { built.forEach(drop); built.clear(); renderer.dispose(); renderer.forceContextLoss(); } };
}
