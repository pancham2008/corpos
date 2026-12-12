/**
 * CorpOS v4.1.0 Virtual Office Pure State & Floorplan Engine.
 *
 * 100% pure, deterministic TypeScript (zero DOM/Node imports):
 *   - Maps all 32 unique-named agents across 6 Architectural Office Zones
 *   - Derives real-time visual presence strictly from SQLite/PersistedCorpState
 *     (ZERO fake animations or mocked telemetry)
 *   - Computes live SVG sequence flow connectors for active Agency Deals and Objectives
 *   - Computes per-agent SQLite performance metrics for the 1-Click Control Drawer
 */

import type {
  AgencyActionName,
  AgencyDeal,
  Agent,
  ApprovalTicket,
  AuditEntry,
  MemoryEntry,
  PersistedCorpState,
  PromptVersion,
  Task,
} from './types.ts';

export type OfficeZoneId =
  | 'executive'
  | 'cybersecurity'
  | 'engineering'
  | 'sales_growth'
  | 'ops_admin'
  | 'rnd_data';

export type OfficeFilterId =
  | 'all'
  | 'active'
  | 'needs_approval'
  | 'sales_floor'
  | 'engineering_lab';

export type AgentVisualState =
  | 'WORKING'
  | 'AWAITING_APPROVAL'
  | 'IDLE'
  | 'PAUSED'
  | 'QUARANTINED';

export interface OfficeZoneConfig {
  id: OfficeZoneId;
  name: string;
  subtitle: string;
  accentHex: string;
  jacketHex: string;
  visorHex: string;
  agentIds: readonly string[];
  /** Architectural floorplan grid coordinates (viewBox 1200 x 820) */
  rect: { x: number; y: number; w: number; h: number };
}

export interface AgentOfficePresence {
  agent: Agent;
  zoneId: OfficeZoneId;
  shortName: string;
  roleTag: string;
  visualState: AgentVisualState;
  bubbleText: string | null;
  activeTask: Task | null;
  pendingApproval: ApprovalTicket | null;
  pendingDeal: AgencyDeal | null;
  pendingDealAction: AgencyActionName | null;
  pendingDealActionLabel: string | null;
  /** Center point of this agent's workstation inside the 1200x820 SVG floorplan */
  deskCoords: { x: number; y: number };
}

export interface SequenceFlowNode {
  id: string;
  label: string;
  agentId: string;
  status: 'completed' | 'active' | 'pending' | 'blocked';
  coords: { x: number; y: number };
}

export interface SequenceFlowEdge {
  id: string;
  fromAgentId: string;
  toAgentId: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  active: boolean;
  awaitingOwner: boolean;
  label: string;
}

export interface ActiveSequenceFlow {
  kind: 'agency_deal' | 'objective' | 'idle';
  title: string;
  subtitle: string;
  dealId: string | null;
  objectiveId: string | null;
  nodes: SequenceFlowNode[];
  edges: SequenceFlowEdge[];
  nextOwnerAction: {
    dealId: string;
    action: AgencyActionName;
    label: string;
  } | null;
}

export interface AgentDeskMetrics {
  totalTasks: number;
  verifiedTasks: number;
  inProgressTasks: number;
  tokensBurned: number;
  toolCount: number;
  pendingApprovals: ApprovalTicket[];
  relatedDeals: AgencyDeal[];
  recentMemory: MemoryEntry[];
  recentAudits: AuditEntry[];
  promptVersions: PromptVersion[];
  managerName: string;
}

