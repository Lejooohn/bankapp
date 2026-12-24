<script lang="ts">
  let { size = 56 }: { size?: number } = $props();
</script>

<svg class="check" viewBox="0 0 52 52" width={size} height={size} aria-hidden="true">
  <circle cx="26" cy="26" r="23" pathLength="1" />
  <path d="M15 27l8 8 15-17" pathLength="1" />
</svg>

<style>
  .check { flex-shrink: 0; fill: none; stroke: var(--credit); stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; }
  circle, path { stroke-dasharray: 1; animation: draw 360ms var(--ease) backwards; }
  path { animation-delay: 160ms; }
  @keyframes draw { from { stroke-dashoffset: 1; opacity: 0; } 1% { opacity: 1; } }
</style>
