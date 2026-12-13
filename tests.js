'use strict';

const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const {
  ERROR_DIV_ZERO,
  evaluateExpression,
  formatNumber,
  createCalculator
} = require('./script.js');

const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

function pressSequence(calc, seq) {
  for (const step of seq) {
    if (/^[0-9]$/.test(step)) {
      calc.inputDigit(step);
    } else if (step === '.') {
      calc.inputDecimal();
    } else if (['+', '-', '×', '*', '÷', '/'].includes(step)) {
      calc.inputOperator(step);
    } else if (step === '=') {
      calc.equals();
    } else if (step === 'C') {
      calc.clearEntry();
    } else if (step === 'AC') {
      calc.allClear();
    } else if (step === '⌫') {
      calc.backspace();
    } else if (step === '±') {
      calc.toggleSign();
    } else if (step === '%') {
      calc.percent();
    } else {
      throw new Error(`Unknown test step: ${step}`);
    }
  }
  return calc.getState();
}

// --- Basics ---
test('basic arithmetic operations via evaluator', () => {
  assert.equal(evaluateExpression('2 + 3'), 5);
  assert.equal(evaluateExpression('9 - 4'), 5);
  assert.equal(evaluateExpression('6 × 7'), 42);
  assert.equal(evaluateExpression('15 ÷ 3'), 5);
  assert.equal(evaluateExpression('-8 + 3'), -5);
});

test('basic calculator button operations and display', () => {
  const calc = createCalculator();
  assert.equal(calc.getState().display, '0');
  assert.equal(calc.getState().expression, '');

  const res = pressSequence(calc, ['7', '+', '8', '=']);
  assert.equal(res.display, '15');
  assert.equal(res.expression, '7 + 8 =');
});

test('clear entry (C) preserves pending expression while all clear (AC) resets all', () => {
  const calc = createCalculator();
  let state = pressSequence(calc, ['1', '2', '+', '3', '4', 'C']);
  assert.equal(state.display, '0');
  assert.equal(state.expression, '12 +');

  state = pressSequence(calc, ['5', '=']);
  assert.equal(state.display, '17');

  state = pressSequence(calc, ['AC']);
  assert.equal(state.display, '0');
  assert.equal(state.expression, '');
});

test('backspace deletes digits and can revert trailing operator', () => {
  const calc = createCalculator();
  let state = pressSequence(calc, ['1', '2', '3', '⌫']);
  assert.equal(state.display, '12');

  state = pressSequence(calc, ['⌫', '⌫']);
  assert.equal(state.display, '0');

  state = pressSequence(calc, ['4', '5', '+', '⌫']);
  assert.equal(state.display, '45');
  assert.equal(state.expression, '');
});

test('plus/minus toggle avoids -0 and works mid-expression', () => {
  const calc = createCalculator();
  assert.equal(pressSequence(calc, ['±']).display, '0');

  let state = pressSequence(calc, ['5', '±']);
  assert.equal(state.display, '-5');
  state = pressSequence(calc, ['±']);
  assert.equal(state.display, '5');

  const calc2 = createCalculator();
  state = pressSequence(calc2, ['2', '+', '3', '±', '=']);
  assert.equal(state.display, '-1');
  assert.equal(state.expression, '2 + (-3) =');

  // Toggling sign after '=' preserves result readiness without appending new digits onto it.
  state = pressSequence(calc2, ['±']);
  assert.equal(state.display, '1');
  assert.equal(state.expression, '');
  state = pressSequence(calc2, ['×', '4', '=']);
  assert.equal(state.display, '4');

  const calc3 = createCalculator();
  state = pressSequence(calc3, ['4', '+', '5', '=', '±', '1']);
  assert.equal(state.display, '1');
});

// --- Chaining & Precedence ---
test('standard order of operations in expression evaluator', () => {
  assert.equal(evaluateExpression('2 + 3 × 4'), 14);
  assert.equal(evaluateExpression('2 × 3 + 4'), 10);
  assert.equal(evaluateExpression('2 + 3 * 4 - 6 / 2'), 11);
  assert.equal(evaluateExpression('10 - 3 - 2'), 5);
  assert.equal(evaluateExpression('12 ÷ 3 × 2'), 8);
});

test('chained UI inputs obey standard order of operations', () => {
  const calc = createCalculator();
  let state = pressSequence(calc, ['2', '+', '3', '×']);
  assert.equal(state.expression, '2 + 3 ×');
  assert.equal(state.display, '3');

  state = pressSequence(calc, ['4', '=']);
  assert.equal(state.expression, '2 + 3 × 4 =');
  assert.equal(state.display, '14');
});

test('chaining after equals and repeated equals', () => {
  const calc = createCalculator();
  let state = pressSequence(calc, ['2', '+', '3', '=', '=', '=']);
  assert.equal(state.display, '11');

  state = pressSequence(calc, ['×', '2', '=']);
  assert.equal(state.display, '22');
  assert.equal(state.expression, '11 × 2 =');
});

