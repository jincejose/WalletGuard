import { cpSync, mkdirSync } from 'node:fs';
for (const name of ['portfolio', 'security', 'alerts']) {
  const destination = new URL(`../apps/shell/dist/remotes/${name}/`, import.meta.url);
  mkdirSync(destination, { recursive: true });
  cpSync(new URL(`../apps/${name}-mfe/dist/`, import.meta.url), destination, { recursive: true });
}
console.log('Bundled shell and three federation remotes for Capacitor.');
