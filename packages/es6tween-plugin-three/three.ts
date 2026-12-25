/*!
 * @name Three.js Plugin (but should work with `pixi` and `babylon`)
 * @description 3D Rendering engine plugin
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 */
import {
  Interpolator,
  Plugins,
  type InterpolatorFunction,
  type TweenPlugin
} from 'es6-tween';

/** Axis of a vector. */
type Axis = 'x' | 'y' | 'z';

/**
 * Value of an engine property or of a vector component: a number, a
 * relative string such as `"+=10"`, or a nested vector.
 */
export type EngineValue = EngineVector | number | string | undefined;

/** Vector-like object of a rendering engine, e.g. `mesh.position`. */
export interface EngineVector {
  x?: EngineValue;
  y?: EngineValue;
  z?: EngineValue;
  [component: string]: EngineValue;
}

/**
 * Bag of engine properties: vectors (`position`, `scale`, ...), plain
 * numbers (`rotation` in pixi) and flat shorthands (`positionX`, `scaleY`).
 */
export interface EngineProps {
  [property: string]: EngineValue;
}

/** Engines the plugin registers itself for. */
export type EngineName = 'pixi' | 'three' | 'babylon';

/** What the plugin needs from, and keeps on, the tween. */
export interface EngineState {
  /** Engine object the tween is bound to, if any */
  node: EngineProps | null | undefined;
  /** Object being tweened */
  object: EngineProps;
  /** Target values of the tween */
  _valuesEnd: EngineProps;
  /** Engine object that receives the values */
  target: EngineProps;
  /** Copy the interpolated values onto `target` on every frame */
  loop: boolean;
  /** Interpolates `startObject` towards the target values */
  _tweenObject: InterpolatorFunction<EngineProps>;
  /** Start values; updated in place by `_tweenObject` */
  startObject: EngineProps;
}

const scale = 'scale';

/**
 * Reads one component of a vector property.
 *
 * @param source - Bag of engine properties
 * @param prop - Name of the vector property
 * @param axis - Component to read
 * @returns The component, or `undefined` when the property is not a vector
 */
const component = (
  source: EngineProps | null | undefined,
  prop: string,
  axis: Axis
): EngineValue => {
  const vector = source ? source[prop] : undefined;
  // `typeof null` is `'object'` too
  return typeof vector === 'object' && vector !== null
    ? vector[axis]
    : undefined;
};

/**
 * Tells whether a property is set to something truthy.
 *
 * @param source - Bag of engine properties
 * @param prop - Name of the property
 * @returns `true` when the property holds a vector or a non-zero number
 */
const has = (source: EngineProps | null | undefined, prop: string): boolean =>
  !!source && !!source[prop];

/**
 * Tweens `position`, `rotation`, `scale`, `anchor` and `pivot` of three.js,
 * pixi and babylon objects, with support for flat shorthands such as
 * `positionX`.
 *
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-three';
 *
 * new Tween(mesh)
 *   .to({ three: { position: { x: 10, y: 5, z: 0 }, scale: { x: 2, y: 2, z: 2 } } }, 1000)
 *   .start();
 * ```
 */
