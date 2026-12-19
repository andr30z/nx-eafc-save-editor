import { useEffect, useReducer } from 'react';
import { state, type Page } from './editorState.ts';
import { handleInput } from './editorActions.ts';

const keys = {
  0: 'A',
  1: 'B',
  2: 'X',
  3: 'Y',
  6: 'L',
  7: 'R',
  12: 'left',
  13: 'up',
  14: 'right',
  15: 'down',
};

function menuButtons(raw: bigint, axes: readonly number[], page: Page) {
  let bits = Number(raw & 0xffffn);
  if (page === 'edit' || bits & 0xf000) return bits;

  // libnx reports each stick's directions in the same order as the D-pad.
  if (page !== 'rating') {
    const sticks = Number((raw >> 16n) & 0xffn);
    const up = sticks & 0x22,
      down = sticks & 0x88;
    if (up && down) return bits;
    if (up) return bits | (1 << 13);
    if (down) return bits | (1 << 15);
    if (page !== 'stars') return bits;
  }

  const left = 1 << 12,
    right = 1 << 14;
  if (axes[0] < -0.55 || axes[2] < -0.55) bits |= left;
  if (axes[0] > 0.55 || axes[2] > 0.55) bits |= right;
  if (bits & left && bits & right) bits &= ~(left | right);

  return bits;
}

export function useGamepadInput() {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    state.refresh = refresh;
    let previousButtons = 0,
      nextRepeatAt = 0;
    const timer = setInterval(() => {
      const gamepad = Array.from(navigator.getGamepads()).find((p) => p?.connected);
      const bits = gamepad ? menuButtons(gamepad.rawButtons, gamepad.axes, state.page) : 0;
      const now = Date.now();
      const repeat = bits === previousButtons && now >= nextRepeatAt;

      for (const [bit, key] of Object.entries(keys)) {
        const mask = 1 << Number(bit);

        if (bits & mask && (!(previousButtons & mask) || (repeat && Number(bit) >= 12))) {
          try {
            if (!state.typing) handleInput(key);
          } catch (err) {
            state.note = String(err instanceof Error ? err.message : err);
          }

          const interval = state.rating?.max === 99 ? 55 : 95;
          nextRepeatAt = now + (repeat ? interval : 400);
          refresh();
          break;
        }
      }

      previousButtons = bits;
    }, 32);

    return () => clearInterval(timer);
  }, []);
}
