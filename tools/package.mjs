// 把可加载的扩展目录打成一个 zip，用于 Release 附件
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'))
const dist = path.join(root, 'dist')
const name = `bilibili-collect-save-${manifest.version}`
const stage = path.join(dist, name)

// 只带扩展运行必需的文件，避免把测试和 node_modules 打进包里
const INCLUDE = ['manifest.json', 'src', 'icons', 'LICENSE', 'README.md', 'CHANGELOG.md']

fs.rmSync(dist, { recursive: true, force: true })
fs.mkdirSync(stage, { recursive: true })
for (const item of INCLUDE) {
  const from = path.join(root, item)
  if (!fs.existsSync(from)) continue
  fs.cpSync(from, path.join(stage, item), { recursive: true })
}

const zip = path.join(dist, `${name}.zip`)
if (process.platform === 'win32') {
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path '${stage}\*' -DestinationPath '${zip}' -Force`], { stdio: 'inherit' })
} else {
  execFileSync('zip', ['-r', zip, name], { cwd: dist, stdio: 'inherit' })
}

const size = (fs.statSync(zip).size / 1024).toFixed(1)
console.log(`已生成 ${path.relative(root, zip)} (${size} KB)`)
