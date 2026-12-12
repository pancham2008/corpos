import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Map as MapIcon,
  Play,
  RotateCcw,
  Square,
  Users,
} from 'lucide-react';
import type { PersistedCorpState } from '../core/types.ts';
import {
  getZoneForAgentId,
  OFFICE_ZONES,
  type AgentOfficePresence,
  type AgentVisualState,
  type OfficeZoneId,
} from '../core/virtualOffice.ts';
import {
  buildDesk3DLayout,
  deriveScrumState3D,
  OFFICE_FLOOR_3D,
  OFFICE_ZONES_3D,
  SCRUM_TABLE_3D,
  ZONE_CAMERA_PRESETS_3D,
} from '../core/virtualOffice3d.ts';
import {
  createConcretePlanter,
  createCurvedWorkstation,
  createHolographicWarRoom,
  createOffice3DAssetKit,
  createSculptedDroidAvatar,
  createSocServerRacks,
} from './office3d/proceduralModels.ts';
import {
  createCompactNameTexture,
  createContactShadowTexture,
  createExpandedBadgeTexture,
  createObsidianSlateFloorTextures,
  createZonePillTexture,
  statusHexForState,
} from './office3d/proceduralTextures.ts';

export type GraphicsQualityMode = 'ultra' | 'balanced';

export interface VirtualOffice3DProps {
  state: PersistedCorpState;
  presences: AgentOfficePresence[];
  visibleAgentIds: Set<string>;
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string) => void;
  onFallbackTo2D: () => void;
  /** Renders 100dvh edge-to-edge full-screen HQ mode without outer card chrome */
  fullScreen?: boolean;
  /** Ultra enables selective UnrealBloomPass (skipped automatically on software WebGL); Balanced renders direct PBR */
  graphicsMode?: GraphicsQualityMode;
  /** Incrementing command token to fly camera smoothly to a specific agent desk */
  focusAgentRequest?: { agentId: string; seq: number } | null;
  /** Incrementing command token to fly camera smoothly to one of the 6 department zones */
  focusZoneRequest?: { zoneId: OfficeZoneId; seq: number } | null;
}

type CameraPresetId = 'isometric' | 'scrum' | 'sales' | 'soc';

const CAMERA_PRESETS: Record<
  CameraPresetId,
  { pos: [number, number, number]; target: [number, number, number]; label: string }
> = {
  isometric: { pos: [21.5, 18.6, 22.8], target: [0, 0.85, 0.3], label: 'Isometric' },
  scrum: { pos: [7.6, 8.2, 8.8], target: [0, 1.35, 0.4], label: 'Scrum' },
  sales: { pos: [-18.2, 11.4, 10.8], target: [-10.3, 0.85, 0.6], label: 'Sales' },
  soc: { pos: [0.6, 9.8, 3.8], target: [0, 1.15, -8.1], label: 'SOC' },
};

// Module-scoped scratch vectors for zero-GC animation ticks
const _camPosTarget = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _pointerNdc = new THREE.Vector2();
const _actorPosScratch = new THREE.Vector3();

function detectWebGLCapability(): { available: boolean; isSoftwareGl: boolean } {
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

function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.innerWidth < 768 ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  );
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

interface AgentActor3D {
  agentId: string;
  actorIndex: number;
  zoneId: OfficeZoneId;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftForearmPivot: THREE.Group;
  rightForearmPivot: THREE.Group;
  visorMesh: THREE.Mesh;
  haloMesh: THREE.Mesh;
  pulseRingMesh: THREE.Mesh;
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
  isExpandedBadge: boolean;
}

