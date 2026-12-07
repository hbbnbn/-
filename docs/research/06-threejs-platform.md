# 06 — three.js r187 platform ground truth: backends, depth precision, large coordinates, headless verification

Topic key `renderer`. Compiled 2026-12-07 from tests run in this sandbox. Units: metres, milliseconds, pixels. Colour differences are in 8-bit steps (x/255).
Evidence tags: **[M]** number measured here by a lab script; **[V]** screenshot opened and looked at by me; **[S]** read in the installed `three@0.187.0` source, not executed; **[C]** computed from a formula.
`LAB` = `/tmp/claude-0/s/134213740655/scratchpad/lab/renderer` (scratch space; it can be wiped, section 8 lists what to recreate).

## Ten-line summary

1. **WebGPU works here.** Chromium 158 (headless shell and full Chromium) gives a SwiftShader adapter, a device and a presentable, screenshot-able canvas with `--enable-unsafe-webgpu --use-angle=vulkan --enable-features=Vulkan` plus a Vulkan ICD in the environment (`VK_ICD_FILENAMES=<chromium dir>/vk_swiftshader_icd.json`, already implied by the sandbox default `CHROMIUM_WEBGL_RENDERER=swiftshader-llvm-fast`). Without flags `requestAdapter()` is `null` and `WebGPURenderer` falls back to WebGL2 with a console warning [M].
2. **All three renderers are correct** for PBR + PCF-shadowed directional light + PMREM environment [V]. Classic `WebGLRenderer` and `WebGPURenderer` on WebGL2 differ only in the background colour; the WebGL2 and WebGPU backends of `WebGPURenderer` differ on 0.08 % of pixels (built-in materials) and 0.02 % (custom TSL) [M].
3. **Frame time, 1280×720, 197,506 triangles, one 4096² PCF shadow map, SwiftShader on 4 cores:** classic 236 ms, `WebGPURenderer`/WebGL2 226 ms, `WebGPURenderer`/WebGPU 323 ms. 1920×1080 with bloom: 469 / 474 / 877 ms [M].
4. **WebGPU-only in r187:** storage textures (throw on WebGL2), indirect draws (silently ignored), struct + atomics (throw). Compute over storage buffers runs on WebGL2 (transform feedback), but a random-access read of another buffer returns wrong data without `.setPBO(true)` [M].
5. **Depth:** standard depth is unusable at this scale (86 % of planet pixels wrong). `logarithmicDepthBuffer: true` and `reversedDepthBuffer: true` (same option name in both renderers) are each clean (0 % wrong) with shadows, post-processing and 4× MSAA on all three renderers. Reversed depth is clean only on a float depth buffer: direct-to-canvas WebGL on a true 24-bit buffer gives 96.5 % wrong [M].
6. **Passing both options is the safe constructor call:** reversed depth wins where it is available; when `EXT_clip_control` is missing the renderer drops to logarithmic depth instead of standard depth (simulated here, 0 % wrong both ways) [M]. Two passes with a depth clear fix the planet but not 1 mm separation at 50–100 m [M].
7. **Large coordinates (6,700 km from origin):** `WebGPURenderer` naive is destroyed (21–29 % wrong pixels, jumps between frames); classic keeps geometry but displaces shadows (1.8 %). A floating origin (camera-relative positions computed in JS doubles) is pixel-identical to the at-origin reference on all three, with shadows and post-processing. `renderer.highPrecision = true` also fixes `WebGPURenderer` [M].
8. **WebXR** exists on `WebGPURenderer` (`renderer.xr`, shared `XRManager`) for both backends. The WebGPU backend needs the `'webgpu'` session feature and `XRGPUBinding`, which Chromium 158 exposes only behind a flag; the official examples switch to a second renderer with `forceWebGL: true`. Multiview is WebGL2-only. Nothing XR could be run here [S][M].
9. **Textures on SwiftShader:** 2D limit 8192 (cube 8192, 3D 2048), anisotropy 16 with a measurable effect, half-float and float targets render and filter linearly, render-target mipmaps regenerate after each render, KTX2 (ETC1S, UASTC, ASTC, BC7, RGBA16F), HDR and EXR load on all three, array/3D textures and array/3D render targets work on the WebGL2 backend. An oversized texture is auto-resized only by classic `WebGLRenderer`; `WebGPURenderer` errors and draws black [M][V].
10. **Headless verification:** Playwright `chromium.launch()` + `page.screenshot()` after the page raises `window.__done`. Three separate launches give identical pixels on every renderer. `canvas.toDataURL()` is only valid in the task that rendered (WebGL) unless `preserveDrawingBuffer`. Wall-clock and TSL `time` break determinism and Playwright's fake clock does not restore it. One heavy 1080p frame costs 0.35–0.9 s; a whole single-frame capture 5–7 s. Script: `LAB/shot.cjs` [M].

## Recommendation

| Decision | Choice | Evidence |
|---|---|---|
| Renderer | `WebGPURenderer` from `three/webgpu`, materials in TSL (`three/tsl`), one code path. WebGPU backend on real GPUs, automatic WebGL2 fallback elsewhere. Pin `three@0.187.0`. | §2: both backends render the same picture; WebGL2 backend is as fast as classic here |
| Depth | Construct with `reversedDepthBuffer: true, logarithmicDepthBuffer: true`; read `renderer.reversedDepthBuffer` / `renderer.logarithmicDepthBuffer` after `await renderer.init()` and branch post-processing depth maths on them. Camera near 0.05 m, far 1e7 m, one scene, one pass. | §3.2, §3.6 |
| Render path | Always through a render target (keep tone mapping or sRGB output on, or use `RenderPipeline` + `pass()`), never linear direct-to-canvas, so reversed depth gets a float32 depth buffer on WebGL2 too. | §3.2 row "linear direct to canvas" |
| Coordinates | Floating origin: camera at (0,0,0), every object position = true position − camera position, computed in JS doubles each frame. Keep `highPrecision` off (not needed; documented as incompatible with instancing). | §4 |
| Feature budget | Only what both backends do: no storage textures, indirect draws or atomics for anything the picture depends on. Compute is optional polish with a CPU path; use `.setPBO(true)` for random-access reads. | §2.3 |
| Textures | Author for 8192 max edge, ship KTX2; never rely on automatic downscaling. Single-channel data textures only through explicit TSL `.r`. | §6, Gotchas 3 |
| XR | Plan VR on the WebGL2 backend (`forceWebGL: true` renderer created on session start, as `setupWebGLXRFallback` does); `outputBufferType: UnsignedByteType` as in the examples. | §5 |
| Verification here | Bulk checks on the WebGL2 backend (fast, deterministic), a smoke run on the WebGPU backend with the three flags, `page.screenshot()`, an explicit simulation clock, one render per animation frame, compare with `imgdiff.py`. | §7 |

Risks: (a) SwiftShader is not a GPU — real-GPU speed, driver bugs and true 24-bit WebGPU depth are unverified; (b) the WebGL2 backend silently ignores or throws on WebGPU-only features, so every feature needs a run on both backends; (c) r187 API churn (renames and removals listed in §2.4); (d) `EXT_clip_control` absence was only simulated; (e) real GPUs allow 16384 textures, the sandbox 8192, so large-texture paths cannot be exercised here; (f) XR is unrunnable here.

