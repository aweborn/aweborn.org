import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { execSync } from 'child_process'
import { readFileSync } from 'fs'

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

/**
 * What's new, in the page itself (2027-01-01). The newest lines of src/lib/updates.json are written
 * into index.html's boot splash, so they are on screen with the first paint and in what a reader
 * without JavaScript is served. React's loading screen draws the same block from the same file
 * (LoadingScreen.tsx → WhatsNew), in the same place. Runs in dev too.
 */
function whatsNewInSplash(): Plugin {
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return {
    name: 'aweborn-whats-new-in-splash',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (!html.includes('<!--whats-new-->')) return html
        const updates = JSON.parse(readFileSync(path.resolve(__dirname, 'src/lib/updates.json'), 'utf8')) as { date: string; text: string }[]
        const items = updates.slice(0, 3).map((u) => {
          const [, m, d] = u.date.split('-').map(Number)
          return `<li><time datetime="${esc(u.date)}">${MONTHS[m - 1]} ${d}</time><span>${esc(u.text)}</span></li>`
        })
        return html.replace('<!--whats-new-->', `<section class="whats-new" aria-label="What's new"><h2>What's new</h2><ul>${items.join('')}</ul></section>`)
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), stylesheetAfterSplash(), whatsNewInSplash()],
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

