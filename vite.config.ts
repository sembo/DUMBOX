import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Relative paths so the build works from any sub-path (e.g. GitHub Pages /DrumBox/).
  base: './',
  plugins: [svelte()],
  // Reachable from an iPhone on the same Wi-Fi during development.
  server: { host: true },
})
