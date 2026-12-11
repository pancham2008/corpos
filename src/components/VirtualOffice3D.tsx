import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Map as MapIcon,
  RotateCcw,
  Users,
} from 'lucide-react';
import type { PersistedCorpState } from '../core/types.ts';
import {
  getZoneForAgentId,
  type AgentOfficePresence,
  type AgentVisualState,
} from '../core/virtualOffice.ts';
import {
  buildDesk3DLayout,
  deriveScrumState3D,
  OFFICE_FLOOR_3D,
  OFFICE_ZONES_3D,
  SCRUM_TABLE_3D,
} from '../core/virtualOffice3d.ts';

interface VirtualOffice3DProps {
  state: PersistedCorpState;
  presences: AgentOfficePresence[];
  visibleAgentIds: Set<string>;
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string) => void;
  onFallbackTo2D: () => void;
  /** Renders 100dvh edge-to-edge full-screen HQ mode without outer card chrome */
  fullScreen?: boolean;
}

type CameraPresetId = 'isometric' | 'scrum' | 'sales' | 'soc';

const CAMERA_PRESETS: Record<
  CameraPresetId,
  { pos: [number, number, number]; target: [number, number, number]; label: string }
> = {
  isometric: { pos: [20.5, 18.2, 22.0], target: [0, 0.7, 0.4], label: 'Isometric' },
  scrum: { pos: [7.6, 8.2, 8.8], target: [0, 0.9, 0.4], label: 'Scrum' },
  sales: { pos: [-17.5, 11.4, 11.4], target: [-10.3, 0.8, 0.6], label: 'Sales' },
  soc: { pos: [0.5, 10.2, 4.6], target: [0, 1.1, -7.8], label: 'SOC' },
};

// Module-scoped scratch vectors for zero-GC animation ticks
const _camPosTarget = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _pointerNdc = new THREE.Vector2();

function detectSoftwareWebGL(): { available: boolean; isSoftwareGl: boolean } {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return { available: false, isSoftwareGl: true };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl =
      /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { available: true, isSoftwareGl };
  } catch {
    return { available: false, isSoftwareGl: true };
  }
}

function statusHexForState(visualState: AgentVisualState): string {
  switch (visualState) {
    case 'WORKING':
      return '#22D3EE'; // Cyan
    case 'AWAITING_APPROVAL':
      return '#F59E0B'; // Amber
    case 'QUARANTINED':
      return '#F43F5E'; // Red
    case 'PAUSED':
      return '#64748B'; // Slate
    case 'IDLE':
    default:
      return '#10B981'; // Emerald
  }
}

function createFloorGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0a101d';
    ctx.fillRect(0, 0, size, size);

    // Subtle dark architectural slate tile variation
    ctx.fillStyle = '#0e1628';
    ctx.fillRect(0, 0, size / 2, size / 2);
    ctx.fillRect(size / 2, size / 2, size / 2, size / 2);

    // Subtle secondary sheen grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.09)';
    ctx.lineWidth = 2;
    const step = 64;
    for (let i = 0; i <= size; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 7);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      4,
      size / 2,
      size / 2,
      size / 2,
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
    grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.24)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  return new THREE.CanvasTexture(canvas);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Compact anti-overlap Name-only pill for IDLE / STANDBY agents.
 * Narrow footprint keeps all 34 agents readable without visual pile-up on 390px mobile screens.
 */
