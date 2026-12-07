# 07 · three.js r187: materials, lighting, shadows, post-processing (verified by running)

three@0.187.0, `WebGPURenderer` from `three/webgpu` with `forceWebGL: true` (the WebGL2 backend, "WGL2") unless a row says WebGPU. Headless Chromium with SwiftShader (CPU rasteriser, `MAX_TEXTURE_SIZE` 8192); the WebGPU backend ran through the same software stack. **All milliseconds are SwiftShader times: use them as ratios, not budgets.** JS-side times (`jsMs`) are real CPU costs of this machine.

Evidence tags: **[R]** ran here, numbers from the lab output; **[R-img]** checked on the screenshot; **[S]** read in the r187 source, not run. Lab (session scratch, may be wiped; every snippet below is copied from it): `LAB = /tmp/claude-0/s/134213740655/scratchpad/lab/shading`, pages in `LAB/pages`, outputs in `LAB/out2`, screenshots in `LAB/shots`. Run one page: `node tools/run.cjs "t04_csm?size=2048&rev=1" --w 1600 --h 720 --shot x.png` with `node tools/server.mjs 5321` serving `LAB`.

## Summary (ten lines)

1. Every `MeshPhysicalNodeMaterial` feature tried (clearcoat with its own normal, sheen, iridescence, anisotropy, transmission, dispersion, attenuation, specular colour and intensity, IOR, EON diffuse roughness, retroreflectivity, HDR emissive) renders on WGL2 and matches classic `MeshPhysicalMaterial` within 0.19/255 mean. Every property has a `…Node` slot that takes TSL [R].
2. For procedural shading use the MaterialX noises (`mx_*`), plus `hash( instanceIndex )`, a data texture indexed by `batchIndirectIndex`, or `attribute()` for per-part variation. `bumpMap()` silently does nothing with a non-texture height, so relief must come from 4-tap finite differences of a 3D height function. On `InstancedMesh`, `positionLocal` already includes the instance matrix; to lock a pattern to the part, use `positionGeometry` [R].
3. Baking: one MRT draw over the mesh's UV layout writes three mipmapped RGBA8 textures (sRGB albedo, ORM, tangent normal) and reproduces the procedural foil within 0.3–0.7/255 mean. The clip-space Y must be flipped (`y = 1 − 2v`) on both backends. 2048×1024×3 takes 32 MB with mips [R].
4. Shadows: there is no `PCFSoftShadowMap` any more (it falls back to PCF). Built-in PCF and VSM work. Custom `filterNode`s (Vogel PCF, PCSS) work, but their depth comparisons must be flipped under `reversedDepthBuffer`, or everything ends up in shadow. `CSMShadowNode` works with standard, reversed and logarithmic depth. The `SunLight` add-on goes black under reversed depth, and `TileShadowNode` loses all shadows under logarithmic depth [R-img]. A shadow map costs 8 B/texel, so 8192² is 512 MB.
5. Cut-outs only punch holes in shadows through `colorNode` or `map` alpha with `alphaTest`, through `maskNode`, or through `maskShadowNode`. The shadow pass ignores `opacityNode` and `alphaTestNode` (`alphaTestNode` works only with `shadowMap.transmitted = true`) [R].
6. Earth light: an analytic spherical-cap `environmentNode` (closed-form form factor, error 9e-5) matches a PMREM of the same scene within 1.5/255 at almost no cost. A CubeCamera plus PMREM costs about 0.7 s per update at 256² here. SH9 and `HemisphereLight` lose all Earth reflections (Δ 36–46/255 on glossy parts). Uniforms inside `scene.environmentNode` need `.setGroup( renderGroup )`; `scene.backgroundNode` uniforms are always live [R].
7. Post: `RenderPipeline` (the old name `PostProcessing` still works, with a warning) plus `pass()` and `mrt()`. The chain pre-pass (normal + velocity) → GTAO at half resolution and SSS contact shadows injected with `builtinAOContext` / `builtinShadowContext` → TRAA → bloom runs on WGL2 and WebGPU. It is pixel-identical under reversed and logarithmic depth, except DOF, which needs `logarithmicDepthToViewZ`. What fails: `chromaticAberration` with its default centre (throws), TAAU (heavy ghosting), and any bloom input above 65504 (the whole frame goes black) [R].
8. Units: `DirectionalLight.intensity` is in lux (π lux gives 0.97 on white Lambert), emissive is in nits, and exposure = 1/(1.2·2^EV100). Physical sunlight that is not pre-exposed overflows the HalfFloat buffers (NaN pixels), so pre-expose as the app already does. RGBA16F and R11F_G11F_B10F render; RGB9_E5 does not; Display-P3 output never reaches the canvas [R].
9. Draw cost for 5,000 parts: as separate meshes, 32.7 ms of JS per frame (61 ms with shadows). `InstancedMesh` takes 1.3 ms, `BatchedMesh` 0.9–3.8 ms, a merged mesh 0.9 ms. Each distinct physical node shader costs about 100–200 ms to build, and `compileAsync` roughly halves the stall [R].
10. **Alarming:** setting `light.visible`, toggling `castShadow`, adding or removing a light, or setting `scene.environmentNode` rebuilds every material. That is 1.0–1.5 s per toggle with 12 materials, and it happens on every toggle (no caching). `engine.ts` sets `sun.visible = sunE > 0`, so every orbital sunrise and sunset triggers it. Setting `intensity = 0` instead costs nothing (37 ms frame) [R].

## Recommendation

**Keep `WebGPURenderer` + node materials + `RenderPipeline`. Change the following in the app (this dossier does not edit `src/`):**

| File | Change | Evidence |
|---|---|---|
| `src/render/engine.ts` | Do not toggle `sun.visible` (line 214). Keep the light visible and drive `intensity` only, and do the same for every light. Create all lights once at start-up and never add or remove them at runtime. | §8.3: 1.0–1.5 s rebuild per visibility toggle; intensity 0 costs nothing |
| `src/render/engine.ts` | Replace the single ±18 m sun map with `CSMShadowNode`: 4 cascades of 2048², custom splits [1.2, 4, 12, 30] m (128 MB, 1.1 mm texels near the camera), or 3 practical cascades (96 MB). After a camera switch set `csm.camera = cam; csm.updateFrustums()`. Do not use the `SunLight` add-on or `TileShadowNode`. Keep bias −0.0002; raise `normalBias` toward 0.02 for grazing sun, or set `material.shadowSide = BackSide` on closed hulls. | §4.2, §4.4, §4.5 |
| `src/render/engine.ts` | Replace `earthLight` (a DirectionalLight) + `ambient` with an analytic Earth-cap `scene.environmentNode` built from `renderGroup` uniforms: direction to the Earth's centre, α = asin(R/(R+h)), radiance L = albedo·E_sun·max(0, cos SZA)/π. The directional approximation gives 0 at β = 90°; the cap gives 33 % of nadir there and 11 % at 120°. Set it once at start-up and update only the uniforms. | §5 |
| `src/render/post.ts` | Target chain: pre-pass (`packNormalToRGB( normalView )` + `velocity`, UnsignedByte) → `ao()` at half resolution + `sss()` through `builtinAOContext` / `builtinShadowContext` → `traa()` → `bloom()`. Keep the `LUMINANCE_LIMIT` clamp: bloom internals are HalfFloat, and anything above 65504 blacks out the frame. DOF only with `logarithmicDepthToViewZ` when `renderer.logarithmicDepthBuffer`. `chromaticAberration` always needs an explicit centre. | §6 |
| `src/materials/library.ts` | For procedural relief, build a finite-difference normal from a 3D height (`normalFromHeight3D`, §Snippets); never `bumpMap( node )`. Instanced or batched parts use `positionGeometry`. Bake the heavy recipes (the foil costs 6× a plain physical material) into texture sets at load. Make cut-outs (lattices, mesh) with `colorNode` alpha + `alphaTest`, or with `maskShadowNode`. | §2, §3, §4.6 |
| `src/space/skyPlaceholder.ts` | Fine as `backgroundNode`: plain uniforms stay live. If its node is ever reused in `environmentNode`, every uniform needs `.setGroup( renderGroup )`. | §5.3 |
| `src/render/quality.ts` | `ultra` shadowMapSize 8192 means 512 MB of shadow map plus a pass about 3.4× as expensive as 4096. Use cascades instead (see above). | §4.2 |
| tone mapping (`engine.ts:106`) | ACES is acceptable. Data for an art decision: ACES pushes saturated orange (gold foil) toward yellow; AgX keeps dark detail best (29/255 at 1/64 input) but desaturates; Neutral keeps hue but crushes darks (5/255). | §7.1 |

