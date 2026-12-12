/**
 * Procedural AAA 3D Architectural & Droid Asset Builders for CorpOS Virtual HQ.
 *
 * Zero external GLB/OBJ dependencies — 100% procedural Three.js composite Groups
 * sharing a single pooled geometry & base material kit for crisp 60fps desktop
 * and smooth Android mobile performance across all 41 agents.
 */

import * as THREE from 'three';
import type { OfficeZoneConfig, OfficeZoneId } from '../../core/virtualOffice.ts';
import { OFFICE_ZONES_3D, SCRUM_TABLE_3D } from '../../core/virtualOffice3d.ts';
import {
  createDepartmentScreenTexture,
  createHologramTableTexture,
} from './proceduralTextures.ts';

export interface BlinkingLed3D {
  material: THREE.MeshStandardMaterial;
  baseIntensity: number;
  speed: number;
  phase: number;
}

export interface HologramWarRoomRig {
  group: THREE.Group;
  globeMesh: THREE.Mesh;
  innerCoreMesh: THREE.Mesh;
  orbitRingA: THREE.Mesh;
  orbitRingB: THREE.Mesh;
  holoArcGroup: THREE.Group;
  holoCenterMat: THREE.MeshStandardMaterial;
  holoPointLight: THREE.PointLight;
}

export interface SculptedDroidParts {
  bodyGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftForearmPivot: THREE.Group;
  rightForearmPivot: THREE.Group;
  visorMesh: THREE.Mesh;
  headGroup: THREE.Group;
}

export interface Office3DAssetKit {
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
  trackTex: <T extends THREE.Texture>(t: T) => T;
  isSoftwareGl: boolean;
  maxAnisotropy: number;

  // Shared materials
  gunmetalMat: THREE.MeshStandardMaterial;
  brushedAlumMat: THREE.MeshStandardMaterial;
  darkGlassMat: THREE.MeshStandardMaterial;
  deskPadMat: THREE.MeshStandardMaterial;
  monitorBezelMat: THREE.MeshStandardMaterial;
  chairMeshMat: THREE.MeshStandardMaterial;
  droidGraphiteMat: THREE.MeshStandardMaterial;
  droidExecSilverMat: THREE.MeshStandardMaterial;
  droidJointMat: THREE.MeshStandardMaterial;
  helmetShellMat: THREE.MeshStandardMaterial;
  concretePotMat: THREE.MeshStandardMaterial;
  soilMat: THREE.MeshStandardMaterial;
  leafDarkMat: THREE.MeshStandardMaterial;
  leafBrightMat: THREE.MeshStandardMaterial;

  zoneAccentMats: Map<OfficeZoneId, THREE.MeshStandardMaterial>;
  zoneTrimMats: Map<OfficeZoneId, THREE.MeshStandardMaterial>;
  deptScreenTextures: Map<OfficeZoneId, THREE.CanvasTexture>;

  // Shared workstation geometries
  deskTopGeo: THREE.BufferGeometry;
  deskSideLegGeo: THREE.BufferGeometry;
  deskCornerCapGeo: THREE.BufferGeometry;
  deskFrontLedGeo: THREE.BufferGeometry;
  deskMatGeo: THREE.BufferGeometry;
  keyboardGeo: THREE.BufferGeometry;
  mouseGeo: THREE.BufferGeometry;
  monitorStandPoleGeo: THREE.BufferGeometry;
  monitorStandArmGeo: THREE.BufferGeometry;
  monitorFrameGeo: THREE.BufferGeometry;
  monitorScreenGeo: THREE.BufferGeometry;
  chairBaseHubGeo: THREE.BufferGeometry;
  chairSpokeGeo: THREE.BufferGeometry;
  chairStemGeo: THREE.BufferGeometry;
  chairSeatGeo: THREE.BufferGeometry;
  chairBackFrameGeo: THREE.BufferGeometry;
  chairHeadrestGeo: THREE.BufferGeometry;
  chairArmrestGeo: THREE.BufferGeometry;

  // Shared sculpted droid geometries (Zero blocky cube heads!)
  torsoUpperGeo: THREE.BufferGeometry;
  torsoWaistGeo: THREE.BufferGeometry;
  shoulderPadGeo: THREE.BufferGeometry;
  chestTrimGeo: THREE.BufferGeometry;
  neckGeo: THREE.BufferGeometry;
  collarRingGeo: THREE.BufferGeometry;
  helmetDomeGeo: THREE.BufferGeometry;
  visorDomeGeo: THREE.BufferGeometry;
  visorLedStripGeo: THREE.BufferGeometry;
  earPodGeo: THREE.BufferGeometry;
  upperArmGeo: THREE.BufferGeometry;
  elbowJointGeo: THREE.BufferGeometry;
  forearmGeo: THREE.BufferGeometry;
  handGeo: THREE.BufferGeometry;
  thighGeo: THREE.BufferGeometry;
  kneeJointGeo: THREE.BufferGeometry;
  shinGeo: THREE.BufferGeometry;
  bootGeo: THREE.BufferGeometry;

  // Shared planter geometries
  planterPotGeo: THREE.BufferGeometry;
  planterSoilGeo: THREE.BufferGeometry;
  leafFrondGeo: THREE.BufferGeometry;
}

