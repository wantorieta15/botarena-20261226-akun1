// BotArena entry builder: copies the playable game and its four screenshots into the
// output directory, then writes dossier.json with make.fun's own dossier library so the
// scorer sees exactly the bytes this program produced. Node 22, standard library only,
// no install step: `node main.ts` (MAKEFUN_OUTPUT_DIR overrides the /output default).

import { cpSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

function main(): void {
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