test('replacing operator mid-expression updates pending operator and preview', () => {
  const calc = createCalculator();
  let state = pressSequence(calc, ['2', '×', '3', '×', '+']);
  assert.equal(state.expression, '2 × 3 +');
  assert.equal(state.display, '6');

  state = pressSequence(calc, ['4', '=']);
  assert.equal(state.display, '10');
});

// --- Decimals & Edge Cases ---
test('floating-point precision issues are rounded cleanly', () => {
  assert.equal(evaluateExpression('0.1 + 0.2'), 0.3);
  assert.equal(evaluateExpression('0.1 + 0.2 - 0.3'), 0);
  assert.equal(evaluateExpression('0.3 - 0.1'), 0.2);
  assert.equal(evaluateExpression('0.1 × 0.2'), 0.02);
  assert.equal(evaluateExpression('1.005 × 100'), 100.5);
  assert.equal(evaluateExpression('0.3 ÷ 0.1'), 3);
  assert.equal(evaluateExpression('(1 ÷ 3) × 3'), 1);

  const calc = createCalculator();
  const state = pressSequence(calc, ['0', '.', '1', '+', '0', '.', '2', '=']);
  assert.equal(state.display, '0.3');
});

test('prevents double decimals and leading zero glitches', () => {
  const calc = createCalculator();
  let state = pressSequence(calc, ['0', '0', '0', '5']);
  assert.equal(state.display, '5');

  state = pressSequence(calc, ['.', '2', '.', '3']);
  assert.equal(state.display, '5.23');

  const calc2 = createCalculator();
  const state2 = pressSequence(calc2, ['.', '5']);
  assert.equal(state2.display, '0.5');

  const calc3 = createCalculator();
  const state3 = pressSequence(calc3, ['0', '.', '0', '0', '5']);
  assert.equal(state3.display, '0.005');
});

test('handles unary minus, large integers, and repeating fractions cleanly', () => {
  assert.equal(evaluateExpression('-(2 + 3)'), -5);
  assert.equal(evaluateExpression('2 × -(3 + 4)'), -14);
  assert.equal(evaluateExpression('123456789012345 + 1'), 123456789012346);
  assert.equal(formatNumber(evaluateExpression('1 ÷ 3')), '0.333333333333');
});

test('long and extreme numbers format cleanly without overflow', () => {
  assert.equal(formatNumber(123456789012345), '123456789012345');
  assert.equal(formatNumber(1e20), '1e+20');
  assert.equal(formatNumber(1e-12), '1e-12');
  assert.equal(formatNumber(-0), '0');
});

// --- Percent ---
test('percent works standalone, multiplicatively, and additively', () => {
  const calc1 = createCalculator();
  assert.equal(pressSequence(calc1, ['5', '0', '%']).display, '0.5');

  const calc2 = createCalculator();
  assert.equal(pressSequence(calc2, ['0', '.', '3', '%']).display, '0.003');

  const calc3 = createCalculator();
  assert.equal(pressSequence(calc3, ['2', '0', '0', '+', '1', '0', '%', '=']).display, '220');

  const calc4 = createCalculator();
  assert.equal(pressSequence(calc4, ['2', '0', '0', '-', '2', '5', '%', '=']).display, '150');

  const calc5 = createCalculator();
  assert.equal(pressSequence(calc5, ['2', '0', '0', '×', '1', '5', '%', '=']).display, '30');

  const calc6 = createCalculator();
  assert.equal(pressSequence(calc6, ['2', '+', '3', '×', '5', '0', '%', '=']).display, '3.5');
});

// --- Divide by Zero & Safety ---
test('divide by zero reports error and recovers on next input', () => {
  assert.throws(() => evaluateExpression('5 ÷ 0'), { message: ERROR_DIV_ZERO });
  assert.throws(() => evaluateExpression('2 + 3 ÷ 0'), { message: ERROR_DIV_ZERO });

  const calc = createCalculator();
  let state = pressSequence(calc, ['5', '÷', '0', '=']);
  assert.equal(state.display, 'Cannot divide by zero');
  assert.equal(state.error, 'Cannot divide by zero');

  // Pressing '=' again keeps error until user enters new input.
  state = pressSequence(calc, ['=']);
  assert.equal(state.display, 'Cannot divide by zero');

  // Recovers on next digit input.
  state = pressSequence(calc, ['7']);
  assert.equal(state.display, '7');
  assert.equal(state.error, null);
  assert.equal(state.expression, '');

  // Recovers on decimal input after error.
  pressSequence(calc, ['8', '÷', '0', '=']);
  state = pressSequence(calc, ['.']);
  assert.equal(state.display, '0.');
  assert.equal(state.error, null);
});

