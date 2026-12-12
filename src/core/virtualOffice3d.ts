/**
 * CorpOS v4.6.0 Pure 3D Virtual Office Spatial Layout & Scrum Engine.
 *
 * 100% pure, deterministic TypeScript (zero DOM/Three.js runtime dependency):
 *   - Maps all 6 Departmental Zones and 38 unique-named agent workstations
 *     into a clean architectural 3D floorplan centered around the Round Scrum Table.
 *   - Computes live Scrum Meeting participants & seats around the conference table
 *     when an active Agency Deal or recent Blackboard Standup is running.
 *   - Used by VirtualOffice3D.tsx and directly unit-tested in Node.js.
 */

import type { PersistedCorpState } from './types.ts';
import { OFFICE_ZONES, type AgentOfficePresence, type OfficeZoneId } from './virtualOffice.ts';

export interface Vec2XZ {
  x: number;
  z: number;
}

export interface Zone3DFloorRect {
  id: OfficeZoneId;
  name: string;
  accentHex: string;
  cx: number;
  cz: number;
  width: number;
  depth: number;
}

export interface Desk3DPose {
  agentId: string;
  zoneId: OfficeZoneId;
  x: number;
  z: number;
  /** Y-axis rotation in radians so the agent & monitor face the room aisle */
  facingYaw: number;
}

export interface ScrumSeat3DPose {
  agentId: string;
  x: number;
  z: number;
  facingYaw: number;
}

export interface ScrumState3D {
  active: boolean;
  reason: string;
  participantIds: string[];
  seats: Record<string, ScrumSeat3DPose>;
}

/** Central Round Conference Table center & geometry metrics (world units = meters) */
export const SCRUM_TABLE_3D = {
  cx: 0,
  cz: 0.4,
  tableRadius: 2.15,
  rugRadius: 3.9,
  seatRadius: 3.05,
} as const;

/** Architectural outer floor slab dimensions */
export const OFFICE_FLOOR_3D = {
  width: 34,
  depth: 24,
} as const;

/**
 * 6 Departmental Zones arranged around the Central Round Scrum Room:
 *   North Wing: Executive Suite (NW), Cybersecurity SOC (N), Engineering & QA Lab (NE)
 *   West Wing:  Sales, Growth & Deal Desk (10 desks — including Raghav & Kavya)
 *   East Wing:  R&D, Product & Data Lab (7 desks)
 *   South Wing: Ops, HR, Finance & Legal Wing (9 desks)
 */
export const OFFICE_ZONES_3D: readonly Zone3DFloorRect[] = [
  {
    id: 'executive',
    name: 'Executive Suite',
    accentHex: '#38BDF8',
    cx: -10.5,
    cz: -7.8,
    width: 9.2,
    depth: 5.4,
  },
  {
    id: 'cybersecurity',
    name: 'Cybersecurity SOC',
    accentHex: '#F43F5E',
    cx: 0,
    cz: -7.8,
    width: 9.4,
    depth: 5.4,
  },
  {
    id: 'engineering',
    name: 'Engineering & QA Lab',
    accentHex: '#06B6D4',
    cx: 10.5,
    cz: -7.8,
    width: 9.2,
    depth: 5.4,
  },
  {
    id: 'sales_growth',
    name: 'Sales, Growth & Deal Desk',
    accentHex: '#10B981',
    cx: -10.3,
    cz: 0.6,
    width: 10.4,
    depth: 9.4,
  },
  {
    id: 'rnd_data',
    name: 'R&D, Product, Data & Meeting Room',
    accentHex: '#F59E0B',
    cx: 10.3,
    cz: 0.6,
    width: 10.4,
    depth: 9.4,
  },
  {
    id: 'ops_admin',
    name: 'Ops, HR, Finance & Legal Wing',
    accentHex: '#A855F7',
    cx: 0,
    cz: 8.4,
    width: 22.8,
    depth: 5.2,
  },
] as const;

export const ZONE_CAMERA_PRESETS_3D: Record<
  OfficeZoneId,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  executive: { pos: [-16.2, 9.8, 1.8], target: [-10.5, 0.9, -7.8] },
  cybersecurity: { pos: [0.6, 9.8, 3.8], target: [0, 1.1, -8.1] },
  engineering: { pos: [16.8, 10.4, 2.2], target: [10.5, 0.9, -7.8] },
  sales_growth: { pos: [-18.5, 11.4, 10.8], target: [-10.3, 0.85, 0.6] },
  rnd_data: { pos: [18.5, 11.4, 10.8], target: [10.3, 0.85, 0.6] },
  ops_admin: { pos: [0.5, 12.2, 20.4], target: [0, 0.85, 8.2] },
};

const ZONE_GRID_COLS: Record<OfficeZoneId, number> = {
  executive: 2,
  cybersecurity: 3,
  engineering: 3,
  sales_growth: 5,
  rnd_data: 4,
  ops_admin: 6,
};

/**
 * Computes deterministic non-overlapping 3D desk poses for all 41 agents.
 */
