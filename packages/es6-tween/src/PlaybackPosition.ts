/** Offset of a label: absolute milliseconds or relative like `"+=200"`. */
export type LabelOffset = number | string | null | undefined;

/**
 * Applies a sign to an amount exactly like `parseFloat(type + amount)` does,
 * without turning the number into a string and back.
 *
 * The text of a negative amount (or `NaN`) starts with a second sign or a
 * letter, which `parseFloat` rejects, so the result is `NaN`. `-0` prints as
 * `"0"`, so it is treated as `+0`.
 *
 * @param type - `"+"` or `"-"`
 * @param amount - Unsigned amount
 * @returns The signed amount, or `NaN`
 */
function signedAmount(type: '+' | '-', amount: number): number {
  if (amount < 0 || amount !== amount) {
    return NaN;
  }
  // `+ 0` turns `-0` into `+0`
  return type === '+' ? amount + 0 : -(amount + 0);
}

/**
 * Resolves the label at index `i`, shifted by `offset`.
 *
 * @param offsets - Times of the labels in milliseconds
 * @param i - Index of the label, `-1` when unknown
 * @param name - Label name
 * @param offset - Absolute offset, or a relative one using `+=`, `-=`, `*=`,
 * `/=` or `%=`
 * @returns The time of the label; `0` for an unknown label without a numeric
 * offset
 */
function resolveLabel(
  offsets: number[],
  i: number,
  name: string,
  offset: LabelOffset
): number {
  if (i !== -1 && name) {
    let currOffset = offsets[i] || 0;
    if (typeof offset === 'number') {
      currOffset = offset;
    } else if (typeof offset === 'string') {
      if (offset.indexOf('=') !== -1) {
        const type = offset.charAt(0);
        const amount = Number(offset.substr(2));
        if (type === '+' || type === '-') {
          currOffset += signedAmount(type, amount);
        } else if (type === '*') {
          currOffset *= amount;
        } else if (type === '/') {
          currOffset /= amount;
        } else if (type === '%') {
          currOffset *= amount / 100;
        }
      }
    }
    return currOffset;
  }
  return typeof offset === 'number' ? offset : 0;
}

/**
 * Resolves an unknown name holding an `=`, like `"intro+=200"`: splits it
 * into a label and a relative offset and resolves those.
 *
 * Kept out of `parseLabel` so that the common lookup stays small enough to be
 * inlined into its callers.
 *
 * @param labels - Label names
 * @param offsets - Times of the labels in milliseconds
 * @param name - The unknown name
 * @param equals - Index of the first `=` in `name`
 * @returns The time of the label; `0` for an unknown label
 */
function parseRelative(
  labels: string[],
  offsets: number[],
  name: string,
  equals: number
): number {
  let offset: string | null;
  if (equals > 0) {
    // The operator `rty` is the two characters ending at the first `=`,
    // e.g. `"+="`, and nothing before it can match it. The label and the
    // offset are what `name.split(rty)` would give: one match means
    // `[label, rest]`, more mean "no offset". Found by scanning the later `=`
    // signs instead of building the split list.
    const operator = name.charCodeAt(equals - 1);
    let next = name.indexOf('=', equals + 2);
    while (next !== -1 && name.charCodeAt(next - 1) !== operator) {
      next = name.indexOf('=', next + 1);
    }
    offset = next === -1 ? name.slice(equals - 1) : null;
    name = name.slice(0, equals - 1);
  } else {
    // `substr(-1, 2)` wraps around to the last character
    const rty = name.substr(-1, 2);
    const rt = name.split(rty);
    offset = rt.length === 2 ? rty + rt[1] : null;
    name = rt[0] ?? name;
  }
  return resolveLabel(offsets, labels.indexOf(name), name, offset);
}

/**
 * Named time positions ("labels") of a timeline.
 *
 * Labels and offsets are parallel lists: `offsets[i]` is the time in
 * milliseconds of `labels[i]`.
 */
export default class PlaybackPosition {
  /** Reserved; always `0` */
  totalTime: number;
  /** Label names */
  labels: string[];
  /** Time of each label in milliseconds, parallel to `labels` */
  offsets: number[];

  /**
   * Creates an empty set of labels.
   */
  constructor() {
    this.totalTime = 0;
    this.labels = [];
    this.offsets = [];
  }

  /**
   * Resolves a label to a time in milliseconds.
   *
   * @param name - Label name, optionally with a relative part: `"intro+=200"`
   * @param offset - Absolute offset, or a relative one using `+=`, `-=`, `*=`,
   * `/=` or `%=`
   * @returns The time of the label; `0` for an unknown label without a numeric
   * offset
   * @example
   * ```ts
   * position.addLabel('intro', 500);
   * position.parseLabel('intro+=200'); // 700
   * ```
   */
  parseLabel(name: string, offset?: LabelOffset): number {
    const { offsets, labels } = this;
    const i = labels.indexOf(name);
    if (i === -1 && !offset && typeof name === 'string') {
      const equals = name.indexOf('=');
      if (equals !== -1) {
        return parseRelative(labels, offsets, name, equals);
      }
    }
    return resolveLabel(offsets, i, name, offset);
  }

  /**
   * Adds a label.
   *
   * @param name - Label name
   * @param offset - Time in milliseconds, or an offset relative to an existing
   * label
   * @returns This instance
   */
  addLabel(name: string, offset?: LabelOffset): this {
    // A new name has nothing to be relative to itself, so a string offset such
    // as `"intro+=200"` names the label it starts from
    const value =
      typeof offset === 'string' && this.labels.indexOf(name) === -1
        ? this.parseLabel(offset) || 0
        : this.parseLabel(name, offset);
    this.labels.push(name);
    this.offsets.push(value);
    return this;
  }

  /**
   * Moves an existing label.
   *
   * @param name - Label name
   * @param offset - New time in milliseconds, or a relative offset
   * @returns This instance
   */
  setLabel(name: string, offset?: LabelOffset): this {
    const i = this.labels.indexOf(name);
    if (i !== -1) {
      // A known label resolves to a numeric offset as is
      const value =
        typeof offset === 'number' ? offset : this.parseLabel(name, offset);
      const { offsets } = this;
      // Like `splice(i, 1, value)` without the removed-items list: `offsets`
      // is public, so it may be shorter than `labels`, and then the value goes
      // to its end instead of leaving a hole
      if (i < offsets.length) {
        offsets[i] = value;
      } else {
        offsets.push(value);
      }
    }
    return this;
  }

  /**
   * Removes a label.
   *
   * @param name - Label name
   * @returns This instance
   */
  eraseLabel(name: string): this {
    const i = this.labels.indexOf(name);
    if (i !== -1) {
      this.labels.splice(i, 1);
      this.offsets.splice(i, 1);
    }
    return this;
  }
}
