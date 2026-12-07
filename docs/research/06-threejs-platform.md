# 06 — three.js r187 platform ground truth: backends, depth precision, large coordinates, headless verification

Topic key `renderer`. Compiled 2026-12-07 from tests run in this sandbox. Units: metres, milliseconds, pixels. Colour differences are in 8-bit steps (x/255).
Evidence tags: **[M]** number measured here by a lab script; **[V]** screenshot opened and looked at; **[S]** read in the installed `three@0.187.0` source, not executed; **[C]** computed from a formula.
`LAB` = `/tmp/claude-0/s/134213740655/scratchpad/lab/renderer` (scratch space, can be wiped; section 8 lists its files).
Renderer kinds used everywhere below: **classic** = `WebGLRenderer` from `three`; **WGL2** = `WebGPURenderer({ forceWebGL: true })` from `three/webgpu`; **WGPU** = `WebGPURenderer()` on the WebGPU backend.

## Ten-line summary

1. **WebGPU works here.** Chromium 158 (headless shell and full Chromium) gives a SwiftShader adapter, a device and a canvas that appears in screenshots with `--enable-unsafe-webgpu --use-angle=vulkan --enable-features=Vulkan` plus a SwiftShader Vulkan ICD in the environment (`VK_ICD_FILENAMES=<chromium dir>/vk_swiftshader_icd.json`; the sandbox default `CHROMIUM_WEBGL_RENDERER=swiftshader-llvm-fast` already provides one). Without flags `requestAdapter()` is `null` and `WebGPURenderer` falls back to WebGL2 with a console warning [M].
2. **All three renderers are correct** for PBR + PCF-shadowed directional light + PMREM environment [V]. Classic and WGL2 differ only in the background colour; WGL2 and WGPU differ on 0.08 % of pixels (built-in materials) and 0.02 % (custom TSL material) [M].
3. **Frame time, 1280×720, 197,506 triangles, one 4096² PCF shadow map, SwiftShader on 4 shared cores:** classic 236 ms, WGL2 226 ms, WGPU 323 ms. 1920×1080 with a bloom chain: 469 / 474 / 877 ms [M].
4. **WebGPU-only in r187:** storage textures (throw on WGL2), indirect draws (silently ignored), struct + atomics (throw). Compute over storage buffers runs on WGL2, but a random-access read of another buffer returns wrong data without `.setPBO(true)` [M].
5. **Depth:** standard depth is unusable at this scale (86 % of planet pixels wrong). `logarithmicDepthBuffer: true` and `reversedDepthBuffer: true` (same option name in both renderers) each give 0 % wrong pixels with shadows, post-processing and 4× MSAA on all three renderers. Reversed depth is clean only on a float depth buffer: direct-to-canvas WebGL on a true 24-bit buffer gives 96.5 % wrong [M].
6. **Passing both options is the safe constructor call:** reversed depth is used where available; with `EXT_clip_control` hidden the renderer uses logarithmic depth instead of dropping to standard depth (0 % wrong both ways). Two passes with a depth clear fix the planet but not 1 mm separation at 50–100 m [M].
7. **Large coordinates (6,700 km from origin):** naive `WebGPURenderer` is destroyed (21–29 % wrong pixels, jumps between frames); naive classic keeps geometry but displaces shadows (1.8 %). A floating origin (camera-relative positions computed in JS doubles) is pixel-identical to the at-origin reference on all three, with shadows and post-processing. `renderer.highPrecision = true` also fixes `WebGPURenderer` [M].
8. **WebXR** exists on `WebGPURenderer` (`renderer.xr`, shared `XRManager`) for both backends. The WebGPU path needs the `'webgpu'` session feature and `XRGPUBinding`, which Chromium 158 exposes only behind a flag; the official examples swap to a second renderer with `forceWebGL: true`. Multiview is WebGL2-only. No XR session could be run here [S][M].
9. **Textures on SwiftShader:** 2D and cube limit 8192, 3D 2048, anisotropy 16 with a measurable effect, half-float and float targets render and filter linearly, render-target mipmaps regenerate after each render, KTX2 (ETC1S, UASTC, ASTC, BC7, RGBA16F), HDR and EXR load on all three, array/3D textures and array/3D render targets work on WGL2. An oversized texture is auto-resized only by classic; `WebGPURenderer` logs an error and draws black [M][V].
10. **Headless verification:** Playwright `chromium.launch()` + `page.screenshot()` after the page raises `window.__done`. Three separate launches give identical pixels on every renderer. A later-task `canvas.toDataURL()` is blank on WebGL without `preserveDrawingBuffer`. Wall-clock and TSL `time` break determinism and Playwright's fake clock does not restore it. One heavy 1080p frame costs 0.34–0.47 s (WebGL kinds) or 0.55–0.88 s (WGPU); a whole one-frame capture 4.5–5.8 s or 7–10 s. Script: `LAB/shot.cjs` [M].

## Recommendation

| Decision | Choice | Evidence |
|---|---|---|
| Renderer | `WebGPURenderer` from `three/webgpu`, materials in TSL (`three/tsl`), one code path. WebGPU backend on real GPUs, automatic WebGL2 fallback elsewhere. Pin `three@0.187.0`. | §2: both backends render the same picture; WGL2 is as fast as classic here |
| Depth | Construct with `reversedDepthBuffer: true, logarithmicDepthBuffer: true`; after `await renderer.init()` read `renderer.reversedDepthBuffer` / `renderer.logarithmicDepthBuffer` and branch depth maths in post-processing on them. Near 0.05 m, far 1e7 m, one scene, one pass. | §3.2, §3.5 |
| Render path | Always through a render target (tone mapping or sRGB output on, or `RenderPipeline` + `pass()`); never linear output drawn straight to the canvas. Reversed depth then gets a float32 depth buffer on WebGL2 as well. | §3.2 row "linear output, direct to canvas" |
| Coordinates | Floating origin: camera at (0,0,0); every object, light and light-target position = true position − camera position, computed in JS doubles each frame. Leave `highPrecision` off (not needed; documented as incompatible with `InstancedMesh` and `SkinnedMesh`). | §4 |
| Feature budget | Only what both backends do: no storage textures, indirect draws or atomics for anything the picture depends on. Compute is optional and needs a CPU path; `.setPBO(true)` on buffers read by index. | §2.3 |
| Textures | Author for 8192 max edge, ship KTX2; never rely on automatic downscaling. Single-channel textures only through explicit TSL `.r`. | §6, Gotcha 3 |
| XR | Plan VR on the WebGL2 backend: second renderer with `forceWebGL: true` created on session start (`setupWebGLXRFallback`), `outputBufferType: UnsignedByteType` as the examples do. | §5 |
| Verification here | Bulk checks on WGL2 (fast, deterministic), smoke runs on WGPU with the three flags, `page.screenshot()`, application-owned simulation clock, one `render()` per animation frame, compare with `imgdiff.py`, same rasteriser for reference and test. | §7 |

Risks: (a) SwiftShader is a CPU rasteriser — real-GPU speed, driver bugs and true 24-bit WebGPU depth are unverified; (b) WGL2 silently ignores or throws on WebGPU-only features, so every feature needs a run on both backends; (c) r187 API churn (renames and removals in §2.4); (d) absence of `EXT_clip_control` was only simulated; (e) the sandbox texture limit is 8192, so larger-texture paths cannot be exercised here; (f) XR cannot be run here; (g) classic post-processing passes and TSL post-processing nodes are not pixel-compatible (bloom with equal parameters differs on 79 % of pixels), so results cannot be cross-checked between the two renderer families.

## 0. Test bed

