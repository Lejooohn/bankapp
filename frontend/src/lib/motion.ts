// Animations started from code. CSS covers the rest (styles/global.css, "Motion").
export function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function play(node: HTMLElement, frames: Keyframe[], duration: number) {
  if (!reducedMotion()) node.animate(frames, { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
}

// Shakes the element each time `count` goes up (a refused password or code).
export function shake(node: HTMLElement, count: number) {
  let last = count;
  return {
    update(next: number) {
      if (next > last) {
        play(node, [0, -10, 9, -7, 5, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })), 420);
      }
      last = next;
    },
  };
}

// Fades the content in again when `key` changes, without remounting it.
export function enter(node: HTMLElement, key: string) {
  let last = key;
  const run = () => play(node, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 260);
  run();
  return {
    update(next: string) {
      if (next !== last) run();
      last = next;
    },
  };
}
