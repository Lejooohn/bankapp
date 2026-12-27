<script lang="ts">
  import { t } from '../../lib/i18n.ts';
  import CategorySelect from '../CategorySelect.svelte';
  import DateInput from '../DateInput.svelte';

  // Filters panel. A filter applies as soon as it holds a value: no checkbox to tick first.
  // The values belong to the parent, which runs the search (the text itself lives in the search bar).
  let {
    excludeText = $bindable(false),
    amountComparison = $bindable('>'),
    amountComparisonValue = $bindable(''),
    amountRangeMin = $bindable(''),
    amountRangeMax = $bindable(''),
    dateRangeStart = $bindable(''),
    dateRangeEnd = $bindable(''),
    filterCategory = $bindable(''),
    filterReconciled = $bindable(null),
    hasText = false,
    allCategoryNames = [],
  }: {
    excludeText?: boolean;
    amountComparison?: string;
    amountComparisonValue?: string;
    amountRangeMin?: string;
    amountRangeMax?: string;
    dateRangeStart?: string;
    dateRangeEnd?: string;
    filterCategory?: string;
    filterReconciled?: boolean | null;
    hasText?: boolean;
    allCategoryNames?: string[];
  } = $props();

  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // Quick periods, computed on click so they follow the current date
  const presets = [
    { label: 'Ce mois', range: (n: Date) => [new Date(n.getFullYear(), n.getMonth(), 1), new Date(n.getFullYear(), n.getMonth() + 1, 0)] },
    { label: 'Mois dernier', range: (n: Date) => [new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 0)] },
    { label: '3 derniers mois', range: (n: Date) => [new Date(n.getFullYear(), n.getMonth() - 2, 1), new Date(n.getFullYear(), n.getMonth() + 1, 0)] },
    { label: 'Cette année', range: (n: Date) => [new Date(n.getFullYear(), 0, 1), new Date(n.getFullYear(), 11, 31)] },
  ];

  function applyPreset(p: (typeof presets)[number]) {
    const [from, to] = p.range(new Date());
    dateRangeStart = iso(from);
    dateRangeEnd = iso(to);
  }

  const isPreset = (p: (typeof presets)[number]) => {
    const [from, to] = p.range(new Date());
    return dateRangeStart === iso(from) && dateRangeEnd === iso(to);
  };

  const dateStyle = 'flex:1 1 130px; width:auto; min-height:36px; padding:0 12px; font-size:14px; border:1px solid var(--border); border-radius:8px; background:var(--input-bg); color:var(--text-1);';

  const states: { value: boolean | null; label: string }[] = [
    { value: null, label: 'Toutes' },
    { value: false, label: 'À pointer' },
    { value: true, label: 'Pointées' },
  ];
</script>

<div class="filters">
  <section class="field">
    <h3 class="field-label">{$t('Montant')}</h3>
    <div class="row">
      <select class="control op" bind:value={amountComparison} aria-label={$t('Montant')}>
        <option value=">">{$t('Plus de')}</option>
        <option value="<">{$t('Moins de')}</option>
        <option value=">=">&ge;</option>
        <option value="<=">&le;</option>
        <option value="=">=</option>
        <option value="range">{$t('Intervalle')}</option>
      </select>
      {#if amountComparison === 'range'}
        <input class="control num" type="number" bind:value={amountRangeMin} placeholder={$t('Min')} aria-label={$t('Min')} />
        <span class="unit">–</span>
        <input class="control num" type="number" bind:value={amountRangeMax} placeholder={$t('Max')} aria-label={$t('Max')} />
      {:else}
        <input class="control num" type="number" bind:value={amountComparisonValue} placeholder="500" aria-label={$t('Montant')} />
      {/if}
      <span class="unit">€</span>
    </div>
  </section>

  <section class="field field-dates">
    <h3 class="field-label">{$t('Période')}</h3>
    <div class="row">
      <DateInput bind:value={dateRangeStart} style={dateStyle} />
      <span class="unit">–</span>
      <DateInput bind:value={dateRangeEnd} style={dateStyle} />
    </div>
    <div class="presets">
      {#each presets as p}
        <button type="button" class={['preset', { on: isPreset(p) }]} onclick={() => applyPreset(p)}>{$t(p.label)}</button>
      {/each}
    </div>
  </section>

  {#if allCategoryNames.length > 0}
    <section class="field">
      <h3 class="field-label">{$t('Catégorie')}</h3>
      <CategorySelect bind:value={filterCategory} categories={allCategoryNames} label={$t('— Toutes')} />
    </section>
  {/if}

  <section class="field">
    <h3 class="field-label">{$t('Pointage')}</h3>
    <div class="segmented" role="group" aria-label={$t('Pointage')}>
      {#each states as s}
        <button type="button" class={{ on: filterReconciled === s.value }} aria-pressed={filterReconciled === s.value} onclick={() => (filterReconciled = s.value)}>{$t(s.label)}</button>
      {/each}
    </div>
  </section>

  {#if hasText}
    <label class="exclude">
      <input type="checkbox" bind:checked={excludeText} />
      <span>{$t('Exclure le texte recherché')}</span>
    </label>
  {/if}
</div>

<style>
  .filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 16px 24px;
    padding: 16px;
    border-bottom: 1px solid var(--cobalt-border);
    /* Tinted so the open panel reads as a block of its own, apart from the operations below */
    background: color-mix(in srgb, var(--cobalt) 6%, var(--surface));
    animation: filter-in 160ms var(--ease);
  }
  .field { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  @media (min-width: 861px) { .field-dates { grid-column: span 2; } }
  .field-label {
    margin: 0;
    font-size: 13px;
    font-weight: 500;
    color: var(--text-3);
  }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .control {
    min-width: 0;
    min-height: 36px;
    padding: 0 12px;
    font-family: var(--font-ui);
    font-size: 14px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--input-bg);
    color: var(--text-1);
    transition: border-color 150ms var(--ease);
  }
  .control:focus { border-color: var(--cobalt); outline: none; }
  .op { flex: 0 0 auto; width: auto; }
  .num { flex: 1 1 80px; width: auto; font-family: var(--font-mono); }
  .unit { font-size: 13px; color: var(--text-3); }

  .presets { display: flex; flex-wrap: wrap; gap: 6px; }
  .preset {
    padding: 4px 10px;
    font: inherit;
    font-size: 13px;
    color: var(--text-2);
    background: transparent;
    border: 1px solid var(--border);
    border-radius: 999px;
    cursor: pointer;
    transition: background 150ms var(--ease), color 150ms var(--ease), border-color 150ms var(--ease);
  }
  .preset:hover { color: var(--text-1); background: var(--card-hover); }
  .preset.on { color: var(--cobalt); background: var(--cobalt-light); border-color: var(--cobalt-border); }

  .segmented {
    display: inline-flex;
    align-self: flex-start;
    padding: 2px;
    gap: 2px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--input-bg);
  }
  .segmented button {
    padding: 6px 12px;
    font: inherit;
    font-size: 14px;
    color: var(--text-2);
    background: transparent;
    border: 0;
    border-radius: 6px;
    cursor: pointer;
  }
  .segmented button:hover { color: var(--text-1); }
  .segmented button.on { color: var(--cobalt); background: var(--cobalt-light); }

  .exclude {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text-2);
    cursor: pointer;
  }
  .exclude input { width: 16px; height: 16px; margin: 0; cursor: pointer; }

  @keyframes filter-in {
    from { opacity: 0; transform: translateY(-4px); }
  }
</style>
