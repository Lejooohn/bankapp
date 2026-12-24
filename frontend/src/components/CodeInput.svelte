<script lang="ts">
  import { onMount } from 'svelte';

  // Six cells drawn under one real input, so paste and one-time-code autofill keep working.
  interface Props {
    value?: string;
    label: string;
    busy?: boolean;
    done?: boolean;
    oncomplete?: () => void;
  }

  let { value = $bindable(''), label, busy = false, done = false, oncomplete }: Props = $props();

  let input: HTMLInputElement | undefined = $state();
  let focused = $state(false);
  const active = $derived(Math.min(value.length, 5));

  onMount(() => input?.focus());

  function handleInput(e: Event) {
    const field = e.currentTarget as HTMLInputElement;
    const digits = field.value.replace(/\D/g, '').slice(0, 6);
    field.value = digits;
    const changed = digits !== value;
    value = digits;
    if (changed && digits.length === 6) oncomplete?.();
  }
</script>

<div class="code" class:busy class:done>
  {#each { length: 6 } as _, i}
    <span class="cell" class:filled={i < value.length} class:active={focused && !done && i === active} aria-hidden="true">
      {#if value[i]}<span class="digit">{value[i]}</span>{/if}
    </span>
  {/each}
  <input
    bind:this={input}
    {value}
    oninput={handleInput}
    onkeydown={(e) => e.key === 'Enter' && value.length === 6 && oncomplete?.()}
    onfocus={() => (focused = true)}
    onblur={() => (focused = false)}
    type="text"
    inputmode="numeric"
    autocomplete="one-time-code"
    aria-label={label}
    readonly={busy}
  />
</div>

<style>
  .code { position: relative; display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; }
  .cell {
    display: flex; align-items: center; justify-content: center;
    height: 52px;
    background: var(--input-bg);
    border: 1.5px solid var(--border); border-radius: 8px;
    font-family: var(--font-mono); font-size: 22px; color: var(--text-1);
    transition: border-color 150ms var(--ease), box-shadow 150ms var(--ease), transform 150ms var(--ease);
  }
  .cell:nth-child(3) { margin-right: 4px; }
  .cell:nth-child(4) { margin-left: 4px; }
  .cell.filled { border-color: var(--cobalt-border); }
  .cell.active { border-color: var(--cobalt); box-shadow: 0 0 0 3px var(--cobalt-dim); transform: translateY(-2px); }
  .cell.active:empty::after { content: ''; width: 2px; height: 22px; background: var(--cobalt); animation: blink 1s steps(2, start) infinite; }
  .digit { animation: pop 180ms cubic-bezier(.34, 1.56, .64, 1) backwards; }
  .busy .cell { animation: wave 900ms ease-in-out infinite; }
  .busy .cell:nth-child(2) { animation-delay: 80ms; }
  .busy .cell:nth-child(3) { animation-delay: 160ms; }
  .busy .cell:nth-child(4) { animation-delay: 240ms; }
  .busy .cell:nth-child(5) { animation-delay: 320ms; }
  .busy .cell:nth-child(6) { animation-delay: 400ms; }
  .done .cell { border-color: var(--credit); background: var(--success-bg); }
  input {
    position: absolute; inset: 0; width: 100%; height: 100%;
    padding: 0; border: none; outline: none; background: transparent;
    color: transparent; caret-color: transparent; font-size: 16px; cursor: text;
  }
  input::selection { background: transparent; }
  @keyframes pop { from { transform: scale(0.4); opacity: 0; } }
  @keyframes blink { to { visibility: hidden; } }
  @keyframes wave { 30% { transform: translateY(-5px); border-color: var(--cobalt); } 60% { transform: none; } }
</style>