| Item | Value |
|---|---|
| Node / Playwright | v22.23.5 / 1.63.0 (`/opt/node-tools/node_modules/playwright`), browsers in `/opt/pw-browsers` |
| Browsers | Chromium 158.0.8127.88: headless shell (default `chromium.launch()`) and full Chromium, new headless (`channel: 'chromium'`). `headless: false` cannot launch. |
| Sandbox wrapper | `chrome-headless-shell` is a shell script. It selects the rasteriser from `CHROMIUM_WEBGL_RENDERER` (default `swiftshader-llvm-fast`; also `swiftshader`, `lavapipe-patched`) and removes a caller's `--use-gl=swiftshader*`, `--use-angle=swiftshader*`, `--use-gl=angle` unless `CHROMIUM_KEEP_GL_SWITCHES=1`. `--use-angle=vulkan` passes through. |
| WebGL2 rasteriser | `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`; with `CHROMIUM_WEBGL_RENDERER=lavapipe-patched`: `ANGLE (Mesa, Vulkan 1.4.335 (llvmpipe (LLVM 20.1.2 256 bits) (0x00000000)), llvmpipe)` |
| three.js | `three@0.187.0` from registry.npmjs.org. Builds: `three.core.js` 1.47 MB (shared), `three.module.js` 0.66 MB (`WebGLRenderer`), `three.tsl.js` 1.07 MB, `three.webgpu.js` 1.35 MB. Package exports `three/webgpu` → `build/three.webgpu.js`, `three/tsl` → `build/three.tsl.js`, `three/addons/*` → `examples/jsm/*`. |
| Machine | Intel Xeon 2.30 GHz, 4 cores, 16 GB RAM, load average 0.7–2.9 during timings (other agents running) |
| Serving | `LAB/server.mjs` on http://localhost:5311 with `Cache-Control: no-store` and COOP/COEP/CORP headers (`crossOriginIsolated` is true) |
| Page protocol | page sets `window.__done = true` (+ `window.__result`, `window.__error`); one `render()` per `requestAnimationFrame`; `setPixelRatio(1)` |

Import map used by every lab page (copied from `LAB/pages/depth.html`). `three.module.js` and `three.webgpu.js` both import `three.core.js`, so addons that import `three` (RoomEnvironment, KTX2Loader, HDRLoader, EXRLoader) worked with `WebGPURenderer` [M]:

```html
<script type="importmap">
{ "imports": {
  "three": "/node_modules/three/build/three.module.js",
  "three/webgpu": "/node_modules/three/build/three.webgpu.js",
  "three/tsl": "/node_modules/three/build/three.tsl.js",
  "three/addons/": "/node_modules/three/examples/jsm/"
} }
</script>
```

## 1. WebGPU in this sandbox over http://localhost

Probe page `LAB/pages/gpu-probe.html` separates the stages; flag matrix `LAB/probe-webgpu.cjs` (one run per row on the headless shell and on full Chromium, results `LAB/out/probe-webgpu-shell_.json`, `LAB/out/probe-webgpu-full_.json`); single rows `LAB/probe-one.cjs`. "Canvas" = a WebGPU canvas is configured, cleared green, and the centre pixel of `page.screenshot()` is read: green (0,255,0) = presented, white = not. Sandbox default environment unless a row says otherwise [M].

| Launch `args` (+ environment) | Adapter / device | Offscreen render + readback, compute | Canvas (shell / full) |
|---|---|---|---|
| none; `--enable-features=WebGPU`; `--use-angle=vulkan` | `navigator.gpu` exists, `requestAdapter()` → `null`, console "No available adapters." | – | – |
| `--enable-unsafe-webgpu` | `google/swiftshader`, `isFallbackAdapter: true`, device OK | `[0,255,0,255]`, compute `[1,8,15,22]` | white / white — `OperationError: A valid external Instance reference no longer exists.` |
| … `+ --enable-features=Vulkan` | OK | OK | white / white |
| … `+ --enable-features=Vulkan --use-vulkan=swiftshader` | OK | OK | white / white |
| … `+ --use-angle=vulkan` | OK | OK | white / white |
| **`--enable-unsafe-webgpu --use-angle=vulkan --enable-features=Vulkan`** | OK | OK | **green / green** |
| recipe `+ --use-vulkan=swiftshader` | OK | OK | green / green |
| `--enable-unsafe-webgpu --enable-features=Vulkan,WebGPU --use-vulkan=swiftshader --use-angle=vulkan --disable-vulkan-surface --ignore-gpu-blocklist --use-webgpu-adapter=swiftshader` | OK | OK | green / **white** |
| `--enable-unsafe-webgpu --use-angle=vulkan --disable-vulkan-surface` | OK | OK | white / white |
| `--enable-unsafe-webgpu --use-angle=vulkan --disable-gpu-compositing --disable-gpu-rasterization --disable-accelerated-2d-canvas` | OK | OK | white / white |
| `--enable-unsafe-webgpu` + one of `--ignore-gpu-blocklist`, `--use-webgpu-adapter=swiftshader`, `--disable-vulkan-surface` | OK | OK | white / white |
| `--enable-unsafe-webgpu` + `--use-angle=swiftshader`, or `--use-gl=angle --use-angle=swiftshader-webgl` (with `CHROMIUM_KEEP_GL_SWITCHES=1`) | OK | OK | white / white |
| `--enable-unsafe-webgpu --use-angle=vulkan`, env `CHROMIUM_WEBGL_RENDERER=swiftshader` | OK on shell; device failed on full | OK on shell | white / white |
| `--enable-unsafe-webgpu --use-angle=vulkan` on Playwright's own shell 153.0.8010.12 (`CHROMIUM_HEADLESS_SHELL=playwright`), or on full Chromium with `CHROMIUM_FULL_AS_SHIPPED=1` | OK | OK | white |
| recipe, default environment (re-run at the end of the session) | OK | OK | green |
| recipe, wrapper variables emptied (`CHROMIUM_WEBGL_RENDERER= CHROMIUM_WEBGL_RENDERER_FIRST=`), no `VK_*` | OK | OK | white, same OperationError |
| recipe, wrapper variables emptied, `VK_ICD_FILENAMES=/opt/pw-browsers/chromium-1243/chrome-linux64/vk_swiftshader_icd.json` | OK | OK | green / green |
| recipe, `CHROMIUM_WEBGL_RENDERER=lavapipe-patched` | OK (adapter is still SwiftShader; WebGL2 is llvmpipe) | OK | page reports the canvas OK, **screenshot is white** |

Answer: yes, WebGPU is usable. The exact options are the three flags in bold plus a SwiftShader Vulkan ICD visible to the Vulkan loader. The recipe was then used for every WGPU run in this dossier (several dozen launches; no presentation failure observed). `LAB/shot.cjs --webgpu` applies both parts (copied from that file):

```js
const WEBGPU_FLAGS = ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan'];

// WebGPU canvas presentation only works when the Vulkan loader can find a SwiftShader ICD through the
// environment. In this sandbox the Chromium wrapper script exports VK_DRIVER_FILES when
// CHROMIUM_WEBGL_RENDERER=swiftshader-llvm-fast (the sandbox default). If that is not the case, point the
// loader at the ICD that ships next to Chromium.
function webgpuEnv(env, wantWebGPU) {
  if (!wantWebGPU) return env;
  if (env.VK_DRIVER_FILES || env.VK_ICD_FILENAMES) return env;
  if (env.CHROMIUM_WEBGL_RENDERER === 'swiftshader-llvm-fast' && fs.existsSync('/opt/swiftshader-llvm-fast/vk_swiftshader_icd.json')) return env;
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  return { ...env, VK_ICD_FILENAMES: icd };
}
```

SwiftShader WebGPU adapter (`LAB/out/caps-swiftshader.json`, `LAB/out/features.json`) [M]:

