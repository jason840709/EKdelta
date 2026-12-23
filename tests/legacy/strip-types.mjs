/* 把 TypeScript 的型別拿掉，還原成當初的 JavaScript 文字。
   不用編譯器的輸出，是因為 1.3.2 的測試會找特定的文字片段，排版不能變。 */
import ts from 'typescript';

export function stripTypes(text, name = 'module.ts') {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const cuts = [];
  const cut = (from, to) => cuts.push([from, to]);
  const cutType = (node, after) => cut(text.lastIndexOf(':', node.type.pos), node.type.end); // 連同前面的冒號
  const simple = (n) => ts.isIdentifier(n) || ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n) || ts.isCallExpression(n) || ts.isParenthesizedExpression(n) || n.kind === ts.SyntaxKind.ThisKeyword;
  const visit = (n) => {
    if (ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) { cut(n.getFullStart(), n.end); return; }
    if (ts.isPropertyDeclaration(n) && n.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) { cut(n.getFullStart(), n.end); return; }
    if (ts.isParenthesizedExpression(n) && ts.isAsExpression(n.expression)) {
      const inner = n.expression.expression;
      if (simple(inner)) { cut(n.getStart(), inner.getStart()); cut(inner.end, n.end); } else cut(inner.end, n.expression.end);
      visit(inner);
      return;
    }
    if (ts.isAsExpression(n) || ts.isSatisfiesExpression(n)) { cut(n.expression.end, n.end); visit(n.expression); return; }
    if (ts.isNonNullExpression(n)) { cut(n.expression.end, n.end); visit(n.expression); return; }
    if (n.typeParameters?.length) cut(n.typeParameters.pos - 1, n.typeParameters.end + 1);
    if ((ts.isCallExpression(n) || ts.isNewExpression(n)) && n.typeArguments?.length) cut(n.typeArguments.pos - 1, n.typeArguments.end + 1);
    if ((ts.isParameter(n) || ts.isPropertyDeclaration(n)) && n.questionToken) cut(n.questionToken.getStart(), n.questionToken.end);
    if (n.type && (ts.isParameter(n) || ts.isVariableDeclaration(n) || ts.isPropertyDeclaration(n) || ts.isFunctionLike(n))) cutType(n);
    if (ts.isPropertyDeclaration(n) || ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n))
      for (const m of n.modifiers ?? []) if ([ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ReadonlyKeyword, ts.SyntaxKind.PublicKeyword, ts.SyntaxKind.ProtectedKeyword].includes(m.kind)) cut(m.getStart(), m.end + 1);
    ts.forEachChild(n, (c) => { if (c !== n.type || ts.isVariableStatement(n)) visit(c); });
  };
  visit(file);
  let out = '', at = 0;
  for (const [from, to] of cuts.sort((a, b) => a[0] - b[0] || a[1] - b[1])) { if (from < at) { at = Math.max(at, to); continue; } out += text.slice(at, from); at = to; }
  return out + text.slice(at);
}