export function createOffice3DAssetKit(
  isSoftwareGl: boolean,
  maxAnisotropy: number,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[],
  textures: THREE.Texture[],
): Office3DAssetKit {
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

  // Brushed architectural metals & dark matte graphite surfaces (varied roughness >= 0.25)
  const gunmetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#222c3c',
      roughness: 0.3,
      metalness: 0.82,
    }),
  );
  const brushedAlumMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1b2434',
      roughness: 0.34,
      metalness: 0.72,
    }),
  );
  const darkGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0e2238',
      emissive: '#082f49',
      emissiveIntensity: 0.22,
      transparent: true,
      opacity: 0.22,
      roughness: 0.1,
      metalness: 0.35,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const deskPadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#090e18',
      roughness: 0.88,
      metalness: 0.05,
    }),
  );
  const monitorBezelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0a0f1a',
      roughness: 0.28,
      metalness: 0.75,
    }),
  );
  const chairMeshMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#161e2e',
      roughness: 0.82,
      metalness: 0.12,
    }),
  );

  // Droid body materials matching character asset sheet:
  // Matte graphite tactical-executive suit + light silver executive suit + glossy chrome joints
  const droidGraphiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#192130',
      roughness: 0.62,
      metalness: 0.28,
    }),
  );
  const droidExecSilverMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.38,
      metalness: 0.42,
    }),
  );
  const droidJointMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.24,
      metalness: 0.86,
    }),
  );
  const helmetShellMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#151d2c',
      roughness: 0.18,
      metalness: 0.68,
    }),
  );

  // Planter materials
  const concretePotMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#525b68',
      roughness: 0.86,
      metalness: 0.06,
    }),
  );
  const soilMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1c1917',
      roughness: 0.96,
      metalness: 0.0,
    }),
  );
  const leafDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#166534',
      roughness: 0.62,
      metalness: 0.06,
      side: THREE.DoubleSide,
    }),
  );
  const leafBrightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#22c55e',
      roughness: 0.56,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
  );

  const zoneAccentMats = new Map<OfficeZoneId, THREE.MeshStandardMaterial>();
  const zoneTrimMats = new Map<OfficeZoneId, THREE.MeshStandardMaterial>();
  const deptScreenTextures = new Map<OfficeZoneId, THREE.CanvasTexture>();

  for (const zDef of OFFICE_ZONES_3D) {
    zoneAccentMats.set(
      zDef.id,
      trackMat(
        new THREE.MeshStandardMaterial({
          color: zDef.accentHex,
          emissive: zDef.accentHex,
          emissiveIntensity: 1.35,
          roughness: 0.22,
          metalness: 0.3,
        }),
      ),
    );
    zoneTrimMats.set(
      zDef.id,
      trackMat(
        new THREE.MeshStandardMaterial({
          color: zDef.accentHex,
          emissive: zDef.accentHex,
          emissiveIntensity: 0.92,
          roughness: 0.26,
          metalness: 0.4,
        }),
      ),
    );
    deptScreenTextures.set(
      zDef.id,
      trackTex(createDepartmentScreenTexture(zDef.id, maxAnisotropy)),
    );
  }

  return {
    trackGeo,
    trackMat,
    trackTex,
    isSoftwareGl,
    maxAnisotropy,
    gunmetalMat,
    brushedAlumMat,
    darkGlassMat,
    deskPadMat,
    monitorBezelMat,
    chairMeshMat,
    droidGraphiteMat,
    droidExecSilverMat,
    droidJointMat,
    helmetShellMat,
    concretePotMat,
    soilMat,
    leafDarkMat,
    leafBrightMat,
    zoneAccentMats,
    zoneTrimMats,
    deptScreenTextures,

    // Curved workstation desk geometries
    deskTopGeo: trackGeo(new THREE.BoxGeometry(1.42, 0.075, 0.74)),
    deskSideLegGeo: trackGeo(new THREE.BoxGeometry(0.07, 0.68, 0.7)),
    deskCornerCapGeo: trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.74, 12)),
    deskFrontLedGeo: trackGeo(new THREE.BoxGeometry(1.32, 0.024, 0.028)),
    deskMatGeo: trackGeo(new THREE.BoxGeometry(0.76, 0.012, 0.26)),
    keyboardGeo: trackGeo(new THREE.BoxGeometry(0.42, 0.024, 0.14)),
    mouseGeo: trackGeo(new THREE.CapsuleGeometry(0.026, 0.045, 4, 8)),
    monitorStandPoleGeo: trackGeo(new THREE.CylinderGeometry(0.032, 0.04, 0.34, 10)),
    monitorStandArmGeo: trackGeo(new THREE.BoxGeometry(0.62, 0.032, 0.035)),
    monitorFrameGeo: trackGeo(new THREE.BoxGeometry(0.56, 0.34, 0.032)),
    monitorScreenGeo: trackGeo(new THREE.PlaneGeometry(0.52, 0.30)),

    // Ergonomic mesh swivel chair geometries
    chairBaseHubGeo: trackGeo(new THREE.CylinderGeometry(0.06, 0.075, 0.06, 10)),
    chairSpokeGeo: trackGeo(new THREE.BoxGeometry(0.48, 0.026, 0.034)),
    chairStemGeo: trackGeo(new THREE.CylinderGeometry(0.028, 0.032, 0.34, 8)),
    chairSeatGeo: trackGeo(new THREE.BoxGeometry(0.46, 0.065, 0.44)),
    chairBackFrameGeo: trackGeo(new THREE.BoxGeometry(0.42, 0.5, 0.055)),
    chairHeadrestGeo: trackGeo(new THREE.CapsuleGeometry(0.06, 0.16, 4, 8)),
    chairArmrestGeo: trackGeo(new THREE.BoxGeometry(0.05, 0.22, 0.28)),

    // Sculpted humanoid-droid geometries (smooth rounded helmet, tapered executive jacket, articulated limbs)
    torsoUpperGeo: trackGeo(new THREE.CylinderGeometry(0.21, 0.155, 0.38, 14)),
    torsoWaistGeo: trackGeo(new THREE.CylinderGeometry(0.15, 0.17, 0.15, 12)),
    shoulderPadGeo: trackGeo(new THREE.SphereGeometry(0.088, 12, 10)),
    chestTrimGeo: trackGeo(new THREE.BoxGeometry(0.035, 0.34, 0.03)),
    neckGeo: trackGeo(new THREE.CylinderGeometry(0.058, 0.072, 0.11, 10)),
    collarRingGeo: trackGeo(new THREE.TorusGeometry(0.11, 0.022, 8, 16)),
    helmetDomeGeo: trackGeo(new THREE.SphereGeometry(0.165, 18, 14)),
    visorDomeGeo: trackGeo(
      new THREE.SphereGeometry(0.168, 18, 12, -Math.PI * 0.38, Math.PI * 0.76, Math.PI * 0.22, Math.PI * 0.46),
    ),
    visorLedStripGeo: trackGeo(
      new THREE.TorusGeometry(0.154, 0.012, 8, 18, Math.PI * 0.62),
    ),
    earPodGeo: trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 10)),
    upperArmGeo: trackGeo(new THREE.CapsuleGeometry(0.048, 0.16, 5, 10)),
    elbowJointGeo: trackGeo(new THREE.SphereGeometry(0.044, 8, 8)),
    forearmGeo: trackGeo(new THREE.CapsuleGeometry(0.04, 0.15, 5, 10)),
    handGeo: trackGeo(new THREE.SphereGeometry(0.042, 8, 8)),
    thighGeo: trackGeo(new THREE.CapsuleGeometry(0.06, 0.2, 5, 10)),
    kneeJointGeo: trackGeo(new THREE.SphereGeometry(0.048, 8, 8)),
    shinGeo: trackGeo(new THREE.CapsuleGeometry(0.048, 0.19, 5, 10)),
    bootGeo: trackGeo(new THREE.BoxGeometry(0.10, 0.065, 0.16)),

    // Faceted concrete planter geometries
    planterPotGeo: trackGeo(new THREE.CylinderGeometry(0.36, 0.25, 0.48, 7)),
    planterSoilGeo: trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 7)),
    leafFrondGeo: trackGeo(new THREE.ConeGeometry(0.12, 0.52, 5)),
  };
}

