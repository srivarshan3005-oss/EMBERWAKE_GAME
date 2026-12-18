import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const sourceFiles = [];
const extensions = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json'];

function walk(directory, predicate, output = []) {
  if (!fs.existsSync(directory)) return output;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'coverage' || entry.name.startsWith('.git')) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(absolute, predicate, output);
    else if (predicate(absolute)) output.push(absolute);
  }
  return output;
}

function existsAsModule(basePath) {
  const normalized = basePath.replace(/[?#].*$/, '');
  const candidates = [normalized];
  if (!path.extname(normalized)) {
    for (const extension of extensions) candidates.push(`${normalized}${extension}`);
    for (const extension of extensions) candidates.push(path.join(normalized, `index${extension}`));
  } else if (normalized.endsWith('.js') || normalized.endsWith('.jsx')) {
    const withoutJs = normalized.replace(/\.jsx?$/, '');
    candidates.push(`${withoutJs}.ts`, `${withoutJs}.tsx`, `${withoutJs}.d.ts`);
  }
  return candidates.some((candidate) => fs.existsSync(candidate));
}

const requiredFiles = [
  'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', 'index.html',
  'src/main.ts', 'src/modules.ts', 'scripts/run.ps1', 'scripts/verify.ps1',
  'scripts/push-to-github.ps1', 'scripts/smoke.py', 'scripts/mobile-smoke.py', '.github/workflows/ci.yml',
  '.github/workflows/deploy.yml', 'docs/GAMEPLAY_INTEGRATION.md', 'docs/TEST_REPORT.md',
  'docs/FEATURE_REGISTRY.md', 'docs/MOBILE_TOUCH_CONTROLS.md', 'docs/multiplayer/DUO_COOP.md',
  'docs/multiplayer/COOP.md', 'server/index.mjs', 'server/lib/server.mjs', 'server/README.md',
];
for (const relative of requiredFiles) {
  if (!fs.existsSync(path.join(projectRoot, relative))) failures.push(`Required file missing: ${relative}`);
}

let packageJson;
let packageLock;
try {
  packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
  packageLock = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package-lock.json'), 'utf8'));
  if (packageJson.version !== packageLock.version || packageJson.version !== packageLock.packages?.['']?.version) {
    failures.push(`package.json (${packageJson.version}) and package-lock.json (${packageLock.version}/${packageLock.packages?.['']?.version}) versions differ.`);
  }
  if (!packageJson.scripts?.['check:integrity']) failures.push('package.json is missing the check:integrity script.');
} catch (error) {
  failures.push(`Unable to parse package metadata: ${error instanceof Error ? error.message : String(error)}`);
}

for (const absolute of walk(path.join(projectRoot, 'src'), (file) => /\.(ts|tsx|mts|cts)$/.test(file))) sourceFiles.push(absolute);
for (const absolute of walk(path.join(projectRoot, 'tests'), (file) => /\.(ts|tsx|mts|cts)$/.test(file))) sourceFiles.push(absolute);

let parserDiagnostics = 0;
let importCount = 0;
for (const absolute of sourceFiles) {
  const sourceText = fs.readFileSync(absolute, 'utf8');
  const source = ts.createSourceFile(absolute, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  for (const diagnostic of source.parseDiagnostics) {
    parserDiagnostics++;
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    failures.push(`TypeScript parse error ${path.relative(projectRoot, absolute)}: ${message}`);
  }
  const visit = (node) => {
    let specifier;
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specifier = node.moduleSpecifier.text;
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
      specifier = node.arguments[0].text;
    }
    if (specifier && (specifier.startsWith('.') || specifier.startsWith('@/'))) {
      importCount++;
      const basePath = specifier.startsWith('@/')
        ? path.join(projectRoot, 'src', specifier.slice(2))
        : path.resolve(path.dirname(absolute), specifier);
      if (!existsAsModule(basePath)) failures.push(`Unresolved local import ${path.relative(projectRoot, absolute)} -> ${specifier}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

const markdownFiles = walk(projectRoot, (file) => file.endsWith('.md'));
let markdownLinks = 0;
for (const absolute of markdownFiles) {
  const content = fs.readFileSync(absolute, 'utf8');
  const linkPattern = /\[[^\]]*\]\(([^)]+)\)/g;
  for (const match of content.matchAll(linkPattern)) {
    const raw = match[1].trim().replace(/^<|>$/g, '');
    const link = raw.split('#')[0].split('?')[0];
    if (!link || link.startsWith('#') || /^[a-z][a-z\d+.-]*:/i.test(link) || link.startsWith('//')) continue;
    markdownLinks++;
    const target = path.resolve(path.dirname(absolute), decodeURIComponent(link));
    if (!fs.existsSync(target)) failures.push(`Broken Markdown link ${path.relative(projectRoot, absolute)} -> ${raw}`);
  }
}

const localSecrets = walk(projectRoot, (file) => {
  const name = path.basename(file);
  return name === '.env' || (name.startsWith('.env.') && name !== '.env.example' && name !== '.env.sample');
});
for (const file of localSecrets) failures.push(`Local environment file must not be packaged: ${path.relative(projectRoot, file)}`);

const result = {
  version: packageJson?.version ?? 'unknown',
  sourceAndTestFiles: sourceFiles.length,
  markdownFiles: markdownFiles.length,
  localImportsChecked: importCount,
  markdownLinksChecked: markdownLinks,
  parserDiagnostics,
  failures,
};
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
if (failures.length) process.exitCode = 1;
