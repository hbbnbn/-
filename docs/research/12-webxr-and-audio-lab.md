# 12. WebXR and procedural audio: hands-on lab

Lab date 2026-12-07. Everything marked [M] was run here and can be re-run with the scripts in §2.
Stack: three 0.187.0 (r187), iwer 2.9.2, Playwright headless Chromium 158.0.8127.88 (SwiftShader, no GPU), Node, numpy 2.5; espeak-ng 1.51, RHVoice 1.8.0, piper-tts 1.9.0.
Tags: [A] two or more independent sources, [B] one credible source (three.js source code counts as B), [C] measured from a drawing or photo, [D] own estimate, [M] measured in this lab.
Units: m, °, kg, s, N, Hz, dB. Levels in dBFS are relative to digital full scale and only make sense after a playback calibration (§6.5).

## 0. Summary

1. The classic `WebGLRenderer` runs WebXR under emulation with no changes: stereo, controllers, hands, haptics, frame-rate requests and foveation all work [M].
2. `WebGPURenderer` with the WebGL2 backend works in XR only with workarounds. It throws on the emulator's null framebuffer unless a test shim is used, and it ignores the default foveation on projection layers (r187 ordering bug). Its multiview path crashes on `OVR_multiview2` [M][B].
3. `WebGPURenderer` with the WebGPU backend cannot start a session unless the browser grants the `webgpu` session feature (`XRGPUBinding`). The emulator cannot provide it. `setupWebGLXRFallback` swaps to WebGL2 in 5 ms on a tiny scene, but the old renderer must be disposed [M].
4. Post-processing in XR: `RenderPipeline` + `pass()` resets the XR camera to near 0.1 m and far 2000 m and ignores a parent "dolly". Setting the XR camera's near and far every frame and moving through an offset reference space fixes both. `DirectRenderPipeline` is correct as is [M].
5. Reversed depth is wrong in XR. Logarithmic depth works, and so does an app-side projection fix [M].
6. iwer in headless Chromium gives side-by-side stereo screenshots plus scriptable head poses, controller poses, buttons, hand pinches and haptics. It says nothing about real frame timing, lens projection, compositor, foveation hardware or comfort (§4.4).
7. Grab-and-pull locomotion measured exact: moving the hand +0.30 m moves the rig −0.300 m, and the grabbed point drifts 0.000 m [M].
8. All eight sounds were built from built-in Web Audio nodes with no recordings, rendered offline at 48 kHz and checked numerically: tones at the designed frequencies, breathing 14.3 → 33.5 per minute, squelch tails 0.16–0.26 s, cabin T30 0.42 s, contact-gated thrusters +10–11 dB versus +0.3 dB [M].
9. Engine facts that matter: an AudioContext made before a gesture stays "suspended" [M]. In Chromium 158, per-frame ramps on panner positions cost 4.6–8× more than `.value` updates; three.js uses the ramps [M][B]. Stereo input into an HRTF panner breaks localisation [M]. Lowpass/highpass `Q` is in dB [M].
10. Russian speech: Piper `ru_RU-denis-medium` (dataset CC0, model 63 MB) sounds the most natural and synthesises 7 s of speech in under 1 s. It inherits espeak-ng stress errors, which are fixed with a combining acute accent. RHVoice classic voices are LGPL but vocoded. Browser `speechSynthesis` has 0 voices headless. Use captions as the primary channel, with procedural babble and squelch behind them. Pre-rendered Piper lines are optional (§7).

## 1. Recommendations

| # | Recommendation | Why (evidence) |
|---|---|---|
| R1 | For XR, render with the WebGL2 path: `new WebGPURenderer({ forceWebGL: true })`, or `setupWebGLXRFallback` with the old renderer disposed. Keep the WebGPU backend for desktop non-XR. | WebGPU XR needs the `webgpu` feature (XRManager.js:743–745) [B]; fallback swap measured 5 ms [M] |
| R2 | In XR use `DirectRenderPipeline` or no post. If a `RenderPipeline` is needed, set `renderer.xr.getCamera().near/far` from the user camera every frame. Move the player with `XRReferenceSpace.getOffsetReferenceSpace` or a floating-origin world shift, never a camera parent. | §3.3 [M] |
| R3 | In XR use logarithmic depth, or the projection-matrix fix in §3.4. Do not use `reversedDepthBuffer` in XR in r187. | Inverted occlusion measured in both renderers [M] |
| R4 | Call `renderer.xr.setFoveation(v)` in the `sessionstart` handler. WebGPURenderer r187 does not apply the default to the projection layer. | XRManager.js:1239 runs before `_glProjLayer` is set at :1267 [B]; default 0 vs classic 1 [M] |
| R5 | Leave multiview off with WebGPURenderer r187 until the call is fixed. | `framebufferTextureMultisampleMultiviewOVR` called on `OVR_multiview2` → TypeError (WebGLBackend.js:2318/2389) [M][B] |
| R6 | Frame budget: 13.9 ms at 72 Hz, 11.1 ms at 90 Hz; aim for 80 % of it. Request a rate with `session.updateTargetFrameRate()` only from `supportedFrameRates`. | 60 rejected, 72 accepted under emulation [M] |
| R7 | Locomotion on a spacewalk: grip-to-grab plus pull, release with clamped momentum, snap rotation about the grabbed rail, optional vignette. No stick-driven smooth motion by default. | §5; Meta comfort guidance [B]; exactness [M] |
| R8 | Audio start: create or resume the AudioContext in the same click handler as "Enter VR". | Suspended at load, running after a real click [M]; Chrome policy [A] |
| R9 | Use built-in nodes; looped noise buffers instead of noise worklets. Keep AudioWorklet for per-sample models only, with no allocation in `process()`. | Noise from 16 worklets 57× realtime vs 16 looped buffers 416× [M] |
| R10 | HRTF only for a few near sources (≤ 8–16). Feed panners mono. Update positions with `.value` per frame, not ramps: override three's `PositionalAudio`/`AudioListener` updates if many sources move. | Panner bench §6.6 [M] |
| R11 | Three listener modes: helmet in vacuum (suit + radio + body-conducted contact only), cabin (airborne + procedural IR, T ≈ 0.4 s), depressurisation (airborne gain 20·log10(P/P0)). | §6.3 [M][D] |
| R12 | Radio speech: captions first, then procedural babble, squelch tails and noise. Optional pre-rendered Piper `denis` lines go through the same runtime radio chain, with a stress/abbreviation lexicon. | §7 [M] |
| R13 | Keep the iwer + Playwright harness as a regression test. A test on a real tethered headset is still mandatory before claiming XR support. | §4.4 |