## 1. Physical materials on WGL2 [R]

`LAB/pages/t01_chart.js`, `t01_cross.js`, `t01_nodes.js`. Each cell is a sphere rendered with the feature on and off. Δ is the mean/max absolute 8-bit difference between the two images. "classic vs node" compares `MeshPhysicalMaterial` with `MeshPhysicalNodeMaterial` given the same parameters.

| Feature (property; node slot) | Δ on vs off | classic vs node | Note |
|---|---|---|---|
| `clearcoat` 1, `clearcoatRoughness` 0.03; `clearcoatNode`, `clearcoatRoughnessNode` | 15.5 / 191 | 0.009 / 1 | coat over paint and solar cells |
| `clearcoatNormalNode` (orange-peel coat) | 6.1 / 173 | 0.009 / 1 | coat normal separate from the base |
| `normalNode` bumps under a smooth coat | 10.4 / 163 | 0.007 / 1 | |
| `sheen` 1, `sheenRoughness` 0.4; `sheenNode` (vec3), `sheenRoughnessNode` | 37.4 / 168 | 0.010 / 1 | blankets, fabric |
| `iridescence` 1, thickness 400 nm; `iridescenceNode`, `iridescenceThicknessNode` | 17.7 / 80 | 0.006 / 1 | thin-film optics |
| `anisotropy` 0.9 at 0° / 90°; `anisotropyNode` (vec2) | 30.5 / 164, 35.9 / 134 | 0.049 / 1 | brushed metal |
| `transmission` 1, `ior` 1.5, `thickness` 1; `transmissionNode`, `thicknessNode` | 104.7 / 241 | 0.167 / 14 | windows |
| + `dispersion` 8; `dispersionNode` | 20.4 / 194 | 0.186 / 20 | |
| rough transmission 0.4 + `attenuationColor` / `attenuationDistance` | 100.8 / 169 | 0.006 / 1 | tinted glass |
| `specularColor`; `specularColorNode` | 22.0 / 219 | 0.006 / 1 | |
| `specularIntensity` 0; `specularIntensityNode` | 15.9 / 160 | 0.008 / 1 | |
| `ior` 2.4 vs 1.5; `iorNode` | 44.1 / 117 | 0.008 / 1 | |
| `diffuseRoughness` 1 (EON); `diffuseRoughnessNode` | 3.3 / 46 | 0.015 / 1 | subtle |
| `retroreflectivity` 1; `retroreflectivityNode` | 4.2 / 29 | 0.015 / 1 | subtle |
| `emissive` ×4 (HDR); `emissiveNode` | 143.3 / 246 | 0.007 / 1 | |
| also responding to nodes (`t01_nodes`) | `colorNode`, `roughnessNode`, `metalnessNode`, `opacityNode` (transparent), `alphaTestNode`, `aoNode`, `positionNode` (vertex displacement) | | |

First frame of the 18-material chart: 1.40–1.78 s (node, two runs) vs 1.59 s (classic). Warm frame: 166–173 ms (node) vs 231 ms (classic) [R].

## 2. TSL procedural shading [R]

### 2.1 Noise cost (`t02_noise.js`, 512² quad, warm ms; plain `uv()` quad = 1.5 ms)

| Function (from `three/tsl` unless noted) | first ms | warm ms | × baseline |
|---|---|---|---|
| `hash( uint )`, `rand( vec2 )`, `interleavedGradientNoise( screenCoordinate )`, `checker()` | 32–36 | 1.6–2.3 | 1.1–1.5 |
| `mx_noise_float( vec2 / vec3 )` | 61 / 71 | 2.5 / 3.3 | 1.7 / 2.2 |
| `mx_noise_vec3( vec3 )` | 202 | 4.6 | 3.1 |
| `mx_fractal_noise_float` 2D / 3D, 5 octaves | 61 / 85 | 5.6 / 16.0 | 3.7 / 10.7 |
| `mx_fractal_noise_vec3`, 5 octaves | 172 | 21.5 | 14.3 |
| `mx_cell_noise_float` / `_vec3` | 36 / 42 | 1.7 / 2.1 | 1.1 / 1.4 |
| `mx_worley_noise_float` 2D (style 0, 1) / 3D | 50–55 / 74 | 4.7–5.4 / 17.5 | 3.1–3.6 / 11.7 |
| `mx_worley_noise_vec2` (F1, F2); F2−F1 cell borders | 49 / 73 | 7.1 / 11.1 | 4.7 / 7.4 |
| `mx_unifiednoise2d` type 3 (fractal) | 154 | 12.5 | 8.3 |
| `triNoise3D` | 36 | 4.5 | 3.0 |
| `voronoi2d` / `voronoi3d` (`three/addons/tsl/math/voronoiNoise.js`) | 37 / 65 | 9.6 / 25.9 | 6.4 / 17.3 |
| `snoise( vec3 )` simplex (add-on) | 42 | 5.0 | 3.3 |
| `curlNoise( vec3 )` (`three/addons/tsl/math/curlNoise.js`) | 209 | 34.2 | 22.8 (visible discontinuity seams [R-img]) |
| ridged fBm, 1 − abs(`mx_fractal_noise_float`) | 89 | 11.3 | 7.5 |

### 2.2 Relief from a procedural height (`t02_bump.js`, luma std-dev; a flat sphere is 36.56)

| Method | std | Verdict |
|---|---|---|
| `bumpMap( heightFn( positionLocal ), 1 )` | 36.56 | **No relief.** [S] `BumpMapNode` re-evaluates the input under a modified `getUV` context, so only a texture node moves; a procedural node yields three identical samples, i.e. zero slope |
| `dFdx`/`dFdy` of the height (1 tap) | 37.68 | works, but 2×2-pixel blocks |
| object-space finite differences, 4 taps (`localNormalFromHeight3D`) | 37.83 | **smooth, resolution independent: use this** |
| `normalMap( mx_heighttonormal( h, scale, uv() ) )` | 46.86 | works; needs UVs, 1 tap |
| `bumpMap( texture( heightTex ) )` | 40.89 | works (texture only) |
| `triplanarTexture( texture( tex ), null, null, float( 1.2 ) )` | 50.12 | works without UVs |
| `parallaxUV( uv, h·0.08 )`; a 24-step parallax-occlusion loop in TSL (`Loop`, explicit gradients) | 51.61 / 51.31 | both work |

### 2.3 Per-instance variation and custom attributes (`t02_instances.js`, WGL2 and WebGPU)

| Need | Working TSL |
|---|---|
| InstancedMesh random per part | `hash( instanceIndex )`, `hash( instanceIndex.add( 1000 ) )`; `instanceIndex` reaches the fragment stage as a flat varying |
| InstancedMesh per-part colour | `im.setColorAt()`; `instanceColor` is applied automatically |
| InstancedMesh custom per-part float | `instancedBufferAttribute( new THREE.InstancedBufferAttribute( wear, 1 ) )` → `metalnessNode` |
| BatchedMesh per-instance data (no custom instanced attributes) | `const id = varying( int( batchIndirectIndex ), 'v_batchId' )`, then `textureLoad( dataTex, ivec2( id.mod( 8 ), id.div( 8 ) ) )`; `bm.setColorAt()` also works |
| per-vertex custom attribute | `attribute( 'aDirt', 'float' )` (interpolated), `vertexColor()` |
| pattern locked to the part (instanced) | `positionGeometry` (raw attribute) |
| pattern continuous across parts (mesh space) | `positionLocal`: on InstancedMesh this is **after** the instance matrix, so the pattern swims across instances |
| world space | `positionWorld` |