| Property | Value |
|---|---|
| Features present | `core-features-and-limits`, `float32-filterable`, `float32-blendable`, `depth32float-stencil8`, `depth-clip-control`, `indirect-first-instance`, `rg11b10ufloat-renderable`, `bgra8unorm-storage`, `clip-distances`, `timestamp-query`, `texture-compression-bc` (+ `-sliced-3d`), `-etc2`, `-astc` (+ `-sliced-3d`), `texture-compression-unaligned`, `subgroups`, `subgroup-size-control`, `texture-component-swizzle`, two `chromium-experimental-*` |
| Features absent | `shader-f16`, `dual-source-blending`, `texture-formats-tier1`, `texture-formats-tier2` |
| Limits | `maxTextureDimension2D` 8192, `3D` 2048, `maxTextureArrayLayers` 256, `maxColorAttachments` 8, `maxSampledTexturesPerShaderStage` 16, `maxStorageBuffersPerShaderStage` 10, `maxStorageTexturesPerShaderStage` 4, `maxBufferSize` and `maxStorageBufferBindingSize` 1 GiB, `maxUniformBufferBindingSize` 65536, `maxBindGroups` 4, `maxVertexAttributes` 16 |
| Preferred canvas format | `rgba8unorm` |
| three.js view | `backend.isWebGPUBackend`, `compatibilityMode: false`, `coordinateSystem` WebGPU, `getMaxAnisotropy()` 16 |

Without the flags, `new WebGPURenderer()` logs `No available adapters.` and `THREE.WebGPURenderer: WebGPU is not available, running under WebGL2 backend.` and renders correctly on the WebGL2 backend [M] (`LAB/shots/pbr-autofallback.png`: lit objects, shadows, reflections [V]). Launching with the WebGPU flags does not change WebGL output: classic and WGL2 screenshots with and without the flags are identical (maximum difference 0) [M].

## 2. Renderer choice

### 2.1 Correctness and image differences

Scene `LAB/pages/pbr.html`: 7×7 grid of spheres and torus knots on a ground plane (197,506 triangles), `MeshStandardMaterial` metalness/roughness sweep, `DirectionalLight` with a 4096² `PCFShadowMap`, PMREM of `RoomEnvironment`, ACES tone mapping, sRGB output. All three screenshots show correct shading, shadows and reflections [V] (`LAB/shots/pbr200k-webgl.png`, `pbr200k-webgpu-gl.png`, `pbr200k-webgpu.png`). Differences from `LAB/imgdiff.py` [M]:

| Pair (same camera) | max | mean | px differing | px > 2/255 | Where |
|---|---|---|---|---|---|
| classic vs WGL2, 1280×720 | 17 | 3.56 | 25.5 % | 23.2 % | Background only: clear colour `0x101418` reads (16,20,24) in classic and (3,4,7) in `WebGPURenderer`, which tone-maps the background. Centre object pixel (162,217,212) is equal in all three |
| WGL2 vs WGPU, 1280×720 | 110 | 0.065 | 15.2 % | 0.084 % | silhouette and shadow edges |
| WGL2 vs WGPU, 1920×1080 | 70 | 0.060 | 14.8 % | 0.050 % | edges |
| WGL2 vs WGPU, 1920×1080 with TSL bloom | 53 | 0.086 | 22.2 % | 0.037 % | edges |
| WGL2 vs WGPU, custom TSL scene (`LAB/pages/tslparity.html`) | 240 | 0.052 | 3.7 % | 0.02 % | one pixel row at the edge of the render-target quad |
| same + `RenderPipeline` vignette from `screenUV` | 240 | 0.061 | 4.7 % | 0.02 % | same row |
| classic `UnrealBloomPass(0.3, 0.4, 0.9)` vs TSL `bloom(c, 0.3, 0.4, 0.9)`, 1080p | 85 | 8.96 | 97.3 % | **79.4 %** | whole frame; centre pixel (197,232,228) vs (177,223,219) |
| headless shell vs full Chromium (classic; WGPU) | 0 | 0 | 0 | 0 | identical |
| SwiftShader vs lavapipe (classic; WGL2) | 170; 183 | 0.16; 0.17 | 33.7 %; 35.6 % | 0.235 %; 0.236 % | edges |
| no AA vs 4× MSAA (classic; WGL2; WGPU) | 99; 155; 157 | 0.31 | 6.6 %; 5.9 %; 5.9 % | 2.2 % each | edges |

The custom TSL scene uses `mx_fractal_noise_float` colour and `positionNode` displacement, `bumpMap` from a procedural height, an `fwidth` anti-aliased grid, a canvas texture with text and anisotropy 16, a render target sampled as a texture, and `scene.backgroundNode` from `screenUV`. In `LAB/shots/tsl-webgpu-post0.png` [V] the text reads normally, the `screenUV` gradient has its origin at the top-left, and a render target written with `uv()` and sampled with `uv()` keeps its orientation (marker stays in the top-right corner); the 0.02 % difference shows WGL2 agrees on all three conventions.

### 2.2 Frame time on SwiftShader

`LAB/bench.cjs` → `LAB/out/bench.jsonl`. Median (min–max) of 10 timed frames, one `render()` per animation frame, each followed by a forced GPU finish (WebGL: 1×1 `readPixels`; WebGPU: `queue.onSubmittedWorkDone()`). `renderer.info` reports 395,010 triangles per frame = 197,506 in the colour pass + 197,504 in the shadow pass (the ground does not cast), so the shadow map is redrawn every frame [M].

| Configuration | classic | WGL2 | WGPU |
|---|---|---|---|
| 1280×720, 4096² shadow | **236** (229–274) | **226** (215–260) | **323** (319–366) |
| 1280×720, no shadow | 119 (109–175) | 108 (106–113) | 167 (157–196) |
| 1280×720, 4096² shadow, 4× MSAA | 293 (278–337) | 281 (277–290) | 831 (774–903) |
| 1920×1080, 4096² shadow | 349 (344–361) | 338 (322–376) | 547 (476–640) |
| 1920×1080, shadow + HalfFloat scene pass + bloom + output pass | 469 (447–496) | 474 (445–583) | 877 (848–915) |
| 1280×720 on lavapipe | 321 (299–355) | 300 (259–362) | canvas not capturable |
| 1280×720 in full Chromium | 235 (224–251) | – | 405 (331–500) |
| First frame (shader compile, shadow map allocation), all configurations | 706–1611 | 749–1647 | 1674–3145 |
| PMREM of `RoomEnvironment` | 65–120 | 96–115 | 74–105 |
| Module import (`three.module.js` / `three.webgpu.js`) | 43–57 | 79–157 | 80–101 |

Reading: the 4096² shadow pass costs 117 / 118 / 156 ms per frame (row 1 minus row 2). Bloom chains: classic `EffectComposer` (HalfFloat target) + `RenderPass` + `UnrealBloomPass` + `OutputPass`; `WebGPURenderer` `RenderPipeline` + `pass()` + `bloom()` from `three/addons/tsl/display/BloomNode.js`. Under load average 2.9 single timed frames rose to 0.39 / 0.34 / 0.81 s at 1080p and 0.61 / 0.51 / 1.16 s with bloom.

A first version of the benchmark called `render()` several times inside one animation frame and measured 154 ms instead of 226 ms for WGL2, because the shadow pass was skipped (kept as `LAB/out/bench-INVALID-multiple-renders-per-raf.jsonl`; see §2.4 "Once per frame").

### 2.3 WebGPU-only features and what the WebGL2 backend does with them

`LAB/pages/features.html`, runner `LAB/run-features.cjs`, results `LAB/out/features.json` [M].

