#!/usr/bin/env node

/**
 * CLI for the reference check: are the things that references point to there?
 *
 * Usage:
 *   docs-coderef check            # Check with the configuration in .docs-coderefrc.json
 *   docs-coderef check --json     # Print the result as JSON
 *   docs-coderef check --verbose  # Also list passing references
 */

import { checkReferences } from '@/refcheck';
import type { Finding, RefCheckResult } from '@/refcheck';
import { msg } from '@/utils/message-formatter';

interface CliOptions {
  verbose: boolean;
  json: boolean;
}

function parseCliArgs(args: string[]): CliOptions {
  return {
    verbose: args.includes('--verbose') || args.includes('-v'),
    json: args.includes('--json'),
  };
}

function location(finding: Finding): string {
  if (finding.reference) {
    return `${finding.reference.from}:${finding.reference.line}:${finding.reference.column}`;
  }
  const first = finding.locations?.[0];
  return first ? `${first.path}:${first.line}` : '';
}

function printFinding(finding: Finding): void {
  console.log(`   ${msg.error(`${finding.code}: ${finding.message}`)}`);
  const raw = finding.reference ? ` ${finding.reference.raw}` : '';
  console.log(msg.context(`   ${location(finding)}${raw}`));
  for (const candidate of finding.candidates ?? []) {
    console.log(msg.context(`     candidate: ${candidate}`));
  }
  if (!finding.reference) {
    for (const loc of finding.locations ?? []) {
      console.log(msg.context(`     at: ${loc.path}:${loc.line}`));
    }
  } else {
    for (const loc of finding.locations ?? []) {
      console.log(msg.context(`     declared at: ${loc.path}:${loc.line}`));
    }
  }
}

function printResult(result: RefCheckResult, verbose: boolean): void {
  console.log(msg.file(`Scanned ${result.scanned.length} files`));
  console.log(msg.info(`Found ${result.references.length} references`));

  if (verbose) {
    for (const reference of result.references) {
      const resolved = reference.resolvedPath
        ? ` → ${reference.resolvedPath} (${reference.resolvedVia})`
        : '';
      console.log(
        msg.debug(
          `  ${reference.from}:${reference.line} [${reference.kind}] ${reference.raw}${resolved}`
        )
      );
    }
  }

  if (result.excluded.length > 0) {
    console.log(`\n${msg.warning(`Excluded ${result.excluded.length} failing references:`)}`);
    for (const { finding, exclusion } of result.excluded) {
      console.log(msg.context(`   ${location(finding)} ${finding.code}: ${finding.message}`));
      console.log(msg.context(`     reason: ${exclusion.reason}`));
    }
  }

  if (result.unusedExclusions.length > 0) {
    console.log(
      `\n${msg.warning(`${result.unusedExclusions.length} exclusions removed nothing:`)}`
    );
    for (const exclusion of result.unusedExclusions) {
      const what =
        exclusion.ref !== undefined
          ? `@ref:${exclusion.ref}`
          : `${exclusion.target ?? ''}#${exclusion.symbol ?? ''}`;
      console.log(msg.context(`   ${what} (reason: ${exclusion.reason})`));
    }
  }

  console.log('');
  if (result.findings.length === 0) {
    console.log(msg.success('All references point to things that exist!'));
    return;
  }

  console.log(msg.error(`Found ${result.findings.length} errors:`));
  const byFile = new Map<string, Finding[]>();
  for (const finding of result.findings) {
    const file = location(finding).split(':')[0];
    const list = byFile.get(file) ?? [];
    list.push(finding);
    byFile.set(file, list);
  }
  for (const [file, findings] of byFile) {
    console.log(`\n${msg.file(file)}:`);
    findings.forEach(printFinding);
  }
}

/**
 * Main CLI function. Exits with 1 when any reference fails (or the check cannot run).
 */
export function main(args: string[] = process.argv.slice(2)): void {
  const options = parseCliArgs(args);
  msg.setVerbose(options.verbose);

  let result: RefCheckResult;
  try {
    result = checkReferences({ config: { verbose: options.verbose } });
  } catch (error) {
    console.error(msg.error(`Error: ${error instanceof Error ? error.message : String(error)}`));
    process.exit(1);
  }

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printResult(result, options.verbose);
  }

  process.exit(result.findings.length === 0 ? 0 : 1);
}

// Run CLI if this file is executed directly
if (require.main === module) {
  main();
}