export function VirtualOffice3D({
  state,
  presences,
  visibleAgentIds,
  selectedAgentId,
  onSelectAgent,
  onFallbackTo2D,
  fullScreen = false,
  graphicsMode = 'ultra',
  focusAgentRequest = null,
  focusZoneRequest = null,
}: VirtualOffice3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [manualScrum, setManualScrum] = useState(false);
  const [autoTour, setAutoTour] = useState(false);
  const [activePreset, setActivePreset] = useState<CameraPresetId | OfficeZoneId>('isometric');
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

  const graphicsModeRef = useRef<GraphicsQualityMode>(graphicsMode);
  graphicsModeRef.current = graphicsMode;

  const autoTourRef = useRef<boolean>(autoTour);
  autoTourRef.current = autoTour;

  const triggerPresetRef = useRef<((preset: CameraPresetId) => void) | null>(null);
  const triggerZoneFocusRef = useRef<((zoneId: OfficeZoneId) => void) | null>(null);
  const triggerAgentFocusRef = useRef<((agentId: string) => void) | null>(null);
  const syncActorsRef = useRef<(() => void) | null>(null);
  const syncGraphicsRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    syncActorsRef.current?.();
  }, [presences, visibleAgentIds, selectedAgentId, scrumState]);

  useEffect(() => {
    syncGraphicsRef.current?.();
  }, [graphicsMode]);

  useEffect(() => {
    if (focusAgentRequest?.agentId) {
      setAutoTour(false);
      triggerAgentFocusRef.current?.(focusAgentRequest.agentId);
    }
  }, [focusAgentRequest]);

  useEffect(() => {
    if (focusZoneRequest?.zoneId) {
      setAutoTour(false);
      setActivePreset(focusZoneRequest.zoneId);
      triggerZoneFocusRef.current?.(focusZoneRequest.zoneId);
    }
  }, [focusZoneRequest]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const { available, isSoftwareGl } = detectWebGLCapability();
    if (!available) {
      setWebglError(
        'WebGL 3D acceleration is unavailable on this browser. Switched cleanly to 2D Office Fallback.',
      );
      return;
    }

    const reducedMotion = prefersReducedMotion();
    const mobileDevice = isMobileViewport();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError(
        'Unable to initialize WebGL 3D renderer on this device. Use 2D Office Fallback instead.',
      );
      return;
    }

    const getCappedDpr = (mode: GraphicsQualityMode): number => {
      if (isSoftwareGl) return 1;
      const raw = window.devicePixelRatio || 1;
      if (mobileDevice) return Math.min(raw, mode === 'ultra' ? 1.5 : 1.25);
      return Math.min(raw, mode === 'ultra' ? 1.75 : 1.4);
    };

    const initW = Math.max(320, container.clientWidth);
    const initH = Math.max(380, container.clientHeight);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(getCappedDpr(graphicsModeRef.current));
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

    // === SCENE, HORIZON FOG & STUDIO ROOM ENVIRONMENT (PBR Reflections) ===
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#060a12');
    scene.fog = new THREE.FogExp2('#060a12', 0.0095);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Isometric-angle Perspective Camera (wider portrait framing on mobile)
    const isPortrait = initW / initH < 0.78;
    const portraitScale = isPortrait ? 1.44 : 1;
    const camera = new THREE.PerspectiveCamera(
      isPortrait ? 40 : 34,
      initW / initH,
      0.5,
      190,
    );
    camera.position.set(
      CAMERA_PRESETS.isometric.pos[0] * portraitScale,
      CAMERA_PRESETS.isometric.pos[1] * portraitScale,
      CAMERA_PRESETS.isometric.pos[2] * portraitScale,
    );

    // Touch-friendly OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.isometric.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.enablePan = true;
    controls.enableZoom = true;
    controls.enableRotate = true;
    controls.screenSpacePanning = false;
    controls.minDistance = 6.5;
    controls.maxDistance = 56;
    controls.maxPolarAngle = Math.PI / 2.22;
    controls.minPolarAngle = 0.25;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.update();

    // === SELECTIVE CINEMATIC BLOOM COMPOSER (Ultra mode on GPU; auto-skipped on SwiftShader/Balanced) ===
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      const renderPass = new RenderPass(scene, camera);
      composer.addPass(renderPass);

      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(initW, initH),
        0.45, // strength
        0.35, // radius
        0.72, // threshold: ONLY emissive holograms, visors, LED strips & screens bloom
      );
      composer.addPass(bloomPass);

      const outputPass = new OutputPass();
      composer.addPass(outputPass);
    }

    syncGraphicsRef.current = () => {
      const mode = graphicsModeRef.current;
      renderer.setPixelRatio(getCappedDpr(mode));
      const w = Math.max(280, container.clientWidth);
      const h = Math.max(320, container.clientHeight);
      renderer.setSize(w, h, false);
      if (composer && bloomPass) {
        composer.setPixelRatio(getCappedDpr(mode));
        composer.setSize(w, h);
        bloomPass.resolution.set(w, h);
        bloomPass.enabled = mode === 'ultra';
      }
    };

    // === 3-POINT ARCHITECTURAL LIGHTING RIG (Warm Key + Cool Hemisphere + Crisp Cyan Rim) ===
    const hemiLight = new THREE.HemisphereLight('#93c5fd', '#090e1a', 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff2e2', 1.65);
    keyLight.position.set(17, 27, 19);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -21;
      keyLight.shadow.camera.right = 21;
      keyLight.shadow.camera.top = 17;
      keyLight.shadow.camera.bottom = -17;
      keyLight.shadow.camera.near = 6;
      keyLight.shadow.camera.far = 68;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.78);
    rimLight.position.set(-19, 13, -17);
    scene.add(rimLight);

    // Track disposable resources for leak-free unmount
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const kit = createOffice3DAssetKit(
      isSoftwareGl,
      maxAnisotropy,
      geometries,
      materials,
      textures,
    );

    // === POLISHED OBSIDIAN-SLATE REFLECTIVE FLOOR SLAB ===
    const slateTex = createObsidianSlateFloorTextures(maxAnisotropy);
    kit.trackTex(slateTex.map);
    kit.trackTex(slateTex.bumpMap);
    kit.trackTex(slateTex.roughnessMap);
    const contactShadowTex = kit.trackTex(createContactShadowTexture());

    const floorSlabGeo = kit.trackGeo(
      new THREE.BoxGeometry(OFFICE_FLOOR_3D.width, 0.44, OFFICE_FLOOR_3D.depth),
    );
    const floorTopMat = kit.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#dde6f2',
        map: slateTex.map,
        bumpMap: slateTex.bumpMap,
        bumpScale: 0.022,
        roughnessMap: slateTex.roughnessMap,
        roughness: 0.30,
        metalness: 0.26,
        envMapIntensity: 0.55,
      }),
    );
    const floorSideMat = kit.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#0b111e',
        roughness: 0.45,
        metalness: 0.55,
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
    floorMesh.position.set(0, -0.22, 0.2);
    floorMesh.receiveShadow = !isSoftwareGl;
    scene.add(floorMesh);

    // Subtle outer architectural plinth trim with soft ambient perimeter glow
    const plinthLip = new THREE.Mesh(
      kit.trackGeo(new THREE.BoxGeometry(OFFICE_FLOOR_3D.width + 0.5, 0.14, OFFICE_FLOOR_3D.depth + 0.5)),
      kit.gunmetalMat,
    );
    plinthLip.position.set(0, -0.37, 0.2);
    scene.add(plinthLip);

    // Architectural North Back-Wall + Recessed Cove Lighting
    const wallMat = kit.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#0e1626',
        roughness: 0.65,
        metalness: 0.32,
      }),
    );
    const northWall = new THREE.Mesh(
      kit.trackGeo(new THREE.BoxGeometry(OFFICE_FLOOR_3D.width, 2.5, 0.3)),
      wallMat,
    );
    northWall.position.set(0, 1.25, -OFFICE_FLOOR_3D.depth / 2 + 0.35);
    northWall.receiveShadow = !isSoftwareGl;
    scene.add(northWall);

    const northWallCap = new THREE.Mesh(
      kit.trackGeo(new THREE.BoxGeometry(OFFICE_FLOOR_3D.width, 0.09, 0.36)),
      kit.gunmetalMat,
    );
    northWallCap.position.set(0, 2.52, -OFFICE_FLOOR_3D.depth / 2 + 0.35);
    scene.add(northWallCap);

    // Color-coded cove strips along North Wing wall (Ice Blue | Crimson | Electric Cyan)
    const addWallCove = (cx: number, width: number, hex: string) => {
      const cove = new THREE.Mesh(
        kit.trackGeo(new THREE.BoxGeometry(width, 0.048, 0.05)),
        kit.trackMat(
          new THREE.MeshStandardMaterial({
            color: hex,
            emissive: hex,
            emissiveIntensity: 1.4,
            roughness: 0.2,
            metalness: 0.2,
          }),
        ),
      );
      cove.position.set(cx, 2.34, -OFFICE_FLOOR_3D.depth / 2 + 0.52);
      scene.add(cove);
    };
    addWallCove(-10.5, 9.0, '#38BDF8');
    addWallCove(0, 9.2, '#F43F5E');
    addWallCove(10.5, 9.0, '#06B6D4');

    // === DARK-TINTED FROSTED GLASS PARTITIONS WITH BRUSHED GUNMETAL FRAMES ===
    const frostedGlassMat = kit.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1e3a5f',
        emissive: '#0c2740',
        emissiveIntensity: 0.18,
        transparent: true,
        opacity: 0.24,
        roughness: 0.22,
        metalness: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );

    const addFrostedGlassPartition = (
      x: number,
      z: number,
      length: number,
      rotY: number,
      accentHex: string,
      height = 1.95,
    ) => {
      const part = new THREE.Group();
      part.position.set(x, 0, z);
      part.rotation.y = rotY;

      const pane = new THREE.Mesh(
        kit.trackGeo(new THREE.BoxGeometry(length, height, 0.042)),
        frostedGlassMat,
      );
      pane.position.y = height / 2 + 0.08;

      const bottomRail = new THREE.Mesh(
        kit.trackGeo(new THREE.BoxGeometry(length + 0.08, 0.1, 0.11)),
        kit.gunmetalMat,
      );
      bottomRail.position.y = 0.05;

      const topRail = new THREE.Mesh(
        kit.trackGeo(new THREE.BoxGeometry(length + 0.08, 0.065, 0.095)),
        kit.gunmetalMat,
      );
      topRail.position.y = height + 0.09;

      const ledBaseStrip = new THREE.Mesh(
        kit.trackGeo(new THREE.BoxGeometry(length - 0.12, 0.025, 0.12)),
        kit.trackMat(
          new THREE.MeshStandardMaterial({
            color: accentHex,
            emissive: accentHex,
            emissiveIntensity: 1.25,
            roughness: 0.22,
            metalness: 0.2,
          }),
        ),
      );
      ledBaseStrip.position.y = 0.022;

      const postGeo = kit.trackGeo(new THREE.BoxGeometry(0.085, height + 0.12, 0.11));
      const postL = new THREE.Mesh(postGeo, kit.gunmetalMat);
      postL.position.set(-length / 2, height / 2 + 0.06, 0);
      const postR = new THREE.Mesh(postGeo, kit.gunmetalMat);
      postR.position.set(length / 2, height / 2 + 0.06, 0);
      const postMid = new THREE.Mesh(
        kit.trackGeo(new THREE.BoxGeometry(0.05, height + 0.06, 0.08)),
        kit.gunmetalMat,
      );
      postMid.position.set(0, height / 2 + 0.06, 0);

      part.add(pane, bottomRail, topRail, ledBaseStrip, postL, postR, postMid);
      scene.add(part);
    };

    // North Wing dividers: Executive | SOC | Engineering
    addFrostedGlassPartition(-5.3, -7.8, 5.4, Math.PI / 2, '#38BDF8', 2.0);
    addFrostedGlassPartition(5.3, -7.8, 5.4, Math.PI / 2, '#06B6D4', 2.0);
    // Wing dividers separating Sales (West) & R&D (East) from North Wing
    addFrostedGlassPartition(-10.8, -4.65, 7.2, 0, '#10B981', 1.55);
    addFrostedGlassPartition(10.8, -4.65, 7.2, 0, '#F59E0B', 1.55);
    // Low architectural frosted glass framing South Ops Wing
    addFrostedGlassPartition(-11.45, 8.4, 4.6, Math.PI / 2, '#A855F7', 1.35);
    addFrostedGlassPartition(11.45, 8.4, 4.6, Math.PI / 2, '#A855F7', 1.35);

    // === 6 COLOR-CODED ZONE PADS, GLOWING LED FLOOR BORDERS & GLASSMORPHIC PILLS ===
    const zoneCountById = new Map(OFFICE_ZONES.map((z) => [z.id, z.agentIds.length]));
    const zoneSigns: THREE.Sprite[] = [];

    const zonePillLabels: Record<OfficeZoneId, string> = {
      executive: 'EXECUTIVE SUITE',
      cybersecurity: 'CYBERSECURITY SOC',
      engineering: 'ENGINEERING & QA LAB',
      sales_growth: 'SALES & GROWTH',
      ops_admin: 'OPS · HR · FINANCE · LEGAL',
      rnd_data: 'R&D · PRODUCT · DATA',
    };

    for (const zDef of OFFICE_ZONES_3D) {
      const zoneGroup = new THREE.Group();

      // Subtle translucent dark matte zone tint so beveled obsidian-slate floor tiles stay visible without white-out glare
      const pad = new THREE.Mesh(
        kit.trackGeo(new THREE.PlaneGeometry(zDef.width - 0.14, zDef.depth - 0.14)),
        kit.trackMat(
          new THREE.MeshStandardMaterial({
            color: '#070d19',
            emissive: zDef.accentHex,
            emissiveIntensity: 0.05,
            transparent: true,
            opacity: 0.32,
            roughness: 0.88,
            metalness: 0.04,
            envMapIntensity: 0.12,
            depthWrite: false,
          }),
        ),
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(zDef.cx, 0.012, zDef.cz);
      zoneGroup.add(pad);

      // Glowing 4-sided LED floor borders
      const borderMat = kit.zoneAccentMats.get(zDef.id) ?? kit.gunmetalMat;
      const hBarGeo = kit.trackGeo(new THREE.BoxGeometry(zDef.width, 0.044, 0.08));
      const vBarGeo = kit.trackGeo(new THREE.BoxGeometry(0.08, 0.044, zDef.depth));

      const topBar = new THREE.Mesh(hBarGeo, borderMat);
      topBar.position.set(zDef.cx, 0.028, zDef.cz - zDef.depth / 2 + 0.04);
      const botBar = new THREE.Mesh(hBarGeo, borderMat);
      botBar.position.set(zDef.cx, 0.028, zDef.cz + zDef.depth / 2 - 0.04);
      const leftBar = new THREE.Mesh(vBarGeo, borderMat);
      leftBar.position.set(zDef.cx - zDef.width / 2 + 0.04, 0.028, zDef.cz);
      const rightBar = new THREE.Mesh(vBarGeo, borderMat);
      rightBar.position.set(zDef.cx + zDef.width / 2 - 0.04, 0.028, zDef.cz);
      zoneGroup.add(topBar, botBar, leftBar, rightBar);

      // Clean non-overlapping glassmorphic Department Pill positioned cleanly above back edge
      const signTex = kit.trackTex(
        createZonePillTexture(
          zonePillLabels[zDef.id] ?? zDef.name,
          zoneCountById.get(zDef.id) ?? 0,
          zDef.accentHex,
          maxAnisotropy,
        ),
      );
      const signMat = kit.trackMat(
        new THREE.SpriteMaterial({
          map: signTex,
          transparent: true,
          depthWrite: false,
        }),
      );
      const signSprite = new THREE.Sprite(signMat);
      const signY = zDef.id === 'ops_admin' ? 2.65 : 3.05;
      const signZ =
        zDef.id === 'ops_admin'
          ? zDef.cz + zDef.depth / 2 - 0.18
          : zDef.cz - zDef.depth / 2 + 0.25;
      signSprite.position.set(zDef.cx, signY, signZ);
      signSprite.scale.set(4.75, 0.72, 1);
      zoneGroup.add(signSprite);
      zoneSigns.push(signSprite);

      scene.add(zoneGroup);
    }

    // === CENTRAL HOLOGRAPHIC WAR-ROOM TABLE ===
    const warRoom = createHolographicWarRoom(kit);
    scene.add(warRoom.group);

    // === CYBERSECURITY SOC SERVER CABINETS ===
    const socRacks = createSocServerRacks(kit);
    scene.add(socRacks.group);

    // === MINIMALIST CONCRETE PLANTERS FRAMING WAR ROOM & CORNERS ===
    const planterCoords: [number, number, number][] = [
      [-4.65, -3.55, 0.92],
      [4.65, -3.55, 0.92],
      [-4.65, 4.35, 0.92],
      [4.65, 4.35, 0.92],
      [-15.7, -10.3, 1.1],
      [15.7, -10.3, 1.1],
      [-15.6, 10.2, 1.05],
      [15.6, 10.2, 1.05],
    ];
    planterCoords.forEach(([px, pz, sc]) => {
      const planter = createConcretePlanter(kit, sc);
      planter.position.set(px, 0, pz);
      scene.add(planter);
    });

    // Shared actor floor shadows, status halos, pulse rings & raycast proxies
    const haloGeo = kit.trackGeo(new THREE.RingGeometry(0.42, 0.54, 28));
    const pulseRingGeo = kit.trackGeo(new THREE.RingGeometry(0.56, 0.66, 28));
    const contactGeo = kit.trackGeo(new THREE.CircleGeometry(0.5, 22));
    const hitProxyGeo = kit.trackGeo(new THREE.CylinderGeometry(0.62, 0.62, 2.35, 10));

    const contactMat = kit.trackMat(
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      }),
    );
    const hitProxyMat = kit.trackMat(new THREE.MeshBasicMaterial({ visible: false }));

    // === BUILD ALL 41 CURVED WORKSTATIONS + 41 SCULPTED DROID SPECIALISTS ===
    const deskLayout = buildDesk3DLayout();
    const actors = new Map<string, AgentActor3D>();
    const hitTargets: THREE.Object3D[] = [];

    presencesRef.current.forEach((p, actorIndex) => {
      const zone = getZoneForAgentId(p.agent.id);
      const pose = deskLayout[p.agent.id] ?? {
        agentId: p.agent.id,
        zoneId: zone.id,
        x: 0,
        z: 0,
        facingYaw: 0,
      };

      // Live Procedural Emissive Monitor Screen Material (per workstation so real status modulates brightness)
      const deptScreenTex = kit.deptScreenTextures.get(zone.id) ?? null;
      const screenMat = kit.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: deptScreenTex,
          emissive: zone.accentHex,
          emissiveMap: deptScreenTex,
          emissiveIntensity: 0.95,
          roughness: 0.16,
          metalness: 0.12,
        }),
      );

      // Curved Workstation + Ergonomic Mesh Swivel Chair
      const workstation = createCurvedWorkstation(kit, zone, screenMat);
      workstation.group.position.set(pose.x, 0, pose.z);
      workstation.group.rotation.y = pose.facingYaw;
      scene.add(workstation.group);

      // Sculpted Humanoid-Droid Specialist (grounded bottom-center at y = 0)
      const charRoot = new THREE.Group();
      const seatOffsetX = -Math.sin(pose.facingYaw) * 0.28;
      const seatOffsetZ = -Math.cos(pose.facingYaw) * 0.28;
      const homeX = pose.x + seatOffsetX;
      const homeZ = pose.z + seatOffsetZ;
      charRoot.position.set(homeX, 0, homeZ);
      charRoot.rotation.y = pose.facingYaw;

      const droid = createSculptedDroidAvatar(kit, zone);
      charRoot.add(droid.bodyGroup);

      // Grounding Contact Shadow
      const shadowDisc = new THREE.Mesh(contactGeo, contactMat);
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.y = 0.044;
      charRoot.add(shadowDisc);

      // Base Status Halo Ring
      const haloColor = statusHexForState(p.visualState);
      const haloMat = kit.trackMat(
        new THREE.MeshBasicMaterial({
          color: haloColor,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.rotation.x = -Math.PI / 2;
      haloMesh.position.y = 0.058;
      charRoot.add(haloMesh);

      // Active Pulse Ring (TRUTHFULLY visible ONLY when status is WORKING or AWAITING_APPROVAL)
      const pulseMat = kit.trackMat(
        new THREE.MeshBasicMaterial({
          color: haloColor,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const pulseRingMesh = new THREE.Mesh(pulseRingGeo, pulseMat);
      pulseRingMesh.rotation.x = -Math.PI / 2;
      pulseRingMesh.position.y = 0.062;
      pulseRingMesh.visible = false;
      charRoot.add(pulseRingMesh);

      // Distance-Aware Label Sprite
      const initExpanded =
        p.visualState === 'WORKING' || p.visualState === 'AWAITING_APPROVAL';
      const badgeTex = kit.trackTex(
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
      const badgeMat = kit.trackMat(
        new THREE.SpriteMaterial({
          map: badgeTex,
          transparent: true,
          depthWrite: false,
        }),
      );
      const badgeSprite = new THREE.Sprite(badgeMat);
      const staggerY = (actorIndex % 3) * 0.05;
      badgeSprite.position.set(0, initExpanded ? 2.15 : 1.76 + staggerY, 0);
      badgeSprite.scale.set(
        initExpanded ? 2.18 : 1.12,
        initExpanded ? 0.8 : 0.28,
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
        zoneId: zone.id,
        root: charRoot,
        bodyGroup: droid.bodyGroup,
        headGroup: droid.headGroup,
        leftLeg: droid.leftLeg,
        rightLeg: droid.rightLeg,
        leftArmPivot: droid.leftArmPivot,
        rightArmPivot: droid.rightArmPivot,
        leftForearmPivot: droid.leftForearmPivot,
        rightForearmPivot: droid.rightForearmPivot,
        visorMesh: droid.visorMesh,
        haloMesh,
        pulseRingMesh,
        badgeSprite,
        monitorScreens: workstation.screens,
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
        isExpandedBadge: initExpanded,
        badgeKey: initExpanded
          ? `E|${p.shortName}|${p.roleTag}|${p.visualState}|${p.bubbleText}|false|false`
          : `C|${p.shortName}|${p.visualState}`,
      });
    });

    // === SYNC REACT STATE -> 3D ACTORS (Truthful Status Semantics) ===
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
        const isActiveWork =
          p.visualState === 'WORKING' || p.visualState === 'AWAITING_APPROVAL';

        const statusHex = isSelected ? '#38BDF8' : statusHexForState(p.visualState);
        const haloMat = actor.haloMesh.material as THREE.MeshBasicMaterial;
        haloMat.color.set(statusHex);
        haloMat.opacity = isSelected || isHovered || isActiveWork ? 0.92 : 0.4;

        // Truthful Status != Animation: Active pulse ring ONLY on real active/awaiting agents
        actor.pulseRingMesh.visible = isActiveWork || isSelected;
        const pulseMat = actor.pulseRingMesh.material as THREE.MeshBasicMaterial;
        pulseMat.color.set(statusHex);

        // Emissive Monitor Intensity reflects real agent status
        const screenMat = actor.monitorScreens[0].material as THREE.MeshStandardMaterial;
        const zone = getZoneForAgentId(p.agent.id);
        if (p.visualState === 'WORKING') {
          screenMat.emissive.set('#22D3EE');
          screenMat.emissiveIntensity = 1.45;
        } else if (p.visualState === 'AWAITING_APPROVAL') {
          screenMat.emissive.set('#F59E0B');
          screenMat.emissiveIntensity = 1.4;
        } else if (p.visualState === 'PAUSED' || p.visualState === 'QUARANTINED') {
          screenMat.emissive.set('#0f172a');
          screenMat.emissiveIntensity = 0.08;
        } else {
          screenMat.emissive.set(zone.accentHex);
          screenMat.emissiveIntensity = 0.72;
        }

        // Visor glow reflects real status (bright emissive when active/standby, dimmed when paused/quarantined)
        const visorMat = actor.visorMesh.material as THREE.MeshStandardMaterial;
        if (p.visualState === 'PAUSED' || p.visualState === 'QUARANTINED') {
          visorMat.emissiveIntensity = 0.14;
        } else if (isActiveWork) {
          visorMat.emissiveIntensity = 1.65;
        } else {
          visorMat.emissiveIntensity = 0.95;
        }

        const shouldExpand = isActiveWork || isSelected || isHovered;
        actor.isExpandedBadge = shouldExpand;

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

          const staggerY = (actor.actorIndex % 3) * 0.05;
          actor.badgeSprite.position.set(0, shouldExpand ? 2.18 : 1.76 + staggerY, 0);
          actor.badgeSprite.scale.set(
            shouldExpand ? 2.18 : 1.12,
            shouldExpand ? 0.8 : 0.28,
            1,
          );
        }
      }
    };

    syncActorsRef.current = syncActors;
    syncActors();

    // === CAMERA GLIDE CONTROLS (Presets, Department Focus, Agent Fly-To & Auto-Tour) ===
    let cameraAnimating = false;

    const flyCameraTo = (
      pos: [number, number, number],
      target: [number, number, number],
    ) => {
      _camPosTarget.set(pos[0], pos[1], pos[2]);
      _camLookTarget.set(target[0], target[1], target[2]);
      cameraAnimating = true;
    };

    triggerPresetRef.current = (preset: CameraPresetId) => {
      const cfg = CAMERA_PRESETS[preset];
      flyCameraTo(cfg.pos, cfg.target);
    };

    triggerZoneFocusRef.current = (zoneId: OfficeZoneId) => {
      const cfg = ZONE_CAMERA_PRESETS_3D[zoneId];
      if (cfg) flyCameraTo(cfg.pos, cfg.target);
    };

    triggerAgentFocusRef.current = (agentId: string) => {
      const actor = actors.get(agentId);
      if (!actor) return;
      const yaw = actor.targetYaw;
      // Position camera cleanly in front & elevated above the agent's curved workstation
      const frontDist = 5.4;
      const sideOffset = 2.6;
      const camX = actor.targetX + Math.sin(yaw) * frontDist + Math.cos(yaw) * sideOffset;
      const camZ = actor.targetZ + Math.cos(yaw) * frontDist - Math.sin(yaw) * sideOffset;
      flyCameraTo([camX, 5.2, camZ], [actor.targetX, 1.05, actor.targetZ]);
    };

    const handleControlStart = () => {
      cameraAnimating = false;
      if (autoTourRef.current) {
        setAutoTour(false);
      }
    };
    controls.addEventListener('start', handleControlStart);

    // === RAYCASTING FOR 3D TAP & HOVER ===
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
      if (now - lastHoverTime < 65) return;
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

    // === GRACEFUL WEBGL CONTEXT LOSS & RECOVERY ===
    let isContextLost = false;
    const onContextLost = (e: Event) => {
      e.preventDefault();
      isContextLost = true;
      setContextLost(true);
    };
    const onContextRestored = () => {
      isContextLost = false;
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(280, container.clientWidth);
      const h = Math.max(320, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      if (composer && bloomPass) {
        composer.setSize(w, h);
        bloomPass.resolution.set(w, h);
      }
    });
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // === VISIBILITY-AWARE & SOFTWARE-WEBGL-SAFE ANIMATION LOOP ===
    let disposed = false;
    let frameId = 0;
    let pausedByHidden = typeof document !== 'undefined' && document.hidden;
    const startMs = performance.now();
    let prevMs = startMs;
    let tourAngle = Math.atan2(camera.position.z, camera.position.x);

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 90);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed || pausedByHidden) {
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

    const scheduleNext = () => {
      if (disposed || pausedByHidden) return;
      if (isSoftwareGl) afterDraw(tick);
      else frameId = window.requestAnimationFrame(tick);
    };

    const tick = () => {
      if (disposed || pausedByHidden) return;
      if (isContextLost) {
        scheduleNext();
        return;
      }

      const nowMs = performance.now();
      const dt = Math.min((nowMs - prevMs) / 1000, 0.08);
      prevMs = nowMs;
      const elapsed = (nowMs - startMs) / 1000;
      const motionScale = reducedMotion ? 0 : 1;

      // Smooth Camera Glide OR Optional User-Triggered Auto-Tour
      if (cameraAnimating) {
        const dampRate = reducedMotion ? 100 : 5.2;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camPosTarget.x, dampRate, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camPosTarget.y, dampRate, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camPosTarget.z, dampRate, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _camLookTarget.x, dampRate, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _camLookTarget.y, dampRate, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _camLookTarget.z, dampRate, dt);
        if (
          camera.position.distanceToSquared(_camPosTarget) < 0.015 &&
          controls.target.distanceToSquared(_camLookTarget) < 0.015
        ) {
          cameraAnimating = false;
        }
      } else if (autoTourRef.current && !reducedMotion) {
        tourAngle += dt * 0.14;
        const radius = 26.5;
        camera.position.x = THREE.MathUtils.damp(
          camera.position.x,
          Math.cos(tourAngle) * radius,
          2.2,
          dt,
        );
        camera.position.z = THREE.MathUtils.damp(
          camera.position.z,
          Math.sin(tourAngle) * radius,
          2.2,
          dt,
        );
        camera.position.y = THREE.MathUtils.damp(
          camera.position.y,
          16.8 + Math.sin(tourAngle * 2) * 1.6,
          2.0,
          dt,
        );
        controls.target.x = THREE.MathUtils.damp(controls.target.x, 0, 2.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, 0.9, 2.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, 0.3, 2.5, dt);
      }

      // === CENTRAL HOLOGRAPHIC WAR-ROOM CORE ANIMATION ===
      const scrumOn = scrumStateRef.current.active;
      warRoom.globeMesh.rotation.y += dt * (scrumOn ? 0.55 : 0.28) * motionScale;
      warRoom.orbitRingA.rotation.z += dt * 0.65 * motionScale;
      warRoom.orbitRingB.rotation.z -= dt * 0.5 * motionScale;
      warRoom.holoArcGroup.rotation.y -= dt * 0.24 * motionScale;
      const holoHover = Math.sin(elapsed * 2.1) * 0.055 * motionScale;
      warRoom.globeMesh.position.y = 2.02 + holoHover;
      warRoom.innerCoreMesh.position.y = 2.02 + holoHover;
      warRoom.orbitRingA.position.y = 2.02 + holoHover;
      warRoom.orbitRingB.position.y = 2.02 + holoHover;
      warRoom.holoCenterMat.emissiveIntensity = scrumOn
        ? 2.1 + Math.sin(elapsed * 3.2) * 0.35 * motionScale
        : 1.55 + Math.sin(elapsed * 1.8) * 0.18 * motionScale;
      warRoom.holoPointLight.intensity = scrumOn ? 3.5 : 2.6;

      // === SOC SERVER CABINET BLINKING LEDS ===
      for (let i = 0; i < socRacks.blinkLeds.length; i += 1) {
        const led = socRacks.blinkLeds[i];
        const wave = Math.sin(elapsed * led.speed + led.phase);
        led.material.emissiveIntensity =
          reducedMotion
            ? led.baseIntensity
            : wave > -0.1
              ? led.baseIntensity + wave * 0.55
              : 0.2;
      }

      // === 41 SCULPTED DROID SPECIALISTS (Truthful Status != Animation & Distance-Aware Labels) ===
      let idx = 0;
      for (const actor of actors.values()) {
        idx += 1;
        const dx = actor.targetX - actor.currentX;
        const dz = actor.targetZ - actor.currentZ;
        const distSq = dx * dx + dz * dz;

        if (distSq > 0.0025) {
          // Smooth walk to/from Central Holographic War Room
          const moveRate = reducedMotion ? 60 : 2.8;
          actor.currentX = THREE.MathUtils.damp(actor.currentX, actor.targetX, moveRate, dt);
          actor.currentZ = THREE.MathUtils.damp(actor.currentZ, actor.targetZ, moveRate, dt);
          const walkYaw = Math.atan2(dx, dz);
          actor.currentYaw +=
            shortestAngleDelta(actor.currentYaw, walkYaw) * Math.min(1, dt * 8);

          const stride = Math.sin(elapsed * 9.5 + idx) * 0.42 * motionScale;
          actor.leftLeg.rotation.x = stride;
          actor.rightLeg.rotation.x = -stride;
          actor.leftArmPivot.rotation.x = -stride * 0.78;
          actor.rightArmPivot.rotation.x = stride * 0.78;
          actor.leftForearmPivot.rotation.x = -0.35;
          actor.rightForearmPivot.rotation.x = -0.35;
          actor.bodyGroup.position.y = Math.abs(Math.sin(elapsed * 9.5 + idx)) * 0.06 * motionScale;
        } else {
          actor.currentX = actor.targetX;
          actor.currentZ = actor.targetZ;
          actor.currentYaw +=
            shortestAngleDelta(actor.currentYaw, actor.targetYaw) * Math.min(1, dt * 6);

          // Seated ergonomic leg angle when at workstation or Scrum chair
          actor.leftLeg.rotation.x = THREE.MathUtils.damp(actor.leftLeg.rotation.x, -0.58, 8, dt);
          actor.rightLeg.rotation.x = THREE.MathUtils.damp(actor.rightLeg.rotation.x, -0.58, 8, dt);

          if (actor.visualState === 'WORKING') {
            // ACTIVE WORKING: articulated forearms typing + subtle focused head scan + active pulse ring
            const typeWave = Math.sin(elapsed * 11.5 + idx * 1.4) * motionScale;
            actor.leftArmPivot.rotation.x = THREE.MathUtils.damp(actor.leftArmPivot.rotation.x, -0.68, 8, dt);
            actor.rightArmPivot.rotation.x = THREE.MathUtils.damp(actor.rightArmPivot.rotation.x, -0.68, 8, dt);
            actor.leftForearmPivot.rotation.x = -0.62 + typeWave * 0.16;
            actor.rightForearmPivot.rotation.x = -0.62 - typeWave * 0.16;
            actor.headGroup.rotation.y = Math.sin(elapsed * 1.4 + idx) * 0.14 * motionScale;
            actor.bodyGroup.position.y = -0.08 + Math.sin(elapsed * 4.5 + idx) * 0.018 * motionScale;

            const pulseT = ((elapsed * 1.15 + idx * 0.17) % 1);
            const s = 0.92 + pulseT * 0.42;
            actor.pulseRingMesh.scale.set(s, s, 1);
            (actor.pulseRingMesh.material as THREE.MeshBasicMaterial).opacity =
              (1 - pulseT) * 0.85;
          } else if (actor.visualState === 'AWAITING_APPROVAL') {
            // AWAITING OWNER APPROVAL: raised alert forearm + pulsing amber ring
            actor.leftArmPivot.rotation.x = THREE.MathUtils.damp(actor.leftArmPivot.rotation.x, -0.35, 6, dt);
            actor.rightArmPivot.rotation.x = THREE.MathUtils.damp(
              actor.rightArmPivot.rotation.x,
              -1.75 + Math.sin(elapsed * 6 + idx) * 0.18 * motionScale,
              8,
              dt,
            );
            actor.leftForearmPivot.rotation.x = -0.45;
            actor.rightForearmPivot.rotation.x = -0.35;
            actor.headGroup.rotation.y = Math.sin(elapsed * 2.2 + idx) * 0.18 * motionScale;
            actor.bodyGroup.position.y = -0.06 + Math.abs(Math.sin(elapsed * 3.8 + idx)) * 0.05 * motionScale;

            const pulseT = ((elapsed * 1.4 + idx * 0.21) % 1);
            const s = 0.95 + pulseT * 0.52;
            actor.pulseRingMesh.scale.set(s, s, 1);
            (actor.pulseRingMesh.material as THREE.MeshBasicMaterial).opacity =
              (1 - pulseT) * 0.95;
          } else if (actor.visualState === 'IDLE') {
            // STANDBY / IDLE: calmly seated, subtle breathing ONLY — NO fake typing or pulse ring!
            const breath = Math.sin(elapsed * 1.6 + idx * 0.65) * motionScale;
            actor.bodyGroup.position.y = -0.08 + breath * 0.01;
            actor.leftArmPivot.rotation.x = THREE.MathUtils.damp(actor.leftArmPivot.rotation.x, -0.34, 6, dt);
            actor.rightArmPivot.rotation.x = THREE.MathUtils.damp(actor.rightArmPivot.rotation.x, -0.34, 6, dt);
            actor.leftForearmPivot.rotation.x = THREE.MathUtils.damp(actor.leftForearmPivot.rotation.x, -0.52, 6, dt);
            actor.rightForearmPivot.rotation.x = THREE.MathUtils.damp(actor.rightForearmPivot.rotation.x, -0.52, 6, dt);
            actor.headGroup.rotation.y = THREE.MathUtils.damp(actor.headGroup.rotation.y, 0, 5, dt);
          } else {
            // PAUSED / QUARANTINED: completely still & dimmed
            actor.bodyGroup.position.y = -0.08;
            actor.leftArmPivot.rotation.x = THREE.MathUtils.damp(actor.leftArmPivot.rotation.x, -0.1, 6, dt);
            actor.rightArmPivot.rotation.x = THREE.MathUtils.damp(actor.rightArmPivot.rotation.x, -0.1, 6, dt);
            actor.leftForearmPivot.rotation.x = THREE.MathUtils.damp(actor.leftForearmPivot.rotation.x, -0.15, 6, dt);
            actor.rightForearmPivot.rotation.x = THREE.MathUtils.damp(actor.rightForearmPivot.rotation.x, -0.15, 6, dt);
            actor.headGroup.rotation.y = 0;
          }
        }

        actor.root.position.set(actor.currentX, 0, actor.currentZ);
        actor.root.rotation.y = actor.currentYaw;

        // Distance-Aware Non-Overlapping Labels:
        // Expanded badges (Working, Approval, Selected, Hovered) always remain crystal-clear;
        // Compact Standby pills softly fade out when camera is zoomed far away so desks stay clean.
        _actorPosScratch.set(actor.currentX, 1.7, actor.currentZ);
        const camDist = camera.position.distanceTo(_actorPosScratch);
        const badgeMat = actor.badgeSprite.material as THREE.SpriteMaterial;
        if (actor.isExpandedBadge) {
          actor.badgeSprite.visible = true;
          badgeMat.opacity = 1;
        } else if (camDist > 34) {
          actor.badgeSprite.visible = false;
        } else {
          actor.badgeSprite.visible = true;
          badgeMat.opacity = THREE.MathUtils.clamp((34 - camDist) / 10, 0.25, 0.92);
        }
      }

      controls.update();

      // Use Selective Bloom Composer in Ultra mode on GPU; direct render on Balanced or Software WebGL
      if (composer && bloomPass && graphicsModeRef.current === 'ultra' && !isSoftwareGl) {
        bloomPass.enabled = true;
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      scheduleNext();
    };

    const onVisibilityChange = () => {
      pausedByHidden = document.hidden;
      if (pausedByHidden) {
        window.cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
      } else if (!disposed) {
        prevMs = performance.now();
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      composer?.dispose();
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

  // Keyboard shortcut H to toggle bottom camera dock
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

  // Graceful Automatic Recoverable 2D Office Fallback when WebGL unavailable or context lost
  if (webglError || contextLost) {
    return (
      <div
        data-testid="webgl-fallback-panel"
        className={`flex flex-col items-center justify-center gap-3 bg-[#070b14] p-8 text-center ${
          fullScreen ? 'h-dvh w-screen' : 'rounded-xl border border-slate-800'
        }`}
      >
        <p className="font-display text-base font-semibold text-slate-100">
          {contextLost
            ? '3D Graphics Context Interrupted'
            : '3D WebGL Viewport Unavailable'}
        </p>
        <p className="max-w-md text-xs text-slate-400">
          {contextLost
            ? 'Your device temporarily paused WebGL acceleration. Switch to the interactive 2D Office view without losing any workspace data.'
            : webglError}
        </p>
        <button
          type="button"
          onClick={onFallbackTo2D}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          <MapIcon className="h-4 w-4" />
          <span>Open 2D Office Fallback</span>
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="virtual-office-3d"
      data-scrum-active={scrumState.active ? 'true' : 'false'}
      data-fullscreen={fullScreen ? 'true' : 'false'}
      data-graphics={graphicsMode}
      data-autotour={autoTour ? 'true' : 'false'}
      className={
        fullScreen
          ? 'relative h-dvh w-screen overflow-hidden bg-[#060a12]'
          : 'w-full overflow-hidden rounded-xl border border-slate-800 bg-[#060a12]'
      }
    >
      {/* Relative Canvas Stage */}
      <div className={fullScreen ? 'relative h-full w-full' : 'relative w-full'}>
        <div
          ref={mountRef}
          className={
            fullScreen
              ? 'h-full w-full'
              : 'h-[480px] w-full sm:h-[560px] lg:h-[640px]'
          }
          aria-label={`Interactive 3D Virtual Company Office with ${presences.length} Agents and Central Holographic War Room`}
        />

        {/* Embedded mode context strip (hidden in fullScreen where HqCommandBar renders top HUD) */}
        {!fullScreen && (
          <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-24px)] flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-slate-800/90 bg-[#070c17]/94 px-3 py-1.5 text-[11px] text-slate-300">
            <span className="font-semibold text-slate-100">3D Virtual HQ</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-mono text-slate-400">
              {scrumState.active
                ? `${scrumState.reason} (${scrumState.participantIds.length} at table)`
                : `${presences.length} desks · Drag to orbit · Pinch to zoom · Tap any specialist`}
            </span>
            {hoveredName && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="font-semibold text-sky-300">{hoveredName}</span>
              </>
            )}
          </div>
        )}

        {/* Subtle desktop hover readout in fullScreen */}
        {fullScreen && hoveredName && (
          <div className="pointer-events-none absolute left-1/2 top-[68px] z-20 -translate-x-1/2 rounded-lg border border-sky-500/45 bg-[#070c17]/94 px-3 py-1 text-xs font-medium text-sky-200 shadow-lg">
            Click to inspect <span className="font-semibold text-white">{hoveredName}</span>
          </div>
        )}

        {/* Unified Collapsible Bottom Camera & Department Control Dock (solid rgba — zero backdrop-filter over WebGL) */}
        <div
          className={`pointer-events-none absolute inset-x-0 z-20 flex flex-col items-center gap-1.5 px-2.5 ${
            fullScreen ? 'bottom-3.5 pb-safe' : 'bottom-3'
          }`}
        >
          {dockCollapsed ? (
            <button
              type="button"
              onClick={() => setDockCollapsed(false)}
              aria-expanded={false}
              aria-label="Expand 3D camera controls"
              className="pointer-events-auto inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-700/90 bg-[#070c17]/95 px-4 py-1.5 text-xs font-medium text-slate-200 shadow-xl hover:border-sky-500/60 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <Compass className="h-3.5 w-3.5 text-sky-400" />
              <span>Camera & Zones</span>
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            </button>
          ) : (
            <div
              data-testid="3d-floating-pill-bar"
              className="pointer-events-auto flex max-w-[calc(100vw-16px)] flex-wrap items-center justify-center gap-1 rounded-2xl border border-slate-700/85 bg-[#070c17]/95 px-2 py-1.5 shadow-2xl sm:flex-nowrap sm:rounded-full sm:px-2.5"
            >
              {/* Primary Camera Presets: Isometric, Scrum, Sales, SOC */}
              {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setAutoTour(false);
                    setActivePreset(id);
                    triggerPresetRef.current?.(id);
                  }}
                  className={`min-h-[36px] shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-[34px] ${
                    activePreset === id
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800/90 hover:text-white'
                  }`}
                >
                  {CAMERA_PRESETS[id].label}
                </button>
              ))}

              <span aria-hidden="true" className="mx-0.5 hidden h-4 w-px shrink-0 bg-slate-700/80 sm:inline-block" />

              {/* Quick Department Swatches (Executive, Eng, Ops, R&D) on wider screens */}
              <div className="hidden items-center gap-1 lg:flex" role="group" aria-label="Quick department focus">
                {(
                  [
                    { id: 'executive', label: 'Exec', hex: '#38BDF8' },
                    { id: 'engineering', label: 'Eng', hex: '#06B6D4' },
                    { id: 'ops_admin', label: 'Ops', hex: '#A855F7' },
                    { id: 'rnd_data', label: 'R&D', hex: '#F59E0B' },
                  ] as const
                ).map((z) => (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => {
                      setAutoTour(false);
                      setActivePreset(z.id);
                      triggerZoneFocusRef.current?.(z.id);
                    }}
                    className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                      activePreset === z.id
                        ? 'bg-slate-800 text-white ring-1 ring-slate-600'
                        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: z.hex }}
                    />
                    <span>{z.label}</span>
                  </button>
                ))}
                <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-slate-700/80" />
              </div>

              {/* Gather at Holographic War-Room Table */}
              <button
                type="button"
                onClick={() => setManualScrum((v) => !v)}
                aria-pressed={manualScrum}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-[34px] ${
                  scrumState.active
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                }`}
              >
                <Users className="h-3.5 w-3.5 shrink-0" />
                <span>{manualScrum ? 'Desks' : 'Gather'}</span>
              </button>

              {/* Optional User-Triggered Auto-Tour Toggle */}
              <button
                type="button"
                onClick={() => setAutoTour((v) => !v)}
                aria-pressed={autoTour}
                aria-label={autoTour ? 'Stop camera auto-tour' : 'Start camera auto-tour'}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-[34px] ${
                  autoTour
                    ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-700/90 bg-slate-900/70 text-slate-300 hover:border-slate-500 hover:text-white'
                }`}
              >
                {autoTour ? (
                  <Square className="h-3 w-3 shrink-0" />
                ) : (
                  <Play className="h-3 w-3 shrink-0" />
                )}
                <span className="hidden sm:inline">Auto-Tour</span>
              </button>

              {/* Reset View */}
              <button
                type="button"
                onClick={() => {
                  setAutoTour(false);
                  setActivePreset('isometric');
                  triggerPresetRef.current?.('isometric');
                }}
                aria-label="Reset 3D camera view"
                title="Reset View"
                className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-full text-slate-300 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-[34px] sm:min-w-[34px]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>

              {/* Collapse Dock */}
              <button
                type="button"
                onClick={() => setDockCollapsed(true)}
                aria-expanded={true}
                aria-label="Collapse 3D camera controls"
                title="Hide Controls (H)"
                className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 sm:min-h-[34px] sm:min-w-[34px]"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Static Legend Footer (only shown in embedded Control Center mode) */}
      {!fullScreen && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-[#070b14] px-4 py-2 text-[11px] text-slate-400">
          <span>Tap any 3D specialist workstation to inspect status, logs & authorized controls.</span>
          <span className="font-mono text-slate-500">
            Cyan Working · Amber Needs Approval · Emerald Standby · Red Quarantined
          </span>
        </div>
      )}
    </div>
  );
}
