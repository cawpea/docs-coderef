/**
 * Detection of fenced code blocks and inline code spans in markdown.
 */

export interface TextRange {
  start: number;
  end: number;
}

/**
 * Detect fenced code block ranges (sequences of 3 or more backticks, paired by length).
 * An unclosed fence extends to the end of the content.
 */
export function getFencedCodeRanges(content: string): TextRange[] {
  const ranges: TextRange[] = [];

  // Find all backtick sequences (3 or more consecutive backticks)
  const backtickSequences: { position: number; length: number }[] = [];
  let i = 0;

  while (i < content.length) {
    if (content[i] === '`') {
      const start = i;
      let count = 0;

      // Count consecutive backticks
      while (i < content.length && content[i] === '`') {
        count++;
        i++;
      }

      // Only consider sequences of 3 or more backticks as code block delimiters
      if (count >= 3) {
        backtickSequences.push({ position: start, length: count });
      }
    } else {
      i++;
    }
  }

  // Pair up backtick sequences with matching lengths
  const used = new Set<number>();

  for (let i = 0; i < backtickSequences.length; i++) {
    if (used.has(i)) continue;

    const opening = backtickSequences[i];

    // Find the next sequence with the same length
    for (let j = i + 1; j < backtickSequences.length; j++) {
      if (used.has(j)) continue;

      const closing = backtickSequences[j];

      if (opening.length === closing.length) {
        // Found a matching pair
        ranges.push({
          start: opening.position,
          end: closing.position + closing.length,
        });
        used.add(i);
        used.add(j);
        break;
      }
    }
  }

  // Handle unclosed code blocks (sequences without a matching pair)
  for (let i = 0; i < backtickSequences.length; i++) {
    if (!used.has(i)) {
      ranges.push({
        start: backtickSequences[i].position,
        end: content.length,
      });
    }
  }

  return ranges;
}

/**
 * Detect inline code ranges (single-backtick spans within one line).
 */
export function getInlineCodeRanges(content: string): TextRange[] {
  const ranges: TextRange[] = [];
  const inlineCodePattern = /`[^`\n]+?`/g;
  let match: RegExpExecArray | null;

  while ((match = inlineCodePattern.exec(content)) !== null) {
    ranges.push({
      start: match.index,
      end: match.index + match[0].length,
    });
  }

  return ranges;
}

/**
 * Detect code block and inline code ranges
 */
export function getCodeBlockRanges(content: string): TextRange[] {
  return [...getFencedCodeRanges(content), ...getInlineCodeRanges(content)];
}

/**
 * Check if position is inside any of the given ranges
 */
export function isInsideRanges(position: number, ranges: TextRange[]): boolean {
  return ranges.some((range) => position >= range.start && position < range.end);
}
