/**
 * Procedural Zero-Dependency Three.js CanvasTextures for CorpOS AAA 3D Virtual HQ.
 *
 * Zero external URLs / CDN dependencies — 100% offline-safe for GitHub Pages PWA.
 * Every color texture uses THREE.SRGBColorSpace + maxAnisotropy; data maps (bump/roughness)
 * stay in linear space.
 */

import * as THREE from 'three';
import type { AgentVisualState, OfficeZoneId } from '../../core/virtualOffice.ts';

export function statusHexForState(visualState: AgentVisualState): string {
  switch (visualState) {
    case 'WORKING':
      return '#22D3EE'; // Electric Cyan
    case 'AWAITING_APPROVAL':
      return '#F59E0B'; // Warm Amber
    case 'QUARANTINED':
      return '#F43F5E'; // Crimson Red
    case 'PAUSED':
      return '#64748B'; // Slate
    case 'IDLE':
    default:
      return '#10B981'; // Emerald
  }
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Generates high-resolution beveled dark obsidian-slate floor tiles (albedo + bump + roughness)
 * so LED strips, screens, and the central hologram cast crisp architectural specular reflections.
 */
export function createObsidianSlateFloorTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const tiles = 4;
  const tileSize = size / tiles;

  // 1. Albedo Canvas (Obsidian Slate with micro-mineral grain and beveled grout lines)
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');

  // 2. Bump Canvas (Beveled joints + subtle honed slate micro-relief)
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  // 3. Roughness Canvas (Polished stone centers, slightly rougher bevel seams)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  if (ctx && bCtx && rCtx) {
    // Deep obsidian grout base
    ctx.fillStyle = '#060a12';
    ctx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#181818';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#c8c8c8'; // Grout is matte
    rCtx.fillRect(0, 0, size, size);

    // Deterministic pseudo-random generator for natural mineral texture
    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let ty = 0; ty < tiles; ty += 1) {
      for (let tx = 0; tx < tiles; tx += 1) {
        const x = tx * tileSize;
        const y = ty * tileSize;
        const inset = 5;
        const w = tileSize - inset * 2;
        const h = tileSize - inset * 2;

        // Subtle tile-to-tile tonal variance
        const shadeDelta = ((tx + ty) % 2 === 0 ? 4 : -2) + Math.floor(rand() * 5);
        const rCol = 15 + shadeDelta;
        const gCol = 22 + shadeDelta;
        const bCol = 34 + shadeDelta;

        const grad = ctx.createLinearGradient(x, y, x + tileSize, y + tileSize);
        grad.addColorStop(0, `rgb(${rCol + 5}, ${gCol + 6}, ${bCol + 9})`);
        grad.addColorStop(0.5, `rgb(${rCol}, ${gCol}, ${bCol})`);
        grad.addColorStop(1, `rgb(${Math.max(8, rCol - 4)}, ${Math.max(12, gCol - 4)}, ${Math.max(20, bCol - 5)})`);

        ctx.fillStyle = grad;
        ctx.fillRect(x + inset, y + inset, w, h);

        // Subtle diagonal mineral veins across honed obsidian slate
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + inset, y + inset, w, h);
        ctx.clip();
        for (let v = 0; v < 4; v += 1) {
          ctx.beginPath();
          const vx0 = x + rand() * tileSize;
          const vy0 = y + rand() * tileSize;
          ctx.moveTo(vx0, vy0);
          ctx.bezierCurveTo(
            vx0 + (rand() - 0.5) * 160,
            vy0 + (rand() - 0.5) * 160,
            vx0 + (rand() - 0.5) * 200,
            vy0 + (rand() - 0.5) * 200,
            vx0 + (rand() - 0.5) * 240,
            vy0 + (rand() - 0.5) * 240,
          );
          ctx.strokeStyle =
            v % 2 === 0 ? 'rgba(148, 163, 184, 0.055)' : 'rgba(56, 189, 248, 0.032)';
          ctx.lineWidth = 1.2 + rand() * 1.8;
          ctx.stroke();
        }
        ctx.restore();

        // Crisp architectural bevel highlight on top/left tile edge
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x + inset, y + inset + h);
        ctx.lineTo(x + inset, y + inset);
        ctx.lineTo(x + inset + w, y + inset);
        ctx.stroke();

        // Subtle dark bevel shadow on bottom/right edge
        ctx.strokeStyle = 'rgba(2, 6, 14, 0.75)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + inset + w, y + inset);
        ctx.lineTo(x + inset + w, y + inset + h);
        ctx.lineTo(x + inset, y + inset + h);
        ctx.stroke();

        // Bump map raised tile face
        bCtx.fillStyle = '#dcdcdc';
        bCtx.fillRect(x + inset + 2, y + inset + 2, w - 4, h - 4);
        bCtx.strokeStyle = '#909090';
        bCtx.lineWidth = 3;
        bCtx.strokeRect(x + inset + 1, y + inset + 1, w - 2, h - 2);

        // Roughness map polished center (darker = glossier, ~0.24 effective)
        const roughBase = 48 + Math.floor(rand() * 20);
        rCtx.fillStyle = `rgb(${roughBase}, ${roughBase}, ${roughBase})`;
        rCtx.fillRect(x + inset + 3, y + inset + 3, w - 6, h - 6);
      }
    }
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(6, 4.5);
  map.anisotropy = Math.min(8, maxAnisotropy);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(6, 4.5);
  bumpMap.anisotropy = Math.min(4, maxAnisotropy);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(6, 4.5);
  roughnessMap.anisotropy = Math.min(4, maxAnisotropy);

  return { map, bumpMap, roughnessMap };
}