export function buildDesk3DLayout(): Record<string, Desk3DPose> {
  const layout: Record<string, Desk3DPose> = {};
  const zoneRectById = new Map(OFFICE_ZONES_3D.map((z) => [z.id, z]));

  for (const zone of OFFICE_ZONES) {
    const rect = zoneRectById.get(zone.id);
    if (!rect) continue;

    const ids = zone.agentIds;
    const cols = Math.min(ZONE_GRID_COLS[zone.id], Math.max(1, ids.length));
    const rows = Math.max(1, Math.ceil(ids.length / cols));

    const padX = zone.id === 'ops_admin' ? 1.15 : 1.1;
    const padZ = 1.05;
    const usableW = Math.max(1, rect.width - padX * 2);
    const usableD = Math.max(1, rect.depth - padZ * 2);

    ids.forEach((agentId, index) => {
      const row = Math.floor(index / cols);
      const col = index % cols;
      const itemsInRow = row === rows - 1 ? ids.length - row * cols : cols;

      const xStart = rect.cx - usableW / 2;
      const zStart = rect.cz - usableD / 2;

      const stepX = itemsInRow > 1 ? usableW / (itemsInRow - 1) : 0;
      const stepZ = rows > 1 ? usableD / (rows - 1) : 0;

      const x =
        itemsInRow > 1 ? xStart + col * stepX : rect.cx;
      const z =
        rows > 1 ? zStart + row * stepZ : rect.cz;

      // Face inward toward the central conference room
      let facingYaw = 0;
      if (zone.id === 'ops_admin') facingYaw = Math.PI; // face North
      else if (zone.id === 'sales_growth') facingYaw = Math.PI / 2; // face East
      else if (zone.id === 'rnd_data') facingYaw = -Math.PI / 2; // face West
      else facingYaw = 0; // North wing faces South toward center

      layout[agentId] = {
        agentId,
        zoneId: zone.id,
        x: Math.round(x * 100) / 100,
        z: Math.round(z * 100) / 100,
        facingYaw,
      };
    });
  }

  return layout;
}

/**
 * Core Scrum Team for active Agency Deals & Blackboard Standups.
 */
export const SCRUM_CORE_AGENT_IDS: readonly string[] = [
  'exec-ceo', // Aarav
  'sales-director', // Rajesh
  'sales-prospector', // Raghav
  'sales-auditor', // Kavya
  'sales-copywriter', // Meera
  'sales-followup', // Kabir
  'eng-dev', // Rohan
  'eng-qa', // Isha
  'fin-cfo', // Nikhil
];

/**
 * Derives whether agents should gather at the Central Round Conference Table
 * (triggered by an active Agency Deal, a recent Blackboard Standup, or explicit Owner toggle)
 * and computes evenly spaced seat coordinates facing the table center.
 */
export function deriveScrumState3D(
  state: PersistedCorpState,
  presences: AgentOfficePresence[],
  manualScrumActive = false,
): ScrumState3D {
  const activeDeal = (state.agencyDeals || []).find(
    (d) =>
      d.status !== 'DELIVERED_AND_PAID' &&
      d.status !== 'REJECTED_BY_OWNER' &&
      d.status !== 'HARD_OPT_OUT',
  );

  const recentStandup = (state.meetings || []).some((m) => {
    const ts = Date.parse(m.createdAt);
    return Number.isFinite(ts) && Date.now() - ts < 15 * 60_000;
  });

  const active = Boolean(manualScrumActive || activeDeal || recentStandup);

  if (!active) {
    return {
      active: false,
      reason: 'Standby at desks',
      participantIds: [],
      seats: {},
    };
  }

  const presenceById = new Map(presences.map((p) => [p.agent.id, p]));
  const participantIds = SCRUM_CORE_AGENT_IDS.filter((id) => {
    const p = presenceById.get(id);
    if (!p) return false;
    return p.visualState !== 'PAUSED' && p.visualState !== 'QUARANTINED';
  });

  const seats: Record<string, ScrumSeat3DPose> = {};
  const count = Math.max(1, participantIds.length);
  participantIds.forEach((agentId, idx) => {
    const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
    const x = SCRUM_TABLE_3D.cx + Math.cos(angle) * SCRUM_TABLE_3D.seatRadius;
    const z = SCRUM_TABLE_3D.cz + Math.sin(angle) * SCRUM_TABLE_3D.seatRadius;
    const facingYaw = Math.atan2(
      SCRUM_TABLE_3D.cx - x,
      SCRUM_TABLE_3D.cz - z,
    );
    seats[agentId] = {
      agentId,
      x: Math.round(x * 100) / 100,
      z: Math.round(z * 100) / 100,
      facingYaw,
    };
  });

  const reason = manualScrumActive
    ? 'Live Owner Scrum Huddle'
    : activeDeal
      ? `Deal Scrum · ${activeDeal.clientName}`
      : 'Blackboard Standup Huddle';

  return {
    active: true,
    reason,
    participantIds,
    seats,
  };
}