## 0. Test bed

| Item | Value |
|---|---|
| Node / Playwright | v22.23.5 / 1.63.0 (`/opt/node-tools/node_modules/playwright`), browsers in `/opt/pw-browsers` |
| Browsers | Chromium 158.0.8127.88: headless shell (default `chromium.launch()`) and full Chromium new headless (`channel: 'chromium'`). `headless: false` cannot launch. |
| Sandbox wrapper | `chrome-headless-shell` is a shell script that removes a caller's `--use-gl=swiftshader*`, `--use-angle=swiftshader*`, `--use-gl=angle` unless `CHROMIUM_KEEP_GL_SWITCHES=1`. `--use-angle=vulkan` passes through. |
| WebGL2 rasteriser | `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`; with `CHROMIUM_WEBGL_RENDERER=lavapipe-patched`: `ANGLE (Mesa, Vulkan 1.4.335 (llvmpipe (LLVM 20.1.2 256 bits)), llvmpipe)` |
| three.js | `three@0.187.0` from registry.npmjs.org. Builds: `three.core.js` 1.47 MB (shared), `three.module.js` 0.66 MB (`WebGLRenderer`), `three.tsl.js` 1.07 MB, `three.webgpu.js` 1.35 MB. `three` and `three/webgpu` both import `three.core.js`, so addons imported through `three` worked with `WebGPURenderer` (RoomEnvironment, KTX2Loader, HDRLoader, EXRLoader). |
| Machine | Intel Xeon 2.30 GHz, 4 cores, 16 GB RAM, load average 0.7–2.5 during timings (other agents running) |
| Serving | `LAB/server.mjs` on http://localhost:5311, `Cache-Control: no-store`, COOP/COEP headers (`crossOriginIsolated` true) |
| Page protocol | page sets `window.__done = true` (+ `window.__result`, `window.__error`); one `render()` per `requestAnimationFrame`; `setPixelRatio(1)` |
| Renderer kinds | `?r=webgl` classic `WebGLRenderer`; `?r=webgpu-gl` `WebGPURenderer({forceWebGL:true})`; `?r=webgpu` `WebGPURenderer()` with the flags of §1 |

## 1. WebGPU in this sandbox over http://localhost

Probe page `LAB/pages/gpu-probe.html` separates five stages; runner `LAB/probe-one.cjs`, flag matrix `LAB/probe-webgpu.cjs` (results `LAB/out/probe-webgpu-shell_.json`, `LAB/out/probe-webgpu-full_.json`). Sandbox default environment unless stated. "Canvas" = a WebGPU canvas configured, cleared green and found green in `page.screenshot()`.

| Launch `args` (+ env) | `navigator.gpu` | Adapter / device | Offscreen render + readback, compute | Canvas |
|---|---|---|---|---|
| none | present | `requestAdapter()` → `null` ("No available adapters.") | – | – |
| `--enable-features=WebGPU` | present | `null` | – | – |
| `--use-angle=vulkan` | present | `null` | – | – |
| `--enable-unsafe-webgpu` | present | `google/swiftshader`, `isFallbackAdapter: true`, device OK | `[0,255,0,255]`, compute `[1,8,15,22]` OK | fails: `OperationError: A valid external Instance reference no longer exists.` |
| … `+ --enable-features=Vulkan` | present | OK | OK | fails (white) |
| … `+ --use-angle=vulkan` | present | OK | OK | fails (white) |
| **`--enable-unsafe-webgpu --use-angle=vulkan --enable-features=Vulkan`** | present | OK | OK | **OK** — shell 3/3 and full Chromium 2/2 runs in the last check, 5/5 and 3/3 earlier |
| same, wrapper env emptied (`CHROMIUM_WEBGL_RENDERER=`), no `VK_*` | present | OK | OK | fails (same OperationError) |
| same, wrapper env emptied, `VK_ICD_FILENAMES=/opt/pw-browsers/chromium-1243/chrome-linux64/vk_swiftshader_icd.json` | present | OK | OK | **OK** (shell and full) |
| recipe `+ --use-vulkan=swiftshader` | present | OK | OK | OK on shell and full |
| recipe `+ --disable-vulkan-surface --ignore-gpu-blocklist --use-webgpu-adapter=swiftshader --use-vulkan=swiftshader` | present | OK | OK | OK on shell, **fails on full Chromium** |
| `--enable-unsafe-webgpu --use-angle=vulkan --disable-vulkan-surface` | present | OK | OK | fails |
| `--enable-unsafe-webgpu` + `--ignore-gpu-blocklist` or `--use-webgpu-adapter=swiftshader` or `--use-angle=swiftshader` (with `CHROMIUM_KEEP_GL_SWITCHES=1`) | present | OK | OK | fails |
| recipe with `CHROMIUM_WEBGL_RENDERER=lavapipe-patched` | present | OK (still SwiftShader adapter) | OK | page reports OK, **screenshot is white** |
| Playwright's own 153 shell (`CHROMIUM_HEADLESS_SHELL=playwright`) + `--enable-unsafe-webgpu --use-angle=vulkan` | present | OK | OK | fails |

Answer: yes. Exact options are the three flags in bold plus a SwiftShader Vulkan ICD visible to the Vulkan loader. `LAB/shot.cjs --webgpu` applies both (copied from that file):

```js
const WEBGPU_FLAGS = ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan'];
function webgpuEnv(env, wantWebGPU) {
  if (!wantWebGPU) return env;
  if (env.VK_DRIVER_FILES || env.VK_ICD_FILENAMES) return env;
  if (env.CHROMIUM_WEBGL_RENDERER === 'swiftshader-llvm-fast' && fs.existsSync('/opt/swiftshader-llvm-fast/vk_swiftshader_icd.json')) return env;
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  return { ...env, VK_ICD_FILENAMES: icd };
}
```

SwiftShader WebGPU adapter (`LAB/out/caps-swiftshader.json`) [M]:

| Property | Value |
|---|---|
| Features present | `core-features-and-limits`, `float32-filterable`, `float32-blendable`, `depth32float-stencil8`, `depth-clip-control`, `indirect-first-instance`, `rg11b10ufloat-renderable`, `bgra8unorm-storage`, `clip-distances`, `timestamp-query`, `texture-compression-bc`, `-etc2`, `-astc`, `subgroups`, `texture-component-swizzle` |
| Features absent | `shader-f16`, `dual-source-blending` |
| Limits | `maxTextureDimension2D` 8192, `3D` 2048, `maxTextureArrayLayers` 256, `maxColorAttachments` 8, `maxSampledTexturesPerShaderStage` 16, `maxStorageBuffersPerShaderStage` 10, `maxStorageTexturesPerShaderStage` 4, `maxBufferSize` 1 GiB, `maxUniformBufferBindingSize` 65536 |
| Preferred canvas format | `rgba8unorm` |
| three.js view | `renderer.backend.isWebGPUBackend`, `compatibilityMode: false`, `coordinateSystem: WebGPU` |

Without the flags, `new WebGPURenderer()` logs `THREE.WebGPURenderer: WebGPU is not available, running under WebGL2 backend.` and renders correctly on the WebGL2 backend [M] (`LAB/shots/pbr-autofallback.png` [V]).

