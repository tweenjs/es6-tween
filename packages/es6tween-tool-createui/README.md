# es6tween-tool-createui

# Usage

See [demo at here](https://codepen.io/dalisoft/pen/boBNaV)

```ts
import { Tween } from 'es6-tween';
import 'es6tween-plugin-attr';
import { createUi } from 'es6tween-tool-createui';

let tween = new Tween(document.querySelector('#myCircleSVG'), {
  attr: { r: 50 }
})
  .to({ attr: { r: 150 } }, 2000)
  .start();

createUi(tween, document.body);
```
