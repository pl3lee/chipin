// Checks JSX text, display props and calls, and core copy. Plain .ts files in the clients are outside this scan.
import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { decodeHTMLStrict } from "entities"
import ts from "typescript"
import { describe, expect, test } from "vitest"

const root = fileURLToPath(new URL("../../../", import.meta.url))

function glossaryRules() {
  const rules = new Map<
    string,
    { match: RegExp; reason: string; allowPhrase?: RegExp }
  >()
  let heading = ""
  const lines = readFileSync(join(root, "CONTEXT.md"), "utf8").split(/\r?\n/)
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.trim()
    const entry = line.match(/^\*\*(.+)\*\*:$/)
    if (entry?.[1]) heading = entry[1]
    if (!/^_Avoid/i.test(line)) continue

    const list = line.match(/^_Avoid_:\s+(.+)$/)?.[1]
    const terms = list
      ?.replace(/\([^()]*\)/g, "")
      .split(",")
      .map((term) => term.trim())
    if (
      !heading ||
      !terms ||
      terms.some((term) => !term || /[()]/.test(term))
    ) {
      throw new Error(
        `CONTEXT.md:${index + 1} has a malformed _Avoid_ line. Put a comma-separated list on one line under a glossary heading.`
      )
    }
    if (line.endsWith("(prose only)")) continue

    for (const term of terms) {
      const key = term.toLowerCase()
      const pattern = term
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replaceAll(" ", "[\\s-]")
      rules.set(key, {
        match: new RegExp(String.raw`\b${pattern}s?\b`, "i"),
        reason: `Use ${heading}.`,
        // The UX spec uses "exchange rate" for the rate itself.
        allowPhrase: key === "exchange" ? /\bexchange rate\b/gi : undefined,
      })
    }
  }
  expect(
    rules.size,
    "CONTEXT.md must define at least 20 checked _Avoid_ terms"
  ).toBeGreaterThanOrEqual(20)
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
  "error",
  "footer",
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
  "retryLabel",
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

function countName(node: ts.Expression): string | undefined {
  if (ts.isIdentifier(node)) return node.text
  if (ts.isPropertyAccessExpression(node)) return node.name.text
  if (
    ts.isElementAccessExpression(node) &&
    ts.isStringLiteral(node.argumentExpression)
  ) {
    return node.argumentExpression.text
  }
}

function isCount(node: ts.Expression | undefined): boolean {
  return (
    !!node &&
    (ts.isNumericLiteral(node) ||
      /^(?:count|length|total|.*Count)$/.test(countName(node) ?? ""))
  )
}

const afterCount = /^\s*members\b/i
const literalMemberCount = /\b\d+(?:[.,]\d+)*\s+members\b/i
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

function isTopLevelConst(node: ts.Node): node is ts.VariableDeclaration {
  return (
    ts.isVariableDeclaration(node) &&
    ts.isVariableDeclarationList(node.parent) &&
    Boolean(node.parent.flags & ts.NodeFlags.Const) &&
    ts.isVariableStatement(node.parent.parent) &&
    ts.isSourceFile(node.parent.parent.parent)
  )
}

function isDisplayProperty(node: ts.Node): node is ts.PropertyAssignment {
  return (
    ts.isPropertyAssignment(node) &&
    (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
    displayProps.has(node.name.text)
  )
}

function coreCopy(node: ts.Node): Copy[] {
  if (
    isTopLevelConst(node) &&
    node.initializer &&
    (ts.isStringLiteralLike(node.initializer) ||
      ts.isTemplateExpression(node.initializer))
  ) {
    return textValues(node.initializer)
  }
  if (isDisplayProperty(node)) return textValues(node.initializer)
  if (ts.isReturnStatement(node)) return textValues(node.expression)
  if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) {
    return textValues(node.body)
  }
  return []
}

function visibleCopy(node: ts.Node): Copy[] {
  if (ts.isCallExpression(node)) {
    const callee = node.expression
    if (ts.isIdentifier(callee) && callee.text === "toast")
      return node.arguments.flatMap(textValues)
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression)
    ) {
      if (callee.expression.text === "toast")
        return node.arguments.flatMap(textValues)
      if (callee.expression.text === "Alert" && callee.name.text === "alert")
        return node.arguments.flatMap(textValues)
    }
  }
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
  return node.arguments
    .slice(1, 3)
    .flatMap(textValues)
    .some(({ text }) => /^members?$/i.test(text))
}

describe("glossary copy in web, mobile and core", () => {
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

      function report(
        node: ts.Node,
        term: string,
        reason: string,
        text: string
      ) {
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
          for (const { match, reason, allowPhrase } of rules) {
            const term = (
              allowPhrase ? copy.replace(allowPhrase, " ") : copy
            ).match(match)?.[0]
            if (term) report(node, term, reason, text)
          }
          if (countedMembers || literalMemberCount.test(text))
            report(node, "members", "Use people in count labels.", text)
        }
      }

      function visit(node: ts.Node) {
        check(node, core ? coreCopy(node) : visibleCopy(node))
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

    expect(violations.join("\n")).toBe("")
  })
})
