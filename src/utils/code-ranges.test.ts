import {
  getCodeBlockRanges,
  getFencedCodeRanges,
  getInlineCodeRanges,
  isInsideRanges,
} from '@/utils/code-ranges';

describe('code ranges', () => {
  const text = 'a `x` b\n```\ncode\n```\nc';

  it('separates fenced blocks from inline code', () => {
    const fenced = getFencedCodeRanges(text);
    const inline = getInlineCodeRanges(text);
    expect(fenced).toHaveLength(1);
    expect(text.slice(fenced[0].start, fenced[0].end)).toBe('```\ncode\n```');
    expect(text.slice(inline[0].start, inline[0].end)).toBe('`x`');
  });

  it('keeps the combined ranges used by CODE_REF', () => {
    expect(getCodeBlockRanges(text)).toEqual([
      ...getFencedCodeRanges(text),
      ...getInlineCodeRanges(text),
    ]);
  });

  it('treats an unclosed fence as running to the end', () => {
    const ranges = getFencedCodeRanges('a\n```\nb');
    expect(ranges).toEqual([{ start: 2, end: 7 }]);
    expect(isInsideRanges(6, ranges)).toBe(true);
    expect(isInsideRanges(0, ranges)).toBe(false);
  });
});