### 2.4 Non-trivial procedural materials (`LAB/pages/materials.js`, 512² tile, warm ms)

| Material | first-compile ms | warm ms | Content |
|---|---|---|---|
| plain `MeshPhysicalNodeMaterial` | 78 | 12.9 | reference |
| `solarPanelMaterial` | 169 | 31.7 | cells, busbars and gaps with `fwidth()`-antialiased lines (`aaLines`), per-cell tint, clearcoat |
| `foilMaterial` (gold MLI) | 2,848 | 77.1 | 3 non-harmonic \|Perlin\| fold layers + fBm pillows + micro-wrinkles, creases rougher and darker, relief from `localNormalFromHeight3D` (4 evaluations of the height per pixel) |

## 3. Baking procedural TSL to textures [R]

`LAB/pages/bake.js`, `t03_bake.js`, `t03_checks.js`. The set is three RGBA8 attachments `albedo` (sRGB) / `orm` (R clearcoat, G roughness, B metalness, A iridescence) / `normal` (tangent space), written with one draw: `fragmentNode = mrt( bakeSet )`. UV domain: `QuadMesh`. Mesh domain: `vertexNode` = UV → clip space.

| Size (×3 targets) | Memory with mips | Panel bake, warm / first | Foil bake, warm / first | Baked vs procedural, mean / max |
|---|---|---|---|---|
| 1024×512 | 8 MB | 14 ms / 1.37 s | 203 ms / 3.08 s | panel 3.9 / 55, foil 0.64 / 81 |
| 2048×1024 | 32 MB | 53 ms / 1.26 s | 604 ms / 3.56 s | 2.7 / 59, 0.69 / 82 |
| 4096×2048 | 128 MB | 225 ms / 1.49 s | 2,176 ms / 4.90 s | 2.3 / 60, 0.70 / 83 |

| Check | Result |
|---|---|
| UV → clip Y | `flipV = true` (`y = −2v + 1`) is correct on **both** backends: Δ 0.31 (WGL2) and 0.59 (WebGPU) with flip; 12.85 / 12.73 without (islands upside down) |
| mipmaps on MRT targets | `generateMipmaps: true` + `LinearMipmapLinearFilter` work on all 3 attachments; with `rtt( node, 512, 512, { generateMipmaps: true, autoUpdate: false } )` std-dev drops from 37.6 (level 0) to 1.4 (level 6) |
| 8-bit precision in [0, 0.02] | RGBA8 linear: 6 distinct levels; RGBA8 sRGB-encoded: 40; HalfFloat: 256. Store albedo as `SRGBColorSpace` (SRGB8_ALPHA8) |
| read-back for caching | `readRenderTargetPixelsAsync` of 512² RGBA8: 6 ms |
| runtime frame (SwiftShader) | panel: baked 23–33 ms vs procedural 17 ms (anisotropic texture filtering is expensive on a CPU rasteriser); foil: baked 56–63 ms vs 69–73 ms; at 6× zoom 28 vs 59 ms. On GPUs the ALU-heavy foil should gain more; not measured |
| pitfalls | The clear colour (0x8080ff, the flat normal) is written to **all** attachments outside the UV islands. Without a dilation pass, lower mips blend island edges with it (expected; not quantified). Tangent-space normals need `geometry.computeTangents()`. MRT outputs are matched by `rt.textures[ i ].name` |

## 4. Directional-light shadows [R]

Rig: `LAB/pages/shadowrig.js`, a 4.1 m hull section with a panel 1.5 m above it, a 12 mm antenna rod, a 24 mm handrail and a lattice plate, at station scale (metres). Pages: `t04_shadows.js`, `t04_bias.js`, `t04_alpha.js`, `t04_csm.js`.

### 4.1 Types

| `renderer.shadowMap.type` | Status | Cost |
|---|---|---|
| `BasicShadowMap` | works | cheapest |
| `PCFShadowMap` (built-in filter, `shadow.radius` 0.5–8) | works; radius barely changes cost | 4096²: shadow pass 25–33 ms |
| `PCFSoftShadowMap` | **removed**: console says `PCFSoftShadowMap has been removed. Using PCFShadowMap instead.` | — |
| `VSMShadowMap` (`radius`, `blurSamples`) | works | 2048²: 156–477 ms (blur passes), 64 MB (16 B/texel) |
| custom `shadow.filterNode = Fn( ( { depthTexture, shadowCoord, shadow }, builder ) => … )` | works. Vogel-disk PCF with 16/32 taps; PCSS (blocker search + variable radius) at the true solar diameter of 0.53° | +1 ms (Vogel) / +9 ms (PCSS) in the main pass vs built-in 13 ms |

### 4.2 Map size (PCF, radius 1; 8 B/texel = depth + RGBA8 colour attachment)

| mapSize | 512 | 1024 | 2048 | 4096 | 8192 | 16384 |
|---|---|---|---|---|---|---|
| memory | 2 MB | 8 MB | 32 MB | 128 MB | **512 MB** | incomplete framebuffer (> `MAX_TEXTURE_SIZE` 8192 here) |
| shadow pass ms | 5.3 | 4.9 | 10.4 | 40.8 | 139.7 | — |

### 4.3 Bias (2048² over 12 m, texel 5.86 mm, depth range 39 m; lit-plate luma std-dev, lower = less acne)

| Setting | sun 10° | sun 45° |
|---|---|---|
| bias 0, normalBias 0 | 9.53 (acne) | 13.98 |
| bias −0.0001 / −0.0005 / −0.002 | 8.77 / 5.27 / **0.18** | 7.47 / **0.47** / 0.47 |
| normalBias 0.006 / 0.02 | 2.55 / **0.18** | 1.40 / 0.47 |
| bias −0.0001 + normalBias 0.006 | 1.97 | 0.47 |
| `material.shadowSide = BackSide`, no bias | **0.18** | **0.47** |

Under reversed depth the built-in bias keeps its meaning [S]: `ShadowNode` applies `coordZ.sub( bias )` instead of `add`. The app's bias −0.0002 / normalBias 0.01 lies between the clean and the acne cells at grazing sun.

### 4.4 Cascades and add-ons (`t04_csm.js`, 2048² per cascade or tile)

| Mode | Import | Texel near → far (mm) | Memory | Warm ms |
|---|---|---|---|---|
| single 4096² over ±6 m | — | 2.93 | 128 MB | 52 |
| `CSMShadowNode`, 3 cascades, `mode: 'practical'` (splits 5.2 / 11.8 / 30 m) | `three/addons/csm/CSMShadowNode.js` | 4.9 / 11.1 / 28.2 | 96 MB | 25–36 |
| `CSMShadowNode`, 4 cascades, `mode: 'custom'`, splits 1.2 / 4 / 12 / 30 m | same | **1.13** / 3.8 / 11.3 / 28.2 | 128 MB | 49–56 |
| `SunLight` (2 cascades in one atlas) | `three/addons/lights/SunLight.js` + `SunLight.registerNode( SunLightNode )` | 8.6 / 30.3 | 64 MB | 11–15 |
| `TileShadowNode` 2×2 | `three/addons/tsl/shadows/TileShadowNode.js` | 2.93 | 64 MB | 35–48 |

`CSMShadowNode` keeps the camera from its first build. After switching cameras, set `csm.camera = camera; csm.updateFrustums()`. `shadow.camera.far` must cover `lightMargin` plus the cascade depth.

### 4.5 Depth-mode compatibility (`t04_shadows.js` / `t04_csm.js` with `rev=1`, `log=1`)

