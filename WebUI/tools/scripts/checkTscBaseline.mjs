import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const webuiRoot = path.resolve(import.meta.dirname, '../..');
const baselinePath = path.join(webuiRoot, 'tsc-baseline.json');

const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
const baselineFiles = baseline.files ?? {};

const result = spawnSync('npx', ['tsc', '--noEmit', '-p', 'tsconfig.json', '--pretty', 'false'], {
    cwd: webuiRoot,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
});

if (result.error) {
    console.error('Failed to run tsc:', result.error);
    process.exit(1);
}

const combinedOutput = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
const errorLineRegex = /^([^(]+)\(\d+,\d+\): error TS\d+:/;

const currentCounts = new Map();
const errorsByFile = new Map();
let totalCurrent = 0;

for (const rawLine of combinedOutput.split(/\r?\n/)) {
    const line = rawLine.trim();
    const match = line.match(errorLineRegex);
    if (!match) {
        continue;
    }
    const file = match[1].replace(/\\/g, '/');
    currentCounts.set(file, (currentCounts.get(file) ?? 0) + 1);
    if (!errorsByFile.has(file)) {
        errorsByFile.set(file, []);
    }
    errorsByFile.get(file).push(line);
    totalCurrent += 1;
}

if ((result.status ?? 0) !== 0 && totalCurrent === 0) {
    console.error('tsc failed without parseable TS error diagnostics:');
    console.error(combinedOutput);
    process.exit(result.status ?? 1);
}

const regressions = [];
for (const [file, count] of [...currentCounts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const allowed = baselineFiles[file] ?? 0;
    if (count > allowed) {
        regressions.push({ file, count, allowed });
    }
}

const totalBaseline = Object.values(baselineFiles).reduce((sum, n) => sum + n, 0);
console.log(`tsc baseline gate: ${totalCurrent} errors across ${currentCounts.size} files (baseline: ${totalBaseline} across ${Object.keys(baselineFiles).length} files)`);

if (regressions.length > 0) {
    console.error('\nTypeScript regressions detected (exceeding WebUI/tsc-baseline.json):');
    for (const { file, count, allowed } of regressions) {
        console.error(`  ${file}: ${count} errors (baseline: ${allowed})`);
        for (const errLine of errorsByFile.get(file) ?? []) {
            console.error(`    ${errLine}`);
        }
    }
    process.exit(1);
}

const improved = [];
for (const [file, allowed] of Object.entries(baselineFiles).sort(([a], [b]) => a.localeCompare(b))) {
    const count = currentCounts.get(file) ?? 0;
    if (count < allowed) {
        improved.push(`${file}: ${allowed} -> ${count}`);
    }
}
if (improved.length > 0) {
    console.log(`Files improved below baseline (${improved.length}):`);
    for (const entry of improved) {
        console.log(`  ${entry}`);
    }
}