| Test | WGPU | WGL2 |
|---|---|---|
| Node material → render target → `readRenderTargetPixelsAsync` | ok | ok |
| Compute: `instancedArray` + `Fn().compute(n)` + `getArrayBufferAsync` | ok | ok |
| Compute reading its own previous state (3 accumulating passes) | ok | ok |
| Compute reading a **different** buffer at an arbitrary index | ok `[225,196,169,144]` | **wrong data, no error** `[0,1,4,9]` |
| Same with `.setPBO(true)` on the buffer that is read | ok | ok |
| Compute result as vertex attribute (`toAttribute()`) | ok | ok |
| Storage buffer read in a fragment shader with `.setPBO(true)` | ok | ok |
| Storage texture: `textureStore()` in compute, sampled in a draw | ok | **throws** `THREE.NodeBuilder: Uniform "storageTexture" not implemented.` |
| 2D compute dispatch `compute([8,8])` writing a storage texture | ok | **throws** (same message) |
| Indirect draw: `geometry.setIndirect(IndirectStorageBufferAttribute)` limiting a draw to 3 of 6 vertices | ok (half drawn) | **ignored, no error** (all drawn) |
| `struct` + `atomicStore` in compute | ok | **throws** `Cannot read properties of null (reading 'isInterleavedBufferAttribute')` |
| MRT: `pass().setMRT(mrt({ output, normal }))` | ok | ok |
| RGBA32F and RGBA16F render targets, render + readback | ok | ok |
| `renderer.hasFeature()` | reports adapter features | knows only the names in its `GLFeatureName` table: compressed-texture families read true; `float32-filterable`, `float32-blendable`, `timestamp-query`, `depth-clip-control` read false although float filtering works (§6) |
| `renderer.getMaxAnisotropy()` | 16 | 16 |

### 2.4 r187 API facts that bite [S, with M where a run is cited]

| Fact | Detail |
|---|---|
| Init is mandatory | `render()` before init throws `THREE.Renderer: .render() called before the backend is initialized. Use "await renderer.init();" before rendering.` |
| Deprecated since r181 | `renderAsync()`, `clearAsync()` (and `clearColorAsync`, `clearDepthAsync`, `clearStencilAsync`), `hasFeatureAsync()`, `initTextureAsync()`, `KTX2Loader.detectSupportAsync()` |
| Removed | `waitForGPU()` (logs an error). `PCFSoftShadowMap` in `WebGPURenderer` (warning, `PCFShadowMap` is used) |
| Renamed | `getColorBufferType()` → `getOutputBufferType()` (r182). `PostProcessing` → `RenderPipeline` (r183). `RGBELoader` → `HDRLoader` (r180). New `DirectRenderPipeline`: output transforms in material shaders, no intermediate framebuffer |
| Once per frame | `ShadowNode` skips its update when the camera was already rendered in the current `frame.frameId`; `PassNode.updateBeforeType` is `NodeUpdateType.FRAME`. A second `render()` in the same animation frame reuses the old shadow map and pass textures (measured, §2.2) |
| Intermediate target | `needsFrameBufferTarget` = tone mapping on, or output colour space ≠ working colour space; its type is `outputBufferType` (default `HalfFloatType`) |
| No `preserveDrawingBuffer` | The WebGL2 backend creates its context with `antialias`, `alpha: true`, `depth`, `stencil` only; a ready-made context can be passed as `context` |
| WebGPU adapter request | `requestAdapter({ powerPreference, featureLevel: 'compatibility', xrCompatible: renderer.xr.enabled })`, then every supported feature in three's list is requested |
| `material.toneMapped` | Not referenced by the node renderer. Measured: a `toneMapped: false` quad of (255,127,0) stays (255,127,0) in classic and becomes (236,142,28) in `WebGPURenderer` |

## 3. Depth precision

### 3.1 Test

`LAB/pages/depth.html`, runner `LAB/run-depth.cjs`, results `LAB/out/depth-matrix.json` (56 runs), screenshots `LAB/shots/depth-*.png`. Camera at the origin, 300,000 m above a planet of radius 6,371,000 m, near 0.05, far 1e7, looking 30° below the horizontal, 1280×720.

| Element | Geometry | What counts as wrong |
|---|---|---|
| Planet | three sectors of a pure-green base sphere, each covered by a shell: +100 m (red), +1 km (blue), +10 km (white), seen at 0.47–1.25 Mm | any green pixel |
| Detail tiles | eight camera-attached pairs: green back plate, red front plate 10 mm or 1 mm in front, tilted 40°, at 1, 10, 50 and 100 m | any green pixel inside the tile |
| Shadow | lit plate + floating box at about 9 m, 2048² shadow map | shadow/lit luminance ratio |
| View-Z readback | depth texture → view distance at 9 probe pixels vs the analytic value | relative error |

Draw order is forced so that the nearer surface of each pair is drawn first; a depth tie then lets the wrong surface through. With the opposite order the same failures are invisible. Paths: classic direct to canvas (`post=0`) or `EffectComposer(HalfFloat target + DepthTexture(FloatType)) → RenderPass → OutputPass` (`post=1`); `WebGPURenderer` `renderer.render()` (`post=0`) or `RenderPipeline` + `pass()` (`post=1`).

### 3.2 Results (% wrong pixels; identical for `post=0` and `post=1` unless a row says otherwise) [M]

| Mode | Renderer, rasteriser | Planet (+100 m / +1 km / +10 km sectors) | Detail tiles with errors |
|---|---|---|---|
| standard | classic, WGL2; SwiftShader | **86.2 %** (87.1 / 87.3 / 86.7) | 100 m/10 mm 12.8 %, 50 m/1 mm 51.8 %, 100 m/1 mm 51.4 % |
| standard | WGPU; SwiftShader | **77.1 %** | 100 m/1 mm 49.4 % |
| standard | classic, WGL2; lavapipe | **85.6 %** | 50 m/1 mm 96.6 %, 100 m/1 mm 33.3 % |
| logarithmic | all three on SwiftShader; classic and WGL2 on lavapipe | 0 | none |
| reversed | all three on SwiftShader | 0 | none |
| reversed | classic direct to canvas; lavapipe (true 24-bit) | **96.5 %** | 100 m/10 mm 11.5 %, 50 m/1 mm 64.4 %, 100 m/1 mm 89.7 % |
| reversed | classic through `EffectComposer` target with `DepthTexture(FloatType)`; lavapipe | 0 | none |
| reversed | WGL2, default sRGB output (internal target); lavapipe | 0 | none |
| reversed | WGL2 with `outputColorSpace = LinearSRGBColorSpace`, no tone mapping (linear output, direct to canvas); lavapipe | **96.5 %** | same three tiles as classic direct |
| reversed requested, `EXT_clip_control` hidden (`noclip=1`) | classic, WGL2 | **86.2 %** — console `Unable to use reversed depth buffer due to missing EXT_clip_control extension. Fallback to default depth buffer.` | as standard |
| reversed + logarithmic both requested | all three | 0 — reversed active, console `Logarithmic depth buffer is ignored when reversed depth buffer is enabled.` | none |
| both requested, `EXT_clip_control` hidden | classic, WGL2 | 0 — logarithmic active | none |
| two passes, split at 10 km, depth clear between | classic, WGL2; SwiftShader | 0 | 50 m/1 mm 20.7 %, 100 m/1 mm 17.1 % |
| two passes | WGPU | 0 | 100 m/1 mm 49.4 % |
| two passes | classic, WGL2; lavapipe | 0 | 100 m/1 mm 10.3 % |
| reversed, 4× MSAA | all three | 0 | none |
| logarithmic, 4× MSAA | all three | 0 (classic direct: 0.01 %) | none |

Shadows are present in every run: shadow/lit ratio 0.297–0.302 (0.086 in the linear-output run, which has no sRGB encoding). `LAB/shots/depth-webgl-std.png` shows the green speckle; `LAB/shots/depth-webgpu-rev-post1.png` and `LAB/shots/depth-msaa-webgpu-rev-post1.png` are clean [V]. The "both" rows were re-run at the end of the session with the same result on all three kinds.

The constructor line behind the "both" rows (copied from `LAB/pages/depth.html`):

```js
if (mode === 'both') { ropts.reversedDepthBuffer = true; ropts.logarithmicDepthBuffer = true; }   // ask for both: which one wins?
```

Two passes, as tested. Direct rendering (copied from the same file):

```js
        renderer.autoClear = false; renderer.clear();
        renderer.render(sceneFar, camFar); renderer.clearDepth(); renderer.render(sceneNear, camNear);
        renderer.autoClear = true;
```

