'use strict';
// 静态检查：JSON 合法、JS 语法、WXML 标签配对、WXSS 括号、引用路径存在、包体积。
const fs = require('node:fs'); const path = require('node:path'); const cp = require('node:child_process');
const root = path.join(__dirname, '..');
const errors = [];
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { if (f === 'tests' || f === 'node_modules') continue; const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : files.push(p); } })(root);
const rel = (p) => path.relative(root, p);

for (const f of files) {
  if (f.endsWith('.json')) { try { JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { errors.push(`${rel(f)}: JSON 无效`); } }
  if (f.endsWith('.js')) { try { cp.execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { errors.push(`${rel(f)}: 语法错误 ${e.stderr}`); } }
  if (f.endsWith('.wxss')) { const s = fs.readFileSync(f, 'utf8'); if ((s.match(/{/g) || []).length !== (s.match(/}/g) || []).length) errors.push(`${rel(f)}: 括号不平衡`); }
  if (f.endsWith('.wxml')) {
    const s = fs.readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const st = []; const re = /<\/?([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g; let m;
    while ((m = re.exec(s))) {
      if (m[0].startsWith('</')) { const top = st.pop(); if (top !== m[1]) errors.push(`${rel(f)}: 标签不配对 </${m[1]}> vs <${top}>`); }
      else if (!m[3]) st.push(m[1]);
    }
    if (st.length) errors.push(`${rel(f)}: 未闭合 ${st.join(',')}`);
  }
}
// 页面四件套 + usingComponents + 图片引用
const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
const pages = [...app.pages, ...app.subpackages.flatMap((s) => s.pages.map((p) => `${s.root}/${p}`))];
for (const p of pages) for (const ext of ['js', 'json', 'wxml', 'wxss']) if (!fs.existsSync(path.join(root, `${p}.${ext}`))) errors.push(`缺少 ${p}.${ext}`);
for (const f of files.filter((x) => x.endsWith('.json') && !x.endsWith('app.json') && !x.endsWith('config.json') && !x.endsWith('sitemap.json'))) {
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const [k, v] of Object.entries(j.usingComponents || {})) {
    const base = v.startsWith('/') ? path.join(root, v) : path.resolve(path.dirname(f), v);
    if (!fs.existsSync(base + '.json')) errors.push(`${rel(f)}: 组件 ${k} -> ${v} 不存在`);
  }
}
for (const f of files.filter((x) => /\.(wxml|wxss|js)$/.test(x))) {
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/["'(](\/(?:assets|packageAR\/assets)\/[\w./-]+\.(?:png|jpg|glb))/g)) {
    if (!fs.existsSync(path.join(root, m[1]))) errors.push(`${rel(f)}: 资源不存在 ${m[1]}`);
  }
}
for (const t of app.tabBar.list) if (!app.pages.includes(t.pagePath)) errors.push(`tabBar 页面未注册 ${t.pagePath}`);
// 包体积(未压缩，微信限制：主包与每个分包 ≤ 2MB，总计 ≤ 20MB)
const size = (pred) => files.filter(pred).reduce((n, f) => n + fs.statSync(f).size, 0);
const sub = size((f) => rel(f).startsWith('packageAR'));
const main = size((f) => !rel(f).startsWith('packageAR') && !rel(f).startsWith('project.config'));
console.log(`主包 ${(main / 1024).toFixed(0)}KB / 2048KB，AR 分包 ${(sub / 1024).toFixed(0)}KB / 2048KB`);
if (main > 2 * 1024 * 1024) errors.push('主包超过 2MB');
if (sub > 2 * 1024 * 1024) errors.push('AR 分包超过 2MB');
if (errors.length) { console.error('✗\n' + errors.join('\n')); process.exit(1); }
console.log(`✓ ${files.length} 个文件通过静态检查`);
