import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import fs from 'fs'
import path from 'path'

// Dev-only: serves ../notion-snapshot at /__snapshot/ so the app can import it.
const SNAP_DIR = path.resolve(__dirname, '../notion-snapshot')
function snapshotReceiver(): Plugin {
  return {
    name: 'snapshot-receiver',
    configureServer(server) {
      server.middlewares.use('/__snapshot', (req, res) => {
        const name = decodeURIComponent((req.url || '/').slice(1)).replace(/\.\.+/g, '_')
        const p = path.join(SNAP_DIR, name)
        if (!fs.existsSync(p)) { res.statusCode = 404; return res.end() }
        fs.createReadStream(p).pipe(res)
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), snapshotReceiver()],
})
