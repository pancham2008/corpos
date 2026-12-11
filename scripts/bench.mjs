#!/usr/bin/env node
/**
 * CorpOS v4.0.0-stage4c Performance & Termux ARM64 Memory Benchmark (`npm run bench`).
 * Targets:
 *   - Peak RSS < 120 MB across all 12 departments & 29 agents
 *   - Sub-millisecond SQLite indexed query latency
 *   - Fast deterministic 29-agent objective pipeline & autonomous tick
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { SqliteStorageAdapter } from '../src/storage/sqliteAdapter.mjs';
import { CorpOSOrchestrator } from '../src/core/orchestrator.ts';
import { BlackboardMeetingEngine } from '../src/core/meetings.ts';
import { ModelGateway } from '../src/core/gateway.ts';
import { runAutonomousTick } from '../src/core/scheduler.ts';
import { CORE_DEPARTMENTS } from '../src/core/registry.ts';
import { verifyAuditChain } from '../src/core/security.ts';

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corpos-bench-'));
  const dbPath = path.join(dir, 'bench.sqlite');
  let peakRssBytes = process.memoryUsage().rss;
  const trackRss = () => {
    const rss = process.memoryUsage().rss;
    if (rss > peakRssBytes) peakRssBytes = rss;
  };

  const storage = new SqliteStorageAdapter(dbPath);
  try {
    const tInit0 = performance.now();
    await storage.init();
    const initMs = performance.now() - tInit0;
    trackRss();

    const gateway = new ModelGateway(storage, {
      preferredOrder: ['deterministic_offline'],
    });
    const orchestrator = new CorpOSOrchestrator(storage, gateway);
    const meetings = new BlackboardMeetingEngine(orchestrator);

    // 1. Full 29-agent Objective Pipeline latency
    const tPipe0 = performance.now();
    const objRes = await orchestrator.submitAndExecuteObjective({
      title: 'Audit PocketPDF Security & Prepare Release',
      description: 'Benchmark full deterministic multi-agent pipeline with QA receipts and ASI09 gate.',
    });
    if (objRes.approvals[0]) {
      await orchestrator.decideApproval(
        objRes.approvals[0].id,
        'APPROVED',
        'Benchmark owner approval',
      );
    }
    const pipelineMs = performance.now() - tPipe0;
    trackRss();

    // 2. Blackboard Meeting latency
    const tMtg0 = performance.now();
    const mtg = await meetings.runMeeting('DAILY_STANDUP');
    const meetingMs = performance.now() - tMtg0;
    trackRss();

    // 3. Autonomous Ops Tick latency
    const tTick0 = performance.now();
    const tick = await runAutonomousTick(orchestrator, meetings, { forceDue: true });
    const tickMs = performance.now() - tTick0;
    trackRss();

    // 4. SQLite Indexed Query & FTS5 Latency (200 iterations)
    const stmt = storage.db.prepare(
      'SELECT id, status, assigned_agent_id FROM tasks WHERE status = ? ORDER BY updated_at DESC',
    );
    const tSql0 = performance.now();
    for (let i = 0; i < 200; i++) {
      stmt.all('VERIFIED');
    }
    const sqlAvgMs = (performance.now() - tSql0) / 200;

    const tFts0 = performance.now();
    for (let i = 0; i < 50; i++) {
      storage.searchMemory('OWASP');
    }
    const ftsAvgMs = (performance.now() - tFts0) / 50;

    // 5. SHA-256 Audit Chain Verification latency
    const tChain0 = performance.now();
    const chain = await verifyAuditChain(storage.readAuditLogFromDisk());
    const chainMs = performance.now() - tChain0;
    trackRss();

    const peakRssMb = peakRssBytes / (1024 * 1024);
    const state = storage.getState();

    console.log('=== CorpOS v4.0.0-stage4c Termux ARM64 / Node Benchmark ===');
    console.log(`Runtime:                  Node ${process.version} (${process.arch}/${process.platform})`);
    console.log(`Organization Registry:    ${CORE_DEPARTMENTS.length} departments, ${state.agents.length} agents, ${state.mcpTools.length} MCP tools`);
    console.log(`Bootstrap & Schema Init:  ${initMs.toFixed(2)} ms`);
    console.log(`Full Objective Pipeline:  ${pipelineMs.toFixed(2)} ms (${objRes.tasks.length} tasks, QA verified + ASI09 gated)`);
    console.log(`Blackboard Daily Standup: ${meetingMs.toFixed(2)} ms (${mtg.briefs.length} briefs, 0 snapshot tokens)`);
    console.log(`Autonomous Ops Tick:      ${tickMs.toFixed(2)} ms (${tick.executedCount} jobs ran, ${tick.skippedCount} skipped)`);
    console.log(`SQLite Indexed Query avg: ${sqlAvgMs.toFixed(3)} ms (200 runs)`);
    console.log(`SQLite FTS5 Search avg:   ${ftsAvgMs.toFixed(3)} ms (50 runs)`);
    console.log(`SHA-256 Audit Verify:     ${chainMs.toFixed(2)} ms (${chain.checkedEntries} rows, valid=${chain.valid})`);
    console.log(`Peak RSS Memory:          ${peakRssMb.toFixed(2)} MB (target < 120 MB)`);

    if (!chain.valid) {
      throw new Error('Audit chain verification failed during benchmark');
    }
    if (peakRssMb >= 120) {
      console.warn(`Warning: Peak RSS ${peakRssMb.toFixed(2)} MB exceeded 120 MB target`);
    }
  } finally {
    storage.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
