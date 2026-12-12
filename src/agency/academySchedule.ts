/**
 * CorpOS v4.6.0 Part 4B — 38-Agent IST Round-Robin Daily Auto-Training Scheduler (`src/agency/academySchedule.ts`).
 *
 * Automatically rotates all 38 core working specialists (excluding the 3 Academy trainers:
 * `academy-scout`, `academy-distiller`, `academy-evaluator`) at fixed IST slots
 * (`09:00` & `21:00` IST = `UTC+05:30`, 2 agents/day = complete 38-agent upgrade cycle every 19 days).
 *
 * Safety invariants (unbreakable):
 *   - ZERO new npm dependencies (pure Node.js built-ins + deterministic IST math)
 *   - NEVER auto-applies SOP upgrades without Owner 1-Click Approval (`ASI09`)
 *   - Respects Emergency Kill Switch (`emergencyStopped`), `HARD_OPT_OUT`, `FINANCIAL_TX ₹0`,
 *     and `monid.ai` daily cap (`40 calls/day`)
 *   - Idempotent Once-Per-Slot Lock via persistent `last_slot_key` (`YYYY-MM-DD@HH:MM`)
 *     so restarts NEVER double-train in the same IST slot
 */

import { nowIso } from '../core/crypto.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import type {
  AcademyRosterEntry,
  AcademyRotationRunResult,
  AcademyScheduleState,
  AcademyScheduleStatus,
  Agent,
  IstSlotMatch,
  TelegramInlineKeyboardMarkup,
} from '../core/types.ts';
import { getMonidConfig } from '../integrations/monidClient.ts';
import {
  listSopUpgradeProposals,
  runAcademyTrainingCycle,
  type AcademySourceOverrideInput,
} from './trainingAcademy.ts';

export const ACADEMY_TRAINER_IDS: ReadonlySet<string> = new Set([
  'academy-scout',
  'academy-distiller',
  'academy-evaluator',
]);

export const DEFAULT_ACADEMY_SLOTS_IST: readonly string[] = ['09:00', '21:00'];

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const SLOT_TRIGGER_WINDOW_MINUTES = 60;

/**
 * Tailored, high-signal 2026 professional YouTube/Reddit training curriculum covering
 * every single one of the 38 core working specialists in the CorpOS registry.
 */
export const ACADEMY_CURRICULUM: Readonly<Record<string, string>> = {
  'exec-ceo': '2026 autonomous AI agency CEO strategic operations delegation playbook',
  'exec-cso': '2026 B2B agency growth strategy positioning competitive moat',
  'ops-coo': 'digital agency operations SLA delivery workflow automation 2026',
  'ops-continuity': 'Node.js SQLite backup disaster recovery business continuity best practices',
  'ops-telegram-router': 'Telegram bot UX inline keyboard workflow automation best practices 2026',
  'ops-auth-keeper': 'OAuth2 refresh token security best practices Node.js',
  'hr-manager': 'AI agent prompt engineering lifecycle versioning evaluation management',
  'hr-evaluator': 'LLM prompt evaluation benchmarks rubric design automated QA 2026',
  'sec-ciso': 'OWASP Top 10 for Agentic Applications ASI01 ASI10 enterprise governance 2026',
  'sec-appsec': 'OWASP AI agent security prompt injection defense 2026',
  'eng-cto': 'Node.js 24 built-in sqlite modular TypeScript architecture zero dependencies',
  'eng-dev': 'clean TypeScript Node.js modular backend engineering patterns 2026',
  'eng-frontend': 'high converting mobile booking form UX vanilla JS',
  'eng-qa': 'Node.js built-in test runner hermetic unit testing QA best practices',
  'qa-design-critic': 'website UX QA audit checklist common conversion mistakes',
  'eng-devops': 'Cloudflare Workers zero downtime release reliability health monitoring',
  'fin-cfo': 'bootstrapped agency zero cost unit economics cashflow pricing strategy India',
  'fin-cost': 'free tier LLM API quota routing rate limit optimization techniques 2026',
  'mkt-director': 'local SMB agency demand generation omnichannel campaign strategy India 2026',
  'mkt-seo': 'local SEO Google Business Profile ranking clinics SMB websites India 2026',
  'mkt-content': 'high trust B2B founder case study content marketing writing framework',
  'sales-director': 'B2B web design agency sales pipeline qualification closing SMB deals India',
  'sales-support': 'client onboarding retention revision workflow agency',
  'sales-copywriter': '2026 B2B cold email conversion copywriting local business',
  'sales-followup': 'respectful B2B email follow up sequence objection handling local SMB',
  'sales-portfolio': 'agency portfolio case study presentation proof points conversion 2026',
  'sales-prospector': 'local business lead generation Google Maps OpenStreetMap qualification 2026',
  'sales-auditor': 'website conversion speed accessibility audit teardown local business 2026',
  'rnd-researcher': 'verified technical research citation provenance synthesis methodology 2026',
  'rnd-feasibility': 'software architecture technical feasibility ROI risk scoring framework',
  'legal-manager': 'open source SPDX license compliance SaaS client contract basics India',
  'legal-privacy': 'DPDP Act India data privacy PII redaction DLP compliance small business',
  'legal-policy': 'AI governance policy compliance guardrails audit trail transparency 2026',
  'prod-docs': 'developer documentation release notes architecture decision records best practices',
  'prod-ux': '2026 boutique agency web UX bento editorial typography',
  'data-cdo': 'lightweight SQLite telemetry data governance schema hygiene small teams',
  'data-analyst': 'agency sales funnel analytics conversion metrics',
  'data-quality': 'automated data quality anomaly detection receipt integrity verification',
};

