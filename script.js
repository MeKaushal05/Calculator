(function (root) {
  'use strict';

  const ERROR_DIV_ZERO = 'Cannot divide by zero';
  const ERROR_OVERFLOW = 'Result undefined';
  const ERROR_INVALID_EXPR = 'Invalid expression';
  const MAX_INPUT_DIGITS = 16;

  const PRECEDENCE = {
    '+': 1,
    '-': 1,
    '×': 2,
    '÷': 2,
    'u-': 3
  };

  /**
   * Normalize operator variants to canonical symbols.
   */
  function normalizeOperator(op) {
    switch (op) {
      case '+':
        return '+';
      case '-':
      case '\u2212':
        return '-';
      case '*':
      case '×':
        return '×';
      case '/':
      case '÷':
        return '÷';
      default:
        return null;
    }
  }

  /**
   * Parse a finite number into an exact BigInt mantissa and non-negative base-10 scale.
   * Returns null when outside safe decimal bounds so caller can fall back to float64.
   */
  function parseDecimal(num) {
    if (typeof num !== 'number' || !Number.isFinite(num)) {
      return null;
    }

    const str = String(num);
    const match = /^([+-]?\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(str);
    if (!match) {
      return null;
    }

    const intPart = match[1];
    const fracPart = match[2] || '';
    const exp = match[3] ? Number(match[3]) : 0;

    const negative = intPart.startsWith('-');
    const absInt = intPart.replace(/^[+-]/, '');
    let digits = absInt + fracPart;
    let scale = fracPart.length - exp;

    if (scale < 0) {
      if (-scale > 30 || digits.length - scale > 40) {
        return null;
      }
      digits += '0'.repeat(-scale);
      scale = 0;
    }

    if (scale > 35 || digits.length > 40) {
      return null;
    }

    const coeff = BigInt((negative ? '-' : '') + digits);
    return { coeff, scale };
  }

  /**
   * Convert a BigInt mantissa and base-10 scale back to a JS Number.
   */
  function decimalToNumber(coeff, scale) {
    if (coeff === 0n) {
      return 0;
    }

    const negative = coeff < 0n;
    const absStr = (negative ? -coeff : coeff).toString();
    let numStr;

    if (scale === 0) {
      numStr = absStr;
    } else if (absStr.length <= scale) {
      numStr = '0.' + '0'.repeat(scale - absStr.length) + absStr;
    } else {
      const splitIndex = absStr.length - scale;
      numStr = absStr.slice(0, splitIndex) + '.' + absStr.slice(splitIndex);
    }

    return Number((negative ? '-' : '') + numStr);
  }

  /**
   * Clean IEEE-754 floating-point drift while preserving safe integers.
   */
  function cleanFloat(num, precision = 12) {
    if (!Number.isFinite(num)) {
      throw new Error(ERROR_OVERFLOW);
    }
    if (Object.is(num, -0) || num === 0) {
      return 0;
    }
    if (Number.isSafeInteger(num)) {
      return num;
    }
    const rounded = Number(num.toPrecision(precision));
    return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  }

  /**
   * Apply a binary operation over wrapped values { value, exact }.
   */
  function applyBinaryOp(left, op, right) {
    if (op === '÷') {
      if (right.value === 0) {
        throw new Error(ERROR_DIV_ZERO);
      }
      const raw = left.value / right.value;
      if (!Number.isFinite(raw)) {
        throw new Error(ERROR_OVERFLOW);
      }
      // Round intermediate division slightly looser (14 digits) so chains like (1/3)*3 -> 1.
      return { value: cleanFloat(raw, 14), exact: false };
    }

    if (left.exact && right.exact) {
      const d1 = parseDecimal(left.value);
      const d2 = parseDecimal(right.value);
      if (d1 && d2) {
        let coeff;
        let scale;

        if (op === '+' || op === '-') {
          scale = Math.max(d1.scale, d2.scale);
          const v1 = d1.coeff * (10n ** BigInt(scale - d1.scale));
          const v2 = d2.coeff * (10n ** BigInt(scale - d2.scale));
          coeff = op === '+' ? v1 + v2 : v1 - v2;
        } else {
          scale = d1.scale + d2.scale;
          coeff = d1.coeff * d2.coeff;
        }

        const num = decimalToNumber(coeff, scale);
        if (!Number.isFinite(num)) {
          throw new Error(ERROR_OVERFLOW);
        }

        const absDigits = (coeff < 0n ? -coeff : coeff).toString().length;
        return {
          value: Object.is(num, -0) || num === 0 ? 0 : num,
          exact: absDigits <= 15
        };
      }
    }

    let raw;
    if (op === '+') {
      raw = left.value + right.value;
    } else if (op === '-') {
      raw = left.value - right.value;
    } else {
      raw = left.value * right.value;
    }

    if (!Number.isFinite(raw)) {
      throw new Error(ERROR_OVERFLOW);
    }

    // Snap catastrophic cancellation noise (e.g. (0.3/0.1) - 3) to 0.
    if (op === '+' || op === '-') {
      const maxMag = Math.max(Math.abs(left.value), Math.abs(right.value));
      if (maxMag > 0 && Math.abs(raw) <= 1e-13 * maxMag) {
        raw = 0;
      }
    }

    return {
      value: Object.is(raw, -0) || raw === 0 ? 0 : raw,
      exact: false
    };
  }

  /**
   * Format a numeric result cleanly for display without overflow or -0.
   */
  function formatNumber(num) {
    if (typeof num !== 'number' || !Number.isFinite(num)) {
      throw new Error(ERROR_OVERFLOW);
    }

    const normalized = Object.is(num, -0) || num === 0 ? 0 : num;
    const abs = Math.abs(normalized);

    if (abs !== 0 && (abs >= 1e15 || abs < 1e-9)) {
      return normalized
        .toExponential(8)
        .replace(/(\.\d*?[1-9])0+e/, '$1e')
        .replace(/\.0+e/, 'e');
    }

    if (Number.isSafeInteger(normalized)) {
      return String(normalized);
    }

    return String(cleanFloat(normalized, 12));
  }

  /**
   * Tokenize an arithmetic expression string into numbers, operators, and parentheses.
   */
  function tokenize(expression) {
    if (typeof expression !== 'string') {
      throw new Error(ERROR_INVALID_EXPR);
    }

    const tokens = [];
    let i = 0;
    let expectUnary = true;

    while (i < expression.length) {
      const ch = expression[i];

      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }

      if (ch === '(') {
        if (!expectUnary) {
          throw new Error(ERROR_INVALID_EXPR);
        }
        tokens.push({ type: 'lparen', value: '(' });
        expectUnary = true;
        i += 1;
        continue;
      }

      if (ch === ')') {
        if (expectUnary) {
          throw new Error(ERROR_INVALID_EXPR);
        }
        tokens.push({ type: 'rparen', value: ')' });
        expectUnary = false;
        i += 1;
        continue;
      }

      if ((ch === '-' || ch === '\u2212' || ch === '+') && expectUnary) {
        if (ch === '-' || ch === '\u2212') {
          tokens.push({ type: 'op', value: 'u-' });
        }
        i += 1;
        continue;
      }

      if (/\d|\./.test(ch)) {
        if (!expectUnary) {
          throw new Error(ERROR_INVALID_EXPR);
        }
        const slice = expression.slice(i);
        const numMatch = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(slice);
        if (!numMatch) {
          throw new Error(ERROR_INVALID_EXPR);
        }
        const rawNum = numMatch[0];
        const parsed = Number(rawNum);
        if (!Number.isFinite(parsed)) {
          throw new Error(ERROR_OVERFLOW);
        }
        tokens.push({ type: 'number', value: parsed });
        i += rawNum.length;
        expectUnary = false;
        continue;
      }

      const op = normalizeOperator(ch);
      if (op) {
        if (expectUnary) {
          throw new Error(ERROR_INVALID_EXPR);
        }
        tokens.push({ type: 'op', value: op });
        expectUnary = true;
        i += 1;
        continue;
      }

      throw new Error(ERROR_INVALID_EXPR);
    }

    if (tokens.length === 0 || expectUnary) {
      throw new Error(ERROR_INVALID_EXPR);
    }

    return tokens;
  }

  /**
   * Evaluate a validated token stream using Shunting-Yard precedence rules.
   */
  function evaluateParsedTokens(parsedTokens) {
    const values = [];
    const ops = [];

    function reduceTop() {
      const op = ops.pop();
      if (op === 'u-') {
        if (values.length < 1) {
          throw new Error(ERROR_INVALID_EXPR);
        }
        const top = values.pop();
        values.push({
          value: top.value === 0 ? 0 : -top.value,
          exact: top.exact
        });
        return;
      }

      if (values.length < 2) {
        throw new Error(ERROR_INVALID_EXPR);
      }
      const right = values.pop();
      const left = values.pop();
      values.push(applyBinaryOp(left, op, right));
    }

    for (const token of parsedTokens) {
      if (token.type === 'number') {
        values.push({ value: token.value, exact: true });
      } else if (token.type === 'lparen') {
        ops.push('(');
      } else if (token.type === 'rparen') {
        while (ops.length > 0 && ops[ops.length - 1] !== '(') {
          reduceTop();
        }
        if (ops.length === 0 || ops[ops.length - 1] !== '(') {
          throw new Error(ERROR_INVALID_EXPR);
        }
        ops.pop();
      } else if (token.type === 'op') {
        const currentOp = token.value;
        const currentPrec = PRECEDENCE[currentOp];

        // Unary minus is right-associative; binary operators are left-associative.
        while (ops.length > 0) {
          const topOp = ops[ops.length - 1];
          if (topOp === '(') {
            break;
          }
          const topPrec = PRECEDENCE[topOp];
          if (currentOp === 'u-' ? topPrec > currentPrec : topPrec >= currentPrec) {
            reduceTop();
          } else {
            break;
          }
        }
        ops.push(currentOp);
      }
    }

    while (ops.length > 0) {
      if (ops[ops.length - 1] === '(') {
        throw new Error(ERROR_INVALID_EXPR);
      }
      reduceTop();
    }

    if (values.length !== 1) {
      throw new Error(ERROR_INVALID_EXPR);
    }

    const result = values[0];
    return result.exact ? (Object.is(result.value, -0) ? 0 : result.value) : cleanFloat(result.value, 12);
  }

  /**
   * Safely parse and evaluate an arithmetic expression string using Shunting-Yard.
   */
  function evaluateExpression(expression) {
    const parsedTokens = tokenize(expression);
    return evaluateParsedTokens(parsedTokens);
  }

  /**
   * Evaluate an array of calculator string tokens like ['2', '+', '3', '×', '4'].
   */
  function evaluateTokenArray(tokenArray) {
    const parsed = [];
    for (let i = 0; i < tokenArray.length; i += 1) {
      const item = tokenArray[i];
      const op = normalizeOperator(item);
      if (i % 2 === 1) {
        if (!op) {
          throw new Error(ERROR_INVALID_EXPR);
        }
        parsed.push({ type: 'op', value: op });
      } else {
        const num = Number(item);
        if (!Number.isFinite(num)) {
          throw new Error(ERROR_INVALID_EXPR);
        }
        parsed.push({ type: 'number', value: num });
      }
    }
    return evaluateParsedTokens(parsed);
  }

  /**
   * Format an array of calculator tokens cleanly for the expression line.
   */
  function formatTokenList(tokenArray) {
    return tokenArray
      .map((token, idx) => {
        if (idx % 2 === 1) {
          return token;
        }
        if (idx > 0 && token.startsWith('-')) {
          return `(${token})`;
        }
        return token;
      })
      .join(' ');
  }

  /**
   * Normalize a user-typed operand string before committing it to expression tokens.
   */
  function normalizeOperandString(input) {
    if (input === '' || input === '-' || input === '-0' || input === '-0.') {
      return '0';
    }
    const trimmed = input.endsWith('.') ? input.slice(0, -1) : input;
    const num = Number(trimmed);
    if (!Number.isFinite(num)) {
      return '0';
    }
    return formatNumber(num);
  }

  /**
   * Create an interactive calculator state machine for UI and testing.
   */
  function createCalculator() {
    let tokens = [];
    let currentInput = '0';
    let waitingForOperand = false;
    let justEvaluated = false;
    let lastRepeatOp = null;
    let expression = '';
    let error = null;

    function resetAll() {
      tokens = [];
      currentInput = '0';
      waitingForOperand = false;
      justEvaluated = false;
      lastRepeatOp = null;
      expression = '';
      error = null;
    }

    function setErrorState(message, exprText) {
      error = message;
      expression = exprText;
      tokens = [];
      currentInput = '0';
      waitingForOperand = false;
      justEvaluated = false;
      lastRepeatOp = null;
    }

    /**
     * Evaluate the longest reducible suffix of tokens[:-1] respecting operator precedence.
     */
    function computePendingPreview(currentTokens) {
      const trailingOp = currentTokens[currentTokens.length - 1];
      const trailingPrec = PRECEDENCE[trailingOp];
      const prefix = currentTokens.slice(0, -1);

      let startIdx = prefix.length - 1;
      while (startIdx >= 2) {
        const prevOp = prefix[startIdx - 1];
        if (PRECEDENCE[prevOp] >= trailingPrec) {
          startIdx -= 2;
        } else {
          break;
        }
      }

      const slice = prefix.slice(startIdx);
      const val = evaluateTokenArray(slice);
      return formatNumber(val);
    }

    function inputDigit(digit) {
      if (!/^[0-9]$/.test(String(digit))) {
        return getState();
      }
      const d = String(digit);

      if (error) {
        resetAll();
      }

      if (justEvaluated) {
        resetAll();
        currentInput = d;
        return getState();
      }

      if (waitingForOperand) {
        currentInput = d;
        waitingForOperand = false;
        return getState();
      }

      if (currentInput === '0') {
        currentInput = d;
      } else if (currentInput === '-0') {
        currentInput = '-' + d;
      } else {
        const digitCount = currentInput.replace(/[^0-9]/g, '').length;
        if (digitCount < MAX_INPUT_DIGITS) {
          currentInput += d;
        }
      }

      return getState();
    }

    function inputDecimal() {
      if (error) {
        resetAll();
      }

      if (justEvaluated) {
        resetAll();
        currentInput = '0.';
        return getState();
      }

      if (waitingForOperand) {
        currentInput = '0.';
        waitingForOperand = false;
        return getState();
      }

      if (!currentInput.includes('.')) {
        currentInput += '.';
      }

      return getState();
    }

    function inputOperator(rawOp) {
      const op = normalizeOperator(rawOp);
      if (!op) {
        return getState();
      }

      if (error) {
        resetAll();
      }

      if (justEvaluated) {
        tokens = [normalizeOperandString(currentInput), op];
        justEvaluated = false;
        waitingForOperand = true;
        lastRepeatOp = null;
        expression = formatTokenList(tokens);
        return getState();
      }

      if (waitingForOperand && tokens.length >= 2) {
        tokens[tokens.length - 1] = op;
      } else {
        tokens.push(normalizeOperandString(currentInput), op);
        waitingForOperand = true;
      }

      try {
        currentInput = computePendingPreview(tokens);
        expression = formatTokenList(tokens);
      } catch (err) {
        setErrorState(err.message, formatTokenList(tokens.slice(0, -1)));
      }

      return getState();
    }

    function equals() {
      if (error) {
        return getState();
      }

      if (justEvaluated) {
        if (!lastRepeatOp) {
          expression = `${normalizeOperandString(currentInput)} =`;
          return getState();
        }
        const repeatTokens = [
          normalizeOperandString(currentInput),
          lastRepeatOp.operator,
          lastRepeatOp.operand
        ];
        try {
          const result = evaluateTokenArray(repeatTokens);
          const formatted = formatNumber(result);
          expression = `${formatTokenList(repeatTokens)} =`;
          currentInput = formatted;
        } catch (err) {
          setErrorState(err.message, `${formatTokenList(repeatTokens)} =`);
        }
        return getState();
      }

      const evalTokens = [...tokens, normalizeOperandString(currentInput)];
      const nextRepeatOp =
        evalTokens.length >= 3
          ? {
              operator: evalTokens[evalTokens.length - 2],
              operand: evalTokens[evalTokens.length - 1]
            }
          : null;

      try {
        const result = evaluateTokenArray(evalTokens);
        const formatted = formatNumber(result);
        expression = `${formatTokenList(evalTokens)} =`;
        currentInput = formatted;
        tokens = [];
        waitingForOperand = false;
        justEvaluated = true;
        lastRepeatOp = nextRepeatOp;
      } catch (err) {
        setErrorState(err.message, `${formatTokenList(evalTokens)} =`);
      }

      return getState();
    }

    function clearEntry() {
      if (error || justEvaluated) {
        resetAll();
        return getState();
      }
      currentInput = '0';
      waitingForOperand = false;
      return getState();
    }

    function allClear() {
      resetAll();
      return getState();
    }

    function backspace() {
      if (error) {
        resetAll();
        return getState();
      }

      if (justEvaluated) {
        expression = '';
        justEvaluated = false;
        lastRepeatOp = null;
        return getState();
      }

      if (waitingForOperand && tokens.length >= 2) {
        tokens.pop();
        currentInput = tokens.pop();
        waitingForOperand = false;
        expression = formatTokenList(tokens);
        return getState();
      }

      const trimmed = currentInput.slice(0, -1);
      if (trimmed === '' || trimmed === '-' || trimmed === '-0') {
        currentInput = '0';
      } else {
        currentInput = trimmed;
      }
      return getState();
    }

    function toggleSign() {
      if (error) {
        resetAll();
        return getState();
      }

      if (justEvaluated) {
        expression = '';
        lastRepeatOp = null;
      }

      if (waitingForOperand) {
        waitingForOperand = false;
      }

      if (currentInput === '0' || currentInput === '-0') {
        currentInput = '0';
      } else if (currentInput.startsWith('-')) {
        currentInput = currentInput.slice(1);
      } else {
        currentInput = '-' + currentInput;
      }

      return getState();
    }

    function divideBy100(num) {
      const parsed = parseDecimal(num);
      if (parsed) {
        return decimalToNumber(parsed.coeff, parsed.scale + 2);
      }
      return cleanFloat(num / 100, 12);
    }

    function percent() {
      if (error) {
        resetAll();
        return getState();
      }

      const rawVal = Number(currentInput);
      const val = Number.isFinite(rawVal) ? rawVal : 0;

      if (tokens.length >= 2) {
        const pendingOp = tokens[tokens.length - 1];
        if (pendingOp === '+' || pendingOp === '-') {
          try {
            const base = evaluateTokenArray(tokens.slice(0, -1));
            const ratio = divideBy100(val);
            const pctValue = applyBinaryOp(
              { value: base, exact: parseDecimal(base) !== null },
              '×',
              { value: ratio, exact: parseDecimal(ratio) !== null }
            );
            currentInput = formatNumber(
              pctValue.exact ? pctValue.value : cleanFloat(pctValue.value, 12)
            );
            waitingForOperand = false;
          } catch (err) {
            setErrorState(err.message, formatTokenList(tokens.slice(0, -1)));
          }
          return getState();
        }
      }

      currentInput = formatNumber(divideBy100(val));

      if (justEvaluated) {
        expression = '';
        lastRepeatOp = null;
      } else {
        waitingForOperand = false;
      }

      return getState();
    }

    function getState() {
      return {
        display: error || currentInput,
        expression,
        error,
        activeOperator:
          !error && waitingForOperand && tokens.length >= 2
            ? tokens[tokens.length - 1]
            : null
      };
    }

    return {
      inputDigit,
      inputDecimal,
      inputOperator,
      equals,
      clearEntry,
      allClear,
      backspace,
      toggleSign,
      percent,
      getState
    };
  }

  /**
   * Bind calculator state machine to the DOM when running in a browser.
   */
  function initCalculatorUI() {
    if (typeof document === 'undefined') {
      return null;
    }

    const displayEl = document.getElementById('display');
    const expressionEl = document.getElementById('expression');
    const keypadEl = document.querySelector('.keypad');
    if (!displayEl || !expressionEl || !keypadEl) {
      return null;
    }

    const calculator = createCalculator();
    const operatorButtons = Array.from(keypadEl.querySelectorAll('.btn-operator'));
    const allButtons = Array.from(keypadEl.querySelectorAll('.btn'));

    function render() {
      const state = calculator.getState();
      displayEl.textContent = state.display;
      expressionEl.textContent = state.expression;

      displayEl.classList.remove('is-medium', 'is-small', 'is-error');
      if (state.error) {
        displayEl.classList.add('is-error');
      } else if (state.display.length > 13) {
        displayEl.classList.add('is-small');
      } else if (state.display.length > 9) {
        displayEl.classList.add('is-medium');
      }

      // Keep the rightmost digits visible if an extra-long expression scrolls.
      expressionEl.scrollLeft = expressionEl.scrollWidth;
      displayEl.scrollLeft = displayEl.scrollWidth;

      for (const btn of operatorButtons) {
        const isActive = state.activeOperator === btn.dataset.value;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    }

    function triggerAction(action, value) {
      switch (action) {
        case 'digit':
          calculator.inputDigit(value);
          break;
        case 'decimal':
          calculator.inputDecimal();
          break;
        case 'operator':
          calculator.inputOperator(value);
          break;
        case 'equals':
          calculator.equals();
          break;
        case 'clear':
          calculator.clearEntry();
          break;
        case 'all-clear':
          calculator.allClear();
          break;
        case 'backspace':
          calculator.backspace();
          break;
        case 'toggle-sign':
          calculator.toggleSign();
          break;
        case 'percent':
          calculator.percent();
          break;
        default:
          return;
      }
      render();
    }

    function flashButtonByKey(key) {
      const target = allButtons.find((btn) => btn.dataset.key === key);
      if (!target) {
        return;
      }
      target.classList.add('is-pressed');
      setTimeout(() => {
        target.classList.remove('is-pressed');
      }, 110);
    }

    keypadEl.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-action]');
      if (!button) {
        return;
      }
      if (event.detail > 0 && typeof button.blur === 'function') {
        button.blur();
      }
      triggerAction(button.dataset.action, button.dataset.value);
    });

    function blurFocusedKeypadButton() {
      const active = document.activeElement;
      if (
        active &&
        typeof active.blur === 'function' &&
        typeof keypadEl.contains === 'function' &&
        keypadEl.contains(active)
      ) {
        active.blur();
      }
    }

    document.addEventListener(
      'keydown',
      (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) {
          return;
        }

        const key = event.key;

        if (/^[0-9]$/.test(key)) {
          event.preventDefault();
          flashButtonByKey(key);
          triggerAction('digit', key);
          return;
        }

        if (key === '.') {
          event.preventDefault();
          flashButtonByKey('.');
          triggerAction('decimal');
          return;
        }

        if (key === '+' || key === '-' || key === '*' || key === '/') {
          event.preventDefault();
          flashButtonByKey(key);
          triggerAction('operator', key);
          return;
        }

        if (key === 'Enter' || key === '=') {
          event.preventDefault();
          if (typeof event.stopPropagation === 'function') {
            event.stopPropagation();
          }
          if (key === 'Enter') {
            blurFocusedKeypadButton();
          }
          flashButtonByKey('Enter');
          triggerAction('equals');
          return;
        }

        if (key === 'Backspace') {
          event.preventDefault();
          flashButtonByKey('Backspace');
          triggerAction('backspace');
          return;
        }

        if (key === 'Escape') {
          event.preventDefault();
          flashButtonByKey('Escape');
          triggerAction('all-clear');
          return;
        }

        if (key === 'Delete') {
          event.preventDefault();
          flashButtonByKey('Delete');
          triggerAction('clear');
          return;
        }

        if (key === '%') {
          event.preventDefault();
          flashButtonByKey('%');
          triggerAction('percent');
        }
      },
      true
    );

    // Guard against browsers/automation activating a focused button on Enter keypress/keyup.
    for (const evtName of ['keypress', 'keyup']) {
      document.addEventListener(
        evtName,
        (event) => {
          if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            if (typeof event.stopPropagation === 'function') {
              event.stopPropagation();
            }
          }
        },
        true
      );
    }

    render();
    return calculator;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initCalculatorUI);
    } else {
      initCalculatorUI();
    }
  }

  const exportsObj = {
    ERROR_DIV_ZERO,
    ERROR_OVERFLOW,
    ERROR_INVALID_EXPR,
    normalizeOperator,
    formatNumber,
    tokenize,
    evaluateExpression,
    evaluateTokenArray,
    createCalculator,
    initCalculatorUI
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.CalculatorEngine = exportsObj;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
