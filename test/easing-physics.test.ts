/**
 * Characterisation tests of the easings: they pin down what the code does
 * today, including the known oddities named below.
 *
 * The physics easings are loaded from the built package (`bun run build`).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import Easing from '../packages/es6-tween/src/Easing.ts';

const dist = path.join(
  import.meta.dirname,
  '../packages/es6tween-physics/dist/physics.js'
);
const skip = !existsSync(dist) && 'Run `bun run build` first';

/** Progress values every easing is sampled at. */
const PROGRESS = [-0.25, 0, 0.1, 0.25, 0.3, 0.5, 0.6, 0.75, 0.9, 1, 1.25];

/**
 * Compares samples. The tolerance covers the last bit, in which the
 * `Math.pow` of different engines may differ.
 *
 * @param easing - Easing to sample
 * @param expected - Value at each entry of {@link PROGRESS}
 * @param name - Name shown on failure
 */
const check = (
  easing: (t: number) => number,
  expected: number[],
  name: string
): void => {
  PROGRESS.forEach((t, i) => {
    const actual = easing(t);
    const want = expected[i] as number;
    assert.ok(
      Object.is(actual, want) ||
        Math.abs(actual - want) <= 1e-12 * Math.max(1, Math.abs(want)),
      `${name}(${t}) is ${actual}, expected ${want}`
    );
  });
};

