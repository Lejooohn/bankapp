<script lang="ts">
  import Icon from './Icon.svelte';
  import { catStyle, catDotStyle, categoryIcon } from '../utils/categoryColor.svelte.js';

  // quiet: icon in the category color, name in plain text (dense lists).
  // chip: the same on a tinted background (pickers and dialogs).
  let { name, variant = 'quiet', size = 15 }: { name: string; variant?: 'quiet' | 'chip'; size?: number } = $props();
</script>

<span class="cc {variant}" style={variant === 'chip' ? `${catStyle(name)} --dot: currentColor;` : catDotStyle(name)} title={name}>
  <span class="cc-icon"><Icon name={categoryIcon(name)} {size} /></span>
  <span class="cc-name">{name}</span>
</span>

<style>
  .cc {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    max-width: 100%;
    min-width: 0;
    vertical-align: middle;
    font-family: var(--font-ui);
    white-space: nowrap;
  }
  .cc-icon { display: inline-flex; flex-shrink: 0; }
  .cc-name { overflow: hidden; text-overflow: ellipsis; min-width: 0; }

  .quiet { font-size: 13px; line-height: 24px; color: var(--text-1); }
  .quiet .cc-icon { color: color-mix(in oklab, var(--dot) 85%, var(--text-1)); }

  .chip { padding: 3px 10px 3px 8px; border-radius: 999px; font-size: 13px; }
</style>
