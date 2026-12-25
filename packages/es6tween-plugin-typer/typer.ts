/*!
 * @name Text Typer Plugin
 * @description Text ticker/typer animation for crazy things
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 */
import { Plugins, type TweenPlugin } from 'es6-tween';

/** Options of the `typer` property. */
export interface TyperOptions {
  /** Text to type */
  text?: string;
  /** Cursor character shown while typing; `_` by default */
  char?: string;
  /** Show a random character at the typing position; on by default */
  randomChars?: boolean;
}

/** Text to type, or options. */
export type TyperValue = string | TyperOptions;

/** What the typer plugin needs from, and keeps on, the tween. */
export interface TyperState {
  /** Element whose content is typed */
  node: HTMLElement;
  /** Target text */
  et: string;
  /** Cursor character */
  typet: string;
  /** Show random characters while typing */
  useRandomChars: boolean;
  /** Start text */
  st: string;
}

/** What the number plugin needs from, and keeps on, the tween. */
export interface NumberState {
  /** Element whose text is the number */
  node: HTMLElement;
  /** Start number */
  snv: number;
  /** Difference to the target number */
  env: number;
}

const charsRandom = String(
  '0~1!2@3#4$5%6^7&8*9(0)A-a_B=b+C[c{D]d}E;e:Gg|H/h?I,i<J.>j\'K"kLlMmNnOoPpQqRrSsTtUuVvWwYyXxZz'
);
/**
 * For each character of `charsRandom`: it is one of `<>:;`, the characters
 * the legacy `/([<>:;])+/g` filter matched.
 */
const isTagChar: boolean[] = Array.from(
  charsRandom,
  (c: string): boolean => c === '<' || c === '>' || c === ':' || c === ';'
);
/**
 * Replaces the `lastIndex` of the legacy global filter regex, shared by all
 * typer tweens: after a match the next test always failed (its search starts
 * past the end of the one-character string) and reset the state.
 */
let tagFilterArmed = false;

/**
 * Reads the options of a typer value.
 *
 * @param value - Text or options
 * @returns The options; `undefined` for plain text
 */
const options = (value: TyperValue | undefined): TyperOptions | undefined =>
  typeof value === 'object' && value !== null ? value : undefined;

/**
 * Reads a text given by the user.
 *
 * @param value - Value given as a text
 * @returns The text; `undefined` when the value is not a string or a number
 */
const asText = (value: unknown): string | undefined =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : undefined;

/**
 * Types the text of an element character by character.
 *
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-typer';
 *
 * new Tween(heading, { typer: '' }).to({ typer: 'Hello world' }, 2000).start();
 * ```
 */
export const typer: TweenPlugin<TyperState, TyperValue> = {
  /**
   * Resolves the start text, the target text and the options.
   *
   * @param s - Start text or options
   * @param e - Target text or options
   */
  init(s: TyperValue | undefined, e: TyperValue): void {
    const startOptions = options(s);
    const endOptions = options(e);
    this.typet =
      endOptions && endOptions.char !== undefined
        ? endOptions.char
        : startOptions && startOptions.char !== undefined
          ? startOptions.char
          : '_';
    this.useRandomChars =
      startOptions && startOptions.randomChars !== undefined
        ? startOptions.randomChars
        : endOptions && endOptions.randomChars !== undefined
          ? endOptions.randomChars
          : true;
    this.st =
      (startOptions
        ? asText(startOptions.text)
        : typeof s === 'string'
          ? s
          : undefined) ?? this.node.innerHTML;
    // Without a target text (`{ char: '*' }`) the element keeps its text
    this.et = asText(endOptions ? endOptions.text : e) ?? this.st;
  },
  /**
   * Writes the partially typed text.
   *
   * @param _cv - Unused
   * @param _sv - Unused
   * @param _ev - Unused
   * @param v - Eased progress
   */
  update(
    _cv: TyperValue,
    _sv: TyperValue | undefined,
    _ev: TyperValue,
    v: number
  ): void {
    const s = this.st;
    const e = this.et;
    const isProgress = v < 1 && v > 0;
    const useRandomChars = this.useRandomChars && isProgress;
    const len = Math.max(s.length, e.length);
    const tlen = v * len;
    // `substr` truncates its arguments anyway; handing it an integer keeps
    // the engines on their integer fast path. NaN, infinities and values
    // beyond 32 bits are passed through unchanged, as `| 0` would alter them
    const at = tlen > -2147483648 && tlen < 2147483648 ? tlen | 0 : tlen;
    let index = 0;
    const dangle = isProgress
      ? charsRandom.charAt(
          (index = (charsRandom.length * Math.random()) | 0)
        )
      : '';
    const t = (tlen | 0) % 2 && isProgress ? this.typet : '';
    // Evaluated before the filter, as in the legacy expression: when it
    // throws, the filter state stays untouched
    const head = e.substr(0, at);
    let blocked = false;
    if (useRandomChars) {
      // Same answers as `/([<>:;])+/g.test(dangle)`, `lastIndex` included
      if (tagFilterArmed) {
        tagFilterArmed = false;
      } else {
        blocked = tagFilterArmed = isTagChar[index] === true;
      }
    }
    const type =
      head + (useRandomChars && !blocked ? dangle : '') + t + s.substr(at, len);
    this.node.innerHTML = type;
  }
};

/**
 * Counts the text of an element from one number to another.
 *
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-typer';
 *
 * new Tween(counter, { number: 0 }).to({ number: 100 }, 1000).start();
 * ```
 */
export const number: TweenPlugin<NumberState, number | string> = {
  /**
   * Parses the start and target numbers.
   *
   * @param s - Start number
   * @param e - Target number
   */
  init(s: number | string | undefined, e: number | string): void {
    this.snv = parseFloat(String(s));
    this.env = parseFloat(String(e)) - this.snv;
  },
  /**
   * Writes the current number as the text of the element.
   *
   * @param _cv - Unused
   * @param _sv - Unused
   * @param _ev - Unused
   * @param v - Eased progress
   */
  update(
    _cv: number | string,
    _sv: number | string | undefined,
    _ev: number | string,
    v: number
  ): void {
    this.node.textContent = String(this.snv + this.env * v);
  }
};

Plugins.typer = typer;
Plugins.number = number;

export default typer;
