<script lang="ts">
  import { onMount, onDestroy, tick, untrack } from 'svelte';
  import ApexCharts from 'apexcharts';
  import { t, lang } from '../lib/i18n.ts';
  import { api, subscribeToEvents } from '../lib/api.js';
  import { theme } from '../lib/theme.ts';

  let { account } = $props();

  // The figures come from the server (one rule for the schedules, no double counting).
  // This component only draws them.
  interface Month {
    month: string;               // YYYY-MM-01
    kind: 'past' | 'current' | 'projected';
    revenue: number;
    expense: number;
    balance: number;
    estimatedRevenue: number;
    estimatedExpense: number;
  }

  let months: Month[] = $state([]);
  let lowest: { month: string; balance: number } | null = $state(null);
  let loading = $state(true);
  let error = $state('');
  let includeVariable = $state(false);
  let lastAccountId: string | null = null;
  let loadId = 0;
  let chart: ApexCharts | undefined;
  let unsubscribeEvents: (() => void) | undefined;

  const locale = () => ($lang === 'fr' ? 'fr-FR' : 'en-US');
  const toDate = (key: string) => new Date(parseInt(key.slice(0, 4)), parseInt(key.slice(5, 7)) - 1, 1);

  async function loadData() {
    const id = ++loadId;
    try {
      const data = await api.get(`/api/accounts/${account.id}/projection${includeVariable ? '?variable=1' : ''}`);
      if (id !== loadId) return;
      months = data.months;
      lowest = data.lowest;
      error = '';
    } catch (e) {
      if (id !== loadId) return;
      console.error('Error loading projection data:', e);
      error = e.message || $t('Erreur lors du chargement de la projection');
    } finally {
      if (id === loadId) loading = false;
    }
  }

  function formatAmount(amount: number) {
    return new Intl.NumberFormat(locale(), { style: 'currency', currency: 'EUR' }).format(amount);
  }
  // Axis ticks: whole euros, the tooltip and the table carry the cents.
  function formatAxis(value: number) {
    return new Intl.NumberFormat(locale(), { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value);
  }
  const signed = (v: number, sign: string) => (v > 0 ? sign + formatAmount(v) : '—');
  const net = (m: Month) => m.revenue - m.expense;

  const formatMonthYear = (key: string) => toDate(key).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  const formatMonthShort = (key: string) => toDate(key).toLocaleDateString(locale(), { month: 'short', year: '2-digit' });

  const todayIndex = $derived(months.findIndex(m => m.kind === 'current'));

  function renderChart() {
    chart?.destroy();
    chart = undefined;

    const el = document.querySelector<HTMLElement>('#chart-projection');
    if (!el || months.length === 0 || todayIndex < 0) return;

    const css = getComputedStyle(document.documentElement);
    const token = (name: string) => css.getPropertyValue(name).trim();
    const labels = { colors: token('--text-3'), fontSize: '12px', fontFamily: token('--font-mono') };
    const realColor = token('--chart-accent');
    const projectedColor = token('--acct-investment');

    // The two series share the current month so the line is continuous.
    const realData = months.map((m, i) => (i <= todayIndex ? m.balance : null));
    const projectedData = months.map((m, i) => (i >= todayIndex ? m.balance : null));

    chart = new ApexCharts(el, {
      series: [
        { name: $t('Réel'), data: realData },
        { name: $t('Projeté'), data: projectedData }
      ],
      chart: { type: 'area', height: 280, fontFamily: token('--font-ui'), toolbar: { show: false }, zoom: { enabled: false }, animations: { enabled: false } },
      colors: [realColor, projectedColor],
      stroke: { curve: 'smooth', width: [2.5, 2.5], dashArray: [0, 6] },
      fill: { type: 'gradient', gradient: { shadeIntensity: 1, opacityFrom: [0.35, 0.12], opacityTo: 0, stops: [0, 90, 100] } },
      markers: { size: 3, strokeWidth: 0, colors: [realColor, projectedColor] },
      dataLabels: { enabled: false },
      xaxis: {
        categories: months.map(m => formatMonthShort(m.month)),
        labels: { style: labels, rotate: 0, hideOverlappingLabels: true },
        axisBorder: { color: token('--border') },
        axisTicks: { show: false },
        crosshairs: { show: false }
      },
      yaxis: { labels: { style: labels, formatter: formatAxis } },
      grid: { borderColor: token('--border'), strokeDashArray: 0 },
      annotations: {
        xaxis: [{
          x: formatMonthShort(months[todayIndex].month),
          borderColor: token('--text-3'),
          strokeDashArray: 4,
          label: { text: $t('Aujourd\'hui'), style: { color: token('--text-3'), background: 'transparent', fontSize: '11px' }, orientation: 'horizontal' }
        }]
      },
      legend: { position: 'top', horizontalAlign: 'left', fontSize: '13px', labels: { colors: token('--text-2') }, markers: { size: 5, shape: 'circle', strokeWidth: 0, offsetX: -4 }, itemMargin: { horizontal: 12 } },
      tooltip: { theme: $theme, y: { formatter: (val: number) => formatAmount(val) } },
      responsive: [{ breakpoint: 640, options: { chart: { height: 240 }, xaxis: { labels: { rotate: -45, rotateAlways: true } } } }]
    });
    chart.render();
  }

  // Colors and labels are read when the chart is drawn: a theme or language change redraws it.
  $effect(() => {
    $theme; $lang; months; loading;
    untrack(() => { if (!loading) tick().then(renderChart); });
  });

  // A new account, or the toggle, reloads; the chart follows through `months`.
  $effect.pre(() => {
    const id = account?.id;
    const variable = includeVariable;
    untrack(() => {
      if (!id) return;
      if (id !== lastAccountId) loading = true;
      lastAccountId = id;
      void variable;
      loadData();
    });
  });

  onMount(() => {
    unsubscribeEvents = subscribeToEvents((event) => {
      if (event.type === 'transactions-changed' && event.accountId === account.id) loadData();
    });
  });

  onDestroy(() => {
    unsubscribeEvents?.();
    chart?.destroy();
  });
</script>

<div class="page-header head">
  <div>
    <h1 class="page-title">{$t('Solde prévisionnel')}</h1>
    <p class="page-meta">{$t('6 derniers mois et 6 prochains mois')}</p>
  </div>
  <label class="variable-toggle" title={$t('Moyenne des 3 derniers mois des opérations qui ne viennent pas d\'une échéance')}>
    <input type="checkbox" bind:checked={includeVariable} />
    {$t('Inclure les dépenses courantes')}
  </label>
</div>

{#if error}
  <div class="error-banner" role="alert">
    {error}
    <button class="error-banner-close" onclick={() => (error = '')} aria-label={$t('Fermer')}>×</button>
  </div>
{/if}

{#if loading}
  <div class="state-loading">{$t('Chargement des données financières…')}</div>
{:else if months.length === 0}
  {#if !error}
    <div class="state-empty">{$t('Aucune transaction ou échéance disponible pour générer une projection.')}</div>
  {/if}
{:else}
  <div class="chart-container">
    <div class="chart-header">
      <h3>{$t('Évolution du solde')}</h3>
      {#if lowest}
        <span class={['lowest', { negative: lowest.balance < 0 }]}>
          {$t('Solde le plus bas prévu')} : <strong>{formatAmount(lowest.balance)}</strong> · {formatMonthYear(lowest.month)}
        </span>
      {/if}
    </div>
    <div id="chart-projection"></div>
  </div>

  <div class="chart-container">
    <div class="chart-header">
      <h3>{$t('Détail mensuel')}</h3>
    </div>
    <div class="table-scroll">
      <table class="categories-table">
        <thead>
          <tr>
            <th>{$t('Mois')}</th>
            <th class="amount-col">{$t('Revenus')}</th>
            <th class="amount-col">{$t('Dépenses')}</th>
            <th class="amount-col">{$t('Net')}</th>
            <th class="amount-col">{$t('Solde')}</th>
          </tr>
        </thead>
        <tbody>
          {#each months as m}
            <tr class={{ 'current-row': m.kind === 'current' }}>
              <td>
                {formatMonthYear(m.month)}
                {#if m.kind === 'current'}
                  <span class="current-tag">{$t('Mois en cours')}</span>
                {:else}
                  <span class={['type-tag', { real: m.kind === 'past' }]}>{m.kind === 'past' ? $t('Réel') : $t('Projeté')}</span>
                {/if}
              </td>
              <td class="amount-col credit-text">
                {signed(m.revenue, '+')}
                {#if m.estimatedRevenue > 0}<span class="estimated">{$t('dont estimé')} {formatAmount(m.estimatedRevenue)}</span>{/if}
              </td>
              <td class="amount-col debit-text">
                {signed(m.expense, '−')}
                {#if m.estimatedExpense > 0}<span class="estimated">{$t('dont estimé')} {formatAmount(m.estimatedExpense)}</span>{/if}
              </td>
              <td class={['amount-col', { 'credit-text': net(m) > 0, 'debit-text': net(m) < 0 }]}>
                {net(m) === 0 ? '—' : (net(m) > 0 ? '+' : '−') + formatAmount(Math.abs(net(m)))}
              </td>
              <td class={['amount-col balance-cell', { 'credit-text': m.balance >= 0, 'debit-text': m.balance < 0 }]}>
                {formatAmount(m.balance)}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
  <div class="disclaimer">{$t('Les mois à venir combinent les échéances actives, les opérations déjà datées et, si l\'option est cochée, une estimation des dépenses courantes. Les montants sont indicatifs.')}</div>
{/if}

<style>
  .head { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; }

  .variable-toggle {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text-2);
    cursor: pointer;
  }

  .error-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin: 0 0 16px;
  }
  .error-banner-close {
    background: none;
    border: none;
    color: inherit;
    cursor: pointer;
    font-size: 16px;
    line-height: 1;
    padding: 0 4px;
    flex-shrink: 0;
  }

  .chart-container {
    min-width: 0;
    padding: 16px;
    margin-bottom: 16px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 12px;
  }
  .chart-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 4px 12px;
    min-height: 32px;
    margin-bottom: 12px;
  }
  h3 { margin: 0; font-size: 16px; font-weight: 500; color: var(--text-1); }

  .lowest { font-size: 13px; color: var(--text-3); }
  .lowest strong { font-family: var(--font-mono); font-weight: 500; color: var(--text-1); }
  .lowest.negative, .lowest.negative strong { color: var(--debit); }

  .table-scroll { overflow-x: auto; }
  .categories-table { width: 100%; border-collapse: collapse; font-size: 14px; }
  .categories-table th {
    height: 36px;
    padding: 0 8px;
    text-align: left;
    font-size: 12px;
    font-weight: 500;
    color: var(--text-3);
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
  }
  .categories-table td {
    height: 40px;
    padding: 4px 8px;
    border-bottom: 1px solid var(--border);
    color: var(--text-1);
    white-space: nowrap;
  }
  .categories-table tbody tr:last-child td { border-bottom: none; }
  .categories-table th.amount-col { text-align: right; }
  .amount-col { text-align: right; font-family: var(--font-mono); }
  .categories-table td.credit-text { color: var(--credit); }
  .categories-table td.debit-text { color: var(--debit); }
  .balance-cell { font-weight: 500; }

  .estimated {
    display: block;
    font-family: var(--font-ui);
    font-size: 11px;
    line-height: 1.2;
    color: var(--text-3);
  }

  .type-tag {
    margin-left: 8px;
    font-size: 11px;
    color: var(--text-3);
  }
  .type-tag.real { color: var(--text-2); }

  .current-row { background: var(--cobalt-light); }
  .current-row td:first-child { border-left: 3px solid var(--cobalt); padding-left: 5px; font-weight: 600; }
  .current-tag {
    display: inline-block;
    margin-left: 8px;
    padding: 2px 7px;
    font-size: 11px;
    font-weight: 600;
    color: var(--cobalt);
    background: var(--cobalt-dim);
    border-radius: 10px;
  }

  .disclaimer {
    font-size: 12.5px;
    color: var(--text-3);
    padding: 12px 16px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 8px;
  }
</style>