| Shadow path | standard | reversed | logarithmic |
|---|---|---|---|
| built-in PCF, single map (VSM not re-run under these modes) | ok | ok (identical) | ok (identical) |
| `CSMShadowNode` (3 and 4 cascades) | ok | ok (identical) | ok (identical) |
| `TileShadowNode` | ok | ok | **broken: no cast shadows at all** [R-img] |
| `SunLight` add-on | ok | **broken: whole frame in shadow** (luma 224 → 4) [R-img] | ok |
| custom `filterNode` written for standard depth | ok | **broken: lit rod 224 → 10**, 67 % of pixels changed | ok |
| the same filter, comparisons flipped when `builder.renderer.reversedDepthBuffer` (snippet below) | ok | ok (vs standard: 0.34 % of pixels changed, mean 0.4) | ok |

[S] Under `reversedDepthBuffer` the shadow camera is reversed too (`shadow.camera._reversedDepth`, compare `GreaterEqualCompare`). The app asks for both depth options, so it gets reversed depth where `EXT_clip_control` exists and **logarithmic** depth elsewhere (`WebGLBackend` sets `reversedDepthBuffer = false` and keeps log). Both paths must therefore work.

### 4.6 Alpha-tested and coloured shadows (`t04_alpha.js`, lattice plate; luma inside its shadow, solid = 122, holes ≈ 175–190)

| Cut-out method | Plate | Shadow |
|---|---|---|
| `colorNode` alpha + `alphaTest` property | holes | **holes** (189.7) |
| `map` with alpha + `alphaTest` | holes | **holes** (183.4) |
| `maskNode` | holes | **holes** (183.7) |
| `maskShadowNode` (shadow only) | solid | **holes** (175.8) |
| `opacityNode` (transparent) | holes | **solid** (107.7): ignored by the shadow pass |
| `alphaTestNode` | holes | **solid** (113.6); holes (186.3) only with `renderer.shadowMap.transmitted = true` |
| `castShadowNode` | solid | no effect (122.3); with `transmitted = true` a coloured or partial shadow (182.4, min 136) |
| VSM | — | same pattern |

### 4.7 Contact shadows

`sss( depth, camera, light )` (`three/addons/tsl/display/SSSNode.js`), injected per light through `scenePass.contextNode = builtinShadowContext( sssTex.sample( screenUV ).r, sun )`. It works on both backends and under all depth modes. Warm 117 ms vs 52 ms direct. Parameters `maxDistance` (m), `thickness`, `useTemporalFiltering`. A blurred version needs `boxBlur( sssPass.getTextureNode().sample( screenUV ), … )`: without `.sample( screenUV )` it samples with the **mesh** UV inside the scene pass (artefact reproduced with `?meshuv=1`).

## 5. Image-based light from a changing scene [R]

`LAB/pages/t05_ibl.js`, `earthlight.js`, `t05_uniforms.js`. Test: a dome scene with an Earth cap of α = 71.43° (350 km), uniform radiance, no sun in the "env only" row. Δ = mean difference vs the PMREM reference for five probe objects (matte → mirror).

### 5.1 Quality

| Method | API | Δ matte … mirror | Verdict |
|---|---|---|---|
| PMREM of the scene | `pmrem.fromScene( scene )` → `scene.environment = rt.texture` | 0 (reference) | exact, slow |
| CubeCamera + automatic PMREM | `new THREE.CubeRenderTarget( 256, { type: HalfFloatType } )`, `new THREE.CubeCamera( 0.1, 100, rt )`, `scene.environment = rt.texture`, `cubeCamera.update( renderer, scene )` | 0, 0, 0, 0, 0 | same as fromScene; the renderer re-PMREMs whenever the cube changes |
| analytic cap, `scene.environmentNode = earth.envNode` | `LAB/pages/earthlight.js` | 0.3, 0.26, 1.51, 1.33, 0.29 | **matches PMREM**, no textures |
| SH9 `LightProbe` (analytic `updateSH`, or `LightProbeGenerator.fromCubeRenderTarget`) | `three/addons/lights/LightProbeGenerator.js` (async with WebGPURenderer) | 1.05, 1.87, **35.9, 46.0**, 12.0 | diffuse only: no Earth reflections |
| `HemisphereLight` | core | **15.3**, 13.2, 35.9, 46.0, 11.8 | wrong diffuse falloff, no reflections |

Cap form factor (closed form vs 400² quadrature, max error 9e-5): 0.8985 facing the Earth (= sin²α), 0.784 at 30°, 0.551 at 60°, **0.301 at 90°**, 0.102 at 120°, 0.006 at 150°, 0 from 161° on.

### 5.2 Cost (SwiftShader)

| Step | ms |
|---|---|
| `cubeCamera.update`, 128² / 256² / 512² | 4.2 / 6.4 / 17 |
| `pmrem.fromCubemap` 128→256 / 256→256 / 512→512 | 689 / 723 / 2,522 |
| `pmrem.fromScene` 256 / 512 (HalfFloat target) | 680 / 2,444 |
| CubeCamera 16–64² + `LightProbeGenerator.fromCubeRenderTarget` (read-back bound) | ≈ 100 |
| analytic SH9 update in JS | 0.0005 |
| frame: static env / cube + PMREM every frame / analytic env | 12.2 / 708 / 7.3 |

PMREM is one monolithic call (all mips), so updating every N frames still produces one long frame every N frames. A changing Earth (phase, clouds) is better served by the analytic node with an occasional low-resolution PMREM of the station only (not tested).

### 5.3 Uniform refresh inside environment and background nodes (values 0.2 → 0.5 → 0.9; frozen reads 124,124,124; live reads 124,188,243; same on WGL2 and WebGPU)

| Case | Live? |
|---|---|
| `scene.environmentNode` with plain `uniform()`, node-free material (`MeshStandardNodeMaterial( { color } )`), static mesh | **frozen** |
| … same, camera moving | **frozen** |
| … same, mesh moving 1 mm/frame | live |
| … material has any node (e.g. `colorNode`) | live |
| `uniform().setGroup( renderGroup )` or `.setGroup( frameGroup )` | **live** |
| `uniform().onRenderUpdate( fn )` without a group | frozen |
| rendered through `RenderPipeline` `pass()` | frozen |
| `material.envNode` with a plain uniform | live |
| `scene.backgroundNode` with a plain uniform (incl. a `Fn( normalWorldGeometry )` sky like `skyPlaceholder.ts`, inside `pass()`, `onRenderUpdate`) | live |
| one node shared by background and environment | background live, **environment frozen** |

[S] `NodeMaterialObserver` decides whether to refresh object-group uniforms from material, geometry and object changes; `scene.environmentNode` is not part of that check.

## 6. Post-processing [R]

### 6.1 Names in r187

`THREE.RenderPipeline` (`three/webgpu`; `PostProcessing` still works and logs "has been renamed"). `pipeline.outputNode`, `pipeline.outputColorTransform` (false when the chain calls `renderOutput()` itself), `pipeline.render()`. From `three/tsl`: `pass( scene, camera, { samples } )`, `.setMRT( mrt( {…} ) )`, `.getTextureNode( 'output' / 'depth' / name )`, `.getTexture( name ).type`, `.getViewZNode()`, `.contextNode`, `renderOutput()`, `output`, `velocity`, `normalView`, `emissive`, `metalness`, `roughness`, `packNormalToRGB`, `unpackRGBToNormal`, `sample()`, `screenUV`, `builtinAOContext()`, `builtinShadowContext()`, `convertToTexture()`, `logarithmicDepthToViewZ()`, `reference()`, `texture3D()`.

### 6.2 Chains (960×540, 12 frames with a moving rod; WGL2 warm ms / MB; all also ran on the WebGPU backend with the same image difference)

