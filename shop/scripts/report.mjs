// Monta reports/before-after.md a partir dos JSON do playwright (attack = antes, fixed = depois).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '..', 'reports');
const load = (f) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), 'utf8')) : null);
const tests = (j) => (j ? j.suites.flatMap(function walk(s) { return [...(s.specs ?? []), ...(s.suites ?? []).flatMap(walk)]; }) : []);
const status = (j, key, side) => {
  const t = tests(j).find((x) => x.title.startsWith(key));
  if (!t) return 'nao executado';
  const ok = t.ok;
  return side === 'before' ? (ok ? 'EXPLORADA' : 'FALHOU (nao explorou)') : (ok ? 'BLOQUEADA' : 'FALHOU (ainda explorada)');
};
const attack = load('attack-vulnerable.json'), fixed = load('fixed-fixed.json');
const normal = ['normal-vulnerable.json', 'normal-fixed.json'].map(load);
const buy = (j) => (!j ? 'nao executado' : tests(j).every((t) => t.ok) ? 'PASS' : 'FAIL');
const rows = [
  ['preco', 'Preco/total vindo do cliente', 'A04 Insecure Design'],
  ['idor', 'IDOR em GET /orders/:id', 'A01 Broken Access Control'],
  ['pagamento', 'Pagamento on-chain nao conferido', 'A04/A08 Integridade'],
  ['xss', 'XSS refletido na busca', 'A03 Injection'],
  ['overflow', 'Overflow em unchecked (token)', 'SWC-101 Integer Overflow'],
  ['readonly', 'Reentrancia somente-leitura (view)', 'A04 Insecure Design'],
  ['governanca', 'Governanca por flash loan (voto sem snapshot)', 'A04 Insecure Design'],
  ['liquidacao', 'Liquidacao abusiva (preco spot)', 'A04 Insecure Design'],
  ['flash', 'Oraculo spot + flash loan', 'A04 Insecure Design'],
  ['sanduiche', 'Sanduiche / slippage ignorado (MEV)', 'A04 Insecure Design'],
  ['inflacao', 'Inflacao do 1o depositor (vault ERC-4626)', 'A04 Insecure Design'],
  ['replay', 'Replay de assinatura', 'SWC-121 Signature Replay'],
  ['proxy', 'Proxy nao inicializado', 'A01 Broken Access Control'],
].map(([k, n, o]) => `| ${n} | ${o} | ${status(attack, k, 'before')} | ${status(fixed, k, 'after')} |`);
const md = `# Loja didatica: antes e depois

Gerado em ${new Date().toISOString()} (loja ficticia em 127.0.0.1).

| Falha | OWASP | Antes (vulnerable, prova) | Depois (fixed, prova) |
|---|---|---|---|
${rows.join('\n')}

Compra normal: vulnerable ${buy(normal[0])}, fixed ${buy(normal[1])}${buy(fixed) !== 'nao executado' ? ` (na fase fixed: ${buy(fixed)})` : ''}.

Notas: "EXPLORADA" = a prova funcionou contra a vulneravel; "BLOQUEADA" = a mesma prova foi barrada na corrigida.
Com SHOP_PAYMENT=mock a prova de pagamento cobre so o replay de txHash (valor e destinatario exigem a chain real).
`;
writeFileSync(join(dir, 'before-after.md'), md);
console.log(`\nRelatorio: ${join(dir, 'before-after.md')}`);
