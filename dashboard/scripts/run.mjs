// Fases do e2e do painel: normal (mercado), attack (vulneravel), fixed (corrigido). Uso: run.mjs normal|attack|fixed|all
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const phases = {
  normal: [['vulnerable', ['e2e/market.spec.js']]],
  attack: [['vulnerable', ['e2e/attacks.spec.js']]],
  fixed: [['fixed', ['e2e/attacks.spec.js']]],
};
const [name, ...extra] = process.argv.slice(2);
const todo = name === 'all' ? ['normal', 'attack', 'fixed'] : [name];
if (!todo.every((p) => phases[p])) { console.error('uso: run.mjs normal|attack|fixed|all [args do playwright]'); process.exit(2); }
let bad = 0;
for (const phase of todo) for (const [mode, files] of phases[phase]) {
  console.log(`\n=== fase ${phase}: DASH_MODE=${mode} ===`);
  const r = spawnSync('npx', ['playwright', 'test', ...files, ...extra, '--reporter=list'], { cwd: root, stdio: 'inherit', env: { ...process.env, DASH_MODE: mode } });
  if (r.status !== 0) bad = 1;
}
process.exit(bad);
