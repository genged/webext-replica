/**
 * May an edited case merge without a person? Its recording can't change (safe-pr-lib.ts), and CI
 * records the edited case in real Chrome and compares. So the calls it makes still measure the
 * same thing. What that comparison can't see is the case's options: `covers` and `coversOptions`
 * claim evidence, `ordering` widens normalization, `runs` decides how much agreement is enough.
 * Of those, only `freshProfile: true` may be added: it isolates the case, as #86 needed.
 */
import ts from 'typescript';

export function checkCaseEdit(path: string, before: string, after: string): string[] {
  const a = definitions(path, before);
  const b = definitions(path, after);
  if (!a || !b || a.length !== b.length) return [`${path}: can't compare the case's options`];
  const problems: string[] = [];
  a.forEach((old, i) => {
    for (const key of new Set([...Object.keys(old), ...Object.keys(b[i])])) {
      if (old[key] === b[i][key]) continue;
      if (key === 'freshProfile' && b[i][key] === 'freshProfile: true') continue;
      problems.push(`${path}: changes the case's ${key}`);
    }
  });
  return problems;
}

/** The name and options of each defineCase call, by property, as source without comments. */
function definitions(path: string, source: string): Record<string, string>[] | undefined {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const printer = ts.createPrinter({ removeComments: true });
  const print = (n: ts.Node) => printer.printNode(ts.EmitHint.Unspecified, n, file);
  const found: Record<string, string>[] = [];
  let readable = true;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'defineCase') {
      const [name, , options] = node.arguments;
      const entry: Record<string, string> = { name: name ? print(name) : '' };
      if (options && !ts.isObjectLiteralExpression(options)) readable = false;
      else {
        for (const p of options?.properties ?? []) {
          // A spread or a computed name could hold anything.
          if (!p.name || ts.isComputedPropertyName(p.name)) readable = false;
          else entry[p.name.getText(file)] = print(p);
        }
      }
      found.push(entry);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return readable && found.length ? found : undefined;
}