## 2. Renderer choice

### 2.1 Correctness and image differences

Scene `LAB/pages/pbr.html`: 7×7 spheres and torus knots (197,506 triangles), `MeshStandardMaterial` metalness/roughness sweep, `DirectionalLight` with a 4096² `PCFShadowMap`, PMREM of `RoomEnvironment`, ACES tone mapping, sRGB output. All three screenshots show correct shading, shadows and reflections [V] (`LAB/shots/pbr200k-webgl.png`, `-webgpu-gl.png`, `-webgpu.png`). Differences measured with `LAB/imgdiff.py` [M]:

| Pair, 1280×720, same camera | max | mean | px differing | px > 2/255 | Where |
|---|---|---|---|---|---|
| classic vs `WebGPURenderer`/WebGL2 | 17 | 3.56 | 25.5 % | 23.2 % | Background: clear colour reads (16,20,24) vs (3,4,7) — `WebGPURenderer` tone-maps the background. Sampled object and ground pixels are equal: (162,217,212), (184,182,178) in all three |
| `WebGPURenderer` WebGL2 vs WebGPU | 110 | 0.065 | 15.2 % | 0.084 % | silhouette and shadow edges |
| same pair, custom TSL scene (`LAB/pages/tslparity.html`: MaterialX fractal noise, `positionNode` displacement, `bumpMap`, `fwidth` grid, canvas texture with anisotropy 16, render target as texture, `screenUV` background) | 240 | 0.052 | 3.7 % | 0.02 % | one pixel row at the edge of the render-target quad |
| same + `RenderPipeline` vignette using `screenUV` | 240 | 0.061 | 4.7 % | 0.02 % | same row |
| headless shell vs full Chromium (classic; WebGPU backend) | 0 | 0 | 0 | 0 | identical |
| SwiftShader vs lavapipe (classic) | 170 | 0.16 | 33.7 % | 0.235 % | edges |
| no AA vs 4× MSAA (classic) | 99 | 0.31 | 6.6 % | 2.2 % | edges |

Both backends agree on conventions that usually differ: `screenUV` origin is top-left on both, a render-target texture has uv (0,0) at the bottom-left on both, text is not mirrored [V] (`LAB/shots/tsl-webgpu-post0.png`, `LAB/shots/tsl-webgpu-gl-post1.png`).

### 2.2 Frame time on SwiftShader

`LAB/bench.cjs` → `LAB/out/bench.jsonl`. Median of 6–10 frames, each `render()` followed by a forced GPU finish (WebGL: 1×1 `readPixels`; WebGPU: `queue.onSubmittedWorkDone()`). `renderer.info` shows 395,010 triangles per frame with the shadow pass (2 × 197,505), so the shadow map is redrawn every frame [M].

| Configuration | classic `WebGLRenderer` | `WebGPURenderer` WebGL2 | `WebGPURenderer` WebGPU |
|---|---|---|---|
| 1280×720, 4096² shadow | **236** (229–274) | **226** (215–260) | **323** (319–366) |
| 1280×720, no shadow | 119 | 108 | 167 |
| 1280×720, 4096² shadow, 4× MSAA | 293 | 281 | 831 |
| 1920×1080, 4096² shadow | 349 | 338 | 547 |
| 1920×1080, shadow + HDR scene pass + bloom + output pass | 469 | 474 | 877 |
| 1280×720 on lavapipe | 321 | 300 | canvas not capturable |
| 1280×720 in full Chromium | 235 | – | 405 |
| First frame (shader compile, shadow map allocation) | 706–1611 | 749–1647 | 1897–3145 |
| PMREM of RoomEnvironment | 65–120 | 96–117 | 74–105 |

The 4096² shadow pass costs about 115–155 ms per frame here. An earlier run that called `render()` several times inside one animation frame reported `WebGPURenderer` as 30 % faster than it is, because shadow maps and `pass()` nodes update once per frame id (kept as `LAB/out/bench-INVALID-multiple-renders-per-raf.jsonl`).

### 2.3 WebGPU-only features and what the WebGL2 backend does with them

`LAB/pages/features.html`, runner `LAB/run-features.cjs`, results `LAB/out/features.json` [M].

| Test | WebGPU backend | WebGL2 backend |
|---|---|---|
| Node material → render target → `readRenderTargetPixelsAsync` | ok | ok |
| Compute: `instancedArray` + `Fn().compute(n)` + `getArrayBufferAsync` | ok | ok (transform feedback) |
| Compute reading its own previous state (3 accumulating passes) | ok | ok |
| Compute reading a **different** buffer at an arbitrary index | ok | **wrong data, no error** (`[0,1,4,9]` instead of `[225,196,169,144]`) |
| Same with `.setPBO(true)` on the buffer that is read | ok | ok |
| Compute result as vertex attribute (`toAttribute()`) | ok | ok |
| Storage buffer read in a fragment shader with `.setPBO(true)` | ok | ok |
| Storage texture: `textureStore()` in compute, sampled in a draw | ok | **throws** `THREE.NodeBuilder: Uniform "storageTexture" not implemented.` |
| 2D compute dispatch writing a storage texture | ok | **throws** (same message) |
| Indirect draw: `geometry.setIndirect(IndirectStorageBufferAttribute)` | ok (draws 3 of 6 vertices) | **ignored, no error** (draws all 6) |
| `struct` + `atomicStore` in compute | ok | **throws** `Cannot read properties of null (reading 'isInterleavedBufferAttribute')` |
| MRT: `pass().setMRT(mrt({output, normal}))` | ok | ok |
| RGBA32F and RGBA16F render targets, render + readback | ok | ok |
| `renderer.hasFeature('float32-filterable')` | true | false, although float linear filtering works (§6) — on WebGL2 `hasFeature` only knows GL extension names |
| `renderer.getMaxAnisotropy()` | 16 | 16 |

### 2.4 r187 API facts that bite [S, plus M where a run is cited]

| Fact | Detail |
|---|---|
| Init is mandatory | `render()` before init throws `THREE.Renderer: .render() called before the backend is initialized. Use "await renderer.init();" before rendering.` |
| Deprecated since r181 | `renderAsync()`, `clearAsync()`, `hasFeatureAsync()`, `initTextureAsync()`; `KTX2Loader.detectSupportAsync()` |
| Removed | `waitForGPU()` (logs an error); `PCFSoftShadowMap` in `WebGPURenderer` (warning, falls back to `PCFShadowMap`) |
| Renamed in r183 | `PostProcessing` → `RenderPipeline`. New `DirectRenderPipeline` applies output transforms in material shaders without the intermediate framebuffer |
| Once per frame | `ShadowNode` and `PassNode` update once per animation-frame id; a second `render()` in the same frame reuses the old shadow map (measured, §2.2) |
| Intermediate target | `needsFrameBufferTarget` is true when tone mapping is on or the output colour space differs from the working space; the target type is `outputBufferType` (default `HalfFloatType`) |
| Constructor options used here | `forceWebGL`, `antialias`, `logarithmicDepthBuffer`, `reversedDepthBuffer`, `outputBufferType`, `multiview`, `context` (WebGL2 backend only) |
| No `preserveDrawingBuffer` | The WebGL2 backend creates its context with `antialias`, `alpha: true`, `depth`, `stencil` only |
| WebGPU adapter request | `requestAdapter({ powerPreference, featureLevel: 'compatibility', xrCompatible: renderer.xr.enabled })`, then every supported feature is requested |