## 2. Lab files (reusable)

All paths are under `/tmp/claude-0/s/134213740655/scratchpad/lab/xr-audio/`. Start the server once: `node server.mjs 5331`, which serves the lab directory with `/three/` and `/iwer/` aliases.

| File | Purpose | Run |
|---|---|---|
| `server.mjs` | Static server; no-store caching; no COOP/COEP | `node server.mjs 5331` |
| `pages/xr.html` | Parameterised XR test page. `r=classic\|wgl2\|wgpu\|fallback`, `layers=1`, `patch=1` (null-framebuffer shim), `post=none\|direct\|pipeline\|bloom`, `depth=std\|rev\|log\|revfix`, `mv=1`, `rig=x,y,z`, `rigmode=parent\|refspace`, `nearfix=1`, `hands=1`, `pull=1`, `aa=1`, `fb=0.5`. Exposes `window.lab` (start, frames, head, controller, button, axes, pinch, pulse, setFoveation, setFrameRate, stats, end) | via `xr-test.cjs` |
| `xr-test.cjs` | Playwright driver: stages start → controllers → yaw 31° → buttons + haptics → pull → hands → frame rate + foveation → timing → end; screenshots `shots/xr-<variant>-<stage>.png`; JSON `out/xr-<variant>.json` | `node xr-test.cjs "r=wgl2&patch=1" "r=classic"` |
| `tools/shotprobe.py` | Classifies a side-by-side screenshot per eye: centre colour, coverage, red centroid, disparity | `python3 -I tools/shotprobe.py shot.png [swap]` |
| `audio/recipes.js` | All sound recipes and listener buses (ES module, any BaseAudioContext) | imported by `pages/audio.html` |
| `audio/worklets.js` | AudioWorklet pink-noise processor (benchmark) | — |
| `pages/audio.html` | Scenes, offline renders, benchmarks, autoplay and speech probes (`window.audioLab`) | via `audio-render.cjs` |
| `audio-render.cjs` | Renders every scene to `audio/out/*.wav` (16-bit, 48 kHz, stereo); `--probes` for the autoplay and panner tests | `node audio-render.cjs 5331` |
| `tools/analyze_audio.py` | numpy analysis: peak, RMS, crest, centroid, octave bands, spectral peaks, onsets, decay, breath rate, squelch segments, T20/T30, ITD/ILD | `python3 -I tools/analyze_audio.py <lab dir>` |
| `out/xr-*.json`, `out/batch1–4.txt` | XR results | — |
| `out/audio-results.json`, `out/audio-probes.json`, `out/audio-analysis.json` | Audio results | — |
| `tts/*.wav`, `tts/line.txt` | TTS sources (espeak-ng, RHVoice ×4, Piper denis ×2) | §7 |

Test scene in `xr.html`: a red 0.3 m quad at 1 m, a green 4 m quad at 5 m, a yellow quad 30.96° to the left, a magenta 2000 m quad at 5000 m (far-plane test), controller grips as orange (left) and cyan (right) boxes, background 0x000040. The `pipeline` post swaps R and B, so a correctly post-processed frame shows the red quad blue.

## 3. WebXR in three r187

### 3.1 Feature matrix (emulated Meta Quest 3, 800×400 canvas → two 400×400 eyes)

| Feature | WebGLRenderer (classic) | WebGPURenderer, WebGL2 backend | WebGPURenderer, WebGPU backend |
|---|---|---|---|
| `immersive-vr` start, stereo | Works; viewports [0,0,400,400] / [400,0,400,400] [M] | Throws "Invalid value used as weak map key" in `WebGLState.drawBuffers` on the emulator's null framebuffer; works with the shim (§3.4) or with layers [M] | `setSession` throws: *WebGPU XR sessions require the "webgpu" session feature* (XRManager.js:745) [M][B] |
| Disparity at 1 m (IPD 0.063 m, fovy 90°) | 12 px (theory 12.6) [M] | 12 px [M] | — |
| Head yaw 30.96° centres the yellow quad | Yes [M] | Yes [M] | — |
| Far plane 1e7 m | Visible [M] | Visible [M] | — |
| XRProjectionLayer (WebXR Layers) | Used when available [M] | Used; needs the polyfill shim under iwer (test-only) [M] | — |
| Default foveation | 1 applied [M] | 0: not applied, ordering bug [M][B] | — |
| `setFoveation(0.5)` after start | Layer `fixedFoveation` = 0.5 [M] | 0.5 on the projection layer [M] | — |
| Frame rate | Nominal 90; supported [72, 80, 90, 120]; 72 accepted plus `frameratechange`; 60 rejected [M] | Same [M] | — |
| Multiview | — | TypeError `framebufferTextureMultisampleMultiviewOVR is not a function` (122 errors in 330 ms) [M] | — |
| MSAA (`antialias`) | — | Works (`aa=1`) [M] | — |
| `framebufferScaleFactor` 0.5 | iwer ignores it (still 800×400) [M] | Same [M] | — |
| `RenderPipeline` + `pass()` | — | Post applied to both eyes; near/far reset to 0.1/2000; dolly ignored; layers + dolly → black/dark-red frame [M] | — |
| `DirectRenderPipeline` | — | Correct, including dolly [M] | — |
| Bloom in XR (tiny scene) | — | 26 ms per frame under SwiftShader [M] (CPU raster, not representative) | — |
| Reversed depth | Occlusion inverted [M] | Occlusion inverted [M] | — |
| Logarithmic depth | — | Correct [M] | — |
| Controllers | Profiles `meta-quest-touch-plus` …; `xr-standard`, 7 buttons, 4 axes; select/squeeze events; haptic pulse resolves [M] | Same [M] | — |
| Hands | 25 joints, `oculus-hand` profiles; pinch → select + three `pinchstart`/`pinchend`; no haptics in hand mode [M] | Same [M] | — |
| `setupWebGLXRFallback` | — | WebGPU → WebGL2 swap 5 ms; after `old.dispose()` 84 frames in 330 ms, 16.7 ms mean (host rAF). Without dispose the loop ran twice (147 frames, 8.4 ms) [M] | — |

