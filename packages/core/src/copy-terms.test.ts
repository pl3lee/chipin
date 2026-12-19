// Checks JSX text, display props, and core copy constants. Plain .ts files in the clients are outside this scan.
import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { decodeHTMLStrict } from "entities"
import ts from "typescript"
import { expect, test } from "vitest"

const root = fileURLToPath(new URL("../../../", import.meta.url))

function glossaryRules() {
  const rules = new Map<string, { match: RegExp; reason: string }>()
  let heading = ""
  for (const line of readFileSync(join(root, "CONTEXT.md"), "utf8").split(
    /\r?\n/
  )) {
    const entry = line.match(/^\*\*(.+)\*\*:$/)
    if (entry?.[1]) heading = entry[1]
    if (!line.startsWith("_Avoid_:") || line.endsWith("(prose only)")) continue

    const terms = line
      .slice("_Avoid_:".length)
      .replace(/\([^)]*\)/g, "")
      .split(",")
    for (const item of terms) {
      const term = item.trim()
      const pattern = term
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replaceAll(" ", "[\\s-]")
      rules.set(term.toLowerCase(), {
        match: new RegExp(String.raw`\b${pattern}s?\b`, "i"),
        reason: `Use ${heading}.`,
      })
    }
  }
  return [...rules.values()]
}

const allowedPaths = [
  /(?:^|\/)(?:__tests__|__fixtures__|generated)(?:\/|$)|\.(?:test|spec)\.tsx?$/,
]
const legalCopy = new Set([
  "web/app/features/legal/privacy-policy.tsx", // Uses "user ID" and "complaints" in its privacy disclosures.
  "web/app/features/legal/terms-of-use.tsx", // Uses "Changes and contact" as a legal heading.
  "web/app/features/legal/support-page.tsx", // Uses "Contact" as a heading for support channels.
])

const displayProps = new Set([
  "accessibilityHint",
  "accessibilityLabel",
  "actionLabel",
  "allLabel",
  "alt",
  "aria-description",
  "aria-label",
  "backdropLabel",
  "badge",
  "body",
  "cancelLabel",
  "children",
  "confirmLabel",
  "dateError",
  "description",
  "detail",
  "displayName",
  "error",
  "footer",
  "fullName",
  "groupName",
  "header",
  "heading",
  "hint",
  "inputLabel",
  "label",
  "message",
  "meta",
  "note",
  "notice",
  "placeholder",
  "prefix",
  "previewError",
  "removeLabel",
  "reportedName",
  "retryLabel",
  "signedInAs",
  "submitLabel",
  "subtitle",
  "suffix",
  "title",
])

function sourceFiles(directory: string, extension: RegExp): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    const name = relative(root, path)
    if (
      legalCopy.has(name) ||
      allowedPaths.some((pattern) => pattern.test(name))
    ) {
      return []
    }
    if (entry.isDirectory()) return sourceFiles(path, extension)
    return extension.test(entry.name) ? [path] : []
  })
}

function isCount(node: ts.Expression | undefined): boolean {
  if (!node) return false
  if (ts.isNumericLiteral(node)) return true
  const name = ts.isPropertyAccessExpression(node)
    ? node.name
    : ts.isElementAccessExpression(node) &&
        ts.isStringLiteral(node.argumentExpression)
      ? node.argumentExpression
      : node
  return (
    (ts.isIdentifier(name) || (name !== node && ts.isStringLiteral(name))) &&
    /^(?:count|length|total|.*Count)$/.test(name.text)
  )
}

const afterCount = /^\s*members\b/i
type Copy = { text: string; countedMembers?: boolean }

function textValues(node: ts.Expression | undefined): Copy[] {
  if (!node) return []
  if (ts.isStringLiteralLike(node)) return [{ text: node.text }]
  if (ts.isTemplateExpression(node)) {
    let text = node.head.text
    let countedMembers = false
    for (const { expression, literal } of node.templateSpans) {
      const count = isCount(expression)
      text += (count ? "{count}" : "{value}") + literal.text
      countedMembers ||= count && afterCount.test(literal.text)
    }
    return [{ text, countedMembers }]
  }
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    return textValues(node.expression)
  }
  if (ts.isConditionalExpression(node)) {
    return [...textValues(node.whenTrue), ...textValues(node.whenFalse)]
  }
  if (ts.isBinaryExpression(node)) {
    switch (node.operatorToken.kind) {
      case ts.SyntaxKind.AmpersandAmpersandToken:
        return textValues(node.right)
      case ts.SyntaxKind.BarBarToken:
      case ts.SyntaxKind.QuestionQuestionToken:
        return [...textValues(node.left), ...textValues(node.right)]
    }
  }
  return []
}

function constantCopy(node: ts.Expression): Copy[] {
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node))
    return constantCopy(node.expression)
  if (ts.isArrayLiteralExpression(node))
    return node.elements.flatMap(constantCopy)
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.flatMap((prop) =>
      ts.isPropertyAssignment(prop) ? constantCopy(prop.initializer) : []
    )
  }
  return textValues(node)
}