test('implementation uses no dynamic code evaluation', () => {
  const source = fs.readFileSync(path.join(__dirname, 'script.js'), 'utf8');
  const codeOnly = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.equal(/\beval\s*\(/.test(codeOnly), false);
  assert.equal(/\bnew\s+Function\b/.test(codeOnly), false);
});

test('index.html defines all 21 buttons and DOM/keyboard UI wiring works', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const buttonTags = [...html.matchAll(/<button\b([^>]*)>/g)];
  assert.equal(buttonTags.length, 21);

  const makeClassList = () => {
    const set = new Set();
    return {
      add: (...cls) => cls.forEach((c) => set.add(c)),
      remove: (...cls) => cls.forEach((c) => set.delete(c)),
      toggle: (c, force) => (force === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : force ? set.add(c) : set.delete(c)),
      contains: (c) => set.has(c)
    };
  };

  const makeEl = (attrs = {}, classNames = []) => {
    const cl = makeClassList();
    classNames.forEach((c) => cl.add(c));
    const el = {
      dataset: { ...attrs },
      classList: cl,
      attributes: {},
      textContent: '',
      scrollWidth: 100,
      scrollLeft: 0,
      blurred: false,
      blur: () => {
        el.blurred = true;
      },
      setAttribute: (k, v) => {
        el.attributes[k] = String(v);
      },
      closest: (sel) => (sel === 'button[data-action]' && el.dataset.action ? el : null)
    };
    return el;
  };

  const buttons = buttonTags.map((match) => {
    const attrStr = match[1];
    const getAttr = (name) => {
      const m = new RegExp(`${name}="([^"]*)"`).exec(attrStr);
      return m ? m[1] : undefined;
    };
    const classStr = getAttr('class') || '';
    const dataset = {};
    if (getAttr('data-action')) dataset.action = getAttr('data-action');
    if (getAttr('data-value')) dataset.value = getAttr('data-value');
    if (getAttr('data-key')) dataset.key = getAttr('data-key');
    return makeEl(dataset, classStr.split(/\s+/).filter(Boolean));
  });

  const displayEl = makeEl();
  const expressionEl = makeEl();
  const listeners = { click: null, keydown: null, keypress: null, keyup: null };
  const keypadEl = {
    contains: (el) => buttons.includes(el),
    querySelectorAll: (sel) => {
      if (sel === '.btn-operator') return buttons.filter((b) => b.classList.contains('btn-operator'));
      if (sel === '.btn') return buttons;
      return [];
    },
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    }
  };

  const { initCalculatorUI } = require('./script.js');
  const prevDocument = global.document;
  global.document = {
    activeElement: null,
    getElementById: (id) => (id === 'display' ? displayEl : id === 'expression' ? expressionEl : null),
    querySelector: (sel) => (sel === '.keypad' ? keypadEl : null),
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    }
  };

  try {
    initCalculatorUI();
    assert.equal(displayEl.textContent, '0');

    // Simulate clicking '2', '+', '3', '*', '4', '='
    const clickBtn = (action, value) => {
      const target = buttons.find((b) => b.dataset.action === action && (value === undefined || b.dataset.value === value));
      assert.ok(target, `Missing button ${action} ${value}`);
      global.document.activeElement = target;
      listeners.click({ target, detail: 1 });
      return target;
    };

    const btn2 = clickBtn('digit', '2');
    assert.equal(btn2.blurred, true);
    clickBtn('operator', '+');
    const plusBtn = buttons.find((b) => b.dataset.value === '+');
    assert.equal(plusBtn.classList.contains('is-active'), true);
    assert.equal(plusBtn.attributes['aria-pressed'], 'true');

    clickBtn('digit', '3');
    assert.equal(plusBtn.classList.contains('is-active'), false);
    clickBtn('operator', '×');
    const btn4 = clickBtn('digit', '4');
    // Simulate focused button when Enter is pressed (e.g. via Tab navigation)
    btn4.blurred = false;
    global.document.activeElement = btn4;
    let enterStopped = false;
    let enterPrevented = false;
    listeners.keydown({
      key: 'Enter',
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      preventDefault: () => {
        enterPrevented = true;
      },
      stopPropagation: () => {
        enterStopped = true;
      }
    });
    assert.equal(enterPrevented, true);
    assert.equal(enterStopped, true);
    assert.equal(btn4.blurred, true);
    assert.equal(displayEl.textContent, '14');
    assert.equal(expressionEl.textContent, '2 + 3 × 4 =');

    // Simulate keyboard events including preventDefault on '/' and 'Enter'
    const pressKey = (key) => {
      let prevented = false;
      listeners.keydown({
        key,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        preventDefault: () => {
          prevented = true;
        }
      });
      return prevented;
    };

    assert.equal(pressKey('Escape'), true);
    assert.equal(displayEl.textContent, '0');

    pressKey('1');
    pressKey('0');
    assert.equal(pressKey('/'), true);
    pressKey('0');
    assert.equal(pressKey('Enter'), true);
    assert.equal(displayEl.textContent, 'Cannot divide by zero');
    assert.equal(displayEl.classList.contains('is-error'), true);

    pressKey('Delete');
    assert.equal(displayEl.textContent, '0');
    assert.equal(displayEl.classList.contains('is-error'), false);

    // Long number triggers smaller display sizing class
    for (let i = 0; i < 14; i += 1) {
      pressKey('9');
    }
    assert.equal(displayEl.classList.contains('is-small'), true);
  } finally {
    global.document = prevDocument;
  }
});

let passed = 0;
let failed = 0;

for (const { name, fn } of tests) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${tests.length})`);
if (failed > 0) {
  process.exit(1);
}