Corrected combinations, measured with the R↔B swap visible in both eyes and the magenta far quad present [M]:
- `r=wgl2&layers=1&post=pipeline&nearfix=1&rigmode=refspace&rig=100,0,0` (screenshot `shots/xr-r_wgl2_layers_1_post_pipeline_nearfix_1_rigmode_refspace_rig_100_0_0-b-controllers.png`).
- `r=fallback&patch=1&post=pipeline&nearfix=1&rig=100,0,0&rigmode=refspace`.

### 3.2 Screenshots viewed (two eye views confirmed)

| Screenshot (`shots/`) | Shows |
|---|---|
| `xr-r_classic-b-controllers.png` | Two eye views; red quad centred; controllers with about 30 px disparity at 0.4 m |
| `xr-r_wgl2_layers_1-b-controllers.png` | Same image through XRProjectionLayer |
| `xr-r_wgl2_patch_1_depth_rev-b-controllers.png` | Reversed depth: the far green quad covers the near red one |
| `xr-r_wgl2_patch_1_post_pipeline-b-controllers.png` | Post in both eyes; magenta far quad missing (far 2000 m) |
| `xr-r_wgl2_layers_1_post_pipeline_rig_100_0_0-b-controllers.png` | Broken: left eye black, right eye uniform dark red |
| `xr-r_wgl2_layers_1_post_pipeline_nearfix_1_rigmode_refspace_rig_100_0_0-b-controllers.png` | Fixed: both eyes post-processed, far quad present |

### 3.3 Cause of the RenderPipeline problems [M][B]
`PassNode` calls `renderer.xr.updateCamera(cameraXR)` with the XR array camera. That camera keeps its own near/far (0.1/2000), so the user camera's 0.01/1e7 is lost. The parent transform is likewise not re-applied on the layers path. Rendering a pass with the user camera re-runs the XR camera update, so neither the user camera nor its parent can carry the locomotion offset.

### 3.4 Code that was run (minimal)

```js
// Test-only: emulator presents a null XR framebuffer; WebGLState keys a WeakMap by framebuffer.
const st = renderer.backend.state, wm = st.currentDrawbuffers, NULLKEY = {};
st.currentDrawbuffers = { get: k => wm.get(k ?? NULLKEY), set: (k, v) => wm.set(k ?? NULLKEY, v),
  has: k => wm.has(k ?? NULLKEY), delete: k => wm.delete(k ?? NULLKEY) };

// R2: keep near/far for RenderPipeline in XR (every frame, before pipeline.render()).
const cx = renderer.xr.getCamera(); cx.near = camera.near; cx.far = camera.far;

// R2: locomotion via reference space instead of a camera parent.
const base = renderer.xr.getReferenceSpace();
renderer.xr.setReferenceSpace(base.getOffsetReferenceSpace(new XRRigidTransform({ x: -rig.x, y: -rig.y, z: -rig.z })));

// R3: reversed depth in XR, app-side: remap clip z from [-w, w] to [w, 0].
const REV = new THREE.Matrix4().set(1,0,0,0, 0,1,0,0, 0,0,-0.5,0.5, 0,0,0,1);
renderer.xr.updateCamera(camera);
for (const c of renderer.xr.getCamera().cameras) { c.projectionMatrix.premultiply(REV);
  c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); c._reversedDepth = true; }
renderer.xr.cameraAutoUpdate = false;   // plus copying cameras[0] into the array camera, see pages/xr.html

// R1: fallback swap; as in examples/webgpu_xr_cubes.html, dispose the old renderer.
setupWebGLXRFallback(renderer, () => new WebGPURenderer({ forceWebGL: true }), async (r2, old) => {
  await r2.init(); old.domElement.replaceWith(r2.domElement); old.dispose(); renderer = r2; /* rebind controllers, rebuild pipeline */ });

// R4
renderer.xr.addEventListener('sessionstart', () => renderer.xr.setFoveation(0.5));
```

Pull locomotion (run, exact to 0.000 m): on `squeezestart` store the grip's local position; each frame `d = (grip − prevGrip)` rotated by the rig quaternion; `rig.position −= d`; `prevGrip = grip`.

## 4. Emulation with iwer in headless Chromium

### 4.1 Set-up that works [M]
- `new XRDevice(metaQuest3, { stereoEnabled: true, ipd: 0.063, fovy: Math.PI / 2 })`, then `installRuntime({ forceInstall: true, polyfillLayers })`. Do this **before** constructing the renderer, because three reads `XRWebGLBinding` at construction.
- `polyfillLayers: true` replaces `XRWebGLBinding`. A `defineProperty` shim in `xr.html` keeps the binding that has `createProjectionLayer`. Test-only.
- WebGPU variants need `--enable-unsafe-webgpu --use-angle=vulkan --enable-features=Vulkan`. They still cannot start XR (no `webgpu` feature).
- `session.enabledFeatures`: `local-floor`, `viewer`, `local`.

### 4.2 Driving it

| Input | iwer call (wrapped in `window.lab`) |
|---|---|
| Head pose | `xrDevice.position.set(x,y,z)`; `xrDevice.quaternion.set(...)` |
| Controller pose | `xrDevice.controllers.left/right.position/quaternion` |
| Buttons | `controller.updateButtonValue('trigger' \| 'squeeze' \| 'thumbstick' …, v)` → select/squeeze events |
| Stick | `controller.updateAxes('thumbstick', x, y)`; gamepad axes 0–1 read `null` (reported as such) |
| Hands | `xrDevice.primaryInputMode = 'hand'`; `hands[h].updatePinchValue(v)`; `poseId` |
| Haptics | `gamepad.hapticActuators[0].pulse(v, ms)` resolves; race it with a 2 s timeout |
| Frame rate | `session.updateTargetFrameRate(72)` |

Screenshot capture: Playwright `page.screenshot()` of the canvas gives the side-by-side composite. An in-loop `readPixels` misses the layers polyfill's composite, so classify the screenshots with `tools/shotprobe.py`.

### 4.3 Harness pitfalls met [M]
- A draw error inside the XR loop stops frame callbacks. Resolve waiters in `finally`, and guard each stage with a 30 s timeout.
- Cap per-frame error logging. One run produced 14 MB of JSON.
- Haptic `pulse()` promises can hang. Race them.
- A background static server dies at the default task limit. Give it an explicit lifetime.

