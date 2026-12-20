import { readdir, readFile, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(scriptDir, '..')
const requireFromCore = createRequire(new URL('../packages/core/package.json', import.meta.url))
const ts = requireFromCore('typescript')

const sourceExtensions = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts'])
const excludedDirectories = new Set([
  '.cache',
  '.ccache',
  '.derived-data',
  '.dev-phone',
  '.expo',
  '.git',
  '.native',
  '.next',
  '.output',
  '.playwright-cli',
  '.pnpm-store',
  '.react-router',
  '.turbo',
  'android',
  'blob-report',
  'build',
  'coverage',
  'dist',
  'e2e-artifacts',
  'ios',
  'node_modules',
  'out',
  'playwright-report',
  'test-results',
  'vendor',
])
const message = 'React useEffect is banned; see docs/client-state.md.'

function isExcludedDirectory(name) {
  return (
    excludedDirectories.has(name) ||
    name.startsWith('.run') ||
    name.startsWith('.playwright-artifacts')
  )
}

function isSourceFile(path) {
  return sourceExtensions.has(extname(path).toLowerCase())
}

function isExcludedPath(path, excludedPaths) {
  return excludedPaths.some(
    (excludedPath) => path === excludedPath || path.startsWith(excludedPath + sep)
  )
}

async function collectSourceFiles(targetPath, excludedPaths) {
  if (isExcludedPath(targetPath, excludedPaths)) return []
  const info = await stat(targetPath)
  if (info.isFile()) return isSourceFile(targetPath) ? [targetPath] : []
  if (!info.isDirectory() || isExcludedDirectory(basename(targetPath))) return []
  const files = []
  const entries = await readdir(targetPath, { withFileTypes: true })
  for (const entry of entries) {
    const path = join(targetPath, entry.name)
    if (entry.isDirectory()) {
      if (!isExcludedDirectory(entry.name)) {
        files.push(...(await collectSourceFiles(path, excludedPaths)))
      }
    } else if (entry.isFile() && isSourceFile(entry.name)) {
      files.push(path)
    }
  }
  return files
}

function staticString(node) {
  let current = node
  while (
    current &&
    (ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isNonNullExpression(current))
  ) {
    current = current.expression
  }
  if (current && (ts.isStringLiteral(current) || ts.isNoSubstitutionTemplateLiteral(current))) {
    return current.text
  }
  return undefined
}

function literalPropertyName(node) {
  if (!node) return undefined
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isComputedPropertyName(node)) return staticString(node.expression)
  return undefined
}

function isAssignmentPattern(node) {
  let current = node
  while (current.parent) {
    const parent = current.parent
    if (
      ts.isParenthesizedExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isTypeAssertionExpression(parent) ||
      ts.isSatisfiesExpression(parent) ||
      ts.isNonNullExpression(parent)
    ) {
      current = parent
      continue
    }
    if (
      ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      parent.left === current
    ) {
      return true
    }
    if (
      ts.isPropertyAssignment(parent) ||
      ts.isArrayLiteralExpression(parent) ||
      ts.isObjectLiteralExpression(parent)
    ) {
      current = parent
      continue
    }
    return false
  }
  return false
}

function isReactModule(specifier) {
  return (
    typeof specifier === 'string' &&
    (specifier === 'react' ||
      specifier.startsWith('react/') ||
      specifier === 'preact' ||
      specifier.startsWith('preact/'))
  )
}

function checkSourceFile(sourceFile, file, violations) {
  function report(node) {
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
    violations.push({
      file,
      line: line + 1,
      column: character + 1,
      message,
    })
  }

  function visit(node) {
    if (ts.isIdentifier(node) && node.text === 'useEffect') report(node)

    if (ts.isElementAccessExpression(node) && staticString(node.argumentExpression) === 'useEffect') {
      report(node.argumentExpression)
    }

    if (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) {
      for (const nameNode of [node.propertyName, node.name]) {
        if (
          nameNode &&
          (ts.isStringLiteral(nameNode) || ts.isNoSubstitutionTemplateLiteral(nameNode)) &&
          nameNode.text === 'useEffect'
        ) {
          report(nameNode)
        }
      }
    }

    if (ts.isBindingElement(node) && literalPropertyName(node.propertyName) === 'useEffect') {
      report(node.propertyName)
    }

    if (
      ts.isPropertyAssignment(node) &&
      literalPropertyName(node.name) === 'useEffect' &&
      isAssignmentPattern(node)
    ) {
      report(node.name)
    }

    if (ts.isExportDeclaration(node) && isReactModule(staticString(node.moduleSpecifier))) {
      if (!node.exportClause || ts.isNamespaceExport(node.exportClause)) report(node)
    }

    ts.forEachChild(node, visit)
  }

  visit(sourceFile)
}

const args = process.argv.slice(2)
const targets = []
const excludedPaths = []
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--exclude') {
    const value = args[index + 1]
    if (!value) throw new Error('--exclude requires a path')
    excludedPaths.push(resolve(repoRoot, value))
    index += 1
  } else {
    targets.push(args[index])
  }
}
const roots = targets.length ? targets.map((target) => resolve(process.cwd(), target)) : [repoRoot]

const files = []
for (const root of roots) {
  files.push(...(await collectSourceFiles(root, excludedPaths)))
}
files.sort()

const violations = []
for (const file of files) {
  const source = await readFile(file, 'utf8')
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  checkSourceFile(sourceFile, file, violations)
}

violations.sort((a, b) => {
  if (a.file !== b.file) return a.file.localeCompare(b.file)
  if (a.line !== b.line) return a.line - b.line
  return a.column - b.column
})

if (violations.length) {
  console.error(`React useEffect violations (${violations.length}):`)
  for (const violation of violations) {
    const relativePath = relative(repoRoot, violation.file)
    const path = relativePath.startsWith('..') ? violation.file : relativePath
    console.error(`${path}:${violation.line}:${violation.column}: ${violation.message}`)
  }
  process.exitCode = 1
} else {
  console.log('No React useEffect violations found.')
}
