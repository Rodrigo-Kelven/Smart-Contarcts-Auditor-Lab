// Guarda de escopo: tudo aqui e didatico e local. Recusa qualquer URL que nao seja 127.0.0.1/localhost.
export function localUrl(value, what = 'URL') {
  let u;
  try { u = new URL(value); } catch { u = null; }
  if (!u || !['http:', 'https:'].includes(u.protocol) || !['127.0.0.1', 'localhost'].includes(u.hostname)) {
    console.error(`[erro] ${what} '${value}' recusada: este laboratorio so opera em 127.0.0.1/localhost.`);
    process.exit(1);
  }
  return u.href.replace(/\/$/, '');
}
