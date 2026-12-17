import fs from 'fs';
import path from 'path';

const dist = path.resolve(import.meta.dirname, '../frontend/dist');
const htmlPath = path.join(dist, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');

function readAsset(url) {
  const relative = url.split('?')[0].replace(/^\//, '');
  return fs.readFileSync(path.join(dist, relative), 'utf8');
}

const cssTag = html.match(/<link rel="stylesheet"[^>]*href="(\/assets\/[^"]+)"[^>]*>/);
if (cssTag) {
  const css = readAsset(cssTag[1]).replace(/<\/style/gi, '<\\/style');
  html = html.replace(cssTag[0], () => `<style>\n${css}\n</style>`);
}

const jsTag = html.match(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
if (jsTag) {
  const js = readAsset(jsTag[1]).replace(/<\/script/gi, '<\\/script');
  html = html.replace(jsTag[0], () => `<script type="module">\n${js}\n</script>`);
}

fs.writeFileSync(htmlPath, html);
console.log(`Inlined frontend into ${htmlPath} (${html.length} bytes)`);
