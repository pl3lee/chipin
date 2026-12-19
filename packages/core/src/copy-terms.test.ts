import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"
import { expect, test } from "vitest"

const root = fileURLToPath(new URL("../../../", import.meta.url))

const bannedTerms = [
  ["user", "Use person, member, or placeholder as appropriate."],
  [
    "contact",
    "Use person or friend for someone in ChipIn, or say how to reach support.",
  ],
  ["onboarding wizard", "Use first run or describe the action directly."],
  ["tutorial", "Use first run or describe the action directly."],
  ["welcome tour", "Use first run or describe the action directly."],
  ["login method", "Use sign-in method."],
  ["OAuth flow", "Name the sign-in provider or describe the sign-in action."],
  ["OTP", "Use sign-in code."],
  ["magic code", "Use sign-in code."],
  ["one-time password", "Use sign-in code."],
  ["verification code", "Use sign-in code."],
  ["test user", "Use review account."],
  ["demo account", "Use review account."],
  ["admin account", "Use review account."],
  ["ghost", "Use placeholder."],
  ["guest", "Use placeholder."],
  ["dummy user", "Use placeholder."],
  ["private instance", "Use invite-only server."],
  ["closed beta", "Use invite-only server."],
  ["removed user", "Use deleted person."],
  ["anonymized account", "Use deleted person."],
  ["tombstone", "Use deleted person."],
  ["settlement transaction", "Use payment."],
  ["transfer record", "Use payment."],
] as const

const rules = bannedTerms.map(([term, reason]) => ({
  match: new RegExp(String.raw`\b${term}\b`, "i"),
  reason,
}))
const memberCount = /(?:\b\d+|\{count\})\s*(members)\b/i

const allowedPaths = [
  /(?:^|\/)(?:__tests__|__fixtures__|generated)\/|\.(?:test|spec)\.tsx?$/,
  /^web\/app\/features\/legal(?:\/|$)/, // Legal pages follow App Store privacy labels and legal wording.
]
const identifierAttributes =
  /^(?:className|id|key|name|nativeID|testID|data-[\w-]+|variant|autoComplete|textContentType)$/
const identifierProperties = new Set(["className", "variant", "testID"])

function sourceFiles(directory: string, extension: RegExp): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (allowedPaths.some((pattern) => pattern.test(relative(root, path)))) {
      return []
    }
    if (entry.isDirectory()) return sourceFiles(path, extension)
    return extension.test(entry.name) ? [path] : []
  })
}

function isIdentifier(node: ts.Node): boolean {
  for (let child = node; child.parent; child = child.parent) {
    const parent = child.parent
    if (ts.isJsxAttribute(parent)) {
      return identifierAttributes.test(parent.name.getText())
    }
    if (ts.isPropertyAssignment(parent)) {
      return (
        parent.name === child || identifierProperties.has(parent.name.getText())
      )
    }
    if (ts.isBindingElement(parent) && parent.initializer === child) {
      return identifierProperties.has(parent.name.getText())
    }
    if (
      ts.isCallExpression(parent) &&
      ts.isPropertyAccessExpression(parent.expression) &&
      parent.expression.expression.getText() === "request.headers" &&
      parent.expression.name.text === "get" &&
      parent.arguments[0] === child
    ) {
      return true
    }
    if (
      ts.isImportDeclaration(parent) ||
      ts.isExportDeclaration(parent) ||
      ts.isLiteralTypeNode(parent) ||
      (ts.isCaseClause(parent) && parent.expression === child) ||
      (ts.isElementAccessExpression(parent) &&
        parent.argumentExpression === child)
    ) {
      return true
    }
    if (ts.isBinaryExpression(parent)) {
      const equality = parent.operatorToken.kind
      if (
        equality === ts.SyntaxKind.EqualsEqualsToken ||
        equality === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        equality === ts.SyntaxKind.ExclamationEqualsToken ||
        equality === ts.SyntaxKind.ExclamationEqualsEqualsToken
      ) {
        return true
      }
    }
  }
  return false
}

function copyText(node: ts.Node): string | undefined {
  if (ts.isTemplateExpression(node)) {
    if (isIdentifier(node)) return undefined
    return (
      node.head.text +
      node.templateSpans.map((span) => `{count}${span.literal.text}`).join("")
    )
  }
  if (ts.isJsxText(node)) {
    const siblings = node.parent.children
    const previous = siblings[siblings.indexOf(node) - 1]
    return (
      (previous && ts.isJsxExpression(previous) ? "{count}" : "") + node.text
    )
  }
  if (!ts.isStringLiteralLike(node) || isIdentifier(node)) return undefined
  if (
    ts.isCallExpression(node.parent) &&
    node.parent.expression.getText() === "pluralize" &&
    node.parent.arguments.slice(1).some((argument) => argument === node)
  ) {
    return `{count} ${node.text}`
  }
  return node.text
}

test("user-visible copy follows the ChipIn glossary", () => {
  const files = [
    ...sourceFiles(join(root, "web/app"), /\.tsx$/),
    ...sourceFiles(join(root, "mobile/src"), /\.tsx$/),
    ...sourceFiles(join(root, "packages/core/src"), /\.tsx?$/),
  ].sort()
  const violations: string[] = []

  for (const path of files) {
    const source = ts.createSourceFile(
      path,
      readFileSync(path, "utf8"),
      ts.ScriptTarget.Latest,
      true
    )

    function visit(node: ts.Node) {
      const text = copyText(node)?.replace(/\s+/g, " ")
      if (text) {
        // This is the display name assigned by the API to a deleted account.
        const copy = text.replace(/\bDeleted user\b/gi, "")
        const matches: { term: string; reason: string }[] = rules.flatMap(
          ({ match, reason }) => {
            const term = copy.match(match)?.[0]
            return term ? [{ term, reason }] : []
          }
        )
        const countLabel = copy.match(memberCount)?.[1]
        if (countLabel) {
          matches.push({
            term: countLabel,
            reason: "Use people in count labels.",
          })
        }

        for (const { term, reason } of matches) {
          const { line } = source.getLineAndCharacterOfPosition(
            node.getStart(source)
          )
          violations.push(
            `${relative(root, path)}:${line + 1}: "${term}" — ${reason} [${text.trim()}]`
          )
        }
      }
      ts.forEachChild(node, visit)
    }

    visit(source)
  }

  expect(violations.join("\n")).toBe("")
})
