/** Offset of a label: absolute milliseconds or relative like `"+=200"`. */
export type LabelOffset = number | string | null | undefined;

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
    let i = labels.indexOf(name);
    if (
      typeof name === 'string' &&
      name.indexOf('=') !== -1 &&
      !offset &&
      i === -1
    ) {
      const rty = name.substr(name.indexOf('=') - 1, 2);
      const rt = name.split(rty);
      offset = rt.length === 2 ? rty + rt[1] : null;
      name = rt[0] ?? name;
      i = labels.indexOf(name);
    }
    if (i !== -1 && name) {
      let currOffset = offsets[i] || 0;
      if (typeof offset === 'number') {
        currOffset = offset;
      } else if (typeof offset === 'string') {
        if (offset.indexOf('=') !== -1) {
          const type = offset.charAt(0);
          const amount = Number(offset.substr(2));
          if (type === '+' || type === '-') {
            currOffset += parseFloat(type + amount);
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
   * Adds a label.
   *
   * @param name - Label name
   * @param offset - Time in milliseconds, or an offset relative to an existing
   * label
   * @returns This instance
   */
  addLabel(name: string, offset?: LabelOffset): this {
    this.labels.push(name);
    this.offsets.push(this.parseLabel(name, offset));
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
      this.offsets.splice(i, 1, this.parseLabel(name, offset));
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
