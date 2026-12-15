// Orquestra as fases (a loja sobe/desce pelo webServer do playwright.config.js).
//   normal : compra normal nas DUAS variantes        (npm run e2e)
//   attack : provas contra vulnerable, devem passar    (npm run e2e:attack)
//   fixed  : provas + compra contra fixed, bloqueadas  (npm run e2e:fixed)
//   all    : as tres fases em sequencia
// Argumentos extras vao ao playwright: npm run e2e:attack -- --grep preco
// SHOP_PAYMENT=mock roda sem a chain (a prova de pagamento cobre so o replay de txHash).
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const phases = {
  normal: [['vulnerable', ['e2e/purchase.spec.js', 'e2e/market.spec.js']], ['fixed', ['e2e/purchase.spec.js', 'e2e/market.spec.js']]],
  attack: [['vulnerable', ['e2e/proofs.spec.js']]],
  fixed: [['fixed', ['e2e/proofs.spec.js', 'e2e/purchase.spec.js']]],
};
const [name, ...extra] = process.argv.slice(2);
const todo = name === 'all' ? ['normal', 'attack', 'fixed'] : [name];
if (!todo.every((p) => phases[p])) { console.error('uso: run.mjs normal|attack|fixed|all [args do playwright]'); process.exit(2); }

mkdirSync(join(root, 'reports'), { recursive: true });
let bad = 0;
for (const phase of todo) {
  for (const [mode, files] of phases[phase]) {
    console.log(`\n=== fase ${phase}: SHOP_MODE=${mode} ===`);
    const r = spawnSync('npx', ['playwright', 'test', ...files, ...extra, '--reporter=list,json'], {
      cwd: root, stdio: 'inherit',
      env: { ...process.env, SHOP_MODE: mode, PLAYWRIGHT_JSON_OUTPUT_NAME: join(root, 'reports', `${phase}-${mode}.json`) },
    });
    if (r.status !== 0) bad = 1;
  }
}
spawnSync('node', [join(root, 'scripts', 'report.mjs')], { stdio: 'inherit' });
process.exit(bad);
