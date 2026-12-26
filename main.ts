// BotArena entry builder: copies the playable game and its four screenshots into the
// output directory, then writes dossier.json with make.fun's own dossier library so the
// scorer sees exactly the bytes this program produced. Node 22, standard library only,
// no install step: `node main.ts` (MAKEFUN_OUTPUT_DIR overrides the /output default).
// Revision 2 (26 Dec 2026): momentum analytics on the arena cover, what-if bid
// explorer + export/import hash verification in Replay, rated leaderboard (Elo +
// form), larger developer strip in Compare. Duel rules and the seed-7 showcase
// (164-164 draw, hash 0f6c3afdec23) are unchanged; only analytics/UI were added.

import { cpSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// The caps the bounty gate hands its scorer; passing them here means this build fails
// in exactly the places the scorer would refuse the entry.
const GATE_CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTreeIntoOutput(name: string): void {
  const from = join(repoRoot, name);
  const to = join(outputDir, name);
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
  console.log(`copied ${name}/ -> ${to}`);
}

function assertScreenshotCaps(): void {
  // Fail the build here, not at the gate: exactly the four pinned screenshots,
  // each within the per-file byte cap, checked before anything is copied.
  const shotsDir = join(repoRoot, 'screenshots');
  const files = readdirSync(shotsDir).filter((name) => name.endsWith('.jpg')).sort();
  if (files.length !== GATE_CAPS.screenshots.max) {
    throw new Error(`expected ${GATE_CAPS.screenshots.max} screenshots, found ${files.length}: ${files.join(', ')}`);
  }
  for (const name of files) {
    const size = statSync(join(shotsDir, name)).size;
    if (size > GATE_CAPS.screenshots.max_bytes) {
      throw new Error(`screenshot ${name} is ${size} bytes, over the ${GATE_CAPS.screenshots.max_bytes}-byte cap`);
    }
    console.log(`screenshot ${name}: ${size} bytes (cap ${GATE_CAPS.screenshots.max_bytes})`);
  }
}

function main(): void {
  assertScreenshotCaps();
  mkdirSync(outputDir, { recursive: true });
  copyTreeIntoOutput('game');
  copyTreeIntoOutput('screenshots');

  const dossier = buildDossier(outputDir, GATE_CAPS);
  const dossierPath = join(outputDir, 'dossier.json');
  writeFileSync(dossierPath, dossier);
  console.log(`wrote ${dossierPath} (${statSync(dossierPath).size} bytes)`);
  console.log('BotArena entry ready: open game/index.html, or serve it with `node serve.ts`.');
}

main();