`RenderPipeline` composition; without the transparent clear the near pass covers the planet with opaque black while the green-pixel metric still reads 0 (copied from the same file):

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
| Canvas default framebuffer (`DEPTH_BITS` reports 24 on both) | ≥ 48 | 24 |
| `DEPTH_COMPONENT24`, `DEPTH24_STENCIL8` (texture and renderbuffer) | ≥ 48 | 24 |
| `DEPTH_COMPONENT32F`, `DEPTH32F_STENCIL8` | ≥ 48 | ≥ 48 |
| `DEPTH_COMPONENT16` | 16 | 16 |

SwiftShader keeps every 24-bit depth format in float32. A reversed-depth result on SwiftShader therefore says nothing about a real 24-bit buffer; lavapipe is the honest WebGL test in this sandbox.

### 3.4 Where each renderer gets its depth format [S]

| Case | Depth storage |
|---|---|
| WGPU, default framebuffer | `depth24plus` / `depth24plus-stencil8`; with `reversedDepthBuffer` `depth32float` / `depth32float-stencil8` (`WebGPUUtils.getCurrentDepthStencilFormat`) |
| `WebGPURenderer`, either backend, auto-created render-target depth texture | `FloatType` when `renderer.reversedDepthBuffer === true`, else `UnsignedIntType` / `UnsignedInt248Type` (`renderers/common/Textures.js:159`) |
| WGL2, direct to canvas | the canvas depth buffer |
| classic | canvas depth buffer; render targets get `DEPTH_COMPONENT24` / `DEPTH24_STENCIL8` unless the application attaches `DepthTexture(…, FloatType)` (`WebGLTextures.getInternalDepthFormat`) |
| Reversed depth on WebGL2 | needs `EXT_clip_control` (present on SwiftShader and lavapipe here) |
| Both options set | classic: `logarithmicDepthBuffer = requested && !reversed` (`WebGLCapabilities.js:96`). `WebGPURenderer`: after backend init, logarithmic is dropped only if reversed is still active (`Renderer.js:942`) |

### 3.5 Reading depth back in post-processing [M]

Relative error of the reconstructed view distance at the 9 probes (1 m … 1.25 Mm), SwiftShader:

| Mode | Method | Error |
|---|---|---|
| reversed, `WebGPURenderer` | `pass.getViewZNode()` | ≤ 6.3e-5 |
| reversed, `WebGPURenderer`, 4× MSAA | `pass.getViewZNode()` | tiles ≤ 3.5e-4, planet 3.2e-3 |
| logarithmic, `WebGPURenderer` | `pass.getViewZNode()` | **garbage**: 0.059–0.083 returned for 1–100 m, 0.31–0.46 for the planet |
| logarithmic, `WebGPURenderer` | `logarithmicDepthToViewZ(pass.getTextureNode('depth').r, near, far)` | ≤ 6.5e-5 (WGPU with MSAA: 1.1e-4) |
| logarithmic, classic | own shader on the depth texture, `exp2(d * log2(uFar + 1.0)) - 1.0` | ≤ 6.3e-5 |
| reversed, classic | own shader on the float depth texture | ≤ 6.3e-5 |
| standard, any | perspective formula | tiles ≤ 6e-5; planet distances of 467–1249 km come back as 524288 or 1048576 (classic), 500000 or 0 (`WebGPURenderer`) |

Copied from `LAB/pages/depth.html`:

```js
    const viewZ = zfix ? logarithmicDepthToViewZ(p.getTextureNode('depth').r, uniform(cam.near), uniform(cam.far)) : p.getViewZNode();
```

Source facts [S]: `PassNode.getViewZNode()` is `perspectiveDepthToViewZ(depth, near, far)` and `getLinearDepthNode()` derives from it, so both are wrong under logarithmic depth; `perspectiveDepthToViewZ` and `getViewPosition()` branch on `renderer.reversedDepthBuffer`; `projectionDepth()` converts a logarithmic depth sample to perspective depth. TSL post-processing addons by source grep, not executed: call `projectionDepth()` / `logarithmicDepthToViewZ`: `GTAONode`, `GodraysNode`, `SSAONode`, `SSGINode`, `SSRNode`, `SSSNode`, `depthAwareBlur`, `TAAUtils`. Read scene depth without it: `DenoiseNode`, `OutlineNode`, `RecurrentDenoiseNode`, `TemporalReprojectNode`, `depthAwareBlend`, `SoftParticles`.

### 3.6 Computed resolution for near 0.05 m, far 1e7 m [C]

| Scheme | Smallest resolvable Δz | at 10 m | at 100 m | at 300 km |
|---|---|---|---|---|
| standard, 24-bit or float32 | z² / (near · 2^24) | 0.12 mm | 12 mm | 107 km |
| logarithmic, 24-bit (`WebGPURenderer`: depth = log2(z/near) / log2(far/near)) | z · ln(far/near) / 2^24 = z · 1.14e-6 | 0.011 mm | 0.11 mm | 0.34 m |
| reversed, float32 | about z · 6e-8 … 1.2e-7 | ~1 µm | ~10 µm | 2–4 cm |
| reversed, 24-bit integer | z² / (near · 2^24), no gain | 0.12 mm | 12 mm | 107 km |

These match the measurements: standard fails 10 mm at 100 m and the planet; logarithmic passes 1 mm at 100 m with a factor 9 to spare; reversed needs a float buffer.

## 4. Large world coordinates

`LAB/pages/bigworld.html`, runner `LAB/run-bigworld.cjs`, results `LAB/out/bigworld.json`. A 4 m plate, a torus knot, 49 cubes of 2 cm, a rod of 1 cm radius, a shadowed directional light (2048²), PMREM reflections; camera 3 m away (near 0.05, far 1e7), moved in 0.4 mm steps for 4 frames. Four 640×360 canvases per page: scene at the origin (reference); everything translated by a non-axis-aligned vector of length 6,700,000 m (naive); naive with `renderer.highPrecision = true`; floating origin. Float32 spacing at 6.7e6 is 0.5 m. Values are % of pixels differing by more than 8/255 from the reference at the same step [M].

| Variant | classic | WGL2 | WGPU |
|---|---|---|---|
| naive vs reference | 1.80 % (max 214) — geometry stable, shadows displaced | 21.2–27.2 % (with post 21.3–28.9 %) | 21.2–27.2 % (21.3–28.9 %) |
| naive, change between consecutive 0.4 mm steps (reference: 0.04–0.05 %) | 0.04–0.05 % | 3.7–27.0 % (with post up to 29.8 %) | 3.7–27.0 % (29.8 %) |
| `highPrecision = true` | property does not exist; same as naive | 0 % (max difference 1/255) | 0 % (max 1) |
| floating origin | 0 % (max 1) | 0 % (max 3) | 0 % (max 3) |
| floating origin with post-processing (`EffectComposer`; `RenderPipeline` with fog from `getViewZNode()`) | 0 % (max 1) | 0 % (max 3) | 0 % (max 3) |

`LAB/shots/bigworld-webgpu-gl-post0.png` [V]: in the naive panel the whole scene is displaced (the cube grid slides to the frame edge), the knot surface is speckled and the shadow is a noise patch; the high-precision and floating panels match the reference. `LAB/shots/bigworld-webgl-post0.png` [V]: naive geometry intact, shadows in the wrong place.

Why [S]: the default `modelViewMatrix` of `WebGPURenderer` is `cameraViewMatrix.mul( modelWorldMatrix )`, evaluated on the GPU in float32 (`nodes/accessors/ModelNode.js:142`). `highPrecision` swaps in `highpModelViewMatrix` / `highpModelNormalViewMatrix` (multiplied on the CPU) and a per-object shadow matrix (`ShadowNode.js:460`); its doc comment says "64-bit precision is not compatible with `InstancedMesh` and `SkinnedMesh`".

The floating-origin branch that produced the zero rows (copied from `LAB/pages/bigworld.html`; `P` and `C` are the true station and camera positions in JS doubles):