/** Samples of every easing of the core. */
const CORE: Record<string, number[]> = {
  'Linear.None': [-0.25, 0, 0.1, 0.25, 0.3, 0.5, 0.6, 0.75, 0.9, 1, 1.25],
  'Quadratic.In': [0.0625, 0, 0.010000000000000002, 0.0625, 0.09, 0.25, 0.36, 0.5625, 0.81, 1, 1.5625],
  'Quadratic.Out': [-0.5625, 0, 0.19, 0.4375, 0.51, 0.75, 0.84, 0.9375, 0.9900000000000001, 1, 0.9375],
  'Quadratic.InOut': [0.125, 0, 0.020000000000000004, 0.125, 0.18, 0.5, 0.6799999999999999, 0.875, 0.98, 1, 0.875],
  'Cubic.In': [-0.015625, 0, 0.0010000000000000002, 0.015625, 0.026999999999999996, 0.125, 0.21599999999999997, 0.421875, 0.7290000000000001, 1, 1.953125],
  'Cubic.Out': [-0.953125, 0, 0.2709999999999999, 0.578125, 0.657, 0.875, 0.9359999999999999, 0.984375, 0.999, 1, 1.015625],
  'Cubic.InOut': [-0.0625, 0, 0.004000000000000001, 0.0625, 0.10799999999999998, 0.5, 0.744, 0.9375, 0.996, 1, 1.0625],
  'Quartic.In': [0.00390625, 0, 0.00010000000000000002, 0.00390625, 0.0081, 0.0625, 0.1296, 0.31640625, 0.6561, 1, 2.44140625],
  'Quartic.Out': [-1.44140625, 0, 0.3438999999999999, 0.68359375, 0.7599, 0.9375, 0.9744, 0.99609375, 0.9999, 1, 0.99609375],
  'Quartic.InOut': [0.03125, 0, 0.0008000000000000001, 0.03125, 0.0648, 0.5, 0.7951999999999999, 0.96875, 0.9992, 1, 0.96875],
  'Quintic.In': [-0.0009765625, 0, 0.000010000000000000003, 0.0009765625, 0.0024299999999999994, 0.03125, 0.07775999999999998, 0.2373046875, 0.5904900000000001, 1, 3.0517578125],
  'Quintic.Out': [-2.0517578125, 0, 0.4095099999999998, 0.7626953125, 0.8319300000000001, 0.96875, 0.98976, 0.9990234375, 0.99999, 1, 1.0009765625],
  'Quintic.InOut': [-0.015625, 0, 0.00016000000000000004, 0.015625, 0.03887999999999999, 0.5, 0.8361599999999999, 0.984375, 0.99984, 1, 1.015625],
  'Sinusoidal.In': [0.07612046748871326, 0, 0.01231165940486223, 0.07612046748871326, 0.1089934758116321, 0.2928932188134524, 0.41221474770752686, 0.6173165676349102, 0.843565534959769, 0.9999999999999999, 1.3826834323650896],
  'Sinusoidal.Out': [-0.3826834323650898, 0, 0.15643446504023087, 0.3826834323650898, 0.45399049973954675, 0.7071067811865475, 0.8090169943749475, 0.9238795325112867, 0.9876883405951378, 1, 0.9238795325112867],
  'Sinusoidal.InOut': [0.1464466094067262, 0, 0.024471741852423234, 0.1464466094067262, 0.20610737385376343, 0.49999999999999994, 0.6545084971874737, 0.8535533905932737, 0.9755282581475768, 1, 0.8535533905932738],
  'Exponential.In': [0.00017263349150062197, 0, 0.0019531249999999998, 0.005524271728019903, 0.007812500000000002, 0.03125, 0.06249999999999999, 0.1767766952966369, 0.5000000000000001, 1, 5.656854249492381],
  'Exponential.Out': [-4.656854249492381, 0, 0.5, 0.8232233047033631, 0.875, 0.96875, 0.984375, 0.99447572827198, 0.998046875, 1, 0.9998273665084993],
  'Exponential.InOut': [0.0000152587890625, 0, 0.0019531249999999993, 0.015625, 0.031249999999999997, 0.5, 0.875, 0.984375, 0.998046875, 1, 0.9999847412109375],
  'Circular.In': [0.031754163448145745, 0, 0.005012562893380035, 0.031754163448145745, 0.04606079858305434, 0.1339745962155614, 0.19999999999999996, 0.3385621722338523, 0.5641101056459328, 1, NaN],
  'Circular.Out': [NaN, 0, 0.4358898943540673, 0.6614378277661477, 0.714142842854285, 0.8660254037844386, 0.916515138991168, 0.9682458365518543, 0.99498743710662, 1, 0.9682458365518543],
  'Circular.InOut': [0.0669872981077807, -0, 0.010102051443364402, 0.0669872981077807, 0.09999999999999998, 0.5, 0.7999999999999999, 0.9330127018922193, 0.9898979485566356, 1, 0.9330127018922193],
  'Elastic.In': [0.00012207031250000022, 0, 1.1959441397923372e-18, 0.003906250000000002, -3.827021247335479e-18, -4.403008748925139e-17, 0.0625, -0.12499999999999982, -6.0490147481772635e-16, 1, -4.000000000000006],
  'Elastic.Out': [5.000000000000001, 0, 1, 1.125, 1, 1, 1.015625, 0.99609375, 1, 1, 0.9998779296875],
  'Elastic.InOut': [-1.4949301747404214e-20, 0, 0.001953125, -2.2015043744625694e-17, 0.03125, 0.5, 1.125, 1, 0.998046875, 1, 1],
  'Back.In': [-0.1485609375, -0, -0.014314220000000002, -0.06413656250000001, -0.08019954000000001, -0.08769750000000004, -0.02902752000000009, 0.1825903124999999, 0.5911720199999999, 0.9999999999999998, 2.6178046874999996],
  'Back.Out': [-1.6178046874999996, 2.220446049250313e-16, 0.4088279800000001, 0.8174096875000001, 0.9071322600000002, 1.0876975, 1.09935168, 1.0641365625, 1.01431422, 1, 1.1485609375],
  'Back.InOut': [-0.54904553125, -0, -0.037518552000000004, -0.09968184375, -0.07883348399999998, 0.5, 0.9100742079999999, 1.09968184375, 1.0375185519999999, 1, 1.54904553125],
  'Bounce.In': [-0.6445312499999998, 0, 0.01187500000000008, 0.02734375, 0.06937499999999996, 0.234375, 0.09000000000000019, 0.52734375, 0.9243750000000001, 1, 0.52734375],
  'Bounce.Out': [0.47265625, 0, 0.07562500000000001, 0.47265625, 0.6806249999999999, 0.765625, 0.7725, 0.97265625, 0.9881249999999999, 1, 1.6445312499999998],
  'Bounce.InOut': [-1.1171875, 0, 0.030000000000000027, 0.1171875, 0.045000000000000095, 0.5, 0.6512499999999999, 0.8828125, 0.97, 1, 2.1171875],
  'Stepped.steps(1)': [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1],
  'Stepped.steps(4)': [-0.25, 0, 0, 0.25, 0.25, 0.5, 0.5, 0.75, 0.75, 1, 1.25],
  'Stepped.steps(0)': [NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN]
};

