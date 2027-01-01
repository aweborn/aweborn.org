/**
 * What draws the 3D scene on this device, asked once before the canvas exists.
 *
 * `webgl`: the browser can make a WebGL context at all. Asked up front because an error
 * boundary can't catch three.js failing to create one.
 *
 * `software`: there is no graphics chip behind it; the processor draws every pixel
 * (SwiftShader in Chrome, llvmpipe on Linux, Microsoft's Basic Render Driver, a remote
 * desktop, most automated browsers, page-speed testers). Measured 2027-01-01
 * (docs/research/2027-01-load-speed): such a device spent about half a second on each frame
 * at the resolution and smoothing a phone gets, so the loading screen stayed for seconds and
 * the game ran at 2 to 8 frames a second. The scene therefore starts small and plain for it
 * (Scene.tsx, qualityStore.ts). The interface is drawn by the page and stays sharp.
 */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i

function probe(): { webgl: boolean; software: boolean } {
  if (typeof document === 'undefined') return { webgl: false, software: false }
  try {
    const canvas = document.createElement('canvas')
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null
    if (!gl) return { webgl: false, software: false }
    let name = ''
    try {
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      name = String((info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '')
    } catch { /* a browser that won't say: treated as a real graphics chip */ }
    // Hand the probe's context back at once: browsers allow only a few at a time
    try { gl.getExtension('WEBGL_lose_context')?.loseContext() } catch { /* nothing to give back */ }
    return { webgl: true, software: SOFTWARE.test(name) }
  } catch {
    return { webgl: false, software: false }
  }
}

export const gpu = probe()

/**
 * The scene's resolution when the processor draws it: half the page's pixels each way, a
 * quarter of the work. Measured: a frame went from about 430 ms to under 50 at desktop size.
 */
export const SOFTWARE_DPR = 0.5