/**
 * Generates live procedural monitor screen UI textures unique to each of the 6 departments.
 */
export function createDepartmentScreenTexture(
  zoneId: OfficeZoneId,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const w = 512;
  const h = 288;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Deep obsidian monitor canvas
    ctx.fillStyle = '#060c18';
    ctx.fillRect(0, 0, w, h);

    // Subtle scanline grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = 1;
    for (let y = 0; y < h; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    if (zoneId === 'engineering') {
      // Electric Cyan: IDE Code Editor + Terminal Build Output
      ctx.fillStyle = '#0b1526';
      ctx.fillRect(0, 0, 96, h);
      ctx.fillStyle = '#06B6D4';
      ctx.fillRect(0, 0, w, 24);
      ctx.fillStyle = '#06111e';
      ctx.font = '700 13px monospace';
      ctx.fillText('CORPOS // BUILD & QA PIPELINE', 12, 16);

      // Left sidebar file tree lines
      for (let i = 0; i < 8; i += 1) {
        ctx.fillStyle = i === 2 ? '#22d3ee' : '#334155';
        ctx.fillRect(14, 42 + i * 24, 54 + ((i * 19) % 24), 7);
      }

      // Syntax-highlighted code lines
      const codeColors = ['#38bdf8', '#22d3ee', '#a5f3fc', '#34d399', '#e2e8f0'];
      for (let line = 0; line < 10; line += 1) {
        const y = 44 + line * 17;
        const indent = (line % 3) * 16;
        ctx.fillStyle = codeColors[line % codeColors.length];
        ctx.fillRect(114 + indent, y, 60 + ((line * 37) % 120), 6);
        ctx.fillStyle = '#475569';
        ctx.fillRect(184 + indent + ((line * 29) % 80), y, 48 + ((line * 17) % 70), 6);
      }

      // Terminal pass bar at bottom
      ctx.fillStyle = 'rgba(6, 182, 212, 0.16)';
      ctx.fillRect(108, 224, w - 122, 50);
      ctx.strokeStyle = '#06B6D4';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(108, 224, w - 122, 50);
      ctx.fillStyle = '#67e8f9';
      ctx.font = '700 14px monospace';
      ctx.fillText('PASS · 130/130 HERMETIC TESTS · 0 ERR', 122, 254);
    } else if (zoneId === 'cybersecurity') {
      // Crimson Red: Threat Radar Sweep + OWASP ASI01-ASI10 Matrix
      ctx.fillStyle = '#180912';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#F43F5E';
      ctx.fillRect(0, 0, w, 24);
      ctx.fillStyle = '#fff1f2';
      ctx.font = '700 13px monospace';
      ctx.fillText('SOC THREAT RADAR // OWASP ASI01-ASI10', 12, 16);

      // Radar circle
      const cx = 148;
      const cy = 156;
      [92, 66, 40, 16].forEach((r) => {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      });
      // Crosshairs + sweep wedge
      ctx.beginPath();
      ctx.moveTo(cx - 98, cy);
      ctx.lineTo(cx + 98, cy);
      ctx.moveTo(cx, cy - 98);
      ctx.lineTo(cx, cy + 98);
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.32)';
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, 92, -0.7, 0.25);
      ctx.closePath();
      ctx.fillStyle = 'rgba(244, 63, 94, 0.28)';
      ctx.fill();

      // Blips
      [
        [cx + 36, cy - 28],
        [cx - 48, cy + 20],
        [cx + 18, cy + 52],
      ].forEach(([bx, by]) => {
        ctx.beginPath();
        ctx.arc(bx, by, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#fb7185';
        ctx.fill();
      });

      // Right-hand telemetry bars
      for (let i = 0; i < 6; i += 1) {
        const y = 52 + i * 34;
        ctx.fillStyle = '#2d1220';
        ctx.fillRect(276, y, 214, 22);
        ctx.fillStyle = i === 1 ? '#fb7185' : '#f43f5e';
        ctx.fillRect(276, y, 90 + ((i * 43) % 110), 22);
      }
    } else if (zoneId === 'sales_growth') {
      // Emerald Green: Deal Pipeline Funnel & Conversion Charts
      ctx.fillStyle = '#10B981';
      ctx.fillRect(0, 0, w, 24);
      ctx.fillStyle = '#041f17';
      ctx.font = '700 13px monospace';
      ctx.fillText('SALES & GROWTH // LIVE DEAL PIPELINE', 12, 16);

      // Bar chart
      const bars = [0.42, 0.64, 0.56, 0.78, 0.92, 0.84, 0.96];
      bars.forEach((ratio, idx) => {
        const bh = Math.round(ratio * 150);
        const bx = 26 + idx * 38;
        ctx.fillStyle = idx >= 4 ? '#34d399' : '#10b981';
        ctx.fillRect(bx, 232 - bh, 24, bh);
      });

      // Right-hand Funnel Stages
      const stages = [180, 150, 122, 96, 76];
      stages.forEach((sw, idx) => {
        ctx.fillStyle = idx === 4 ? '#6ee7b7' : 'rgba(16, 185, 129, 0.65)';
        drawRoundedRect(ctx, 314 + (180 - sw) / 2, 54 + idx * 38, sw, 26, 6);
        ctx.fill();
      });
    } else if (zoneId === 'executive') {
      // Ice Blue: Executive KPI Cards & Growth Trajectory
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(0, 0, w, 24);
      ctx.fillStyle = '#051526';
      ctx.font = '700 13px monospace';
      ctx.fillText('EXECUTIVE SUITE // BOARD KPI OVERVIEW', 12, 16);

      // 3 KPI top blocks
      for (let i = 0; i < 3; i += 1) {
        drawRoundedRect(ctx, 18 + i * 162, 42, 148, 64, 8);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.fill();
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.font = '700 22px monospace';
        ctx.fillText(i === 0 ? '41' : i === 1 ? '100%' : '₹0/M', 32 + i * 162, 84);
      }

      // Smooth trajectory line
      ctx.beginPath();
      ctx.moveTo(24, 246);
      ctx.bezierCurveTo(140, 230, 210, 150, 310, 166);
      ctx.bezierCurveTo(380, 178, 430, 126, 488, 134);
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.lineTo(488, 262);
      ctx.lineTo(24, 262);
      ctx.closePath();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
      ctx.fill();
    } else if (zoneId === 'ops_admin') {
      // Royal Violet: Operations Kanban, Governance & Ledger Tracker
      ctx.fillStyle = '#A855F7';
      ctx.fillRect(0, 0, w, 24);
      ctx.fillStyle = '#19082b';
      ctx.font = '700 13px monospace';
      ctx.fillText('OPS · FINANCE · LEGAL // SLA LEDGER', 12, 16);

      // 3 Kanban columns
      for (let col = 0; col < 3; col += 1) {
        const cx = 18 + col * 162;
        ctx.fillStyle = 'rgba(168, 85, 247, 0.1)';
        drawRoundedRect(ctx, cx, 40, 148, 230, 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(168, 85, 247, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        for (let card = 0; card < 4; card += 1) {
          ctx.fillStyle = card === 0 ? '#a855f7' : 'rgba(192, 132, 252, 0.35)';
          drawRoundedRect(ctx, cx + 10, 56 + card * 48, 128, 34, 6);
          ctx.fill();
        }
      }
    } else {
      // Warm Amber (`rnd_data`): Analytics Scatter & Research Knowledge Graph
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(0, 0, w, 24);
      ctx.fillStyle = '#241403';
      ctx.font = '700 13px monospace';
      ctx.fillText('R&D · DATA · ACADEMY // KNOWLEDGE LAB', 12, 16);

      // Connected node graph
      const nodes: [number, number][] = [
        [86, 110],
        [176, 86],
        [152, 198],
        [264, 142],
        [356, 98],
        [374, 212],
        [446, 148],
      ];
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.5)';
      ctx.lineWidth = 2;
      for (let i = 0; i < nodes.length - 1; i += 1) {
        ctx.beginPath();
        ctx.moveTo(nodes[i][0], nodes[i][1]);
        ctx.lineTo(nodes[i + 1][0], nodes[i + 1][1]);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(nodes[0][0], nodes[0][1]);
      ctx.lineTo(nodes[2][0], nodes[2][1]);
      ctx.moveTo(nodes[1][0], nodes[1][1]);
      ctx.lineTo(nodes[3][0], nodes[3][1]);
      ctx.moveTo(nodes[3][0], nodes[3][1]);
      ctx.lineTo(nodes[5][0], nodes[5][1]);
      ctx.stroke();

      nodes.forEach(([nx, ny], idx) => {
        ctx.beginPath();
        ctx.arc(nx, ny, idx === 3 ? 13 : 8, 0, Math.PI * 2);
        ctx.fillStyle = idx === 3 ? '#fde68a' : '#f59e0b';
        ctx.fill();
      });
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

/**
 * Generates radial concentric HUD texture for the Central Holographic War-Room Table glass top.
 */
export function createHologramTableTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const c = size / 2;
    ctx.clearRect(0, 0, size, size);

    // Subtle dark sapphire tinted glass fill
    const bg = ctx.createRadialGradient(c, c, 12, c, c, c);
    bg.addColorStop(0, 'rgba(34, 211, 238, 0.34)');
    bg.addColorStop(0.32, 'rgba(14, 116, 144, 0.22)');
    bg.addColorStop(0.85, 'rgba(10, 20, 38, 0.72)');
    bg.addColorStop(1, 'rgba(56, 189, 248, 0.55)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(c, c, c - 4, 0, Math.PI * 2);
    ctx.fill();

    // Concentric calibration rings
    [244, 216, 170, 122, 74].forEach((r, idx) => {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.strokeStyle =
        idx === 0 || idx === 4
          ? 'rgba(103, 232, 249, 0.85)'
          : 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = idx === 0 ? 4 : 1.6;
      if (idx === 2) ctx.setLineDash([14, 10]);
      else ctx.setLineDash([]);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    // Radial tick marks around outer perimeter
    for (let i = 0; i < 36; i += 1) {
      const ang = (i / 36) * Math.PI * 2;
      const r0 = i % 3 === 0 ? 204 : 216;
      const r1 = 232;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(ang) * r0, c + Math.sin(ang) * r0);
      ctx.lineTo(c + Math.cos(ang) * r1, c + Math.sin(ang) * r1);
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.52)';
      ctx.lineWidth = i % 3 === 0 ? 2.5 : 1.2;
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  return new THREE.CanvasTexture(canvas);
}

/**
 * Sleek glassmorphic department pill sign for 3D zones (crisp, legible, non-overlapping).
 */
export function createZonePillTexture(
  label: string,
  agentCount: number,
  accentHex: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const width = 560;
  const height = 84;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, height);

    // Sleek dark obsidian pill body
    drawRoundedRect(ctx, 10, 10, width - 20, height - 20, 18);
    ctx.fillStyle = 'rgba(7, 12, 23, 0.90)';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = accentHex;
    ctx.stroke();

    // Accent icon badge circle on left
    ctx.beginPath();
    ctx.arc(44, height / 2, 11, 0, Math.PI * 2);
    ctx.fillStyle = accentHex;
    ctx.fill();

    // Department Title
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const shortTitle = label.length > 29 ? `${label.slice(0, 28)}…` : label;
    ctx.fillText(shortTitle.toUpperCase(), 68, height / 2 + 1);

    // Desk count badge on right
    ctx.fillStyle = accentHex;
    ctx.font = '700 21px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${agentCount}`, width - 28, height / 2 + 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

/**
 * Compact dark-glass Name pill for Standby/Idle agents (distance-culled when zoomed far out).
 */
export function createCompactNameTexture(
  shortName: string,
  visualState: AgentVisualState,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const width = 188;
  const height = 46;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    const accent = statusHexForState(visualState);

    drawRoundedRect(ctx, 5, 5, width - 10, height - 10, 14);
    ctx.fillStyle = 'rgba(7, 12, 23, 0.88)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = accent;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(22, height / 2, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();

    ctx.fillStyle = '#F1F5F9';
    ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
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
 * Expanded glassmorphic live badge for WORKING, AWAITING_APPROVAL, Selected, or Hovered agents.
 */
export function createExpandedBadgeTexture(
  shortName: string,
  roleTag: string,
  visualState: AgentVisualState,
  bubbleText: string | null,
  inScrum: boolean,
  isSelected: boolean,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const width = 340;
  const height = 124;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    const borderHex = isSelected ? '#38BDF8' : statusHexForState(visualState);

    const cleanBubble = (
      visualState === 'AWAITING_APPROVAL'
        ? 'Needs Owner Approval'
        : bubbleText || (inScrum ? 'In Executive Scrum' : 'Standby')
    ).slice(0, 28);

    drawRoundedRect(ctx, 20, 6, width - 40, 34, 10);
    ctx.fillStyle =
      visualState === 'AWAITING_APPROVAL'
        ? 'rgba(245, 158, 11, 0.94)'
        : visualState === 'WORKING'
          ? 'rgba(6, 182, 212, 0.92)'
          : 'rgba(13, 21, 38, 0.95)';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = borderHex;
    ctx.stroke();

    ctx.fillStyle = visualState === 'AWAITING_APPROVAL' ? '#090D16' : '#F8FAFC';
    ctx.font = '700 17px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cleanBubble, width / 2, 23);

    drawRoundedRect(ctx, 10, 46, width - 20, 70, 14);
    ctx.fillStyle = 'rgba(7, 12, 23, 0.94)';
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = borderHex;
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(shortName.slice(0, 14), width / 2, 71);

    const subtitle = inScrum ? `${roleTag} · Scrum` : roleTag;
    ctx.fillStyle =
      visualState === 'AWAITING_APPROVAL'
        ? '#FDE68A'
        : visualState === 'WORKING'
          ? '#67E8F9'
          : '#94A3B8';
    ctx.font = '600 17px "JetBrains Mono", monospace';
    ctx.fillText(subtitle.slice(0, 22), width / 2, 98);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}