## 3. Depth precision

### 3.1 Test

`LAB/pages/depth.html`, runner `LAB/run-depth.cjs`, results `LAB/out/depth-matrix.json`, screenshots `LAB/shots/depth-*.png`. Camera at the origin, 300,000 m above a planet of radius 6,371,000 m, near 0.05, far 1e7, looking 30° down.

| Element | Geometry | What counts as wrong |
|---|---|---|
| Planet | three sectors of a pure-green base sphere with a shell above it: +100 m (red), +1 km (blue), +10 km (white), seen at 0.47–1.25 Mm | any green pixel |
| Detail tiles | eight camera-attached pairs: green back plate, red front plate 10 mm or 1 mm in front, tilted 40°, at 1, 10, 50 and 100 m | any green pixel inside the tile |
| Shadow | lit plate + floating box, 2048² shadow map | shadow/lit luminance ratio |
| View-Z readback | depth texture → view distance at 9 probe pixels vs the analytic value | relative error |

Draw order is forced so that the nearer surface of each pair is drawn first: a depth tie then lets the wrong surface through. With the opposite order the same failures are invisible (reversed depth on a 24-bit buffer looked perfect). Paths: classic direct, or `EffectComposer(HalfFloat target + DepthTexture(FloatType)) → RenderPass → OutputPass`; `WebGPURenderer` direct, or `RenderPipeline` + `pass()`.

### 3.2 Results (% wrong pixels; identical with post-processing off and on unless a row says otherwise) [M]

| Mode | Renderer, rasteriser | Planet (+100 m / +1 km / +10 km shells) | Detail tiles |
|---|---|---|---|
| standard | classic, `WebGPURenderer`/WebGL2, SwiftShader | **86.2 %** (87.1 / 87.3 / 86.7) | 100 m/10 mm 12.8 %, 50 m/1 mm 51.8 %, 100 m/1 mm 51.4 % |
| standard | `WebGPURenderer`/WebGPU, SwiftShader | **77.1 %** | 100 m/1 mm 49.4 % |
| standard | classic, `WebGPURenderer`/WebGL2, lavapipe | **85.6 %** | 50 m/1 mm 96.6 %, 100 m/1 mm 33.3 % |
| logarithmic | all three, SwiftShader; classic and WebGL2 backend on lavapipe | 0 | 0 |
| reversed | all three, SwiftShader | 0 | 0 |
| reversed | classic direct to canvas, lavapipe (true 24-bit) | **96.5 %** | 100 m/10 mm 11.5 %, 50 m/1 mm 64.4 %, 100 m/1 mm 89.7 % |
| reversed | classic through `EffectComposer` target with `DepthTexture(FloatType)`, lavapipe | 0 | 0 |
| reversed | `WebGPURenderer`/WebGL2, default sRGB output (internal target), lavapipe | 0 | 0 |
| reversed | `WebGPURenderer`/WebGL2 with `outputColorSpace = LinearSRGBColorSpace` and no tone mapping (direct to canvas), lavapipe | **96.5 %** | same failures as classic direct |
| reversed, `EXT_clip_control` hidden (`?noclip=1`) | classic, `WebGPURenderer`/WebGL2 | **86.2 %** — warning `Unable to use reversed depth buffer due to missing EXT_clip_control extension. Fallback to default depth buffer.` | as standard |
| reversed + logarithmic both requested | all three | 0 — reversed active, warning `Logarithmic depth buffer is ignored when reversed depth buffer is enabled.` | 0 |
| both requested, `EXT_clip_control` hidden | classic, `WebGPURenderer`/WebGL2 | 0 — logarithmic active | 0 |
| two passes, split at 10 km, depth clear between | classic, `WebGPURenderer`/WebGL2, SwiftShader | 0 | 50 m/1 mm 20.7 %, 100 m/1 mm 17.1 % |
| two passes | `WebGPURenderer`/WebGPU | 0 | 100 m/1 mm 49.4 % |
| two passes | classic, WebGL2 backend, lavapipe | 0 | 100 m/1 mm 10.3 % |
| reversed, 4× MSAA | all three, post off and on | 0 | 0 |
| logarithmic, 4× MSAA | all three, post off and on | 0 (classic direct: 0.01 %, edge pixels) | 0 |

Shadows are present in every row (shadow/lit ratio 0.297–0.302). `LAB/shots/depth-webgl-std.png` shows the green speckle, `LAB/shots/depth-webgpu-rev-post1.png` and `LAB/shots/depth-msaa-webgpu-rev-post1.png` are clean [V].

The winning constructor line (copied from `LAB/pages/depth.html`):

```js
if (mode === 'both') { ropts.reversedDepthBuffer = true; ropts.logarithmicDepthBuffer = true; }   // ask for both: which one wins?
```

Two-pass composition in `RenderPipeline` needs a transparent clear, otherwise the near pass covers the planet with opaque black while the green-pixel metric still reads 0 (copied from the same file):

```js
  if (twopass) renderer.setClearColor(0x000000, 0);
      const pf = pass(sceneFar, camFar), pn = pass(sceneNear, camNear);
      const cf = pf.getTextureNode('output'), cn = pn.getTextureNode('output');
      pipeline.outputNode = vec4(mix(cf.rgb, cn.rgb, cn.a), 1);
```

### 3.3 What the depth buffer physically stores [M]

`LAB/pages/depthbits.html` writes `gl_FragDepth` values 2^-k apart and tests them with GREATER (`LAB/out/depthbits-swiftshader.json`, `LAB/out/depthbits-lavapipe.json`). Smallest separation resolved near depth 0, in bits (the probe stops at 48):

| Target | SwiftShader | lavapipe |
|---|---|---|
| Canvas default framebuffer (`DEPTH_BITS` reports 24) | ≥ 48 | 24 |
| `DEPTH_COMPONENT24`, `DEPTH24_STENCIL8` (texture and renderbuffer) | ≥ 48 | 24 |
| `DEPTH_COMPONENT32F`, `DEPTH32F_STENCIL8` | ≥ 48 | ≥ 48 |
| `DEPTH_COMPONENT16` | 16 | 16 |

SwiftShader keeps every 24-bit depth format in float32. A reversed-depth result on SwiftShader therefore proves nothing about a real 24-bit buffer; lavapipe is the honest test for WebGL.

### 3.4 Where each renderer gets its depth format [S]

| Case | Depth storage |
|---|---|
| `WebGPURenderer`, WebGPU backend, default framebuffer | `depth24plus` (`depth24plus-stencil8`); with `reversedDepthBuffer` → `depth32float` (`depth32float-stencil8`) (`WebGPUUtils.getCurrentDepthStencilFormat`) |
| `WebGPURenderer`, any backend, auto-created render-target depth texture | `FloatType` when `renderer.reversedDepthBuffer === true`, else `UnsignedIntType` / `UnsignedInt248Type` (`renderers/common/Textures.js`) |
| `WebGPURenderer`, WebGL2 backend, direct to canvas | the canvas depth buffer (24-bit) |
| classic `WebGLRenderer` | canvas depth buffer; a float depth buffer only if the application renders into a target with `DepthTexture(…, FloatType)` |
| Reversed depth on WebGL2 | needs `EXT_clip_control`; present on SwiftShader and lavapipe here |
| Both options set | classic: `logarithmicDepthBuffer = requested && !reversed` (`WebGLCapabilities.js`); `WebGPURenderer`: backend init clears `reversedDepthBuffer` if the extension is missing, then log depth is dropped only if reversed is still on (`Renderer.js`) |