```js
    if (method === 'floating') {           // camera-relative: subtract the camera position in JS double precision
      station.position.copy(P).sub(C);
      sun.position.copy(P).add(SUN_OFFSET).sub(C); sun.target.position.copy(P).sub(C);
      camera.position.set(0, 0, 0); camera.lookAt(look.sub(C));
    } else {
```

## 5. WebXR in `WebGPURenderer` r187 (source and examples read; no session can run here)

| Question | Finding | Evidence |
|---|---|---|
| Is there an XR manager? | Yes: `renderer.xr` is `renderers/common/XRManager.js` (1928 lines) for both backends | [S] |
| WebGL2 backend path | `XRWebGLBinding.createProjectionLayer` (WebXR Layers) with fallback to `XRWebGLLayer`; `backend.makeXRCompatible()`; foveation; native layers via `renderer.xr.createQuadLayer()` / `createCylinderLayer()` | [S] |
| Multiview | Constructor option `multiview: true`, used only when `renderer.hasFeature('OVR_multiview2')` (the extension is listed by SwiftShader). On a WebGPU session: `THREE.XRManager: WebGPU XR does not support multiview yet. Disabling multiview for this XR session.` | [S] |
| WebGPU backend path | Needs session feature `'webgpu'` and `XRGPUBinding`; uses `XRGPUBinding.createProjectionLayer` and `backend.setXRRenderTargetTextures`. Without the feature `setSession` throws `THREE.XRManager: WebGPU XR sessions require the "webgpu" session feature. Use VRButtonGPU/XRButton with "webgpu" enabled or use a WebGL backend.` | [S] |
| Is `XRGPUBinding` available in Chromium 158? | `undefined` with the WebGPU recipe flags; a `function` only after adding `--enable-blink-features=WebXRGPUBinding` or `--enable-features=WebXRWebGPUBinding` | [M] `LAB/pages/xr-probe.html`, re-run at the end of the session |
| r187 examples | `webgpu_xr_cubes` (XRButton), `webgpu_xr_rollercoaster`, `webgpu_xr_shadows` (VRButton): `createButton(renderer, { optionalFeatures: ['webgpu'] })` + `setupWebGLXRFallback(renderer, () => createRenderer(true), setRenderer)` from `three/addons/webxr/WebGLXRFallback.js`, which builds a second `WebGPURenderer` with `forceWebGL: true` when `XRGPUBinding` is missing. `webgpu_xr_native_layers` uses `forceWebGL: true, multiview: true` outright. All four pass `outputBufferType: THREE.UnsignedByteType`; three of them render through `THREE.DirectRenderPipeline`. No `VRButtonGPU.js` exists in the r187 addons | [S] `LAB/dl/examples/` |
| Post-processing in XR | `RenderPipeline.render()` disables `renderer.xr` around its full-screen quad; `PassNode` takes the XR camera when the output target is an XR render target | [S] |
| Sandbox | `navigator.xr` present; `XRWebGLBinding`, `XRWebGLLayer`, `createProjectionLayer` present; `isSessionSupported('inline')` true, `'immersive-vr'` and `'immersive-ar'` false | [M] |

## 6. Textures on SwiftShader

`LAB/pages/textures.html`, runner `LAB/run-textures.cjs`, results `LAB/out/textures.json` (22–23 results per renderer, page finished in 2.7 / 3.8 / 5.0 s); raw limits `LAB/pages/caps.html` → `LAB/out/caps-swiftshader.json`. Every row is a readback of rendered pixels [M]. The final frame of each run (HDR background, PMREM-lit chrome and rough spheres, six KTX2 quads) was opened [V]: `LAB/shots/textures-webgl.png`, `textures-webgpu-gl.png`, `textures-webgpu.png`.

| Limit | WebGL2 context | WebGPU adapter |
|---|---|---|
| 2D / cube / 3D texture size | 8192 / 8192 / 2048 | 8192 / – / 2048 |
| Array layers | 2048 | 256 |
| Renderbuffer size, viewport | 8192 | – |
| MSAA samples | 4 (on every renderable colour format below) | – |
| Colour attachments | 8 | 8 |
| Texture units (fragment / combined) | 32 / 64 | 16 sampled textures per stage |
| Max anisotropy | 16 | 16 |
| Colour-renderable | RGBA8, SRGB8_ALPHA8, RGB10_A2, RGBA16F, RGBA32F, R11F_G11F_B10F, RG16F, R16F, R32F, RG32F; RGB16F is not | – |
| Extensions of note | `EXT_clip_control`, `EXT_color_buffer_float`, `EXT_color_buffer_half_float`, `EXT_float_blend`, `OES_texture_float_linear`, `EXT_texture_filter_anisotropic`, `EXT_depth_clamp`, `OVR_multiview2`, `WEBGL_multi_draw`, `EXT_disjoint_timer_query_webgl2`; compressed: astc, etc, etc1, s3tc, s3tc_srgb, bptc, rgtc. `EXT_texture_norm16` is absent | – |

| Test | classic | WGL2 | WGPU |
|---|---|---|---|
| 8192×8192 R8 `DataTexture`, last 4×4 texels read back | exact | exact | exact |
| 8192×4096 RGBA8 canvas texture + mipmaps, upload and first use | ok, 0.43–0.50 s | ok, 0.49–0.50 s | ok, 1.8–2.0 s |
| 16384×8 canvas texture (limit 8192) | renders; warning `Texture has been resized from (16384x8) to (8192x4).` | **black**; `GL_INVALID_VALUE: glTexStorage2D: Desired resource size is greater than max texture size.` | **transparent black**; `GPUValidationError: Texture size … exceeded maximum texture size` |
| Anisotropy 1 → 16 on 31 cm stripes, 40 m plane seen from 0.6 m: image rows with resolved stripes | 116 → 130 | 116 → 130 | 116 → 130 |
| HalfFloat and Float `DataTexture`, linear filter, midpoint of texels 0 and 8 | 4 | 4 | 4 |
| HalfFloat and Float render target sampled with a linear filter | 4 | 4 | 4 |
| Render-target mipmaps (`generateMipmaps` + `LinearMipmapLinearFilter`), UnsignedByte / HalfFloat / Float: target with mean 0.25 minified to one pixel | 0.251 / 0.25 / 0.25 (without mipmaps: 0) | same | same |
| Mipmaps follow a second render into the same target | 1.0 | 1.0 | 1.0 |
| `HDRLoader`, `quarry_01_1k.hdr` → HalfFloat RGBA 1024×512; maximum after a GPU round trip | 54.57 | 54.57 | 54.57 |
| `EXRLoader`, `memorial.exr` (512×768) and `piz_compressed.exr` (1024×512) → HalfFloat RGBA; maxima | 171.375; 12.52 | same | same |
| `EXRLoader.setDataType(FloatType)` → Float texture | ok, 171.375 | ok | ok |
| `DataArrayTexture` (3 layers) and `Data3DTexture` (4 slices, linear) sampling | ok (GLSL3 `ShaderMaterial`) | ok (`texture(arr, uv()).depth(int(l))`, `texture3D(vol, vec3(uv(), w))`) | ok |
| Render into `RenderTarget(4, 4, { depth: 3 })` layers and `RenderTarget3D` slices with `setRenderTarget(rt, layer)`, then sample | not tested | ok | ok |
| `readRenderTargetPixelsAsync` row order | bottom-up | bottom-up | **top-down** |

KTX2: `KTX2Loader().setTranscoderPath('/node_modules/three/examples/jsm/libs/basis/').detectSupport(renderer)`; 40×40 samples with 6 mip levels from the r187 repository [M][V]:

| Item | classic | `WebGPURenderer` (both backends) |
|---|---|---|
| `detectSupport` result | astc false, etc1 false, etc2 false, dxt true, bptc true — the loader disables ASTC/ETC on desktop Linux on purpose (formats assumed emulated) [S] | astc, etc1, etc2, dxt, bptc all true |
| `2d_etc1s.ktx2` | transcoded to `RGBA_BPTC_Format` | `RGB_ETC2_Format` |
| `2d_uastc.ktx2` | `RGBA_BPTC_Format` | `RGBA_ASTC_4x4_Format` |
| `2d_astc4x4.ktx2`, `2d_bc7.ktx2` | `RGBA_ASTC_4x4_Format`, `RGBA_BPTC_Format` | same |
| `2d_rgba8.ktx2`, `2d_rgba16_linear.ktx2` | `RGBAFormat` UnsignedByte sRGB; `RGBAFormat` HalfFloat linear | same |
| Rendering | all six draw, none black; the images are upside-down on an unflipped quad | same |

## 7. Headless verification recipe

### 7.1 Launch and capture

Reusable script `LAB/shot.cjs`: CLI and `module.exports = { capture, WEBGPU_FLAGS, webgpuEnv }`. The lines that matter, copied from it:

```js
  const browser = await chromium.launch({ ...(o.full ? { channel: 'chromium' } : {}), args, env });
    const context = await browser.newContext({ viewport: { width: o.w || 1280, height: o.h || 720 }, deviceScaleFactor: 1 });
    await page.goto(o.url, { timeout: 120000, waitUntil: 'load' });
      await page.waitForFunction('window.__done === true || !!window.__error', null, { timeout: o.timeout || 600000, polling: 100 });
      else await page.screenshot({ path: o.out, timeout: 120000 });
```

| Step | Setting | Measured |
|---|---|---|
| Browser | `chromium.launch()` = headless shell; `args: []` for WebGL, the three flags of §1 + ICD environment for WGPU (the flags may stay on for WebGL runs) | launch + navigation to `load`: 108–211 ms (shell), 232–267 ms (full Chromium); identical pixels on both |
| Viewport | `viewport: { width, height }`, `deviceScaleFactor: 1`; page calls `renderer.setPixelRatio(1)` | fixed pixel grid |
| Wait | page renders its warm-up frames (one per `requestAnimationFrame`), renders the frame to keep, waits two more animation frames, sets `window.__done`; runner polls every 100 ms | first frame takes 0.7–3.3 s, so fixed sleeps are wrong |
| Capture | `page.screenshot()` of the viewport (or of a locator) | equals a same-task `canvas.toDataURL()` exactly (max difference 0) on all three; 31–53 ms (WebGL kinds, 720p), 73–93 ms (WGPU, 720p), 65–105 / 116–165 ms at 1080p |
| Errors | collect `console` and `pageerror`, fail on `window.__error`, then open the PNG | the oversize-texture and two-pass cases above exited cleanly with wrong pictures |
| Compare | `python3 -I LAB/imgdiff.py a.png b.png [diff.png] [--thr 2]` | prints max, mean, % differing, % above threshold, bounding box |

### 7.2 Capture methods compared [M]

`LAB/pages/capture.html`, runner `LAB/capture-test.cjs`, results `LAB/out/capture.json`. Entries are the % of non-black pixels read from a frame that is 100 % non-black.

| Method | classic | WGL2 | WGPU |
|---|---|---|---|
| `page.screenshot()` after the done flag | 100 | 100 | 100 |
| `canvas.toDataURL()` in the same task as `render()` | 100 | 100 | 100 |
| `canvas.toBlob()` called in the same task as `render()` | 100 | 100 | 100 |
| `canvas.toDataURL()` two animation frames later | **0 (fully transparent)** | **0** | 100 |
| `drawImage(canvas)` to a 2D canvas in a later task | **0** | **0** | **0** |
| Later-task reads with `preserveDrawingBuffer` | 100 (`WebGLRenderer({ preserveDrawingBuffer: true })`) | 100, by passing an own context (below) | no such option |

Copied from `LAB/pages/capture.html` (the only way found to get `preserveDrawingBuffer` on the WebGL2 backend):

```js
    o.context = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: true, depth: true, stencil: false });
```

### 7.3 Determinism [M]

| Experiment | classic | WGL2 | WGPU |
|---|---|---|---|
| Same page, fixed scene time, three separate browser launches | identical (max 0, same hash) | identical | identical |
| Headless shell vs full Chromium | identical | – | identical |
| With vs without the WebGPU launch flags | identical | identical | – |
| Animation driven by `performance.now()`, two launches: px > 2/255 | 13.1 % | 13.1 % | 12.9 % |
| Colour driven by the TSL `time` node, two launches | – | 1.1 % (the animated object) | 1.1 % |
| Same two cases under Playwright `page.clock.install()` + `runFor(100)` loop (`LAB/clock-test.cjs`): fake time when the page finished, run 1 vs run 2 | 1590 vs 3303 ms; 17.0 % of pixels differ | 3574 vs 4039 ms; 1.1 % | 63.0 vs 66.0 s; 1.1 % |
| SwiftShader vs lavapipe | 0.235 % of pixels > 2 | 0.236 % | – |

Rule: the application owns its simulation clock (a URL parameter or a setter), and nothing visible reads the wall clock or the TSL `time` node. The fake clock does not help because loading, shader compilation and GPU completion take a different number of fake ticks on every run. Reference images must come from the same rasteriser as the test images.

### 7.4 Cost of a heavy frame on SwiftShader [M]

Scene of §2.2 (197,506 triangles, 4096² shadow, PMREM, ACES).

| Measure | classic | WGL2 | WGPU |
|---|---|---|---|
| One 1920×1080 frame (median of 10, load ≤ 2.1) | 349 ms | 338 ms | 547 ms |
| One 1920×1080 frame with the bloom chain | 469 ms | 474 ms | 877 ms |
| Whole capture of one 1080p frame — `node` start, launch, load, PMREM, 6 rendered frames, screenshot (load 1.2–2.9) | 4.5 s | 4.5 s | 8.2 s |
| Whole capture of one 1080p frame with bloom (same) | 5.4 s | 5.8 s | 10.2 s |
| Same capture in an earlier, quieter run | 5.1 s | 5.1 s | 6.9 s |

## 8. Lab files (all under `/tmp/claude-0/s/134213740655/scratchpad/lab/renderer`)

| File | Purpose |
|---|---|
| `/tmp/claude-0/s/134213740655/scratchpad/lab/renderer/shot.cjs` | reusable capture script: `node shot.cjs --url <url> --out <png> [--webgpu] [--full] [--w 1280 --h 720] [--timeout ms] [--flag=--x] [--dataurl out.png] [--selector canvas] [--quiet]`; exit code 0 ok, 2 page error or timeout |
| `/tmp/claude-0/s/134213740655/scratchpad/lab/renderer/server.mjs` | static server: `node server.mjs [port=5311] [root]` |
| `/tmp/claude-0/s/134213740655/scratchpad/lab/renderer/imgdiff.py` | image comparison, run with `python3 -I` |
| `/tmp/claude-0/s/134213740655/scratchpad/lab/renderer/pages/common.js` | page helpers: renderer factory for the three kinds (`?r=webgl`, `webgpu-gl`, `webgpu`), `gpuFinish`, `nextFrame`, seeded PRNG, `done()` |
| `pages/gpu-probe.html`, `probe-one.cjs`, `probe-webgpu.cjs` | WebGPU stage probe and flag matrix (§1) |
| `pages/pbr.html`, `bench.cjs`, `bench-table.cjs` | PBR benchmark (§2.1, §2.2, §7.4); query: `tris`, `shadow`, `w`, `h`, `frames`, `aa`, `post=bloom` |
| `pages/features.html`, `run-features.cjs` | WebGPU feature matrix on both backends (§2.3) |
| `pages/tslparity.html` | custom TSL scene for backend parity (§2.1) |
| `pages/depth.html`, `run-depth.cjs`, `pages/depthbits.html` | depth matrix and physical depth probe (§3); query: `mode` = std, log, rev, both, twopass; `post`, `aa`, `noclip`, `linear`, `order`, `zfix`, `split` |
| `pages/bigworld.html`, `run-bigworld.cjs` | large coordinates (§4) |
| `pages/xr-probe.html` | WebXR globals (§5) |
| `pages/textures.html`, `run-textures.cjs`, `pages/caps.html`, `pages/redtex.html` | textures, limits, single-channel texture behaviour (§6, Gotcha 3) |
| `pages/capture.html`, `capture-test.cjs`, `clock-test.cjs` | capture methods and determinism (§7) |
| `out/*.json`, `out/bench.jsonl` | raw results behind the tables |
| `shots/*.png` | screenshots and amplified difference images |
| `dl/examples/*.html` | r187 example sources read for §5 (untrusted downloads, never executed) |
| `dl/assets/` | sample `.ktx2`, `.hdr`, `.exr` files from the r187 repository (untrusted, only served as static files) |
| `node_modules/three` | `three@0.187.0` |