function resolveEnv(
  override?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  if (override) return override;
  if (typeof process !== 'undefined' && process.env) {
    return process.env;
  }
  return {};
}

/**
 * Filters the 41-agent registry down to all 38 core working specialists (excluding the 3
 * Training Academy trainers) and pairs each specialist with its unique 2026 training topic.
 */
export function getAcademyRotationRoster(
  agents: readonly Agent[],
): AcademyRosterEntry[] {
  const coreAgents = agents.filter((a) => !ACADEMY_TRAINER_IDS.has(a.id));
  return coreAgents.map((agent, index) => ({
    index,
    agentId: agent.id,
    agentName: agent.name,
    department: agent.department,
    title: agent.title,
    topic:
      ACADEMY_CURRICULUM[agent.id] ||
      `2026 ${agent.title} best practices workflow optimization`,
  }));
}

/**
 * Parses `CORPOS_ACADEMY_SLOTS_IST` (e.g. `"09:00,21:00"`) into validated, sorted `HH:MM` IST slots.
 */
export function parseAcademySlotsIst(
  env?: Record<string, string | undefined>,
): string[] {
  const raw = (resolveEnv(env).CORPOS_ACADEMY_SLOTS_IST || '').trim();
  if (!raw) {
    return [...DEFAULT_ACADEMY_SLOTS_IST];
  }
  const seen = new Set<string>();
  const parsed: Array<{ label: string; minutes: number }> = [];
  for (const token of raw.split(',')) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(token.trim());
    if (!m) continue;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) continue;
    const label = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    if (seen.has(label)) continue;
    seen.add(label);
    parsed.push({ label, minutes: h * 60 + min });
  }
  if (parsed.length === 0) {
    return [...DEFAULT_ACADEMY_SLOTS_IST];
  }
  parsed.sort((a, b) => a.minutes - b.minutes);
  return parsed.map((p) => p.label);
}

/**
 * Pure IST (`UTC+05:30`) clock and trigger-window resolver.
 * Returns the active `{ dateIst, slotLabel, slotKey }` when `nowDate` falls within
 * `[slotTime, slotTime + 60 min)` in IST, or `null` when outside all active windows.
 */
export function getIstDateAndSlot(
  nowDate: Date = new Date(),
  slots: readonly string[] = DEFAULT_ACADEMY_SLOTS_IST,
): IstSlotMatch | null {
  const istDate = new Date(nowDate.getTime() + IST_OFFSET_MS);
  const year = istDate.getUTCFullYear();
  const month = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(istDate.getUTCDate()).padStart(2, '0');
  const hour = istDate.getUTCHours();
  const minute = istDate.getUTCMinutes();
  const dateIst = `${year}-${month}-${day}`;
  const istTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const istMinutes = hour * 60 + minute;

  const validSlots: Array<{ label: string; minutes: number }> = [];
  for (const s of slots) {
    const m = /^(\d{1,2}):(\d{2})$/.exec((s || '').trim());
    if (!m) continue;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) continue;
    validSlots.push({
      label: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
      minutes: h * 60 + min,
    });
  }
  validSlots.sort((a, b) => a.minutes - b.minutes);

  let matched: IstSlotMatch | null = null;
  for (const slot of validSlots) {
    const delta = istMinutes - slot.minutes;
    if (delta >= 0 && delta < SLOT_TRIGGER_WINDOW_MINUTES) {
      matched = {
        dateIst,
        slotLabel: slot.label,
        slotKey: `${dateIst}@${slot.label}`,
        istTime,
        minutesSinceSlot: delta,
      };
    }
  }
  return matched;
}

