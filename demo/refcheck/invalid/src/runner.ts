// The timeout is explained in `docs/design.md` の「Runs stop after 10 minutes」.
// Why there is no retry: @ref:c-no-retry
// Limits: `docs/design.md` §2 (the section number must exist)
export const TIMEOUT_MS = 10 * 60 * 1000;

export class Runner {
  start(): void {}
}

export function buildCommand(args: string[]): string {
  return args.join(' ');
}
