import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const webuiRoot = path.resolve(import.meta.dirname, '../..');
const baselinePath = path.join(webuiRoot, 'eslint-baseline.json');

const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
const baselineFiles = baseline.files ?? {};

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'manatan-eslint-'));
const reportPath = path.join(tmpDir, 'report.json');

try {
    const result = spawnSync(
        'npx',
        [
            'eslint',
            'src',
            '--ext',
            '.ts,.tsx,.js,.jsx',
            '--format',
            'json',
            '--output-file',
            reportPath,
        ],
        {
            cwd: webuiRoot,
            encoding: 'utf8',
            maxBuffer: 20 * 1024 * 1024,
        },
    );

    if (result.error) {
        console.error('Failed to run eslint:', result.error);
        process.exit(1);
    }

    if (!fs.existsSync(reportPath)) {
        console.error('eslint did not produce a JSON report:');
        if (result.stdout) console.error(result.stdout);
        if (result.stderr) console.error(result.stderr);
        process.exit(result.status ?? 1);
    }

    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    let totalErrors = 0;
    let totalWarnings = 0;
    const regressions = [];
    const currentByFile = new Map();

    for (const entry of report) {
        const relFile = path.relative(webuiRoot, entry.filePath).replace(/\\/g, '/');
        const errors = entry.errorCount ?? 0;
        const warnings = entry.warningCount ?? 0;
        totalErrors += errors;
        totalWarnings += warnings;
        if (errors > 0 || warnings > 0) {
            currentByFile.set(relFile, { errors, warnings });
        }

        const allowed = baselineFiles[relFile] ?? { errors: 0, warnings: 0 };
        if (errors > allowed.errors || warnings > allowed.warnings) {
            regressions.push({
                file: relFile,
                errors,
                warnings,
                allowed,
                messages: entry.messages ?? [],
            });
        }
    }

    const baselineErrors = Object.values(baselineFiles).reduce((sum, v) => sum + (v.errors ?? 0), 0);
    const baselineWarnings = Object.values(baselineFiles).reduce((sum, v) => sum + (v.warnings ?? 0), 0);
    console.log(
        `eslint baseline gate: ${totalErrors} errors, ${totalWarnings} warnings across ${currentByFile.size} files ` +
            `(baseline: ${baselineErrors} errors, ${baselineWarnings} warnings across ${Object.keys(baselineFiles).length} files)`,
    );

    if (regressions.length > 0) {
        console.error('\nESLint regressions detected (exceeding WebUI/eslint-baseline.json):');
        for (const reg of regressions.sort((a, b) => a.file.localeCompare(b.file))) {
            console.error(
                `  ${reg.file}: ${reg.errors} errors / ${reg.warnings} warnings ` +
                    `(baseline: ${reg.allowed.errors} errors / ${reg.allowed.warnings} warnings)`,
            );
            for (const msg of reg.messages.slice(0, 20)) {
                const sev = msg.severity === 2 ? 'error' : 'warning';
                console.error(`    ${msg.line}:${msg.column} ${sev} ${msg.message} (${msg.ruleId ?? 'parse'})`);
            }
            if (reg.messages.length > 20) {
                console.error(`    ... and ${reg.messages.length - 20} more`);
            }
        }
        process.exit(1);
    }
} finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
}
