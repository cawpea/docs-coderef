/**
 * Position helpers for the reference check.
 */

export class TextPositions {
  private readonly starts: number[] = [0];

  constructor(private readonly text: string) {
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\n') this.starts.push(i + 1);
    }
  }

  /** 1-indexed line and column of an offset. */
  at(offset: number): { line: number; column: number } {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.starts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return { line: low + 1, column: offset - this.starts[low] + 1 };
  }

  /**
   * Offset where the paragraph containing `offset` starts (after the last blank line).
   */
  paragraphStart(offset: number): number {
    let line = this.at(offset).line - 1; // 0-indexed
    while (line > 0) {
      const start = this.starts[line - 1];
      const end = this.starts[line] - 1;
      if (this.text.slice(start, end).trim() === '') break;
      line--;
    }
    return this.starts[line];
  }
}

/** File extension including the dot, lower case. */
export function extensionOf(filePath: string): string {
  const slash = filePath.lastIndexOf('/');
  const dot = filePath.lastIndexOf('.');
  return dot > slash ? filePath.slice(dot).toLowerCase() : '';
}

/** Split into lines the way the checks count them (`\n` only). */
export function splitLines(text: string): string[] {
  return text.split('\n');
}
