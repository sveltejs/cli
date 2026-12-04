<script>
    let { items } = $props();

    const example = '{@const not = "a tag"}';
</script>

<style lang="scss">
    $accent: red;

    ul { li { color: $accent; } }
</style>

<!-- {@const not = 'a tag'} -->
<ul title={example}>
    {#each items as item}{const doubled = $derived(item * 2)}<li>{doubled}</li>{/each}

  {#each   items as item  }
        {const   tripled   =   $derived(item * 3)   }
    <li
      class="odd">{ tripled }</li>
  {/each}
</ul>