export const engine: TweenPlugin<EngineState, EngineProps> = {
  /**
   * Collects start and target values of every supported property.
   *
   * @param start - Start values given under the plugin property
   * @param end - Target values given under the plugin property
   * @param property - Engine name the plugin was triggered by
   */
  init(
    start: EngineProps | undefined,
    given: EngineProps | null | undefined,
    property: string
  ): void {
    const t = this;
    // `three: null` asks for nothing
    const end: EngineProps = given || {};
    // A plain object given together with start values is not tweened by the
    // core: there is nothing to read, and no frame will ask for an update
    const object: EngineProps = t.object || {};
    let target: EngineProps;
    let vS: EngineProps;
    let _noLoopCall = true;
    const node = t.node;
    if (
      node &&
      typeof node === 'object' &&
      (node as { nodeType?: unknown }).nodeType === undefined
    ) {
      target = node;
      vS = object;
      _noLoopCall = false;
    } else {
      target = vS = object;
    }
    const vE = t._valuesEnd;
    const is3DEngine = property === 'three' || property === 'babylon';
    const _mainObject: EngineProps = {};
    const _startObject: EngineProps = {};

    /**
     * Resolves the target value of one component: flat shorthands first,
     * then the vectors of the target values, the object, the start values
     * and the engine object.
     *
     * @param prop - Name of the vector property
     * @param axis - Component to resolve
     * @param suffix - Suffix of the flat shorthand
     * @returns The target value of the component
     */
    const endComponent = (
      prop: string,
      axis: Axis,
      suffix: 'X' | 'Y' | 'Z'
    ): EngineValue => {
      const flat = prop + suffix;
      const fromVE = component(vE, prop, axis);
      const fromVS = component(vS, prop, axis);
      const fromStart = component(start, prop, axis);
      const fromTarget = component(target, prop, axis);
      return end[flat] !== undefined
        ? end[flat]
        : vE[flat] !== undefined
          ? vE[flat]
          : has(end, prop)
            ? component(end, prop, axis)
            : has(vE, prop) && fromVE !== undefined
              ? fromVE
              : has(vS, prop) && fromVS !== undefined
                ? fromVS
                : has(start, prop) && fromStart !== undefined
                  ? fromStart
                  : has(target, prop) && fromTarget !== undefined
                    ? fromTarget
                    : prop === scale
                      ? 1
                      : 0;
    };

    /**
     * Resolves the start value of one component: flat shorthand first, then
     * the vector of the object and of the engine object.
     *
     * @param prop - Name of the vector property
     * @param axis - Component to resolve
     * @param suffix - Suffix of the flat shorthand
     * @returns The start value of the component
     */
    const startComponent = (
      prop: string,
      axis: Axis,
      suffix: 'X' | 'Y' | 'Z'
    ): EngineValue => {
      const flat = prop + suffix;
      const fromVS = component(vS, prop, axis);
      const fromTarget = component(target, prop, axis);
      return vS[flat] !== undefined
        ? vS[flat]
        : has(vS, prop) && fromVS !== undefined
          ? fromVS
          : has(target, prop) && fromTarget !== undefined
            ? fromTarget
            : prop === scale
              ? 1
              : 0;
    };

    /**
     * Registers one engine property for tweening.
     *
     * @param prop - Name of the property
     * @param numeric - The property is a plain number rather than a vector
     */
    const _addSupport = function (prop: string, numeric: boolean): void {
      if (_mainObject[prop] === undefined) {
        if (numeric) {
          if (end[prop] !== undefined || vE[prop] !== undefined) {
            _mainObject[prop] =
              vE[prop] !== undefined
                ? vE[prop]
                : end[prop] !== undefined
                  ? end[prop]
                  : 0;
          }
        } else if (
          vE[prop + 'X'] !== undefined ||
          vE[prop + 'Y'] !== undefined ||
          vE[prop + 'Z'] !== undefined ||
          end[prop + 'X'] !== undefined ||
          end[prop + 'Y'] !== undefined ||
          end[prop + 'Z'] !== undefined ||
          (typeof vE[prop] === 'object' && !!vE[prop]) ||
          (typeof end[prop] === 'object' && !!end[prop])
        ) {
          const vector: EngineVector = {
            x: endComponent(prop, 'x', 'X'),
            y: endComponent(prop, 'y', 'Y')
          };
          if (is3DEngine) {
            vector.z = endComponent(prop, 'z', 'Z');
          }
          _mainObject[prop] = vector;
        }
      }
      if (_startObject[prop] === undefined && _mainObject[prop] !== undefined) {
        const isExistMainDirect =
          (start && prop + 'X' in start) ||
          (start && prop + 'Y' in start) ||
          (vS && prop + 'X' in vS) ||
          (vS && prop + 'Y' in vS);
        if (isExistMainDirect) {
          _startObject[prop] = {
            x: startComponent(prop, 'x', 'X'),
            y: startComponent(prop, 'y', 'Y'),
            z: startComponent(prop, 'z', 'Z')
          };
        } else {
          _startObject[prop] =
            start && start[prop] !== undefined
              ? start[prop]
              : vS[prop] !== undefined
                ? vS[prop]
                : target && target[prop]
                  ? target[prop]
                  : prop === scale
                    ? 1
                    : 0;
        }
      }
    };
    _addSupport('scale', false);
    _addSupport('anchor', false);
    _addSupport('pivot', false);
    _addSupport('position', false);
    _addSupport('rotation', !is3DEngine);

    this.target = target;
    let loop = !_noLoopCall;
    // The interpolator writes straight into vectors it shares with the target.
    // Plain numbers, and vectors of its own, must be copied over
    for (const p in _startObject) {
      if (typeof target[p] === 'number' || _startObject[p] !== target[p]) {
        loop = true;
      }
    }
    this.loop = loop;
    this._tweenObject = Interpolator(_startObject, _mainObject);
    this.startObject = _startObject;
  },
  /**
   * Interpolates the values and copies them onto the engine object.
   *
   * @param _currentValue - Unused
   * @param _start - Unused
   * @param _end - Unused
   * @param value - Eased progress
   */
  update(
    _currentValue: EngineProps,
    _start: EngineProps | undefined,
    _end: EngineProps,
    value: number
  ): void {
    const loop = this.loop;
    // The interpolator writes into its own copy of the start values: vectors
    // are shared with `startObject`, plain numbers are only in the result
    const call = this._tweenObject(value);
    if (loop) {
      const target = this.target;
      for (const p in call) {
        const callVal = call[p];
        const targ = target[p];
        if (typeof callVal === 'object' && typeof targ === 'object') {
          // A target vector may be `null`: nothing to write into
          for (const p2 in targ === null ? null : callVal) {
            // Component names come from user data: never reach a prototype
            if (
              p2 !== '__proto__' &&
              p2 !== 'constructor' &&
              p2 !== 'prototype'
            ) {
              targ[p2] = callVal[p2];
            }
          }
        } else if (typeof callVal === 'number' && typeof targ === 'number') {
          // Plain numbers, such as `rotation` in pixi
          target[p] = callVal;
        }
      }
    }
  }
};

Plugins.pixi = Plugins.three = Plugins.babylon = engine;

export default engine;
