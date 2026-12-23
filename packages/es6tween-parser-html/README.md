# es6tween-parser-html

# Usage

```ts
import { parseJSON, type AnimationSheet } from 'es6tween-parser-html';

// Importing the module runs the animations declared with `anim-*` attributes.
// Animations can also be described in JSON, by CSS selector:
const sheet: AnimationSheet = {
  '#box': {
    from: { x: 0 },
    to: { x: 200 },
    opts: { duration: 1000, easing: 'Quadratic.InOut' },
    on: 'click'
  }
};

parseJSON(JSON.stringify(sheet));
```

# Attributes

- For all attributes on HTML will apply prefix `anim-`, like `anim-on="click"`.

- `from` - From values
- `to` - To values
- `opts` - Options (params/config)
- `on` - Event (when trigger?)
- `target` - Not animation itself, select target
