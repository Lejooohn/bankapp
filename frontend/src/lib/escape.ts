// Escape closes what was opened last: a menu inside a window first, then the window.
// One listener in the capture phase, so it works wherever the focus is and whatever
// the content does with its own key events.
const stack: { close: () => void }[] = [];

function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.isComposing || !stack.length) return;
  e.preventDefault();
  e.stopPropagation();
  stack[stack.length - 1].close();
}

export function escape(_node: HTMLElement, close: () => void) {
  const layer = { close };
  if (!stack.length) window.addEventListener('keydown', onKeydown, true);
  stack.push(layer);
  return {
    update(next: () => void) {
      layer.close = next;
    },
    destroy() {
      stack.splice(stack.indexOf(layer), 1);
      if (!stack.length) window.removeEventListener('keydown', onKeydown, true);
    },
  };
}
