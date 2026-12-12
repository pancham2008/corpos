/**
 * CorpOS Node.js 24 Built-In `node:sqlite` (`DatabaseSync`) Storage Adapter.
 * - Zero native C++ addons (no better-sqlite3, no sqlite3)
 * - WAL mode, foreign keys ON, busy_timeout = 5000ms
 * - All STRICT tables + memory_fts FTS5 virtual table with AFTER INSERT/UPDATE/DELETE triggers
 * - Queue & quota indexes
 * - Online backup via VACUUM INTO + AES-256-GCM encryption via node:crypto
 */

import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { findAgentSopContract } from '../core/agentSops.ts';
import { createDefaultCompanyBrain } from '../core/companyBrain.ts';
import { createDefaultRegistry } from '../core/registry.ts';
import { createDefaultMcpTools } from '../core/security.ts';
import {
  createBootstrapState,
  createDefaultIntegrations,
  createDefaultPolicyRules,
  createDefaultSampleProjects,
  createDefaultScheduledJobs,
} from './adapter.ts';

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS company_state (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  autonomy_level INTEGER NOT NULL CHECK (autonomy_level BETWEEN 0 AND 5),
  emergency_stopped INTEGER NOT NULL,
  emergency_reason TEXT,
  degraded_offline_mode INTEGER NOT NULL,
  active_provider TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  title TEXT NOT NULL,
  department TEXT NOT NULL,
  department_label TEXT NOT NULL,
  manager_id TEXT,
  tier INTEGER NOT NULL,
  status TEXT NOT NULL,
  active_prompt_version INTEGER NOT NULL,
  manifest_json TEXT NOT NULL,
  agent_card_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS agent_prompt_versions (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  label TEXT NOT NULL,
  system_prompt TEXT NOT NULL,
  authored_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  prompt_sha256 TEXT NOT NULL,
  FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE IF NOT EXISTS mcp_tools (
  name TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  risk_category TEXT NOT NULL,
  parameters_schema_json TEXT NOT NULL,
  schema_sha256 TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  registered_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS objectives (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  priority TEXT NOT NULL,
  autonomy_snapshot INTEGER NOT NULL,
  status TEXT NOT NULL,
  spec_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  objective_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  department TEXT NOT NULL,
  assigned_agent_id TEXT NOT NULL,
  created_by_agent_id TEXT NOT NULL,
  status TEXT NOT NULL,
  risk_category TEXT NOT NULL,
  token_budget INTEGER NOT NULL,
  tokens_used INTEGER NOT NULL,
  artifact TEXT,
  artifact_sha256 TEXT,
  verification_receipt_json TEXT,
  approval_ticket_id TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (objective_id) REFERENCES objectives(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_agent_id) REFERENCES agents(id)
) STRICT;

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  correlation_id TEXT NOT NULL,
  from_agent_id TEXT NOT NULL,
  to_agent_id TEXT NOT NULL,
  intent TEXT NOT NULL,
  payload TEXT NOT NULL,
  hop_count INTEGER NOT NULL,
  max_hops INTEGER NOT NULL,
  token_cost INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS meetings (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  briefs_json TEXT NOT NULL,
  ceo_minutes TEXT NOT NULL,
  decisions_json TEXT NOT NULL,
  created_task_ids_json TEXT NOT NULL,
  total_tokens_used INTEGER NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  objective_id TEXT NOT NULL,
  requested_by_agent_id TEXT NOT NULL,
  risk_category TEXT NOT NULL,
  agent_summary TEXT NOT NULL,
  raw_action_preview TEXT NOT NULL,
  raw_preview_sha256 TEXT NOT NULL,
  target_resource TEXT NOT NULL,
  status TEXT NOT NULL,
  decided_by TEXT,
  decision_note TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE IF NOT EXISTS memory_entries (
  id TEXT PRIMARY KEY,
  namespace TEXT NOT NULL,
  author_agent_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  trust_level TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
  entry_id UNINDEXED,
  namespace,
  title,
  content,
  tags
);

CREATE TRIGGER IF NOT EXISTS memory_entries_ai AFTER INSERT ON memory_entries BEGIN
  INSERT INTO memory_fts(entry_id, namespace, title, content, tags)
  VALUES (new.id, new.namespace, new.title, new.content, new.tags_json);
END;

CREATE TRIGGER IF NOT EXISTS memory_entries_au AFTER UPDATE ON memory_entries BEGIN
  DELETE FROM memory_fts WHERE entry_id = old.id;
  INSERT INTO memory_fts(entry_id, namespace, title, content, tags)
  VALUES (new.id, new.namespace, new.title, new.content, new.tags_json);
END;

CREATE TRIGGER IF NOT EXISTS memory_entries_ad AFTER DELETE ON memory_entries BEGIN
  DELETE FROM memory_fts WHERE entry_id = old.id;
END;

CREATE TABLE IF NOT EXISTS quota_ledger (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  date_key TEXT NOT NULL,
  requests_used INTEGER NOT NULL,
  daily_request_limit INTEGER NOT NULL,
  tokens_used INTEGER NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  daily_token_limit INTEGER NOT NULL,
  department_tokens_json TEXT NOT NULL,
  last_latency_ms INTEGER,
  last_http_status INTEGER,
  last_error TEXT,
  rate_limited_until TEXT,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS audit_log (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  timestamp TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  outcome TEXT NOT NULL,
  details TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS crm_leads (
  lead_id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  stage TEXT NOT NULL CHECK(stage IN ('NEW','QUALIFIED','PROPOSAL_DRAFT','OWNER_APPROVED','CLOSED')),
  score INTEGER NOT NULL,
  notes TEXT NOT NULL,
  draft_outreach TEXT NOT NULL,
  approval_id TEXT,
  consent_granted INTEGER NOT NULL DEFAULT 0,
  opted_out INTEGER NOT NULL DEFAULT 0,
  primary_channel TEXT,
  whatsapp_e164 TEXT,
  social_handle TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS invoices (
  invoice_id TEXT PRIMARY KEY,
  lead_id TEXT,
  client_name TEXT NOT NULL,
  amount_inr INTEGER NOT NULL,
  currency TEXT NOT NULL,
  line_items_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('DRAFT','OWNER_APPROVED','SENT','PAID','CANCELLED')),
  due_date TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS content_calendar (
  item_id TEXT PRIMARY KEY,
  campaign TEXT NOT NULL,
  channel TEXT NOT NULL,
  title TEXT NOT NULL,
  seo_keywords TEXT NOT NULL,
  draft_body TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('DRAFT','QA_REVIEW','OWNER_APPROVED','PUBLISHED')),
  approval_id TEXT,
  scheduled_for TEXT,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS scheduled_jobs (
  job_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cadence TEXT NOT NULL,
  job_type TEXT NOT NULL CHECK(job_type IN ('DAILY_STANDUP','SECURITY_AUDIT','QUOTA_REPORT','ENCRYPTED_BACKUP','DATA_QUALITY_CHECK','MONDAY_DIGEST')),
  min_autonomy_level INTEGER NOT NULL,
  enabled INTEGER NOT NULL,
  last_run_at TEXT,
  last_status TEXT,
  next_run_at TEXT
) STRICT;

CREATE TABLE IF NOT EXISTS policy_rules (
  rule_id TEXT PRIMARY KEY,
  action_category TEXT NOT NULL UNIQUE,
  min_autonomy_level INTEGER NOT NULL CHECK (min_autonomy_level BETWEEN 0 AND 5),
  auto_approve INTEGER NOT NULL,
  allowed_scope_json TEXT NOT NULL,
  max_per_day INTEGER NOT NULL,
  financial_limit_inr INTEGER NOT NULL,
  requires_verification INTEGER NOT NULL,
  rollback_strategy TEXT NOT NULL,
  escalation_condition TEXT NOT NULL,
  locked_by_owner INTEGER NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS integrations (
  integration_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  auth_type TEXT NOT NULL,
  required_env_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('CONNECTED','DISCONNECTED','ERROR','EXPIRED')),
  last_tested_at TEXT,
  last_error TEXT,
  quota_summary_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS dead_letter_queue (
  dlq_id TEXT PRIMARY KEY,
  task_id TEXT,
  agent_id TEXT NOT NULL,
  tool_id TEXT NOT NULL,
  error_message TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('OPEN','RETRIED','RESOLVED','DISCARDED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS tool_executions (
  exec_id TEXT PRIMARY KEY,
  tool_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  task_id TEXT,
  action_category TEXT,
  policy_verdict TEXT NOT NULL,
  status TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  error_message TEXT,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS system_heartbeats (
  heartbeat_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK(status IN ('HEALTHY','DEGRADED','HALTED')),
  active_agents INTEGER NOT NULL,
  stalled_tasks_recovered INTEGER NOT NULL,
  dlq_escalated INTEGER NOT NULL,
  audit_chain_valid INTEGER NOT NULL,
  active_provider TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS sample_projects (
  sample_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  niche TEXT NOT NULL,
  summary TEXT NOT NULL,
  demo_url TEXT NOT NULL,
  outcomes_text TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS agency_deals (
  deal_id TEXT PRIMARY KEY,
  lead_id TEXT,
  client_name TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  niche TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN (
    'LEAD_PENDING_OWNER',
    'REJECTED_BY_OWNER',
    'OUTREACH_SENT',
    'HARD_OPT_OUT',
    'SOFT_OBJECTION_FOLLOWUP',
    'FOLLOW_UP_LATER',
    'INTERESTED_PENDING_BUILD',
    'WORK_IN_PROGRESS',
    'WORK_READY_PENDING_OWNER',
    'PAYMENT_PENDING_OWNER_CONFIRM',
    'DELIVERED_AND_PAID',
    'REVISION_FEEDBACK_NEEDED',
    'REVISION_PENDING_REBUILD'
  )),
  opted_out INTEGER NOT NULL DEFAULT 0 CHECK(opted_out IN (0, 1)),
  requirements_text TEXT NOT NULL,
  outreach_subject TEXT NOT NULL,
  outreach_body TEXT NOT NULL,
  followup_count INTEGER NOT NULL DEFAULT 0,
  max_followups INTEGER NOT NULL DEFAULT 2,
  next_followup_at TEXT,
  attached_sample_id TEXT,
  deliverable_preview TEXT NOT NULL,
  deliverable_sha256 TEXT,
  invoice_id TEXT,
  amount_inr INTEGER NOT NULL DEFAULT 0,
  payment_confirmed_at TEXT,
  delivered_at TEXT,
  onboarding_status TEXT NOT NULL DEFAULT 'NONE',
  client_brief_json TEXT NOT NULL DEFAULT '{}',
  revision_count INTEGER NOT NULL DEFAULT 0,
  revision_notes_json TEXT NOT NULL DEFAULT '[]',
  lead_score INTEGER NOT NULL DEFAULT 0,
  audit_json TEXT NOT NULL DEFAULT '{}',
  last_contacted_at TEXT,
  snooze_until TEXT,
  objection_type TEXT,
  objection_draft TEXT,
  gmail_thread_id TEXT,
  primary_channel TEXT,
  whatsapp_e164 TEXT,
  social_handle TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS deal_events (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS telegram_callbacks (
  callback_query_id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL,
  processed_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS telegram_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS company_brain (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK(category IN ('SERVICE','PRICING','CASE_STUDY','RULE','TONE')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_tasks_queue_status ON tasks(status, department, updated_at);
CREATE INDEX IF NOT EXISTS idx_tasks_objective ON tasks(objective_id);
CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals(status, created_at);
CREATE INDEX IF NOT EXISTS idx_quota_provider_date ON quota_ledger(provider_id, date_key);
CREATE INDEX IF NOT EXISTS idx_memory_namespace ON memory_entries(namespace, trust_level);
CREATE INDEX IF NOT EXISTS idx_audit_event_actor ON audit_log(event_type, actor_id);
CREATE INDEX IF NOT EXISTS idx_crm_stage ON crm_leads(stage, updated_at);
CREATE INDEX IF NOT EXISTS idx_content_status ON content_calendar(status, created_at);
CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_enabled ON scheduled_jobs(enabled, job_type);
CREATE TABLE IF NOT EXISTS sop_upgrade_proposals (
  id TEXT PRIMARY KEY,
  target_agent_id TEXT NOT NULL,
  from_version TEXT NOT NULL,
  to_version TEXT NOT NULL,
  topic TEXT NOT NULL,
  source_urls_json TEXT NOT NULL DEFAULT '[]',
  added_rules_json TEXT NOT NULL DEFAULT '[]',
  proposed_sop_json TEXT NOT NULL DEFAULT '{}',
  previous_sop_json TEXT NOT NULL DEFAULT '{}',
  eval_score INTEGER NOT NULL DEFAULT 0,
  eval_report_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL CHECK (status IN ('PENDING_EVAL', 'EVAL_REJECTED', 'PENDING_OWNER', 'APPLIED', 'REJECTED', 'ROLLED_BACK')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS academy_quota (
  date_key TEXT PRIMARY KEY,
  calls_used INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS academy_schedule_state (
  id TEXT PRIMARY KEY CHECK (id = 'singleton'),
  cursor_index INTEGER NOT NULL DEFAULT 0,
  cycle_number INTEGER NOT NULL DEFAULT 1,
  last_slot_key TEXT,
  last_trained_agent_id TEXT,
  last_trained_at TEXT,
  last_proposal_id TEXT,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS owner_daily_schedules (
  date_ist TEXT PRIMARY KEY,
  preset TEXT NOT NULL CHECK (preset IN ('NORMAL_COLLEGE', 'HOLIDAY_FREE', 'HALF_DAY', 'CUSTOM')),
  busy_windows_json TEXT NOT NULL,
  break_windows_json TEXT NOT NULL,
  override_mode TEXT NOT NULL DEFAULT 'AUTO' CHECK (override_mode IN ('AUTO', 'FORCE_BUSY', 'FORCE_FREE')),
  nightly_prompt_sent_at TEXT,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS queued_owner_notifications (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  category TEXT NOT NULL,
  deal_id TEXT,
  summary TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  delivered_at TEXT
) STRICT;

CREATE INDEX IF NOT EXISTS idx_policy_category ON policy_rules(action_category);
CREATE INDEX IF NOT EXISTS idx_integrations_status ON integrations(status, category);
CREATE INDEX IF NOT EXISTS idx_dlq_status ON dead_letter_queue(status, created_at);
CREATE INDEX IF NOT EXISTS idx_tool_exec_created ON tool_executions(action_category, created_at);
CREATE INDEX IF NOT EXISTS idx_heartbeats_created ON system_heartbeats(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sample_projects_niche ON sample_projects(niche, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agency_deals_status ON agency_deals(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_agency_deals_followup ON agency_deals(opted_out, next_followup_at);
CREATE INDEX IF NOT EXISTS idx_deal_events_deal ON deal_events(deal_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_telegram_callbacks_deal ON telegram_callbacks(deal_id, processed_at DESC);
CREATE INDEX IF NOT EXISTS idx_company_brain_cat ON company_brain(category, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_sop_proposals_agent_status ON sop_upgrade_proposals(target_agent_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_queued_owner_notif_undelivered ON queued_owner_notifications(delivered_at, created_at ASC);
`;

export class SqliteStorageAdapter {
  /** @param {string} dbPath */
  constructor(dbPath = ':memory:') {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(SCHEMA_SQL);
    this._migrateQuotaColumns();
    this._migrateCompanyStateToV4();
    this._cache = null;
  }

  _migrateCompanyStateToV4() {
    const row = this.db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'company_state'")
      .get();
    const ddl = String(row?.sql || '');
    if (!ddl.includes('BETWEEN 0 AND 5')) {
      this.db.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE company_state_v4 (
          id TEXT PRIMARY KEY,
          company_name TEXT NOT NULL,
          autonomy_level INTEGER NOT NULL CHECK (autonomy_level BETWEEN 0 AND 5),
          emergency_stopped INTEGER NOT NULL,
          emergency_reason TEXT,
          degraded_offline_mode INTEGER NOT NULL,
          active_provider TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        ) STRICT;
        INSERT INTO company_state_v4 (
          id, company_name, autonomy_level, emergency_stopped, emergency_reason,
          degraded_offline_mode, active_provider, created_at, updated_at
        )
        SELECT
          id, company_name, autonomy_level, emergency_stopped, emergency_reason,
          degraded_offline_mode, active_provider, created_at, updated_at
        FROM company_state;
        DROP TABLE company_state;
        ALTER TABLE company_state_v4 RENAME TO company_state;
        COMMIT;
      `);
    }

    const teCols = new Set(
      this.db.prepare('PRAGMA table_info(tool_executions)').all().map((c) => c.name),
    );
    if (!teCols.has('action_category')) {
      this.db.exec('ALTER TABLE tool_executions ADD COLUMN action_category TEXT');
    }

    const crmCols = new Set(
      this.db.prepare('PRAGMA table_info(crm_leads)').all().map((c) => c.name),
    );
    if (!crmCols.has('consent_granted')) {
      this.db.exec(
        'ALTER TABLE crm_leads ADD COLUMN consent_granted INTEGER NOT NULL DEFAULT 0',
      );
    }
    if (!crmCols.has('opted_out')) {
      this.db.exec(
        'ALTER TABLE crm_leads ADD COLUMN opted_out INTEGER NOT NULL DEFAULT 0',
      );
    }
    if (!crmCols.has('primary_channel')) {
      this.db.exec('ALTER TABLE crm_leads ADD COLUMN primary_channel TEXT');
    }
    if (!crmCols.has('whatsapp_e164')) {
      this.db.exec('ALTER TABLE crm_leads ADD COLUMN whatsapp_e164 TEXT');
    }
    if (!crmCols.has('social_handle')) {
      this.db.exec('ALTER TABLE crm_leads ADD COLUMN social_handle TEXT');
    }

    const sjRow = this.db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'scheduled_jobs'")
      .get();
    const sjDdl = String(sjRow?.sql || '');
    if (sjDdl && !sjDdl.includes('MONDAY_DIGEST')) {
      this.db.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE scheduled_jobs_v42 (
          job_id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          cadence TEXT NOT NULL,
          job_type TEXT NOT NULL CHECK(job_type IN ('DAILY_STANDUP','SECURITY_AUDIT','QUOTA_REPORT','ENCRYPTED_BACKUP','DATA_QUALITY_CHECK','MONDAY_DIGEST')),
          min_autonomy_level INTEGER NOT NULL,
          enabled INTEGER NOT NULL,
          last_run_at TEXT,
          last_status TEXT,
          next_run_at TEXT
        ) STRICT;
        INSERT INTO scheduled_jobs_v42 (
          job_id, name, cadence, job_type, min_autonomy_level, enabled, last_run_at, last_status, next_run_at
        )
        SELECT
          job_id, name, cadence, job_type, min_autonomy_level, enabled, last_run_at, last_status, next_run_at
        FROM scheduled_jobs;
        DROP TABLE scheduled_jobs;
        ALTER TABLE scheduled_jobs_v42 RENAME TO scheduled_jobs;
        CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_enabled ON scheduled_jobs(enabled, job_type);
        COMMIT;
      `);
    }

    // Idempotent v4.3 agency_deals upgrade: expand CHECK statuses + onboarding/revision columns
    const adRow = this.db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'agency_deals'")
      .get();
    const adDdl = String(adRow?.sql || '');
    const adCols = new Set(
      this.db.prepare('PRAGMA table_info(agency_deals)').all().map((c) => c.name),
    );
    if (adDdl && !adDdl.includes('REVISION_FEEDBACK_NEEDED')) {
      const selOnboarding = adCols.has('onboarding_status') ? 'onboarding_status' : "'NONE'";
      const selBrief = adCols.has('client_brief_json') ? 'client_brief_json' : "'{}'";
      const selRevCount = adCols.has('revision_count') ? 'revision_count' : '0';
      const selRevNotes = adCols.has('revision_notes_json') ? 'revision_notes_json' : "'[]'";
      this.db.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE agency_deals_v43 (
          deal_id TEXT PRIMARY KEY,
          lead_id TEXT,
          client_name TEXT NOT NULL,
          contact_name TEXT NOT NULL,
          contact_email TEXT NOT NULL,
          niche TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN (
            'LEAD_PENDING_OWNER',
            'REJECTED_BY_OWNER',
            'OUTREACH_SENT',
            'HARD_OPT_OUT',
            'SOFT_OBJECTION_FOLLOWUP',
            'FOLLOW_UP_LATER',
            'INTERESTED_PENDING_BUILD',
            'WORK_IN_PROGRESS',
            'WORK_READY_PENDING_OWNER',
            'PAYMENT_PENDING_OWNER_CONFIRM',
            'DELIVERED_AND_PAID',
            'REVISION_FEEDBACK_NEEDED',
            'REVISION_PENDING_REBUILD'
          )),
          opted_out INTEGER NOT NULL DEFAULT 0 CHECK(opted_out IN (0, 1)),
          requirements_text TEXT NOT NULL,
          outreach_subject TEXT NOT NULL,
          outreach_body TEXT NOT NULL,
          followup_count INTEGER NOT NULL DEFAULT 0,
          max_followups INTEGER NOT NULL DEFAULT 2,
          next_followup_at TEXT,
          attached_sample_id TEXT,
          deliverable_preview TEXT NOT NULL,
          deliverable_sha256 TEXT,
          invoice_id TEXT,
          amount_inr INTEGER NOT NULL DEFAULT 0,
          payment_confirmed_at TEXT,
          delivered_at TEXT,
          onboarding_status TEXT NOT NULL DEFAULT 'NONE',
          client_brief_json TEXT NOT NULL DEFAULT '{}',
          revision_count INTEGER NOT NULL DEFAULT 0,
          revision_notes_json TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        ) STRICT;
        INSERT INTO agency_deals_v43 (
          deal_id, lead_id, client_name, contact_name, contact_email, niche,
          status, opted_out, requirements_text, outreach_subject, outreach_body,
          followup_count, max_followups, next_followup_at, attached_sample_id,
          deliverable_preview, deliverable_sha256, invoice_id, amount_inr,
          payment_confirmed_at, delivered_at,
          onboarding_status, client_brief_json, revision_count, revision_notes_json,
          created_at, updated_at
        )
        SELECT
          deal_id, lead_id, client_name, contact_name, contact_email, niche,
          status, opted_out, requirements_text, outreach_subject, outreach_body,
          followup_count, max_followups, next_followup_at, attached_sample_id,
          deliverable_preview, deliverable_sha256, invoice_id, amount_inr,
          payment_confirmed_at, delivered_at,
          ${selOnboarding}, ${selBrief}, ${selRevCount}, ${selRevNotes},
          created_at, updated_at
        FROM agency_deals;
        DROP TABLE agency_deals;
        ALTER TABLE agency_deals_v43 RENAME TO agency_deals;
        CREATE INDEX IF NOT EXISTS idx_agency_deals_status ON agency_deals(status, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_agency_deals_followup ON agency_deals(opted_out, next_followup_at);
        COMMIT;
      `);
    } else {
      if (!adCols.has('onboarding_status')) {
        this.db.exec(
          "ALTER TABLE agency_deals ADD COLUMN onboarding_status TEXT NOT NULL DEFAULT 'NONE'",
        );
      }
      if (!adCols.has('client_brief_json')) {
        this.db.exec(
          "ALTER TABLE agency_deals ADD COLUMN client_brief_json TEXT NOT NULL DEFAULT '{}'",
        );
      }
      if (!adCols.has('revision_count')) {
        this.db.exec(
          'ALTER TABLE agency_deals ADD COLUMN revision_count INTEGER NOT NULL DEFAULT 0',
        );
      }
      if (!adCols.has('revision_notes_json')) {
        this.db.exec(
          "ALTER TABLE agency_deals ADD COLUMN revision_notes_json TEXT NOT NULL DEFAULT '[]'",
        );
      }
    }

    // Idempotent v4.5 agency_deals Sales Pod migration (Raghav, Kavya, Kabir, Ananya)
    const adColsV45 = new Set(
      this.db.prepare('PRAGMA table_info(agency_deals)').all().map((c) => c.name),
    );
    if (!adColsV45.has('lead_score')) {
      this.db.exec('ALTER TABLE agency_deals ADD COLUMN lead_score INTEGER NOT NULL DEFAULT 0');
    }
    if (!adColsV45.has('audit_json')) {
      this.db.exec("ALTER TABLE agency_deals ADD COLUMN audit_json TEXT NOT NULL DEFAULT '{}'");
    }
    if (!adColsV45.has('followup_count')) {
      this.db.exec('ALTER TABLE agency_deals ADD COLUMN followup_count INTEGER NOT NULL DEFAULT 0');
    }
    if (!adColsV45.has('last_contacted_at')) {
      this.db.exec('ALTER TABLE agency_deals ADD COLUMN last_contacted_at TEXT');
    }
    if (!adColsV45.has('snooze_until')) {
      this.db.exec('ALTER TABLE agency_deals ADD COLUMN snooze_until TEXT');
    }
    if (!adColsV45.has('objection_type')) {
      this.db.exec('ALTER TABLE agency_deals ADD COLUMN objection_type TEXT');
    }
    if (!adColsV45.has('objection_draft')) {
      this.db.exec('ALTER TABLE agency_deals ADD COLUMN objection_draft TEXT');
    }
    if (!adColsV45.has('gmail_thread_id')) {
      this.db.exec('ALTER TABLE agency_deals ADD COLUMN gmail_thread_id TEXT');
    }
    // Idempotent v4.7 omnichannel outreach columns (never drops existing data)
    if (!adColsV45.has('primary_channel')) {
      this.db.exec('ALTER TABLE agency_deals ADD COLUMN primary_channel TEXT');
    }
    if (!adColsV45.has('whatsapp_e164')) {
      this.db.exec('ALTER TABLE agency_deals ADD COLUMN whatsapp_e164 TEXT');
    }
    if (!adColsV45.has('social_handle')) {
      this.db.exec('ALTER TABLE agency_deals ADD COLUMN social_handle TEXT');
    }
  }

  _migrateQuotaColumns() {
    const cols = new Set(
      this.db.prepare('PRAGMA table_info(quota_ledger)').all().map((c) => c.name),
    );
    if (!cols.has('prompt_tokens')) {
      this.db.exec('ALTER TABLE quota_ledger ADD COLUMN prompt_tokens INTEGER NOT NULL DEFAULT 0');
    }
    if (!cols.has('completion_tokens')) {
      this.db.exec('ALTER TABLE quota_ledger ADD COLUMN completion_tokens INTEGER NOT NULL DEFAULT 0');
    }
    if (!cols.has('last_latency_ms')) {
      this.db.exec('ALTER TABLE quota_ledger ADD COLUMN last_latency_ms INTEGER');
    }
    if (!cols.has('last_http_status')) {
      this.db.exec('ALTER TABLE quota_ledger ADD COLUMN last_http_status INTEGER');
    }
  }

  getPragmas() {
    const journalMode = this.db.prepare('PRAGMA journal_mode').get();
    const foreignKeys = this.db.prepare('PRAGMA foreign_keys').get();
    const busyTimeout = this.db.prepare('PRAGMA busy_timeout').get();
    return {
      journal_mode: journalMode?.journal_mode ?? Object.values(journalMode || {})[0],
      foreign_keys: foreignKeys?.foreign_keys ?? Object.values(foreignKeys || {})[0],
      busy_timeout: busyTimeout?.timeout ?? Object.values(busyTimeout || {})[0],
    };
  }

  async init() {
    const existingCompany = this.db
      .prepare('SELECT id FROM company_state WHERE id = ?')
      .get('singleton');
    if (!existingCompany) {
      const bootstrap = await createBootstrapState();
      await this.saveState(bootstrap);
    } else {
      this._cache = this._loadAllFromDb();
      await this._migrateRegistryToV3();
    }
    return this.getState();
  }

  /**
   * Idempotent v1.0.0 / v2.0.0 -> v3.0.0 migration:
   * - Upserts any missing agents from the 29-agent / 12-department registry
   * - Updates existing agents whose department, receivers, or tools expanded while preserving status & activePromptVersion
   * - Upserts missing default prompt versions, signed MCP tools (up to 45), and default scheduled_jobs
   * - Never deletes or mutates existing objectives, tasks, approvals, memory, or audit_log rows
   */
  async _migrateRegistryToV3() {
    const existingAgents = new Map(this._cache.agents.map((a) => [a.id, a]));
    const existingToolNames = new Set(this._cache.mcpTools.map((t) => t.name));
    const existingPromptIds = new Set(this._cache.promptVersions.map((p) => p.id));
    const existingJobIds = new Set(this._cache.scheduledJobs.map((j) => j.jobId));

    const { agents: seedAgents, promptVersions: seedPrompts } =
      await createDefaultRegistry();
    const seedTools = await createDefaultMcpTools();
    const seedJobs = createDefaultScheduledJobs();

    let mutated = false;

    for (const seedAgent of seedAgents) {
      const current = existingAgents.get(seedAgent.id);
      if (!current) {
        await this.upsertAgent(seedAgent);
        mutated = true;
      } else {
        const missingReceivers = seedAgent.manifest.allowedReceivers.some(
          (r) => !current.manifest.allowedReceivers.includes(r),
        );
        const missingTools = seedAgent.manifest.allowedTools.some(
          (t) => !current.manifest.allowedTools.includes(t),
        );
        const deptChanged =
          current.department !== seedAgent.department ||
          current.departmentLabel !== seedAgent.departmentLabel;
        const identityChanged =
          current.name !== seedAgent.name ||
          current.title !== seedAgent.title ||
          current.agentCard?.name !== seedAgent.agentCard?.name;
        if (missingReceivers || missingTools || deptChanged || identityChanged) {
          await this.upsertAgent({
            ...seedAgent,
            status: current.status,
            activePromptVersion: current.activePromptVersion,
            createdAt: current.createdAt,
            updatedAt: new Date().toISOString(),
          });
          mutated = true;
        }
      }
    }

    for (const pv of seedPrompts) {
      if (!existingPromptIds.has(pv.id)) {
        await this.addPromptVersion(pv);
        mutated = true;
      }
    }

    for (const tool of seedTools) {
      if (!existingToolNames.has(tool.name)) {
        await this.upsertMcpTool(tool);
        mutated = true;
      }
    }

    const existingPolicyCats = new Set(
      this._cache.policyRules.map((r) => r.actionCategory),
    );
    const existingIntegrationIds = new Set(
      this._cache.integrations.map((i) => i.integrationId),
    );
    const seedPolicies = createDefaultPolicyRules();
    const seedIntegrations = createDefaultIntegrations();

    for (const job of seedJobs) {
      if (!existingJobIds.has(job.jobId)) {
        await this.upsertScheduledJob(job);
        mutated = true;
      }
    }

    for (const rule of seedPolicies) {
      if (!existingPolicyCats.has(rule.actionCategory)) {
        await this.upsertPolicyRule(rule);
        mutated = true;
      }
    }

    for (const integration of seedIntegrations) {
      if (!existingIntegrationIds.has(integration.integrationId)) {
        await this.upsertIntegration(integration);
        mutated = true;
      }
    }

    if ((this._cache.sampleProjects || []).length === 0) {
      for (const sample of createDefaultSampleProjects()) {
        await this.upsertSampleProject(sample);
        mutated = true;
      }
    }

    if ((this._cache.companyBrain || []).length === 0) {
      for (const entry of createDefaultCompanyBrain()) {
        await this.upsertCompanyBrainEntry(entry);
        mutated = true;
      }
    }

    if (mutated) {
      this._cache = this._loadAllFromDb();
    }
  }

  _loadAllFromDb() {
    const c = this.db
      .prepare('SELECT * FROM company_state WHERE id = ?')
      .get('singleton');

    const company = {
      id: 'singleton',
      companyName: c.company_name,
      autonomyLevel: c.autonomy_level,
      emergencyStopped: Boolean(c.emergency_stopped),
      emergencyReason: c.emergency_reason,
      degradedOfflineMode: Boolean(c.degraded_offline_mode),
      activeProvider: c.active_provider,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
    };

    const sopUpgradeProposals = this._readSopUpgradeProposalsFromDb();
    const latestAppliedSopByAgent = new Map();
    for (const p of sopUpgradeProposals) {
      if (
        p.status === 'APPLIED' &&
        !latestAppliedSopByAgent.has(p.targetAgentId) &&
        p.proposedSop &&
        typeof p.proposedSop === 'object' &&
        typeof p.proposedSop.mission === 'string'
      ) {
        latestAppliedSopByAgent.set(p.targetAgentId, p.proposedSop);
      }
    }

    const agents = this.db
      .prepare('SELECT * FROM agents ORDER BY tier ASC, id ASC')
      .all()
      .map((r) => ({
        id: r.id,
        name: r.name,
        title: r.title,
        department: r.department,
        departmentLabel: r.department_label,
        managerId: r.manager_id,
        tier: r.tier,
        status: r.status,
        activePromptVersion: r.active_prompt_version,
        manifest: JSON.parse(r.manifest_json),
        agentCard: JSON.parse(r.agent_card_json),
        sopContract: latestAppliedSopByAgent.get(r.id) ?? findAgentSopContract(r.id),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));

    const promptVersions = this.db
      .prepare('SELECT * FROM agent_prompt_versions ORDER BY agent_id ASC, version ASC')
      .all()
      .map((r) => ({
        id: r.id,
        agentId: r.agent_id,
        version: r.version,
        label: r.label,
        systemPrompt: r.system_prompt,
        authoredBy: r.authored_by,
        createdAt: r.created_at,
        promptSha256: r.prompt_sha256,
      }));

    const mcpTools = this.db
      .prepare('SELECT * FROM mcp_tools ORDER BY name ASC')
      .all()
      .map((r) => ({
        name: r.name,
        description: r.description,
        riskCategory: r.risk_category,
        parametersSchema: JSON.parse(r.parameters_schema_json),
        schemaSha256: r.schema_sha256,
        enabled: Boolean(r.enabled),
        registeredAt: r.registered_at,
      }));

    const objectives = this.db
      .prepare('SELECT * FROM objectives ORDER BY created_at DESC')
      .all()
      .map((r) => ({
        id: r.id,
        idempotencyKey: r.idempotency_key,
        title: r.title,
        description: r.description,
        requestedBy: r.requested_by,
        priority: r.priority,
        autonomySnapshot: r.autonomy_snapshot,
        status: r.status,
        specSha256: r.spec_sha256,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));

    const tasks = this.db
      .prepare('SELECT * FROM tasks ORDER BY created_at ASC')
      .all()
      .map((r) => ({
        id: r.id,
        objectiveId: r.objective_id,
        idempotencyKey: r.idempotency_key,
        title: r.title,
        description: r.description,
        department: r.department,
        assignedAgentId: r.assigned_agent_id,
        createdByAgentId: r.created_by_agent_id,
        status: r.status,
        riskCategory: r.risk_category,
        tokenBudget: r.token_budget,
        tokensUsed: r.tokens_used,
        artifact: r.artifact,
        artifactSha256: r.artifact_sha256,
        verificationReceipt: r.verification_receipt_json
          ? JSON.parse(r.verification_receipt_json)
          : null,
        approvalTicketId: r.approval_ticket_id,
        errorMessage: r.error_message,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));

    const messages = this.db
      .prepare('SELECT * FROM messages ORDER BY created_at ASC')
      .all()
      .map((r) => ({
        id: r.id,
        correlationId: r.correlation_id,
        fromAgentId: r.from_agent_id,
        toAgentId: r.to_agent_id,
        intent: r.intent,
        payload: r.payload,
        hopCount: r.hop_count,
        maxHops: r.max_hops,
        tokenCost: r.token_cost,
        status: r.status,
        createdAt: r.created_at,
      }));

    const meetings = this.db
      .prepare('SELECT * FROM meetings ORDER BY created_at DESC')
      .all()
      .map((r) => ({
        id: r.id,
        type: r.type,
        title: r.title,
        snapshot: JSON.parse(r.snapshot_json),
        briefs: JSON.parse(r.briefs_json),
        ceoMinutes: r.ceo_minutes,
        decisions: JSON.parse(r.decisions_json),
        createdTaskIds: JSON.parse(r.created_task_ids_json),
        totalTokensUsed: r.total_tokens_used,
        createdAt: r.created_at,
      }));

    const approvals = this.db
      .prepare('SELECT * FROM approvals ORDER BY created_at DESC')
      .all()
      .map((r) => ({
        id: r.id,
        taskId: r.task_id,
        objectiveId: r.objective_id,
        requestedByAgentId: r.requested_by_agent_id,
        riskCategory: r.risk_category,
        agentSummary: r.agent_summary,
        rawActionPreview: r.raw_action_preview,
        rawPreviewSha256: r.raw_preview_sha256,
        targetResource: r.target_resource,
        status: r.status,
        decidedBy: r.decided_by,
        decisionNote: r.decision_note,
        createdAt: r.created_at,
        decidedAt: r.decided_at,
      }));

    const memoryEntries = this.db
      .prepare('SELECT * FROM memory_entries ORDER BY created_at DESC')
      .all()
      .map((r) => ({
        id: r.id,
        namespace: r.namespace,
        authorAgentId: r.author_agent_id,
        title: r.title,
        content: r.content,
        trustLevel: r.trust_level,
        tags: JSON.parse(r.tags_json),
        expiresAt: r.expires_at,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));

    const quotaRecords = this.db
      .prepare('SELECT * FROM quota_ledger ORDER BY id ASC')
      .all()
      .map((r) => ({
        id: r.id,
        providerId: r.provider_id,
        dateKey: r.date_key,
        requestsUsed: r.requests_used,
        dailyRequestLimit: r.daily_request_limit,
        tokensUsed: r.tokens_used,
        promptTokens: r.prompt_tokens ?? 0,
        completionTokens: r.completion_tokens ?? 0,
        dailyTokenLimit: r.daily_token_limit,
        departmentTokens: JSON.parse(r.department_tokens_json),
        lastLatencyMs: r.last_latency_ms ?? null,
        lastHttpStatus: r.last_http_status ?? null,
        lastError: r.last_error,
        rateLimitedUntil: r.rate_limited_until,
        updatedAt: r.updated_at,
      }));

    const crmLeads = this.db
      .prepare('SELECT * FROM crm_leads ORDER BY updated_at DESC')
      .all()
      .map((r) => ({
        leadId: r.lead_id,
        companyName: r.company_name,
        contactName: r.contact_name,
        stage: r.stage,
        score: r.score,
        notes: r.notes,
        draftOutreach: r.draft_outreach,
        approvalId: r.approval_id,
        consentGranted: Boolean(r.consent_granted),
        optedOut: Boolean(r.opted_out),
        primaryChannel: r.primary_channel ?? null,
        whatsappE164: r.whatsapp_e164 ?? null,
        socialHandle: r.social_handle ?? null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));

    const invoices = this.db
      .prepare('SELECT * FROM invoices ORDER BY created_at DESC')
      .all()
      .map((r) => ({
        invoiceId: r.invoice_id,
        leadId: r.lead_id,
        clientName: r.client_name,
        amountInr: r.amount_inr,
        currency: r.currency,
        lineItems: JSON.parse(r.line_items_json),
        status: r.status,
        dueDate: r.due_date,
        createdAt: r.created_at,
      }));

    const contentCalendar = this.db
      .prepare('SELECT * FROM content_calendar ORDER BY created_at DESC')
      .all()
      .map((r) => ({
        itemId: r.item_id,
        campaign: r.campaign,
        channel: r.channel,
        title: r.title,
        seoKeywords: r.seo_keywords,
        draftBody: r.draft_body,
        status: r.status,
        approvalId: r.approval_id,
        scheduledFor: r.scheduled_for,
        createdAt: r.created_at,
      }));

    const scheduledJobs = this.db
      .prepare('SELECT * FROM scheduled_jobs ORDER BY min_autonomy_level ASC, job_id ASC')
      .all()
      .map((r) => ({
        jobId: r.job_id,
        name: r.name,
        cadence: r.cadence,
        jobType: r.job_type,
        minAutonomyLevel: r.min_autonomy_level,
        enabled: Boolean(r.enabled),
        lastRunAt: r.last_run_at,
        lastStatus: r.last_status,
        nextRunAt: r.next_run_at,
      }));

    const policyRules = this.db
      .prepare('SELECT * FROM policy_rules ORDER BY min_autonomy_level ASC, action_category ASC')
      .all()
      .map((r) => ({
        ruleId: r.rule_id,
        actionCategory: r.action_category,
        minAutonomyLevel: r.min_autonomy_level,
        autoApprove: Boolean(r.auto_approve),
        allowedScope: JSON.parse(r.allowed_scope_json),
        maxPerDay: r.max_per_day,
        financialLimitInr: r.financial_limit_inr,
        requiresVerification: Boolean(r.requires_verification),
        rollbackStrategy: r.rollback_strategy,
        escalationCondition: r.escalation_condition,
        lockedByOwner: Boolean(r.locked_by_owner),
        updatedAt: r.updated_at,
      }));

    const integrations = this.db
      .prepare('SELECT * FROM integrations ORDER BY category ASC, integration_id ASC')
      .all()
      .map((r) => ({
        integrationId: r.integration_id,
        name: r.name,
        category: r.category,
        authType: r.auth_type,
        requiredEnv: JSON.parse(r.required_env_json),
        status: r.status,
        lastTestedAt: r.last_tested_at,
        lastError: r.last_error,
        quotaSummary: JSON.parse(r.quota_summary_json),
        updatedAt: r.updated_at,
      }));

    const deadLetterQueue = this.db
      .prepare('SELECT * FROM dead_letter_queue ORDER BY created_at DESC')
      .all()
      .map((r) => ({
        dlqId: r.dlq_id,
        taskId: r.task_id,
        agentId: r.agent_id,
        toolId: r.tool_id,
        errorMessage: r.error_message,
        attempts: r.attempts,
        payload: JSON.parse(r.payload_json),
        status: r.status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));

    const toolExecutions = this.db
      .prepare('SELECT * FROM tool_executions ORDER BY created_at DESC')
      .all()
      .map((r) => ({
        execId: r.exec_id,
        toolId: r.tool_id,
        agentId: r.agent_id,
        taskId: r.task_id,
        actionCategory: r.action_category ?? null,
        policyVerdict: r.policy_verdict,
        status: r.status,
        latencyMs: r.latency_ms,
        attempts: r.attempts,
        errorMessage: r.error_message,
        createdAt: r.created_at,
      }));

    const systemHeartbeats = this.db
      .prepare('SELECT * FROM system_heartbeats ORDER BY created_at DESC LIMIT 100')
      .all()
      .map((r) => ({
        heartbeatId: r.heartbeat_id,
        status: r.status,
        activeAgents: r.active_agents,
        stalledTasksRecovered: r.stalled_tasks_recovered,
        dlqEscalated: r.dlq_escalated,
        auditChainValid: Boolean(r.audit_chain_valid),
        activeProvider: r.active_provider,
        details: r.details,
        createdAt: r.created_at,
      }));

    const sampleProjects = this.db
      .prepare('SELECT * FROM sample_projects ORDER BY created_at DESC')
      .all()
      .map((r) => ({
        sampleId: r.sample_id,
        title: r.title,
        niche: r.niche,
        summary: r.summary,
        demoUrl: r.demo_url,
        outcomesText: r.outcomes_text,
        createdAt: r.created_at,
      }));

    const agencyDeals = this.db
      .prepare('SELECT * FROM agency_deals ORDER BY updated_at DESC')
      .all()
      .map((r) => {
        let parsedBrief = undefined;
        try {
          const obj = JSON.parse(r.client_brief_json || '{}');
          if (obj && typeof obj === 'object' && Object.keys(obj).length > 0) {
            parsedBrief = obj;
          }
        } catch {
          parsedBrief = undefined;
        }
        let parsedRevisionNotes = [];
        try {
          const arr = JSON.parse(r.revision_notes_json || '[]');
          if (Array.isArray(arr)) parsedRevisionNotes = arr;
        } catch {
          parsedRevisionNotes = [];
        }
        let parsedAudit = null;
        try {
          const obj = JSON.parse(r.audit_json || '{}');
          if (obj && typeof obj === 'object' && Object.keys(obj).length > 0) {
            parsedAudit = obj;
          }
        } catch {
          parsedAudit = null;
        }
        return {
          dealId: r.deal_id,
          leadId: r.lead_id,
          clientName: r.client_name,
          contactName: r.contact_name,
          contactEmail: r.contact_email,
          niche: r.niche,
          status: r.status,
          optedOut: Boolean(r.opted_out),
          requirementsText: r.requirements_text,
          outreachSubject: r.outreach_subject,
          outreachBody: r.outreach_body,
          followupCount: r.followup_count,
          maxFollowups: r.max_followups,
          nextFollowupAt: r.next_followup_at,
          attachedSampleId: r.attached_sample_id,
          deliverablePreview: r.deliverable_preview,
          deliverableSha256: r.deliverable_sha256,
          invoiceId: r.invoice_id,
          amountInr: r.amount_inr,
          paymentConfirmedAt: r.payment_confirmed_at,
          deliveredAt: r.delivered_at,
          onboardingStatus: r.onboarding_status || 'NONE',
          clientBrief: parsedBrief,
          revisionCount: Number(r.revision_count ?? 0),
          revisionNotes: parsedRevisionNotes,
          leadScore: Number(r.lead_score ?? 0),
          auditJson: parsedAudit,
          lastContactedAt: r.last_contacted_at ?? null,
          snoozeUntil: r.snooze_until ?? null,
          objectionType: r.objection_type ?? null,
          objectionDraft: r.objection_draft ?? null,
          gmailThreadId: r.gmail_thread_id ?? null,
          primaryChannel: r.primary_channel ?? null,
          whatsappE164: r.whatsapp_e164 ?? null,
          socialHandle: r.social_handle ?? null,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        };
      });

    const dealEvents = this.db
      .prepare('SELECT * FROM deal_events ORDER BY created_at ASC')
      .all()
      .map((r) => {
        let payload = {};
        try {
          payload = JSON.parse(r.payload_json || '{}');
        } catch {
          payload = {};
        }
        return {
          id: r.id,
          dealId: r.deal_id,
          agentId: r.agent_id,
          eventType: r.event_type,
          payload,
          createdAt: r.created_at,
        };
      });

    const companyBrain = this.db
      .prepare('SELECT * FROM company_brain ORDER BY category ASC, updated_at DESC')
      .all()
      .map((r) => ({
        id: r.id,
        category: r.category,
        title: r.title,
        content: r.content,
        updatedAt: r.updated_at,
      }));

    const auditLog = this.db
      .prepare('SELECT * FROM audit_log ORDER BY seq ASC')
      .all()
      .map((r) => ({
        seq: r.seq,
        id: r.id,
        timestamp: r.timestamp,
        actorId: r.actor_id,
        eventType: r.event_type,
        targetId: r.target_id,
        outcome: r.outcome,
        details: r.details,
        prevHash: r.prev_hash,
        entryHash: r.entry_hash,
      }));

    return {
      company,
      agents,
      promptVersions,
      mcpTools,
      objectives,
      tasks,
      messages,
      meetings,
      approvals,
      memoryEntries,
      quotaRecords,
      crmLeads,
      invoices,
      contentCalendar,
      scheduledJobs,
      policyRules,
      integrations,
      deadLetterQueue,
      toolExecutions,
      systemHeartbeats,
      sampleProjects,
      agencyDeals,
      dealEvents,
      companyBrain,
      sopUpgradeProposals,
      auditLog,
    };
  }

  getState() {
    if (!this._cache) {
      throw new Error('SqliteStorageAdapter not initialized. Call init() first.');
    }
    return this._cache;
  }

  /**
   * Re-reads all tables from SQLite on disk into `_cache` so long-running processes
   * (e.g., `run-agency`, Telegram polling) immediately see deals/changes written by
   * another CLI invocation sharing the same SQLite database.
   */
  reloadFromDisk() {
    if (!this.db) {
      return this.getState();
    }
    this._cache = this._loadAllFromDb();
    return this._cache;
  }

  async saveState(next) {
    this._cache = next;
    await this.saveCompany(next.company);
    for (const a of next.agents) await this.upsertAgent(a);
    for (const pv of next.promptVersions) await this.addPromptVersion(pv);
    for (const t of next.mcpTools) await this.upsertMcpTool(t);
    for (const o of next.objectives) await this.upsertObjective(o);
    for (const tk of next.tasks) await this.upsertTask(tk);
    for (const m of next.messages) await this.appendMessage(m);
    for (const mt of next.meetings) await this.appendMeeting(mt);
    for (const ap of next.approvals) await this.upsertApproval(ap);
    for (const mem of next.memoryEntries) await this.upsertMemory(mem);
    for (const q of next.quotaRecords) await this.upsertQuota(q);
    for (const lead of next.crmLeads || []) await this.upsertCrmLead(lead);
    for (const inv of next.invoices || []) await this.upsertInvoice(inv);
    for (const item of next.contentCalendar || []) await this.upsertContentItem(item);
    for (const job of next.scheduledJobs || []) await this.upsertScheduledJob(job);
    for (const rule of next.policyRules || []) await this.upsertPolicyRule(rule);
    for (const integration of next.integrations || []) await this.upsertIntegration(integration);
    for (const dlq of next.deadLetterQueue || []) await this.upsertDlqItem(dlq);
    for (const exec of next.toolExecutions || []) await this.appendToolExecution(exec);
    for (const hb of next.systemHeartbeats || []) await this.appendHeartbeat(hb);
    for (const sp of next.sampleProjects || []) await this.upsertSampleProject(sp);
    for (const deal of next.agencyDeals || []) await this.upsertAgencyDeal(deal);
    for (const ev of next.dealEvents || []) await this.appendDealEvent(ev);
    for (const brain of next.companyBrain || []) await this.upsertCompanyBrainEntry(brain);
    for (const proposal of next.sopUpgradeProposals || []) {
      await this.upsertSopUpgradeProposal(proposal);
    }
    for (const aud of next.auditLog) await this.appendAudit(aud);
    this._cache = this._loadAllFromDb();
  }

  async saveCompany(company) {
    this.db
      .prepare(
        `INSERT INTO company_state (
          id, company_name, autonomy_level, emergency_stopped, emergency_reason,
          degraded_offline_mode, active_provider, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          company_name = excluded.company_name,
          autonomy_level = excluded.autonomy_level,
          emergency_stopped = excluded.emergency_stopped,
          emergency_reason = excluded.emergency_reason,
          degraded_offline_mode = excluded.degraded_offline_mode,
          active_provider = excluded.active_provider,
          updated_at = excluded.updated_at`,
      )
      .run(
        company.id,
        company.companyName,
        company.autonomyLevel,
        company.emergencyStopped ? 1 : 0,
        company.emergencyReason,
        company.degradedOfflineMode ? 1 : 0,
        company.activeProvider,
        company.createdAt,
        company.updatedAt,
      );
    if (this._cache) this._cache.company = company;
  }

  async upsertAgent(agent) {
    this.db
      .prepare(
        `INSERT INTO agents (
          id, name, title, department, department_label, manager_id, tier, status,
          active_prompt_version, manifest_json, agent_card_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          title = excluded.title,
          department = excluded.department,
          department_label = excluded.department_label,
          manager_id = excluded.manager_id,
          tier = excluded.tier,
          status = excluded.status,
          active_prompt_version = excluded.active_prompt_version,
          manifest_json = excluded.manifest_json,
          agent_card_json = excluded.agent_card_json,
          updated_at = excluded.updated_at`,
      )
      .run(
        agent.id,
        agent.name,
        agent.title,
        agent.department,
        agent.departmentLabel,
        agent.managerId,
        agent.tier,
        agent.status,
        agent.activePromptVersion,
        JSON.stringify(agent.manifest),
        JSON.stringify(agent.agentCard),
        agent.createdAt,
        agent.updatedAt,
      );
    if (this._cache) {
      const idx = this._cache.agents.findIndex((a) => a.id === agent.id);
      if (idx >= 0) this._cache.agents[idx] = agent;
      else this._cache.agents.push(agent);
    }
  }

  async addPromptVersion(pv) {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO agent_prompt_versions (
          id, agent_id, version, label, system_prompt, authored_by, created_at, prompt_sha256
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        pv.id,
        pv.agentId,
        pv.version,
        pv.label,
        pv.systemPrompt,
        pv.authoredBy,
        pv.createdAt,
        pv.promptSha256,
      );
    if (this._cache && !this._cache.promptVersions.some((p) => p.id === pv.id)) {
      this._cache.promptVersions.push(pv);
    }
  }

  async upsertMcpTool(tool) {
    this.db
      .prepare(
        `INSERT INTO mcp_tools (
          name, description, risk_category, parameters_schema_json, schema_sha256, enabled, registered_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(name) DO UPDATE SET
          description = excluded.description,
          risk_category = excluded.risk_category,
          parameters_schema_json = excluded.parameters_schema_json,
          schema_sha256 = excluded.schema_sha256,
          enabled = excluded.enabled`,
      )
      .run(
        tool.name,
        tool.description,
        tool.riskCategory,
        JSON.stringify(tool.parametersSchema),
        tool.schemaSha256,
        tool.enabled ? 1 : 0,
        tool.registeredAt,
      );
    if (this._cache) {
      const idx = this._cache.mcpTools.findIndex((t) => t.name === tool.name);
      if (idx >= 0) this._cache.mcpTools[idx] = tool;
      else this._cache.mcpTools.push(tool);
    }
  }

  async upsertObjective(obj) {
    this.db
      .prepare(
        `INSERT INTO objectives (
          id, idempotency_key, title, description, requested_by, priority,
          autonomy_snapshot, status, spec_sha256, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          updated_at = excluded.updated_at`,
      )
      .run(
        obj.id,
        obj.idempotencyKey,
        obj.title,
        obj.description,
        obj.requestedBy,
        obj.priority,
        obj.autonomySnapshot,
        obj.status,
        obj.specSha256,
        obj.createdAt,
        obj.updatedAt,
      );
    if (this._cache) {
      const idx = this._cache.objectives.findIndex((o) => o.id === obj.id);
      if (idx >= 0) this._cache.objectives[idx] = obj;
      else this._cache.objectives.unshift(obj);
    }
  }

  async upsertTask(task) {
    this.db
      .prepare(
        `INSERT INTO tasks (
          id, objective_id, idempotency_key, title, description, department,
          assigned_agent_id, created_by_agent_id, status, risk_category,
          token_budget, tokens_used, artifact, artifact_sha256,
          verification_receipt_json, approval_ticket_id, error_message,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          tokens_used = excluded.tokens_used,
          artifact = excluded.artifact,
          artifact_sha256 = excluded.artifact_sha256,
          verification_receipt_json = excluded.verification_receipt_json,
          approval_ticket_id = excluded.approval_ticket_id,
          error_message = excluded.error_message,
          updated_at = excluded.updated_at`,
      )
      .run(
        task.id,
        task.objectiveId,
        task.idempotencyKey,
        task.title,
        task.description,
        task.department,
        task.assignedAgentId,
        task.createdByAgentId,
        task.status,
        task.riskCategory,
        task.tokenBudget,
        task.tokensUsed,
        task.artifact,
        task.artifactSha256,
        task.verificationReceipt ? JSON.stringify(task.verificationReceipt) : null,
        task.approvalTicketId,
        task.errorMessage,
        task.createdAt,
        task.updatedAt,
      );
    if (this._cache) {
      const idx = this._cache.tasks.findIndex((t) => t.id === task.id);
      if (idx >= 0) this._cache.tasks[idx] = task;
      else this._cache.tasks.push(task);
    }
  }

  async appendMessage(msg) {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO messages (
          id, correlation_id, from_agent_id, to_agent_id, intent, payload,
          hop_count, max_hops, token_cost, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        msg.id,
        msg.correlationId,
        msg.fromAgentId,
        msg.toAgentId,
        msg.intent,
        msg.payload,
        msg.hopCount,
        msg.maxHops,
        msg.tokenCost,
        msg.status,
        msg.createdAt,
      );
    if (this._cache && !this._cache.messages.some((m) => m.id === msg.id)) {
      this._cache.messages.push(msg);
    }
  }

  async appendMeeting(meeting) {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO meetings (
          id, type, title, snapshot_json, briefs_json, ceo_minutes,
          decisions_json, created_task_ids_json, total_tokens_used, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        meeting.id,
        meeting.type,
        meeting.title,
        JSON.stringify(meeting.snapshot),
        JSON.stringify(meeting.briefs),
        meeting.ceoMinutes,
        JSON.stringify(meeting.decisions),
        JSON.stringify(meeting.createdTaskIds),
        meeting.totalTokensUsed,
        meeting.createdAt,
      );
    if (this._cache && !this._cache.meetings.some((m) => m.id === meeting.id)) {
      this._cache.meetings.unshift(meeting);
    }
  }

  async upsertApproval(ticket) {
    this.db
      .prepare(
        `INSERT INTO approvals (
          id, task_id, objective_id, requested_by_agent_id, risk_category,
          agent_summary, raw_action_preview, raw_preview_sha256, target_resource,
          status, decided_by, decision_note, created_at, decided_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          decided_by = excluded.decided_by,
          decision_note = excluded.decision_note,
          decided_at = excluded.decided_at`,
      )
      .run(
        ticket.id,
        ticket.taskId,
        ticket.objectiveId,
        ticket.requestedByAgentId,
        ticket.riskCategory,
        ticket.agentSummary,
        ticket.rawActionPreview,
        ticket.rawPreviewSha256,
        ticket.targetResource,
        ticket.status,
        ticket.decidedBy,
        ticket.decisionNote,
        ticket.createdAt,
        ticket.decidedAt,
      );
    if (this._cache) {
      const idx = this._cache.approvals.findIndex((a) => a.id === ticket.id);
      if (idx >= 0) this._cache.approvals[idx] = ticket;
      else this._cache.approvals.unshift(ticket);
    }
  }

  async upsertMemory(entry) {
    this.db
      .prepare(
        `INSERT INTO memory_entries (
          id, namespace, author_agent_id, title, content, trust_level,
          tags_json, expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          content = excluded.content,
          trust_level = excluded.trust_level,
          tags_json = excluded.tags_json,
          expires_at = excluded.expires_at,
          updated_at = excluded.updated_at`,
      )
      .run(
        entry.id,
        entry.namespace,
        entry.authorAgentId,
        entry.title,
        entry.content,
        entry.trustLevel,
        JSON.stringify(entry.tags),
        entry.expiresAt,
        entry.createdAt,
        entry.updatedAt,
      );
    if (this._cache) {
      const idx = this._cache.memoryEntries.findIndex((m) => m.id === entry.id);
      if (idx >= 0) this._cache.memoryEntries[idx] = entry;
      else this._cache.memoryEntries.unshift(entry);
    }
  }

  deleteMemory(id) {
    this.db.prepare('DELETE FROM memory_entries WHERE id = ?').run(id);
    if (this._cache) {
      this._cache.memoryEntries = this._cache.memoryEntries.filter(
        (m) => m.id !== id,
      );
    }
  }

  searchMemory(query) {
    const clean = query.trim().replace(/["'*]/g, '');
    if (!clean) return [...this.getState().memoryEntries];
    const rows = this.db
      .prepare(
        `SELECT m.* FROM memory_fts f
         JOIN memory_entries m ON m.id = f.entry_id
         WHERE memory_fts MATCH ?
         ORDER BY bm25(memory_fts) ASC`,
      )
      .all(clean);
    return rows.map((r) => ({
      id: r.id,
      namespace: r.namespace,
      authorAgentId: r.author_agent_id,
      title: r.title,
      content: r.content,
      trustLevel: r.trust_level,
      tags: JSON.parse(r.tags_json),
      expiresAt: r.expires_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  async upsertQuota(quota) {
    this.db
      .prepare(
        `INSERT INTO quota_ledger (
          id, provider_id, date_key, requests_used, daily_request_limit,
          tokens_used, prompt_tokens, completion_tokens, daily_token_limit,
          department_tokens_json, last_latency_ms, last_http_status,
          last_error, rate_limited_until, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          requests_used = excluded.requests_used,
          tokens_used = excluded.tokens_used,
          prompt_tokens = excluded.prompt_tokens,
          completion_tokens = excluded.completion_tokens,
          department_tokens_json = excluded.department_tokens_json,
          last_latency_ms = excluded.last_latency_ms,
          last_http_status = excluded.last_http_status,
          last_error = excluded.last_error,
          rate_limited_until = excluded.rate_limited_until,
          updated_at = excluded.updated_at`,
      )
      .run(
        quota.id,
        quota.providerId,
        quota.dateKey,
        quota.requestsUsed,
        quota.dailyRequestLimit,
        quota.tokensUsed,
        quota.promptTokens ?? 0,
        quota.completionTokens ?? 0,
        quota.dailyTokenLimit,
        JSON.stringify(quota.departmentTokens),
        quota.lastLatencyMs ?? null,
        quota.lastHttpStatus ?? null,
        quota.lastError,
        quota.rateLimitedUntil,
        quota.updatedAt,
      );
    if (this._cache) {
      const idx = this._cache.quotaRecords.findIndex((q) => q.id === quota.id);
      if (idx >= 0) this._cache.quotaRecords[idx] = quota;
      else this._cache.quotaRecords.push(quota);
    }
  }

  async upsertCrmLead(lead) {
    this.db
      .prepare(
        `INSERT INTO crm_leads (
          lead_id, company_name, contact_name, stage, score, notes,
          draft_outreach, approval_id, consent_granted, opted_out,
          primary_channel, whatsapp_e164, social_handle, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(lead_id) DO UPDATE SET
          company_name = excluded.company_name,
          contact_name = excluded.contact_name,
          stage = excluded.stage,
          score = excluded.score,
          notes = excluded.notes,
          draft_outreach = excluded.draft_outreach,
          approval_id = excluded.approval_id,
          consent_granted = excluded.consent_granted,
          opted_out = excluded.opted_out,
          primary_channel = excluded.primary_channel,
          whatsapp_e164 = excluded.whatsapp_e164,
          social_handle = excluded.social_handle,
          updated_at = excluded.updated_at`,
      )
      .run(
        lead.leadId,
        lead.companyName,
        lead.contactName,
        lead.stage,
        lead.score,
        lead.notes,
        lead.draftOutreach,
        lead.approvalId,
        lead.consentGranted ? 1 : 0,
        lead.optedOut ? 1 : 0,
        lead.primaryChannel ?? null,
        lead.whatsappE164 ?? null,
        lead.socialHandle ?? null,
        lead.createdAt,
        lead.updatedAt,
      );
    if (this._cache) {
      const normalized = {
        ...lead,
        consentGranted: Boolean(lead.consentGranted),
        optedOut: Boolean(lead.optedOut),
        primaryChannel: lead.primaryChannel ?? null,
        whatsappE164: lead.whatsappE164 ?? null,
        socialHandle: lead.socialHandle ?? null,
      };
      const idx = this._cache.crmLeads.findIndex((l) => l.leadId === lead.leadId);
      if (idx >= 0) this._cache.crmLeads[idx] = normalized;
      else this._cache.crmLeads.unshift(normalized);
    }
  }

  async upsertInvoice(invoice) {
    this.db
      .prepare(
        `INSERT INTO invoices (
          invoice_id, lead_id, client_name, amount_inr, currency,
          line_items_json, status, due_date, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(invoice_id) DO UPDATE SET
          lead_id = excluded.lead_id,
          client_name = excluded.client_name,
          amount_inr = excluded.amount_inr,
          currency = excluded.currency,
          line_items_json = excluded.line_items_json,
          status = excluded.status,
          due_date = excluded.due_date`,
      )
      .run(
        invoice.invoiceId,
        invoice.leadId ?? null,
        invoice.clientName,
        Math.round(Number(invoice.amountInr) || 0),
        invoice.currency || 'INR',
        JSON.stringify(invoice.lineItems || []),
        invoice.status || 'DRAFT',
        invoice.dueDate,
        invoice.createdAt,
      );
    if (this._cache) {
      const idx = this._cache.invoices.findIndex(
        (inv) => inv.invoiceId === invoice.invoiceId,
      );
      if (idx >= 0) this._cache.invoices[idx] = invoice;
      else this._cache.invoices.unshift(invoice);
    }
  }

  async upsertContentItem(item) {
    this.db
      .prepare(
        `INSERT INTO content_calendar (
          item_id, campaign, channel, title, seo_keywords, draft_body,
          status, approval_id, scheduled_for, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(item_id) DO UPDATE SET
          campaign = excluded.campaign,
          channel = excluded.channel,
          title = excluded.title,
          seo_keywords = excluded.seo_keywords,
          draft_body = excluded.draft_body,
          status = excluded.status,
          approval_id = excluded.approval_id,
          scheduled_for = excluded.scheduled_for`,
      )
      .run(
        item.itemId,
        item.campaign,
        item.channel,
        item.title,
        item.seoKeywords,
        item.draftBody,
        item.status,
        item.approvalId,
        item.scheduledFor,
        item.createdAt,
      );
    if (this._cache) {
      const idx = this._cache.contentCalendar.findIndex(
        (c) => c.itemId === item.itemId,
      );
      if (idx >= 0) this._cache.contentCalendar[idx] = item;
      else this._cache.contentCalendar.unshift(item);
    }
  }

  async upsertScheduledJob(job) {
    this.db
      .prepare(
        `INSERT INTO scheduled_jobs (
          job_id, name, cadence, job_type, min_autonomy_level,
          enabled, last_run_at, last_status, next_run_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(job_id) DO UPDATE SET
          name = excluded.name,
          cadence = excluded.cadence,
          min_autonomy_level = excluded.min_autonomy_level,
          enabled = excluded.enabled,
          last_run_at = excluded.last_run_at,
          last_status = excluded.last_status,
          next_run_at = excluded.next_run_at`,
      )
      .run(
        job.jobId,
        job.name,
        job.cadence,
        job.jobType,
        job.minAutonomyLevel,
        job.enabled ? 1 : 0,
        job.lastRunAt,
        job.lastStatus,
        job.nextRunAt,
      );
    if (this._cache) {
      const idx = this._cache.scheduledJobs.findIndex((j) => j.jobId === job.jobId);
      if (idx >= 0) this._cache.scheduledJobs[idx] = job;
      else this._cache.scheduledJobs.push(job);
    }
  }

  async upsertPolicyRule(rule) {
    this.db
      .prepare(
        `INSERT INTO policy_rules (
          rule_id, action_category, min_autonomy_level, auto_approve,
          allowed_scope_json, max_per_day, financial_limit_inr,
          requires_verification, rollback_strategy, escalation_condition,
          locked_by_owner, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(action_category) DO UPDATE SET
          min_autonomy_level = excluded.min_autonomy_level,
          auto_approve = excluded.auto_approve,
          allowed_scope_json = excluded.allowed_scope_json,
          max_per_day = excluded.max_per_day,
          financial_limit_inr = excluded.financial_limit_inr,
          requires_verification = excluded.requires_verification,
          rollback_strategy = excluded.rollback_strategy,
          escalation_condition = excluded.escalation_condition,
          locked_by_owner = excluded.locked_by_owner,
          updated_at = excluded.updated_at`,
      )
      .run(
        rule.ruleId,
        rule.actionCategory,
        rule.minAutonomyLevel,
        rule.autoApprove ? 1 : 0,
        JSON.stringify(rule.allowedScope),
        rule.maxPerDay,
        rule.financialLimitInr,
        rule.requiresVerification ? 1 : 0,
        rule.rollbackStrategy,
        rule.escalationCondition,
        rule.lockedByOwner ? 1 : 0,
        rule.updatedAt,
      );
    if (this._cache) {
      const idx = this._cache.policyRules.findIndex(
        (r) => r.actionCategory === rule.actionCategory,
      );
      if (idx >= 0) this._cache.policyRules[idx] = rule;
      else this._cache.policyRules.push(rule);
    }
  }

  async upsertIntegration(integration) {
    this.db
      .prepare(
        `INSERT INTO integrations (
          integration_id, name, category, auth_type, required_env_json,
          status, last_tested_at, last_error, quota_summary_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(integration_id) DO UPDATE SET
          name = excluded.name,
          category = excluded.category,
          auth_type = excluded.auth_type,
          required_env_json = excluded.required_env_json,
          status = excluded.status,
          last_tested_at = excluded.last_tested_at,
          last_error = excluded.last_error,
          quota_summary_json = excluded.quota_summary_json,
          updated_at = excluded.updated_at`,
      )
      .run(
        integration.integrationId,
        integration.name,
        integration.category,
        integration.authType,
        JSON.stringify(integration.requiredEnv),
        integration.status,
        integration.lastTestedAt,
        integration.lastError,
        JSON.stringify(integration.quotaSummary || {}),
        integration.updatedAt,
      );
    if (this._cache) {
      const idx = this._cache.integrations.findIndex(
        (i) => i.integrationId === integration.integrationId,
      );
      if (idx >= 0) this._cache.integrations[idx] = integration;
      else this._cache.integrations.push(integration);
    }
  }

  async upsertDlqItem(item) {
    this.db
      .prepare(
        `INSERT INTO dead_letter_queue (
          dlq_id, task_id, agent_id, tool_id, error_message,
          attempts, payload_json, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(dlq_id) DO UPDATE SET
          error_message = excluded.error_message,
          attempts = excluded.attempts,
          payload_json = excluded.payload_json,
          status = excluded.status,
          updated_at = excluded.updated_at`,
      )
      .run(
        item.dlqId,
        item.taskId ?? null,
        item.agentId,
        item.toolId,
        item.errorMessage,
        item.attempts,
        JSON.stringify(item.payload || {}),
        item.status,
        item.createdAt,
        item.updatedAt,
      );
    if (this._cache) {
      const idx = this._cache.deadLetterQueue.findIndex(
        (d) => d.dlqId === item.dlqId,
      );
      if (idx >= 0) this._cache.deadLetterQueue[idx] = item;
      else this._cache.deadLetterQueue.unshift(item);
    }
  }

  async appendToolExecution(exec) {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO tool_executions (
          exec_id, tool_id, agent_id, task_id, action_category,
          policy_verdict, status, latency_ms, attempts, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        exec.execId,
        exec.toolId,
        exec.agentId,
        exec.taskId ?? null,
        exec.actionCategory ?? null,
        exec.policyVerdict,
        exec.status,
        exec.latencyMs,
        exec.attempts,
        exec.errorMessage ?? null,
        exec.createdAt,
      );
    if (
      this._cache &&
      !this._cache.toolExecutions.some((e) => e.execId === exec.execId)
    ) {
      this._cache.toolExecutions.unshift(exec);
    }
  }

  async appendHeartbeat(hb) {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO system_heartbeats (
          heartbeat_id, status, active_agents, stalled_tasks_recovered,
          dlq_escalated, audit_chain_valid, active_provider, details, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        hb.heartbeatId,
        hb.status,
        hb.activeAgents,
        hb.stalledTasksRecovered,
        hb.dlqEscalated,
        hb.auditChainValid ? 1 : 0,
        hb.activeProvider,
        hb.details,
        hb.createdAt,
      );
    if (
      this._cache &&
      !this._cache.systemHeartbeats.some((h) => h.heartbeatId === hb.heartbeatId)
    ) {
      this._cache.systemHeartbeats.unshift(hb);
    }
  }

  async appendAudit(entry) {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO audit_log (
          seq, id, timestamp, actor_id, event_type, target_id,
          outcome, details, prev_hash, entry_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.seq,
        entry.id,
        entry.timestamp,
        entry.actorId,
        entry.eventType,
        entry.targetId,
        entry.outcome,
        entry.details,
        entry.prevHash,
        entry.entryHash,
      );
    if (this._cache && !this._cache.auditLog.some((a) => a.seq === entry.seq)) {
      this._cache.auditLog.push(entry);
    }
  }

  async upsertSampleProject(sample) {
    this.db
      .prepare(
        `INSERT INTO sample_projects (
          sample_id, title, niche, summary, demo_url, outcomes_text, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(sample_id) DO UPDATE SET
          title = excluded.title,
          niche = excluded.niche,
          summary = excluded.summary,
          demo_url = excluded.demo_url,
          outcomes_text = excluded.outcomes_text`,
      )
      .run(
        sample.sampleId,
        sample.title,
        sample.niche,
        sample.summary,
        sample.demoUrl,
        sample.outcomesText,
        sample.createdAt,
      );
    if (this._cache) {
      const idx = this._cache.sampleProjects.findIndex(
        (p) => p.sampleId === sample.sampleId,
      );
      if (idx >= 0) this._cache.sampleProjects[idx] = sample;
      else this._cache.sampleProjects.unshift(sample);
    }
  }

  async upsertAgencyDeal(deal) {
    this.db
      .prepare(
        `INSERT INTO agency_deals (
          deal_id, lead_id, client_name, contact_name, contact_email, niche,
          status, opted_out, requirements_text, outreach_subject, outreach_body,
          followup_count, max_followups, next_followup_at, attached_sample_id,
          deliverable_preview, deliverable_sha256, invoice_id, amount_inr,
          payment_confirmed_at, delivered_at,
          onboarding_status, client_brief_json, revision_count, revision_notes_json,
          lead_score, audit_json, last_contacted_at, snooze_until,
          objection_type, objection_draft, gmail_thread_id,
          primary_channel, whatsapp_e164, social_handle,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(deal_id) DO UPDATE SET
          lead_id = excluded.lead_id,
          client_name = excluded.client_name,
          contact_name = excluded.contact_name,
          contact_email = excluded.contact_email,
          niche = excluded.niche,
          status = excluded.status,
          opted_out = excluded.opted_out,
          requirements_text = excluded.requirements_text,
          outreach_subject = excluded.outreach_subject,
          outreach_body = excluded.outreach_body,
          followup_count = excluded.followup_count,
          max_followups = excluded.max_followups,
          next_followup_at = excluded.next_followup_at,
          attached_sample_id = excluded.attached_sample_id,
          deliverable_preview = excluded.deliverable_preview,
          deliverable_sha256 = excluded.deliverable_sha256,
          invoice_id = excluded.invoice_id,
          amount_inr = excluded.amount_inr,
          payment_confirmed_at = excluded.payment_confirmed_at,
          delivered_at = excluded.delivered_at,
          onboarding_status = excluded.onboarding_status,
          client_brief_json = excluded.client_brief_json,
          revision_count = excluded.revision_count,
          revision_notes_json = excluded.revision_notes_json,
          lead_score = excluded.lead_score,
          audit_json = excluded.audit_json,
          last_contacted_at = excluded.last_contacted_at,
          snooze_until = excluded.snooze_until,
          objection_type = excluded.objection_type,
          objection_draft = excluded.objection_draft,
          gmail_thread_id = excluded.gmail_thread_id,
          primary_channel = excluded.primary_channel,
          whatsapp_e164 = excluded.whatsapp_e164,
          social_handle = excluded.social_handle,
          updated_at = excluded.updated_at`,
      )
      .run(
        deal.dealId,
        deal.leadId ?? null,
        deal.clientName,
        deal.contactName,
        deal.contactEmail,
        deal.niche,
        deal.status,
        deal.optedOut ? 1 : 0,
        deal.requirementsText,
        deal.outreachSubject,
        deal.outreachBody,
        deal.followupCount,
        deal.maxFollowups,
        deal.nextFollowupAt ?? null,
        deal.attachedSampleId ?? null,
        deal.deliverablePreview,
        deal.deliverableSha256 ?? null,
        deal.invoiceId ?? null,
        deal.amountInr,
        deal.paymentConfirmedAt ?? null,
        deal.deliveredAt ?? null,
        deal.onboardingStatus ?? 'NONE',
        JSON.stringify(deal.clientBrief ?? {}),
        Math.max(0, Math.round(Number(deal.revisionCount ?? 0))),
        JSON.stringify(deal.revisionNotes ?? []),
        Math.max(0, Math.min(100, Math.round(Number(deal.leadScore ?? 0)))),
        JSON.stringify(deal.auditJson ?? {}),
        deal.lastContactedAt ?? null,
        deal.snoozeUntil ?? null,
        deal.objectionType ?? null,
        deal.objectionDraft ?? null,
        deal.gmailThreadId ?? null,
        deal.primaryChannel ?? null,
        deal.whatsappE164 ?? null,
        deal.socialHandle ?? null,
        deal.createdAt,
        deal.updatedAt,
      );
    if (this._cache) {
      const idx = this._cache.agencyDeals.findIndex(
        (d) => d.dealId === deal.dealId,
      );
      if (idx >= 0) this._cache.agencyDeals[idx] = deal;
      else this._cache.agencyDeals.unshift(deal);
    }
  }

  async appendDealEvent(event) {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO deal_events (
          id, deal_id, agent_id, event_type, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.id,
        event.dealId,
        event.agentId,
        event.eventType,
        JSON.stringify(event.payload ?? {}),
        event.createdAt,
      );
    if (this._cache) {
      if (!Array.isArray(this._cache.dealEvents)) this._cache.dealEvents = [];
      if (!this._cache.dealEvents.some((e) => e.id === event.id)) {
        this._cache.dealEvents.push(event);
      }
    }
  }

  getDealEvents(dealId) {
    const rows = dealId
      ? this.db
          .prepare('SELECT * FROM deal_events WHERE deal_id = ? ORDER BY created_at ASC')
          .all(dealId)
      : this.db
          .prepare('SELECT * FROM deal_events ORDER BY created_at ASC')
          .all();
    return rows.map((r) => {
      let payload = {};
      try {
        payload = JSON.parse(r.payload_json || '{}');
      } catch {
        payload = {};
      }
      return {
        id: r.id,
        dealId: r.deal_id,
        agentId: r.agent_id,
        eventType: r.event_type,
        payload,
        createdAt: r.created_at,
      };
    });
  }

  getTelegramCallback(callbackQueryId) {
    const r = this.db
      .prepare('SELECT * FROM telegram_callbacks WHERE callback_query_id = ?')
      .get(callbackQueryId);
    if (!r) return null;
    return {
      callbackQueryId: r.callback_query_id,
      dealId: r.deal_id,
      action: r.action,
      status: r.status,
      processedAt: r.processed_at,
    };
  }

  async recordTelegramCallback(record) {
    this.db
      .prepare(
        `INSERT INTO telegram_callbacks (
          callback_query_id, deal_id, action, status, processed_at
        ) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(callback_query_id) DO UPDATE SET
          status = excluded.status,
          processed_at = excluded.processed_at`,
      )
      .run(
        record.callbackQueryId,
        record.dealId,
        record.action,
        record.status,
        record.processedAt,
      );
  }

  getTelegramState(key) {
    const r = this.db
      .prepare('SELECT value FROM telegram_state WHERE key = ?')
      .get(key);
    return r ? String(r.value) : null;
  }

  async setTelegramState(key, value) {
    this.db
      .prepare(
        `INSERT INTO telegram_state (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, String(value));
  }

  async upsertCompanyBrainEntry(entry) {
    this.db
      .prepare(
        `INSERT INTO company_brain (
          id, category, title, content, updated_at
        ) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          category = excluded.category,
          title = excluded.title,
          content = excluded.content,
          updated_at = excluded.updated_at`,
      )
      .run(entry.id, entry.category, entry.title, entry.content, entry.updatedAt);
    if (this._cache) {
      if (!Array.isArray(this._cache.companyBrain)) this._cache.companyBrain = [];
      const idx = this._cache.companyBrain.findIndex((b) => b.id === entry.id);
      if (idx >= 0) this._cache.companyBrain[idx] = entry;
      else this._cache.companyBrain.unshift(entry);
    }
  }

  _readSopUpgradeProposalsFromDb(targetAgentId) {
    const rows = targetAgentId
      ? this.db
          .prepare(
            'SELECT * FROM sop_upgrade_proposals WHERE target_agent_id = ? ORDER BY updated_at DESC, created_at DESC',
          )
          .all(targetAgentId)
      : this.db
          .prepare('SELECT * FROM sop_upgrade_proposals ORDER BY updated_at DESC, created_at DESC')
          .all();
    return rows.map((r) => {
      const parseJson = (raw, fallback) => {
        try {
          return JSON.parse(raw);
        } catch {
          return fallback;
        }
      };
      return {
        id: r.id,
        targetAgentId: r.target_agent_id,
        fromVersion: r.from_version,
        toVersion: r.to_version,
        topic: r.topic,
        sourceUrls: parseJson(r.source_urls_json || '[]', []),
        addedRules: parseJson(r.added_rules_json || '[]', []),
        proposedSop: parseJson(r.proposed_sop_json || '{}', {}),
        previousSop: parseJson(r.previous_sop_json || '{}', {}),
        evalScore: Number(r.eval_score ?? 0),
        evalReport: parseJson(r.eval_report_json || '{}', {}),
        status: r.status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    });
  }

  async upsertSopUpgradeProposal(proposal) {
    this.db
      .prepare(
        `INSERT INTO sop_upgrade_proposals (
          id, target_agent_id, from_version, to_version, topic,
          source_urls_json, added_rules_json, proposed_sop_json, previous_sop_json,
          eval_score, eval_report_json, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          target_agent_id = excluded.target_agent_id,
          from_version = excluded.from_version,
          to_version = excluded.to_version,
          topic = excluded.topic,
          source_urls_json = excluded.source_urls_json,
          added_rules_json = excluded.added_rules_json,
          proposed_sop_json = excluded.proposed_sop_json,
          previous_sop_json = excluded.previous_sop_json,
          eval_score = excluded.eval_score,
          eval_report_json = excluded.eval_report_json,
          status = excluded.status,
          updated_at = excluded.updated_at`,
      )
      .run(
        proposal.id,
        proposal.targetAgentId,
        proposal.fromVersion,
        proposal.toVersion,
        proposal.topic,
        JSON.stringify(proposal.sourceUrls ?? []),
        JSON.stringify(proposal.addedRules ?? []),
        JSON.stringify(proposal.proposedSop ?? {}),
        JSON.stringify(proposal.previousSop ?? {}),
        Math.max(0, Math.min(100, Math.round(Number(proposal.evalScore ?? 0)))),
        JSON.stringify(proposal.evalReport ?? {}),
        proposal.status,
        proposal.createdAt,
        proposal.updatedAt,
      );
    if (this._cache) {
      if (!Array.isArray(this._cache.sopUpgradeProposals)) {
        this._cache.sopUpgradeProposals = [];
      }
      const idx = this._cache.sopUpgradeProposals.findIndex((p) => p.id === proposal.id);
      if (idx >= 0) this._cache.sopUpgradeProposals[idx] = proposal;
      else this._cache.sopUpgradeProposals.unshift(proposal);
    }
  }

  listSopUpgradeProposals(targetAgentId) {
    return this._readSopUpgradeProposalsFromDb(targetAgentId);
  }

  getAcademyQuotaUsage(dateKey) {
    const r = this.db
      .prepare('SELECT calls_used FROM academy_quota WHERE date_key = ?')
      .get(dateKey);
    return r ? Number(r.calls_used ?? 0) : 0;
  }

  async incrementAcademyQuotaUsage(dateKey, amount = 1) {
    const delta = Math.max(0, Math.floor(Number(amount ?? 1)));
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO academy_quota (date_key, calls_used, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(date_key) DO UPDATE SET
          calls_used = academy_quota.calls_used + excluded.calls_used,
          updated_at = excluded.updated_at`,
      )
      .run(dateKey, delta, now);
    return this.getAcademyQuotaUsage(dateKey);
  }

  getAcademyScheduleState() {
    const r = this.db
      .prepare('SELECT * FROM academy_schedule_state WHERE id = ?')
      .get('singleton');
    if (!r) return null;
    return {
      cursorIndex: Number(r.cursor_index ?? 0),
      cycleNumber: Number(r.cycle_number ?? 1),
      lastSlotKey: r.last_slot_key ?? null,
      lastTrainedAgentId: r.last_trained_agent_id ?? null,
      lastTrainedAt: r.last_trained_at ?? null,
      lastProposalId: r.last_proposal_id ?? null,
      updatedAt: r.updated_at,
    };
  }

  async saveAcademyScheduleState(scheduleState) {
    const updatedAt = scheduleState.updatedAt || new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO academy_schedule_state (
          id, cursor_index, cycle_number, last_slot_key,
          last_trained_agent_id, last_trained_at, last_proposal_id, updated_at
        ) VALUES ('singleton', ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          cursor_index = excluded.cursor_index,
          cycle_number = excluded.cycle_number,
          last_slot_key = excluded.last_slot_key,
          last_trained_agent_id = excluded.last_trained_agent_id,
          last_trained_at = excluded.last_trained_at,
          last_proposal_id = excluded.last_proposal_id,
          updated_at = excluded.updated_at`,
      )
      .run(
        Math.max(0, Math.floor(Number(scheduleState.cursorIndex ?? 0))),
        Math.max(1, Math.floor(Number(scheduleState.cycleNumber ?? 1))),
        scheduleState.lastSlotKey ?? null,
        scheduleState.lastTrainedAgentId ?? null,
        scheduleState.lastTrainedAt ?? null,
        scheduleState.lastProposalId ?? null,
        updatedAt,
      );
  }

  getOwnerDailyScheduleRow(dateIst) {
    const r = this.db
      .prepare('SELECT * FROM owner_daily_schedules WHERE date_ist = ?')
      .get(dateIst);
    if (!r) return null;
    return {
      dateIst: String(r.date_ist),
      preset: String(r.preset),
      busyWindows: JSON.parse(String(r.busy_windows_json || '[]')),
      breakWindows: JSON.parse(String(r.break_windows_json || '[]')),
      overrideMode: String(r.override_mode || 'AUTO'),
      nightlyPromptSentAt: r.nightly_prompt_sent_at ? String(r.nightly_prompt_sent_at) : null,
      updatedAt: String(r.updated_at),
    };
  }

  upsertOwnerDailyScheduleRow(row) {
    const updatedAt = row.updatedAt || new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO owner_daily_schedules (
          date_ist, preset, busy_windows_json, break_windows_json,
          override_mode, nightly_prompt_sent_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(date_ist) DO UPDATE SET
          preset = excluded.preset,
          busy_windows_json = excluded.busy_windows_json,
          break_windows_json = excluded.break_windows_json,
          override_mode = excluded.override_mode,
          nightly_prompt_sent_at = COALESCE(excluded.nightly_prompt_sent_at, owner_daily_schedules.nightly_prompt_sent_at),
          updated_at = excluded.updated_at`,
      )
      .run(
        String(row.dateIst),
        String(row.preset),
        JSON.stringify(Array.isArray(row.busyWindows) ? row.busyWindows : []),
        JSON.stringify(Array.isArray(row.breakWindows) ? row.breakWindows : []),
        String(row.overrideMode || 'AUTO'),
        row.nightlyPromptSentAt ?? null,
        updatedAt,
      );
    return this.getOwnerDailyScheduleRow(String(row.dateIst));
  }

  enqueueOwnerNotificationRow(row) {
    this.db
      .prepare(
        `INSERT INTO queued_owner_notifications (
          id, created_at, category, deal_id, summary, payload_json, delivered_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        String(row.id),
        String(row.createdAt),
        String(row.category),
        row.dealId ? String(row.dealId) : null,
        String(row.summary),
        typeof row.payloadJson === 'string'
          ? row.payloadJson
          : JSON.stringify(row.payload ?? {}),
        row.deliveredAt ?? null,
      );
  }

  listUndeliveredOwnerNotifications() {
    return this.db
      .prepare(
        'SELECT * FROM queued_owner_notifications WHERE delivered_at IS NULL ORDER BY created_at ASC, id ASC',
      )
      .all()
      .map((r) => ({
        id: String(r.id),
        createdAt: String(r.created_at),
        category: String(r.category),
        dealId: r.deal_id ? String(r.deal_id) : null,
        summary: String(r.summary),
        payload: JSON.parse(String(r.payload_json || '{}')),
        deliveredAt: r.delivered_at ? String(r.delivered_at) : null,
      }));
  }

  markOwnerNotificationsDelivered(ids, deliveredAt = new Date().toISOString()) {
    if (!Array.isArray(ids) || ids.length === 0) return 0;
    const stmt = this.db.prepare(
      'UPDATE queued_owner_notifications SET delivered_at = ? WHERE id = ? AND delivered_at IS NULL',
    );
    let updated = 0;
    for (const id of ids) {
      const info = stmt.run(String(deliveredAt), String(id));
      updated += Number(info?.changes ?? 0);
    }
    return updated;
  }

  /**
   * Reloads fresh audit_log rows directly from SQLite (used for tamper verification).
   */
  readAuditLogFromDisk() {
    return this.db
      .prepare('SELECT * FROM audit_log ORDER BY seq ASC')
      .all()
      .map((r) => ({
        seq: r.seq,
        id: r.id,
        timestamp: r.timestamp,
        actorId: r.actor_id,
        eventType: r.event_type,
        targetId: r.target_id,
        outcome: r.outcome,
        details: r.details,
        prevHash: r.prev_hash,
        entryHash: r.entry_hash,
      }));
  }

  /**
   * Online backup using SQLite `VACUUM INTO` + AES-256-GCM encryption via `node:crypto`.
   * File format: [16-byte salt][12-byte iv][16-byte authTag][ciphertext]
   */
  createEncryptedBackup(outputEncPath, passphrase) {
    const resolvedOut = path.resolve(outputEncPath);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    const tempSnapshot = `${resolvedOut}.tmp.sqlite`;
    if (fs.existsSync(tempSnapshot)) fs.unlinkSync(tempSnapshot);

    const escapedPath = tempSnapshot.replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${escapedPath}'`);

    try {
      const plaintext = fs.readFileSync(tempSnapshot);
      const salt = crypto.randomBytes(16);
      const iv = crypto.randomBytes(12);
      const key = crypto.scryptSync(passphrase, salt, 32);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      const authTag = cipher.getAuthTag();
      const bundle = Buffer.concat([salt, iv, authTag, encrypted]);
      fs.writeFileSync(resolvedOut, bundle);
      const sha256 = crypto.createHash('sha256').update(bundle).digest('hex');
      return {
        path: resolvedOut,
        bytes: bundle.length,
        sha256,
        algorithm: 'aes-256-gcm',
      };
    } finally {
      if (fs.existsSync(tempSnapshot)) fs.unlinkSync(tempSnapshot);
    }
  }

  static decryptBackup(encryptedPath, passphrase) {
    const bundle = fs.readFileSync(path.resolve(encryptedPath));
    const salt = bundle.subarray(0, 16);
    const iv = bundle.subarray(16, 28);
    const authTag = bundle.subarray(28, 44);
    const ciphertext = bundle.subarray(44);
    const key = crypto.scryptSync(passphrase, salt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  }

  async reset() {
    this.db.exec(`
      DELETE FROM approvals;
      DELETE FROM tasks;
      DELETE FROM objectives;
      DELETE FROM messages;
      DELETE FROM meetings;
      DELETE FROM memory_entries;
      DELETE FROM quota_ledger;
      DELETE FROM crm_leads;
      DELETE FROM invoices;
      DELETE FROM content_calendar;
      DELETE FROM scheduled_jobs;
      DELETE FROM policy_rules;
      DELETE FROM integrations;
      DELETE FROM dead_letter_queue;
      DELETE FROM tool_executions;
      DELETE FROM system_heartbeats;
      DELETE FROM agency_deals;
      DELETE FROM deal_events;
      DELETE FROM telegram_callbacks;
      DELETE FROM telegram_state;
      DELETE FROM sample_projects;
      DELETE FROM company_brain;
      DELETE FROM sop_upgrade_proposals;
      DELETE FROM academy_quota;
      DELETE FROM academy_schedule_state;
      DELETE FROM owner_daily_schedules;
      DELETE FROM queued_owner_notifications;
      DELETE FROM audit_log;
      DELETE FROM agent_prompt_versions;
      DELETE FROM agents;
      DELETE FROM mcp_tools;
      DELETE FROM company_state;
    `);
    const fresh = await createBootstrapState();
    await this.saveState(fresh);
    return this.getState();
  }

  close() {
    this.db.close();
  }
}