function readScheduleState(orchestrator: CorpOSOrchestrator): AcademyScheduleState {
  if (typeof orchestrator.storage.getAcademyScheduleState === 'function') {
    const saved = orchestrator.storage.getAcademyScheduleState();
    if (saved) {
      return {
        cursorIndex: Math.max(0, Math.floor(saved.cursorIndex || 0)),
        cycleNumber: Math.max(1, Math.floor(saved.cycleNumber || 1)),
        lastSlotKey: saved.lastSlotKey ?? null,
        lastTrainedAgentId: saved.lastTrainedAgentId ?? null,
        lastTrainedAt: saved.lastTrainedAt ?? null,
        lastProposalId: saved.lastProposalId ?? null,
        updatedAt: saved.updatedAt || nowIso(),
      };
    }
  }
  return {
    cursorIndex: 0,
    cycleNumber: 1,
    lastSlotKey: null,
    lastTrainedAgentId: null,
    lastTrainedAt: null,
    lastProposalId: null,
    updatedAt: nowIso(),
  };
}

async function persistScheduleState(
  orchestrator: CorpOSOrchestrator,
  nextState: AcademyScheduleState,
): Promise<void> {
  if (typeof orchestrator.storage.saveAcademyScheduleState === 'function') {
    await orchestrator.storage.saveAcademyScheduleState(nextState);
  }
}

export function buildAcademyRunNextKeyboard(): TelegramInlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        {
          text: '🎓 Train Next Agent Now',
          callback_data: 'academy_run_next',
        },
      ],
    ],
  };
}

/**
 * Returns the live status of the 38-agent Round-Robin Training Academy rotation.
 */
export function getAcademyScheduleStatus(
  orchestrator: CorpOSOrchestrator,
  options: { env?: Record<string, string | undefined>; now?: Date } = {},
): AcademyScheduleStatus {
  if (typeof orchestrator.reloadFromStorage === 'function') {
    orchestrator.reloadFromStorage();
  }
  const env = resolveEnv(options.env);
  const roster = getAcademyRotationRoster(orchestrator.getState().agents);
  const totalAgents = roster.length;
  const saved = readScheduleState(orchestrator);
  const safeCursor = totalAgents > 0 ? saved.cursorIndex % totalAgents : 0;
  const nextEntry = roster[safeCursor] ?? {
    agentId: 'unknown',
    agentName: 'Unknown Agent',
    topic: '',
  };
  const slotsIst = parseAcademySlotsIst(env);
  const monidCfg = getMonidConfig(env);
  const pendingProposalsCount = listSopUpgradeProposals(orchestrator).filter(
    (p) => p.status === 'PENDING_OWNER',
  ).length;

  return {
    totalAgents,
    cursorIndex: safeCursor,
    cycleNumber: saved.cycleNumber,
    nextAgentId: nextEntry.agentId,
    nextAgentName: nextEntry.agentName,
    nextTopic: nextEntry.topic,
    slotsIst,
    lastSlotKey: saved.lastSlotKey,
    lastTrainedAgentId: saved.lastTrainedAgentId,
    lastTrainedAt: saved.lastTrainedAt,
    lastProposalId: saved.lastProposalId,
    monidConfigured: monidCfg.configured,
    pendingProposalsCount,
  };
}

export function formatAcademyScheduleCard(status: AcademyScheduleStatus): string {
  const slotsLabel = status.slotsIst.join(', ') + ' IST';
  const lastLine = status.lastTrainedAgentId
    ? `Last Trained: ${status.lastTrainedAgentId} (${status.lastSlotKey || status.lastTrainedAt || 'manual'})`
    : 'Last Trained: None yet';
  return [
    `🎓 CorpOS 38-Agent Training Academy Schedule`,
    `Cycle #${status.cycleNumber} | Progress: ${status.cursorIndex}/${status.totalAgents}`,
    `Next Agent: ${status.nextAgentName} (${status.nextAgentId})`,
    `Next Topic: ${status.nextTopic}`,
    `Schedule: ${slotsLabel} | Monid API: ${status.monidConfigured ? 'CONFIGURED' : 'UNCONFIGURED'}`,
    `Pending Approvals: ${status.pendingProposalsCount}`,
    lastLine,
  ].join('\n');
}