export const OFFICE_ZONES: readonly OfficeZoneConfig[] = [
  {
    id: 'executive',
    name: 'Executive Suite',
    subtitle: 'Strategy & Owner Gate',
    accentHex: '#38BDF8',
    jacketHex: '#1E3A5F',
    visorHex: '#7DD3FC',
    agentIds: ['exec-ceo', 'exec-cso'],
    rect: { x: 24, y: 24, w: 368, h: 176 },
  },
  {
    id: 'cybersecurity',
    name: 'Cybersecurity SOC',
    subtitle: 'OWASP ASI01–ASI10 Defense',
    accentHex: '#F43F5E',
    jacketHex: '#4C1D2D',
    visorHex: '#FDA4AF',
    agentIds: ['sec-ciso', 'sec-appsec', 'academy-evaluator'],
    rect: { x: 416, y: 24, w: 368, h: 176 },
  },
  {
    id: 'engineering',
    name: 'Engineering & QA Lab',
    subtitle: 'Build, Verify & Release',
    accentHex: '#22D3EE',
    jacketHex: '#164E63',
    visorHex: '#67E8F9',
    agentIds: ['eng-cto', 'eng-dev', 'eng-frontend', 'eng-qa', 'qa-design-critic', 'eng-devops'],
    rect: { x: 808, y: 24, w: 368, h: 258 },
  },
  {
    id: 'sales_growth',
    name: 'Sales, Growth & Deal Desk',
    subtitle: 'Outreach, Follow-Up & Portfolio',
    accentHex: '#34D399',
    jacketHex: '#134E4A',
    visorHex: '#6EE7B7',
    agentIds: [
      'sales-director',
      'sales-prospector',
      'sales-auditor',
      'sales-copywriter',
      'sales-followup',
      'sales-portfolio',
      'sales-support',
      'mkt-director',
      'mkt-seo',
      'mkt-content',
    ],
    rect: { x: 24, y: 224, w: 760, h: 280 },
  },
  {
    id: 'ops_admin',
    name: 'Ops, HR, Finance & Legal Wing',
    subtitle: 'Governance, Invoices & Continuity',
    accentHex: '#A78BFA',
    jacketHex: '#3B2667',
    visorHex: '#C4B5FD',
    agentIds: [
      'ops-coo',
      'ops-continuity',
      'ops-telegram-router',
      'ops-auth-keeper',
      'hr-manager',
      'hr-evaluator',
      'fin-cfo',
      'fin-cost',
      'legal-manager',
      'legal-privacy',
      'legal-policy',
    ],
    rect: { x: 24, y: 528, w: 760, h: 268 },
  },
  {
    id: 'rnd_data',
    name: 'R&D, Product, Data & Meeting Room',
    subtitle: 'Research, UX & Analytics',
    accentHex: '#F59E0B',
    jacketHex: '#5A3A14',
    visorHex: '#FCD34D',
    agentIds: [
      'rnd-researcher',
      'rnd-feasibility',
      'academy-scout',
      'academy-distiller',
      'prod-docs',
      'prod-ux',
      'data-cdo',
      'data-analyst',
      'data-quality',
    ],
    rect: { x: 808, y: 306, w: 368, h: 490 },
  },
] as const;

export const OFFICE_FILTER_OPTIONS: ReadonlyArray<{
  id: OfficeFilterId;
  label: string;
}> = [
  { id: 'all', label: 'All 41' },
  { id: 'active', label: 'Active' },
  { id: 'needs_approval', label: 'Needs Approval' },
  { id: 'sales_floor', label: 'Sales Floor' },
  { id: 'engineering_lab', label: 'Engineering Lab' },
];

export function splitAgentDisplayName(fullName: string): {
  shortName: string;
  roleTag: string;
} {
  const match = fullName.match(/^([^(]+)\(([^)]+)\)$/);
  if (match) {
    return {
      shortName: match[1].trim(),
      roleTag: match[2].trim(),
    };
  }
  return {
    shortName: fullName.trim(),
    roleTag: 'Agent',
  };
}