function createCompactNameTexture(
  shortName: string,
  visualState: AgentVisualState,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const width = 184;
  const height = 48;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    const accent = statusHexForState(visualState);

    drawRoundedRect(ctx, 6, 6, width - 12, height - 12, 16);
    ctx.fillStyle = 'rgba(8, 13, 24, 0.86)';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = accent;
    ctx.stroke();

    // Small left status dot inside canvas texture
    ctx.beginPath();
    ctx.arc(24, height / 2, 5, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();

    ctx.fillStyle = '#F1F5F9';
    ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shortName.slice(0, 11), width / 2 + 8, height / 2 + 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

/**
 * Expanded rich badge with Name + Role + Live Speech Bubble.
 * Shown ONLY for WORKING, AWAITING_APPROVAL, Selected, or Hovered agents.
 */
function createExpandedBadgeTexture(
  shortName: string,
  roleTag: string,
  visualState: AgentVisualState,
  bubbleText: string | null,
  inScrum: boolean,
  isSelected: boolean,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const width = 340;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    const borderHex = isSelected ? '#38BDF8' : statusHexForState(visualState);

    // Speech bubble header pill (top section)
    const cleanBubble = (
      visualState === 'AWAITING_APPROVAL'
        ? 'Needs 1-Click Approval'
        : bubbleText || (inScrum ? 'In Executive Scrum' : 'Ready for command')
    ).slice(0, 30);

    drawRoundedRect(ctx, 18, 6, width - 36, 36, 12);
    ctx.fillStyle =
      visualState === 'AWAITING_APPROVAL'
        ? 'rgba(245, 158, 11, 0.94)'
        : visualState === 'WORKING'
          ? 'rgba(8, 145, 178, 0.94)'
          : 'rgba(15, 23, 42, 0.95)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = borderHex;
    ctx.stroke();

    ctx.fillStyle =
      visualState === 'AWAITING_APPROVAL' ? '#090D16' : '#F8FAFC';
    ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cleanBubble, width / 2, 24);

    // Main Name + Role Card (bottom section)
    drawRoundedRect(ctx, 10, 48, width - 20, 72, 16);
    ctx.fillStyle = 'rgba(8, 13, 24, 0.94)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = borderHex;
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(shortName.slice(0, 14), width / 2, 74);

    const subtitle = inScrum ? `${roleTag} · Scrum` : roleTag;
    ctx.fillStyle =
      visualState === 'AWAITING_APPROVAL'
        ? '#FDE68A'
        : visualState === 'WORKING'
          ? '#67E8F9'
          : '#94A3B8';
    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.fillText(subtitle.slice(0, 22), width / 2, 102);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function createZoneSignTexture(
  label: string,
  accentHex: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const width = 512;
  const height = 88;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    drawRoundedRect(ctx, 8, 12, width - 16, height - 24, 14);
    ctx.fillStyle = 'rgba(9, 14, 26, 0.84)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = accentHex;
    ctx.stroke();

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '700 25px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label.toUpperCase(), width / 2, height / 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

interface AgentActor3D {
  agentId: string;
  actorIndex: number;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  visorMesh: THREE.Mesh;
  haloMesh: THREE.Mesh;
  badgeSprite: THREE.Sprite;
  monitorScreens: [THREE.Mesh, THREE.Mesh];
  hitProxy: THREE.Mesh;
  deskPos: { x: number; z: number; yaw: number };
  currentX: number;
  currentZ: number;
  currentYaw: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  visualState: AgentVisualState;
  inScrum: boolean;
  badgeKey: string;
}

interface BlinkingLed3D {
  material: THREE.MeshStandardMaterial;
  baseIntensity: number;
  speed: number;
  phase: number;
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function VirtualOffice3D({
  state,
  presences,
  visibleAgentIds,
  selectedAgentId,
  onSelectAgent,
  onFallbackTo2D,
  fullScreen = false,
}: VirtualOffice3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [manualScrum, setManualScrum] = useState(false);
  const [activePreset, setActivePreset] = useState<CameraPresetId>('isometric');
  const [hoveredName, setHoveredName] = useState<string | null>(null);

  const scrumState = useMemo(
    () => deriveScrumState3D(state, presences, manualScrum),
    [state, presences, manualScrum],
  );

  // Refs synced into the mounted Three.js engine without tearing down the WebGL context
  const onSelectRef = useRef(onSelectAgent);
  onSelectRef.current = onSelectAgent;

  const presencesRef = useRef(presences);
  presencesRef.current = presences;

  const visibleIdsRef = useRef(visibleAgentIds);
  visibleIdsRef.current = visibleAgentIds;

  const selectedIdRef = useRef(selectedAgentId);
  selectedIdRef.current = selectedAgentId;

  const hoveredIdRef = useRef<string | null>(null);

  const scrumStateRef = useRef(scrumState);
  scrumStateRef.current = scrumState;

  const triggerPresetRef = useRef<((preset: CameraPresetId) => void) | null>(null);
  const syncActorsRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    syncActorsRef.current?.();
  }, [presences, visibleAgentIds, selectedAgentId, scrumState]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const { available, isSoftwareGl } = detectSoftwareWebGL();
    if (!available) {
      setWebglError(
        'WebGL context is unavailable on this browser. Switch to the responsive 2D Floorplan.',
      );
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError(
        'Unable to initialize WebGL 3D renderer on this device. Use 2D Floorplan instead.',
      );
      return;
    }

    const initW = Math.max(320, container.clientWidth);
    const initH = Math.max(380, container.clientHeight);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5),
    );
    renderer.setSize(initW, initH, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    // Scene & Fog
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070b14');
    scene.fog = new THREE.FogExp2('#070b14', 0.0108);

    // Mandatory studio reflections (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Isometric-angle Perspective Camera (tight 34deg FOV; step back slightly on narrow portrait phones)
    const portraitScale = initW / initH < 0.75 ? 1.32 : 1;
    const camera = new THREE.PerspectiveCamera(34, initW / initH, 0.5, 180);
    camera.position.set(
      CAMERA_PRESETS.isometric.pos[0] * portraitScale,
      CAMERA_PRESETS.isometric.pos[1] * portraitScale,
      CAMERA_PRESETS.isometric.pos[2] * portraitScale,
    );

    // Touch-friendly OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.isometric.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.enablePan = true;
    controls.enableZoom = true;
    controls.enableRotate = true;
    controls.screenSpacePanning = false;
    controls.minDistance = 8.0;
    controls.maxDistance = 54;
    controls.maxPolarAngle = Math.PI / 2.25;
    controls.minPolarAngle = 0.28;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.update();

    // 3-Point Studio Lighting (Warm Key + Cool Hemisphere + Crisp Cyan Rim)
    const hemiLight = new THREE.HemisphereLight('#93c5fd', '#0f172a', 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff1e0', 1.7);
    keyLight.position.set(16, 26, 18);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -20;
      keyLight.shadow.camera.right = 20;
      keyLight.shadow.camera.top = 16;
      keyLight.shadow.camera.bottom = -16;
      keyLight.shadow.camera.near = 6;
      keyLight.shadow.camera.far = 64;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.72);
    rimLight.position.set(-18, 12, -16);
    scene.add(rimLight);

    // Track disposable resources for clean unmount
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };
    const trackTex = <T extends THREE.Texture>(t: T): T => {
      textures.push(t);
      return t;
    };

    // === ARCHITECTURAL OFFICE BASE SLAB ===
    const floorGridTex = trackTex(createFloorGridTexture(maxAnisotropy));
    const contactShadowTex = trackTex(createContactShadowTexture());

    const floorSlabGeo = trackGeo(
      new THREE.BoxGeometry(OFFICE_FLOOR_3D.width, 0.36, OFFICE_FLOOR_3D.depth),
    );
    const floorTopMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: floorGridTex,
        roughness: 0.72,
        metalness: 0.16,
      }),
    );
    const floorSideMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#111827',
        roughness: 0.65,
        metalness: 0.35,
      }),
    );
    const floorMesh = new THREE.Mesh(floorSlabGeo, [
      floorSideMat,
      floorSideMat,
      floorTopMat,
      floorSideMat,
      floorSideMat,
      floorSideMat,
    ]);
    floorMesh.position.set(0, -0.18, 0.2);
    floorMesh.receiveShadow = !isSoftwareGl;
    scene.add(floorMesh);

    // Low architectural back-wall along North perimeter (open cutaway front for isometric clarity)
    const wallMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#121c30',
        roughness: 0.78,
        metalness: 0.2,
      }),
    );
    const wallTrimMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#334155',
        roughness: 0.32,
        metalness: 0.76,
      }),
    );

    const northWall = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(OFFICE_FLOOR_3D.width, 2.25, 0.28)),
      wallMat,
    );
    northWall.position.set(0, 1.12, -OFFICE_FLOOR_3D.depth / 2 + 0.34);
    northWall.receiveShadow = !isSoftwareGl;
    scene.add(northWall);

    const northWallCap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(OFFICE_FLOOR_3D.width, 0.08, 0.34)),
      wallTrimMat,
    );
    northWallCap.position.set(0, 2.26, -OFFICE_FLOOR_3D.depth / 2 + 0.34);
    scene.add(northWallCap);

    // Subtle North Wall ambient LED cove strip
    const northCove = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(OFFICE_FLOOR_3D.width - 0.6, 0.045, 0.05)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#0284c7',
          emissiveIntensity: 0.7,
          roughness: 0.25,
          metalness: 0.3,
        }),
      ),
    );
    northCove.position.set(0, 2.12, -OFFICE_FLOOR_3D.depth / 2 + 0.5);
    scene.add(northCove);

    // === GLASS PARTITION WALLS SEPARATING DEPARTMENTAL ZONES ===
    // Software-WebGL-safe translucent glass panels with slim brushed metallic mullions
    const glassMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#7dd3fc',
        emissive: '#0c4a6e',
        emissiveIntensity: 0.16,
        transparent: true,
        opacity: 0.14,
        roughness: 0.12,
        metalness: 0.3,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );

    const addGlassPartition = (
      x: number,
      z: number,
      length: number,
      rotY: number,
      height = 1.95,
    ) => {
      const part = new THREE.Group();
      part.position.set(x, 0, z);
      part.rotation.y = rotY;

      const pane = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(length, height, 0.04)),
        glassMat,
      );
      pane.position.y = height / 2 + 0.06;

      const bottomRail = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(length + 0.06, 0.08, 0.09)),
        wallTrimMat,
      );
      bottomRail.position.y = 0.04;

      const topRail = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(length + 0.06, 0.06, 0.08)),
        wallTrimMat,
      );
      topRail.position.y = height + 0.07;

      const postGeo = trackGeo(new THREE.BoxGeometry(0.07, height + 0.08, 0.09));
      const postL = new THREE.Mesh(postGeo, wallTrimMat);
      postL.position.set(-length / 2, height / 2 + 0.04, 0);
      const postR = new THREE.Mesh(postGeo, wallTrimMat);
      postR.position.set(length / 2, height / 2 + 0.04, 0);

      part.add(pane, bottomRail, topRail, postL, postR);
      scene.add(part);
    };

    // North Wing dividers: Executive | SOC | Engineering
    addGlassPartition(-5.3, -7.8, 5.2, Math.PI / 2, 1.95);
    addGlassPartition(5.3, -7.8, 5.2, Math.PI / 2, 1.95);
    // Partial wing dividers separating Sales & R&D from North Wing
    addGlassPartition(-11.2, -4.65, 6.2, 0, 1.6);
    addGlassPartition(11.2, -4.65, 6.2, 0, 1.6);

    // === 6 DEPARTMENTAL ZONE FLOOR PADS, GLOWING BORDERS & FLOATING SIGNS ===
    for (const zDef of OFFICE_ZONES_3D) {
      const zoneGroup = new THREE.Group();
      const padGeo = trackGeo(new THREE.BoxGeometry(zDef.width, 0.04, zDef.depth));
      const padMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: '#101a2e',
          roughness: 0.82,
          metalness: 0.12,
        }),
      );
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(zDef.cx, 0.02, zDef.cz);
      pad.receiveShadow = !isSoftwareGl;
      zoneGroup.add(pad);

      // Glowing 4-sided architectural perimeter border strips
      const borderMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: zDef.accentHex,
          emissive: zDef.accentHex,
          emissiveIntensity: 0.58,
          roughness: 0.28,
          metalness: 0.4,
        }),
      );
      const hBarGeo = trackGeo(new THREE.BoxGeometry(zDef.width, 0.052, 0.08));
      const vBarGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.052, zDef.depth));

      const topBar = new THREE.Mesh(hBarGeo, borderMat);
      topBar.position.set(zDef.cx, 0.03, zDef.cz - zDef.depth / 2 + 0.04);
      const botBar = new THREE.Mesh(hBarGeo, borderMat);
      botBar.position.set(zDef.cx, 0.03, zDef.cz + zDef.depth / 2 - 0.04);
      const leftBar = new THREE.Mesh(vBarGeo, borderMat);
      leftBar.position.set(zDef.cx - zDef.width / 2 + 0.04, 0.03, zDef.cz);
      const rightBar = new THREE.Mesh(vBarGeo, borderMat);
      rightBar.position.set(zDef.cx + zDef.width / 2 - 0.04, 0.03, zDef.cz);
      zoneGroup.add(topBar, botBar, leftBar, rightBar);

      // Floating Zone Signboard
      const signTex = trackTex(
        createZoneSignTexture(zDef.name, zDef.accentHex, maxAnisotropy),
      );
      const signMat = trackMat(
        new THREE.SpriteMaterial({
          map: signTex,
          transparent: true,
          depthWrite: false,
        }),
      );
      const signSprite = new THREE.Sprite(signMat);
      signSprite.position.set(zDef.cx, 2.7, zDef.cz - zDef.depth / 2 + 0.35);
      signSprite.scale.set(4.1, 0.72, 1);
      zoneGroup.add(signSprite);

      scene.add(zoneGroup);
    }

    // === CENTRAL EXECUTIVE ROUND SCRUM TABLE (10 ERGONOMIC CHAIRS + HOLOGRAPHIC CORE) ===
    const scrumGroup = new THREE.Group();
    scrumGroup.position.set(SCRUM_TABLE_3D.cx, 0, SCRUM_TABLE_3D.cz);

    const rugMesh = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(SCRUM_TABLE_3D.rugRadius, SCRUM_TABLE_3D.rugRadius, 0.03, 36)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#132038',
          roughness: 0.9,
          metalness: 0.06,
        }),
      ),
    );
    rugMesh.position.y = 0.025;
    rugMesh.receiveShadow = !isSoftwareGl;
    scrumGroup.add(rugMesh);

    const rugRim = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(SCRUM_TABLE_3D.rugRadius - 0.1, SCRUM_TABLE_3D.rugRadius, 44)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#38bdf8',
          emissiveIntensity: 0.45,
          roughness: 0.35,
          metalness: 0.3,
          side: THREE.DoubleSide,
        }),
      ),
    );
    rugRim.rotation.x = -Math.PI / 2;
    rugRim.position.y = 0.046;
    scrumGroup.add(rugRim);

    const pedestalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#334155',
        roughness: 0.28,
        metalness: 0.82,
      }),
    );
    const pedBase = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.95, 1.12, 0.1, 24)),
      pedestalMat,
    );
    pedBase.position.y = 0.08;
    scrumGroup.add(pedBase);

    const pedCol = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.32, 0.42, 0.72, 18)),
      pedestalMat,
    );
    pedCol.position.y = 0.45;
    scrumGroup.add(pedCol);

    const tableTop = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(SCRUM_TABLE_3D.tableRadius, SCRUM_TABLE_3D.tableRadius * 0.96, 0.12, 36)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#1a2740',
          roughness: 0.38,
          metalness: 0.28,
        }),
      ),
    );
    tableTop.position.y = 0.84;
    tableTop.castShadow = !isSoftwareGl;
    tableTop.receiveShadow = !isSoftwareGl;
    scrumGroup.add(tableTop);

    const tableRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(SCRUM_TABLE_3D.tableRadius, 0.038, 10, 44)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#0284c7',
          emissiveIntensity: 0.55,
          roughness: 0.22,
          metalness: 0.75,
        }),
      ),
    );
    tableRing.rotation.x = Math.PI / 2;
    tableRing.position.y = 0.86;
    scrumGroup.add(tableRing);

    const holoCenterMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#22d3ee',
        emissive: '#06b6d4',
        emissiveIntensity: 0.78,
        roughness: 0.18,
        metalness: 0.45,
      }),
    );
    const holoCore = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.54, 0.62, 0.04, 24)),
      holoCenterMat,
    );
    holoCore.position.y = 0.92;
    scrumGroup.add(holoCore);

    // Floating holographic projection ring above center table
    const holoFloatMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const holoFloatRing = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(0.78, 0.92, 32)),
      holoFloatMat,
    );
    holoFloatRing.rotation.x = -Math.PI / 2;
    holoFloatRing.position.y = 1.08;
    scrumGroup.add(holoFloatRing);

    // 10 Surrounding Ergonomic Conference Chairs around the Round Table
    const confBaseGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.22, 0.4, 8));
    const confSeatGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.07, 0.4));
    const confBackGeo = trackGeo(new THREE.BoxGeometry(0.4, 0.44, 0.07));
    const confChairMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.72,
        metalness: 0.16,
      }),
    );
    for (let i = 0; i < 10; i += 1) {
      const ang = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const sx = Math.cos(ang) * (SCRUM_TABLE_3D.tableRadius + 0.62);
      const sz = Math.sin(ang) * (SCRUM_TABLE_3D.tableRadius + 0.62);
      const chairGrp = new THREE.Group();
      chairGrp.position.set(sx, 0, sz);
      // Face toward table center (0, 0)
      chairGrp.rotation.y = Math.atan2(-sx, -sz);

      const cBase = new THREE.Mesh(confBaseGeo, pedestalMat);
      cBase.position.y = 0.22;
      const cSeat = new THREE.Mesh(confSeatGeo, confChairMat);
      cSeat.position.y = 0.45;
      const cBack = new THREE.Mesh(confBackGeo, confChairMat);
      cBack.position.set(0, 0.7, -0.18);
      cBack.rotation.x = -0.12;
      chairGrp.add(cBase, cSeat, cBack);
      scrumGroup.add(chairGrp);
    }
    scene.add(scrumGroup);

    // === CYBERSECURITY SOC ANIMATED BLINKING SERVER RACKS ===
    const socRackGroup = new THREE.Group();
    socRackGroup.position.set(0, 0, -10.55);
    const rackBodyMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#0d1526',
        roughness: 0.34,
        metalness: 0.8,
      }),
    );
    const rackBodyGeo = trackGeo(new THREE.BoxGeometry(0.96, 2.38, 0.74));
    const rackCapGeo = trackGeo(new THREE.BoxGeometry(1.02, 0.08, 0.8));
    const rackLedGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.052, 0.04));
    const rackDotGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.052, 0.05));

    const socBlinkLeds: BlinkingLed3D[] = [];
    const ledPalette = ['#22d3ee', '#34d399', '#fb7185', '#f59e0b'];

    [-1.45, 0, 1.45].forEach((rx, rIdx) => {
      const rack = new THREE.Group();
      rack.position.set(rx, 0, 0);
      const body = new THREE.Mesh(rackBodyGeo, rackBodyMat);
      body.position.y = 1.19;
      body.castShadow = !isSoftwareGl;
      const cap = new THREE.Mesh(rackCapGeo, wallTrimMat);
      cap.position.y = 2.41;
      rack.add(body, cap);

      for (let u = 0; u < 5; u += 1) {
        const hex =
          u === 4
            ? '#fb7185'
            : u === 2 && rIdx === 1
              ? '#f59e0b'
              : ledPalette[(rIdx + u) % 2];
        const ledMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: hex,
            emissive: hex,
            emissiveIntensity: 0.95,
            roughness: 0.2,
            metalness: 0.1,
          }),
        );
        const ledBar = new THREE.Mesh(rackLedGeo, ledMat);
        ledBar.position.set(-0.04, 0.48 + u * 0.38, 0.375);
        rack.add(ledBar);

        const statusDot = new THREE.Mesh(rackDotGeo, ledMat);
        statusDot.position.set(0.37, 0.48 + u * 0.38, 0.378);
        rack.add(statusDot);

        socBlinkLeds.push({
          material: ledMat,
          baseIntensity: u === 4 ? 1.1 : 0.85,
          speed: 2.2 + ((rIdx * 5 + u) % 4) * 1.15,
          phase: rIdx * 1.7 + u * 0.9,
        });
      }
      socRackGroup.add(rack);
    });
    scene.add(socRackGroup);

    // === EXECUTIVE LOUNGE SOFA + COFFEE TABLE + AMBIENT LAMP + POTTED PLANTS ===
    const loungeGroup = new THREE.Group();
    loungeGroup.position.set(-14.2, 0, 8.6);
    const sofaMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.88,
        metalness: 0.05,
      }),
    );
    const cushionMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#28364f',
        roughness: 0.85,
        metalness: 0.04,
      }),
    );
    const sofaBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.1, 0.42, 1.05)), sofaMat);
    sofaBase.position.set(0, 0.25, -0.5);
    const sofaBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.1, 0.78, 0.24)), sofaMat);
    sofaBack.position.set(0, 0.62, -0.92);
    const sofaSide = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 0.42, 1.65)), sofaMat);
    sofaSide.position.set(-1.1, 0.25, 0.78);
    const sofaCush1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.92, 0.16, 0.74)), cushionMat);
    sofaCush1.position.set(-0.95, 0.5, -0.44);
    const sofaCush2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.92, 0.16, 0.74)), cushionMat);
    sofaCush2.position.set(0.05, 0.5, -0.44);
    const sofaCush3 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.92, 0.16, 0.74)), cushionMat);
    sofaCush3.position.set(1.05, 0.5, -0.44);

    const coffeeTop = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.45, 0.08, 0.82)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#334155',
          roughness: 0.25,
          metalness: 0.5,
        }),
      ),
    );
    coffeeTop.position.set(0.45, 0.42, 0.92);
    const coffeeLeg = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.9, 0.36, 0.45)),
      pedestalMat,
    );
    coffeeLeg.position.set(0.45, 0.2, 0.92);

    // Warm modern lounge floor lamp
    const lampPole = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.03, 0.04, 1.72, 8)),
      pedestalMat,
    );
    lampPole.position.set(1.72, 0.86, -0.78);
    const lampShade = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.18, 0.26, 0.32, 14)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fde68a',
          emissive: '#f59e0b',
          emissiveIntensity: 0.85,
          roughness: 0.35,
          metalness: 0.1,
        }),
      ),
    );
    lampShade.position.set(1.72, 1.72, -0.78);

    loungeGroup.add(
      sofaBase,
      sofaBack,
      sofaSide,
      sofaCush1,
      sofaCush2,
      sofaCush3,
      coffeeTop,
      coffeeLeg,
      lampPole,
      lampShade,
    );
    scene.add(loungeGroup);

    // Potted Low-Poly Office Plants
    const potMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.7, metalness: 0.2 }),
    );
    const stemMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#4d3b2c', roughness: 0.9, metalness: 0.0 }),
    );
    const leafMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.72, metalness: 0.05 }),
    );
    const potGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.24, 0.48, 10));
    const stemGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.07, 0.75, 6));
    const leafGeo = trackGeo(new THREE.DodecahedronGeometry(0.36, 0));

    [
      [-15.6, -10.2],
      [15.6, -10.2],
      [14.8, 9.2],
      [-15.9, 7.1],
    ].forEach(([px, pz]) => {
      const plant = new THREE.Group();
      plant.position.set(px, 0, pz);
      const pot = new THREE.Mesh(potGeo, potMat);
      pot.position.y = 0.24;
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.position.y = 0.76;
      const crown1 = new THREE.Mesh(leafGeo, leafMat);
      crown1.position.set(0, 1.24, 0);
      const crown2 = new THREE.Mesh(leafGeo, leafMat);
      crown2.scale.set(0.75, 0.75, 0.75);
      crown2.position.set(0.22, 1.05, 0.14);
      const crown3 = new THREE.Mesh(leafGeo, leafMat);
      crown3.scale.set(0.7, 0.7, 0.7);
      crown3.position.set(-0.2, 1.08, -0.15);
      plant.add(pot, stem, crown1, crown2, crown3);
      scene.add(plant);
    });

    // === SHARED DETAILED WORKSTATION & AVATAR GEOMETRIES (High Mobile FPS) ===
    const deskTopGeo = trackGeo(new THREE.BoxGeometry(1.44, 0.08, 0.76));
    const deskLegGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.68, 0.06));
    // Dual angled monitor rig
    const monitorStandGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.22, 0.08));
    const monitorBarGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.04, 0.04));
    const dualMonitorFrameGeo = trackGeo(new THREE.BoxGeometry(0.54, 0.34, 0.045));
    const dualMonitorScreenGeo = trackGeo(new THREE.PlaneGeometry(0.48, 0.28));
    // Keyboard pad + mouse pad + desk lamp
    const deskMatGeo = trackGeo(new THREE.BoxGeometry(0.72, 0.014, 0.24));
    const keyboardGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.028, 0.14));
    const mouseGeo = trackGeo(new THREE.BoxGeometry(0.07, 0.025, 0.1));
    const deskLampBaseGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 0.03, 10));
    const deskLampArmGeo = trackGeo(new THREE.BoxGeometry(0.025, 0.28, 0.025));
    const deskLampHeadGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.03, 0.05));
    const deskAccentGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.032, 0.045));

    // Ergonomic office chair
    const chairSeatGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.08, 0.44));
    const chairBackGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.48, 0.07));
    const chairHeadrestGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.12, 0.06));
    const chairBaseGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.22, 0.4, 8));

    const deskTopMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#1b263b', roughness: 0.52, metalness: 0.22 }),
    );
    const deskPadMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#0b1220', roughness: 0.88, metalness: 0.05 }),
    );
    const monitorFrameMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#090d16', roughness: 0.34, metalness: 0.62 }),
    );
    const chairMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#162033', roughness: 0.78, metalness: 0.14 }),
    );
    const deskLampBulbMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#e0f2fe',
        emissive: '#7dd3fc',
        emissiveIntensity: 0.8,
        roughness: 0.2,
        metalness: 0.1,
      }),
    );

    // Avatar parts (grounded at y = 0, with animated shoulder-pivoted arms!)
    const legGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.46, 0.15));
    const torsoGeo = trackGeo(new THREE.BoxGeometry(0.44, 0.54, 0.26));
    const armGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.4, 0.12));
    const handGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.09, 0.1));
    const collarGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.1, 0.28));
    const headGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.34, 0.34));
    const visorGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.1, 0.06));
    const haloGeo = trackGeo(new THREE.RingGeometry(0.44, 0.57, 24));
    const contactGeo = trackGeo(new THREE.CircleGeometry(0.48, 20));
    const hitProxyGeo = trackGeo(new THREE.CylinderGeometry(0.6, 0.6, 2.35, 10));

    const legMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.8, metalness: 0.1 }),
    );
    const headMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.48, metalness: 0.25 }),
    );
    const handMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.6, metalness: 0.1 }),
    );
    const contactMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      }),
    );
    const hitProxyMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));

    // Build all 34 Detailed Desks + 34 Animated Agent Avatars
    const deskLayout = buildDesk3DLayout();
    const actors = new Map<string, AgentActor3D>();
    const hitTargets: THREE.Object3D[] = [];

    // Share one accent strip material per zone to reduce draw-state switches
    const zoneAccentMats = new Map<string, THREE.MeshStandardMaterial>();
    for (const zDef of OFFICE_ZONES_3D) {
      zoneAccentMats.set(
        zDef.id,
        trackMat(
          new THREE.MeshStandardMaterial({
            color: zDef.accentHex,
            emissive: zDef.accentHex,
            emissiveIntensity: 0.55,
            roughness: 0.28,
            metalness: 0.4,
          }),
        ),
      );
    }

    presencesRef.current.forEach((p, actorIndex) => {
      const zone = getZoneForAgentId(p.agent.id);
      const pose = deskLayout[p.agent.id] ?? {
        agentId: p.agent.id,
        zoneId: zone.id,
        x: 0,
        z: 0,
        facingYaw: 0,
      };

      // --- Detailed Workstation Desk Group ---
      const deskGroup = new THREE.Group();
      deskGroup.position.set(pose.x, 0, pose.z);
      deskGroup.rotation.y = pose.facingYaw;

      const tabletop = new THREE.Mesh(deskTopGeo, deskTopMat);
      tabletop.position.set(0, 0.72, 0.34);
      tabletop.castShadow = !isSoftwareGl;
      tabletop.receiveShadow = !isSoftwareGl;
      deskGroup.add(tabletop);

      // 4 metallic legs
      [
        [-0.64, 0.02],
        [0.64, 0.02],
        [-0.64, 0.66],
        [0.64, 0.66],
      ].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(deskLegGeo, pedestalMat);
        leg.position.set(lx, 0.34, lz);
        deskGroup.add(leg);
      });

      // Dual Angled Glowing Monitors on Dual-Arm Stand
      const stand = new THREE.Mesh(monitorStandGeo, pedestalMat);
      stand.position.set(0, 0.86, 0.52);
      const crossbar = new THREE.Mesh(monitorBarGeo, pedestalMat);
      crossbar.position.set(0, 0.96, 0.52);

      const screenMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: zone.accentHex,
          emissive: zone.accentHex,
          emissiveIntensity: 0.45,
          roughness: 0.2,
          metalness: 0.1,
        }),
      );

      // Left Monitor (slightly angled inward)
      const leftMonGrp = new THREE.Group();
      leftMonGrp.position.set(-0.29, 1.05, 0.48);
      leftMonGrp.rotation.y = 0.22;
      const leftFrame = new THREE.Mesh(dualMonitorFrameGeo, monitorFrameMat);
      const leftScreen = new THREE.Mesh(dualMonitorScreenGeo, screenMat);
      leftScreen.position.z = -0.025;
      leftScreen.rotation.y = Math.PI;
      leftMonGrp.add(leftFrame, leftScreen);

      // Right Monitor (slightly angled inward)
      const rightMonGrp = new THREE.Group();
      rightMonGrp.position.set(0.29, 1.05, 0.48);
      rightMonGrp.rotation.y = -0.22;
      const rightFrame = new THREE.Mesh(dualMonitorFrameGeo, monitorFrameMat);
      const rightScreen = new THREE.Mesh(dualMonitorScreenGeo, screenMat);
      rightScreen.position.z = -0.025;
      rightScreen.rotation.y = Math.PI;
      rightMonGrp.add(rightFrame, rightScreen);

      // Keyboard Pad + Keyboard + Mouse
      const deskPad = new THREE.Mesh(deskMatGeo, deskPadMat);
      deskPad.position.set(0, 0.768, 0.22);
      const kb = new THREE.Mesh(keyboardGeo, monitorFrameMat);
      kb.position.set(-0.06, 0.785, 0.22);
      const mouse = new THREE.Mesh(mouseGeo, monitorFrameMat);
      mouse.position.set(0.24, 0.784, 0.22);

      // Miniature Modern Desk Lamp (right corner)
      const lampBase = new THREE.Mesh(deskLampBaseGeo, pedestalMat);
      lampBase.position.set(0.58, 0.775, 0.52);
      const lampArm = new THREE.Mesh(deskLampArmGeo, pedestalMat);
      lampArm.position.set(0.58, 0.91, 0.5);
      lampArm.rotation.x = 0.22;
      const lampHead = new THREE.Mesh(deskLampHeadGeo, deskLampBulbMat);
      lampHead.position.set(0.55, 1.04, 0.44);

      // Ergonomic Office Chair behind desk
      const cBase = new THREE.Mesh(chairBaseGeo, pedestalMat);
      cBase.position.set(0, 0.22, -0.34);
      const cSeat = new THREE.Mesh(chairSeatGeo, chairMat);
      cSeat.position.set(0, 0.45, -0.34);
      const cBack = new THREE.Mesh(chairBackGeo, chairMat);
      cBack.position.set(0, 0.72, -0.54);
      cBack.rotation.x = -0.08;
      const cHeadrest = new THREE.Mesh(chairHeadrestGeo, chairMat);
      cHeadrest.position.set(0, 1.0, -0.57);

      // Glowing Zone LED Accent Strip along front edge of desk
      const deskAccent = new THREE.Mesh(
        deskAccentGeo,
        zoneAccentMats.get(zone.id) ?? pedestalMat,
      );
      deskAccent.position.set(0, 0.73, 0.72);

      deskGroup.add(
        stand,
        crossbar,
        leftMonGrp,
        rightMonGrp,
        deskPad,
        kb,
        mouse,
        lampBase,
        lampArm,
        lampHead,
        cBase,
        cSeat,
        cBack,
        cHeadrest,
        deskAccent,
      );
      scene.add(deskGroup);

      // --- Agent Character Group (pivoted at bottom-center y = 0) ---
      const charRoot = new THREE.Group();
      const seatOffsetX = -Math.sin(pose.facingYaw) * 0.28;
      const seatOffsetZ = -Math.cos(pose.facingYaw) * 0.28;
      const homeX = pose.x + seatOffsetX;
      const homeZ = pose.z + seatOffsetZ;
      charRoot.position.set(homeX, 0, homeZ);
      charRoot.rotation.y = pose.facingYaw;

      const bodyGroup = new THREE.Group();

      const leftLeg = new THREE.Mesh(legGeo, legMat);
      leftLeg.position.set(-0.11, 0.23, 0);
      const rightLeg = new THREE.Mesh(legGeo, legMat);
      rightLeg.position.set(0.11, 0.23, 0);

      const jacketMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: zone.jacketHex,
          roughness: 0.62,
          metalness: 0.16,
        }),
      );
      const torso = new THREE.Mesh(torsoGeo, jacketMat);
      torso.position.set(0, 0.73, 0);
      torso.castShadow = !isSoftwareGl;

      // Shoulder-pivoted Left & Right Arms (for typing, walking stride, and alert wave!)
      const leftArmPivot = new THREE.Group();
      leftArmPivot.position.set(-0.28, 0.94, 0);
      const leftArmMesh = new THREE.Mesh(armGeo, jacketMat);
      leftArmMesh.position.set(0, -0.18, 0);
      const leftHandMesh = new THREE.Mesh(handGeo, handMat);
      leftHandMesh.position.set(0, -0.39, 0.02);
      leftArmPivot.add(leftArmMesh, leftHandMesh);

      const rightArmPivot = new THREE.Group();
      rightArmPivot.position.set(0.28, 0.94, 0);
      const rightArmMesh = new THREE.Mesh(armGeo, jacketMat);
      rightArmMesh.position.set(0, -0.18, 0);
      const rightHandMesh = new THREE.Mesh(handGeo, handMat);
      rightHandMesh.position.set(0, -0.39, 0.02);
      rightArmPivot.add(rightArmMesh, rightHandMesh);

      const collarMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: zone.accentHex,
          roughness: 0.35,
          metalness: 0.45,
        }),
      );
      const collar = new THREE.Mesh(collarGeo, collarMat);
      collar.position.set(0, 0.99, 0.01);

      const head = new THREE.Mesh(headGeo, headMat);
      head.position.set(0, 1.22, 0);
      head.castShadow = !isSoftwareGl;

      const visorMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: zone.visorHex,
          emissive: zone.visorHex,
          emissiveIntensity: 0.8,
          roughness: 0.18,
          metalness: 0.2,
        }),
      );
      const visor = new THREE.Mesh(visorGeo, visorMat);
      visor.position.set(0, 1.24, 0.16);

      bodyGroup.add(
        leftLeg,
        rightLeg,
        torso,
        leftArmPivot,
        rightArmPivot,
        collar,
        head,
        visor,
      );
      charRoot.add(bodyGroup);

      // Contact shadow disc
      const shadowDisc = new THREE.Mesh(contactGeo, contactMat);
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.y = 0.048;
      charRoot.add(shadowDisc);

      // Status Halo ring at feet
      const haloColor = statusHexForState(p.visualState);
      const haloMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: haloColor,
          transparent: true,
          opacity: 0.82,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.rotation.x = -Math.PI / 2;
      haloMesh.position.y = 0.064;
      charRoot.add(haloMesh);

      // Smart Anti-Overlap Label Sprite (starts compact or expanded depending on live state)
      const initExpanded =
        p.visualState === 'WORKING' || p.visualState === 'AWAITING_APPROVAL';
      const badgeTex = trackTex(
        initExpanded
          ? createExpandedBadgeTexture(
              p.shortName,
              p.roleTag,
              p.visualState,
              p.bubbleText,
              false,
              false,
              maxAnisotropy,
            )
          : createCompactNameTexture(p.shortName, p.visualState, maxAnisotropy),
      );
      const badgeMat = trackMat(
        new THREE.SpriteMaterial({
          map: badgeTex,
          transparent: true,
          depthWrite: false,
        }),
      );
      const badgeSprite = new THREE.Sprite(badgeMat);
      const staggerY = (actorIndex % 3) * 0.055;
      badgeSprite.position.set(0, initExpanded ? 2.12 : 1.78 + staggerY, 0);
      badgeSprite.scale.set(
        initExpanded ? 2.25 : 1.18,
        initExpanded ? 0.84 : 0.31,
        1,
      );
      charRoot.add(badgeSprite);

      // Dedicated Invisible Raycast Hit Proxy
      const hitProxy = new THREE.Mesh(hitProxyGeo, hitProxyMat);
      hitProxy.position.set(0, 1.05, 0);
      hitProxy.userData.agentId = p.agent.id;
      hitProxy.userData.agentName = p.agent.name;
      charRoot.add(hitProxy);
      hitTargets.push(hitProxy);

      scene.add(charRoot);

      actors.set(p.agent.id, {
        agentId: p.agent.id,
        actorIndex,
        root: charRoot,
        bodyGroup,
        leftLeg,
        rightLeg,
        leftArmPivot,
        rightArmPivot,
        visorMesh: visor,
        haloMesh,
        badgeSprite,
        monitorScreens: [leftScreen, rightScreen],
        hitProxy,
        deskPos: { x: homeX, z: homeZ, yaw: pose.facingYaw },
        currentX: homeX,
        currentZ: homeZ,
        currentYaw: pose.facingYaw,
        targetX: homeX,
        targetZ: homeZ,
        targetYaw: pose.facingYaw,
        visualState: p.visualState,
        inScrum: false,
        badgeKey: initExpanded
          ? `E|${p.shortName}|${p.roleTag}|${p.visualState}|${p.bubbleText}|false|false`
          : `C|${p.shortName}|${p.visualState}`,
      });
    });

    // Sync React state -> 3D Actor targets, halos, dual screens, and anti-overlap labels
    const syncActors = () => {
      const visible = visibleIdsRef.current;
      const selected = selectedIdRef.current;
      const hovered = hoveredIdRef.current;
      const scrum = scrumStateRef.current;

      for (const p of presencesRef.current) {
        const actor = actors.get(p.agent.id);
        if (!actor) continue;

        const isVisible = visible.has(p.agent.id);
        actor.root.visible = isVisible;
        actor.hitProxy.visible = isVisible;
        actor.visualState = p.visualState;

        const scrumSeat = scrum.active ? scrum.seats[p.agent.id] : undefined;
        actor.inScrum = Boolean(scrumSeat);

        if (scrumSeat) {
          actor.targetX = scrumSeat.x;
          actor.targetZ = scrumSeat.z;
          actor.targetYaw = scrumSeat.facingYaw;
        } else {
          actor.targetX = actor.deskPos.x;
          actor.targetZ = actor.deskPos.z;
          actor.targetYaw = actor.deskPos.yaw;
        }

        const isSelected = selected === p.agent.id;
        const isHovered = hovered === p.agent.id;

        const statusHex = isSelected ? '#38BDF8' : statusHexForState(p.visualState);
        const haloMat = actor.haloMesh.material as THREE.MeshBasicMaterial;
        haloMat.color.set(statusHex);
        haloMat.opacity =
          isSelected ||
          isHovered ||
          p.visualState === 'WORKING' ||
          p.visualState === 'AWAITING_APPROVAL'
            ? 0.95
            : 0.52;

        // Dual Monitors share one Material per workstation
        const screenMat = actor.monitorScreens[0].material as THREE.MeshStandardMaterial;
        const zone = getZoneForAgentId(p.agent.id);
        if (p.visualState === 'WORKING') {
          screenMat.color.set('#22D3EE');
          screenMat.emissive.set('#22D3EE');
          screenMat.emissiveIntensity = 1.15;
        } else if (p.visualState === 'AWAITING_APPROVAL') {
          screenMat.color.set('#F59E0B');
          screenMat.emissive.set('#F59E0B');
          screenMat.emissiveIntensity = 1.1;
        } else if (p.visualState === 'PAUSED' || p.visualState === 'QUARANTINED') {
          screenMat.color.set('#334155');
          screenMat.emissive.set('#0f172a');
          screenMat.emissiveIntensity = 0.08;
        } else {
          screenMat.color.set(zone.accentHex);
          screenMat.emissive.set(zone.accentHex);
          screenMat.emissiveIntensity = 0.44;
        }

        // Visor glow dim when paused/quarantined
        const visorMat = actor.visorMesh.material as THREE.MeshStandardMaterial;
        visorMat.emissiveIntensity =
          p.visualState === 'PAUSED' || p.visualState === 'QUARANTINED' ? 0.12 : 0.82;

        // Smart Anti-Overlap Label logic:
        // Compact Name-only tag for standby/idle; Expanded Name + Role + Live Bubble for active/alert/selected/hovered
        const shouldExpand =
          p.visualState === 'WORKING' ||
          p.visualState === 'AWAITING_APPROVAL' ||
          isSelected ||
          isHovered;

        const nextKey = shouldExpand
          ? `E|${p.shortName}|${p.roleTag}|${p.visualState}|${p.bubbleText}|${actor.inScrum}|${isSelected}`
          : `C|${p.shortName}|${p.visualState}`;

        if (actor.badgeKey !== nextKey) {
          actor.badgeKey = nextKey;
          const spriteMat = actor.badgeSprite.material as THREE.SpriteMaterial;
          const oldMap = spriteMat.map;
          const newTex = shouldExpand
            ? createExpandedBadgeTexture(
                p.shortName,
                p.roleTag,
                p.visualState,
                p.bubbleText,
                actor.inScrum,
                isSelected,
                maxAnisotropy,
              )
            : createCompactNameTexture(p.shortName, p.visualState, maxAnisotropy);
          textures.push(newTex);
          spriteMat.map = newTex;
          spriteMat.needsUpdate = true;
          if (oldMap) oldMap.dispose();

          const staggerY = (actor.actorIndex % 3) * 0.055;
          actor.badgeSprite.position.set(0, shouldExpand ? 2.14 : 1.78 + staggerY, 0);
          actor.badgeSprite.scale.set(
            shouldExpand ? 2.25 : 1.18,
            shouldExpand ? 0.84 : 0.31,
            1,
          );
        }
      }
    };

    syncActorsRef.current = syncActors;
    syncActors();

    // Camera preset smooth glide state
    let cameraAnimating = false;
    triggerPresetRef.current = (preset: CameraPresetId) => {
      const cfg = CAMERA_PRESETS[preset];
      _camPosTarget.set(...cfg.pos);
      _camLookTarget.set(...cfg.target);
      cameraAnimating = true;
    };

    const handleControlStart = () => {
      cameraAnimating = false;
    };
    controls.addEventListener('start', handleControlStart);

    // Raycasting for 3D Tap & Hover (distinguishes tap from Orbit drag!)
    const raycaster = new THREE.Raycaster();
    let downX = 0;
    let downY = 0;
    let lastHoverTime = 0;

    const getHitAgent = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitTargets, false);
      const first = hits.find((h) => h.object.visible);
      if (!first) return null;
      return {
        agentId: String(first.object.userData.agentId ?? ''),
        agentName: String(first.object.userData.agentName ?? ''),
      };
    };

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const dx = e.clientX - downX;
      const dy = e.clientY - downY;
      if (dx * dx + dy * dy > 64) return;
      const hit = getHitAgent(e.clientX, e.clientY);
      if (hit?.agentId) {
        onSelectRef.current(hit.agentId);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const now = performance.now();
      if (now - lastHoverTime < 60) return;
      lastHoverTime = now;
      const hit = getHitAgent(e.clientX, e.clientY);
      renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
      const nextId = hit?.agentId ?? null;
      if (hoveredIdRef.current !== nextId) {
        hoveredIdRef.current = nextId;
        syncActors();
      }
      setHoveredName((prev) => {
        const next = hit?.agentName ?? null;
        return prev === next ? prev : next;
      });
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL context was interrupted. Switch to 2D Floorplan or reload.');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(280, container.clientWidth);
      const h = Math.max(320, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Software-WebGL-safe Animation Loop (afterDraw fenceSync on SwiftShader, 60fps rAF on GPU)
    let disposed = false;
    let frameId = 0;
    const startMs = performance.now();
    let prevMs = startMs;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 90);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    };

    const tick = () => {
      if (disposed) return;

      const nowMs = performance.now();
      const dt = Math.min((nowMs - prevMs) / 1000, 0.08);
      prevMs = nowMs;
      const elapsed = (nowMs - startMs) / 1000;

      // Smoothly glide camera on preset clicks
      if (cameraAnimating) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camPosTarget.x, 5.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camPosTarget.y, 5.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camPosTarget.z, 5.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _camLookTarget.x, 5.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _camLookTarget.y, 5.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _camLookTarget.z, 5.5, dt);
        if (
          camera.position.distanceToSquared(_camPosTarget) < 0.01 &&
          controls.target.distanceToSquared(_camLookTarget) < 0.01
        ) {
          cameraAnimating = false;
        }
      }

      // Central Round Scrum Table holographic pulse
      const scrumOn = scrumStateRef.current.active;
      holoCenterMat.emissiveIntensity = scrumOn
        ? 0.95 + Math.sin(elapsed * 3.4) * 0.25
        : 0.52;
      holoFloatRing.position.y = scrumOn
        ? 1.14 + Math.sin(elapsed * 2.6) * 0.06
        : 1.02;
      holoFloatMat.opacity = scrumOn ? 0.55 : 0.22;

      // Animated Blinking SOC Server Rack LEDs
      for (let i = 0; i < socBlinkLeds.length; i += 1) {
        const led = socBlinkLeds[i];
        const wave = Math.sin(elapsed * led.speed + led.phase);
        led.material.emissiveIntensity =
          wave > -0.15 ? led.baseIntensity + wave * 0.45 : 0.16;
      }

      // Animate all 34 agent characters (walking stride, desk typing arms, approval beacon, idle breathing)
      let idx = 0;
      for (const actor of actors.values()) {
        idx += 1;
        const dx = actor.targetX - actor.currentX;
        const dz = actor.targetZ - actor.currentZ;
        const distSq = dx * dx + dz * dz;

        if (distSq > 0.0025) {
          // Walking between desk and Round Scrum Table
          actor.currentX = THREE.MathUtils.damp(actor.currentX, actor.targetX, 2.8, dt);
          actor.currentZ = THREE.MathUtils.damp(actor.currentZ, actor.targetZ, 2.8, dt);
          const walkYaw = Math.atan2(dx, dz);
          actor.currentYaw +=
            shortestAngleDelta(actor.currentYaw, walkYaw) * Math.min(1, dt * 8);

          const stride = Math.sin(elapsed * 10 + idx) * 0.44;
          actor.leftLeg.rotation.x = stride;
          actor.rightLeg.rotation.x = -stride;
          // Counter-swinging arms while walking
          actor.leftArmPivot.rotation.x = -stride * 0.85;
          actor.rightArmPivot.rotation.x = stride * 0.85;
          actor.bodyGroup.position.y = Math.abs(Math.sin(elapsed * 10 + idx)) * 0.07;
        } else {
          actor.currentX = actor.targetX;
          actor.currentZ = actor.targetZ;
          actor.currentYaw +=
            shortestAngleDelta(actor.currentYaw, actor.targetYaw) * Math.min(1, dt * 6);
          actor.leftLeg.rotation.x = THREE.MathUtils.damp(actor.leftLeg.rotation.x, 0, 8, dt);
          actor.rightLeg.rotation.x = THREE.MathUtils.damp(actor.rightLeg.rotation.x, 0, 8, dt);

          if (actor.visualState === 'WORKING') {
            // Active typing animation at desk (arms angled forward toward keyboard)
            const typeWave = Math.sin(elapsed * 11 + idx * 1.3);
            actor.leftArmPivot.rotation.x = -0.95 + typeWave * 0.18;
            actor.rightArmPivot.rotation.x = -0.95 - typeWave * 0.18;
            actor.bodyGroup.position.y = Math.sin(elapsed * 5.2 + idx) * 0.025;
          } else if (actor.visualState === 'AWAITING_APPROVAL') {
            // Attention beacon bounce + raised wave on right arm
            actor.leftArmPivot.rotation.x = -0.25;
            actor.rightArmPivot.rotation.x = -2.1 + Math.sin(elapsed * 7 + idx) * 0.25;
            actor.bodyGroup.position.y = Math.abs(Math.sin(elapsed * 4.5 + idx)) * 0.08;
          } else if (actor.visualState === 'IDLE') {
            // Subtle calm idle breathing + relaxed typing/rest posture
            const breath = Math.sin(elapsed * 1.9 + idx * 0.7);
            actor.bodyGroup.position.y = breath * 0.016;
            actor.leftArmPivot.rotation.x = THREE.MathUtils.damp(
              actor.leftArmPivot.rotation.x,
              actor.inScrum ? -0.35 : -0.45 + breath * 0.05,
              6,
              dt,
            );
            actor.rightArmPivot.rotation.x = THREE.MathUtils.damp(
              actor.rightArmPivot.rotation.x,
              actor.inScrum ? -0.35 : -0.45 - breath * 0.05,
              6,
              dt,
            );
          } else {
            actor.bodyGroup.position.y = 0;
            actor.leftArmPivot.rotation.x = THREE.MathUtils.damp(actor.leftArmPivot.rotation.x, 0, 6, dt);
            actor.rightArmPivot.rotation.x = THREE.MathUtils.damp(actor.rightArmPivot.rotation.x, 0, 6, dt);
          }
        }

        actor.root.position.set(actor.currentX, 0, actor.currentZ);
        actor.root.rotation.y = actor.currentYaw;

        if (actor.visualState === 'AWAITING_APPROVAL') {
          const s = 1 + Math.sin(elapsed * 5 + idx) * 0.16;
          actor.haloMesh.scale.set(s, s, 1);
        } else {
          actor.haloMesh.scale.set(1, 1, 1);
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = window.requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      envTarget.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Keyboard shortcut H to toggle bottom HUD pill bar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === 'h' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (webglError) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-3 bg-[#0B111D] p-8 text-center ${
          fullScreen
            ? 'h-dvh w-screen'
            : 'rounded-xl border border-slate-800'
        }`}
      >
        <p className="text-sm font-semibold text-slate-100">
          3D WebGL Viewport Unavailable
        </p>
        <p className="max-w-md text-xs text-slate-400">{webglError}</p>
        <button
          type="button"
          onClick={onFallbackTo2D}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
        >
          <MapIcon className="h-4 w-4" />
          <span>Switch to 2D Floorplan</span>
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="virtual-office-3d"
      data-scrum-active={scrumState.active ? 'true' : 'false'}
      data-fullscreen={fullScreen ? 'true' : 'false'}
      className={
        fullScreen
          ? 'relative h-dvh w-screen overflow-hidden bg-[#070b14]'
          : 'w-full overflow-hidden rounded-xl border border-slate-800 bg-[#070b14]'
      }
    >
      {/* Relative Canvas Stage */}
      <div className={fullScreen ? 'relative h-full w-full' : 'relative w-full'}>
        <div
          ref={mountRef}
          className={
            fullScreen
              ? 'h-full w-full'
              : 'h-[460px] w-full sm:h-[540px] lg:h-[620px]'
          }
          aria-label="Interactive 3D Isometric Virtual Company Office with 35 Agents and Central Round Scrum Table"
        />

        {/* Embedded mode context strip (hidden in fullScreen where App.tsx renders the floating HQ HUD) */}
        {!fullScreen && (
          <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-24px)] flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-slate-800/90 bg-[#090d16]/90 px-3 py-1.5 text-[11px] text-slate-300">
            <span className="font-semibold text-slate-100">3D Isometric HQ</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-mono text-slate-400">
              {scrumState.active
                ? `${scrumState.reason} (${scrumState.participantIds.length} at table)`
                : '34 desks · Drag to orbit · Pinch to zoom · Tap any agent'}
            </span>
            {hoveredName && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="font-semibold text-sky-300">{hoveredName}</span>
              </>
            )}
          </div>
        )}

        {/* Subtle desktop hover indicator when in fullScreen */}
        {fullScreen && hoveredName && (
          <div className="pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2 rounded-full border border-sky-500/50 bg-[#0b111d]/92 px-3 py-1 text-[11px] font-semibold text-sky-200 sm:top-3.5">
            Tap to inspect {hoveredName}
          </div>
        )}

        {/* Compact Single-Row Auto-Collapsible Bottom Floating Pill Bar (zero backdrop-filter over WebGL) */}
        <div
          className={`pointer-events-none absolute inset-x-0 z-20 flex justify-center px-2.5 ${
            fullScreen ? 'bottom-3.5 pb-safe' : 'bottom-3'
          }`}
        >
          {dockCollapsed ? (
            <button
              type="button"
              onClick={() => setDockCollapsed(false)}
              aria-expanded={false}
              aria-label="Expand 3D camera controls"
              className="pointer-events-auto inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-slate-700/90 bg-[#0b111d]/92 px-3.5 py-1 text-[11px] font-medium text-slate-200 shadow-lg hover:border-slate-500 hover:text-white"
            >
              <Compass className="h-3.5 w-3.5 text-sky-400" />
              <span>Controls</span>
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            </button>
          ) : (
            <div
              data-testid="3d-floating-pill-bar"
              className="pointer-events-auto flex max-w-[calc(100vw-16px)] items-center gap-0.5 rounded-full border border-slate-700/90 bg-[#0b111d]/92 px-1.5 py-1 shadow-2xl sm:gap-1 sm:px-2 sm:py-1.5"
            >
              {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setActivePreset(id);
                    triggerPresetRef.current?.(id);
                  }}
                  className={`min-h-[32px] shrink-0 rounded-full px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-2.5 ${
                    activePreset === id
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {CAMERA_PRESETS[id].label}
                </button>
              ))}

              <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-slate-700/80" />

              <button
                type="button"
                onClick={() => setManualScrum((v) => !v)}
                className={`inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors sm:px-2.5 ${
                  scrumState.active
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                }`}
              >
                <Users className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">{manualScrum ? 'Desks' : 'Gather'}</span>
                <span className="hidden sm:inline">{manualScrum ? 'Desks' : 'Gather Table'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActivePreset('isometric');
                  triggerPresetRef.current?.('isometric');
                }}
                aria-label="Reset 3D camera view"
                title="Reset camera"
                className="hidden min-h-[32px] min-w-[32px] shrink-0 items-center justify-center rounded-full text-slate-300 hover:bg-slate-800 hover:text-white sm:inline-flex"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setDockCollapsed(true)}
                aria-expanded={true}
                aria-label="Collapse 3D camera controls"
                title="Collapse bar (H)"
                className="inline-flex min-h-[32px] min-w-[30px] shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-800 hover:text-white sm:min-w-[32px]"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Static Legend Footer (only shown in embedded Control Center mode) */}
      {!fullScreen && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-[#090d16] px-4 py-2 text-[11px] text-slate-400">
          <span>Tap any 3D agent character to open their 1-Click Control Drawer.</span>
          <span className="font-mono text-slate-500">
            Cyan Working · Amber Needs 1-Click · Emerald Standby · Red Locked
          </span>
        </div>
      )}
    </div>
  );
}
