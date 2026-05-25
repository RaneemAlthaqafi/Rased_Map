"use client";

/**
 * Rased Intelligence Lens — a cinematic 3D port-pulse surface.
 *
 * A tilted dark-glass plate carrying a stylized Saudi outline, glowing port
 * nodes, breathing route arcs with flowing data packets, vertical telemetry
 * beams over tier-1 ports, and an ambient drifting particle field. Boots up
 * with a staggered intro sequence and a camera dolly. Pointer-reactive but
 * lives only inside the login mission aside; the form is never overlapped.
 */

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { PortSeed } from "@/features/rased/data/ports";

interface Props {
  ports: PortSeed[];
}

const BOUNDS = {
  minLat: 16,
  maxLat: 32,
  minLng: 34.5,
  maxLng: 56.5,
};

const PLATE_W = 3.4;
const PLATE_H = 2.5;

const SAUDI_OUTLINE: Array<readonly [number, number]> = [
  [34.7, 29.3], [37.0, 29.7], [37.7, 30.8], [38.6, 31.7],
  [42.0, 31.55], [46.4, 31.45], [48.5, 29.5], [49.6, 27.9],
  [50.1, 26.4], [50.6, 25.3], [51.4, 24.3], [52.1, 23.0],
  [54.6, 22.55], [55.7, 19.6], [52.4, 18.5], [48.0, 18.7],
  [46.4, 17.3], [44.0, 17.4], [43.0, 16.6], [42.0, 16.4],
  [41.4, 18.6], [40.1, 20.6], [38.7, 22.7], [37.4, 25.0],
  [36.5, 27.6], [35.1, 28.6],
];

const ROUTE_PAIRS: Array<readonly [string, string]> = [
  ["51", "31"],
  ["83", "66"],
  ["95", "48"],
  ["44", "41"],
];

const TIER_COLOR: Record<string, number> = {
  tier1: 0x6dffcf,
  tier2: 0x4fbbbd,
  tier3: 0xfabb33,
};

const TIER_APPEAR: Record<string, number> = {
  tier1: 0.28,
  tier2: 0.42,
  tier3: 0.54,
};

function project(lng: number, lat: number) {
  const nx = (lng - BOUNDS.minLng) / (BOUNDS.maxLng - BOUNDS.minLng);
  const ny = (lat - BOUNDS.minLat) / (BOUNDS.maxLat - BOUNDS.minLat);
  return { x: (nx - 0.5) * PLATE_W, y: (ny - 0.5) * PLATE_H };
}

function smoothstep01(edge0: number, edge1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function makeRadialTexture(stops: Array<[number, string]>, size = 128): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [stop, color] of stops) g.addColorStop(stop, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBeamTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const w = 32;
  const h = 256;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  const vGrad = ctx.createLinearGradient(0, h, 0, 0);
  vGrad.addColorStop(0.0, "rgba(255, 255, 255, 0.95)");
  vGrad.addColorStop(0.14, "rgba(186, 255, 232, 0.55)");
  vGrad.addColorStop(0.55, "rgba(109, 255, 207, 0.16)");
  vGrad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = "destination-in";
  const hGrad = ctx.createLinearGradient(0, 0, w, 0);
  hGrad.addColorStop(0.0, "rgba(0,0,0,0)");
  hGrad.addColorStop(0.5, "rgba(0,0,0,1)");
  hGrad.addColorStop(1.0, "rgba(0,0,0,0)");
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function detectWebGL(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl") || c.getContext("experimental-webgl");
    return Boolean(gl);
  } catch {
    return false;
  }
}

