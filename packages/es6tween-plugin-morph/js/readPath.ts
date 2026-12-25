import type { Point } from 'svg-points';

/** Commands of path data. */
const COMMANDS = /[MmLlHhVvCcSsQqTtAaZz]/g;

/** Number of numbers each command takes, by its upper-case letter. */
const COMMAND_LENGTHS: Readonly<Record<string, number>> = {
  A: 7,
  C: 6,
  H: 1,
  L: 2,
  M: 2,
  Q: 4,
  S: 4,
  T: 2,
  V: 1,
  Z: 0
};

/** A number as SVG writes it. Tried once per position: never backtracks far. */
const NUMBER = /[-+]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][-+]?[0-9]+)?/g;

/** Anything that is no part of a number and no separator. */
const NOT_NUMERIC = /[^-+.,eE0-9\s]/;

/** The next part of the numbers of an arc: a flag needs no separator. */
const ARC_FLAG = /[\s,]*([01])/y;

/** The next number of an arc. */
const ARC_NUMBER =
  /[\s,]*([-+]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][-+]?[0-9]+)?)/y;

/**
 * Reads the numbers of an arc whose flags are written without a separator,
 * such as `5 5 0 0110 20`.
 *
 * @param text - Text between two commands
 * @returns The numbers, or `null` when the text is not a list of arcs
 */
const readArcNumbers = (text: string): number[] | null => {
  const numbers: number[] = [];
  const end = text.trimEnd().length;
  let index = 0;
  while (index < end) {
    const place = numbers.length % 7;
    const pattern = place === 3 || place === 4 ? ARC_FLAG : ARC_NUMBER;
    pattern.lastIndex = index;
    const match = pattern.exec(text);
    if (!match) {
      return null;
    }
    numbers.push(Number(match[1]));
    index = pattern.lastIndex;
  }
  return numbers.length % 7 === 0 ? numbers : null;
};

/**
 * Tells whether the flags of a list of arcs are flags.
 *
 * @param numbers - Numbers of the arcs
 * @returns `true` when every arc is complete and its flags are `0` or `1`
 */
const hasArcFlags = (numbers: number[]): boolean => {
  if (numbers.length % 7 !== 0) {
    return false;
  }
  for (let i = 3; i < numbers.length; i += 7) {
    const large = numbers[i];
    const sweep = numbers[i + 1];
    if ((large !== 0 && large !== 1) || (sweep !== 0 && sweep !== 1)) {
      return false;
    }
  }
  return true;
};

/**
 * Reads the numbers behind a command.
 *
 * @param text - Text between two commands, not empty
 * @param isArc - Whether the command is an arc
 * @returns The numbers
 */
const readNumbers = (text: string, isArc: boolean): number[] => {
  if (NOT_NUMERIC.test(text)) {
    // Not path data: keep what can be read, as `svg-points` does
    return text
      .replace(/([0-9])-/g, '$1 -')
      .replace(/\.[0-9]+/g, '$& ')
      .trim()
      .split(/[ ,]+/)
      .map(parseFloat)
      .filter((value) => !Number.isNaN(value));
  }
  const numbers = (text.match(NUMBER) ?? []).map(Number);
  return isArc && !hasArcFlags(numbers)
    ? (readArcNumbers(text) ?? numbers)
    : numbers;
};

/**
 * The control point that continues a curve smoothly: the last control point
 * mirrored at the point the curve ended at.
 *
 * @param at - Coordinate the last curve ended at
 * @param control - Coordinate of its last control point
 * @returns The mirrored coordinate
 */
const mirror = (at: number, control: number): number =>
  at < control ? at - Math.abs(at - control) : at + Math.abs(at - control);

/**
 * Reads the points of path data, in time that grows with its length:
 * `svg-points` takes the numbers off the front of a list one by one, which
 * takes seconds for a detailed map.
 *
 * The points are those of `toPoints` of `svg-points`. Unlike there, numbers
 * may also be separated by tabs and line breaks, decimal numbers may have an
 * exponent, and the flags of an arc need no separator.
 *
 * @param d - Path data
 * @returns The points
 * @throws TypeError when there are no commands, or not the numbers for them
 * @example
 * ```ts
 * readPath('M0,0H10'); // [{ x: 0, y: 0, moveTo: true }, { x: 10, y: 0 }]
 * ```
 */
export const readPath = (d: string): Point[] => {
  // As in `svg-points`, text without commands is a TypeError
  const commands = d.match(COMMANDS) as RegExpMatchArray;
  const total = commands.length;
  const texts = d.split(COMMANDS).filter((text) => text.trim().length > 0);
  const points: Point[] = [];
  let next = 0;
  let start: Point | undefined;
  for (let i = 0; i < total; i++) {
    const command = commands[i] as string;
    const type = command.toUpperCase();
    const size = COMMAND_LENGTHS[type] as number;
    let previous: Point | undefined = points[points.length - 1];
    let px = previous ? previous.x : 0;
    let py = previous ? previous.y : 0;
    if (size === 0) {
      const { x, y } = start as Point;
      if (px !== x || py !== y) {
        points.push({ x, y });
      }
      continue;
    }
    const values = readNumbers(texts[next++] as string, type === 'A');
    const isRelative = command !== type;
    // A missing number becomes `NaN` in the sums below
    for (let k = 0; k < values.length; k += size) {
      const dx = isRelative ? px : 0;
      const dy = isRelative ? py : 0;
      const last = k + size;
      const x =
        type === 'V' ? px : dx + (values[type === 'H' ? k : last - 2] as number);
      const y = type === 'H' ? py : dy + (values[last - 1] as number);
      let point: Point;
      if (type === 'M' && k === 0) {
        point = { x, y, moveTo: true };
        start = point;
      } else if (type === 'C') {
        point = {
          x,
          y,
          curve: {
            type: 'cubic',
            x1: dx + (values[k] as number),
            y1: dy + (values[k + 1] as number),
            x2: dx + (values[k + 2] as number),
            y2: dy + (values[k + 3] as number)
          }
        };
      } else if (type === 'S') {
        const curve = previous?.curve;
        const isSmooth = curve?.type === 'cubic';
        point = {
          x,
          y,
          curve: {
            type: 'cubic',
            x1: isSmooth ? mirror(px, curve.x2) : px,
            y1: isSmooth ? mirror(py, curve.y2) : py,
            x2: dx + (values[k] as number),
            y2: dy + (values[k + 1] as number)
          }
        };
      } else if (type === 'Q') {
        point = {
          x,
          y,
          curve: {
            type: 'quadratic',
            x1: dx + (values[k] as number),
            y1: dy + (values[k + 1] as number)
          }
        };
      } else if (type === 'T') {
        const curve = previous?.curve;
        const isSmooth = curve?.type === 'quadratic';
        point = {
          x,
          y,
          curve: {
            type: 'quadratic',
            x1: isSmooth ? mirror(px, curve.x1) : px,
            y1: isSmooth ? mirror(py, curve.y1) : py
          }
        };
      } else if (type === 'A') {
        point = {
          x,
          y,
          curve: {
            type: 'arc',
            rx: values[k] as number,
            ry: values[k + 1] as number,
            xAxisRotation: values[k + 2] as number,
            largeArcFlag: values[k + 3] as number,
            sweepFlag: values[k + 4] as number
          }
        };
      } else {
        point = { x, y };
      }
      points.push(point);
      previous = point;
      px = x;
      py = y;
    }
  }
  return points;
};
