import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

const workflowDir = '.github/workflows'
const files = await readdir(workflowDir, { recursive: true, withFileTypes: true })
const violations = []
for (const file of files) {
  if (!file.isFile() || !/\.ya?ml$/.test(file.name)) continue
  const path = join(file.parentPath, file.name)
  const lines = (await readFile(path, 'utf8')).split(/\r?\n/)
  lines.forEach((line, index) => {
    const match = line.match(/^\s*(?:-\s+)?(?:uses|"uses"|'uses')\s*:\s*(.*)$/)
    if (!match) return
    const value = match[1]
    if (/^["']?\.\//.test(value)) return
    if (!/^(["']?)[^\s@#"'\x60]+@[a-fA-F0-9]{40}\1\s+#\s+v\d+\.\d+\.\d+\s*$/.test(value)) {
      violations.push(`${relative(workflowDir, path)}:${index + 1}: ${line.trim()}`)
    }
  })
}
if (violations.length) {
  console.error(`Unpinned workflow actions (${violations.length}):\n${violations.join('\n')}`)
  process.exitCode = 1
} else console.log('All workflow actions are pinned.')