### 4.4 What emulation does not prove

| Not covered | Consequence |
|---|---|
| Real per-eye projection (asymmetric frusta, lens distortion), real resolution | iwer uses symmetric projections and a canvas-sized framebuffer, and ignores `framebufferScaleFactor`. Fill-rate cost is unknown |
| Frame timing | Host `requestAnimationFrame` (16.7 ms), not 72–120 Hz; no compositor, reprojection, ASW or motion smoothing |
| Foveation, multiview, `OCULUS_multiview`, `XRGPUBinding` | Not real or absent; Quest Browser behaviour unknown |
| User activation for `requestSession` | Not enforced |
| Tracking loss, recentering, guardian, controller occlusion, IPD change, `visibilitychange` | Not exercised |
| Comfort, scale perception, readability of panels | Needs people in a headset |
| GPU cost | SwiftShader CPU raster; timings are not representative |

## 5. VR spacewalk design guidance

### 5.1 Interaction

| Item | Design | Tag |
|---|---|---|
| Grab | Grip button (`squeeze`), or a hand pinch/grasp, within 0.08–0.12 m of a handrail capsule; snap the hand model to the nearest rail point | [D] |
| Pull | While grabbed, the rig moves so the grabbed world point stays fixed (§3.4), giving 1:1 hand-over-hand motion | [M] exact |
| Two hands | The last grabbed hand leads; releasing it hands over to the other without a jump (re-store `prevGrip`) | [D] |
| Release | Inherit −(mean hand velocity over the last 0.1 s), clamped to 0.5 m/s; no damping in vacuum; the safety tether (фал) limits range | [D] |
| Haptics | 20–40 ms pulse at 0.3–0.5 on grab and release (controllers only; hand mode has none) | [M] API, [D] values |
| Rotation | Snap rotation 30° or 45° about the grabbed point; optional smooth rotation, opt-in | [B] Meta |
| Reference space | `local-floor` standing, `local` seated; a "re-centre" button; motion through an offset reference space or floating origin | [M] |

### 5.2 Comfort settings (offer all, default to the comfortable tier)

| Setting | Default | Source |
|---|---|---|
| Snap vs smooth rotation | Snap 30° | Meta: smooth turning opt-in [B] |
| Vignette during pull/drift | On above 0.3 m/s | Meta: vignettes reduce peripheral motion [B]; threshold [D] |
| Forced camera motion (cut-scenes, docking shake) | None; shake only the hand/station, never the head | [D] |
| Acceleration | Brief and rare; drift at constant speed | Meta [B] |
| Horizon | Earth is the anchor; never roll the view from code | [D] |
| Seated / standing | Both | [D] |

### 5.3 Rendering budget for 72–90 Hz on a desktop GPU with a tethered headset

| Lever | Setting | Tag |
|---|---|---|
| Budget | 13.9 ms at 72 Hz, 11.1 ms at 90 Hz; target 80 % of it to avoid reprojection | arithmetic, [D] target |
| Browser path | Chrome on Windows through OpenXR (SteamVR ≥ 1.16.8, Oculus runtime ≥ v19, the runtime needs `XR_EXT_win32_appcontainer_compatible`) | [B] immersiveweb.dev |
| Renderer | WebGL2 path (R1); no multiview in r187 (R5), so each eye is a separate pass and draw calls double | [M][D] |
| Resolution | `framebufferScaleFactor` 0.7–0.9 as the main knob; test on hardware (emulator ignores it) | [D] |
| Antialiasing | MSAA 4× on the projection layer; no TAA (smears under head motion) | [M] MSAA works, [D] |
| Post | None, or one cheap DirectRenderPipeline pass; bloom off in XR (26 ms per frame on SwiftShader even for a tiny scene) | [M][D] |
| Depth | Logarithmic, or the REV fix; floating origin | [M] |
| Shadows | One sun shadow map, tight frustum around the player, static parts baked | [D] |
| Earth and sky | Cache atmosphere and clouds to a low-resolution environment, updated every 0.2–1 s; no per-pixel raymarch per eye | [D] |
| Foveation | `setFoveation` after start (R4); desktop OpenXR runtimes may ignore it | [M] API, [D] |
| Audio | Under 1 ms of a core for the full mix (§6.6) | [M] |

## 6. Procedural audio

### 6.1 Method
Each scene is a function `(ctx, out)` in `audio/recipes.js`, rendered with `OfflineAudioContext(2, n, 48000)` in headless Chromium, written as 16-bit WAV to `audio/out/` and analysed by `tools/analyze_audio.py`. No scene clipped. The same functions run unchanged in a realtime `AudioContext`.

### 6.2 Recipes, parameters, measured results