### 3.5 Reading depth back in post-processing [M]

| Mode | Method | Relative error of view distance (1 m … 1.25 Mm) |
|---|---|---|
| reversed, `WebGPURenderer` | `pass.getViewZNode()` | ≤ 6.3e-5 |
| logarithmic, `WebGPURenderer` | `pass.getViewZNode()` | **garbage**: 0.059–0.46 returned for 1 m … 1.25 Mm |
| logarithmic, `WebGPURenderer` | `logarithmicDepthToViewZ(pass.getTextureNode('depth').r, near, far)` | ≤ 6.5e-5 |
| logarithmic, classic | own shader `exp2(d * log2(far + 1)) - 1` on the depth texture | ≤ 6.3e-5 |
| standard, any | perspective formula | tiles ≤ 6e-5; planet quantised to 500000 / 524288 / 1048576 (12–60 % error) |

Copied from `LAB/pages/depth.html`:

```js
    const viewZ = zfix ? logarithmicDepthToViewZ(p.getTextureNode('depth').r, uniform(cam.near), uniform(cam.far)) : p.getViewZNode();
```

TSL post-processing addons by source grep, not executed [S]: call `projectionDepth()` / `logarithmicDepthToViewZ` (log-aware): `GTAONode`, `GodraysNode`, `SSAONode`, `SSGINode`, `SSRNode`, `SSSNode`, `depthAwareBlur`, `TAAUtils`. Read scene depth without it: `DenoiseNode`, `OutlineNode`, `RecurrentDenoiseNode`, `TemporalReprojectNode`, `depthAwareBlend`, `SoftParticles`. `getViewPosition()` handles reversed depth and the WebGPU clip range.

### 3.6 Computed resolution, near 0.05 m, far 1e7 m [C]

| Scheme | Smallest resolvable Δz | at 10 m | at 100 m | at 300 km |
|---|---|---|---|---|
| standard, 24-bit or float32 | z² / (near · 2^24) | 0.12 mm | 12 mm | 107 km |
| logarithmic, 24-bit | z · ln(far/near) / 2^24 = z · 1.14e-6 | 0.011 mm | 0.11 mm | 0.34 m |
| reversed, float32 | about z · 6e-8 … 1.2e-7 | ~1 µm | ~10 µm | 2–4 cm |
| reversed, 24-bit integer | z² / (near · 2^24), no gain | 0.12 mm | 12 mm | 107 km |

These match the measurements: standard fails 10 mm at 100 m and the planet; logarithmic passes 1 mm at 100 m with a factor 9 to spare; reversed needs float.

## 4. Large world coordinates

`LAB/pages/bigworld.html`, runner `LAB/run-bigworld.cjs`, results `LAB/out/bigworld.json`. A plate, a torus knot, 49 cubes of 2 cm, a 1 cm rod, a shadowed directional light (2048²), PMREM reflections; camera 3 m away, moved in 0.4 mm steps for 4 frames. Four canvases per page: at the origin (reference), everything translated by a non-axis-aligned vector of length 6,700,000 m (naive), naive with `renderer.highPrecision = true`, and floating origin. Float32 spacing at 6.7e6 is 0.5 m. Values are % of pixels differing by more than 8/255 from the reference of the same step [M].

| Variant | classic `WebGLRenderer` | `WebGPURenderer` WebGL2 | `WebGPURenderer` WebGPU |
|---|---|---|---|
| naive vs reference | 1.80 % — geometry stable, shadows displaced | 21.2–27.2 % (with post 21.3–28.9 %) | 21.2–27.2 % (21.3–28.9 %) |
| naive, change between consecutive 0.4 mm steps (reference: 0.04–0.05 %) | 0.04–0.05 % | 3.7–27.0 % | 3.7–27.0 % |
| `highPrecision = true` | option does not exist; same as naive | 0 % (max difference 1/255) | 0 % (max 1) |
| floating origin | 0 % (max 1) | 0 % (max 3) | 0 % (max 3) |
| floating origin with post-processing (`EffectComposer` / `RenderPipeline` with a view-Z fog from `getViewZNode()`) | 0 % | 0 % | 0 % |

`LAB/shots/bigworld-webgpu-gl-post0.png`: the naive panel shows the scene shifted by tens of centimetres, cubes out of frame and a dithered shadow; `LAB/shots/bigworld-webgl-post0.png`: naive geometry intact, shadow in the wrong place [V].

Why [S]: `WebGPURenderer` builds `modelViewMatrix` on the GPU as `cameraViewMatrix.mul(modelWorldMatrix)` in float32 (`nodes/accessors/ModelNode.js`); `highPrecision` switches to model-view and normal-view matrices multiplied on the CPU in 64-bit and a per-object shadow matrix (`ShadowNode.js`), documented as "not compatible with `InstancedMesh` and `SkinnedMesh`". Classic `WebGLRenderer` multiplies model-view on the CPU but feeds float32 world positions to the shadow lookup.

The floating-origin branch that produced the zero rows (copied from `LAB/pages/bigworld.html`; `P`, `C` are true positions held in JS doubles):

```js
    if (method === 'floating') {           // camera-relative: subtract the camera position in JS double precision
      station.position.copy(P).sub(C);
      sun.position.copy(P).add(SUN_OFFSET).sub(C); sun.target.position.copy(P).sub(C);
      camera.position.set(0, 0, 0); camera.lookAt(look.sub(C));
    } else {
```

## 5. WebXR in `WebGPURenderer` r187 (source and examples read; not runnable here)