await test('Core easings keep their values', () => {
  const names: string[] = [];
  for (const [family, group] of Object.entries(Easing)) {
    if (family === 'Stepped') continue;
    for (const [variant, easing] of Object.entries(group)) {
      const name = `${family}.${variant}`;
      names.push(name);
      check(easing as (t: number) => number, CORE[name] as number[], name);
    }
  }
  for (const steps of [1, 4, 0]) {
    const name = `Stepped.steps(${steps})`;
    names.push(name);
    check(Easing.Stepped.steps(steps), CORE[name] as number[], name);
  }
  assert.deepEqual(names, Object.keys(CORE));
});

/** The built physics package. */
type Physics = typeof import('../packages/es6tween-physics/physics.ts');

/**
 * Loads the built physics package.
 *
 * @returns Its exports
 */
const load = async (): Promise<Physics> => (await import(dist)) as Physics;

await test('Physics easings keep their values', { skip }, async () => {
  const P = await load();
  const spring = P.spring();
  check(
    spring,
    [3.5794969173947733, 0, 0.9559765184157782, 1.2447125642905208, 1.0487912556594505, 0.9725960719546233, 1.0398478109106686, 0.9960439627511822, 0.9978491750720184, 1, 1.0024729152095333],
    'spring()'
  );
  assert.equal(!!spring.returnsToSelf, false, 'spring()');
  const springAnticipation = P.spring({ anticipationSize: 300, anticipationStrength: 200 });
  check(
    springAnticipation,
    [0.7416449452046365, 0, -0.10124878180044039, -0.05777645441651624, 0, 1.2464747536502976, 1.024787159680148, 0.9702284939767571, 1.0055117327688186, 1, 0.999730764611706],
    'spring(anticipation)'
  );
  assert.equal(!!springAnticipation.returnsToSelf, false, 'spring(anticipation)');
  const springFrequencyFriction = P.spring({ frequency: 500, friction: 350 });
  check(
    springFrequencyFriction,
    [-8.662112252723816, 0, 1.3181210352023853, 0.9030783415809558, 0.9791604011682453, 0.9916591509309646, 1.0022414663168169, 0.9994622499292246, 1.0000553249820052, 1, 1.0000089110263457],
    'spring(frequency, friction)'
  );
  assert.equal(!!springFrequencyFriction.returnsToSelf, false, 'spring(frequency, friction)');
  const bounce = P.bounce();
  check(
    bounce,
    [1.7946960812626704, 0.0007963267107332633, 0.6208284615960877, -0.17064956203985335, -0.22630003589126266, 0.07417720826239234, 0.017992051278409495, -0.015208771498466937, 0.002907644826962402, 0, 0.00024504063554481087],
    'bounce()'
  );
  assert.equal(!!bounce.returnsToSelf, true, 'bounce()');
  const bounceCustom = P.bounce({ frequency: 100, friction: 400 });
  check(
    bounceCustom,
    [-13.337797388408461, 0.0007963267107332633, 0.1641285504707282, 0.0633002174720885, 0.038264597873823435, 0.002363146308345777, 0.00016855572064236702, -0.00010055621877074562, -0.00001608779767586168, -0, 4.4989521250676764e-8],
    'bounce(custom)'
  );
  assert.equal(!!bounceCustom.returnsToSelf, true, 'bounce(custom)');
  const gravity = P.gravity();
  check(
    gravity,
    [0.2331217960505343, 0, 0.03729948736808553, 0.2331217960505343, 0.3356953863127695, 0.9324871842021376, 0.850762565568512, 0.8322407712007999, 0.96006803775225, 1, 1],
    'gravity()'
  );
  assert.equal(!!gravity.returnsToSelf, false, 'gravity()');
  const gravityCustom = P.gravity({ bounciness: 900, elasticity: 700 });
  check(
    gravityCustom,
    [1, 0, 0.3605072557362283, 0.3647287937530672, 0.3089180295928776, 0.5134840451511697, 0.8078321131388111, 0.7603121801494332, 0.964951150047044, 0.9999999999999978, 1],
    'gravity(custom)'
  );
  assert.equal(!!gravityCustom.returnsToSelf, false, 'gravity(custom)');
  const gravityReturnsToSelf = P.gravity({ returnsToSelf: true });
  check(
    gravityReturnsToSelf,
    [0, 0, 0.5003358662319146, 0.9286185239494656, 0.9854537720872305, 0.7831665757978623, 0.42424606434892176, 0.17115829129920024, 0.0022725474708474858, 0, 0],
    'gravity(returnsToSelf)'
  );
  assert.equal(!!gravityReturnsToSelf.returnsToSelf, true, 'gravity(returnsToSelf)');
  const forceWithGravity = P.forceWithGravity();
  check(
    forceWithGravity,
    [0, 0, 0.5003358662319146, 0.9286185239494656, 0.9854537720872305, 0.7831665757978623, 0.42424606434892176, 0.17115829129920024, 0.0022725474708474858, 0, 0],
    'forceWithGravity()'
  );
  assert.equal(!!forceWithGravity.returnsToSelf, true, 'forceWithGravity()');
  const easeIn = P.easeIn();
  check(
    easeIn,
    [1, 0, 0.017041730548953637, 0.09340374552994035, 0.1295794258803653, 0.3153766848554369, 0.4291675763670355, 0.6219428777694702, 0.8393326997756958, 1, 1],
    'easeIn()'
  );
  assert.equal(!!easeIn.returnsToSelf, false, 'easeIn()');
  const easeIn300 = P.easeIn({ friction: 300 });
  check(
    easeIn300,
    [1, 0, 0.008720944606466219, 0.055099253837397555, 0.07972352323122323, 0.22566639818251133, 0.32899567149797804, 0.5256247830111533, 0.7817814592272043, 1, 1],
    'easeIn(300)'
  );
  assert.equal(!!easeIn300.returnsToSelf, false, 'easeIn(300)');
  const easeOut = P.easeOut();
  check(
    easeOut,
    [1, 0, 0.1606673002243042, 0.3780571222305298, 0.4451665848027915, 0.6846233151445631, 0.78516791088623, 0.9065962544700596, 0.9829582694510464, 1, 1],
    'easeOut()'
  );
  assert.equal(!!easeOut.returnsToSelf, false, 'easeOut()');
  const easeOut300 = P.easeOut({ friction: 300 });
  check(
    easeOut300,
    [1, 0, 0.21821854077279568, 0.47437521698884666, 0.5457195237686392, 0.7743336018174887, 0.856990161788417, 0.9449007461626024, 0.9912790553935338, 1, 1],
    'easeOut(300)'
  );
  assert.equal(!!easeOut300.returnsToSelf, false, 'easeOut(300)');
  const easeInOut = P.easeInOut();
  check(
    easeInOut,
    [1, 0, 0.019750590668991208, 0.12919593858532608, 0.18750548944808543, 0.5, 0.6680563536065165, 0.8708040614146739, 0.9802494093310088, 1, 1],
    'easeInOut()'
  );
  assert.equal(!!easeInOut.returnsToSelf, false, 'easeInOut()');
  const easeInOut300 = P.easeInOut({ friction: 300 });
  check(
    easeInOut300,
    [1, 0, 0.009816707606660202, 0.07680787146091461, 0.12112121912650764, 0.5, 0.7352989714127034, 0.9231921285390854, 0.9901832923933398, 1, 1],
    'easeInOut(300)'
  );
  assert.equal(!!easeInOut300.returnsToSelf, false, 'easeInOut(300)');
  const bezierTwoSegments = P.bezier({
    points: [
      { x: 0, y: 0, cp: [{ x: 0.2, y: 0.8 }] },
      { x: 0.5, y: 1.2, cp: [{ x: 0.4, y: 1.5 }, { x: 0.7, y: 0.9 }] },
      { x: 1, y: 0, cp: [{ x: 0.9, y: 0.1 }] }
    ]
  });
  check(
    bezierTwoSegments,
    [0, 0, 0.3893102124449797, 0.9048613944425596, 1.0456373807857744, 1.2002195477616624, 1.0128303507808596, 0.6311626045207959, 0.20820930493064224, 0, 0],
    'bezier(two segments)'
  );
  assert.equal(!!bezierTwoSegments.returnsToSelf, true, 'bezier(two segments)');
});

