## es6-tween physics

### Usage

```ts
import { spring, gravity, bezier, type SpringOptions } from 'es6tween-physics';

const options: SpringOptions = { friction: 300 };

tween.easing(spring()); // defaults
tween.easing(spring(options));
tween.easing(gravity({ bounciness: 600 }));

// Defaults can be changed for every later call
spring.defaults.frequency = 200;
```

Factories: `spring`, `bounce`, `gravity`, `forceWithGravity`, `bezier`,
`easeInOut`, `easeIn`, `easeOut`. The default export holds all of them, and
the script-tag build (`physics.min.js`) exposes it as the global `Physics`.

### API

Please [go-to here](http://dynamicsjs.com) for physics API usage, because i ported this from there

### License

MIT-License