| Question | Finding | Evidence |
|---|---|---|
| Is there an XR manager? | Yes: `renderer.xr` is `renderers/common/XRManager.js` (1928 lines) for both backends: controllers, grips, reference spaces, foveation, `setSession()` | [S] `Renderer.js` |
| WebGL2 backend path | `XRWebGLBinding.createProjectionLayer` (WebXR Layers) with fallback to `XRWebGLLayer`; `backend.makeXRCompatible()`; native quad and cylinder layers (`renderer.xr.createQuadLayer`, `createCylinderLayer`) | [S] |
| Multiview | Constructor option `multiview: true`, used only when `OVR_multiview2` is available (it is listed by SwiftShader). On a WebGPU session: warning `WebGPU XR does not support multiview yet` | [S] |
| WebGPU backend path | Needs session feature `'webgpu'` and `XRGPUBinding`; renders into an array render target with external textures (`backend.setXRRenderTargetTextures`). Without the feature `setSession` throws `WebGPU XR sessions require the "webgpu" session feature. Use VRButtonGPU/XRButton with "webgpu" enabled or use a WebGL backend.` | [S] |
| Is `XRGPUBinding` available in Chromium 158? | `undefined` by default and with `--enable-unsafe-webgpu`; a `function` only with `--enable-blink-features=WebXRGPUBinding` or `--enable-features=WebXRWebGPUBinding` | [M] `LAB/pages/xr-probe.html` |
| What the r187 examples do | `webgpu_xr_cubes`, `webgpu_xr_rollercoaster`, `webgpu_xr_shadows`: `XRButton`/`VRButton.createButton(renderer, { optionalFeatures: ['webgpu'] })` plus `setupWebGLXRFallback(renderer, () => createRenderer(true), setRenderer)` (`examples/jsm/webxr/WebGLXRFallback.js`), which builds a second `WebGPURenderer` with `forceWebGL: true` and swaps canvases when `XRGPUBinding` is missing. `webgpu_xr_native_layers` uses `forceWebGL: true` outright. All pass `outputBufferType: THREE.UnsignedByteType`. No `VRButtonGPU.js` exists in the r187 addons although the error text names it | [S] `LAB/dl/examples/` |
| Post-processing in XR | `RenderPipeline.render()` disables `renderer.xr` around its full-screen quad; `PassNode` switches to the XR camera when the output target is an XR target | [S] |
| Sandbox | `navigator.xr` present, `XRWebGLBinding` and `createProjectionLayer` present, `isSessionSupported('immersive-vr')` false, `'inline'` true | [M] |

## 6. Textures on SwiftShader

`LAB/pages/textures.html`, runner `LAB/run-textures.cjs`, results `LAB/out/textures.json`; raw limits `LAB/pages/caps.html` → `LAB/out/caps-swiftshader.json`. Every row is a readback of rendered pixels [M]; the final frame of each run (HDR background, PMREM-lit spheres, six KTX2 quads) was opened [V] (`LAB/shots/textures-webgl.png`, `-webgpu-gl.png`, `-webgpu.png`).

| Limit | WebGL2 | WebGPU adapter |
|---|---|---|
| 2D / cube / 3D texture size | 8192 / 8192 / 2048 | 8192 / – / 2048 |
| Array layers | 2048 | 256 |
| Renderbuffer, viewport | 8192 | – |
| MSAA samples | 4 (all colour formats tested) | – |
| Colour attachments | 8 | 8 |
| Texture units (fragment / combined) | 32 / 64 | 16 sampled textures per stage |
| Max anisotropy | 16 | 16 |
| Colour-renderable | RGBA8, SRGB8_ALPHA8, RGB10_A2, RGBA16F, RGBA32F, R11F_G11F_B10F, RG16F, R16F, R32F, RG32F; RGB16F is not | – |
| Extensions of note | `EXT_clip_control`, `EXT_color_buffer_float`, `EXT_color_buffer_half_float`, `EXT_float_blend`, `OES_texture_float_linear`, `EXT_texture_filter_anisotropic`, `EXT_depth_clamp`, `OVR_multiview2`, `WEBGL_multi_draw`, `EXT_disjoint_timer_query_webgl2`, compressed: astc, etc, etc1, s3tc, s3tc_srgb, bptc, rgtc. No `EXT_texture_norm16` | – |

| Test | classic `WebGLRenderer` | `WebGPURenderer` WebGL2 | `WebGPURenderer` WebGPU |
|---|---|---|---|
| 8192×8192 R8 `DataTexture`, last 4×4 texels read exactly | ok | ok | ok |
| 8192×4096 RGBA8 canvas texture + mipmaps, upload and first use | ok, 425–503 ms | ok, 491–501 ms | ok, 1777–2001 ms |
| 16384×8 canvas texture (limit 8192) | renders; warning `Texture has been resized from (16384x8) to (8192x4)` | **black**, `GL_INVALID_VALUE: glTexStorage2D: Desired resource size is greater than max texture size` | **transparent black**, `GPUValidationError: Texture size … exceeded maximum texture size` |
| Anisotropy 1 vs 16, 31 cm stripes on a grazing plane: rows with resolved stripes | 116 → 130 | 116 → 130 | 116 → 130 |
| HalfFloat and Float `DataTexture`, linear filter, midpoint of 0 and 8 | 4 | 4 | 4 |
| HalfFloat and Float render target sampled with linear filter | 4 | 4 | 4 |
| Render-target mipmaps (`generateMipmaps` + `LinearMipmapLinearFilter`), UnsignedByte / HalfFloat / Float: 64-texel target shown in 1 pixel, pattern with mean 0.25 | 0.251 / 0.25 / 0.25 (without mipmaps: 0) | same | same |
| Mipmaps follow a second render into the same target | 1.0 | 1.0 | 1.0 |
| `HDRLoader` (`quarry_01_1k.hdr`) → HalfFloat RGBA 1024×512, max value after GPU round trip | 54.57 | 54.57 | 54.57 |
| `EXRLoader` (`memorial.exr` PIZ 512×768; `piz_compressed.exr` 1024×512) → HalfFloat | max 171.4; 12.5 | same | same |
| `EXRLoader.setDataType(FloatType)` → Float texture | ok, max 171.4 | ok | ok |
| `DataArrayTexture` (3 layers) and `Data3DTexture` (4 slices, linear between slices) | ok (GLSL3 `ShaderMaterial`) | ok (`texture().depth()`, `texture3D()`) | ok |
| `RenderTarget` with `depth: 3` (array) and `RenderTarget3D`, render per layer with `setRenderTarget(rt, layer)`, sample back | not tested | ok | ok |
| `readRenderTargetPixelsAsync` row order | bottom-up | bottom-up | **top-down** |

KTX2 (`KTX2Loader` + `examples/jsm/libs/basis/`, `detectSupport(renderer)`; 40×40 samples with 6 mip levels from the r187 repository) [M][V]:

| File | classic `WebGLRenderer` | `WebGPURenderer` (both backends) |
|---|---|---|
| `detectSupport` result | astc false, etc1 false, etc2 false, dxt true, bptc true — the loader disables ASTC/ETC on Linux on purpose (emulated formats) | astc, etc1, etc2, dxt, bptc all true |
| `2d_etc1s.ktx2` (BasisLZ) | transcoded to `RGBA_BPTC_Format` | `RGB_ETC2_Format` |
| `2d_uastc.ktx2` | `RGBA_BPTC_Format` | `RGBA_ASTC_4x4_Format` |
| `2d_astc4x4.ktx2`, `2d_bc7.ktx2` (already GPU formats) | `RGBA_ASTC_4x4_Format`, `RGBA_BPTC_Format` | same |
| `2d_rgba8.ktx2`, `2d_rgba16_linear.ktx2` | `RGBAFormat` UnsignedByte sRGB; `RGBAFormat` HalfFloat linear | same |
| Rendering | all six draw with the right colours; images are upside-down on an unflipped quad (compressed textures cannot use `flipY`) | same |

## 7. Headless verification recipe

### 7.1 Launch and capture

Reusable script: `LAB/shot.cjs` (CLI and `module.exports = { capture, WEBGPU_FLAGS, webgpuEnv }`). The lines that matter, copied from it:

