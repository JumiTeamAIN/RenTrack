import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

// Fingerprint versioned app code, not environment files, credentials, runtime data or dependencies.
export function sourceBuildId(root: string): string {
  const hash = createHash('sha256');
  function visit(relative: string) {
    const absolute = path.join(root, relative);
    const stats = statSync(absolute);
    if (stats.isDirectory()) {
      for (const name of readdirSync(absolute).sort()) {
        if (name.startsWith('.')) continue;
        visit(path.join(relative, name));
      }
    } else if (/\.(tsx?|jsx?|css|json|html)$/.test(relative)) {
      const bytes = readFileSync(absolute);
      hash.update(relative.replace(/\\/g, '/') + '\0' + bytes.length + '\0');
      hash.update(bytes);
    }
  }
  for (const entry of ['src', 'server', 'server.ts', 'vite.config.ts', 'package.json', 'index.html', 'public/registerSW.js', 'public/recover.html', 'public/recover-worker.js']) visit(entry);
  return hash.digest('hex').slice(0, 16);
}
