const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const issues = [];
let js = 0,
  json = 0,
  ttml = 0,
  bytes = 0;
function visit(dir) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'docs', 'designs'].includes(item.name)) continue;
    const full = path.join(dir, item.name),
      rel = path.relative(root, full);
    if (item.isDirectory()) {
      visit(full);
      continue;
    }
    const raw = fs.readFileSync(full);
    bytes += raw.length;
    try {
      if (full.endsWith('.json')) {
        JSON.parse(raw.toString());
        json++;
      }
      if (full.endsWith('.js') || full.endsWith('.cjs')) {
        new vm.Script(
          '(function(require,module,exports){' + raw.toString() + '\n})',
          { filename: rel }
        );
        js++;
      }
      if (full.endsWith('.ttml')) {
        ttml++;
        const text = raw.toString();
        if (/<xr-|wx:|\.wxml|\.wxss/.test(text))
          issues.push(rel + ': WeChat markup remains');
        for (const m of text.matchAll(/src="(\/assets\/[^"{}]+)"/g))
          if (!fs.existsSync(path.join(root, m[1])))
            issues.push(rel + ': missing ' + m[1]);
        const allowed = new Set([
          'view',
          'text',
          'button',
          'image',
          'video',
          'camera',
          'canvas',
          'slider'
        ]);
        for (const m of text.matchAll(/<\/?([\w-]+)(?:\s|\/?>)/g))
          if (!allowed.has(m[1]))
            issues.push(rel + ': unexpected component ' + m[1]);
        const controller = fs.readFileSync(
          full.replace(/\.ttml$/, '.js'),
          'utf8'
        );
        for (const m of text.matchAll(/\bbind[a-z]+="([A-Za-z]\w*)"/g))
          if (!new RegExp('\\b' + m[1] + '\\s*\\(').test(controller))
            issues.push(rel + ': missing handler ' + m[1]);
      }
      if (
        !rel.startsWith('vendor') &&
        /\.(js|ttml|json|ttss)$/.test(rel) &&
        /\bwx\./.test(raw.toString())
      )
        issues.push(rel + ': WeChat API remains');
      if (
        full.endsWith('.js') &&
        !rel.startsWith('vendor') &&
        !rel.startsWith('scripts') &&
        !rel.startsWith('tests')
      ) {
        if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(raw.toString()))
          issues.push(rel + ': dynamic code execution');
        if (
          /\btt\.(request|uploadFile|downloadFile|connectSocket)\s*\(/.test(
            raw.toString()
          )
        )
          issues.push(
            rel + ': outbound network requires a new security review'
          );
      }
      if (full.endsWith('.js') && !rel.startsWith('vendor'))
        for (const m of raw
          .toString()
          .matchAll(/require\(['"](\.[^'"]+)['"]\)/g)) {
          const target = path.resolve(path.dirname(full), m[1]);
          if (!['', '.js', '.json'].some((ext) => fs.existsSync(target + ext)))
            issues.push(rel + ': missing require ' + m[1]);
        }
    } catch (error) {
      issues.push(rel + ': ' + error.message);
    }
  }
}
visit(root);
for (const route of JSON.parse(
  fs.readFileSync(path.join(root, 'app.json'), 'utf8')
).pages) {
  for (const ext of ['.js', '.ttml', '.ttss', '.json'])
    if (!fs.existsSync(path.join(root, route + ext)))
      issues.push(route + ext + ' missing');
}
for (const must of ['app.js', 'app.json', 'project.config.json'])
  if (!fs.existsSync(path.join(root, must)))
    issues.push('Import root missing ' + must);
console.log(
  JSON.stringify(
    { javascript: js, json, ttml, scannedBytes: bytes, issues },
    null,
    2
  )
);
process.exitCode = issues.length ? 1 : 0;
