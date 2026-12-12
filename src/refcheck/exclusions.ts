/**
 * Apply `references.exclusions` to failing references.
 *
 * An exclusion applies only to a failure. One that removes no failure is reported as
 * unused (the reference was deleted, or the symbol exists again), so the list does not
 * silently go stale.
 */

import picomatch from 'picomatch';

import type { ReferenceExclusion } from '@/config';

import type { ExcludedFinding, Finding } from './types';

function matches(exclusion: ReferenceExclusion, finding: Finding): boolean {
  const reference = finding.reference;
  if (!reference) return false;

  if (exclusion.from !== undefined && !picomatch(exclusion.from, { dot: true })(reference.from)) {
    return false;
  }

  if (exclusion.ref !== undefined) {
    return reference.kind === 'anchor' && reference.target.id === exclusion.ref;
  }

  if (reference.kind !== 'symbol' || exclusion.target === undefined) return false;
  if (reference.target.symbol !== exclusion.symbol) return false;
  const isTarget = picomatch(exclusion.target, { dot: true });
  const written = reference.target.path ?? '';
  return reference.resolvedPath !== undefined
    ? isTarget(reference.resolvedPath)
    : isTarget(written);
}

export function applyExclusions(
  findings: Finding[],
  exclusions: ReferenceExclusion[]
): { findings: Finding[]; excluded: ExcludedFinding[]; unused: ReferenceExclusion[] } {
  const kept: Finding[] = [];
  const excluded: ExcludedFinding[] = [];
  const used = new Set<ReferenceExclusion>();

  for (const finding of findings) {
    const exclusion = exclusions.find((candidate) => matches(candidate, finding));
    if (exclusion) {
      excluded.push({ finding, exclusion });
      used.add(exclusion);
    } else {
      kept.push(finding);
    }
  }

  return {
    findings: kept,
    excluded,
    unused: exclusions.filter((exclusion) => !used.has(exclusion)),
  };
}
