import {defineConfig} from 'tsup'
import {cloudDefines} from '../../packages/engine/cloud/buildDefines'

// Keepfin Server: plain Node, no Electron. The two workers sit beside it, where the host looks for them.
// Paths are from the repository root, where the npm scripts run.
export default defineConfig({
  entry: {server: 'apps/server/main.ts', worker: 'packages/engine/store/worker.ts', copiesWorker: 'packages/engine/copiesWorker.ts'},
  outDir: 'build/server',
  format: 'esm',
  target: 'node22',
  // tsup strips the node: prefix by default, which breaks prefix-only modules such as node:sqlite.
  removeNodeProtocol: false,
  external: ['ffmpeg-static', 'music-metadata', 'electron-updater', 'builder-util-runtime', 'ws'],
  clean: true,
  define: cloudDefines,
})