// Shared modules use these names for standalone copy and maps of display labels.
const coreCopyName =
  /(?:^(?:BALANCE_|TOTALS_LEGEND_|DISCARD_(?:GROUP|PROFILE)_)|_(?:ACTION|BADGE|BODY|BUTTON|COPY|DESCRIPTION|ERROR|FOOTER|LABELS?|LINE|MESSAGE|PILL|PREFIX|SENTENCE|SUFFIX|TITLE)$)/
const otherCoreCopy = new Set([
  "AGENT_SIGN_IN_INVALID_LINK",
  "INVITE_COPY_FAILED",
  "UNVERIFIED_CLIENT",
])
const coreDisplayFields = new Map([
  ["CURRENCY_OPTIONS", new Set(["label", "plural"])],
  ["GROUP_KINDS", new Set(["hint", "label"])],
  ["MCP_CLIENTS", new Set(["configPath", "label"])],
  ["OTHER_KIND", new Set(["hint", "label"])],
  ["TOTALS_PRESETS", new Set(["label"])],
])

function coreCopy(name: ts.BindingName, initializer: ts.Expression): Copy[] {
  if (!ts.isIdentifier(name)) return []
  if (coreCopyName.test(name.text) || otherCoreCopy.has(name.text))
    return constantCopy(initializer)

  const fields = coreDisplayFields.get(name.text)
  if (!fields) return []
  const items = ts.isArrayLiteralExpression(initializer)
    ? initializer.elements
    : [initializer]
  return items.flatMap((item) =>
    ts.isObjectLiteralExpression(item)
      ? item.properties.flatMap((prop) =>
          ts.isPropertyAssignment(prop) && fields.has(prop.name.getText())
            ? textValues(prop.initializer)
            : []
        )
      : []
  )
}

function visibleCopy(node: ts.Node): Copy[] {
  if (ts.isJsxAttribute(node) && displayProps.has(node.name.getText())) {
    const value = node.initializer
    if (!value) return []
    if (ts.isStringLiteral(value))
      return [{ text: decodeHTMLStrict(value.text) }]
    return ts.isJsxExpression(value) ? textValues(value.expression) : []
  }
  if (
    ts.isJsxText(node) ||
    (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent))
  ) {
    const parent = node.parent
    if (!ts.isJsxElement(parent) && !ts.isJsxFragment(parent)) return []
    const children = parent.children
    const previous = children[children.indexOf(node) - 1]
    const count =
      previous && ts.isJsxExpression(previous) && isCount(previous.expression)
    const values = ts.isJsxText(node)
      ? [{ text: decodeHTMLStrict(node.text) }]
      : textValues(node.expression)
    return count
      ? values.map(({ text, countedMembers }) => ({
          text: `{count}${text}`,
          countedMembers: countedMembers || afterCount.test(text),
        }))
      : values
  }
  return []
}

function pluralizesMembers(node: ts.Node): boolean {
  if (
    !ts.isCallExpression(node) ||
    !ts.isIdentifier(node.expression) ||
    node.expression.text !== "pluralize"
  )
    return false
  const [, singular, plural] = node.arguments
  return plural
    ? textValues(plural).some(({ text }) => /^members$/i.test(text))
    : textValues(singular).some(({ text }) => /^member$/i.test(text))
}

test("user-visible copy follows the ChipIn glossary", () => {
  const rules = glossaryRules()
  const files = [
    ...sourceFiles(join(root, "web/app"), /\.tsx$/),
    ...sourceFiles(join(root, "mobile/src"), /\.tsx$/),
    ...sourceFiles(join(root, "packages/core/src"), /\.ts$/),
  ].sort()
  const violations: string[] = []

  for (const path of files) {
    const source = ts.createSourceFile(
      path,
      readFileSync(path, "utf8"),
      ts.ScriptTarget.Latest,
      true
    )
    const core = relative(root, path).startsWith("packages/core/")

    function report(node: ts.Node, term: string, reason: string, text: string) {
      const { line } = source.getLineAndCharacterOfPosition(
        node.getStart(source)
      )
      violations.push(
        `${relative(root, path)}:${line + 1}: "${term}" — ${reason} [${text.trim()}]`
      )
    }

    function check(node: ts.Node, values: Copy[]) {
      for (const { text: value, countedMembers } of values) {
        const text = value.replace(/\s+/g, " ")
        // The API assigns this exact display name when a person deletes their account.
        const copy = text.trim() === "Deleted user" ? "" : text
        for (const { match, reason } of rules) {
          const term = copy.match(match)?.[0]
          if (term) report(node, term, reason, text)
        }
        if (countedMembers)
          report(node, "members", "Use people in count labels.", text)
      }
    }

    if (core) {
      for (const statement of source.statements) {
        if (
          !ts.isVariableStatement(statement) ||
          !(statement.declarationList.flags & ts.NodeFlags.Const)
        )
          continue
        for (const { name, initializer } of statement.declarationList
          .declarations) {
          if (initializer) check(initializer, coreCopy(name, initializer))
        }
      }
    } else {
      function visit(node: ts.Node) {
        check(node, visibleCopy(node))
        if (pluralizesMembers(node))
          report(
            node,
            "members",
            "Use people in count labels.",
            node.getText(source)
          )
        ts.forEachChild(node, visit)
      }

      visit(source)
    }
  }

  expect(violations.join("\n")).toBe("")
})
