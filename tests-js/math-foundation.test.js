const test = require('node:test');
const assert = require('node:assert/strict');
const math = require('../www/math-foundation.js');

function near(actual, expected, tol = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tol,
    `expected ${actual} to be within ${tol} of ${expected}`);
}

test('module version, provenance, and immutable records', () => {
  assert.equal(math.version, '0.3.0');
  assert.equal(math.constants.G_CODATA_2022.status, 'CODATA 2022 recommended value');
  assert.match(math.constants.G_NIST_2026_experiment.status, /separate 2026 experimental/i);
  assert.ok(Object.isFrozen(math.constants));
  assert.ok(Object.isFrozen(math.constants.G_CODATA_2022));
  assert.ok(Object.isFrozen(math.quantity(0, 'degC')));
});

test('SI and derived-unit conversions', () => {
  near(math.convert(1, 'psi', 'Pa'), 6894.757293168, 1e-9);
  near(math.convert(1, 'kV', 'V'), 1000);
  near(math.convert(1, 'uF', 'F'), 1e-6, 1e-18);
  near(math.convert(1, 'nF', 'F'), 1e-9, 1e-20);
  near(math.convert(1, 'mW', 'W'), 0.001, 1e-15);
  near(math.convert(1, 'm²', 'm^2'), 1);
});

test('unit conversions round-trip over representative scales', () => {
  for (const [value, from, to] of [
    [0.001, 'km', 'm'], [12.5, 'in', 'mm'], [0.000004, 'uF', 'nF'],
    [23, 'degC', 'degF'], [-40, 'degC', 'degF'], [0, 'deltaC', 'deltaF']
  ]) near(math.convert(math.convert(value, from, to), to, from), value, 1e-9);
});

test('absolute temperatures and temperature differences remain distinct', () => {
  near(math.convert(100, 'degC', 'degF'), 212);
  near(math.convert(32, 'degF', 'degC'), 0);
  near(math.convert(273.15, 'K', 'degC'), 0);
  near(math.convert(0, 'deltaC', 'deltaF'), 0);
  near(math.convert(10, 'deltaC', 'deltaF'), 18);
  const freezing = math.quantity(0, 'degC');
  const warming = math.quantity(10, 'deltaC');
  near(math.to(math.add(freezing, warming), 'degC'), 10);
  near(math.to(math.add(warming, freezing), 'degC'), 10);
  near(math.to(math.subtract(math.quantity(100, 'degC'), freezing), 'deltaC'), 100);
  assert.throws(() => math.add(freezing, math.quantity(10, 'degC')), /absolute temperatures/i);
  assert.throws(() => math.convert(0, 'degC', 'deltaK'), /temperature/i);
});

test('unit parser handles chained division and rejects malformed expressions', () => {
  const chained = math.parseUnit('m/s/s');
  const explicit = math.parseUnit('m/s^2');
  assert.deepEqual(chained.dimensions, explicit.dimensions);
  near(chained.factor, explicit.factor);
  assert.throws(() => math.parseUnit('m^0.5'), /integer/i);
  assert.throws(() => math.parseUnit('degC/s'), /offset temperatures/i);
  assert.throws(() => math.parseUnit('m//s'), /expected unit|invalid unit syntax/i);
  assert.throws(() => math.parseUnit('m^'), /exponent/i);
});

test('integration and differentiation on known functions', () => {
  near(math.integrateSimpson(Math.sin, 0, Math.PI, 1000), 2, 1e-10);
  near(math.integrateSimpson(x => 3*x*x + 2*x + 1, 0, 2, 100), 14, 1e-11);
  near(math.derivativeCentral(x => x*x, 3), 6, 1e-7);
  near(math.derivativeCentral(x => 2*x*x + 3*x, 4), 19, 1e-6);
  assert.equal(math.integrateSimpson(() => 7, 2, 2, 10), 0);
});

test('linear solver residual and row-scaling invariance', () => {
  const solved = math.solveLinearSystem([[3, 2], [1, 2]], [5, 5]);
  const scaled = math.solveLinearSystem([[30, 20], [1, 2]], [50, 5]);
  near(solved.solution[0], scaled.solution[0]);
  near(solved.solution[1], scaled.solution[1]);
  near(solved.solution[0], 0);
  near(solved.solution[1], 2.5);
  assert.ok(solved.residualNormInfinity <= 1e-12,
    `expected residual <= 1e-12, received ${solved.residualNormInfinity}`);
  assert.throws(() => math.solveLinearSystem([[1, 2], [2, 4]], [3, 6]), /singular/i);
  assert.throws(() => math.solveLinearSystem([[1, 2]], [3]), /square/i);
});

test('invalid numbers, division by zero, and absolute-temperature products are rejected', () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    assert.throws(() => math.quantity(bad, 'm'), /finite/i);
    assert.throws(() => math.convert(bad, 'm', 'cm'), /finite/i);
  }
  assert.throws(() => math.divide(math.quantity(1, 'm'), math.quantity(0, 's')), /division by zero/i);
  assert.throws(() => math.multiply(math.quantity(1, 'K'), math.quantity(2, 's')), /absolute temperature/i);
  // Signed zero is not a public conversion invariant.
  assert.equal(math.convert(-0, 'deltaC', 'deltaF'), 0);
});