```js
  const browser = await chromium.launch({ ...(o.full ? { channel: 'chromium' } : {}), args, env });
    const context = await browser.newContext({ viewport: { width: o.w || 1280, height: o.h || 720 }, deviceScaleFactor: 1 });
    await page.goto(o.url, { timeout: 120000, waitUntil: 'load' });
      await page.waitForFunction('window.__done === true || !!window.__error', null, { timeout: o.timeout || 600000, polling: 100 });
      else await page.screenshot({ path: o.out, timeout: 120000 });
```

| Step | Setting | Why (measured) |
|---|---|---|
| Browser | `chromium.launch()` default = headless shell; `args: []` for WebGL, the three flags of §1 + ICD env for the WebGPU backend | launch + navigation ≈ 120–130 ms; full Chromium gives identical pixels |
| Viewport | `viewport: {width, height}`, `deviceScaleFactor: 1`; page uses `renderer.setPixelRatio(1)` | fixed pixel grid |
| Wait | page renders N frames (one per `requestAnimationFrame`), renders the frame to keep, waits two more animation frames, sets `window.__done`; runner polls every 100 ms | first frame takes 0.7–3.1 s, so fixed sleeps are wrong |
| Capture | `page.screenshot()` of the viewport (or a locator) | equals a same-task `canvas.toDataURL()` exactly (max difference 0) on all three renderers; costs 33–46 ms (WebGL 720p), 73–93 ms (WebGPU 720p), 65–76 / 116–165 ms at 1080p |
| Errors | collect `console` and `pageerror`; fail on `window.__error`; then open the PNG — a run without errors that drew black is a failure | oversize-texture and two-pass cases above produced clean exits with wrong pictures |
| Compare | `python3 -I LAB/imgdiff.py a.png b.png [diff.png] [--thr 2]` | prints max, mean, % differing, % above threshold, bounding box; exit code 0 when equal within the threshold |

### 7.2 Capture methods compared [M]

`LAB/pages/capture.html`, runner `LAB/capture-test.cjs`, results `LAB/out/capture.json`. Entries are % of non-black pixels of a frame that is 100 % non-black.

| Method | classic `WebGLRenderer` | `WebGPURenderer` WebGL2 | `WebGPURenderer` WebGPU |
|---|---|---|---|
| `page.screenshot()` after the done flag | 100, equals reference | 100, equals reference | 100, equals reference |
| `canvas.toDataURL()` in the same task as `render()` | 100 | 100 | 100 |
| `canvas.toBlob()` called in the same task as `render()` | 100 | 100 | 100 |
| `canvas.toDataURL()` two animation frames later | **0 (fully transparent)** | **0** | 100 |
| `drawImage(canvas)` to a 2D canvas, later task | **0** | **0** | **0** |
| later-task reads with `preserveDrawingBuffer` | 100 (`WebGLRenderer({ preserveDrawingBuffer: true })`) | 100, but only by passing an own context (below) | no such option |

Copied from `LAB/pages/capture.html` (the only way to get `preserveDrawingBuffer` on the WebGL2 backend):

```js
    o.context = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: true, depth: true, stencil: false });
```

### 7.3 Determinism [M]

| Experiment | classic | `WebGPURenderer` WebGL2 | `WebGPURenderer` WebGPU |
|---|---|---|---|
| Same page, fixed scene time, three separate browser launches | identical (max 0, same pixel hash) | identical | identical |
| Headless shell vs full Chromium; with vs without the WebGPU flags (WebGL rendering) | identical | identical | identical (shell vs full) |
| Animation driven by `performance.now()`, two launches | 13.1 % of pixels differ by > 2 | 13.1 % | 12.9 % |
| Colour driven by the TSL `time` node, two launches | – | 1.1 % (the animated object) | 1.1 % |
| Same with Playwright `page.clock.install()` + `runFor(100)` loop (`LAB/clock-test.cjs`) | **still different**: fake time at completion 2902 vs 1988 ms | still different (2855 vs 4379 ms) | still different (62.9 vs 61.0 s) |
| SwiftShader vs lavapipe | 0.235 % of pixels > 2 — references must be made with the same rasteriser | – | – |

Rule: the application owns its simulation clock (a URL parameter or a setter) and nothing visible may read the wall clock or TSL `time`. The fake clock fails because loading, shader compilation and GPU completion take a variable number of fake ticks.

### 7.4 Cost of a heavy frame on SwiftShader [M]

| Measure (200k triangles, 4096² shadow, PMREM, ACES) | classic | `WebGPURenderer` WebGL2 | `WebGPURenderer` WebGPU |
|---|---|---|---|
| One 1920×1080 frame | 349 ms | 338 ms | 547 ms |
| One 1920×1080 frame + bloom pipeline | 469 ms | 474 ms | 877 ms |
| Whole capture of one 1080p bloom frame: launch, load, PMREM, first frame, 5 more frames, screenshot | 5.1 s | 5.1 s | 6.9 s |
| Full texture test page (27–28 tests, HDR + EXR + KTX2 loads) | 2.7 s | 3.8 s | 5.0 s |

## 8. Lab files (all under `/tmp/claude-0/s/134213740655/scratchpad/lab/renderer`)

| File | Purpose |
|---|---|
| `/tmp/claude-0/s/134213740655/scratchpad/lab/renderer/shot.cjs` | reusable capture script: `node shot.cjs --url <url> --out <png> [--webgpu] [--full] [--w 1280 --h 720] [--timeout ms] [--flag=--x] [--dataurl out.png] [--selector canvas] [--quiet]` |
| `/tmp/claude-0/s/134213740655/scratchpad/lab/renderer/server.mjs` | static server, `node server.mjs [port=5311] [root]`, no-store, COOP/COEP |
| `/tmp/claude-0/s/134213740655/scratchpad/lab/renderer/imgdiff.py` | image comparison, run with `python3 -I` |
| `/tmp/claude-0/s/134213740655/scratchpad/lab/renderer/pages/common.js` | shared page helpers: renderer factory for the three kinds, `gpuFinish`, `nextFrame`, seeded PRNG, `done()` |
| `pages/gpu-probe.html`, `probe-one.cjs`, `probe-webgpu.cjs` | WebGPU stage probe and flag matrix (§1) |
| `pages/pbr.html`, `bench.cjs`, `bench-table.cjs` | PBR benchmark (§2.1, §2.2, §7.4) |
| `pages/features.html`, `run-features.cjs` | WebGPU feature matrix on both backends (§2.3) |
| `pages/tslparity.html` | custom TSL scene for backend parity (§2.1) |
| `pages/depth.html`, `run-depth.cjs`, `pages/depthbits.html` | depth matrix and physical depth probe (§3); query: `mode=std|log|rev|both|twopass`, `post`, `aa`, `noclip`, `linear`, `order`, `zfix` |
| `pages/bigworld.html`, `run-bigworld.cjs` | large coordinates (§4) |
| `pages/xr-probe.html` | WebXR globals (§5) |
| `pages/textures.html`, `run-textures.cjs`, `pages/caps.html`, `pages/redtex.html` | textures, limits, single-channel texture behaviour (§6, Gotchas 3) |
| `pages/capture.html`, `capture-test.cjs`, `clock-test.cjs` | capture methods and determinism (§7) |
| `out/*.json`, `out/bench.jsonl` | raw results of every table above |
| `shots/*.png` | screenshots and amplified difference images |
| `dl/examples/*.html` | r187 example sources read for §5 (untrusted downloads, never executed) |
| `dl/assets/` | sample `.ktx2`, `.hdr`, `.exr` from the r187 repository (untrusted, only served as static files) |
| `node_modules/three` | `three@0.187.0` |

