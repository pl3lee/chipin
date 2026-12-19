import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { isMap, isScalar, isSeq, LineCounter, parseDocument } from 'yaml'

const workflowDir = '.github/workflows'
const files = await readdir(workflowDir, { recursive: true, withFileTypes: true })
const violations = []
for (const file of files) {
  if (!file.isFile() || !/\.ya?ml$/.test(file.name)) continue
  const path = join(file.parentPath, file.name)
  const source = await readFile(path, 'utf8')
  const lines = source.split(/\r?\n/)
  const lineCounter = new LineCounter()
  const workflow = parseDocument(source, { lineCounter })
  if (workflow.errors.length) {
    throw new Error(`${path}: ${workflow.errors.map((error) => error.message).join('\n')}`)
  }

  function checkUses(node) {
    if (!isMap(node)) return
    const uses = node.items.find(({ key }) => isScalar(key) && key.value === 'uses')
    if (!uses) return
    const value = uses.value?.value
    if (typeof value === 'string' && value.startsWith('./')) return
    const { line } = lineCounter.linePos(uses.value?.range?.[0] ?? uses.key.range[0])
    const sourceLine = lines[line - 1]
    if (
      typeof value !== 'string' ||
      !/^[^\s@#"'\x60]+@[a-fA-F0-9]{40}$/.test(value) ||
      !/\s+#\s+v\d+\.\d+\.\d+\s*$/.test(sourceLine)
    ) {
      violations.push(`${relative(workflowDir, path)}:${line}: ${sourceLine.trim()}`)
    }
  }

  const jobs = workflow.get('jobs', true)
  if (!isMap(jobs)) continue
  for (const { value: job } of jobs.items) {
    if (!isMap(job)) continue
    checkUses(job)
    const steps = job.get('steps', true)
    if (isSeq(steps)) steps.items.forEach(checkUses)
  }
}
if (violations.length) {
  console.error(`Unpinned workflow actions (${violations.length}):\n${violations.join('\n')}`)
  console.error('Dependabot keeps pins current; pin to the SHA of a release tag.')
  process.exitCode = 1
} else console.log('All workflow actions are pinned.')
