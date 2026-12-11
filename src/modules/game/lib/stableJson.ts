/**
 * Content as the text of its file, the same every time for the same data: so that saving from the
 * editor changes a file only where a value changed, and `git diff` shows that and nothing else.
 *
 * Formatted as oxfmt formats JSON (two spaces, a newline at the end), so the gate never reformats
 * a saved file.
 */

/**
 * A number as a person would write it: arithmetic on a slider's steps can leave
 * 2.3000000000000003 where 2.3 was meant, and -0 where 0 was.
 */
function tidyNumber(value: number): number {
  const tidy = Number(value.toPrecision(12));

  return Object.is(tidy, -0) ? 0 : tidy;
}

/** Is `value` a plain object (not a list, not null)? */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * `value` with its numbers tidied and every object's keys in the order `like` has them (at any
 * depth; a list's items follow its first item), any key `like` lacks after those, in the order
 * `value` has it. Without `like`, the order is `value`'s own.
 */
export function tidyData(value: unknown, like?: unknown): unknown {
  if (typeof value === 'number') {
    return tidyNumber(value);
  }
  if (Array.isArray(value)) {
    const item = Array.isArray(like) ? like[0] : undefined;
    return value.map((each) => tidyData(each, item));
  }
  if (!isRecord(value)) {
    return value;
  }

  const shape = isRecord(like) ? like : {};
  const keys = [
    ...Object.keys(shape).filter((key) => key in value),
    ...Object.keys(value).filter((key) => !(key in shape)),
  ];

  return Object.fromEntries(keys.map((key) => [key, tidyData(value[key], shape[key])]));
}

/** Whether `a` and `b` hold the same data, whatever their keys' order and numbers' noise. */
export function sameData(a: unknown, b: unknown): boolean {
  return JSON.stringify(tidyData(a)) === JSON.stringify(tidyData(b, a));
}

/** `value` as the text of a JSON file, its keys in the order `like` has them (see `tidyData`). */
export function stableJson(value: unknown, like?: unknown): string {
  return `${JSON.stringify(tidyData(value, like), null, 2)}\n`;
}