## Could not verify here

| Item | Why |
|---|---|
| Speed, shader-compile time and driver behaviour of the WebGPU backend on real GPUs (D3D12, Metal, Vulkan) | only the SwiftShader CPU adapter exists; every timing above is a CPU rasteriser on a shared 4-core machine |
| WebGPU `depth24plus` behaving as a true 24-bit buffer, and reversed depth on real `depth32float` | SwiftShader stores float32 for every format; the WebGPU canvas cannot be captured with lavapipe |
| Whether real browsers and GPUs expose `EXT_clip_control` on WebGL2 | present on both software rasterisers; absence was simulated by hiding the extension |
| Any WebXR session, controllers, multiview, foveation, layers | no XR device, `isSessionSupported('immersive-vr')` is false; §5 is source reading |
| Textures above 8192, 16k Earth maps, GPU memory pressure, context or device loss | sandbox limit is 8192; no memory limit comparable to a GPU |
| Hardware decoding of ASTC / ETC2 / BC and which format a given device picks | the software rasteriser accepts all of them |
| Cost of logarithmic depth (fragment depth writes disable early-Z) versus reversed depth on a GPU | not measurable on a CPU rasteriser |
| `renderer.highPrecision` with `InstancedMesh` / `SkinnedMesh` | only the source comment was read |
| TSL addons (GTAO, SSR, TRAA, bloom other than the timing run) with logarithmic or reversed depth | classified by source grep only |
| HDR canvas output (`outputType: HalfFloatType`), Safari, Firefox, mobile | not available in this sandbox |
| Timings under an idle machine | load average was 0.7–2.5 because other agents were running |

## Gotchas

1. `WebGPURenderer.render()` throws until `await renderer.init()` has resolved; `renderAsync()` and the other `*Async` methods are deprecated, `waitForGPU()` is gone, `PostProcessing` is now `RenderPipeline`.
2. Shadow maps and `pass()` nodes update once per animation frame. Rendering twice in one frame (benchmarks, multi-view capture, a test loop without `requestAnimationFrame`) silently reuses stale shadows and passes.
3. Single-channel textures: in r187 TSL a `RedFormat` texture is a scalar, so `texture(t)` broadcasts to grey (r,r,r,r); `RGFormat` is a `vec2`. With built-in `.map` slots the swizzle is baked into the cached shader by whichever texture compiles first: after a `RedFormat` map, later RGBA maps on materials with the same cache key render grey; after an RGBA map, a `RedFormat` map renders (r,0,0). Classic `WebGLRenderer` always gives (r,0,0). Reproduced on both backends with `LAB/pages/redtex.html`. Use explicit `texture(t).r` in node materials.
4. `material.toneMapped = false` is not referenced anywhere in the node renderer: with tone mapping on, such materials are tone-mapped anyway ((255,127,0) became (236,142,28)), and so is a solid `scene.background` colour. Classic `WebGLRenderer` leaves both alone.
5. `PCFSoftShadowMap` does not exist in `WebGPURenderer` (warning, `PCFShadowMap` is used).
6. `readRenderTargetPixelsAsync` returns rows bottom-up on the WebGL2 backend and top-down on the WebGPU backend; a HalfFloat target comes back as raw `Uint16Array` (decode with `DataUtils.fromHalfFloat`).
7. `colorNode` output is clamped at 0 (`.max(0)`); write data passes with `fragmentNode`/`outputNode` when negatives matter.
8. With a logarithmic depth buffer `PassNode.getViewZNode()` and `getLinearDepthNode()` return nonsense; convert with `logarithmicDepthToViewZ` or `projectionDepth`. Half of the TSL post-processing addons do not (§3.5).
9. Reversed depth without a float depth buffer is as bad as standard depth. `WebGPURenderer` picks float automatically for render targets and for the WebGPU canvas, but not for a WebGL canvas drawn directly (no tone mapping and linear output); classic `WebGLRenderer` never does on its own.
10. `reversedDepthBuffer: true` alone degrades to standard depth with only a console warning when `EXT_clip_control` is missing. Pass `logarithmicDepthBuffer: true` as well.
11. A depth test that draws the farther surface first hides precision failures. SwiftShader hides 24-bit failures altogether (float32 storage). Check depth claims on lavapipe (`CHROMIUM_WEBGL_RENDERER=lavapipe-patched`) with nearer-first draw order.
12. Two-pass rendering through `RenderPipeline` needs `renderer.setClearColor(0x000000, 0)`; otherwise the near pass hides the far pass and automated "no z-fighting" metrics still pass.
13. Oversized textures: only classic `WebGLRenderer` resizes. `WebGPURenderer` logs a GL or validation error and samples black; the run otherwise completes.
14. `KTX2Loader.detectSupport()` on classic `WebGLRenderer` under Linux deliberately disables ASTC and ETC, so the same file transcodes to BC7 there and to ASTC/ETC2 under `WebGPURenderer`. Compressed textures are not flipped: flip UVs instead.
15. `renderer.hasFeature()` on the WebGL2 backend answers for GL extension names only; `'float32-filterable'` reads false although float filtering works.
16. On the WebGL2 backend a compute shader reading another storage buffer at an arbitrary index needs `.setPBO(true)`; without it the result is wrong and nothing is logged. `geometry.setIndirect()` is ignored without a message.
17. WebGPU in this sandbox needs the Vulkan ICD in the environment, not only flags. `--use-angle=swiftshader`, `--use-gl=…` are stripped by the sandbox wrapper; `--disable-vulkan-surface` and `--use-webgpu-adapter=swiftshader` break canvas presentation in some combinations; with lavapipe the WebGPU canvas is not in the screenshot.
18. `--enable-unsafe-webgpu` alone gives a device that renders offscreen and computes, but `canvas.getContext('webgpu')` presentation fails. A probe that only checks `requestAdapter()` reports false success.
19. `canvas.toDataURL()` after the frame has been presented is blank on WebGL without `preserveDrawingBuffer`; `WebGPURenderer` has no such option (pass an own `context` on WebGL2). On the WebGPU backend `toDataURL()` still works later but `drawImage(canvas)` returns blank.
20. `renderer.info.render` read after an `await` on the WebGPU backend shows 0 draw calls and 0 triangles; read it synchronously after `render()`.
21. 4× MSAA on the WebGPU backend under SwiftShader costs 2.6× (831 ms vs 323 ms); the WebGL2 backend pays 1.24×. Keep `antialias: false` for sandbox runs on the WebGPU backend.
22. A render-target texture must not be `clone()`d for sampling in classic `WebGLRenderer` (the clone is an empty texture); change `repeat`/`offset` on the original.
23. The official XR examples name a `VRButtonGPU` in an error message that is not shipped in r187; use `XRButton`/`VRButton` with `optionalFeatures: ['webgpu']` and `setupWebGLXRFallback`.
24. `GL Driver Message … GPU stall due to ReadPixels` warnings come from the forced GPU finish in the lab pages and are harmless.