| Chain | Warm ms | MB | Status |
|---|---|---|---|
| direct `renderer.render` | 52 | 38 | reference |
| `pass()` | 47 | 44 | identical to direct (max Δ 2) |
| `pass( …, { samples: 4 } )` MSAA | 57 | 44 | ok |
| `bloom( color, s, r, t )` | 74 | 48 | ok |
| `ao()` (GTAO) full res + `denoise()` | 174 | 53 | ok |
| **recommended**: pre-pass → `ao` ½ res temporal + `sss` → `traa` → `bloom` | **193** | **66** | ok |
| GTAO + `traa` + bloom | 149 | 66 | ok, slight trail on the moving rod [R-img] |
| GTAO + `smaa` + bloom | 379 | 80 | ok (SMAA = 3 passes) |
| GTAO + `fxaa` + bloom | 151 | 62 | ok |
| `ssr( color, depth, normal, { metalnessNode, roughnessNode } )` (MRT normal + metalrough) | 267 | 61 | ok |
| `dof( color, viewZ, focus, focalLength, bokehScale )` | 333 | 61 | ok; **log depth needs `logarithmicDepthToViewZ`** |
| `motionBlur( color, velocity )` | 165 | 48 | ok |
| `lensflare( bloomPass, { threshold, ghost… } )` | 198 | 68 | ok |
| `lut3D( renderOutput(), texture3D( lut ), 16, 1 )` + `chromaticAberration( …, centre )` + `film( …, intensity )` | 68 | 50 | ok |
| `chromaticAberration( node, strength )` with default centre | — | — | **fails**: `TypeError: Cannot read properties of null (reading 'add')`, black frame (both backends) |
| `sss()` contact shadows | 117 | 63 | ok |
| `ssgi( color, depth, normal, camera )` | 301 | 70 | ok |
| `traa( scenePass, depth, velocity, camera )` | 91 | 62 | ok |
| `traa` + `sharpen( …, 0.4 )` | 109 | 68 | ok |
| `taau( output, depth, velocity, camera )` half res + `sharpen` | 85 | 58 | **unusable: heavy ghosting** of the moving rod [R-img] |
| `fsr1( renderOutput( scenePass ), 0.2 )` half res | 60 | 54 | ok (soft) |
| `ssaaPass( scene, camera )` | 246 | 50 | ok |
| `outline( scene, camera, { selectedObjects } )` | 76 | 56 | ok |
| `afterImage( pass, 0.9 )` | 51 | 52 | ok |
| `oitPass( scene, camera )` (order-independent transparency) | 50 | 49 | ok |
| selective bloom from `mrt( { output, emissive } )` | 85 | 52 | ok; also with MSAA |
| everything: AO + SSS + TRAA + bloom + lens flare + LUT + CA + film | 308 | 92 | ok |

These chains were re-run under reversed and logarithmic depth: GTAO, GTAO + TRAA + bloom, SSR, DOF, SSS, TRAA, motion blur, SSGI, TAAU, recommended. Every chain gave the same image difference as with standard depth, **except DOF via `getViewZNode()` under logarithmic depth**: Δ mean 7.5 vs the correct 6.0, focus wrong. [S] The depth-based nodes read depth through `projectionDepth()`. This agrees with dossier 06 (`getViewZNode()` returns garbage under log depth). It narrows 06's "0 % wrong pixels with shadows" to the built-in shadow paths (§4.5).

### 6.3 `examples/jsm/tsl/display/*` in r187

| File: TSL name | One line | Run here |
|---|---|---|
| AfterImageNode: `afterImage` | frame-feedback trails | yes |
| AnaglyphPassNode: `anaglyphPass` | red/cyan stereo pass | no |
| BilateralBlurNode: `bilateralBlur` | edge-preserving blur | no |
| BleachBypass: `bleach` | bleach-bypass grade | yes |
| BloomNode: `bloom` | mip-chain bloom; internal targets HalfFloat | yes |
| CRT: `barrelUV`, `barrelMask`, `colorBleeding`, `scanlines`, `vignette` | CRT and vignette helpers | `vignette` yes |
| ChromaticAberrationNode: `chromaticAberration` | radial RGB split; pass a centre | yes |
| DenoiseNode: `denoise` | spatial denoiser for AO/GI | yes |
| DepthOfFieldNode: `dof` | bokeh DOF from view Z | yes |
| DotScreenNode: `dotScreen` | halftone | no |
| FSR1Node: `fsr1` | AMD FSR 1 upscale + RCAS | yes |
| FXAANode: `fxaa` | FXAA (apply after `renderOutput`) | yes |
| FilmNode: `film` | grain and scanlines | yes |
| GTAONode: `ao` | ground-truth AO (`resolutionScale`, `useTemporalFiltering`) | yes |
| GaussianBlurNode: `gaussianBlur`, `premultipliedGaussianBlur` | separable Gaussian blur | yes |
| GodraysNode: `godrays` | screen-space light shafts | no |
| ImportanceSampledEnvironment | importance-sampled environment light | no |
| LensflareNode: `lensflare` | ghosts and halo from a bright pass | yes |
| Lut3DNode: `lut3D` | 3D LUT grade | yes |
| MotionBlur: `motionBlur` | velocity-buffer motion blur | yes |
| OITPassNode: `oitPass` | weighted order-independent transparency | yes |
| OutlineNode: `outline` | selection outline | yes |
| ParallaxBarrierPassNode: `parallaxBarrierPass` | parallax-barrier stereo | no |
| PixelationPassNode: `pixelationPass` | pixel-art pass | no |
| RGBShiftNode: `rgbShift` | constant RGB offset | yes |
| RecurrentDenoiseNode: `recurrentDenoise` | temporal denoiser | no |
| RetroPassNode: `retroPass` | retro-console look | no |
| SMAANode: `smaa` | SMAA 1x | yes |
| SSAAPassNode: `ssaaPass` | supersampling by jittered re-renders | yes |
| SSAONode: `ssao` | classic SSAO | yes |
| SSGINode: `ssgi` | screen-space GI | yes |
| SSRNode: `ssr` | screen-space reflections | yes |
| SSSNode: `sss` | screen-space contact shadows per light | yes |
| Sepia: `sepia`; Shape: `circle` | grade / mask helpers | no |
| SharpenNode: `sharpen` | RCAS sharpening | yes |
| SobelOperatorNode: `sobel` | edge detection | no |
| StereoPassNode: `stereoPass`, StereoCompositePassNode | stereo rendering | no |
| TAAUNode: `taau` | temporal upscaler | yes (ghosts) |
| TRAANode: `traa` | temporal reprojection AA | yes |
| TemporalReprojectNode: `temporalReproject` | generic temporal accumulation | no |
| TransitionNode: `transition` | scene cross-fade | no |
| `boxBlur`, `depthAwareBlend`, `depthAwareBlur`, `hashBlur`, `lensDirt`, `radialBlur` | small blur and lens helpers | `boxBlur` yes |

Elsewhere: `three/addons/tsl/shadows/TileShadowNode.js`; `three/addons/tsl/lighting/ClusteredLightsNode.js`, `DynamicLightsNode.js`, `LightProbeGridNode.js` (not run); `three/addons/tsl/math/curlNoise.js`, `voronoiNoise.js`, `Bayer.js`.

## 7. Tone mapping, exposure, colour, HDR targets [R]

`LAB/pages/t07_tone.js`.

### 7.1 Operators (8-bit output for linear grey input; orange (1, 0.45, 0.05) × k)

| Operator | grey 1/64 | 0.125 | 0.5 | 1 | 4 | 16 | orange ×1 | orange ×4 |
|---|---|---|---|---|---|---|---|---|
| `NoToneMapping` / `LinearToneMapping` | 34 | 99 | 188 | 255 | 255 | 255 | 255,179,63 | 255,255,124 |
| `ReinhardToneMapping` | 33 | 94 | 156 | 188 | 231 | 248 | 188,151,62 | 231,210,113 |
| `CineonToneMapping` | 13 | 109 | 188 | 216 | 244 | 252 | 216,182,58 | 244,231,137 |
| `ACESFilmicToneMapping` (app) | 15 | 101 | 197 | 226 | 250 | 255 | 232,193,92 | 253,241,195 |
| `AgXToneMapping` | **29** | 111 | 174 | 202 | 239 | 254 | 207,169,113 | 244,221,181 |
| `NeutralToneMapping` | **5** | 82 | 181 | 240 | 253 | 255 | 240,166,45 | 253,204,156 |

