/**
 * @name Executing Tweening via HTML Attribute and JSON Plugin
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 */

import {
  autoPlay,
  Easing,
  isRunning,
  Selector,
  Tween,
  type SelectorList,
  type TweenNode,
  type TweenOptions
} from 'es6-tween';

/** Values of a tween, as written in JSON. */
export type TweenValues = Record<string, unknown>;

/** Options of a tween, as written in JSON, before their values are parsed. */
export type RawOptions = Record<string, unknown>;

/** Animation of one selector in the JSON given to {@link parseJSON}. */
export interface AnimationDescription {
  /** Start values */
  from?: TweenValues | null;
  /** End values */
  to?: TweenValues | null;
  /** Options of the tween; strings are parsed as with `anim-opts` */
  opts?: RawOptions;
  /** Event of the selected elements that starts the tween */
  on?: string | null;
  /** Selector of the elements to animate instead of the selected ones */
  target?: string | null;
}

/** JSON given to {@link parseJSON}: animations by CSS selector. */
export type AnimationSheet = Record<string, AnimationDescription>;

/** Target of a tween: one node or a list of nodes. */
type Target = TweenNode | SelectorList;

/** Node that can start a tween on an event. */
type EventSource = TweenNode & Partial<Pick<EventTarget, 'addEventListener'>>;

if (!isRunning()) {
  autoPlay(true);
}

const AttrInfo = {
  from: 'anim-from',
  to: 'anim-to',
  opts: 'anim-opts',
  onEv: 'anim-on',
  targ: 'anim-target'
} as const;

/**
 * Resolves a dotted path (`"Quadratic.InOut"`) in an object.
 *
 * @param value - Dotted path
 * @param targ - Object to resolve the path in
 * @returns The value at the path; parts that do not exist are skipped, and
 * the object itself is returned when the first part does not exist
 */
const _parseDot = function (
  value: string,
  targ: Record<string, unknown>
): unknown {
  if (value.indexOf('.') !== -1) {
    const values = value.split('.');
    const t = values.shift() as string;
    if (targ[t] !== undefined) {
      return values.reduce(function (prev: unknown, curr: string): unknown {
        const next = (prev as Record<string, unknown>)[curr];
        return next !== undefined ? next : prev;
      }, targ[t]);
    }
    return targ;
  }
  return targ;
};

const JSONTypes: Record<string, number | boolean> = {
  Infinity: Infinity,
  true: true,
  false: false,
  NaN: NaN
};
const alphaTypes = /[A-Za-z]/;

/**
 * Parses an option written as a string: numbers, `Infinity`, booleans,
 * easing names (`"Quadratic.InOut"`) and comma separated lists of those.
 *
 * @param v - Raw value; anything but a string is returned unchanged
 * @returns The parsed value
 */
const getTypeFromString = function (v: unknown): unknown {
  if (typeof v !== 'string') {
    return v;
  }
  const known = JSONTypes[v];
  return known !== undefined
    ? known
    : !alphaTypes.test(v)
      ? parseFloat(v)
      : v.indexOf('.') !== -1 && v.indexOf(',') === -1
        ? v.indexOf('In') !== -1 || v.indexOf('Out') !== -1
          ? _parseDot(v, Easing as unknown as Record<string, unknown>)
          : v
        : v.indexOf(',') !== -1
          ? v.split(',').map(getTypeFromString)
          : v;
};

/**
 * Parses every option in place.
 *
 * @param opts - Raw options
 * @returns The same object, as tween options
 */
const parseOptions = function (opts: RawOptions): TweenOptions {
  for (const p in opts) {
    opts[p] = getTypeFromString(opts[p]);
  }
  return opts as TweenOptions;
};

/**
 * Tells whether a target is a list of nodes.
 *
 * @param target - Node or list of nodes
 * @returns `true` for lists
 */
const isList = (target: Target): target is SelectorList =>
  (target as Partial<SelectorList>).length !== undefined;

/**
 * Creates the tween of every target and starts it: at once, or when the
 * event fires on its source.
 *
 * @param elem - Node or nodes to animate
 * @param _from - Start values
 * @param _to - End values
 * @param _opts - Options of the tweens
 * @param originalTarget - Node or nodes listened to for the event; a list
 * is matched with the animated nodes by index
 * @param attrOn - Event that starts the tweens; they start at once when omitted
 */