await test('Physics oddities stay as they are', { skip }, async () => {
  const P = await load();
  // Without anticipation, progress before the start follows the same curve
  assert.equal(P.spring()(-0.1), 1 - Math.pow(40, 0.1) * 1.1 * Math.cos(-1.5));
  const back = P.bezier({
    points: [
      { x: 0, y: 0, cp: [{ x: 0.3, y: 1 }] },
      { x: 1, y: 0, cp: [{ x: 0.7, y: 1 }] }
    ]
  });
  assert.equal(back.returnsToSelf, true);
  assert.ok(back(0.999) < 0.01);
  assert.equal(back(1), 0);
});

await test('Bezier coordinates given as strings act as numbers', { skip }, async () => {
  const P = await load();
  const make = (value: (n: number) => number) =>
    P.bezier({
      points: [
        { x: value(-1), y: 0, cp: [{ x: value(-0.5), y: 0 }] },
        { x: value(1), y: value(1), cp: [{ x: value(0.5), y: 1 }] },
        { x: value(2), y: 0, cp: [{ x: value(1.5), y: 0 }] }
      ]
    });
  // Points read from JSON or attributes: the types do not allow it
  const strings = make((n) => String(n) as unknown as number);
  const numbers = make((n) => n);
  for (const t of [-0.5, 0.25, 0.75, 1.5]) {
    assert.equal(strings(t), numbers(t), `t = ${t}`);
  }
});