### 7.2 Physical units

| Quantity | Measured (Float target read back) |
|---|---|
| `DirectionalLight` intensity π on white Lambert (`roughness` 1) | 0.9706, i.e. lux → L = albedo·E/π, minus about 3 % taken by the F0 = 0.04 specular layer |
| albedo 0.5 / 45° incidence | 0.4907 / 0.6875 |
| 128,000 lux on albedo 0.8 | 31,726 (Lambert 32,595) |
| `emissive` (1, 0.5, 0.25), `emissiveIntensity` 300 | 300, 150, 75: emissive is radiance in nits |
| exposure from EV100 | `1 / ( 1.2 * 2 ** EV100 )`; EV100 15 → 2.54e-5 |

### 7.3 HDR overflow at 128,000 lux, EV100 15 (Neutral tone mapping)

| Mode | Result |
|---|---|
| intensities in lux, `toneMappingExposure` = 2.54e-5, default HalfFloat output buffer | 87 NaN pixels (max finite 61,472); sun glints on gold and polished metal become black holes [R-img] (sphere means 24 vs 38, 1.9 vs 5.6) |
| same, `new WebGPURenderer( { outputBufferType: THREE.FloatType } )` | clean |
| **pre-exposed**: `light.intensity = lux · exposure`, `toneMappingExposure` = 1 (what the app does) | clean, max 805; image identical to Float |
| + `bloom()` without pre-exposure, HalfFloat **or** FloatType pass | **100 % black**: bloom's internal targets are HalfFloat [S: `BloomNode.js` lines 164–179] |
| + bloom on input clamped `color.min( 60000 )` / `min( 70000 )` | ok / 100 % black |
| pre-exposed + bloom | ok |

### 7.4 Render-target formats (WGL2; `EXT_color_buffer_float`, `EXT_color_buffer_half_float`, `EXT_float_blend`, `OES_texture_float_linear` present)

| Format | Renders | Read back (1000.5, 2.25, 0.125) | MB (1024²) |
|---|---|---|---|
| RGBA8 | yes | clamped 1, 1, 0.125 | 4 |
| RGBA16F `HalfFloatType` | yes | exact | 8 |
| RGBA32F `FloatType` | yes | exact | 16 |
| R11F_G11F_B10F `UnsignedInt101111Type` + `RGBFormat` | yes | 1000, 2.25, 0.125 | 4 |
| RGB9_E5 `UnsignedInt5999Type` | **no** (GL error 1286, incomplete) | — | 4 |
| RG16F | yes | 1000.5, 2.25 | 4 |
| R16F `RedFormat` | framebuffer check failed; read back broadcast red | unreliable | 2 |

### 7.5 Output colour space (pure red, green, blue and grey 0.5, linear)

| `outputColorSpace` | Stored bytes | `gl.drawingBufferColorSpace` |
|---|---|---|
| `SRGBColorSpace` | 255,0,0 / 0,255,0 / 0,0,255 / 188 | srgb |
| `LinearSRGBColorSpace` | … / 128 (no OETF: too dark on screen) | srgb |
| `DisplayP3ColorSpace` (after `ColorManagement.define()` from `three/addons/math/ColorSpaces.js`) | 234,51,35 / 117,251,76 / 0,0,245 / 188 | **still srgb**: P3-encoded values on an sRGB canvas look desaturated. [S] the WebGPU `context.configure()` sets no `colorSpace` either |

## 8. Performance [R]

`LAB/pages/t08_perf.js`, `t08_sunvis.js`. 5,000 parts (~84 triangles each, 420k triangles), one material, 640×360.

### 8.1 Draw strategies

| Mode | Draw calls | JS ms/frame | + shadows: calls / JS ms | Build ms | MB |
|---|---|---|---|---|---|
| 5,000 `Mesh` | 5,002 | **32.7** | 10,002 / **61** | 22 | 3.5 |
| 5,000 `Mesh`, `matrixAutoUpdate = false` | 5,002 | 31.8 | — | 29 | 3.5 |
| 5,000 `Mesh`, 20 materials (same shader) | 5,002 | 23.7 | — | 19 | 3.5 |
| `InstancedMesh` (5 geometries) | 5 | 1.3 | 8 / 1.2 | 6 | 3 |
| `BatchedMesh` (per-object culling + sorting on) | 3 | 3.8 | 4 / 5.9 | 3 | 3 |
| `BatchedMesh` (`perObjectFrustumCulled = false`, `sortObjects = false`) | 3 | 0.9 | 4 / 1.4 | 3 | 3 |
| merged `BufferGeometry` | 3 | 0.9 | 4 / 1.2 | 325 | 15.8 |
| 20,000 `Mesh` / `InstancedMesh` / `BatchedMesh` (no cull) | 20,002 / 5 / 3 | 116 / 1.0 / 1.4 | — | 69 / 31 / 6 | — |

### 8.2 Node-material compile

| Case | First frame, JS / total ms | Per material | Programs |
|---|---|---|---|
| 100 materials, same shader | 102 / 217 | 1.9 ms | 4 |
| 20 distinct standard shaders, sync / `await renderer.compileAsync( scene, camera )` | 1,246 / 2,307 vs 511 / 1,185 | 114 / 58 ms | 23 |
| 20 distinct physical shaders, sync / async | 2,521 / 3,903 vs 944 / 2,132 | 194 / 106 ms | 23 |

### 8.3 Rebuild triggers (20 distinct materials, then 12 with a shadow-casting sun)

| Action | Next frame ms |
|---|---|
| change `light.intensity` (also to 0) | 22–37 (no rebuild) |
| `sun.visible = false` / `true` (12 materials, reversed depth) | **1,006–1,028 / 1,475–1,546, every time** |
| `sun.castShadow = false` / `true` | 1,160 / 2,035 |
| `ambient.visible = false` | 1,623 (`intensity = 0`: 19) |
| add a `PointLight` / remove it / add it again | 1,983 / 1,917 / 2,291 |
| enable shadows on all meshes | 3,618 |
| set `scene.environmentNode` | 2,931 |

## Verified API table

