import { readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { verifyPublicTracked } from '../../scripts/verify-public-tracked.mjs';
import { refuseOnNetwork } from '../../scripts/field-proxy-guard.mjs';
import { POLICY, POLICY_HEADER } from '../../scripts/content-policy.mjs';

const PUBLIC_JSON = '\0public-json:';

/**
 * A .json file that a module imports from the public folder (crafts.ts imports the hangar's one list,
 * public/models/hangar/hangar.json) is given its own module id and read from where it lies. The dev server prints
 * "Assets in public directory cannot be imported from JavaScript" for every import whose address starts with /public/;
 * under this id the address does not, and the id still ends in .json, so Vite's own JSON plugin makes the module
 * from the file's text as before (hangar-import-warning-one).
 */
function jsonFromPublic(): Plugin {
  let publicDir = '';
  return {
    name: 'albedian-json-from-public',
    enforce: 'pre',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    async resolveId(source, importer, options) {
      if (!publicDir || !importer || !source.endsWith('.json')) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!resolved || resolved.external) return null;
      const inside = path.relative(publicDir, resolved.id);
      if (inside === '' || inside.startsWith('..') || path.isAbsolute(inside)) return null;
      return PUBLIC_JSON + inside.split(path.sep).join('/');
    },
    load(id) {
      if (!id.startsWith(PUBLIC_JSON)) return null;
      const file = path.join(publicDir, id.slice(PUBLIC_JSON.length));
      this.addWatchFile(file);
      return readFileSync(file, 'utf8');
    },
  };
}

export default defineConfig({
  // verifyPublicTracked refuses a build while the public folder holds a file git does not track or a link;
  // jsonFromPublic serves a .json file a module imports from the public folder under an id of its own
  plugins: [jsonFromPublic(), verifyPublicTracked(), react()],
  resolve: {
    dedupe: ['three'],
  },
  optimizeDeps: {
    include: ['three', 'three/webgpu', 'three/tsl', '@sparkjsdev/spark'],
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.ALBEDIAN_API_TARGET?.trim() || 'http://127.0.0.1:8000',
        changeOrigin: true,
        // Refuses media discover, which lists data/uploads, to any client that is not this machine (pnpm field --lan)
        bypass: refuseOnNetwork,
      },
      // The music samples, from apps/web/spike/music/serveSources.mjs on this machine (pnpm field starts it), so the
      // laptop and a phone on the network fetch them from the app's own origin
      '/music-sources/': {
        target: process.env.ALBEDIAN_MUSIC_TARGET?.trim() || 'http://127.0.0.1:5199',
        changeOrigin: true,
        rewrite: (url) => url.slice('/music-sources'.length),
      },
    },
  },
  // The built app's content security policy, report-only (scripts/content-policy.mjs), on every answer of `vite
  // preview`, which `pnpm field --lan` serves the build with. The dev server sends none: its hot reload is no part of
  // the built app.
  preview: {
    headers: { [POLICY_HEADER]: POLICY },
  },
});
