# Calculator

A simple, responsive calculator built with HTML, CSS and JavaScript.

**Live Demo:** https://mekaushal05.github.io/Calculator/

## Features

- **Core arithmetic**: Digits `0`–`9`, decimal point (`.`), addition (`+`), subtraction (`-`), multiplication (`×`), division (`÷`), and equals (`=`).
- **Standard order of operations**: Chained expressions like `2 + 3 × 4` evaluate with multiplication and division before addition and subtraction using a Shunting-Yard parser (no `eval()` or `new Function()`).
- **Expression display**: Shows the current expression above the main result and highlights any active pending operator.
- **Controls & modifiers**: Clear Entry (`C`), All Clear (`AC`), Backspace (`⌫`), Percent (`%`, context-aware for `+`/`-` and standalone/multiplicative use), and Plus/Minus toggle (`±`).
- **Full keyboard support**: Supports digits, operators, `Enter`/`=`, `Backspace`, `Delete`, `Escape`, `.`, and `%` with visual button feedback.
- **Edge-case handling**:
  - Dividing by zero displays `Cannot divide by zero` and recovers cleanly on the next input.
  - Prevents duplicate decimal points and leading zero glitches.
  - Rounds floating-point drift (e.g. `0.1 + 0.2` displays `0.3`) and formats very large or tiny numbers in scientific notation without overflowing the display.
- **Responsive & accessible**: Dark-themed layout tailored for mobile and desktop screens, with high-contrast colors, `aria-label`s, live status announcements, and `:focus-visible` outlines.

## How to Run

No build step or server is required:

1. Clone or download this repository.
2. Open `index.html` directly in any modern web browser.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `0` – `9` | Enter digit |
| `.` | Enter decimal point |
| `+` | Add |
| `-` | Subtract |
| `*` | Multiply (`×`) |
| `/` | Divide (`÷`) |
| `Enter` or `=` | Evaluate expression (`=`) |
| `Backspace` | Delete last digit or undo trailing operator |
| `Delete` | Clear current entry (`C`) |
| `Escape` | All clear (`AC`) |
| `%` | Percent (`%`) |

## Project Structure

```text
Calculator/
├── index.html   # Semantic calculator markup and keypad buttons
├── style.css    # Responsive dark theme, layout, and accessibility styles
├── script.js    # Safe Shunting-Yard evaluator, state machine, and UI/keyboard wiring
├── tests.js     # Zero-dependency Node.js test suite
├── README.md    # Project documentation
├── .gitignore   # Ignored OS, editor, and temporary files
└── LICENSE      # MIT License
```

## How to Run the Tests

Requires [Node.js](https://nodejs.org/) (no package installation needed):

```bash
node tests.js
```

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.