| WAV (`audio/out/`) | Recipe (built-in nodes) | Key parameters [D unless noted] | Measured [M] |
|---|---|---|---|
| `a01-suit-fan` (12 s) | Shaft, BPF, 2×BPF and 3×BPF oscillators with a 0.3–0.5 Hz ±0.3 % wobble and brown-noise AM; pink flow noise (HP 120, LP 6 kHz, +4 dB peak at BPF); spin-up 2.5 s with amplitude ∝ (N/N0)^2.5 (fan law, sound power ∝ N^5); helmet bus | 9000 rpm (150 Hz), 7 blades → BPF 1050 Hz; tones −8 dB re bed; level −20 | Peaks 149.4, 1051.8, 2094.7/2103.5, 3143.6/3158.2 Hz; RMS −29.3 dBFS, peak −17.7; centroid 1245 Hz; 91 % of energy 300–3000 Hz |
| `a02-breathing` (30 s) | Two looped pink-noise chains: inhale HP 400 → BP 1800 Hz Q 0.9 → +4 dB at 3.2 kHz; exhale HP 150 → BP 900 Hz Q 0.8 → LP 3 kHz; `setValueCurveAtTime` with sin^1.5 shapes per breath | Rate 14 + 18·e per min (e = exertion 0–1); inhale 0.38 + 0.06e of the period, exhale 0.5; depth inhale 0.35 + 0.65e, exhale 0.5 + 0.7e; ±8 % jitter | Rate 14.3 per min (0–9 s, e = 0) and 33.5 per min (20–30 s, e = 1); inhale/exhale spectral ratio +3.1 / −11.7 dB; 9.0 dB louder at full exertion |
| `a03-cabin-fans` (15 s) | Four fans (as a01) with pans −0.6…0.5; pink duct bed with a +14 dB low shelf at 160 Hz; cabin IR | 2840 and 2875 rpm × 7 blades (BPF 331.3 and 335.4 Hz → 4.1 Hz beat), 3410 rpm × 5, 6100 rpm × 9 | Peaks 331.1, 662.1, 670.9 Hz (plus low-frequency lines at 41–67 Hz); octave bands re 1 kHz: +6.5, +1.5, +11.6, +4.7, 0, −3.4, −5.3, −6.7 dB (63…8000 Hz). NC-50 shape re 1 kHz: +20, +13, +7, +3, 0, −2, −3, −4 [B]: tangent at 250 Hz (fan tones), below the curve at LF, within 3 dB above 1 kHz |
| `a04-relays-switches` (8 s) | 4 ms noise tick → resonator banks: relay 1250/3150/5600/8200 Hz (Q 12–25), toggle 820/2400/4700 Hz, key 1600/3900 Hz; relay pull-in plus contact bounces at +1.1 and +2.6 ms, release click −5 dB; cabin IR | ±1.5 dB and ±15 % playback-rate jitter per event | 12 of 12 onsets at the scheduled times (±1 ms); decay to −40 dB 90–105 ms including room; centroid 6.3 kHz |
| `a05-thrusters-structure` (12 s) | Brown noise → LP 140 Hz (pulse) or 220 Hz (burn) with 4 ms attack; burns drop to 0.55 after 0.15 s; hull ring modes 163/287/441/688/1130 Hz (Q 40–80); structure path LP 1.2 kHz, HP 22 Hz | Pulses 0.06–0.2 s, one 2.5 s burn; the real thrusters are 32 × ≈14 kgf (≈137 N), dossier 01 [A] | 8 of 8 events detected; decay to −40 dB 0.30–0.42 s (pulses), 2.85 s (burn); centroid 115 Hz; 95 % of energy below 252 Hz; ring line 164 Hz |
| `a06-docking-structure` (16 s, compressed) | Contact impact, bounce, two latch snaps at +0.31/+0.36 s; damper groan (brown noise BP 240 Hz, 0.4 Hz swing, 1.5 s decay); retraction drive (sawtooth 92 Hz → BP 2f and 7.3f, 2.3 Hz load wobble, 0.4 s ramps); rings meet; hook drive 118 Hz; hooks home | Real step durations: retraction ≈3–6 min [D], hooks 3–5 min, latches retract 2–3 min (dossier 11 [B]): loop the drive beds for the real times | 9 events detected (contact, latches, groan swings, motor starts, rings meet, hooks home); peaks 90.8, 117.2, 184.6, 237.3, 650.4, 1110 Hz; centroid 259 Hz |
| `a07-radio-squelch` (14 s) | White hiss + babble or voice → HP 300 ×2, LP 3000 ×2 → tanh clipper (k = 3) → HP 300, LP 3400; squelch: −3 dB burst at key-up (50 ms), hiss −24 dB under the carrier, tail burst −2 dB for 0.15–0.25 s at key-down; optional Quindar tones 2525/2475 Hz × 0.25 s (NASA practice [A]) | Babble: sawtooth F0 125 Hz with 1.1→0.85 declination per phrase; formants hop between Russian vowel targets (а 700/1200, о 500/900, у 300/700, и 280/2250, э 500/1800, ы 300/1500 Hz); syllables 0.16–0.26 s | Three transmissions; segments end 0.16/0.24/0.26 s after key-down (designed 0.15/0.23/0.24 + 6 ms ramp); tone peaks 2475.6 and 2525.4 Hz; 89 % of energy 300–3000 Hz |
| `a08-caution-tones` (10 s) | Sine + 3rd harmonic (−12 dB), 5 ms ramps; intermittent 0.25 s on / 0.25 s off (red table ТСЭ 3 style), continuous (yellow ТСЭ 4 style) | 1000 Hz intermittent, 800 Hz continuous: pitches are estimates inside 0.5–2 kHz [B Clark]; real ТСЭ pitches unknown (dossier 10 gives only intermittent vs continuous) | 8 bursts of 0.255 s every 0.5 s, then 3.0 s continuous; peaks 999.0 and 799.8 Hz |
| `a09-helmet-vacuum` (20 s) | Suit fan + breathing through the helmet bus; radio direct; structure sounds only through the body-conducted bus (HP 30, LP 700 ×2, −6 dB), gated by contact intervals [1.5–6.5], [9–12.5], [15–19.5] s; glove-on-rail taps | Thrusters at 4.0, 7.5, 11.0, 17.0 s | Low-band level in the thruster window minus before: +10.4, **+0.3** (no contact), +11.5, +11.3 dB |
| `a10-cabin-mix` (20 s) | Fans + relays + thrusters + radio speaker + caution tone, all through the cabin bus | — | RMS −25.6 dBFS; octave bands 63…8000 Hz: −37.9, −42.2, −32.6, −36.4, −30.7, −44.4, −43.1, −51.8 dBFS |
| `a11-depress-airborne` (20 s) | Cabin airborne bus × pressure curve P/P0 = e^(−(t−2)/τ), τ = 3 s, 2–18 s; vent-valve hiss (BP 4 kHz) | Model §6.3 | Median level drops 5.8, 14.5, 23.3, 31.9, 40.5 dB at 5, 8, 11, 14, 17 s relative to 3 s; predicted 5.8, 14.5, 23.2, 31.8, 40.5 |
| `a12-depress-suit-mix` (20 s) | a11 + suit fan + breathing (not attenuated) | — | Mix level settles at −32.5 dBFS from 8 s on: the suit takes over |
| `ir-cabin` (1 s) | Three-band exponential late field (split 300 Hz / 3 kHz, decay ×1.25 / ×1 / ×0.6 of RT), 2 ms pre-delay, radial flutter taps every d/c = 8.45 ms (−4 dB re late field, ×0.72 per bounce), lowest transverse mode 69.3 Hz, unit energy; `ConvolverNode.normalize = false`, wet −8…−12 dB | RT60 0.4 s, d = 2.9 m [D, Sabine §6.4] | T30: 0.51 (125 Hz), 0.48, 0.49, 0.44, 0.43, 0.39 s (4 kHz); broadband T20 0.40, T30 0.42 s |

### 6.3 Listener situations

