<script lang="ts">
  import CategorizationRules from './CategorizationRules.svelte';

  let { account } = $props();
</script>

<CategorizationRules {account} />
