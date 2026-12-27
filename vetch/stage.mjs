// Keep opt-in artifacts out of the normal package, including npm pack.
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const cwd = 'vetch/target/package'
rmSync(cwd, { recursive: true, force: true })
mkdirSync(cwd, { recursive: true })
// The Mermaid frame build reads its pinned version under the package root.
// Share only the existing installation, including during npm prepare.
symlinkSync(fileURLToPath(new URL('../node_modules', import.meta.url)), cwd + '/node_modules', 'junction')
for (const path of [
  'styles',
  'docs',
  'README.md',
  'LICENSE',
  'tsconfig.json',
  'tsconfig.build.json',
  'src',
  'tests',
  'scripts',
]) {
  cpSync(path, cwd + '/' + path, { recursive: true })
}
// npm prepare runs a clean rebuild. Retain the generated modules on that
// path too, so a local tarball works exactly like this staged build.
const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
manifest.private = true
for (const name of Object.keys(manifest.scripts)) {
  if (name.includes(':vetch')) delete manifest.scripts[name]
}
manifest.scripts.postbuild = `node -e "require('node:fs').cpSync('src/generated','dist/generated',{recursive:true})"`
writeFileSync(cwd + '/package.json', JSON.stringify(manifest, null, 2) + '\n')

// Only the implementation module changes. The public exports, renderer,
// scanner, tests and TypeScript settings are the same in the two packages.
cpSync('vetch/stream-core.ts', cwd + '/src/stream-core.ts')
cpSync('vetch/generated', cwd + '/src/generated', { recursive: true })
for (const script of ['typecheck', 'build']) {
  execFileSync('npm', ['run', script], { cwd, stdio: 'inherit' })
}