/**
 * Builds a sleek sculpted 10+ part procedural humanoid-droid specialist (ZERO blocky cubes).
 * Executive Suite specialists wear the light silver-slate jacket matching the character sheet;
 * all other departments wear matte-graphite executive jackets with crisp glowing department trim.
 */
export function createSculptedDroidAvatar(
  kit: Office3DAssetKit,
  zone: OfficeZoneConfig,
): SculptedDroidParts {
  const bodyGroup = new THREE.Group();
  const isExecutive = zone.id === 'executive';
  const suitMat = isExecutive ? kit.droidExecSilverMat : kit.droidGraphiteMat;
  const trimMat = kit.zoneTrimMats.get(zone.id) ?? kit.gunmetalMat;

  // Tapered legs (bottom-grounded at y = 0)
  const buildLeg = (side: -1 | 1): THREE.Group => {
    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.105, 0.54, 0);

    const thigh = new THREE.Mesh(kit.thighGeo, suitMat);
    thigh.position.set(0, -0.14, 0);
    const knee = new THREE.Mesh(kit.kneeJointGeo, kit.droidJointMat);
    knee.position.set(0, -0.27, 0.01);
    const shin = new THREE.Mesh(kit.shinGeo, suitMat);
    shin.position.set(0, -0.4, 0);
    const boot = new THREE.Mesh(kit.bootGeo, kit.droidJointMat);
    boot.position.set(0, -0.505, 0.03);
    const bootTrim = new THREE.Mesh(
      kit.trackGeo(new THREE.BoxGeometry(0.104, 0.018, 0.164)),
      trimMat,
    );
    bootTrim.position.set(0, -0.525, 0.03);

    legPivot.add(thigh, knee, shin, boot, bootTrim);
    return legPivot;
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // Sculpted tapered executive jacket torso + waist + glowing department seam piping
  const waist = new THREE.Mesh(kit.torsoWaistGeo, kit.droidJointMat);
  waist.position.set(0, 0.58, 0);

  const torso = new THREE.Mesh(kit.torsoUpperGeo, suitMat);
  torso.position.set(0, 0.83, 0);
  torso.scale.set(1.12, 1.0, 0.72);
  torso.castShadow = !kit.isSoftwareGl;

  // Diagonal asymmetric executive lapel trim (matching reference character sheet!)
  const trimLeft = new THREE.Mesh(kit.chestTrimGeo, trimMat);
  trimLeft.position.set(-0.06, 0.84, 0.145);
  trimLeft.rotation.z = -0.18;

  const trimRight = new THREE.Mesh(kit.chestTrimGeo, trimMat);
  trimRight.position.set(0.085, 0.84, 0.14);
  trimRight.rotation.z = 0.24;
  trimRight.scale.set(0.75, 0.8, 1);

  const collarRing = new THREE.Mesh(kit.collarRingGeo, trimMat);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.set(0, 1.03, 0);

  const neck = new THREE.Mesh(kit.neckGeo, kit.droidJointMat);
  neck.position.set(0, 1.07, 0);

  // Rounded glossy visor helmet with glowing LED visor strip (ZERO cube heads!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.24, 0);

  const helmet = new THREE.Mesh(
    kit.helmetDomeGeo,
    isExecutive ? kit.droidExecSilverMat : kit.helmetShellMat,
  );
  helmet.scale.set(0.94, 1.08, 1.02);
  helmet.castShadow = !kit.isSoftwareGl;

  // Curved reflective glossy visor shell + glowing department emissive visor
  const visorMat = kit.trackMat(
    new THREE.MeshStandardMaterial({
      color: zone.accentHex,
      emissive: zone.accentHex,
      emissiveIntensity: 1.15,
      roughness: 0.08,
      metalness: 0.75,
    }),
  );
  const visorMesh = new THREE.Mesh(kit.visorDomeGeo, visorMat);
  visorMesh.scale.set(0.96, 1.04, 1.04);
  // Orient SphereGeometry phi=0 (+X) toward +Z front of avatar
  visorMesh.rotation.y = -Math.PI / 2;

  const visorStrip = new THREE.Mesh(kit.visorLedStripGeo, visorMat);
  visorStrip.position.set(0, 0.015, 0.02);
  visorStrip.rotation.x = Math.PI / 2;
  visorStrip.rotation.z = Math.PI * 0.19;

  const earL = new THREE.Mesh(kit.earPodGeo, kit.droidJointMat);
  earL.rotation.z = Math.PI / 2;
  earL.position.set(-0.158, 0, 0);

  const earR = new THREE.Mesh(kit.earPodGeo, kit.droidJointMat);
  earR.rotation.z = Math.PI / 2;
  earR.position.set(0.158, 0, 0);

  headGroup.add(helmet, visorMesh, visorStrip, earL, earR);

  // Articulated Shoulder -> Upper Arm -> Elbow -> Forearm -> Hand
  const buildArm = (
    side: -1 | 1,
  ): { shoulderPivot: THREE.Group; forearmPivot: THREE.Group } => {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(side * 0.255, 0.96, 0);

    const shoulderPad = new THREE.Mesh(kit.shoulderPadGeo, suitMat);
    const upperArm = new THREE.Mesh(kit.upperArmGeo, suitMat);
    upperArm.position.set(0, -0.14, 0);

    const elbow = new THREE.Mesh(kit.elbowJointGeo, kit.droidJointMat);
    elbow.position.set(0, -0.26, 0);

    const forearmPivot = new THREE.Group();
    forearmPivot.position.set(0, -0.26, 0);

    const forearm = new THREE.Mesh(kit.forearmGeo, suitMat);
    forearm.position.set(0, -0.12, 0);

    const cuffTrim = new THREE.Mesh(
      kit.trackGeo(new THREE.TorusGeometry(0.043, 0.01, 6, 12)),
      trimMat,
    );
    cuffTrim.rotation.x = Math.PI / 2;
    cuffTrim.position.set(0, -0.21, 0);

    const hand = new THREE.Mesh(kit.handGeo, kit.droidJointMat);
    hand.position.set(0, -0.245, 0.015);

    forearmPivot.add(forearm, cuffTrim, hand);
    shoulderPivot.add(shoulderPad, upperArm, elbow, forearmPivot);

    return { shoulderPivot, forearmPivot };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  bodyGroup.add(
    leftLeg,
    rightLeg,
    waist,
    torso,
    trimLeft,
    trimRight,
    collarRing,
    neck,
    headGroup,
    leftArm.shoulderPivot,
    rightArm.shoulderPivot,
  );

  return {
    bodyGroup,
    leftLeg,
    rightLeg,
    leftArmPivot: leftArm.shoulderPivot,
    rightArmPivot: rightArm.shoulderPivot,
    leftForearmPivot: leftArm.forearmPivot,
    rightForearmPivot: rightArm.forearmPivot,
    visorMesh,
    headGroup,
  };
}

/**
 * Builds a sleek curved dark-aluminum dual-monitor workstation & ergonomic mesh swivel chair.
 */
export function createCurvedWorkstation(
  kit: Office3DAssetKit,
  zone: OfficeZoneConfig,
  screenMat: THREE.MeshStandardMaterial,
): { group: THREE.Group; screens: [THREE.Mesh, THREE.Mesh] } {
  const deskGroup = new THREE.Group();

  // Curved waterfall desk top + rounded corner caps + sleek side slabs
  const tabletop = new THREE.Mesh(kit.deskTopGeo, kit.brushedAlumMat);
  tabletop.position.set(0, 0.72, 0.34);
  tabletop.castShadow = !kit.isSoftwareGl;
  tabletop.receiveShadow = !kit.isSoftwareGl;
  deskGroup.add(tabletop);

  // Rounded aluminum waterfall edges on left & right
  const leftCap = new THREE.Mesh(kit.deskCornerCapGeo, kit.gunmetalMat);
  leftCap.rotation.x = Math.PI / 2;
  leftCap.position.set(-0.71, 0.71, 0.34);
  const rightCap = new THREE.Mesh(kit.deskCornerCapGeo, kit.gunmetalMat);
  rightCap.rotation.x = Math.PI / 2;
  rightCap.position.set(0.71, 0.71, 0.34);

  const leftLegSlab = new THREE.Mesh(kit.deskSideLegGeo, kit.gunmetalMat);
  leftLegSlab.position.set(-0.71, 0.35, 0.34);
  leftLegSlab.castShadow = !kit.isSoftwareGl;

  const rightLegSlab = new THREE.Mesh(kit.deskSideLegGeo, kit.gunmetalMat);
  rightLegSlab.position.set(0.71, 0.35, 0.34);
  rightLegSlab.castShadow = !kit.isSoftwareGl;

  // Recessed front edge LED accent strip
  const deskAccent = new THREE.Mesh(
    kit.deskFrontLedGeo,
    kit.zoneAccentMats.get(zone.id) ?? kit.gunmetalMat,
  );
  deskAccent.position.set(0, 0.72, 0.72);

  // Articulated Dual Curved Monitors
  const pole = new THREE.Mesh(kit.monitorStandPoleGeo, kit.gunmetalMat);
  pole.position.set(0, 0.9, 0.56);
  const arm = new THREE.Mesh(kit.monitorStandArmGeo, kit.gunmetalMat);
  arm.position.set(0, 1.02, 0.54);

  const leftMonGrp = new THREE.Group();
  leftMonGrp.position.set(-0.30, 1.07, 0.49);
  leftMonGrp.rotation.y = 0.24;
  const leftBezel = new THREE.Mesh(kit.monitorFrameGeo, kit.monitorBezelMat);
  const leftScreen = new THREE.Mesh(kit.monitorScreenGeo, screenMat);
  leftScreen.position.z = -0.019;
  leftScreen.rotation.y = Math.PI;
  leftMonGrp.add(leftBezel, leftScreen);

  const rightMonGrp = new THREE.Group();
  rightMonGrp.position.set(0.30, 1.07, 0.49);
  rightMonGrp.rotation.y = -0.24;
  const rightBezel = new THREE.Mesh(kit.monitorFrameGeo, kit.monitorBezelMat);
  const rightScreen = new THREE.Mesh(kit.monitorScreenGeo, screenMat);
  rightScreen.position.z = -0.019;
  rightScreen.rotation.y = Math.PI;
  rightMonGrp.add(rightBezel, rightScreen);

  // Desk mat + backlit mechanical keyboard + mouse
  const deskPad = new THREE.Mesh(kit.deskMatGeo, kit.deskPadMat);
  deskPad.position.set(0, 0.764, 0.22);
  const kb = new THREE.Mesh(kit.keyboardGeo, kit.monitorBezelMat);
  kb.position.set(-0.07, 0.78, 0.22);
  const mouse = new THREE.Mesh(kit.mouseGeo, kit.monitorBezelMat);
  mouse.rotation.x = Math.PI / 2;
  mouse.position.set(0.24, 0.778, 0.22);

  // Ergonomic Mesh Swivel Chair (5-star base + contoured back + armrests + headrest)
  const chairGrp = new THREE.Group();
  chairGrp.position.set(0, 0, -0.34);

  const baseHub = new THREE.Mesh(kit.chairBaseHubGeo, kit.gunmetalMat);
  baseHub.position.y = 0.05;
  const spokeA = new THREE.Mesh(kit.chairSpokeGeo, kit.gunmetalMat);
  spokeA.position.y = 0.04;
  const spokeB = new THREE.Mesh(kit.chairSpokeGeo, kit.gunmetalMat);
  spokeB.position.y = 0.04;
  spokeB.rotation.y = Math.PI / 3;
  const spokeC = new THREE.Mesh(kit.chairSpokeGeo, kit.gunmetalMat);
  spokeC.position.y = 0.04;
  spokeC.rotation.y = (Math.PI * 2) / 3;

  const stem = new THREE.Mesh(kit.chairStemGeo, kit.gunmetalMat);
  stem.position.y = 0.24;
  const seat = new THREE.Mesh(kit.chairSeatGeo, kit.chairMeshMat);
  seat.position.y = 0.44;
  const back = new THREE.Mesh(kit.chairBackFrameGeo, kit.chairMeshMat);
  back.position.set(0, 0.72, -0.2);
  back.rotation.x = -0.1;
  const headrest = new THREE.Mesh(kit.chairHeadrestGeo, kit.chairMeshMat);
  headrest.rotation.z = Math.PI / 2;
  headrest.position.set(0, 1.03, -0.22);
  const armL = new THREE.Mesh(kit.chairArmrestGeo, kit.gunmetalMat);
  armL.position.set(-0.24, 0.56, -0.02);
  const armR = new THREE.Mesh(kit.chairArmrestGeo, kit.gunmetalMat);
  armR.position.set(0.24, 0.56, -0.02);

  chairGrp.add(baseHub, spokeA, spokeB, spokeC, stem, seat, back, headrest, armL, armR);

  deskGroup.add(
    leftCap,
    rightCap,
    leftLegSlab,
    rightLegSlab,
    deskAccent,
    pole,
    arm,
    leftMonGrp,
    rightMonGrp,
    deskPad,
    kb,
    mouse,
    chairGrp,
  );

  return { group: deskGroup, screens: [leftScreen, rightScreen] };
}

/**
 * Builds the centerpiece Elevated Holographic War-Room Table with:
 * - Stepped dark-slate dais & dual glowing cyan perimeter rings
 * - Multi-tiered sculpted pedestal & dark-glass circular table with recessed HUD texture
 * - 10 ergonomic swivel chairs
 * - Animated 3D Hologram Core (wireframe globe + inner core + 2 tilted counter-rotating
 *   orbital rings + floating holo arc cards + upward cyan PointLight)
 */
export function createHolographicWarRoom(kit: Office3DAssetKit): HologramWarRoomRig {
  const group = new THREE.Group();
  group.position.set(SCRUM_TABLE_3D.cx, 0, SCRUM_TABLE_3D.cz);

  // Lower stepped circular dais
  const daisMat = kit.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0e1726',
      roughness: 0.3,
      metalness: 0.45,
    }),
  );
  const step1 = new THREE.Mesh(
    kit.trackGeo(new THREE.CylinderGeometry(SCRUM_TABLE_3D.rugRadius + 0.25, SCRUM_TABLE_3D.rugRadius + 0.35, 0.06, 48)),
    daisMat,
  );
  step1.position.y = 0.03;
  step1.receiveShadow = !kit.isSoftwareGl;

  const step2 = new THREE.Mesh(
    kit.trackGeo(new THREE.CylinderGeometry(SCRUM_TABLE_3D.rugRadius - 0.18, SCRUM_TABLE_3D.rugRadius - 0.1, 0.07, 48)),
    daisMat,
  );
  step2.position.y = 0.085;
  step2.receiveShadow = !kit.isSoftwareGl;

  const cyanLedMat = kit.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#06b6d4',
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.3,
    }),
  );

  const outerLedRing = new THREE.Mesh(
    kit.trackGeo(new THREE.TorusGeometry(SCRUM_TABLE_3D.rugRadius + 0.24, 0.032, 8, 60)),
    cyanLedMat,
  );
  outerLedRing.rotation.x = Math.PI / 2;
  outerLedRing.position.y = 0.065;

  const innerLedRing = new THREE.Mesh(
    kit.trackGeo(new THREE.TorusGeometry(SCRUM_TABLE_3D.rugRadius - 0.16, 0.026, 8, 56)),
    cyanLedMat,
  );
  innerLedRing.rotation.x = Math.PI / 2;
  innerLedRing.position.y = 0.125;

  group.add(step1, step2, outerLedRing, innerLedRing);

  // Multi-tiered sculpted metallic table pedestal
  const pedFoot = new THREE.Mesh(
    kit.trackGeo(new THREE.CylinderGeometry(0.92, 1.24, 0.14, 24)),
    kit.gunmetalMat,
  );
  pedFoot.position.y = 0.19;
  const pedMid = new THREE.Mesh(
    kit.trackGeo(new THREE.CylinderGeometry(0.46, 0.68, 0.56, 20)),
    kit.gunmetalMat,
  );
  pedMid.position.y = 0.52;
  const pedCollar = new THREE.Mesh(
    kit.trackGeo(new THREE.TorusGeometry(0.56, 0.035, 8, 28)),
    cyanLedMat,
  );
  pedCollar.rotation.x = Math.PI / 2;
  pedCollar.position.y = 0.78;
  group.add(pedFoot, pedMid, pedCollar);

  // Elevated Dark-Glass Circular Conference Table Top with recessed HUD map
  const holoTableTex = kit.trackTex(createHologramTableTexture(kit.maxAnisotropy));
  const tableGlassMat = kit.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: holoTableTex,
      emissive: '#06b6d4',
      emissiveMap: holoTableTex,
      emissiveIntensity: 0.72,
      transparent: true,
      opacity: 0.88,
      roughness: 0.12,
      metalness: 0.35,
    }),
  );
  const tableTop = new THREE.Mesh(
    kit.trackGeo(
      new THREE.CylinderGeometry(
        SCRUM_TABLE_3D.tableRadius,
        SCRUM_TABLE_3D.tableRadius * 0.97,
        0.09,
        44,
      ),
    ),
    tableGlassMat,
  );
  tableTop.position.y = 0.88;
  tableTop.castShadow = !kit.isSoftwareGl;
  tableTop.receiveShadow = !kit.isSoftwareGl;

  // Recessed glowing cyan perimeter LED ring on table rim
  const tableRimLed = new THREE.Mesh(
    kit.trackGeo(new THREE.TorusGeometry(SCRUM_TABLE_3D.tableRadius + 0.01, 0.032, 10, 56)),
    cyanLedMat,
  );
  tableRimLed.rotation.x = Math.PI / 2;
  tableRimLed.position.y = 0.89;
  group.add(tableTop, tableRimLed);

  // Emitter emitter emitter core pad
  const holoCenterMat = kit.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#67e8f9',
      emissive: '#22d3ee',
      emissiveIntensity: 1.85,
      roughness: 0.14,
      metalness: 0.4,
    }),
  );
  const holoEmitter = new THREE.Mesh(
    kit.trackGeo(new THREE.CylinderGeometry(0.48, 0.58, 0.05, 28)),
    holoCenterMat,
  );
  holoEmitter.position.y = 0.945;
  group.add(holoEmitter);

  // === ANIMATED 3D HOLOGRAM CORE (Wireframe Globe + Inner Core + 2 Counter-Rotating Orbital Rings) ===
  const globeMat = kit.trackMat(
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      wireframe: true,
      transparent: true,
      opacity: 0.72,
    }),
  );
  const globeMesh = new THREE.Mesh(
    kit.trackGeo(new THREE.IcosahedronGeometry(0.76, 2)),
    globeMat,
  );
  globeMesh.position.y = 2.02;

  const innerCoreMat = kit.trackMat(
    new THREE.MeshBasicMaterial({
      color: '#67e8f9',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    }),
  );
  const innerCoreMesh = new THREE.Mesh(
    kit.trackGeo(new THREE.SphereGeometry(0.56, 20, 16)),
    innerCoreMat,
  );
  innerCoreMesh.position.y = 2.02;

  const orbitMatA = kit.trackMat(
    new THREE.MeshBasicMaterial({
      color: '#22d3ee',
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const orbitRingA = new THREE.Mesh(
    kit.trackGeo(new THREE.TorusGeometry(1.06, 0.018, 8, 48)),
    orbitMatA,
  );
  orbitRingA.position.y = 2.02;
  orbitRingA.rotation.x = Math.PI * 0.38;
  orbitRingA.rotation.y = 0.35;

  const orbitMatB = kit.trackMat(
    new THREE.MeshBasicMaterial({
      color: '#7dd3fc',
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const orbitRingB = new THREE.Mesh(
    kit.trackGeo(new THREE.TorusGeometry(1.24, 0.014, 8, 52)),
    orbitMatB,
  );
  orbitRingB.position.y = 2.02;
  orbitRingB.rotation.x = -Math.PI * 0.32;
  orbitRingB.rotation.z = 0.45;

  // Floating curved translucent holo data arc panels around the table
  const holoArcGroup = new THREE.Group();
  holoArcGroup.position.y = 1.48;
  const arcMat = kit.trackMat(
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const arcGeo = kit.trackGeo(
    new THREE.CylinderGeometry(1.38, 1.38, 0.36, 16, 1, true, 0, Math.PI * 0.32),
  );
  for (let i = 0; i < 3; i += 1) {
    const arc = new THREE.Mesh(arcGeo, arcMat);
    arc.rotation.y = (i / 3) * Math.PI * 2;
    holoArcGroup.add(arc);
  }

  // Upward Cyan PointLight illuminating the war room & reflective floor
  const holoPointLight = new THREE.PointLight('#22d3ee', 2.8, 13.5, 1.6);
  holoPointLight.position.set(0, 1.95, 0);

  group.add(globeMesh, innerCoreMesh, orbitRingA, orbitRingB, holoArcGroup, holoPointLight);

  // 10 Ergonomic Swivel Chairs around the Round Table
  for (let i = 0; i < 10; i += 1) {
    const ang = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const sx = Math.cos(ang) * (SCRUM_TABLE_3D.tableRadius + 0.66);
    const sz = Math.sin(ang) * (SCRUM_TABLE_3D.tableRadius + 0.66);
    const chairGrp = new THREE.Group();
    chairGrp.position.set(sx, 0.12, sz);
    chairGrp.rotation.y = Math.atan2(-sx, -sz);

    const cHub = new THREE.Mesh(kit.chairBaseHubGeo, kit.gunmetalMat);
    cHub.position.y = 0.04;
    const cSpokeA = new THREE.Mesh(kit.chairSpokeGeo, kit.gunmetalMat);
    cSpokeA.position.y = 0.03;
    const cSpokeB = new THREE.Mesh(kit.chairSpokeGeo, kit.gunmetalMat);
    cSpokeB.position.y = 0.03;
    cSpokeB.rotation.y = Math.PI / 2;
    const cStem = new THREE.Mesh(kit.chairStemGeo, kit.gunmetalMat);
    cStem.position.y = 0.22;
    const cSeat = new THREE.Mesh(kit.chairSeatGeo, kit.chairMeshMat);
    cSeat.position.y = 0.42;
    const cBack = new THREE.Mesh(kit.chairBackFrameGeo, kit.chairMeshMat);
    cBack.position.set(0, 0.69, -0.2);
    cBack.rotation.x = -0.1;
    chairGrp.add(cHub, cSpokeA, cSpokeB, cStem, cSeat, cBack);
    group.add(chairGrp);
  }

  return {
    group,
    globeMesh,
    innerCoreMesh,
    orbitRingA,
    orbitRingB,
    holoArcGroup,
    holoCenterMat,
    holoPointLight,
  };
}

/**
 * Builds dark-glass Cybersecurity SOC Server Cabinets with animated blinking crimson/cyan LEDs.
 */
export function createSocServerRacks(
  kit: Office3DAssetKit,
): { group: THREE.Group; blinkLeds: BlinkingLed3D[] } {
  const group = new THREE.Group();
  group.position.set(0, 0, -10.55);

  const rackBodyMat = kit.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0b1220',
      roughness: 0.28,
      metalness: 0.84,
    }),
  );
  const rackGlassDoorMat = kit.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0f172a',
      transparent: true,
      opacity: 0.32,
      roughness: 0.1,
      metalness: 0.5,
      depthWrite: false,
    }),
  );

  const bodyGeo = kit.trackGeo(new THREE.BoxGeometry(0.98, 2.48, 0.78));
  const capGeo = kit.trackGeo(new THREE.BoxGeometry(1.06, 0.09, 0.84));
  const glassDoorGeo = kit.trackGeo(new THREE.BoxGeometry(0.86, 2.28, 0.03));
  const bladeGeo = kit.trackGeo(new THREE.BoxGeometry(0.8, 0.24, 0.04));
  const ledStripGeo = kit.trackGeo(new THREE.BoxGeometry(0.56, 0.036, 0.03));
  const ledDotGeo = kit.trackGeo(new THREE.BoxGeometry(0.06, 0.036, 0.035));

  const blinkLeds: BlinkingLed3D[] = [];
  const positions = [-2.55, -1.28, 0, 1.28, 2.55];

  positions.forEach((rx, rIdx) => {
    const rack = new THREE.Group();
    rack.position.set(rx, 0, 0);

    const body = new THREE.Mesh(bodyGeo, rackBodyMat);
    body.position.y = 1.24;
    body.castShadow = !kit.isSoftwareGl;

    const cap = new THREE.Mesh(capGeo, kit.gunmetalMat);
    cap.position.y = 2.51;

    const glassDoor = new THREE.Mesh(glassDoorGeo, rackGlassDoorMat);
    glassDoor.position.set(0, 1.24, 0.405);

    rack.add(body, cap, glassDoor);

    for (let u = 0; u < 6; u += 1) {
      const y = 0.36 + u * 0.34;
      const blade = new THREE.Mesh(bladeGeo, kit.monitorBezelMat);
      blade.position.set(0, y, 0.37);
      rack.add(blade);

      // Crimson & Cyan SOC blade LEDs
      const hex = u >= 4 || (rIdx % 2 === 0 && u === 1) ? '#F43F5E' : '#06B6D4';
      const ledMat = kit.trackMat(
        new THREE.MeshStandardMaterial({
          color: hex,
          emissive: hex,
          emissiveIntensity: 1.35,
          roughness: 0.2,
          metalness: 0.15,
        }),
      );
      const ledBar = new THREE.Mesh(ledStripGeo, ledMat);
      ledBar.position.set(-0.07, y, 0.392);
      const dot = new THREE.Mesh(ledDotGeo, ledMat);
      dot.position.set(0.32, y, 0.394);
      rack.add(ledBar, dot);

      blinkLeds.push({
        material: ledMat,
        baseIntensity: hex === '#F43F5E' ? 1.45 : 1.15,
        speed: 2.0 + ((rIdx * 6 + u) % 5) * 0.95,
        phase: rIdx * 1.4 + u * 0.85,
      });
    }

    group.add(rack);
  });

  // Subtle crimson ambient accent light for SOC server bank
  const socLight = new THREE.PointLight('#f43f5e', 1.6, 10, 1.8);
  socLight.position.set(0, 2.2, -9.2);
  group.add(socLight);

  return { group, blinkLeds };
}