await test('Options are read like Object.entries reads them', { skip }, async () => {
  const P = await load();
  const options = {
    get frequency(): number {
      Object.defineProperty(options, 'friction', { enumerable: false });
      return 300;
    },
    friction: 500
  };
  assert.equal(P.spring(options)(0.3), P.spring()(0.3), 'hidden option');
  P.spring(JSON.parse('{"__proto__": {"friction": 1, "polluted": 1}}'));
  assert.equal(({} as { polluted?: number }).polluted, undefined);
  assert.equal(P.spring.defaults.friction, 200);
});

await test('Spring converts its strength only while anticipating', { skip }, async () => {
  const P = await load();
  const strength = 1n as unknown as number;
  const easing = P.spring({
    anticipationSize: 300,
    anticipationStrength: strength
  });
  assert.equal(easing(0.5), P.spring({ anticipationSize: 300 })(0.5));
  assert.throws(() => easing(0.1), TypeError);
  assert.throws(() => easing(0.1), TypeError);
});

await test('Gravity ends for every option', { skip }, () => {
  // A regression never returns, so it runs where a time limit can stop it
  const code = `const P = await import(${JSON.stringify(dist)});
    const ends = [
      { bounciness: -1250 }, { bounciness: -5000 }, { bounciness: -Infinity },
      { bounciness: 1e-7, elasticity: 1000 },
      { bounciness: 1e-11, elasticity: 1000, returnsToSelf: true },
      { bounciness: 1e-13, elasticity: 1e9 }
    ];
    for (const options of ends) {
      for (const make of [P.gravity, P.forceWithGravity]) make(options)(0.5);
    }
    const still = P.gravity({ bounciness: -5000 });
    console.log(still(0), still(1));`;
  const out = execFileSync(
    process.execPath,
    ['--max-old-space-size=200', '--input-type=module', '-e', code],
    { timeout: 20_000, encoding: 'utf8' }
  );
  assert.equal(out.trim(), '0 1');
});

await test('A bezier anchor without control points is its own', { skip }, async () => {
  const P = await load();
  const bare = P.bezier({
    points: [
      { x: 0, y: 0, cp: [] },
      { x: 1, y: 1, cp: [] }
    ]
  });
  const explicit = P.bezier({
    points: [
      { x: 0, y: 0, cp: [{ x: 0, y: 0 }] },
      { x: 1, y: 1, cp: [{ x: 1, y: 1 }] }
    ]
  });
  for (const t of [-1, 0, 0.3, 0.5, 1, 2]) {
    assert.equal(bare(t), explicit(t), `t = ${t}`);
  }
});