| Feature | Import | Exact names | WGL2 | Notes |
|---|---|---|---|---|
| physical material | `three/webgpu` | `MeshPhysicalNodeMaterial`, `…Node` slots of §1 | yes | identical to classic |
| MaterialX noise | `three/tsl` | `mx_noise_float`, `mx_noise_vec3`, `mx_fractal_noise_float`, `mx_cell_noise_float`, `mx_worley_noise_float`, `mx_worley_noise_vec2`, `mx_unifiednoise2d`, `mx_heighttonormal` | yes | costs in §2.1 |
| hashes | `three/tsl` | `hash`, `rand`, `interleavedGradientNoise`, `triNoise3D`, `checker` | yes | |
| add-on noise | `three/addons/tsl/math/voronoiNoise.js`, `curlNoise.js` | `voronoi2d`, `voronoi3d`, `curlNoise` | yes | curl has seams |
| relief | `three/tsl` | `bumpMap` (textures only), `normalMap`, `transformNormalToView`, `negateOnBackSide`, `triplanarTexture`, `parallaxUV`, `parallaxDirection` | yes | §2.2 |
| instances | `three/tsl` | `instanceIndex`, `instancedBufferAttribute`, `instanceColor`, `batchIndirectIndex`, `batchColor`, `attribute`, `vertexColor`, `varying`, `textureLoad` | yes | §2.3 |
| coordinates | `three/tsl` | `positionGeometry`, `positionLocal`, `positionWorld`, `normalLocal`, `tangentLocal`, `tangentGeometry` | yes | `positionLocal` includes the instance matrix |
| baking | `three/webgpu`, `three/tsl` | `RenderTarget( w, h, { count: 3 } )`, `mrt`, `QuadMesh`, `rtt`, `readRenderTargetPixelsAsync` | yes | flip V |
| shadow types | `three/webgpu` | `BasicShadowMap`, `PCFShadowMap`, `VSMShadowMap` | yes | `PCFSoftShadowMap` removed |
| custom filter | `three/tsl` | `shadow.filterNode = Fn( ( { depthTexture, shadowCoord, shadow }, builder ) => … )`, `vogelDiskSample`, `Loop`, `If` | yes | flip under reversed depth |
| cascades | `three/addons/csm/CSMShadowNode.js` | `new CSMShadowNode( light, { cascades, maxFar, mode, lightMargin, customSplitsCallback } )`, `light.shadow.shadowNode = csm`, `csm.updateFrustums()`, `csm.fade` | yes | all depth modes |
| sun add-on | `three/addons/lights/SunLight.js`, `SunLightNode.js` | `SunLight`, `SunLight.registerNode( SunLightNode )` | yes* | *broken with reversed depth |
| tiled shadows | `three/addons/tsl/shadows/TileShadowNode.js` | `new TileShadowNode( light, { tilesX, tilesY } )` | yes* | *broken with log depth |
| shadow masks | material | `maskNode`, `maskShadowNode`, `castShadowNode`, `renderer.shadowMap.transmitted` | yes | §4.6 |
| contact shadows | `three/addons/tsl/display/SSSNode.js` | `sss( depth, camera, light )`, `builtinShadowContext` | yes | |
| environment | `three/webgpu` | `PMREMGenerator.fromScene / fromCubemap`, `CubeCamera`, `CubeRenderTarget`, `scene.environment`, `scene.environmentNode`, `material.envNode`, `LightProbe`, `HemisphereLight` | yes | §5 |
| SH from cube | `three/addons/lights/LightProbeGenerator.js` | `await LightProbeGenerator.fromCubeRenderTarget( renderer, rt )` | yes | ~100 ms (read-back) |
| uniform groups | `three/tsl` | `uniform( v ).setGroup( renderGroup )`, `frameGroup`, `onRenderUpdate` | yes | required in `environmentNode` |
| pipeline | `three/webgpu` | `RenderPipeline`, `outputNode`, `outputColorTransform`, `render()` | yes | `PostProcessing` = old name |
| passes | `three/tsl` | `pass`, `mrt`, `renderOutput`, `velocity`, `packNormalToRGB`, `unpackRGBToNormal`, `sample`, `screenUV`, `builtinAOContext`, `builtinShadowContext`, `convertToTexture` | yes | |
| depth helpers | `three/tsl` | `logarithmicDepthToViewZ( depth, reference( 'near', 'float', camera ), reference( 'far', 'float', camera ) )` | yes | not `cameraNear` inside a pipeline |
| tone mapping | `three/webgpu` | `ACESFilmicToneMapping`, `AgXToneMapping`, `NeutralToneMapping`, … ; `toneMappingExposure` | yes | §7.1 |
| HDR buffers | `three/webgpu` | `new WebGPURenderer( { outputBufferType: FloatType } )`, `HalfFloatType`, `UnsignedInt101111Type` | yes | RGB9_E5 not renderable |
| wide gamut | `three/addons/math/ColorSpaces.js` | `DisplayP3ColorSpace`, `DisplayP3ColorSpaceImpl`, `ColorManagement.define()` | converts only | canvas stays sRGB |
| draw batching | `three/webgpu` | `InstancedMesh`, `BatchedMesh` (`addGeometry`, `addInstance`, `perObjectFrustumCulled`, `sortObjects`) | yes | §8.1 |
| async compile | `three/webgpu` | `renderer.compileAsync( scene, camera )` | yes | halves the stall |

## Snippets (copied from lab files that ran here)

Relief from a procedural 3D height (`LAB/pages/materials.js`):

```js
export const localNormalFromHeight3D = ( heightFn, p = positionLocal, eps = 0.0015 ) => Fn( () => {
	const h0 = heightFn( p );
	const g = vec3(
		heightFn( p.add( vec3( eps, 0, 0 ) ) ).sub( h0 ),
		heightFn( p.add( vec3( 0, eps, 0 ) ) ).sub( h0 ),
		heightFn( p.add( vec3( 0, 0, eps ) ) ).sub( h0 )
	).div( eps );
	const n = normalLocal.normalize();
	const surfaceGradient = g.sub( n.mul( g.dot( n ) ) );
	return n.sub( surfaceGradient ).normalize();
} )();
export const normalFromHeight3D = ( heightFn, p = positionLocal, eps = 0.0015 ) => negateOnBackSide( transformNormalToView( localNormalFromHeight3D( heightFn, p, eps ) ).normalize() );
```

Per-instance data on a `BatchedMesh` (`LAB/pages/t02_instances.js`):

```js
const id = varying( int( batchIndirectIndex ), 'v_batchId' );    // flat int varying usable in the fragment stage
const payload = textureLoad( dataTex, ivec2( id.mod( 8 ), id.div( 8 ) ) );
m.roughnessNode = mix( float( 0.1 ), float( 0.9 ), payload.x );
m.metalnessNode = payload.y;
```

Baking over a mesh's UV layout (`LAB/pages/bake.js`):

```js
const rt = new THREE.RenderTarget( width, height, {
	count: 3, depthBuffer: false, type, format: THREE.RGBAFormat,
	generateMipmaps: mipmaps, minFilter: mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter,
	wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy
} );
[ 'albedo', 'orm', 'normal' ].forEach( ( name, i ) => { rt.textures[ i ].name = name; } );   // mrt() matches outputs by texture name
if ( srgbAlbedo && type === THREE.UnsignedByteType ) rt.textures[ 0 ].colorSpace = THREE.SRGBColorSpace;
// ...
const st = uv();
material.vertexNode = flipV ? vec4( st.x.mul( 2 ).sub( 1 ), st.y.mul( - 2 ).add( 1 ), 0, 1 ) : vec4( st.mul( 2 ).sub( 1 ), 0, 1 );
material.fragmentNode = mrt( bakeSet );
material.side = THREE.DoubleSide;
material.depthTest = false; material.depthWrite = false;
```

Cascaded shadows (`LAB/pages/t04_csm.js`):

```js
const options = { cascades: 4, maxFar: MAX_FAR, mode: 'custom', lightMargin: 20,
	customSplitsCallback: ( n, near, far, target ) => { target.push( 1.2 / far, 4 / far, 12 / far, 1 ); } };
const csm = new CSMShadowNode( rig.sun, options );
// sh = rig.sun.shadow; sh.mapSize.setScalar( 2048 ); sh.camera.near = 0.1; sh.camera.far = 80; sh.shadowNode = csm
// on camera switch:
cell.csm.camera = cams[ row ];
cell.csm.updateFrustums();
```

Depth comparisons for a custom `filterNode` that survive reversed depth (`LAB/pages/shadowrig.js`; the PCSS variant also flips the blocker test and the penumbra sign):

```js
const isReversed = ( builder ) => ! NAIVE && builder.renderer.reversedDepthBuffer === true;
// 1 = lit (receiver not behind the stored occluder depth)
const litTest = ( rev, zReceiver, zStored ) => rev ? step( zStored, zReceiver ) : step( zReceiver, zStored );

export function vogelPCF( taps = 16 ) {
	return Fn( ( { depthTexture, shadowCoord, shadow }, builder ) => {
		const rev = isReversed( builder );
		rawDepth( depthTexture );   // compareFunction = null, NearestFilter
		const texel = vec2( 1 / shadow.mapSize.x, 1 / shadow.mapSize.y );
		const radius = float( shadow.radius ).mul( texel );
		const phi = interleavedGradientNoise( screenCoordinate.xy ).mul( 6.28318530718 );
		const sum = float( 0 ).toVar();
		Loop( taps, ( { i } ) => {
			const o = vogelDiskSample( i, int( taps ), phi ).mul( radius );
			sum.addAssign( litTest( rev, shadowCoord.z, texture( depthTexture, shadowCoord.xy.add( o ) ).r ) );
		} );
		return sum.div( taps );
	} );
}
```

Earth as an analytic environment (`LAB/pages/earthlight.js`; `capFormFactor` is the closed form in that file):