## Could not verify here

| Item | Why |
|---|---|
| Speed, shader-compile time and driver behaviour of the WebGPU backend on real GPUs (D3D12, Metal, Vulkan) | only the SwiftShader CPU adapter exists; every timing above is a CPU rasteriser on a shared 4-core machine |
| WebGPU `depth24plus` as a true 24-bit buffer, and reversed depth on a hardware `depth32float` | SwiftShader stores float32 for every format; the WebGPU canvas cannot be captured under lavapipe |
| Whether real browsers and GPUs expose `EXT_clip_control` on WebGL2 | present on both software rasterisers; its absence was simulated by hiding the extension |
| Any WebXR session, controllers, multiview, foveation, layers | no XR device, `isSessionSupported('immersive-vr')` is false; §5 is source reading plus a globals probe |
| Textures above 8192, GPU memory pressure, context or device loss | sandbox limit is 8192; nothing here behaves like GPU memory |
| Hardware decoding of ASTC / ETC2 / BC and which format a given device selects | the software rasteriser accepts all of them |
| Cost of logarithmic depth versus reversed depth on a GPU | not measurable on a CPU rasteriser |
| `renderer.highPrecision` with `InstancedMesh` / `SkinnedMesh` | only the source comment was read |
| TSL post-processing addons other than bloom (GTAO, SSR, TRAA, …) under logarithmic or reversed depth | classified by source grep only |
| Why the reversed-depth readback error rises to 0.3 % with 4× MSAA on `WebGPURenderer` | measured, cause not investigated |
| HDR canvas output, Safari, Firefox, mobile browsers | not available in this sandbox |
| Timings on an idle machine | load average was 0.7–2.9 because other agents were running |

## Gotchas

1. `WebGPURenderer.render()` throws until `await renderer.init()` has resolved; `renderAsync()` and the other `*Async` methods are deprecated, `waitForGPU()` is gone, `PostProcessing` is now `RenderPipeline`.
2. Shadow maps and `pass()` nodes update once per animation frame. Rendering twice in one frame (benchmarks, multi-view capture, a loop without `requestAnimationFrame`) reuses stale shadows and passes without any message.
3. Single-channel textures: in r187 TSL a `RedFormat` texture is typed as a scalar (`getTextureType` in `nodes/core/NodeUtils.js`), so `texture(t)` returns (r,r,r,r); `RGFormat` is a `vec2`. In built-in `.map` slots the result depends on which texture kind compiled first: after a `RedFormat` map, later RGBA maps, even on new materials, render grey ((200,40,20) became (200,200,200)); after an RGBA map, a `RedFormat` map renders (r,0,0). Classic always gives (r,0,0). Reproduced on both backends with `LAB/pages/redtex.html?first=red` and `?first=rgba`. Use explicit `texture(t).r` in node materials.
4. `material.toneMapped = false` is ignored by the node renderer, and a solid `scene.background` colour is tone-mapped; classic leaves both alone (§2.1, §2.4).
5. `PCFSoftShadowMap` does not exist in `WebGPURenderer` (warning, `PCFShadowMap` is used).
6. `readRenderTargetPixelsAsync` returns rows bottom-up on WGL2 and top-down on WGPU; a HalfFloat target comes back as raw `Uint16Array` (decode with `DataUtils.fromHalfFloat`).
7. The `colorNode` path clamps output at 0 (`NodeMaterial.js`: `.max( 0 )`): −2.25 written through `colorNode` read back as 0, through `fragmentNode` as −2.25.
8. Under a logarithmic depth buffer `PassNode.getViewZNode()` and `getLinearDepthNode()` return nonsense; convert with `logarithmicDepthToViewZ` or `projectionDepth`. About half of the TSL post-processing addons do not (§3.5).
9. Reversed depth without a float depth buffer is as bad as standard depth. `WebGPURenderer` picks float automatically for render targets and for the WebGPU canvas, but not for a WebGL canvas drawn directly (linear output without tone mapping); classic never does.
10. `reversedDepthBuffer: true` alone degrades to standard depth with only a console warning when `EXT_clip_control` is missing. Pass `logarithmicDepthBuffer: true` as well.
11. A depth test that draws the farther surface first hides precision failures, and SwiftShader hides 24-bit failures altogether (float32 storage). Check depth claims on lavapipe (`CHROMIUM_WEBGL_RENDERER=lavapipe-patched`) with nearer-first draw order.
12. Two-pass rendering through `RenderPipeline` needs `renderer.setClearColor(0x000000, 0)`; otherwise the near pass hides the far pass and an automated "no z-fighting" metric still passes.
13. Classic + `EffectComposer`: `antialias: true` on the renderer does not multisample the composer's target (the image is identical to the run without it); `pass()` in `WebGPURenderer` does follow the renderer's sample count.
14. Oversized textures: only classic resizes. `WebGPURenderer` logs a GL or validation error and samples black; the page otherwise completes.
15. `KTX2Loader.detectSupport()` with classic on Linux disables ASTC and ETC, so the same file transcodes to BC7 there and to ASTC/ETC2 under `WebGPURenderer`. KTX2 images are not flipped: flip the UVs instead.
16. `renderer.hasFeature()` on WGL2 only knows the names in its extension table; `'float32-filterable'` reads false although float filtering works.
17. On WGL2 a compute shader reading another storage buffer at an arbitrary index needs `.setPBO(true)`; without it the result is wrong and nothing is logged. `geometry.setIndirect()` is ignored without a message.
18. WebGPU in this sandbox needs the Vulkan ICD in the environment, not only flags. `--use-angle=swiftshader` and `--use-gl=…` are stripped by the sandbox wrapper; `--disable-vulkan-surface` and the long "all suggested flags" list break canvas presentation on full Chromium; under lavapipe the WebGPU canvas is missing from the screenshot although the page reports success.
19. `--enable-unsafe-webgpu` alone gives a device that renders offscreen and computes, but canvas presentation fails. A probe that only checks `requestAdapter()` or an offscreen readback reports false success.
20. `canvas.toDataURL()` after the frame has been presented is blank on WebGL without `preserveDrawingBuffer`; `WebGPURenderer` has no such option (pass an own `context` on WGL2). On WGPU a later `toDataURL()` still works but `drawImage(canvas)` returns blank.
21. `renderer.info.render` read after an `await` on WGPU shows 0 draw calls and 0 triangles; read it synchronously after `render()`.
22. 4× MSAA under SwiftShader costs 2.6× on WGPU (831 vs 323 ms) and 1.24× on the WebGL kinds. Keep `antialias: false` for sandbox runs on WGPU.
23. Classic post-processing passes and TSL nodes with the same parameter values are different implementations: bloom differed on 79 % of pixels. Do not use one as a reference image for the other.
24. A `clone()` of a render-target texture sampled as 0 in the lab (test 06 before the fix); set `repeat` / `offset` on the original texture.
25. The XR error text names a `VRButtonGPU` that is not shipped in r187; use `XRButton` / `VRButton` with `optionalFeatures: ['webgpu']` and `setupWebGLXRFallback`.
26. `GL Driver Message … GPU stall due to ReadPixels` console warnings come from the forced GPU finish in the lab pages and are harmless.
