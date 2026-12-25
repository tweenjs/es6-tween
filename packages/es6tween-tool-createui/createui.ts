/*!
 * @name createUi tool
 * @package es6tween-tool-createui
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 */
import { Easing, type EasingFunction } from 'es6-tween';

/** Value of an attribute; written with `setAttribute`, so stringified. */
type AttributeValue = string | number | boolean;

/** Attributes of an element, by name. */
type Attributes = Record<string, AttributeValue>;

/** Child of an element: a node, or text. */
type Child = Node | string | number;

/**
 * Entry of an easing family: an easing, or a factory of easings taking one
 * number (`Easing.Stepped.steps`).
 *
 * @param k - Progress within `0..1`, or the parameter of the factory
 * @returns The eased progress, or the easing
 */
type EasingEntry = (k: number) => number | EasingFunction;

/**
 * What the controls need from a tween. `Tween` and `Timeline` of `es6-tween`
 * satisfy it; controls of the optional methods are hidden when missing.
 */
export interface ControllableTween {
  /** Duration of one run in milliseconds */
  _duration: number;
  /** Number of repeats */
  _repeat: number;
  /** Plays back and forth */
  _yoyo: boolean;
  /** Plays backwards */
  _reversed: boolean;
  /** Resumes the tween. */
  play?(): unknown;
  /** Pauses the tween. */
  pause?(): unknown;
  /** Stops the tween. */
  stop?(): unknown;
  /** Restarts the tween. */
  restart?(): unknown;
  /**
   * Jumps to a time.
   *
   * @param time - Time in milliseconds
   */
  seek?(time: number): unknown;
  /**
   * Sets the direction.
   *
   * @param state - `true` to play backwards
   */
  reverse?(state: boolean): unknown;
  /**
   * Sets the back and forth mode.
   *
   * @param state - `true` to play back and forth
   */
  yoyo?(state: boolean): unknown;
  /**
   * Sets the duration.
   *
   * @param amount - Duration in milliseconds
   */
  duration(amount: number): unknown;
  /**
   * Sets the number of repeats.
   *
   * @param amount - Number of repeats
   */
  repeat(amount: number): unknown;
  /**
   * Sets the easing.
   *
   * @param easing - Easing function
   */
  easing(easing: EasingFunction): unknown;
}

/** Names of the button controls, which are also the methods they call. */
type ButtonAction = 'play' | 'pause' | 'stop' | 'restart';

/**
 * Creates an element.
 *
 * @param tag - Tag name
 * @param attrs - Attributes to set
 * @param childNodes - Children to append; strings and numbers become text
 * @returns The element
 */
const h = function (
  tag: string,
  attrs?: Attributes | null,
  childNodes?: Child[]
): HTMLElement {
  const el = document.createElement(tag);
  if (attrs) {
    for (const attr in attrs) {
      el.setAttribute(attr, String(attrs[attr]));
    }
  }
  if (childNodes) {
    for (const child of childNodes) {
      el.appendChild(
        typeof child === 'string' || typeof child === 'number'
          ? document.createTextNode(String(child))
          : child
      );
    }
  }
  return el;
};

/**
 * Creates a checkbox. The `checked` attribute is only written when set:
 * its mere presence checks the box, whatever its value.
 *
 * @param id - Id of the input
 * @param checked - Initial state
 * @returns The input
 */
const checkbox = function (id: string, checked: boolean): HTMLElement {
  const attrs: Attributes = { id, type: 'checkbox', value: checked };
  if (checked) {
    attrs.checked = true;
  }
  return h('input', attrs);
};

/**
 * Creates a button control.
 *
 * @param id - Id of the button, the action it triggers
 * @param icon - Font Awesome icon name
 * @returns The button
 */
const button = function (id: ButtonAction, icon: string): HTMLElement {
  return h('div', { class: 'button', id }, [h('i', { class: 'fa fa-' + icon })]);
};

/**
 * Length of the seek bar: every run when the repeat count is finite, one
 * run otherwise.
 *
 * @param duration - Duration of one run in milliseconds
 * @param repeat - Number of repeats
 * @returns The seekable time in milliseconds
 */
const seekRange = function (duration: number, repeat: number): number {
  return duration * (isFinite(repeat) ? repeat + 1 : 1);
};

/**
 * Builds the markup of the controls.
 *
 * @param tweenParams - Tween the initial values are read from
 * @returns The container of the controls
 */
const createUiElements = function (tweenParams: ControllableTween): HTMLElement {
  return h('div', { class: 'controls-container' }, [
    h('div', { class: 'controls' }, [
      button('play', 'play'),
      button('pause', 'pause'),
      button('stop', 'stop'),
      button('restart', 'refresh'),
      h('div', { id: 'seekDiv' }, [
        h('input', {
          type: 'range',
          id: 'seek',
          min: 0,
          max: seekRange(tweenParams._duration, tweenParams._repeat),
          value: 0
        })
      ]),
      h('div', { id: 'durationDiv' }, [
        h('input', {
          type: 'range',
          id: 'duration',
          min: 0,
          max: tweenParams._duration * 2,
          value: tweenParams._duration
        })
      ]),
      h('div', { id: 'easingDiv' }, [h('select', { id: 'easing' })]),
      h('div', { class: 'button', id: 'reverseDiv' }, [
        checkbox('reverse', tweenParams._reversed)
      ]),
      h('div', { class: 'button', id: 'yoyoDiv' }, [
        checkbox('yoyo', tweenParams._yoyo)
      ]),
      h('div', { id: 'repeatDiv' }, [
        h('input', { type: 'text', id: 'repeat', value: tweenParams._repeat })
      ])
    ])
  ]);
};