```js
const U = ( v ) => uniform( v ).setGroup( renderGroup );
const uDir = U( dir.clone().normalize() );
const uAlpha = U( alpha );          // Math.asin( R / ( R + h ) )
const uRadiance = U( radiance );
const envNode = Fn( ( builder ) => {
	const d = builder.context.getUV( null, builder );
	const rough = float( builder.context.getTextureLevel( null ) );
	const cosB = d.normalize().dot( uDir ).clamp( - 1, 1 );
	const beta = acos( cosB );
	const w = rough.pow( fit.p ).mul( fit.k ).add( 0.004 );        // fit.k = 1.2, fit.p = 1.25 (fitted to PMREM)
	const sharp = smoothstep( uAlpha.add( w ), uAlpha.sub( w ), beta );
	const diffuse = capFormFactor( cosB );
	const t = smoothstep( fit.t0, fit.t1, rough );                  // 0.2 .. 1.0
	return uRadiance.mul( mix( sharp, diffuse, t ) );
} )();
// scene.environmentNode = envNode   (set once; per frame only uDir.value / uAlpha.value / uRadiance.value change)
```

Recommended post chain (`LAB/pages/pipelines.js`, `createPrePass()` inlined, variable names shortened):

```js
const prePass = pass( scene, camera );
prePass.transparent = false;
prePass.setMRT( mrt( { output: packNormalToRGB( normalView ), velocity } ) );
prePass.getTexture( 'output' ).type = THREE.UnsignedByteType; // normals do not need half floats
const normal = sample( ( uv ) => unpackRGBToNormal( prePass.getTextureNode().sample( uv ) ) );
const depth = prePass.getTextureNode( 'depth' );
const vel = prePass.getTextureNode( 'velocity' );

const pipeline = new THREE.RenderPipeline( renderer );
const aoPass = ao( depth, normal, camera );
aoPass.resolutionScale = 0.5;
aoPass.useTemporalFiltering = true;
const sssPass = sss( depth, camera, sun );
sssPass.maxDistance.value = 0.1; // metres
sssPass.thickness.value = 0.01;
sssPass.useTemporalFiltering = true;
const scenePass = pass( scene, camera );
scenePass.contextNode = builtinAOContext( aoPass.getTextureNode().sample( screenUV ).r,
	builtinShadowContext( sssPass.getTextureNode().sample( screenUV ).r, sun ) );
const traaPass = traa( scenePass, depth, vel, camera );
const bloomPass = bloom( traaPass, 0.4, 0.4, 1.0 );
pipeline.outputNode = traaPass.add( bloomPass );
```

DOF view depth under either depth mode (`LAB/pages/pipelines.js`, the `?nofix` test switch removed):

```js
const viewZ = renderer.logarithmicDepthBuffer === true
	? logarithmicDepthToViewZ( scenePass.getTextureNode( 'depth' ), reference( 'near', 'float', camera ), reference( 'far', 'float', camera ) ) // not cameraNear/cameraFar: inside the pipeline they belong to the full-screen quad camera
	: scenePass.getViewZNode();
const dofPass = dof( color, viewZ, focus, focal, bokeh );
```

Exposure from EV100 with pre-exposed lights (`LAB/pages/t07_tone.js`):

```js
const exposure = 1 / ( 1.2 * Math.pow( 2, EV100 ) ); // saturation-based sensor: L_max = 1.2 * 2^EV100
renderer.toneMappingExposure = preexposed ? 1 : exposure;
const sun = new THREE.DirectionalLight( 0xffffff, preexposed ? SUN_LUX * exposure : SUN_LUX );
```

## Could not verify here

- Any real-GPU timing: SwiftShader only. Real costs of PMREM per update, of rebuilds on visibility toggles (1–1.5 s here), of an 8192 map, of SMAA vs TRAA, and of baked vs procedural shading will differ, and ratios between ALU-heavy and texture-heavy work will shift.
- WebGPU backend on real hardware. Here it only confirmed identical images; its timings are meaningless (the lab `sync()` blocks only on WebGL).
- HDR canvas output (`outputType: HalfFloatType` → `toneMapping: { mode: 'extended' }` in `WebGPUBackend`) and Display-P3 on a wide-gamut screen: source read only.
- Shadow maps of 16384² on GPUs whose `MAX_TEXTURE_SIZE` is 16384 (SwiftShader stops at 8192).
- `LightProbeGridNode`, `ImportanceSampledEnvironment`, `ClusteredLightsNode`, `godrays`, `recurrentDenoise`, the stereo passes: not run.
- PMREM time-slicing, or a PMREM of the station alone combined with the analytic Earth.
- MSAA combined with TRAA, and TRAA stability across floating-origin camera jumps.
- Whether `CSMShadowNode` copies `bias`/`normalBias` per cascade, and the bias per cascade at 28 mm texels.
- VSM and alpha-tested shadows under reversed or logarithmic depth. Only PCF, the cascades, the add-ons, the custom filters and the post chains (including SSS contact shadows) were re-run in both depth modes.
- The bloom overflow (§7.3) on the WebGPU backend: only WGL2 was run (the HalfFloat bloom targets are the same in the source).
- Dilation or padding of baked UV islands (not implemented, not measured).
- `KHR_parallel_shader_compile` effect on real drivers.

## Gotchas

1. `light.visible`, `castShadow`, adding or removing lights, and assigning `scene.environmentNode` rebuild all node materials, every time. Animate `intensity` instead.
2. `bumpMap( node )` with a non-texture node produces no relief and no warning.
3. `positionLocal` on `InstancedMesh` / `BatchedMesh` is after the instance transform; use `positionGeometry` for per-part patterns.
4. Plain `uniform()` inside `scene.environmentNode` freezes after the first frame for node-free materials, static meshes, a moving camera and `pass()` rendering. Use `.setGroup( renderGroup )`.
5. Custom shadow `filterNode`s must branch on `builder.renderer.reversedDepthBuffer`. The `SunLight` add-on is black under reversed depth, and `TileShadowNode` casts nothing under logarithmic depth.
6. The app gets reversed **or** logarithmic depth depending on `EXT_clip_control`, so test both.
7. `opacityNode` and `alphaTestNode` do not cut shadows (the latter only with `shadowMap.transmitted = true`). Use `alphaTest` with `colorNode`/`map` alpha, `maskNode` or `maskShadowNode`.
8. `PCFSoftShadowMap` is gone; a shadow map costs 8 B/texel (8192² = 512 MB).
9. `CSMShadowNode` keeps its first camera. Call `csm.camera = cam; csm.updateFrustums()` after a switch.
10. Bloom's internal targets are HalfFloat. One input value above 65504 blacks out the whole frame, even with a FloatType scene pass. Clamp or pre-expose.
11. With the default HalfFloat output buffer, unexposed physical intensities produce NaN glints. Pre-expose the light intensities.
12. `chromaticAberration( node, strength )` with its documented default centre throws. Pass `vec2( 0.5, 0.5 )`.
13. DOF via `getViewZNode()` is wrong under logarithmic depth. Use `logarithmicDepthToViewZ` with `reference( 'near' / 'far', 'float', camera )`, not `cameraNear`/`cameraFar`.
14. Post nodes used inside `scenePass.contextNode` must be sampled with `.sample( screenUV )`, otherwise they get the mesh UV.
15. TAAU ghosts badly; TRAA leaves a slight trail on fast motion; FSR1 at half resolution is the usable upscaler.
16. Baking with `vertexNode` from UV needs the Y flip on both backends. The clear colour lands in every MRT attachment. 8-bit albedo must be sRGB-encoded.
17. `RGB9_E5` is not renderable; use `R11F_G11F_B10F` for a 4-byte HDR target.
18. `DisplayP3ColorSpace` output converts values but leaves the canvas in sRGB.
19. `PostProcessing` was renamed `RenderPipeline` (the old name warns).
20. `curlNoise` from the add-ons shows seams; `mx_fractal_noise_vec3` and 3D Worley cost 11–14× a plain quad, so bake them.