const runTween = function (
  elem: Target | null | undefined,
  _from: TweenValues | null | undefined,
  _to: TweenValues | null | undefined,
  _opts: TweenOptions,
  originalTarget: Target | null | undefined,
  attrOn: string | null | undefined
): void {
  if (elem && isList(elem)) {
    for (let i = 0, len = elem.length; i < len; i++) {
      runTween(
        elem[i],
        _from,
        _to,
        _opts,
        originalTarget && isList(originalTarget)
          ? originalTarget[i]
          : originalTarget,
        attrOn
      );
    }
  } else {
    const tween = Tween.fromTo(elem, _from, _to || null, _opts);
    const source: EventSource | null | undefined =
      originalTarget && !isList(originalTarget) ? originalTarget : null;
    if (attrOn && source && source.addEventListener) {
      source.addEventListener(attrOn, function () {
        tween.start();
      });
    } else if (!attrOn) {
      tween.start();
    }
  }
};

/**
 * Parses the JSON of an attribute.
 *
 * @typeParam V - Shape of the parsed value
 * @param json - Content of the attribute
 * @returns The parsed value, or `null` when the attribute is missing
 */
const parseAttribute = function <V>(json: string | null): V | null {
  return json ? (JSON.parse(json) as V) : null;
};

/**
 * Runs the animations declared on the elements of the page with the
 * attributes `anim-from`, `anim-to`, `anim-opts`, `anim-on` and
 * `anim-target`. Called once when the module is imported.
 *
 * @example
 * ```html
 * <div anim-from='{"x": 0}' anim-to='{"x": 200}'
 *      anim-opts='{"duration": 1000, "easing": "Quadratic.InOut"}'
 *      anim-on="click"></div>
 * ```
 */
export function parseAttributes(): void {
  if (typeof document === 'undefined' || !document.querySelectorAll) {
    return;
  }
  const allElem = document.querySelectorAll('*');
  for (let i = 0, len = allElem.length; i < len; i++) {
    const originalTarget = allElem[i] as Element;
    const attrOn = originalTarget.getAttribute(AttrInfo.onEv);
    const attrTarget = originalTarget.getAttribute(AttrInfo.targ);

    const _from = parseAttribute<TweenValues>(
      originalTarget.getAttribute(AttrInfo.from)
    );
    const _to = parseAttribute<TweenValues>(
      originalTarget.getAttribute(AttrInfo.to)
    );
    const _opts =
      parseAttribute<RawOptions>(originalTarget.getAttribute(AttrInfo.opts)) ||
      {};

    if (!_from && !_to) {
      continue;
    }

    const elem: Target | null = attrTarget
      ? Selector(attrTarget, true)
      : originalTarget;
    runTween(elem, _from, _to, parseOptions(_opts), originalTarget, attrOn);
  }
}

parseAttributes();

/**
 * Runs the animations described by a JSON document: an object of
 * {@link AnimationDescription} by CSS selector.
 *
 * @param inputJSON - The JSON document
 * @example
 * ```ts
 * import { parseJSON } from 'es6tween-parser-html';
 *
 * parseJSON(`{
 *   "#box": {
 *     "from": { "x": 0 },
 *     "to": { "x": 200 },
 *     "opts": { "duration": 1000, "easing": "Quadratic.InOut" }
 *   }
 * }`);
 * ```
 */
export function parseJSON(inputJSON: string): void {
  if (typeof inputJSON !== 'string') {
    return;
  }
  const parsedJSON = JSON.parse(inputJSON) as AnimationSheet;
  for (const el in parsedJSON) {
    const item = parsedJSON[el] as AnimationDescription;
    const _from = item.from;
    const _to = item.to;
    const originalTarget = Selector(el, true);

    if (!_from && !_to) {
      continue;
    }

    const elem = item.target ? Selector(item.target, true) : originalTarget;

    runTween(
      elem,
      _from,
      _to,
      parseOptions(item.opts || {}),
      originalTarget,
      item.on
    );
  }
}
