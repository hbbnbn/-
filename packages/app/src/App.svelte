<script lang="ts">
  import { onMount } from 'svelte';
  import { APP_SUBTITLE, APP_TITLE, APP_VERSION, BUILD_MODE } from './lib/build-info';
  import { HOME_HREF } from './lib/router';
  import { HashRouter } from './lib/router.svelte';
  import { getPlatform } from './platform';

  // Оболочка-заготовка: экраны ролей, дизайн-система и правило кнопки «назад» появятся позже (src/screens).
  const router = new HashRouter();

  onMount(() => {
    const stop = router.start(window);
    void getPlatform().then((platform) => platform.appReady());
    return stop;
  });
</script>

<main class="shell">
  {#if router.route.name === 'home'}
    <h1 data-testid="app-home-title">{APP_TITLE}</h1>
    <p class="subtitle">{APP_SUBTITLE}</p>
    {#if BUILD_MODE === 'demo'}
      <p class="note" data-testid="app-home-demo-note">Демонстрационная версия — записаться в ней нельзя</p>
    {/if}
  {:else}
    <h1 data-testid="app-notfound-title">Экран не найден</h1>
    <p><a href={HOME_HREF}>На главный экран</a></p>
  {/if}
  <p class="version">Версия {APP_VERSION}</p>
</main>

<style>
  .shell {
    max-width: 40rem;
    margin: 0 auto;
    padding: 1.5rem 1rem;
  }

  h1 {
    margin: 0 0 0.25rem;
    font-size: 1.75rem;
    line-height: 1.2;
  }

  .subtitle {
    margin: 0 0 1rem;
  }

  .note {
    margin: 0 0 1rem;
    padding: 0.75rem 1rem;
    border-radius: 0.5rem;
    background: var(--note-bg);
  }

  .version {
    margin: 2rem 0 0;
    color: var(--muted);
    font-size: 0.875rem;
  }
</style>