export default function RasedLoginHolographicMap({ ports }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    if (!detectWebGL()) {
      setSupported(false);
      return;
    }

    const container = containerRef.current;
    if (!container) return;

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = reducedMotionQuery.matches;
    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
    };
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
    } catch {
      setSupported(false);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);

    const rect0 = container.getBoundingClientRect();
    let width = Math.max(1, rect0.width);
    let height = Math.max(1, rect0.height);
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 50);
    const CAM_Z_START = 8.6;
    const CAM_Z_END = 5.5;
    camera.position.set(0, 0, CAM_Z_START);
    camera.lookAt(0, 0, 0);

    const holo = new THREE.Group();
    holo.rotation.x = -0.6;
    scene.add(holo);

    // ----- shader plate -----
    const cursorUv = { value: new THREE.Vector2(0.5, 0.5) };
    const timeU = { value: 0 };
    const intensityU = { value: 0 };
    const introU = { value: 0 };

    const plateGeom = new THREE.PlaneGeometry(PLATE_W * 1.22, PLATE_H * 1.22, 1, 1);
    const plateMat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: { uCursor: cursorUv, uTime: timeU, uIntensity: intensityU, uIntro: introU },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        varying vec2 vUv;
        uniform vec2 uCursor;
        uniform float uTime;
        uniform float uIntensity;
        uniform float uIntro;

        void main() {
          vec2 p = vUv;

          vec2 g = abs(fract(p * 16.0) - 0.5);
          float fineGrid = 1.0 - smoothstep(0.46, 0.5, max(g.x, g.y));

          vec2 g2 = abs(fract(p * 2.0) - 0.5);
          float majorGrid = 1.0 - smoothstep(0.49, 0.5, max(g2.x, g2.y));

          float vig = 1.0 - smoothstep(0.32, 0.86, distance(p, vec2(0.5)));

          float dCursor = length(p - uCursor);
          float spot = exp(-dCursor * 5.0) * (0.55 + uIntensity * 0.4);
          float spotRing = exp(-pow((dCursor - 0.12) * 16.0, 2.0)) * 0.18;

          float radial = distance(p, vec2(0.5));
          float scan = sin((radial - uTime * 0.04) * 55.0);
          float scanGlow = pow(max(scan, 0.0), 28.0) * 0.10;

          // Intro sweep — a soft bright wave that washes across once.
          float introSweep = exp(-pow((p.y - uIntro * 1.6) * 4.0, 2.0)) * (1.0 - uIntro) * 0.55;

          vec3 baseLow = vec3(0.010, 0.058, 0.072);
          vec3 baseHi  = vec3(0.030, 0.140, 0.165);
          vec3 base = mix(baseLow, baseHi, vig);

          vec3 gridCol  = vec3(0.21, 0.42, 0.45) * fineGrid * 0.085;
          vec3 majorCol = vec3(0.26, 0.65, 0.62) * majorGrid * 0.30;
          vec3 spotCol  = vec3(0.45, 0.95, 0.85) * spot;
          vec3 ringCol  = vec3(0.40, 0.90, 0.78) * spotRing;
          vec3 scanCol  = vec3(0.18, 0.55, 0.50) * scanGlow;
          vec3 sweepCol = vec3(0.42, 0.95, 0.82) * introSweep;

          vec3 col = base + gridCol + majorCol + spotCol + ringCol + scanCol + sweepCol;
          float a = clamp(vig * 0.88 + spot * 0.30 + scanGlow + introSweep, 0.0, 1.0);

          gl_FragColor = vec4(col * uIntro, a * uIntro);
        }
      `,
    });
    const plate = new THREE.Mesh(plateGeom, plateMat);
    plate.position.z = -0.02;
    holo.add(plate);

    // ----- Saudi outline -----
    const outlinePts = SAUDI_OUTLINE.map(([lng, lat]) => {
      const p = project(lng, lat);
      return new THREE.Vector3(p.x, p.y, 0.02);
    });
    outlinePts.push(outlinePts[0].clone());

    const outlineGeom = new THREE.BufferGeometry().setFromPoints(outlinePts);

    const outlineHaloMat = new THREE.LineBasicMaterial({
      color: 0x6dffcf,
      transparent: true,
      opacity: 0,
    });
    const outlineHalo = new THREE.Line(outlineGeom, outlineHaloMat);
    outlineHalo.scale.set(1.045, 1.045, 1);
    holo.add(outlineHalo);

    const outlineMat = new THREE.LineBasicMaterial({
      color: 0x6dffcf,
      transparent: true,
      opacity: 0,
    });
    const outline = new THREE.Line(outlineGeom, outlineMat);
    holo.add(outline);

    const shape = new THREE.Shape();
    SAUDI_OUTLINE.forEach(([lng, lat], i) => {
      const p = project(lng, lat);
      if (i === 0) shape.moveTo(p.x, p.y);
      else shape.lineTo(p.x, p.y);
    });
    const territoryGeom = new THREE.ShapeGeometry(shape);
    const territoryMat = new THREE.MeshBasicMaterial({
      color: 0x4fbbbd,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const territory = new THREE.Mesh(territoryGeom, territoryMat);
    territory.position.z = 0.01;
    holo.add(territory);

    // ----- shared textures -----
    const glowTex = makeRadialTexture([
      [0.0, "rgba(255,255,255,1)"],
      [0.18, "rgba(186,255,232,0.9)"],
      [0.45, "rgba(109,255,207,0.32)"],
      [0.85, "rgba(79,187,189,0.04)"],
      [1.0, "rgba(0,0,0,0)"],
    ]);
    const scanTex = makeRadialTexture(
      [
        [0.0, "rgba(160,255,220,0.65)"],
        [0.32, "rgba(79,187,189,0.20)"],
        [0.78, "rgba(79,187,189,0.025)"],
        [1.0, "rgba(0,0,0,0)"],
      ],
      256
    );
    const beamTex = makeBeamTexture();

    // ----- routes -----
    type RouteEntry = {
      line: THREE.Line;
      mat: THREE.LineBasicMaterial;
      phase: number;
      curve: THREE.CatmullRomCurve3;
      color: number;
      appearAt: number;
      baseOpacity: number;
    };
    const routeEntries: RouteEntry[] = [];

    ROUTE_PAIRS.forEach(([a, b], i) => {
      const pa = ports.find((p) => p.portCd === a);
      const pb = ports.find((p) => p.portCd === b);
      if (!pa || !pb) return;

      const sa = project(pa.longitude, pa.latitude);
      const sb = project(pb.longitude, pb.latitude);

      const start = new THREE.Vector3(sa.x, sa.y, 0.06);
      const end = new THREE.Vector3(sb.x, sb.y, 0.06);
      const dist = start.distanceTo(end);
      const mid = new THREE.Vector3(
        (sa.x + sb.x) / 2,
        (sa.y + sb.y) / 2,
        0.32 + dist * 0.12
      );

      const curve = new THREE.CatmullRomCurve3([start, mid, end]);
      const points = curve.getPoints(72);
      const geom = new THREE.BufferGeometry().setFromPoints(points);

      const isGold = i === 1;
      const color = isGold ? 0xfabb33 : 0x6dffcf;
      const mat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
      });
      const line = new THREE.Line(geom, mat);
      holo.add(line);
      routeEntries.push({
        line,
        mat,
        phase: i * 1.3,
        curve,
        color,
        appearAt: 0.6 + i * 0.06,
        baseOpacity: 0.55,
      });
    });

    // ----- data packets flowing along routes -----
    type Packet = {
      routeIdx: number;
      t: number;
      speed: number;
      sprite: THREE.Sprite;
      mat: THREE.SpriteMaterial;
      cooldown: number;
    };
    const packets: Packet[] = [];
    const PACKETS_PER_ROUTE = 3;
    routeEntries.forEach((rt, i) => {
      for (let k = 0; k < PACKETS_PER_ROUTE; k++) {
        if (!glowTex) break;
        const mat = new THREE.SpriteMaterial({
          map: glowTex,
          color: rt.color,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.scale.set(0.13, 0.13, 1);
        holo.add(sprite);
        packets.push({
          routeIdx: i,
          t: -1,
          speed: 0.22 + Math.random() * 0.08,
          sprite,
          mat,
          cooldown: (k + 1) * 0.9 + Math.random() * 0.6,
        });
      }
    });

    // ----- port nodes -----
    const nodeGeom = new THREE.SphereGeometry(0.045, 18, 14);
    const ringGeom = new THREE.RingGeometry(0.07, 0.082, 40);
    const pulseGeom = new THREE.RingGeometry(0.09, 0.105, 64);

    type PortEntry = {
      port: PortSeed;
      group: THREE.Group;
      sphere: THREE.Mesh;
      sphereMat: THREE.MeshBasicMaterial;
      ring: THREE.Mesh;
      ringMat: THREE.MeshBasicMaterial;
      pulse: THREE.Mesh | null;
      pulseMat: THREE.MeshBasicMaterial | null;
      glow: THREE.Sprite | null;
      glowMat: THREE.SpriteMaterial | null;
      beam: THREE.Sprite | null;
      beamMat: THREE.SpriteMaterial | null;
      pos: THREE.Vector3;
      seed: number;
      appearAt: number;
      tier: string;
    };
    const portEntries: PortEntry[] = [];

    ports.forEach((port, idx) => {
      const { x, y } = project(port.longitude, port.latitude);
      const tier = port.baselinePriority;
      const color = TIER_COLOR[tier] ?? 0x4fbbbd;

      const g = new THREE.Group();
      g.position.set(x, y, 0.07);

      const ringMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeom, ringMat);
      ring.position.z = -0.065;
      g.add(ring);

      let glow: THREE.Sprite | null = null;
      let glowMat: THREE.SpriteMaterial | null = null;
      if (glowTex) {
        glowMat = new THREE.SpriteMaterial({
          map: glowTex,
          color,
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        });
        glow = new THREE.Sprite(glowMat);
        glow.scale.set(0.55, 0.55, 1);
        glow.position.z = 0.005;
        g.add(glow);
      }

      const sphereMat = new THREE.MeshBasicMaterial({ color });
      const sphere = new THREE.Mesh(nodeGeom, sphereMat);
      sphere.scale.set(0.01, 0.01, 0.01);
      g.add(sphere);

      let pulse: THREE.Mesh | null = null;
      let pulseMat: THREE.MeshBasicMaterial | null = null;
      let beam: THREE.Sprite | null = null;
      let beamMat: THREE.SpriteMaterial | null = null;
      if (tier === "tier1") {
        pulseMat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        pulse = new THREE.Mesh(pulseGeom, pulseMat);
        pulse.position.z = -0.06;
        g.add(pulse);

        if (beamTex) {
          beamMat = new THREE.SpriteMaterial({
            map: beamTex,
            color,
            blending: THREE.AdditiveBlending,
            transparent: true,
            opacity: 0,
            depthWrite: false,
          });
          beam = new THREE.Sprite(beamMat);
          beam.center.set(0.5, 0);
          beam.scale.set(0.16, 0.62, 1);
          beam.position.set(0, 0, 0.02);
          g.add(beam);
        }
      }

      holo.add(g);

      portEntries.push({
        port,
        group: g,
        sphere,
        sphereMat,
        ring,
        ringMat,
        pulse,
        pulseMat,
        glow,
        glowMat,
        beam,
        beamMat,
        pos: new THREE.Vector3(x, y, 0.07),
        seed: idx * 0.37,
        appearAt: (TIER_APPEAR[tier] ?? 0.5) + (idx % 4) * 0.03,
        tier,
      });
    });

    // ----- scan focus lens -----
    let scanFocus: THREE.Sprite | null = null;
    let scanMat: THREE.SpriteMaterial | null = null;
    if (scanTex) {
      scanMat = new THREE.SpriteMaterial({
        map: scanTex,
        color: 0x6dffcf,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      scanFocus = new THREE.Sprite(scanMat);
      scanFocus.scale.set(1.1, 1.1, 1);
      scanFocus.position.set(0, 0, 0.04);
      holo.add(scanFocus);
    }

    // ----- ambient drifting particle dust -----
    type Particle = {
      sprite: THREE.Sprite;
      mat: THREE.SpriteMaterial;
      vx: number;
      vy: number;
      vz: number;
      baseOpacity: number;
      lifespan: number;
      age: number;
    };
    const PARTICLE_COUNT = 48;
    const particles: Particle[] = [];
    if (glowTex) {
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const isGold = Math.random() < 0.15;
        const mat = new THREE.SpriteMaterial({
          map: glowTex,
          color: isGold ? 0xfabb33 : 0x6dffcf,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        const size = 0.035 + Math.random() * 0.04;
        sprite.scale.set(size, size, 1);
        sprite.position.set(
          (Math.random() - 0.5) * PLATE_W * 1.1,
          (Math.random() - 0.5) * PLATE_H * 1.1,
          Math.random() * 0.7
        );
        holo.add(sprite);
        particles.push({
          sprite,
          mat,
          vx: (Math.random() - 0.5) * 0.008,
          vy: (Math.random() - 0.5) * 0.008,
          vz: 0.012 + Math.random() * 0.022,
          baseOpacity: 0.18 + Math.random() * 0.32,
          lifespan: 4 + Math.random() * 6,
          age: Math.random() * 6,
        });
      }
    }

    // ----- pointer state -----
    const ndcPointer = new THREE.Vector2(0, 0);
    const targetNdc = new THREE.Vector2(0, 0);
    let pointerActive = 0;
    let pointerTargetActive = 0;

    const handlePointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const px = (e.clientX - rect.left) / Math.max(1, rect.width);
      const py = (e.clientY - rect.top) / Math.max(1, rect.height);
      targetNdc.set(px * 2 - 1, -(py * 2 - 1));
      pointerTargetActive = 1;
    };
    const handlePointerEnter = () => {
      pointerTargetActive = 1;
    };
    const handlePointerLeave = () => {
      pointerTargetActive = 0;
      targetNdc.set(0, 0);
    };

    renderer.domElement.addEventListener("pointermove", handlePointerMove, { passive: true });
    renderer.domElement.addEventListener("pointerenter", handlePointerEnter);
    renderer.domElement.addEventListener("pointerleave", handlePointerLeave);

    const raycaster = new THREE.Raycaster();

    // ----- resize -----
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const cr = entry.contentRect;
          const w = Math.max(1, cr.width);
          const h = Math.max(1, cr.height);
          if (w === width && h === height) continue;
          width = w;
          height = h;
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        }
      });
      resizeObserver.observe(container);
    }

    // ----- visibility -----
    let visible = !document.hidden;
    const handleVisibility = () => {
      visible = !document.hidden;
    };
    document.addEventListener("visibilitychange", handleVisibility);

    // ----- form-input focus → freeze the radial scan rings -----
    // When the user clicks into email/password the central rings stop advancing
    // so the input area stays calm. Time accumulation resumes on blur.
    let formInputFocused = false;
    const handleFormFocus = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) return;
      if (!target.closest(".rased-login__card")) return;
      formInputFocused = event.type === "focusin";
    };
    document.addEventListener("focusin", handleFormFocus);
    document.addEventListener("focusout", handleFormFocus);

    // ----- animation loop -----
    let raf = 0;
    let last = performance.now();
    const INTRO_DURATION = 2.0;
    let introT = 0;
    let secondsElapsed = 0;
    // Accumulated shader time. Frozen when an email/password field is focused
    // so the radial scan rings stop expanding while the user types.
    let shaderTime = 0;

    // Routes, data packets, and tier-1 pulse rings are shown only briefly on
    // load — they fade in with the intro, hold, then fade out so the panel
    // settles into a calm state without persistent motion competing with the form.
    const LIVE_FADE_IN_END = 1.2;
    const LIVE_HOLD_END = 3.2;
    const LIVE_FADE_OUT_END = 4.4;

    const animate = () => {
      raf = requestAnimationFrame(animate);
      if (!visible) return;

      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      introT = Math.min(1, introT + dt / INTRO_DURATION);
      const introEase = 1 - Math.pow(1 - introT, 3);
      introU.value = reducedMotion ? 1 : introEase;

      secondsElapsed += dt;
      const liveFadeIn = smoothstep01(0, LIVE_FADE_IN_END, secondsElapsed);
      const liveFadeOut = 1 - smoothstep01(LIVE_HOLD_END, LIVE_FADE_OUT_END, secondsElapsed);
      // Reduced-motion users skip the live demo entirely — calmer by default.
      const liveMul = reducedMotion ? 0 : liveFadeIn * liveFadeOut;
      const liveVisible = liveMul > 0.002;

      const lerp = reducedMotion ? 1 : 0.085;
      ndcPointer.x += (targetNdc.x - ndcPointer.x) * lerp;
      ndcPointer.y += (targetNdc.y - ndcPointer.y) * lerp;
      pointerActive += (pointerTargetActive - pointerActive) * (reducedMotion ? 1 : 0.06);

      const baseTilt = -0.6;
      const targetX = baseTilt + ndcPointer.y * 0.085;
      const targetY = ndcPointer.x * 0.20;
      if (reducedMotion) {
        holo.rotation.x = baseTilt;
        holo.rotation.y = 0;
      } else {
        holo.rotation.x += (targetX - holo.rotation.x) * 0.05;
        holo.rotation.y += (targetY - holo.rotation.y) * 0.05;
      }

      // camera: dolly in during intro, then gentle idle drift
      const introMul = reducedMotion ? 1 : introEase;
      camera.position.z = CAM_Z_START + (CAM_Z_END - CAM_Z_START) * introMul;
      if (!reducedMotion) {
        camera.position.x = Math.sin(now * 0.00011) * 0.07 * introMul;
        camera.position.y = Math.cos(now * 0.00008) * 0.04 * introMul;
      } else {
        camera.position.x = 0;
        camera.position.y = 0;
      }
      camera.lookAt(0, 0, 0);

      // cursor raycast
      raycaster.setFromCamera(ndcPointer, camera);
      const hits = raycaster.intersectObject(plate, false);
      let plateLocal: THREE.Vector3 | null = null;
      if (hits.length > 0 && hits[0].uv) {
        cursorUv.value.set(hits[0].uv.x, hits[0].uv.y);
        plateLocal = holo.worldToLocal(hits[0].point.clone());
      } else {
        cursorUv.value.x += (0.5 - cursorUv.value.x) * 0.06;
        cursorUv.value.y += (0.5 - cursorUv.value.y) * 0.06;
      }

      if (!formInputFocused) {
        shaderTime += dt;
      }
      timeU.value = shaderTime;
      intensityU.value = pointerActive;

      // ----- intro-gated element visibility -----
      const introReady = reducedMotion ? 1 : introT;

      const outlineV = smoothstep01(0.12, 0.32, introReady);
      outlineMat.opacity = 0.7 * outlineV;
      outlineHaloMat.opacity = 0.13 * outlineV;
      territoryMat.opacity = 0.04 * outlineV;

      // scan focus
      if (scanFocus && scanMat) {
        const targetO = pointerActive * 0.55 * introReady;
        scanMat.opacity += (targetO - scanMat.opacity) * 0.1;
        if (plateLocal) {
          scanFocus.position.x += (plateLocal.x - scanFocus.position.x) * 0.12;
          scanFocus.position.y += (plateLocal.y - scanFocus.position.y) * 0.12;
        }
      }

      // routes — show during intro, hold briefly, then fade away
      routeEntries.forEach((rt) => {
        rt.line.visible = liveVisible;
        if (!liveVisible) return;
        const v = smoothstep01(rt.appearAt, rt.appearAt + 0.18, introReady);
        const breathe = 0.45 + Math.sin(now * 0.0009 + rt.phase) * 0.18;
        rt.mat.opacity = breathe * v * liveMul;
      });

      // data packets — stop emitting once we begin fading out
      const introDone = introT >= 1 || reducedMotion;
      const canLaunchPackets = liveMul > 0.5 && secondsElapsed < LIVE_HOLD_END;
      packets.forEach((pkt) => {
        const rt = routeEntries[pkt.routeIdx];
        if (!rt || !liveVisible) {
          pkt.sprite.visible = false;
          return;
        }
        pkt.sprite.visible = true;
        if (pkt.t < 0) {
          pkt.cooldown -= dt;
          if (introDone && pkt.cooldown <= 0 && canLaunchPackets) {
            pkt.t = 0;
            pkt.cooldown = 2.6 + Math.random() * 1.4;
          }
          pkt.mat.opacity = 0;
          return;
        }
        pkt.t += pkt.speed * dt;
        if (pkt.t >= 1) {
          pkt.t = -1;
          pkt.mat.opacity = 0;
          return;
        }
        const pos = rt.curve.getPointAt(pkt.t);
        pkt.sprite.position.copy(pos);
        const fade = Math.min(pkt.t * 6, (1 - pkt.t) * 6, 1);
        pkt.mat.opacity = fade * 0.9 * liveMul;
      });

      // ports — appearance + idle pulse + proximity emphasis
      const focusX = scanFocus ? scanFocus.position.x : 0;
      const focusY = scanFocus ? scanFocus.position.y : 0;

      portEntries.forEach((pe) => {
        const v = smoothstep01(pe.appearAt, pe.appearAt + 0.22, introReady);

        // dx/dy proximity
        const dx = pe.pos.x - focusX;
        const dy = pe.pos.y - focusY;
        const d = Math.hypot(dx, dy);
        const near = Math.max(0, 1 - d / 0.35) * pointerActive;

        const targetSphereScale = (1 + near * 0.85) * v;
        const curS = pe.sphere.scale.x;
        const nextS = curS + (targetSphereScale - curS) * 0.18;
        pe.sphere.scale.set(nextS, nextS, nextS);

        pe.ringMat.opacity = (0.55 + near * 0.3) * v;

        if (pe.glow && pe.glowMat) {
          const targetGlow = (0.7 + near * 0.4) * v;
          pe.glowMat.opacity += (targetGlow - pe.glowMat.opacity) * 0.15;
          const ts = 1 + near * 0.5;
          const cs = pe.glow.scale.x / 0.55;
          const ns = cs + (ts - cs) * 0.18;
          pe.glow.scale.set(0.55 * ns, 0.55 * ns, 1);
        }

        if (pe.pulse && pe.pulseMat) {
          pe.pulse.visible = liveVisible;
          if (liveVisible) {
            const phase = ((now * 0.00065 + pe.seed) % 1 + 1) % 1;
            const scale = 1 + phase * 2.4;
            pe.pulse.scale.set(scale, scale, 1);
            pe.pulseMat.opacity = (1 - phase) * 0.55 * v * liveMul;
          }
        }

        if (pe.beam && pe.beamMat) {
          const beamV = smoothstep01(pe.appearAt + 0.15, pe.appearAt + 0.42, introReady);
          const breathe = 0.55 + Math.sin(now * 0.0011 + pe.seed * 2.0) * 0.18;
          pe.beamMat.opacity = breathe * beamV * (0.7 + near * 0.4);
        }
      });

      // particles — only visible once intro is well underway
      const particleV = smoothstep01(0.4, 0.95, introReady);
      particles.forEach((p) => {
        p.age += dt;
        p.sprite.position.x += p.vx;
        p.sprite.position.y += p.vy;
        p.sprite.position.z += p.vz * dt;

        if (
          p.sprite.position.z > 0.75 ||
          p.age > p.lifespan ||
          Math.abs(p.sprite.position.x) > PLATE_W * 0.6 ||
          Math.abs(p.sprite.position.y) > PLATE_H * 0.6
        ) {
          p.sprite.position.set(
            (Math.random() - 0.5) * PLATE_W * 1.05,
            (Math.random() - 0.5) * PLATE_H * 1.05,
            0
          );
          p.age = 0;
        }

        const zFactor = Math.sin((p.sprite.position.z / 0.75) * Math.PI);
        p.mat.opacity = p.baseOpacity * zFactor * particleV;
      });

      renderer.render(scene, camera);
    };

    raf = requestAnimationFrame(animate);

    // ----- cleanup -----
    return () => {
      cancelAnimationFrame(raf);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerenter", handlePointerEnter);
      renderer.domElement.removeEventListener("pointerleave", handlePointerLeave);
      document.removeEventListener("visibilitychange", handleVisibility);
      document.removeEventListener("focusin", handleFormFocus);
      document.removeEventListener("focusout", handleFormFocus);
      resizeObserver?.disconnect();

      plateGeom.dispose();
      plateMat.dispose();
      outlineGeom.dispose();
      outlineHaloMat.dispose();
      outlineMat.dispose();
      territoryGeom.dispose();
      territoryMat.dispose();
      nodeGeom.dispose();
      ringGeom.dispose();
      pulseGeom.dispose();

      portEntries.forEach((pe) => {
        pe.sphereMat.dispose();
        pe.ringMat.dispose();
        if (pe.pulseMat) pe.pulseMat.dispose();
        if (pe.glowMat) pe.glowMat.dispose();
        if (pe.beamMat) pe.beamMat.dispose();
      });

      routeEntries.forEach((rt) => {
        rt.line.geometry.dispose();
        rt.mat.dispose();
      });

      packets.forEach((pkt) => {
        pkt.mat.dispose();
      });

      particles.forEach((p) => {
        p.mat.dispose();
      });

      if (scanMat) scanMat.dispose();
      glowTex?.dispose();
      scanTex?.dispose();
      beamTex?.dispose();

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [ports]);

  return (
    <div className="rased-login__holo3d" ref={containerRef} aria-hidden="true">
      {!supported && (
        <div className="rased-login__holoFallback">
          <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
            <defs>
              <radialGradient id="rasedHoloFb" cx="50%" cy="55%" r="50%">
                <stop offset="0%" stopColor="rgba(79,187,189,0.32)" />
                <stop offset="60%" stopColor="rgba(79,187,189,0.08)" />
                <stop offset="100%" stopColor="rgba(79,187,189,0)" />
              </radialGradient>
            </defs>
            <rect width="100" height="100" fill="url(#rasedHoloFb)" />
            <polygon
              points="22,28 36,24 44,18 60,18 72,24 82,38 80,58 70,76 52,82 36,80 22,68 18,46"
              fill="rgba(79,187,189,0.05)"
              stroke="rgba(109,255,207,0.6)"
              strokeWidth="0.5"
            />
          </svg>
        </div>
      )}
    </div>
  );
}
