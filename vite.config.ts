import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { execSync } from 'child_process'

/** The commit this bundle was built from (session reports carry it, so one build can be compared with the next). */
function buildId(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7)
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev'
  } catch {
    return 'dev'
  }
}

/**
 * The game's stylesheet must not hold up the boot splash (index.html). A plain stylesheet link
 * blocks all drawing until it has arrived, which on a weak signal was three seconds of white
 * page. So in the built index.html it becomes a preload that turns itself into the stylesheet
 * when it lands (same priority, nothing waits on it), and main.tsx holds React's first render
 * until it is applied (`appStylesReady`). Dev serves CSS through JavaScript and is untouched.
 */
function stylesheetAfterSplash(): Plugin {
  return {
    name: 'aweborn-stylesheet-after-splash',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.path.endsWith('index.html')) return html
        return html.replace(
          /<link rel="stylesheet"( crossorigin)? href="(\/assets\/index-[^"]+\.css)">/,
          (_m, cross: string | undefined, href: string) =>
            `<link rel="preload" as="style"${cross ?? ''} href="${href}" data-app-css onload="this.onload=null;this.rel='stylesheet'">`,
        )
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), stylesheetAfterSplash()],
  define: { __BUILD__: JSON.stringify(buildId()) },
  resolve: {
    alias: {
      '@aweborn/shared': path.resolve(__dirname, 'shared'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: path.resolve(__dirname, 'index.html'),
        // Print-size World Index art for card print files (scripts/cards/build-batch.mjs)
        cardArt: path.resolve(__dirname, 'card-art.html'),
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'https://r3hw3vo49l.execute-api.us-east-1.amazonaws.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
})