function truncateText(text: string, maxLen = 28): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trim()}…`;
}

export function getZoneForAgentId(agentId: string): OfficeZoneConfig {
  const found = OFFICE_ZONES.find((z) => z.agentIds.includes(agentId));
  return found ?? OFFICE_ZONES[4];
}

function computeDeskCoordsForZone(
  zone: OfficeZoneConfig,
  indexInZone: number,
  totalInZone: number,
): { x: number; y: number } {
  const { x, y, w, h } = zone.rect;
  const headerH = 44;
  const padX = 24;
  const padY = 18;
  const usableW = w - padX * 2;
  const usableH = h - headerH - padY * 2;

  let cols = 2;
  if (zone.id === 'sales_growth') cols = 5;
  else if (zone.id === 'ops_admin') cols = 6;
  else if (zone.id === 'rnd_data') cols = 3;
  else if (zone.id === 'cybersecurity') cols = 3;
  else if (zone.id === 'engineering') cols = 2;
  else cols = Math.min(2, Math.max(1, totalInZone));

  const rows = Math.max(1, Math.ceil(totalInZone / cols));
  const col = indexInZone % cols;
  const row = Math.floor(indexInZone / cols);
  const itemsInThisRow =
    row === rows - 1 ? totalInZone - row * cols : cols;

  const cellW = usableW / Math.max(1, itemsInThisRow);
  const cellH = usableH / rows;

  return {
    x: Math.round(x + padX + cellW * (col + 0.5)),
    y: Math.round(y + headerH + padY + cellH * (row + 0.5)),
  };
}

function getPendingDealGateForAgent(
  agentId: string,
  deals: AgencyDeal[],
): {
  deal: AgencyDeal;
  action: AgencyActionName;
  label: string;
} | null {
  for (const deal of deals) {
    if (
      deal.status === 'LEAD_PENDING_OWNER' &&
      (agentId === 'sales-copywriter' || agentId === 'sales-director')
    ) {
      return { deal, action: 'lead_approve', label: 'Approve Outreach' };
    }
    if (
      deal.status === 'INTERESTED_PENDING_BUILD' &&
      (agentId === 'sales-director' || agentId === 'eng-cto')
    ) {
      return { deal, action: 'build_approve', label: 'Approve Build' };
    }
    if (
      deal.status === 'WORK_READY_PENDING_OWNER' &&
      (agentId === 'eng-qa' || agentId === 'eng-dev')
    ) {
      return { deal, action: 'work_approve', label: 'Send UPI / Preview' };
    }
    if (
      deal.status === 'PAYMENT_PENDING_OWNER_CONFIRM' &&
      (agentId === 'fin-cfo' || agentId === 'sales-director')
    ) {
      return { deal, action: 'pay_confirm', label: 'Confirm Payment' };
    }
    if (
      deal.status === 'REVISION_FEEDBACK_NEEDED' &&
      (agentId === 'sales-support' || agentId === 'sales-director')
    ) {
      return { deal, action: 'revision_feedback_send', label: 'Send Feedback Questions' };
    }
    if (
      deal.status === 'REVISION_PENDING_REBUILD' &&
      (agentId === 'sales-support' || agentId === 'eng-dev')
    ) {
      return { deal, action: 'revision_approve', label: 'Approve Revision Rebuild' };
    }
  }
  return null;
}

function getActiveDealWorkForAgent(
  agentId: string,
  deals: AgencyDeal[],
): { deal: AgencyDeal; label: string } | null {
  for (const deal of deals) {
    if (
      deal.status === 'WORK_IN_PROGRESS' &&
      (agentId === 'eng-dev' || agentId === 'prod-docs' || agentId === 'eng-qa')
    ) {
      return { deal, label: `Building ${deal.clientName}` };
    }
    if (
      deal.status === 'SOFT_OBJECTION_FOLLOWUP' &&
      (agentId === 'sales-followup' || agentId === 'sales-portfolio')
    ) {
      return { deal, label: `Follow-up ${deal.clientName}` };
    }
    if (deal.status === 'OUTREACH_SENT' && agentId === 'sales-copywriter') {
      return { deal, label: `Outreach ${deal.clientName}` };
    }
  }
  return null;
}

/**
 * Derives real-time visual presence for all 32 agents strictly from persisted state.
 */
export function buildVirtualOfficePresences(
  state: PersistedCorpState,
): AgentOfficePresence[] {
  const agentsById = new Map(state.agents.map((a) => [a.id, a]));
  const tasks = state.tasks || [];
  const approvals = state.approvals || [];
  const deals = state.agencyDeals || [];
  const emergencyStopped = Boolean(state.company?.emergencyStopped);

  const presences: AgentOfficePresence[] = [];

  for (const zone of OFFICE_ZONES) {
    const zoneAgents = zone.agentIds
      .map((id) => agentsById.get(id))
      .filter((a): a is Agent => Boolean(a));

    zoneAgents.forEach((agent, idx) => {
      const { shortName, roleTag } = splitAgentDisplayName(agent.name);
      const deskCoords = computeDeskCoordsForZone(zone, idx, zoneAgents.length);

      const pendingApproval =
        approvals.find(
          (t) => t.status === 'PENDING' && t.requestedByAgentId === agent.id,
        ) ?? null;

      const activeTask =
        tasks.find(
          (t) =>
            t.assignedAgentId === agent.id &&
            (t.status === 'IN_PROGRESS' ||
              t.status === 'QUEUED' ||
              t.status === 'ESCALATED'),
        ) ?? null;

      const dealGate = getPendingDealGateForAgent(agent.id, deals);
      const dealWork = getActiveDealWorkForAgent(agent.id, deals);

      let visualState: AgentVisualState = 'IDLE';
      let bubbleText: string | null = null;

      if (agent.status === 'QUARANTINED') {
        visualState = 'QUARANTINED';
        bubbleText = null;
      } else if (agent.status === 'PAUSED' || emergencyStopped) {
        visualState = 'PAUSED';
        bubbleText = null;
      } else if (
        pendingApproval ||
        activeTask?.status === 'ESCALATED' ||
        dealGate
      ) {
        visualState = 'AWAITING_APPROVAL';
        bubbleText = 'Needs 1-Click!';
      } else if (activeTask) {
        visualState = 'WORKING';
        bubbleText = truncateText(activeTask.title, 26);
      } else if (dealWork) {
        visualState = 'WORKING';
        bubbleText = truncateText(dealWork.label, 26);
      } else {
        visualState = 'IDLE';
        bubbleText = null;
      }

      presences.push({
        agent,
        zoneId: zone.id,
        shortName,
        roleTag,
        visualState,
        bubbleText,
        activeTask,
        pendingApproval,
        pendingDeal: dealGate?.deal ?? dealWork?.deal ?? null,
        pendingDealAction: dealGate?.action ?? null,
        pendingDealActionLabel: dealGate?.label ?? null,
        deskCoords,
      });
    });
  }

  return presences;
}

export function filterOfficeAgents(
  presences: AgentOfficePresence[],
  filter: OfficeFilterId,
): AgentOfficePresence[] {
  switch (filter) {
    case 'active':
      return presences.filter(
        (p) =>
          p.visualState === 'WORKING' ||
          p.visualState === 'AWAITING_APPROVAL' ||
          p.agent.status === 'ACTIVE',
      );
    case 'needs_approval':
      return presences.filter((p) => p.visualState === 'AWAITING_APPROVAL');
    case 'sales_floor':
      return presences.filter((p) => p.zoneId === 'sales_growth');
    case 'engineering_lab':
      return presences.filter((p) => p.zoneId === 'engineering');
    case 'all':
    default:
      return presences;
  }
}

const DEAL_SEQUENCE_STEPS: ReadonlyArray<{
  agentId: string;
  label: string;
}> = [
  { agentId: 'sales-copywriter', label: 'Meera' },
  { agentId: 'sales-followup', label: 'Kabir' },
  { agentId: 'eng-dev', label: 'Rohan' },
  { agentId: 'eng-qa', label: 'Isha' },
  { agentId: 'sales-director', label: 'Rajesh' },
  { agentId: 'exec-ceo', label: 'Owner Gate' },
];

function dealStageProgressIndex(status: AgencyDeal['status']): number {
  switch (status) {
    case 'LEAD_PENDING_OWNER':
      return 0;
    case 'OUTREACH_SENT':
    case 'SOFT_OBJECTION_FOLLOWUP':
    case 'FOLLOW_UP_LATER':
      return 1;
    case 'INTERESTED_PENDING_BUILD':
    case 'WORK_IN_PROGRESS':
    case 'REVISION_FEEDBACK_NEEDED':
    case 'REVISION_PENDING_REBUILD':
      return 2;
    case 'WORK_READY_PENDING_OWNER':
      return 3;
    case 'PAYMENT_PENDING_OWNER_CONFIRM':
      return 4;
    case 'DELIVERED_AND_PAID':
      return 5;
    case 'HARD_OPT_OUT':
    case 'REJECTED_BY_OWNER':
    default:
      return -1;
  }
}

function nextActionForDeal(
  deal: AgencyDeal,
): { dealId: string; action: AgencyActionName; label: string } | null {
  switch (deal.status) {
    case 'LEAD_PENDING_OWNER':
      return { dealId: deal.dealId, action: 'lead_approve', label: 'Approve Outreach' };
    case 'INTERESTED_PENDING_BUILD':
      return { dealId: deal.dealId, action: 'build_approve', label: 'Approve Build' };
    case 'REVISION_FEEDBACK_NEEDED':
      return {
        dealId: deal.dealId,
        action: 'revision_feedback_send',
        label: 'Send Feedback Questions',
      };
    case 'REVISION_PENDING_REBUILD':
      return {
        dealId: deal.dealId,
        action: 'revision_approve',
        label: 'Approve Revision Rebuild',
      };
    case 'WORK_READY_PENDING_OWNER':
      return { dealId: deal.dealId, action: 'work_approve', label: 'Approve & Send UPI/QR' };
    case 'PAYMENT_PENDING_OWNER_CONFIRM':
      return { dealId: deal.dealId, action: 'pay_confirm', label: 'Payment Received — Deliver' };
    default:
      return null;
  }
}

/**
 * Computes live animated SVG sequence connectors between agents for the most recent
 * active Agency Deal or Objective.
 */
export function deriveActiveSequenceFlow(
  state: PersistedCorpState,
  presences: AgentOfficePresence[],
): ActiveSequenceFlow {
  const byAgent = new Map(presences.map((p) => [p.agent.id, p]));
  const deals = state.agencyDeals || [];
  const activeDeal =
    deals.find(
      (d) =>
        d.status !== 'REJECTED_BY_OWNER' &&
        d.status !== 'HARD_OPT_OUT' &&
        d.status !== 'DELIVERED_AND_PAID',
    ) ??
    deals[0] ??
    null;

  if (activeDeal) {
    const progressIdx = dealStageProgressIndex(activeDeal.status);
    const isBlocked = progressIdx < 0;
    const isAwaitingOwner = Boolean(nextActionForDeal(activeDeal));

    const nodes: SequenceFlowNode[] = DEAL_SEQUENCE_STEPS.map((step, idx) => {
      const coords = byAgent.get(step.agentId)?.deskCoords ?? { x: 200 + idx * 140, y: 120 };
      let status: SequenceFlowNode['status'] = 'pending';
      if (isBlocked) {
        status = idx === 0 ? 'blocked' : 'pending';
      } else if (idx < progressIdx || activeDeal.status === 'DELIVERED_AND_PAID') {
        status = 'completed';
      } else if (idx === progressIdx) {
        status = 'active';
      }
      return {
        id: `seq-${step.agentId}`,
        label: step.label,
        agentId: step.agentId,
        status,
        coords,
      };
    });

    const edges: SequenceFlowEdge[] = [];
    for (let i = 0; i < nodes.length - 1; i += 1) {
      const a = nodes[i];
      const b = nodes[i + 1];
      edges.push({
        id: `edge-${a.agentId}-${b.agentId}`,
        fromAgentId: a.agentId,
        toAgentId: b.agentId,
        from: a.coords,
        to: b.coords,
        active: !isBlocked && i <= Math.max(0, progressIdx),
        awaitingOwner: isAwaitingOwner && i === Math.min(progressIdx, nodes.length - 2),
        label: `${a.label} → ${b.label}`,
      });
    }

    return {
      kind: 'agency_deal',
      title: `${activeDeal.clientName} · ${activeDeal.status.replace(/_/g, ' ')}`,
      subtitle: `INR ${activeDeal.amountInr.toLocaleString('en-IN')} · ${activeDeal.niche}`,
      dealId: activeDeal.dealId,
      objectiveId: null,
      nodes,
      edges,
      nextOwnerAction: nextActionForDeal(activeDeal),
    };
  }

  // Fallback: visualize the most recent active Objective sequence
  const activeObj =
    (state.objectives || []).find(
      (o) => o.status === 'ACTIVE' || o.status === 'AWAITING_APPROVAL',
    ) ??
    (state.objectives || [])[0] ??
    null;

  if (activeObj) {
    const objTasks = (state.tasks || []).filter((t) => t.objectiveId === activeObj.id);
    const uniqueAgentIds = Array.from(
      new Set(['exec-ceo', ...objTasks.map((t) => t.assignedAgentId), 'eng-qa']),
    ).slice(0, 6);

    const nodes: SequenceFlowNode[] = uniqueAgentIds.map((agentId, idx) => {
      const p = byAgent.get(agentId);
      const task = objTasks.find((t) => t.assignedAgentId === agentId);
      let status: SequenceFlowNode['status'] = 'active';
      if (idx === 0) status = 'completed';
      else if (task?.status === 'VERIFIED') status = 'completed';
      else if (task?.status === 'FAILED') status = 'blocked';
      else if (task?.status === 'ESCALATED') status = 'active';
      return {
        id: `obj-${agentId}`,
        label: p?.shortName ?? agentId,
        agentId,
        status,
        coords: p?.deskCoords ?? { x: 200 + idx * 140, y: 120 },
      };
    });

    const edges: SequenceFlowEdge[] = [];
    for (let i = 0; i < nodes.length - 1; i += 1) {
      edges.push({
        id: `obj-edge-${nodes[i].agentId}-${nodes[i + 1].agentId}`,
        fromAgentId: nodes[i].agentId,
        toAgentId: nodes[i + 1].agentId,
        from: nodes[i].coords,
        to: nodes[i + 1].coords,
        active: true,
        awaitingOwner: activeObj.status === 'AWAITING_APPROVAL' && i === nodes.length - 2,
        label: `${nodes[i].label} → ${nodes[i + 1].label}`,
      });
    }

    return {
      kind: 'objective',
      title: activeObj.title,
      subtitle: `${objTasks.length} tasks · ${activeObj.status.replace(/_/g, ' ')}`,
      dealId: null,
      objectiveId: activeObj.id,
      nodes,
      edges,
      nextOwnerAction: null,
    };
  }

  return {
    kind: 'idle',
    title: 'Standby Floor — Ready for Objective or Agency Deal',
    subtitle: 'All 41 agents online at ₹0/mo deterministic runtime',
    dealId: null,
    objectiveId: null,
    nodes: [],
    edges: [],
    nextOwnerAction: null,
  };
}

/**
 * Computes real SQLite-backed metrics & logs for the selected agent's 1-Click Control Drawer.
 */
export function computeAgentDeskMetrics(
  agentId: string,
  state: PersistedCorpState,
): AgentDeskMetrics {
  const agent = state.agents.find((a) => a.id === agentId);
  const tasks = (state.tasks || []).filter((t) => t.assignedAgentId === agentId);
  const verifiedTasks = tasks.filter((t) => t.status === 'VERIFIED').length;
  const inProgressTasks = tasks.filter(
    (t) =>
      t.status === 'IN_PROGRESS' ||
      t.status === 'QUEUED' ||
      t.status === 'ESCALATED',
  ).length;
  const tokensBurned = tasks.reduce((sum, t) => sum + (t.tokensUsed || 0), 0);

  const pendingApprovals = (state.approvals || []).filter(
    (a) => a.status === 'PENDING' && a.requestedByAgentId === agentId,
  );

  const relatedDeals = (state.agencyDeals || []).filter((deal) => {
    const gate = getPendingDealGateForAgent(agentId, [deal]);
    const work = getActiveDealWorkForAgent(agentId, [deal]);
    return Boolean(gate || work || agentId === 'sales-director');
  });

  const recentMemory = (state.memoryEntries || [])
    .filter(
      (m) =>
        m.authorAgentId === agentId ||
        m.namespace === `agent_private:${agentId}` ||
        (agent && m.namespace === `dept_shared:${agent.department}`),
    )
    .slice(0, 6);

  const recentAudits = [...(state.auditLog || [])]
    .reverse()
    .filter((e) => e.actorId === agentId || e.targetId === agentId)
    .slice(0, 8);

  const promptVersions = (state.promptVersions || [])
    .filter((p) => p.agentId === agentId)
    .sort((a, b) => b.version - a.version);

  const manager = agent?.managerId
    ? state.agents.find((a) => a.id === agent.managerId)
    : null;

  return {
    totalTasks: tasks.length,
    verifiedTasks,
    inProgressTasks,
    tokensBurned,
    toolCount: agent?.manifest.allowedTools.length ?? 0,
    pendingApprovals,
    relatedDeals,
    recentMemory,
    recentAudits,
    promptVersions,
    managerName: manager ? manager.name : 'Owner (Board)',
  };
}