| Situation | What reaches the ear | Implementation | Evidence |
|---|---|---|---|
| Helmet in vacuum (EVA) | Suit fan, airflow, own breathing, radio headset; structure sounds **only while a glove or boot touches structure**, low-passed; nothing airborne from outside | Helmet bus (peaking +4 dB at 540 Hz Q 2, +2.5 dB at 1.4 kHz Q 3, high shelf −4 dB at 5 kHz); body-conducted bus; contact gate with 20 ms ramps | Gate measured +0.3 dB without contact vs +10–11 dB with contact [M]; helmet colouration [D]: first mode of a 0.15–0.20 m radius helmet in O2 at 326.5 m/s is 540–720 Hz |
| Inside the suit, generally | 40 kPa O2 (dossier 03 [A]): ρc = 171 vs 413 Pa·s/m for air → a surface vibrating at the same velocity radiates 7.6 dB less | Lower the airborne suit sounds by about 8 dB relative to the cabin case | Computed [D, physics] |
| Cabin (station, Soyuz) | Airborne sound in a small cluttered metal cylinder, plus structure-borne thumps (thrusters, docking) re-radiated by panels | Cabin bus: dry + IR (§6.2) | T30 0.42 s [M], from RT60 0.4 s [D] |
| Depressurisation (airlock or transfer compartment) | Airborne path fades as 20·log10(P/P0); vent hiss fades with it; suit sounds stay | `depress()` automation on the airborne bus gain | −40.5 dB at P/P0 = 0.0095 [M] |
| Radio | Same in both situations (headset); in the cabin also through the speaker and room | `radio()` direct (helmet) or via cabin bus | §6.2 [M] |

### 6.4 Acoustic facts used

| Fact | Value | Tag, source |
|---|---|---|
| Russian noise specification for spacecraft | 60 dBA awake, 50 dBA asleep | [B] Clark 2010 |
| US ISS specification | NC-50 awake, NC-40 asleep, 85 dBA hazard limit | [A] Clark 2010; Limardo & Allen 2011 |
| ISS modules measured | Node 1 / FGB 56–60 dBA; Service Module 69 dBA; treadmill 77 dBA | [B] Clark 2010 |
| Mir, work periods | 70.9–76.5 dBA (expeditions 26 and 27) | [B] Clark 2010 |
| Alarms | At least 20 dBA above ambient; energy at 0.5–2 kHz | [B] Clark 2010 |
| Salyut 6 crews | Post-flight threshold shifts at 4–6 kHz | [B] Clark 2010 |
| Apollo suits worn in the LM | "levels inside were high"; suit-loop fan a main source | [B] NASA 2017 |
| NC-50 curve (63…8000 Hz) | 71, 64, 58, 54, 51, 49, 48, 47 dB | [B] Engineering ToolBox |
| Salyut-7 | Ø 2.0 / 2.9 / 4.15 m, pressurised ≈90 m³ | [A] dossier 01 |
| Lowest transverse mode 1.841·c/(π·d) | 100.6 Hz (Ø2.0), 69.3 Hz (Ø2.9), 48.5 Hz (Ø4.15) | [D] physics |
| Radial flutter period d/c | 5.8, 8.5, 12.1 ms | [D] |
| Schroeder frequency, V = 90 m³, T = 0.4 s | 133 Hz (modal below, statistical above) | [D] |
| Sabine RT60, V = 90 m³, S ≈ 250 m² (shell ≈160 m² plus equipment) | 0.58 / 0.39 / 0.29 s for mean α 0.10 / 0.15 / 0.20 | [D] |
| Speed of sound, 20 °C | 343.2 m/s air; 326.5 m/s O2 | [D] physics |
| Fan law | −15.1 dB at half speed | [D] physics |
| ITD at 90°, Woodworth, head radius 0.0875 m | 655 µs | [D] |

