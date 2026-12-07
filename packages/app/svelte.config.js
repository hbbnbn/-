/** @type {import('@sveltejs/vite-plugin-svelte').SvelteConfig} */
export default {
  compilerOptions: {
    // Только руны Svelte 5: старый синтаксис ($:, export let) не компилируется.
    runes: true,
  },
};
