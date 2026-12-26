import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/colorwork-studio/' : '/',
  plugins: [{
    name: 'knit-offline-shell',
    apply: 'build',
    enforce: 'post',
    generateBundle(_,bundle) {
      // Only the entry, lazy Studio and their static dependencies are needed.
      // PDF and OCR are separate, on-demand imports.
      const shell = new Set(['index.html','favicon.svg',
        'apple-touch-icon-152x152.png','apple-touch-icon-167x167.png','apple-touch-icon.png']);
      function include(file:string) {
        const chunk = bundle[file];
        if (shell.has(file) || chunk?.type !== 'chunk') return;
        shell.add(file);
        chunk.imports.forEach(include);
      }
      for (const file of Object.values(bundle)) {
        if (file.fileName.endsWith('.css')) shell.add(file.fileName);
        if (file.type === 'chunk' && (file.isEntry || file.name === 'Studio')) include(file.fileName);
      }
      const files = [...shell];
      const worker = readFileSync('scripts/knit-worker.js','utf8');
      const version = createHash('sha256').update(worker).update(JSON.stringify(files))
        .update(String(bundle['index.html']?.type === 'asset' ? bundle['index.html'].source : '')).digest('hex').slice(0,16);
      this.emitFile({type:'asset',fileName:'knit-worker.js',
        source:'const version = '+JSON.stringify(version)+', files = '+JSON.stringify(files)+';\n'+worker});
    },
  }],
}));