/**
 * Builds a minimalist faceted concrete planter with lush layered green botanical fronds
 * (matching the architectural reference asset sheet).
 */
export function createConcretePlanter(
  kit: Office3DAssetKit,
  scale = 1,
): THREE.Group {
  const plant = new THREE.Group();

  const pot = new THREE.Mesh(kit.planterPotGeo, kit.concretePotMat);
  pot.position.y = 0.24;
  pot.castShadow = !kit.isSoftwareGl;

  const soil = new THREE.Mesh(kit.planterSoilGeo, kit.soilMat);
  soil.position.y = 0.47;

  plant.add(pot, soil);

  // 9 layered sculpted botanical leaf fronds radiating organically outward
  const leafCount = 9;
  for (let i = 0; i < leafCount; i += 1) {
    const ang = (i / leafCount) * Math.PI * 2 + (i % 2) * 0.25;
    const isOuter = i % 2 === 0;
    const frond = new THREE.Mesh(
      kit.leafFrondGeo,
      isOuter ? kit.leafDarkMat : kit.leafBrightMat,
    );
    const tilt = isOuter ? 0.56 : 0.28;
    const r = isOuter ? 0.14 : 0.07;
    frond.position.set(
      Math.cos(ang) * r,
      isOuter ? 0.72 : 0.82,
      Math.sin(ang) * r,
    );
    frond.rotation.y = -ang + Math.PI / 2;
    frond.rotation.x = tilt;
    frond.scale.set(isOuter ? 1.15 : 0.88, isOuter ? 1.12 : 0.95, 0.32);
    plant.add(frond);
  }

  plant.scale.setScalar(scale);
  return plant;
}
