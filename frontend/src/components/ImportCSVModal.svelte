<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import { escape } from '../lib/escape.ts';
  import { onMount } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { self } from '../lib/events';
  import { lang, t } from '../lib/i18n.ts';
  import { api } from '../lib/api.js';
  import TransactionMatchRow from './TransactionMatchRow.svelte';
  import CategoryChip from './CategoryChip.svelte';

  let { account, oncreated, onclose } = $props();


  type Status = 'new' | 'duplicate' | 'pending' | 'possible' | 'trashed';
  interface Row {
    line: number; status: Status; date: string; tiers: string; details: string | null;
    category: string | null; amount: number; match: { date: string; tiers: string } | null;
  }
  interface Mapping {
    date: number; tiers: number; details: number | null; category: number | null;
    amount: number | null; debit: number | null; credit: number | null; date_order: 'dmy' | 'ymd' | 'mdy';
  }
  interface Columns { header: string[]; sample: string[][]; mapping: Mapping }
  interface PastImport {
    id: string; filename: string | null; created_at: string; imported_count: number; matched_count: number;
    remaining: number; undone_at: string | null;
  }

  // Rows drawn per section: a full history holds thousands of them.
  const PAGE = 100;
  // What needs a decision comes first.
  const SECTIONS: Array<{ status: Status; title: string; help: string }> = [
    { status: 'possible', title: 'À vérifier', help: 'Même jour et même montant qu\'une opération du compte, sous un autre nom. Cochez celles qui sont vraiment différentes.' },
    { status: 'pending', title: 'À rapprocher', help: 'Ces lignes confirment des opérations déjà prévues dans le compte : rien n\'est ajouté. Cochez celles à ajouter quand même comme nouvelles opérations.' },
    { status: 'new', title: 'Nouvelles', help: '' },
    { status: 'trashed', title: 'Dans la corbeille', help: 'Vous avez supprimé ces opérations. Cochez celles à importer de nouveau.' },
    { status: 'duplicate', title: 'Déjà présentes', help: 'Ces opérations sont déjà dans le compte.' },
  ];

  function firstPage(): Record<Status, number> {
    return { new: PAGE, duplicate: PAGE, pending: PAGE, possible: PAGE, trashed: PAGE };
  }

  let csv = '';
  let filename = $state('');
  let preview: {
    rows: Row[]; counts: Record<Status, number>; skipped: number; skipped_lines: number[]; other_account: boolean; columns?: Columns;
  } | null = $state.raw(null);
  // What the file needs to be told before it can be read.
  let ofxAccounts: Array<{ id: string; label: string; count: number }> = $state.raw([]);
  let columns: Columns | null = $state.raw(null);
  let mapping: Mapping | null = $state(null);
  let splitAmount = $state(false);
  // Sent again with the confirmation, so the file is read the way it was shown.
  let choices: Record<string, unknown> = {};
  const selected = new SvelteSet<number>();
  let shown: Record<Status, number> = $state(firstPage());
  let busy = $state(false);
  let error = $state('');
  let result = $state('');
  let importId: string | null = $state(null); // the import just made, while it can be undone from here
  let history: PastImport[] = $state.raw([]);
  let toUndo: string | null = $state(null);   // waiting for the confirmation

  onMount(loadHistory);

  async function loadHistory() {
    try {
      history = await api.get(`/api/accounts/${account.id}/imports`);
    } catch (err: any) {
      error = err.message;
    }
  }

  let chosen = $derived(preview ? preview.rows.filter(r => selected.has(r.line)) : []);
  let matched = $derived(preview ? preview.rows.filter(r => r.status === 'pending' && !selected.has(r.line)).length : 0);
  let income = $derived(chosen.reduce((sum, r) => sum + Math.max(r.amount, 0), 0));
  let expenses = $derived(chosen.reduce((sum, r) => sum + Math.min(r.amount, 0), 0));

  const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
  const frenchDate = (iso: string) => iso.split('-').reverse().join('/');

  async function readFile(file: File | undefined) {
    if (!file) return;
    preview = null;
    columns = null;
    ofxAccounts = [];
    choices = {};
    filename = file.name;
    try {
      const buffer = await file.arrayBuffer();
      try {
        csv = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
      } catch {
        csv = new TextDecoder('iso-8859-1').decode(buffer);
      }
    } catch (err: any) {
      error = err.message || $t('Erreur lors de l\'import');
      return;
    }
    await analyze();
  }

  async function analyze() {
    busy = true;
    error = '';
    try {
      const data = await api.post(`/api/accounts/${account.id}/import`, { csv, filename, preview: true, ...choices });
      if (data.needs === 'account') {
        ofxAccounts = data.accounts;
        return;
      }
      if (data.needs === 'mapping') {
        editColumns(data);
        return;
      }
      ofxAccounts = [];
      columns = null;
      if (data.columns) choices = { format: 'csv', mapping: data.columns.mapping };
      selected.clear();
      for (const r of data.rows) if (r.status === 'new') selected.add(r.line);
      shown = firstPage();
      preview = data;
    } catch (err: any) {
      error = err.message || $t('Erreur lors de l\'import');
    } finally {
      busy = false;
    }
  }

  function editColumns(c: Columns) {
    preview = null;
    columns = c;
    mapping = { ...c.mapping };
    splitAmount = c.mapping.amount === null;
  }

  function chooseAccount(id: string) {
    choices = { ofx_account: id };
    analyze();
  }

  function applyColumns() {
    if (!mapping) return;
    choices = {
      format: 'csv',
      mapping: splitAmount ? { ...mapping, amount: null } : { ...mapping, debit: null, credit: null },
    };
    analyze();
  }

  let columnsReady = $derived(mapping !== null && (splitAmount ? mapping.debit !== null && mapping.credit !== null && mapping.debit !== mapping.credit : mapping.amount !== null));

  async function confirmImport() {
    if (!preview || busy) return;
    busy = true;
    error = '';
    try {
      const data = await api.post(`/api/accounts/${account.id}/import`, {
        csv,
        filename,
        ...choices,
        include_lines: preview.rows.filter(r => r.status !== 'new' && selected.has(r.line)).map(r => r.line),
        exclude_lines: preview.rows.filter(r => r.status === 'new' && !selected.has(r.line)).map(r => r.line),
      });
      result = `${data.imported} ${$t('opérations importées')}, ${data.matched} ${$t('rapprochées')}, ${data.ignored} ${$t('ignorées')}`;
      importId = data.import_id;
      oncreated?.();
    } catch (err: any) {
      error = err.message || $t('Erreur lors de l\'import');
    } finally {
      busy = false;
    }
  }

  async function undo(id: string) {
    busy = true;
    error = '';
    try {
      const data = await api.post(`/api/accounts/${account.id}/imports/${id}/undo`, {});
      result = `${$t('Import annulé')} : ${data.removed} ${$t('opérations dans la corbeille')}, ${data.unmatched} ${$t('remises en attente')}`;
      importId = null;
      oncreated?.();
    } catch (err: any) {
      error = err.message;
    } finally {
      toUndo = null;
      busy = false;
    }
  }

  function toggle(line: number, checked: boolean) {
    if (checked) selected.add(line); else selected.delete(line);
  }

  function close() {
    if (!busy) onclose?.();
  }