export interface RunAcademyRotationOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: Date;
  sourcesOverride?: AcademySourceOverrideInput[];
  slotKey?: string | null;
  skipAutoTelegramNotify?: boolean;
}

/**
 * Runs the next working specialist in the 38-agent Round-Robin rotation through
 * `Karan (#39) -> Meenakshi (#40) -> Siddharth (#41)`, advances the persistent cursor
 * (wrapping `37 -> 0` and incrementing `cycleNumber`), records `last_slot_key` if supplied,
 * and logs `ACADEMY_ROTATION_RAN` in the SHA-256 audit chain.
 *
 * NEVER auto-applies SOP upgrades — Owner 1-Click Approval (`ASI09`) remains mandatory.
 */
export async function runNextAcademyRotation(
  orchestrator: CorpOSOrchestrator,
  options: RunAcademyRotationOptions = {},
): Promise<AcademyRotationRunResult> {
  if (typeof orchestrator.reloadFromStorage === 'function') {
    orchestrator.reloadFromStorage();
  }

  const saved = readScheduleState(orchestrator);
  const roster = getAcademyRotationRoster(orchestrator.getState().agents);

  if (orchestrator.getState().company.emergencyStopped) {
    return {
      ran: false,
      ok: false,
      reason: 'EMERGENCY_KILL_SWITCH',
      slotKey: options.slotKey ?? null,
      trainedAgentId: null,
      trainedAgentName: null,
      topic: null,
      previousCursorIndex: saved.cursorIndex,
      nextCursorIndex: saved.cursorIndex,
      cycleNumber: saved.cycleNumber,
      cycleResult: null,
      scheduleState: saved,
    };
  }

  if (roster.length === 0) {
    return {
      ran: false,
      ok: false,
      reason: 'EMPTY_ROSTER',
      slotKey: options.slotKey ?? null,
      trainedAgentId: null,
      trainedAgentName: null,
      topic: null,
      previousCursorIndex: saved.cursorIndex,
      nextCursorIndex: saved.cursorIndex,
      cycleNumber: saved.cycleNumber,
      cycleResult: null,
      scheduleState: saved,
    };
  }

  const currentCursor = saved.cursorIndex % roster.length;
  const target = roster[currentCursor];

  const cycleResult = await runAcademyTrainingCycle(orchestrator, {
    targetAgentId: target.agentId,
    topic: target.topic,
    env: options.env,
    fetchImpl: options.fetchImpl,
    sourcesOverride: options.sourcesOverride,
    skipAutoTelegramNotify: options.skipAutoTelegramNotify,
  });

  // Do not advance rotation cursor if scouting was blocked before execution due to missing key or daily cap
  if (!cycleResult.proposal && (cycleResult.capReached || cycleResult.error?.includes('CORPOS_MONID_KEY'))) {
    return {
      ran: false,
      ok: false,
      reason: cycleResult.capReached ? 'MONID_DAILY_CAP_REACHED' : 'MONID_UNCONFIGURED',
      slotKey: options.slotKey ?? null,
      trainedAgentId: target.agentId,
      trainedAgentName: target.agentName,
      topic: target.topic,
      previousCursorIndex: currentCursor,
      nextCursorIndex: currentCursor,
      cycleNumber: saved.cycleNumber,
      cycleResult,
      scheduleState: saved,
    };
  }

  const wrapped = currentCursor + 1 >= roster.length;
  const nextCursor = (currentCursor + 1) % roster.length;
  const nextCycleNumber = wrapped ? saved.cycleNumber + 1 : saved.cycleNumber;
  const trainedAt = (options.now ?? new Date()).toISOString();

  const updatedScheduleState: AcademyScheduleState = {
    cursorIndex: nextCursor,
    cycleNumber: nextCycleNumber,
    lastSlotKey: options.slotKey ?? saved.lastSlotKey,
    lastTrainedAgentId: target.agentId,
    lastTrainedAt: trainedAt,
    lastProposalId: cycleResult.proposal?.id ?? saved.lastProposalId,
    updatedAt: trainedAt,
  };

  await persistScheduleState(orchestrator, updatedScheduleState);

  await orchestrator.appendAudit({
    actorId: 'academy-scout',
    eventType: 'ACADEMY_ROTATION_RAN',
    targetId: target.agentId,
    outcome: cycleResult.ok ? 'ALLOW' : 'INFO',
    details: `Academy round-robin trained ${target.agentName} (${target.agentId}) on "${target.topic}" [cursor ${currentCursor} -> ${nextCursor}, cycle #${nextCycleNumber}, slot=${options.slotKey ?? 'manual'}, proposal=${cycleResult.proposal?.id ?? 'none'}, status=${cycleResult.proposal?.status ?? 'NONE'}].`,
  });

  return {
    ran: true,
    ok: cycleResult.ok,
    slotKey: options.slotKey ?? null,
    trainedAgentId: target.agentId,
    trainedAgentName: target.agentName,
    topic: target.topic,
    previousCursorIndex: currentCursor,
    nextCursorIndex: nextCursor,
    cycleNumber: nextCycleNumber,
    cycleResult,
    scheduleState: updatedScheduleState,
  };
}

