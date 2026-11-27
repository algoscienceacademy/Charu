import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distAssets = path.resolve(__dirname, '../dist/assets');

if (fs.existsSync(distAssets)) {
  const files = fs.readdirSync(distAssets);
  const cssFiles = files.filter(f => f.startsWith('index-') && f.endsWith('.css'));
  const jsFiles = files.filter(f => f.startsWith('index-') && f.endsWith('.js'));

  if (cssFiles.length > 0) {
    // Sort by mtime to pick the latest
    cssFiles.sort((a, b) => fs.statSync(path.join(distAssets, b)).mtimeMs - fs.statSync(path.join(distAssets, a)).mtimeMs);
    const latestCss = path.join(distAssets, cssFiles[0]);
    const targets = ['index-DxVaOWfC.css', 'index.css', 'style.css'];
    for (const t of targets) {
      fs.copyFileSync(latestCss, path.join(distAssets, t));
      console.log(`[postbuild] Generated CSS alias: ${t} from ${cssFiles[0]}`);
    }
  }

  if (jsFiles.length > 0) {
    jsFiles.sort((a, b) => fs.statSync(path.join(distAssets, b)).mtimeMs - fs.statSync(path.join(distAssets, a)).mtimeMs);
    const latestJs = path.join(distAssets, jsFiles[0]);
    const targets = ['index-dHcdj4Jq.js', 'index.js'];
    for (const t of targets) {
      fs.copyFileSync(latestJs, path.join(distAssets, t));
      console.log(`[postbuild] Generated JS alias: ${t} from ${jsFiles[0]}`);
    }
  }
}