</script>


<div class="modal-overlay" onclick={self(() => { if ((!preview && !columns) || result) close(); })} {@attach fromAction(escape, () => close)} role="presentation">
  <div class={['modal-box import-box', { 'has-preview': (preview || columns) && !result }]} role="dialog" aria-modal="true" aria-labelledby="import-title" tabindex="-1">
    <h2 class="modal-title" id="import-title">{$t('Importer un relevé')}</h2>

    {#if error}
      <div class="error-banner" role="alert">{error}</div>
    {/if}

    {#if result}
      <p class="done" role="status">{result}</p>
      <div class="modal-footer">
        {#if importId}
          {const id = $derived(importId)}
          <button class="btn btn-danger-ghost" onclick={() => undo(id)} disabled={busy}>{$t('Annuler cet import')}</button>
        {/if}
        <button class="btn btn-primary" onclick={close}>{$t('Fermer')}</button>
      </div>
    {:else}
      <div class="field">
        <label for="import-file">{$t('Fichier OFX ou CSV de votre banque, ou export BankPerfect')}</label>
        <input id="import-file" type="file" accept=".csv,.ofx,.qfx,.txt,.tsv" disabled={busy} onchange={(e) => readFile(e.currentTarget.files?.[0])} />
      </div>

      {#if busy && !preview}
        <p class="note" role="status">{$t('Analyse du fichier…')}</p>
      {/if}

      {#if !preview && !columns && ofxAccounts.length === 0 && !busy && history.length > 0}
        <div class="history">
          <h3>{$t('Derniers imports')}</h3>
          {#each history as h (h.id)}
            <div class="past">
              <div class="past-info">
                <div class="past-name">{h.filename ?? $t('Fichier sans nom')}</div>
                <div class="past-meta">
                  {new Date(h.created_at).toLocaleString($lang === 'en' ? 'en-GB' : 'fr-FR', { dateStyle: 'short', timeStyle: 'short' })} ·
                  {h.imported_count} {$t('ajoutées')}, {h.matched_count} {$t('rapprochées')}
                </div>
              </div>
              {#if h.undone_at}
                <span class="past-meta">{$t('Annulé')}</span>
              {:else if toUndo !== h.id}
                <button class="btn btn-ghost" onclick={() => (toUndo = h.id)}>{$t('Annuler cet import')}</button>
              {/if}
            </div>
            {#if toUndo === h.id}
              <div class="confirm">
                <p>{h.remaining} {$t('opérations iront dans la corbeille, même celles modifiées depuis.')}</p>
                <button class="btn btn-ghost" onclick={() => (toUndo = null)}>{$t('Garder')}</button>
                <button class="btn btn-danger-ghost" onclick={() => undo(h.id)}>{$t('Confirmer l\'annulation')}</button>
              </div>
            {/if}
          {/each}
        </div>
      {/if}

      {#if ofxAccounts.length > 0}
        <p class="note">{$t('Ce fichier contient plusieurs comptes. Lequel correspond à')} « {account.name} » ?</p>
        <div class="choices">
          {#each ofxAccounts as a (a.id)}
            <button class="btn btn-ghost" disabled={busy} onclick={() => chooseAccount(a.id)}>{a.label} ({a.count} {$t('opérations')})</button>
          {/each}
        </div>
      {/if}

      {#if columns && mapping}
        {const header = $derived(columns.header)}
        <div class="sections">
          <p class="note">{$t('Vérifiez à quoi correspond chaque colonne. Ce choix est gardé pour les prochains fichiers de ce compte.')}</p>
          <div class="sample">
            <table>
              <thead><tr>{#each header as h}<th>{h}</th>{/each}</tr></thead>
              <tbody>
                {#each columns.sample as cells}<tr>{#each header as _, i}<td>{cells[i] ?? ''}</td>{/each}</tr>{/each}
              </tbody>
            </table>
          </div>

          {#snippet picker(id: string, label: string, key: 'date' | 'tiers' | 'details' | 'category' | 'amount' | 'debit' | 'credit', optional: boolean)}
            <div class="field">
              <label for={id}>{$t(label)}</label>
              <select {id} bind:value={mapping![key]}>
                {#if optional}<option value={null}>{$t('Aucune')}</option>{:else if mapping![key] === null}<option value={null} disabled>{$t('Choisir')}</option>{/if}
                {#each header as h, i}<option value={i}>{h || `${$t('Colonne')} ${i + 1}`}</option>{/each}
              </select>
            </div>
          {/snippet}

          <div class="grid">
            {@render picker('map-date', 'Date', 'date', false)}
            <div class="field">
              <label for="map-order">{$t('Format de date')}</label>
              <select id="map-order" bind:value={mapping.date_order}>
                <option value="dmy">{$t('jour/mois/année')}</option>
                <option value="ymd">{$t('année-mois-jour')}</option>
                <option value="mdy">{$t('mois/jour/année')}</option>
              </select>
            </div>
            {@render picker('map-tiers', 'Tiers', 'tiers', false)}
            {@render picker('map-details', 'Détails', 'details', true)}
            <div class="field">
              <label for="map-split">{$t('Montants')}</label>
              <select id="map-split" bind:value={splitAmount}>
                <option value={false}>{$t('Une colonne, avec le signe')}</option>
                <option value={true}>{$t('Une colonne débit et une colonne crédit')}</option>
              </select>
            </div>
            {@render picker('map-category', 'Catégorie', 'category', true)}
            {#if splitAmount}
              {@render picker('map-debit', 'Débit', 'debit', false)}
              {@render picker('map-credit', 'Crédit', 'credit', false)}
            {:else}
              {@render picker('map-amount', 'Montant', 'amount', false)}
            {/if}
          </div>
        </div>
      {/if}

      {#if preview}
        {#if preview.other_account}
          <div class="error-banner" role="alert">{$t('Ce fichier ne vient pas du même compte bancaire que le dernier import. Vérifiez que vous êtes dans le bon compte.')}</div>
        {/if}
        {#if preview.columns}
          {const c = $derived(preview.columns)}
          <button class="btn btn-ghost columns-btn" onclick={() => editColumns(c)} disabled={busy}>{$t('Modifier les colonnes')}</button>
        {/if}
        {#if preview.skipped > 0}
          <p class="note">
            {preview.skipped} {$t('lignes ignorées, sans date ou sans montant. Lignes :')}
            {preview.skipped_lines.join(', ')}{preview.skipped > preview.skipped_lines.length ? '…' : ''}
          </p>
        {/if}

        <div class="sections">
          {#each SECTIONS as section (section.status)}
            {const rows = $derived(preview.rows.filter(r => r.status === section.status))}
            {const checked = $derived(rows.filter(r => selected.has(r.line)).length)}
            {#if rows.length > 0}
              <details open={section.status !== 'duplicate'}>
                <summary>{$t(section.title)} <span class="count">{rows.length}</span></summary>
                {#if section.help}<p class="note">{$t(section.help)}</p>{/if}
                <label class="all">
                  <input
                    type="checkbox"
                    checked={checked === rows.length}
                    indeterminate={checked > 0 && checked < rows.length}
                    onchange={(e) => { const on = e.currentTarget.checked; for (const r of rows) toggle(r.line, on); }}
                  />
                  {$t('Tout sélectionner')}
                </label>
                <div class="rows">
                  {#each rows.slice(0, shown[section.status]) as r (r.line)}
                    <TransactionMatchRow
                      tx={{ date: frenchDate(r.date), tiers: r.tiers, details: r.details }}
                      checked={selected.has(r.line)}
                      onToggle={(on) => toggle(r.line, on)}
                    >
                      {#if r.match && (section.status === 'possible' || section.status === 'pending')}
                        <div class="match">{$t('Dans le compte :')} {r.match.tiers}{r.match.date !== r.date ? `, ${frenchDate(r.match.date)}` : ''}</div>
                      {:else if section.status !== 'duplicate' && r.category}
                        <div class="category"><CategoryChip name={r.category} size={14} /></div>
                      {/if}
                      <div class={['amount', { debit: r.amount < 0 }]}>{euros.format(r.amount)}</div>
                    </TransactionMatchRow>
                  {/each}
                </div>
                {#if rows.length > shown[section.status]}
                  <button class="btn btn-ghost more" onclick={() => (shown[section.status] += PAGE)}>
                    {$t('Afficher plus')} ({rows.length - shown[section.status]})
                  </button>
                {/if}
              </details>
            {/if}
          {/each}
        </div>

        <p class="totals">
          {$t('Entrées')} <strong>{euros.format(income)}</strong>
          {$t('Sorties')} <strong>{euros.format(expenses)}</strong>
          {#if matched > 0}{$t('À rapprocher')} <strong>{matched}</strong>{/if}
        </p>
      {/if}

      <div class="modal-footer">
        <button class="btn btn-ghost" onclick={close} disabled={busy}>{$t('Annuler')}</button>
        {#if columns}
          <button class="btn btn-primary" onclick={applyColumns} disabled={busy || !columnsReady}>{$t('Continuer')}</button>
        {:else}
        <button class="btn btn-primary" onclick={confirmImport} disabled={busy || chosen.length + matched === 0}>
          {busy && preview ? $t('Importation...') : preview ? (chosen.length === 0 && matched > 0 ? `${$t('Rapprocher')} (${matched})` : `${$t('Importer')} (${chosen.length})`) : $t('Importer')}
        </button>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .import-box { display: flex; flex-direction: column; overflow: hidden; }
  .import-box.has-preview { width: 680px; }
  .sections { overflow-y: auto; min-height: 0; display: flex; flex-direction: column; gap: 14px; }
  .rows { border: 1px solid var(--border); border-radius: 6px; overflow: hidden; }
  summary { cursor: pointer; font-size: 14px; font-weight: 500; color: var(--text-1); }
  .count { margin-left: 4px; font-family: var(--font-mono); color: var(--text-2); }
  .note { margin: 6px 0; font-size: 13px; color: var(--text-2); }
  .done { font-size: 14px; color: var(--text-1); }
  .all { display: flex; align-items: center; gap: 10px; padding: 8px 13px; font-size: 13px; color: var(--text-2); cursor: pointer; }
  .all input { accent-color: var(--accent); }
  .match { flex-shrink: 1; min-width: 0; max-width: 40%; color: var(--text-2); overflow-wrap: anywhere; }
  .amount { flex-shrink: 0; font-family: var(--font-mono); font-weight: 500; color: var(--credit); }
  .amount.debit { color: var(--debit); }
  .category { flex-shrink: 1; min-width: 0; max-width: 35%; }
  .more { margin-top: 8px; }
  .choices { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
  .choices .btn { justify-content: flex-start; }
  .columns-btn { align-self: flex-start; margin-bottom: 12px; flex-shrink: 0; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 12px; }
  .sample { overflow-x: auto; flex-shrink: 0; border: 1px solid var(--border); border-radius: 6px; }
  .sample table { border-collapse: collapse; font-size: 12px; color: var(--text-2); }
  .sample th, .sample td { padding: 6px 10px; text-align: left; white-space: nowrap; max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
  .sample th { font-weight: 500; color: var(--text-1); border-bottom: 1px solid var(--border); }
  @media (max-width: 600px) { .grid { grid-template-columns: 1fr; } }
  .history { overflow-y: auto; min-height: 0; }
  .history h3 { margin: 4px 0; font-size: 14px; font-weight: 500; color: var(--text-1); }
  .past { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid var(--border); }
  .past-info { flex: 1; min-width: 0; }
  .past-name { font-size: 13px; color: var(--text-1); overflow-wrap: anywhere; }
  .past-meta { font-size: 12px; color: var(--text-2); }
  .confirm { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding-bottom: 12px; }
  .confirm p { flex-basis: 100%; margin: 0; font-size: 13px; color: var(--text-1); }
  .totals { margin: 14px 0 0; font-size: 13px; color: var(--text-2); }
  .totals strong { margin-right: 14px; font-family: var(--font-mono); font-weight: 500; color: var(--text-1); }
</style>
