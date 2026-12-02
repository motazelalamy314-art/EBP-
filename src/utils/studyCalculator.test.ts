import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStudySystem, parseOptionalNum } from './studyCalculator';

test('computeStudySystem matches exact formulas for default inputs (B=4,T=2,F=7,Q=8,R=1,D=2,K=10,L=3,A0=5,t=7)', () => {
  const res = computeStudySystem({
    B: 4,
    T: 2,
    F: 7,
    Q: 8,
    R: 1,
    D: 2,
    K: 10,
    L: 3,
    A0: 5,
    t: 7,
    S_override: null,
    Sless_override: null,
    At_override: null,
  });

  // effHours = 2 * 0.7 * 0.8 = 1.12
  assert.ok(Math.abs(res.effHours - 1.12) < 1e-6);
  // gain = (1.12 * 2) / 3 = 0.746666...
  assert.ok(Math.abs(res.gain - 2.24 / 3) < 1e-6);
  // S = 4 + 0.746666... = 4.746666...
  assert.ok(Math.abs(res.S - (4 + 2.24 / 3)) < 1e-6);
  // Sless = S / 10
  assert.ok(Math.abs(res.Sless - res.S / 10) < 1e-6);
  // At = 5 + (3 - Sless) * 7
  assert.ok(Math.abs(res.At - (5 + (3 - res.Sless) * 7)) < 1e-6);
  assert.equal(res.usedSOverride, false);
  assert.equal(res.usedSlessOverride, false);
  assert.equal(res.usedAtOverride, false);
  assert.equal(res.trajectory.length, 8);
  assert.equal(res.trajectory[0].accumulation, 5);
  assert.ok(res.biggestLever !== null);
  assert.equal(res.biggestLever?.variable, 'D');
});

test('computeStudySystem respects manual overrides on S, Sless, and At', () => {
  const res = computeStudySystem({
    B: 4,
    T: 2,
    F: 7,
    Q: 8,
    R: 1,
    D: 2,
    K: 10,
    L: 2,
    A0: 5,
    t: 7,
    S_override: 30,
    Sless_override: null,
    At_override: null,
  });

  assert.equal(res.usedSOverride, true);
  assert.equal(res.S, 30);
  assert.equal(res.Sless, 3);
  assert.equal(res.dailyNet, -1);
  // Backlog 5 shrinks by 1/day -> reaches 0 in 5 days, so at day 7 it clamps to 0
  assert.equal(res.At, 0);
  assert.equal(res.daysToZeroBacklog, 5);

  const fullOverride = computeStudySystem({
    B: 4,
    T: 2,
    F: 7,
    Q: 8,
    R: 1,
    D: 2,
    K: 10,
    L: 2,
    A0: 5,
    t: 7,
    S_override: 30,
    Sless_override: 4,
    At_override: 1.5,
  });

  assert.equal(fullOverride.usedSlessOverride, true);
  assert.equal(fullOverride.usedAtOverride, true);
  assert.equal(fullOverride.Sless, 4);
  assert.equal(fullOverride.At, 1.5);
});

test('computeStudySystem Good Student and Bad Session presets produce expected grades and verdicts', () => {
  const goodStudent = computeStudySystem({
    B: 6,
    T: 2,
    F: 9,
    Q: 9,
    R: 1.5,
    D: 0,
    K: 10,
    L: 2,
    A0: 3,
    t: 7,
    S_override: null,
    Sless_override: null,
    At_override: null,
  });
  assert.equal(goodStudent.score, 68);
  assert.equal(goodStudent.gradeLetter, 'C');
  assert.equal(goodStudent.verdictSeverity, 'warn');
  assert.equal(goodStudent.biggestLever, null);

  const badSession = computeStudySystem({
    B: 2,
    T: 3,
    F: 3,
    Q: 2,
    R: 0,
    D: 12,
    K: 12,
    L: 3,
    A0: 5,
    t: 7,
    S_override: null,
    Sless_override: null,
    At_override: null,
  });
  assert.equal(badSession.gradeLetter, 'F');
  assert.equal(badSession.verdictSeverity, 'bad');
  assert.equal(badSession.biggestLever?.variable, 'D');
  assert.ok(badSession.At > 20);
});

test('parseOptionalNum handles empty strings and valid numbers cleanly', () => {
  assert.equal(parseOptionalNum(''), null);
  assert.equal(parseOptionalNum('   '), null);
  assert.equal(parseOptionalNum('abc'), null);
  assert.equal(parseOptionalNum('12.5'), 12.5);
  assert.equal(parseOptionalNum('0'), 0);
});