### 6.5 Level plan (playback calibration)
Calibrate once so that the cabin bed (`a03` / `a10`, about −26 dBFS RMS) plays at 60 dBA at the ear. That is the Russian awake specification [B]; Mir measured 71–77 dBA [B], so a "noisy day" preset at +8 dB is defensible. Relative to the bed [D]: caution tones +20 dB (the specification; cap it by the user's master volume and the «ОТКЛ ЗВУКА» key), radio voice +6…+10 dB, relays +0…+6 dB peak, thruster thumps +6…+12 dB peak through structure. The helmet bed (fan + breathing) sits at the same 60 dBA-equivalent: the suit is loud inside [B, Apollo account].

### 6.6 Web Audio engine facts (Chromium 158, offline)

| Topic | Result | Tag |
|---|---|---|
| Autoplay | AudioContext created at load: `suspended`, still `suspended` after 300 ms; after a real click `navigator.userActivation.hasBeenActive` = true and `resume()` → `running` | [M]; Chrome policy since Chrome 71 [A] |
| Test pitfall | Playwright `page.evaluate` runs with a user gesture: a context created there starts `running` and `hasBeenActive` = true | [M] |
| Realtime context sample rate (headless) | 44100 Hz, `baseLatency` 0.01 s; do not assume 48 kHz | [M] |
| Render cost, full scenes | 12× (cabin mix) to 559× (tones) faster than realtime on 4 shared cores; the heaviest mix needs ≈8 % of one core | [M] |
| AudioWorklet vs buffers | 16 pink-noise worklets, 30 s: 526 ms (57× realtime); 16 looped pink buffers: 72 ms (416×); `addModule` 5.6 ms | [M] |
| Panner cost, 32 sources, 20 s | HRTF static 834 ms (24×), HRTF `.value` updated every 0.1 s 1321–1410 ms (14–15×), HRTF ramp per 0.1 s 6083 ms (3.3×), HRTF pre-scheduled automation 5616–5625 ms (3.6×, a-rate = k-rate); equalpower: 406, 623–658, 4959, 4631–4639 ms | [M] |
| three.js | `AudioListener` and `PositionalAudio` update with `linearRampToValueAtTime(…, currentTime + frameDelta)` every frame (AudioListener.js:191–205, PositionalAudio.js:229–240), i.e. the slow path; `PositionalAudio` defaults to HRTF (line 59). In XR, `updateUserCamera` calls `camera.updateMatrixWorld(true)`, so a listener attached to the camera follows the head (XRManager.js:1501–1516, WebXRManager.js:721–736) | [B] source |
| HRTF cues (pink noise, 1 m) | ITD 521 / 771 / 500 µs at 45° / 90° / 135°; ILD at 90° by octave 500…8000 Hz: 5.2, 6.4, 7.1, 16.9, 24.7 dB; symmetric to ±20 µs; 0 at 0° and 180° (front/back from spectrum only) | [M] |
| HRTF latency | Impulse onset at 288 samples (6.0 ms at 48 kHz) at 0°; equalpower 0 samples | [M] |
| Stereo into a panner | Breaks HRTF: each ear is fed from its own input channel (ITD undefined, L/R correlation ≈0). Equalpower at 90° gives −222 dB in the far channel. Downmix first: `GainNode` with `channelCount = 1`, `channelCountMode = 'explicit'` | [M] |
| BiquadFilter Q | For lowpass/highpass Q is in dB: Q = −3.01 gives −3.01 dB at fc and 0 dB maximum (Butterworth); Q = 0.707 gives +0.71 dB at fc and +1.74 dB at 758 Hz; default Q = 1 gives +1.96 dB at 777 Hz (fc 1 kHz) | [M] |
| `setValueCurveAtTime` | Throws if any other event falls inside its span; schedule breath curves back to back without overlap | [M] |
| Noise loops | Remove the end-to-start step with a linear ramp, or brown/pink loops click every loop period | [D], applied |

## 7. Russian radio speech

### 7.1 What was producible here

| Engine | Install / size | Licence | Russian quality (objective) | Time for the test line |
|---|---|---|---|---|
| espeak-ng 1.51 (apt `universe`) | 0.36 MB + `espeak-ng-data` 4.5 MB download; ≈13 MB installed (data 11.5 MB) | GPL-3.0+ | Formant synthesis; F0 median 107.6 Hz, p10–p90 range 4.5 semitones (monotone); 6.2 vowels per active second | 0.013 s |
| RHVoice 1.8.0 (apt `multiverse`), `rhvoice-russian` | 108.7 MB download / 203 MB installed for 14 Russian voices; 10–21 MB each | Engine LGPL-2.1+; voices Aleksandr, Anna, Elena, Irina under `data/*` LGPL-2.1+; Aleksandr-hq CC-BY-SA-4.0; Arina, Artemiy, Mikhail, Pavel, Tatiana, Victoria, Vitaliy, Yuriy CC-BY-NC-ND-4.0 (Debian copyright file) | Vocoded (HTS) timbre; aleksandr F0 139.5 Hz, range 15.0 semitones (may include tracker octave errors); 4.6 vowels/s | 0.18–0.28 s |
| Piper (`pip install piper-tts` → 1.9.0 = piper1-gpl) + onnxruntime 1.32.0 | onnxruntime 73 MB; voice `ru_RU-denis-medium.onnx` 63,221,984 bytes, 22.05 kHz, requires Piper ≥ 1.5 | Engine GPL-3.0-or-later (embeds espeak-ng); onnxruntime MIT. Voice model cards: **denis** dataset CC0 (fine-tuned from a CC0 nl_BE base), **dmitri** dataset CC0 (fine-tuned from hifi_tts_92), **irina** dataset licence "Unknown" (RHVoice data), **ruslan** CC BY-NC-SA 4.0 | Neural (VITS); F0 141 Hz, range 9.0 semitones; 5.5 vowels/s | 0.94 s for 7.1 s of audio including model load (4 shared cores) |
| Browser `speechSynthesis` (headless Chromium 158, Linux) | — | — | API present, `getVoices()` returns 0 voices; `speak()` after a click → `error: synthesis-failed` | — |
| npm (metadata only, not run) | `espeak-ng` 1.0.2 WASM 18.7 MB; `mespeak` 2.0.2; `@mintplex-labs/piper-tts-web` 1.0.5 0.5 MB (downloads voice and runtime at run time); `piper-wasm` 0.1.4 235 MB; `sherpa-onnx` 2.0.3 15.9 MB | GPL-3.0-or-later; GPL; MIT; MIT; Apache-2.0 (a bundled espeak-ng still carries GPL) | — | — |

Test line, from dossier 11's 1985 radio phrases, with the «Союз Т-13» call-sign «Памир» [B ru-wiki]:
«Заря, я Памир. Кресты совмещены, рассогласование в допуске. Гашу скорость, ждём касания.»
Files: `tts/espeak-ru.wav`, `tts/rhv-{aleksandr,aleksandr-hq,anna,irina}.wav`, `tts/piper-denis.wav`, `tts/piper-denis-fixes.wav`; radio versions `audio/out/radio-*.wav`. The radio versions keep 86–99 % of their energy in 300–3000 Hz, peak −6.4…−10.5 dBFS.

### 7.2 Stress and abbreviations (phonemes printed by the engines) [M]

| Input | espeak-ng 1.51 | Piper 1.9.0 phonemizer | Correct | Fix that worked |
|---|---|---|---|---|
| крюки | krʲukʲˈɪ (крюкИ) | same | крЮки | `крю́ки` (U+0301 after the vowel) → krʲˈukʲɪ in both; or Piper `[[krʲˈukʲɪ]]` |
| ждем (without ё) | ʒdʲˈem | same | ждём | Always write ё |
| ДПО | dpˈo (one syllable) | tpˈo | дэ-пэ-о | Spell out: «дэ-пэ-о» |
| ТСЭ | tsˈɛ | tsˈɛ | тэ-эс-э | Spell out |
| Орлан | ˈorɭʌn in «Орлан-ДМ» (wrong) | ʌrɭˈɑn (right) | орлАн | Use Piper's phonemizer, or U+0301 |
| Заря, Памир, совмещены, рассогласование, допуске, касания, мехзахват, стыковка, поручень, шлюзовая, вентилятор, Джанибеков, Савиных, ЦУП, БСС, рысканье, наддув | correct | correct (sampled) | — | — |

### 7.3 Judgement
- I could not listen. This judgement rests on the measurements above and the known character of each synthesis method.
- espeak-ng is intelligible but plainly robotic and monotone (4.5 semitones). Not acceptable for a historical voice even through radio filtering.
- RHVoice classic voices are LGPL and fast, with lively intonation, but their vocoder buzz survives 300–3000 Hz band-limiting. Acceptable for prompts, weak for drama.
- Piper denis is the best candidate. Its natural timbre and moderate F0 range are close to read speech. Licence chain: CC0 dataset and CC0 base; the engine is GPL, so pre-render lines offline and do not ship the engine.
- Every engine needs a lexicon pass: ё, U+0301 stresses, and spelled-out abbreviations. A native speaker must listen to every line.
- Radio degradation (band-limit, clipping, hiss, squelch) hides timbre but not stress errors or prosody.
- **Recommendation**:
  1. Captions in Cyrillic are the primary channel.
  2. Under them, play `babble()` in the speaker's rhythm, with the key-up burst, squelch tail and hiss. This is fully procedural and needs no assets.
  3. Optionally replace the babble with pre-rendered Piper denis lines, normalised through the lexicon, stored as small files and processed by the same runtime `radio()` chain.
  4. Avoid browser `speechSynthesis`: no voices headless, and platform-dependent voices elsewhere.

## 8. Sources and notes

| Id | Source | Used for | Notes |
|---|---|---|---|
| S1 | three.js r187 source (`node_modules/three` 0.187.0): `renderers/common/XRManager.js`, `renderers/webgl-fallback/WebGLBackend.js`, `renderers/webxr/WebXRManager.js`, `audio/AudioListener.js`, `audio/PositionalAudio.js`; `examples/jsm/webxr/WebGLXRFallback.js`; `examples/webgpu_xr_cubes.html` | §3, §6.6 | Line numbers as cited; read directly |
| S2 | iwer 2.9.2 (npm, Meta, MIT) | §4 | Behaviour measured, not documented claims |
| S3 | J. B. Clark, "Acoustic Issues in Human Spaceflight", NASA JSC, NTRS 20100031889 (`refs/xr-audio/ntrs-20100031889.pdf`) | §6.4 | Russian spec 60/50 dBA; ISS levels; alarms 20 dBA, 0.5–2 kHz; Mir 70.9–76.5 dBA |
| S4 | J. G. Limardo, C. S. Allen, "Analysis of Noise Exposure Measurements Acquired Onboard the ISS", NTRS 20110013006 | §6.4 | NC-50 module requirement; dosimetry ranges |
| S5 | NASA, "Internal Acoustics of the ISS and other Spacecraft", Australian Acoustical Society conference, Perth, 22 Nov 2017, NTRS 20170011521 | §6.4 | Apollo suit-loop fan; LM glycol pump −12 dBA |
| S6 | developer.chrome.com/blog/autoplay; developer.chrome.com/blog/web-audio-autoplay | §6.6 | Web Audio autoplay policy since Chrome 71; resume in a gesture |
| S7 | engineeringtoolbox.com/nc-noise-criterion-d_725.html | §6.4 | NC-50 table |
| S8 | en.wikipedia.org/wiki/Quindar_tones; nasa.gov ALSJ `quindar.html` | §6.2 | 2525 / 2475 Hz, 250 ms; NASA practice, not Soviet |
| S9 | immersiveweb.dev/chrome-support.html | §5.3 | Chrome WebXR via OpenXR on Windows; runtime versions |
| S10 | developers.meta.com/horizon/design/locomotion-comfort-usability/ and …/locomotion-best-practices/ | §5 | Snap turn, vignette, brief acceleration, comfort tiers |
| S11 | huggingface.co/rhasspy/piper-voices `ru/ru_RU/{denis,dmitri,irina,ruslan}/medium/MODEL_CARD` (copies in `refs/xr-audio/`); pip metadata piper-tts 1.9.0 | §7 | Model cards changed over time ("requires Piper 1.5"); re-check before shipping |
| S12 | Ubuntu 24.04 packages espeak-ng 1.51, rhvoice 1.8.0, `/usr/share/doc/rhvoice-russian/copyright` | §7 | Per-voice licences |
| S13 | npm registry metadata (`npm view`) | §7 | Not installed or run |
| S14 | ru.ruwiki.ru «Союз Т-13» | §7 | Call-sign «Памир» |
| D | Project dossiers 01 (dimensions, volume, thrusters), 03 (Orlan 40 kPa O2), 10 (ТСЭ tone kinds, «ОТКЛ ЗВУКА»), 11 (ССВП step durations, «Заря», 1985 radio phrases) | §6–7 | Read-only |

Blocked hosts: none. huggingface.co, archive.ubuntu.com, registry.npmjs.org and PyPI all answered.

## 9. Reference images
None were needed for this lab. All images produced here are lab screenshots in `shots/` (own work). Visual references for the Orlan suit and the ССВП mechanism are listed in dossiers 03 and 11.

## 10. Open questions
1. Salyut-7 and Soyuz T cabin noise: measured levels and spectra (only Mir and ISS data found).
2. Orlan-DM ventilation fan: rpm, blade count, flow, and noise level in the helmet. 9000 rpm × 7 blades is an estimate.
3. ТСЭ alarm tone pitch and cadence (dossier 10 gives only intermittent vs continuous).
4. The 1985 air-to-ground voice channel (VHF «Заря»): modulation, bandwidth, squelch and roger tones. Quindar tones are NASA practice.
5. What crews actually heard of ДПО/ДО firings and of ССВП drives inside the station (pitch, loudness): cosmonaut accounts.
6. On real tethered hardware in Chrome on Windows/OpenXR: supported frame rates, whether `fixedFoveation` and `framebufferScaleFactor` take effect, and the true per-eye resolution.
7. Status of the `webgpu` XR session feature and `XRGPUBinding` in shipping browsers; Quest Browser `OCULUS_multiview` with WebGPURenderer.
8. A native-speaker listening test of Piper denis, RHVoice aleksandr-hq and RHVoice aleksandr on the radio chain: intelligibility, stress, period plausibility.
9. Licence of the Piper irina dataset ("Unknown"); upstream confirmation of the RHVoice classic voices' LGPL status.
10. Which HRTF set Chromium uses (not checked); a personal or alternative HRTF via ConvolverNode is not tested.

## 11. Not verified here
- Anything that needs a headset: frame pacing, reprojection, comfort, readability, real foveation and multiview.
- WebXR with the WebGPU backend: the emulator cannot grant `webgpu`.
- Perceived sound quality. Nothing was listened to; all audio claims are numeric.
- Realtime audio behaviour (glitches under load, output latency): only offline rendering was measured.
- `speechSynthesis` voices on Windows, macOS and Android.
- GPU costs (SwiftShader only).
- The cabin IR's realism against a measured Salyut or Mir impulse response (none found).