/**
 * Finds a control created by {@link createUiElements}.
 *
 * @typeParam E - Type of the control
 * @param ui - Container of the controls
 * @param id - Id of the control
 * @returns The control
 */
const control = function <E extends HTMLElement>(ui: HTMLElement, id: string): E {
  return ui.querySelector('#' + id) as E;
};

/**
 * Hides the wrapper of a control.
 *
 * @param element - The control
 */
const hideParent = function (element: HTMLElement): void {
  const parent = element.parentElement;
  if (parent) {
    parent.style.display = 'none';
  }
};

/**
 * Appends playback controls for a tween to a container: play, pause, stop,
 * restart, seek, duration, easing, reverse, yoyo and repeat.
 *
 * The markup expects the stylesheet `createui.css` of this package and the
 * Font Awesome icons.
 *
 * @param tween - Tween to control
 * @param container - Element the controls are appended to
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import { createUi } from 'es6tween-tool-createui';
 *
 * const tween = new Tween({ x: 0 }).to({ x: 100 }, 2000).start();
 * createUi(tween, document.body);
 * ```
 */
export function createUi(tween: ControllableTween, container: Element): void {
  const ui = createUiElements(tween);
  const controlButtons = Array.from(
    ui.querySelectorAll<HTMLElement>('.button')
  );
  const seek = control<HTMLInputElement>(ui, 'seek');
  const duration = control<HTMLInputElement>(ui, 'duration');
  const easing = control<HTMLSelectElement>(ui, 'easing');
  const repeat = control<HTMLInputElement>(ui, 'repeat');
  const yoyo = control<HTMLInputElement>(ui, 'yoyo');
  const reverse = control<HTMLInputElement>(ui, 'reverse');

  if (!tween.reverse) {
    hideParent(reverse);
  }
  if (!tween.seek) {
    hideParent(seek);
  }
  if (!tween.yoyo) {
    hideParent(yoyo);
  }
  container.appendChild(ui);
  for (const controlButton of controlButtons) {
    controlButton.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      return false;
    });
    const id = controlButton.id;
    if (id.indexOf('Div') !== -1) {
      continue;
    }
    const action = id as ButtonAction;
    if (!tween[action]) {
      controlButton.style.display = 'none';
      continue;
    }
    const _clickEvent = 'ontap' in controlButton ? 'tap' : 'click';
    controlButton.addEventListener(_clickEvent, function () {
      switch (action) {
        case 'pause':
          tween.pause?.();
          break;
        case 'play':
          tween.play?.();
          break;
        case 'stop':
          tween.stop?.();
          break;
        case 'restart':
          tween.restart?.();
          break;
      }
    });
  }

  // https://github.com/tweenjs/es6-tween/issues/36
  // It currently not works as excepted
  const onSeekChange = function (): void {
    tween.seek?.(parseInt(seek.value));
  };
  seek.addEventListener('input', onSeekChange);
  seek.addEventListener('change', onSeekChange);
  // Duration Change
  const onDurationChange = function (): void {
    tween.duration(+duration.value);
    seek.setAttribute(
      'max',
      String(seekRange(tween._duration, tween._repeat))
    );
  };
  duration.addEventListener('input', onDurationChange);
  duration.addEventListener('change', onDurationChange);
  // Without a prototype: a selected value such as `toString` finds nothing
  const _easingList = Object.create(null) as Record<string, EasingFunction>;
  const families: Record<string, Record<string, EasingEntry>> =
    Easing as unknown as Record<string, Record<string, EasingEntry>>;
  for (const family in families) {
    const _easingScope = families[family] as Record<string, EasingEntry>;
    for (const name in _easingScope) {
      const entry = _easingScope[name] as EasingEntry;
      let label = name;
      let _easing: EasingFunction;
      const probe = entry(0);
      if (typeof probe !== 'number') {
        _easing = entry(10) as EasingFunction;
        label += '=10';
      } else {
        _easing = entry as EasingFunction;
      }
      const easeOption = document.createElement('option');
      const easeType = family + '.' + label;
      easeOption.value = easeType;
      easeOption.textContent = easeType;
      easing.appendChild(easeOption);
      _easingList[easeType] = _easing;
    }
  }
  easing.addEventListener('change', function () {
    const selected = _easingList[easing.value];
    if (selected) {
      tween.easing(selected);
    }
  });
  yoyo.addEventListener('change', function () {
    tween.yoyo?.(yoyo.checked);
  });
  repeat.addEventListener('change', function () {
    const r = repeat.value;
    const _isFinite = r !== 'Infinity';
    const num = _isFinite ? parseInt(r) : Infinity;
    // Text without a number would set `NaN` repeats: keep the current count
    if (Number.isNaN(num)) {
      repeat.value = String(tween._repeat);
      return;
    }
    if (_isFinite) {
      seek.removeAttribute('disabled');
    } else {
      seek.setAttribute('disabled', 'true');
    }
    seek.setAttribute('max', String(seekRange(tween._duration, num)));
    tween.repeat(num);
  });
  reverse.addEventListener('change', function () {
    tween.reverse?.(reverse.checked);
  });
}

/** Script-tag builds expose the core as the global `TWEEN`. */
interface TweenGlobal {
  /** {@inheritDoc createUi} */
  createUi?: typeof createUi;
}

// Kept for script-tag usage: `TWEEN.createUi(tween, container)`
const globalTween: TweenGlobal | undefined = (
  globalThis as { TWEEN?: TweenGlobal }
).TWEEN;
if (globalTween && Object.isExtensible(globalTween)) {
  globalTween.createUi = createUi;
}

export default createUi;