/**
 * Periodic entry point invoked by `runAgencyOnce()` maintenance loop:
 * Checks Kill Switch -> `CORPOS_ACADEMY_AUTO !== '0'` -> `CORPOS_MONID_KEY` (or `sourcesOverride`)
 * -> active IST slot window -> once-per-slot lock -> executes `runNextAcademyRotation()`.
 */
export async function runScheduledAcademyTrainingIfDue(
  orchestrator: CorpOSOrchestrator,
  options: Omit<RunAcademyRotationOptions, 'slotKey'> = {},
): Promise<AcademyRotationRunResult> {
  if (typeof orchestrator.reloadFromStorage === 'function') {
    orchestrator.reloadFromStorage();
  }

  const env = resolveEnv(options.env);
  const saved = readScheduleState(orchestrator);

  if (orchestrator.getState().company.emergencyStopped) {
    return {
      ran: false,
      ok: true,
      reason: 'EMERGENCY_KILL_SWITCH',
      slotKey: null,
      trainedAgentId: null,
      trainedAgentName: null,
      topic: null,
      previousCursorIndex: saved.cursorIndex,
      nextCursorIndex: saved.cursorIndex,
      cycleNumber: saved.cycleNumber,
      cycleResult: null,
      scheduleState: saved,
    };
  }

  if (env.CORPOS_ACADEMY_AUTO === '0') {
    return {
      ran: false,
      ok: true,
      reason: 'AUTO_TRAINING_DISABLED',
      slotKey: null,
      trainedAgentId: null,
      trainedAgentName: null,
      topic: null,
      previousCursorIndex: saved.cursorIndex,
      nextCursorIndex: saved.cursorIndex,
      cycleNumber: saved.cycleNumber,
      cycleResult: null,
      scheduleState: saved,
    };
  }

  const hasSourcesOverride =
    Array.isArray(options.sourcesOverride) && options.sourcesOverride.length > 0;
  const monidCfg = getMonidConfig(env);
  if (!hasSourcesOverride && !monidCfg.configured) {
    return {
      ran: false,
      ok: true,
      reason: 'MONID_UNCONFIGURED',
      slotKey: null,
      trainedAgentId: null,
      trainedAgentName: null,
      topic: null,
      previousCursorIndex: saved.cursorIndex,
      nextCursorIndex: saved.cursorIndex,
      cycleNumber: saved.cycleNumber,
      cycleResult: null,
      scheduleState: saved,
    };
  }

  const slotsIst = parseAcademySlotsIst(env);
  const nowDate = options.now ?? new Date();
  const activeSlot = getIstDateAndSlot(nowDate, slotsIst);
  if (!activeSlot) {
    return {
      ran: false,
      ok: true,
      reason: 'NOT_DUE',
      slotKey: null,
      trainedAgentId: null,
      trainedAgentName: null,
      topic: null,
      previousCursorIndex: saved.cursorIndex,
      nextCursorIndex: saved.cursorIndex,
      cycleNumber: saved.cycleNumber,
      cycleResult: null,
      scheduleState: saved,
    };
  }

  if (saved.lastSlotKey === activeSlot.slotKey) {
    return {
      ran: false,
      ok: true,
      reason: 'SLOT_ALREADY_EXECUTED',
      slotKey: activeSlot.slotKey,
      trainedAgentId: saved.lastTrainedAgentId,
      trainedAgentName: null,
      topic: null,
      previousCursorIndex: saved.cursorIndex,
      nextCursorIndex: saved.cursorIndex,
      cycleNumber: saved.cycleNumber,
      cycleResult: null,
      scheduleState: saved,
    };
  }

  return runNextAcademyRotation(orchestrator, {
    ...options,
    now: nowDate,
    slotKey: activeSlot.slotKey,
  });
}
