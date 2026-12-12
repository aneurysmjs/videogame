/**
 * Content as the text of its file, the same every time for the same data: so that saving from the
 * editor changes a file only where a value changed, and `git diff` shows that and nothing else.
 *
 * Formatted as oxfmt formats JSON (two spaces, a newline at the end, an object a key a line, a
 * short list of plain values on one line), so the gate never reformats a saved file.
 */

/** oxfmt's line width (`.oxfmtrc.json`). */
const WIDTH = 100;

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

/** Where a value is printed: its line's indent, the column it starts at, what follows it. */
interface Spot {
  indent: string;
  column: number;
  /** Characters after it on its line: 1 for the comma before the next item, else 0. */
  after: number;
}

/** A list on one line (`["a", "b"]`), or `null` for one that never is: it holds an object. */
function inLine(list: readonly unknown[]): string | null {
  const items: string[] = [];
  for (const item of list) {
    const text = Array.isArray(item)
      ? inLine(item)
      : isRecord(item)
        ? Object.keys(item).length === 0
          ? '{}'
          : null
        : JSON.stringify(item);
    if (text === null) {
      return null;
    }
    items.push(text);
  }

  return `[${items.join(', ')}]`;
}

/** A list of lists of more than one item each, which the formatter always breaks. */
function isTable(list: readonly unknown[]): boolean {
  return list.length > 1 && list.every((item) => Array.isArray(item) && item.length > 1);
}

/** Numbers, a line broken, are filled in: as many to a line as fit. */
function filled(list: readonly number[], indent: string): string {
  const lines: string[] = [];
  let line = '';
  list.forEach((value, at) => {
    const text = `${JSON.stringify(value)}${at < list.length - 1 ? ',' : ''}`;
    if (line === '') {
      line = text;
    } else if (indent.length + line.length + 1 + text.length <= WIDTH) {
      line = `${line} ${text}`;
    } else {
      lines.push(line);
      line = text;
    }
  });
  lines.push(line);

  return lines.map((each) => `${indent}${each}`).join('\n');
}

/** Items one under the other, `open` and `close` round them. */
function broken(items: readonly string[], { indent, open, close }: BrokenParams): string {
  return `${open}\n${items.join(',\n')}\n${indent}${close}`;
}

interface BrokenParams {
  indent: string;
  open: string;
  close: string;
}

/** `value` (tidied) as the formatter prints it at `spot`. */
function print(value: unknown, spot: Spot): string {
  const inner = `${spot.indent}  `;
  if (Array.isArray(value)) {
    const line = inLine(value);
    if (line !== null && !isTable(value) && spot.column + line.length + spot.after <= WIDTH) {
      return line;
    }
    if (value.length > 1 && value.every((item) => typeof item === 'number')) {
      return `[\n${filled(value as number[], inner)}\n${spot.indent}]`;
    }
    const items = value.map(
      (item, at) =>
        `${inner}${print(item, { indent: inner, column: inner.length, after: at < value.length - 1 ? 1 : 0 })}`,
    );
    return broken(items, { indent: spot.indent, open: '[', close: ']' });
  }
  if (isRecord(value)) {
    const keys = Object.keys(value).filter((key) => value[key] !== undefined);
    if (keys.length === 0) {
      return '{}';
    }
    const items = keys.map((key, at) => {
      const lead = `${inner}${JSON.stringify(key)}: `;
      const after = at < keys.length - 1 ? 1 : 0;
      return `${lead}${print(value[key], { indent: inner, column: lead.length, after })}`;
    });
    return broken(items, { indent: spot.indent, open: '{', close: '}' });
  }

  return JSON.stringify(value) ?? 'null';
}

/** `value` as the text of a JSON file, its keys in the order `like` has them (see `tidyData`). */
export function stableJson(value: unknown, like?: unknown): string {
  return `${print(tidyData(value, like), { indent: '', column: 0, after: 0 })}\n`;
}
