// Збірка без залежностей: копіює src/ у dist/ та перевіряє шляхи для GitHub Pages.
import { cpSync, rmSync, existsSync, readdirSync, readFileSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';

const src = 'src', dist = 'dist';
const checkOnly = process.argv.includes('--check-only');

if (!existsSync(join(src, 'index.html'))) { console.error('✖ Немає src/index.html'); process.exit(1); }

if (!checkOnly) {
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });
  cpSync(src, dist, { recursive: true });
  writeFileSync(join(dist, '.nojekyll'), '');
}

const root = checkOnly ? src : dist;
const problems = [];
const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const f of walk(root)) {
  if (!['.html', '.css', '.js'].includes(extname(f))) continue;
  const txt = readFileSync(f, 'utf8');
  // Кореневі шляхи (/css/..., /img/...) ламаються на username.github.io/repo/
  const re = /(?:src|href)=["']\/(?!\/)[^"']*["']|url\(\s*["']?\/(?!\/)/g;
  for (const m of txt.matchAll(re)) problems.push(`${f}: кореневий шлях ${m[0]}`);
  if (f.endsWith('.html')) {
    for (const m of txt.matchAll(/(?:src|href)="(\.\/[^"#?]+)"/g)) {
      if (!existsSync(join(root, m[1]))) problems.push(`${f}: файл не знайдено ${m[1]}`);
    }
  }
  if (/(service_role|TELEGRAM_BOT_TOKEN\s*[:=]\s*['"][0-9]+:)/i.test(txt) && f.endsWith('.js'))
    problems.push(`${f}: схоже на секрет у клієнтському коді`);
}
if (problems.length) { console.error('✖ Проблеми:\n' + problems.join('\n')); process.exit(1); }
console.log(checkOnly ? '✔ Перевірка пройдена' : '✔ Збірку створено в dist/ (index.html на місці)');
