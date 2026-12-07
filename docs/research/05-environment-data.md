# 05. Environment: Earth, atmosphere, Sun, Moon and stars seen from 300–350 km

Lab run 2026-12-07 in this container (4 cores, Chromium with SwiftShader, no GPU): three 0.187.0, @takram/three-atmosphere 0.19.1, @takram/three-geospatial 0.9.1. Lab code: `/tmp/claude-0/s/134213740655/scratchpad/lab/environment/` (tools/, pages/, out/, shots/). Downloads: `/tmp/claude-0/s/134213740655/scratchpad/assets-cache/`.
Tags: **[M]** measured or run here; **[V]** image looked at here; **[S]** read here in source code or on the provider's page or docs; **[C]** computed here (script named); **[L]** literature or general knowledge, not re-checked here. Real-GPU performance is not measured anywhere in this dossier.

## Summary (ten lines)

1. Every Earth, Moon and star asset the project needs exists as NASA-hosted data that downloads from here. `eoimages.gsfc.nasa.gov` is blocked, but the same Earth Observatory files are served at `assets.science.nasa.gov` (HTTP 200). GIBS (`gibs.earthdata.nasa.gov`) WMTS/WMS and SVS (`svs.gsfc.nasa.gov`) both work [M].
2. Earth colour: use the BMNG "base" monthly mosaics (2004-01…12; 21600×10800 JPEG, 21–24 MB per month; 500 m tiles 8 × 20–77 MB). Do not use the "topo" and "topo.bathy" variants: they have relief shading baked in, and the bathy one shows the sea floor [M][V].
3. Resolution: from 340 km one 1440p pixel covers 273 m at nadir with a 60° FOV and 127 m with 30°. The best global map (1.86 km per texel) is therefore magnified 7–15× under the station. Fix: 500 m BMNG land tiles within 650–1000 km of nadir (32–106 tiles of 2.25°), plus synthesized detail. Toward the horizon pixels cover 1–30 km, so 4.9 km texels (8192 wide) are enough there [C].
4. Night lights: Black Marble 2016 grey is lights only (96% zeros, cores clipped at 255), but its epoch is 2016, not 1982–86. No reachable NASA source has a clean high-resolution cloud alpha (the 8192 map returns 404). Derive alpha from the VIIRS Blue Marble 2015 mosaic (10800×5400): this works except over ice and sun glint. GEBCO_08 8-bit relief and bathymetry, hosted by NASA, give normals and a water mask (bath<255 → 69.6% water). GEBCO is not NASA-made, so PROMPT rule 2 needs an owner decision; the NASA fallback for the mask is the MODIS land-water mask [M][V][S].
5. Stars: draw point stars from BSC5 (HEASARC, NASA; 9,096 stars with V). Take only the diffuse Milky Way from SVS Deep Star Maps: bright stars in the SVS maps are clipped (Sirius ≈ Vega). Moon: SVS CGI Moon Kit (December 2025 colour map plus LOLA DEM); 2k colour is enough at FOV ≥ 10° [M][C].
6. Atmosphere: @takram/three-atmosphere 0.19.1 (MIT) implements Bruneton's 4D LUT plus Hillaire's multiple-scattering LUT, with optional per-pixel raymarch. Its WebGPU entry works on r187 only with three changes: a 7-line struct patch; a local-asset patch, because by default it downloads `stars.bin` and `stbn.bin` from media.githubusercontent.com at runtime; and a 1-line patch that turns `luminanceScale` into a uniform for runtime exposure. With those, the WebGPU and WebGL2 backends render the same image (mean difference 2/255, which is STBN grain) [M][V].
7. Sun at 1 AU: 132,604 lx (128,281 lx in July to 137,149 lx in January; the app uses 128,000). Disc 0.5329° (31.45′–32.52′), mean disc luminance 1.95e9 cd/m². Full Moon above the atmosphere: 0.327 lx. All catalogue stars together: 4.1e-4 lx [C].
8. Earthshine at 340 km, Sun overhead: a nadir-facing plate receives 0.90·ρ·E_sun, which is 7.2 klx over ocean, 36 klx at global mean albedo and 96 klx over bright cloud. The coefficient falls to 0.45 at 60° solar zenith and 0.018 at 90°. A side-facing surface gets 34% of the nadir value; a zenith-facing one gets 0, not the app's 15% ambient [C].
9. Exposure: EV100 is 15.9 for an 18% grey card in full sun. Median EV100 of ISS crew photos: day Earth 14.7, Sahara 15.0, city lights 0.2, aurora −3.1, airglow −5.7, Milky Way −5.5. Adaptation therefore spans about 25 stops. Pre-exposed, the Sun disc centre exceeds the half-float maximum (65,504) below EV100 14.92 and the disc mean below 14.60, so the app's day exposure of 14.7 already overflows the centre [M][C].
10. Orbit at 340 km, 51.6°: 91.33 min period, 7.703 km/s, 15.77 revolutions per day, ground speed 7.31 km/s. The horizon is 2,037 km away along the ground (slant range 2,109 km, dip 18.3°). Eclipse lasts 36.4 min at β=0 and does not happen above β=71.7°. At orbital sunset the disc sets in 8–27 s and reddening lasts 21–69 s [C].

## Recommendation

- **Sky and atmosphere.** Vendor the patched takram WebGPU builds (§4.3; the only runtime import is `three`). Replace `src/space/skyPlaceholder.ts` with a far-pass module:
  - Content: an Earth ellipsoid mesh, a cloud shell, stars and the Moon.
  - Sky: `scene.backgroundNode = skyBackground()`, plus `aerialPerspective(pass.output, pass.depth)` on the far pass only; the station is above the atmosphere.
  - Per frame, set `matrixWorldToECEF = R_eci→ecef(jd)·T(world.station.position + rig.lifPosition)` (metres; the app renders camera-relative, §4.5), plus `sunDirectionECEF`, `moonDirectionECEF` and `matrixECIToECEF`.
  - Per frame, set `atmosphereContext.luminanceScaleUniform.value = exposureFromEv100(ev100)` and keep `toneMappingExposure = 1`.
  - Set `raymarchScattering = true` only where TRAA runs; elsewhere use `false`, which has no STBN grain and fetches no STBN file [M].
  - Self-host `stbn.bin` and a BSC5-derived `stars.bin`; draw stars with `intensity = 1`, not the default 1000, and `pointSize` 1–2 (flux is conserved either way); set `showMoon = false` until MoonNode has been tested.
- **Earth surface.**
  - Twelve monthly BMNG base maps at 8192×4096 (KTX2), with a water mask in alpha.
  - One month of 500 m land tiles (|lat|<60°: 3,475 tiles of 512²), used as high-frequency detail over the seasonal colour.
  - Relief normals and the water mask from GEBCO_08 (NASA-hosted, GEBCO-made). PROMPT rule 2 allows NASA data only, so the owner must accept GEBCO. Otherwise take the mask from GIBS `MODIS_Terra_L3_Land_Water_Mask` (NASA) and ship no height map.
  - Ocean glint: Cox–Munk (σ² = 0.003 + 0.00512·U; U = 5–7 m/s).
  - Night: Black Marble 2016 grey as emission (full value ≈ 1.4–2 cd/m², to be tuned).
  - Clouds: a separate shell at altitude with parallax and ground shadows; alpha from VIIRS 2015 with ice and glint masked; procedural sub-km detail.
- **Stars and Moon.**
  - BSC5 point stars at true flux, precessed from J2000 to the model date (13′ in 1984).
  - Milky Way: SVS `milkyway_2020_4k` as an 8-bit texture with a scale factor. Its credit includes "Gaia DR2: ESA/Gaia/DPAC", so it also needs the owner's rule-2 decision; without it, ship no diffuse Milky Way.
  - Moon: `lroc_color_2k.jpg` plus normals from `ldem_4.tif`, scaled so the full Moon gives 0.327 lx.
- **`src/render/exposure.ts`.** `SUN_ILLUMINANCE = 128000` (line 30) → `132600`. Add `sunIlluminance(au) = 132600 / au²`.
- **`src/render/engine.ts`** (line numbers as of 2026-12-07; other agents are editing this file).
  - Earthshine: adopt dossier 07's analytic Earth-cap `environmentNode`, which matches PMREM; dossier 07 measured a plain `HemisphereLight` as inaccurate. Set its uniform cap radiance to L = ρ(under station)·E_sun·(g(z)/F)/π, with F = (R/(R+h))² (0.9012 at 340 km) and g(z) from the §6.4 table, which has a tail to z ≈ 105°. This replaces `0.3*0.9*max(0, cos z)` in the `earthE` assignment (line 252).
  - Remove `earthLight` and `ambient` (fields at lines 83–84, intensities at lines 253 and 258) once the cap environment is in. If no environment is possible on a tier, use this fallback (fit error up to 0.042 of the nadir value; too bright on surfaces facing away from the Earth): a `HemisphereLight` (sky black, ground = earthshine colour) of b·E_nadir, plus a DirectionalLight from nadir of a·E_nadir, with a = 0.39 and b = 0.59.
  - `ev100 = 14.7` (line 87): keep for day. Night targets: 0 (cities), −3 (aurora), −5.5 (stars and airglow).
- **`src/render/post.ts`.** Keep `LUMINANCE_LIMIT = 1e4` (line 33), and also apply the clamp after `aerialPerspective`. The Sun disc must be clamped in its own shader before it is written to a half-float target. Draw Sun glare as a separate camera-model term driven by the true 132,600 lx·exposure, not by bloom of the clamped disc.
- **Build-time only.** Fetch every asset with build scripts and ship it from the site; PROMPT rule 8 forbids runtime fetches. Credit lines are in §1.10.

---

## 1. Data sources tested

### 1.1 Hosts

| Host | Result here | Use |
|---|---|---|
| `assets.science.nasa.gov/content/dam/science/esd/eo/images/...` | 200 for every BMNG, Black Marble and GEBCO file listed below [M] | Earth Observatory originals |
| `eoimages.gsfc.nasa.gov` | 000: connection refused or blocked [M] | do not use; same file names exist on assets.science |
| `visibleearth.nasa.gov`, `neo.gsfc.nasa.gov` | 200, redirect to science.nasa.gov HTML pages [M] | pages only |
| `gibs.earthdata.nasa.gov` (WMTS, WMS, EPSG:4326 "best") | 200: GetCapabilities 5,951,636 B with 1,337 layers; tiles; WMS GetMap up to 8192×4096 [M] | tiles, reprojection-free global maps |
| `svs.gsfc.nasa.gov` (pages, `/api/<id>`, `/vis/...` files) | 200 [M] | star maps, Moon kit, VIIRS 2015, GEOS-5 |
| `heasarc.gsfc.nasa.gov/FTP/...` | 200 [M] | BSC5 |
| `media.githubusercontent.com` | 200 [M] | takram's default runtime assets (must be self-hosted) |
| `raw.githubusercontent.com` | 200 [M] | HYG, ASTM G173 copy |
| `www.nrel.gov` | 000 [M] | blocked; ASTM G173 taken from pvlib's copy |
| `www.ngdc.noaa.gov` DMSP v4 composites | 404; `eogdata.mines.edu` redirects to a login page [M] | no 1990s night lights here |
| `shadedrelief.com` 403, `naturalearthdata.com` 406, `zenodo.org` 403, `codeberg.org` 503, `api.github.com` 403 [M] | | not needed |

### 1.2 Earth day colour: Blue Marble Next Generation (BMNG, MODIS 2004)

Base URL `https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/`.

| File (relative) | HTTP | Size B | Pixels | Notes |
|---|---|---|---|---|
| `bmng-base/july/world.200407.3x5400x2700.jpg` | 200 [M] | 1,617,810 | 5400×2700 [M] | 7.42 km/texel |
| `bmng-base/july/world.200407.3x21600x10800.jpg` | 200, downloaded [M][V] | 21,125,326 | 21600×10800 [M] | 1.86 km/texel; source for 8192 maps |
| `bmng-base/january/world.200401.3x21600x10800.jpg` | HEAD 200 [M] | 23,716,627 | — | month pattern confirmed for 01, 04, 07, 10 |
| `bmng-base/april/world.200404.3x21600x10800.jpg` | HEAD 200 [M] | 22,209,925 | — | |
| `bmng-base/october/world.200410.3x21600x10800.jpg` | HEAD 200 [M] | 22,853,895 | — | other months: same pattern, not probed |
| `bmng-base/january/world.200401.3x5400x2700.jpg` | HEAD 200 [M] | 1,884,678 | — | |
| `bmng-base/july/world.200407.3x21600x21600.{A1,B1,C1,D1,A2,B2,C2,D2}.jpg` | HEAD 200 [M] | 44,749,728 / 43,375,022 / 77,295,488 / 55,629,400 / 20,529,152 / 40,104,616 / 32,194,198 / 37,058,031 (350.9 MB total) | 21600² each (name) | 500 m (15″) source for near-field tiles. Tile grid A–D = 90° longitude columns from 180°W, 1 = north, 2 = south [L] |
| `bmng-topography/july/world.topo.200407.3x5400x2700.jpg`, `...3x21600x10800.jpg` | HEAD 200 [M] | 1,629,528; 21,796,912 | | relief shading baked in, fixed light direction: do not use |
| `bmng-topography-bathymetry/july/world.topo.bathy.200407.3x5400x2700.jpg` | 200, downloaded [M][V] | 2,308,798 | 5400×2700 | baked relief plus visible deep-sea floor: unrealistic from orbit |
| `bmng-topography-bathymetry/december/world.topo.bathy.200412.3x21600x10800.jpg` / `.3x21600x21600.A1.jpg` / `.3x21600x10800_geo.tif` | 200 / 200 / HEAD 404 but range GET 206, length 262,414,935 [M] | 29,868,040 / 56,557,236 | | |
| GIBS `BlueMarble_NextGeneration` (and `_ShadedRelief`, `_ShadedRelief_Bathymetry`), TMS `500m`, levels 0–7, 512² JPEG | 200 [M] | L7 tiles 9,525–39,540 B (3 samples) [M] | L7 = 2.25° per tile, 81920×40960 equivalent [M] | no time dimension in capabilities, so the BMNG month served is unknown [M] |
| GIBS WMS GetMap BMNG EPSG:4326 1024×512 / 4096×2048 / 8192×4096 JPEG | 200 [M] | 64,693 / 696,838 / 2,368,022 (30.6 s) | | quick global maps at build time |

The GIBS tile pyramid in EPSG:4326 [M]: tile 512², level L spans 288/2^L degrees. The 500m set has L0–L7 (L7: 160×80 = 12,800 tiles, 489 m/px at the equator). The 250m set adds L8 (320×160 = 51,200 tiles, 245 m/px). The 31.25m set reaches L11 (2560×1280 tiles, 30.6 m/px). Tile row r and column c for a point: `r = floor((90 − lat)/d)`, `c = floor((lon + 180)/d)`, with `d = 288/2^L`. URL template: `https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/<Layer>/default/[<Time>/]<TMS>/<L>/<r>/<c>.jpeg|png` [S][M].

### 1.3 Night lights

| Source | HTTP | Size B | Pixels | Content |
|---|---|---|---|---|
| `.../images/imagerecords/144000/144897/BlackMarble_2016_3km_gray.jpg` | 200, downloaded [M][V] | 3,064,569 | 13500×6750, 1 channel [M] | lights only. 96.2% of pixels are 0; p99 = 15, p99.9 = 207, max 255. Moscow, Paris and Cairo cores read 251–255, so they are clipped [M] |
| `.../144897/BlackMarble_2016_3km_gray_geo.tif` | 200 [M] | 6,834,518 | | GeoTIFF of the same |
| `.../144898/BlackMarble_2016_3km.jpg` | 200, downloaded [M][V] | 8,106,233 | 13500×6750 RGB | colour composite on a dim blue Earth (Sahara reads [33,32,64], mid-Pacific [5,5,15]). Not usable as pure emission [M] |
| `.../144898/BlackMarble_2016_01deg.jpg`, `.../144898/BlackMarble_2016_A1.jpg` | 200 [M] | 779,638; 30,825,698 | (A1: 500 m tile) | |
| `.../144000/144875/BlackMarble_2012_3km.jpg` | 200 [M] | 8,044,288 | | 2012 epoch |
| `.../79000/79765/dnb_land_ocean_ice.2012.13500x6750.jpg` | 200 [M] | 7,813,537 | | 2012 composite with surface |
| `.../55000/55167/earth_lights_lrg.jpg` | HEAD 200 [M] | 547,269 | not downloaded | older DMSP-era "Earth's City Lights" (epoch about the 1990s [L]) |
| GIBS `VIIRS_Black_Marble` (2012, 2016; PNG RGB), `VIIRS_Night_Lights` (2012, 2016; PNG RGBA), `VIIRS_CityLights_2012` (JPEG); 500m set | 200 [M] | L7 tiles 13.8–336 KB | 512² | WMS `VIIRS_Night_Lights` 4096×2048: 651,287 B [M][V] |
| NOAA DMSP 1992 (`F101992.v4.tar`) | 404 at ngdc; login at eogdata [M] | | | closest epoch to 1982–86 but unavailable here |

### 1.4 Clouds

| Source | HTTP | Size B | Pixels | Verdict |
|---|---|---|---|---|
| `https://assets.science.nasa.gov/content/dam/science/esd/eo/content-feature/bluemarble/images/cloud_combined_2048.jpg` | 200, downloaded [M][V] | 829,367 | 2048×1024 | clean cloud-only map (2001 MODIS data [L]). Too coarse except for the Low tier |
| `.../bluemarble/images/cloud_combined_8192.{tif,jpg}`, `.../imagerecords/57000/57747/cloud_combined_8192.tif`, `cloud.{E,W}.2001210.21600x21600.png` | 404 [M] | | | the clean high-resolution cloud map is not available here |
| SVS 30763 "Blue Marble 2015" (VIIRS, 14 October 2015): `https://svs.gsfc.nasa.gov/vis/a030000/a030700/a030763/global_vir_2015287_mosaic_sm.tif` | 200, downloaded [M][V] | 93,668,452 | 10800×5400 RGB | clouds over the surface; alpha must be derived (§5, cloud row). `_750m.png` is 1,525,932,772 B and `_750m_scale.75.tif` is 1,056,255,736 B (HEAD only) [M] |
| SVS 3723 GEOS-5 5-km model clouds, `.../a003723/frames/8192x4096_2x1_30p/geos5_snow_storm2010.0400.tif` | 200, downloaded [M][V] | 42,300,693 | 8192×4096 RGB | realistic simulated clouds composited over a BMNG-like, art-directed globe; 30-min steps, 2–22 Feb 2010 [S]. Needs alpha extraction; usable for animated clouds |
| SVS 3615 `flat_earth_Largest_still.0330.tif` / `.jpg` | 200 [M] | 41,807,641 / 6,003,000 | | art-directed: do not use |
| GIBS MODIS/VIIRS `*_CorrectedReflectance_TrueColor` (daily, 250 m), `*_Cloud_Fraction_*`, `*_Cloud_Optical_Thickness` (1–2 km PNG) | capabilities [S] | | | daily swaths with gaps; not tested as alpha |

### 1.5 Relief and land/water mask

| Source | HTTP | Size B | Encoding (measured on the 5400 versions) |
|---|---|---|---|
| `.../images/bmng/topography/gebco_08_rev_elev_21600x10800.jpg` | HEAD 200 [M] | 14,107,764 | 8-bit grey stored as RGB JPEG. Sea and low land = 0; Tibet 186, Everest 244, max 253, roughly 36 m per step [M] |
| `.../bmng/topography/gebco_08_rev_elev_5400x2700.jpg` | 200, downloaded [M][V] | 1,244,508 | same |
| `.../bmng/topography/gebco_08_rev_elev_A1_grey_geo.tif` | HEAD 200 [M] | 15,733,210 | bit depth not checked |
| `.../bmng/bathymetry/gebco_08_rev_bath_21600x10800.jpg` | HEAD 200 [M] | 23,093,290 | land = 255; Mariana Trench 1 [M] |
| `.../bmng/bathymetry/gebco_08_rev_bath_5400x2700.jpg` | 200, downloaded [M][V] | 2,940,609 | water mask `bath < 255` gives an area-weighted water fraction of 0.696; with `<250`, 0.659 [M] |
| GIBS `MODIS_Terra_L3_Land_Water_Mask` (250 m, annual 2000–2015, paletted PNG) | 200 [M] | L8 tiles 2–4 KB | alternative mask (NASA) |
| GIBS `OSM_Land_Water_Map` | 200 [M] | | OpenStreetMap (ODbL): not NASA, excluded by rule 2 |
| GIBS `ASTER_GDEM_*`, `SRTM_Color_Index` (31.25 m) | capabilities [S] | | shaded or colour-coded, not raw heights |
| `s3.amazonaws.com/elevation-tiles-prod/terrarium/0/0/0.png` | HEAD 200 [M] | 106,274 | not NASA: excluded by rule 2 |

Rule 2 (PROMPT §3) allows only "данные NASA о Земле, Луне и звёздах" [S]. GEBCO_08 is served by NASA Earth Observatory inside the BMNG collection, but it was produced by GEBCO, and GEBCO's own terms were not read here. Using it is therefore an owner decision. The NASA-made alternative for the mask is the MODIS land-water mask: its GIBS tiles were tested, but a WMS GetMap for that layer was not. No NASA raw-height map was found that downloads here; GIBS ASTER and SRTM layers are shaded or colour-coded.

### 1.6 High-resolution regional imagery (GIBS)

| Layer | Time values | Test |
|---|---|---|
| `Landsat_WELD_CorrectedReflectance_TrueColor_Global_Annual` (31.25m, L0–L11) | 1983-12-01/1985-12-01/P1Y, 1988–1990, 1998–2000 [M] | L9 and L11 tiles at the Nile, Crimea and Baikonur: all 200, 32–68 KB [M]. A global 1985 L2 mosaic (15 tiles) shows huge gaps: no ocean; India, Pakistan, Central Asia, SE Asia, Indonesia and Antarctica missing; striped Australia and NW Africa [V] `shots/weld1985_global_l2.png` |
| `Landsat_WELD_..._Global_Monthly` | 1984-03…1986-11 monthly [M] | not tested |
| `MODIS_Terra_CorrectedReflectance_TrueColor` 250 m daily | from 2000-02-24 [M] | not tested (clouds and swath gaps) |

Verdict: WELD 1985 is historically right but too patchy to be a global layer. At most, use it as a detail source for a few curated regions (Baikonur, Moscow) [V].

### 1.7 Stars

| Source | HTTP | Size B | Content |
|---|---|---|---|
| `https://heasarc.gsfc.nasa.gov/FTP/heasarc/dbase/tdat_files/heasarc_bsc5p.tdat.gz` | 200, parsed [M] | 913,895 | Yale BSC5, 9,110 rows, 9,096 with V (−1.46…7.96), 8,404 with V ≤ 6.5. Fields include ra/dec (J2000), ra_1950/dec_1950, vmag, bv_color, spect_type, pmra/pmdec, parallax, name. `table_security = public` [M][S] |
| `https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v40.csv.gz` | 200, parsed [M] | 13,636,420 | 119,626 rows including the Sun; licence CC BY-SA 4.0 [S], so not NASA. Used here only for the physics check (§6.3). v41 and v42 paths 404 [M] |
| CDS `cdsarc.cds.unistra.fr/ftp/V/50/catalog.gz`, `/I/239/hip_main.dat` | 404 [M] | | |
| SVS 4851 "Deep Star Maps 2020" (`https://svs.gsfc.nasa.gov/vis/a000000/a004800/a004851/`) | 200 [M] | `milkyway_2020_4k.exr` 36,436,668 and `hiptyc_2020_4k.exr` 21,251,204 downloaded [M]. Page sizes [S]: milkyway 4k/8k/16k/32k/64k = 34.7 MB / 130.9 MB / 413.9 MB / 1.4 GB / 3.7 GB; hiptyc 20.3 / 48.2 / 68.0 / 132.1 / 236.5 MB; starmap (both combined) 34.3 / 124.5 / 422.9 MB / 1.4 / 3.8 GB | ICRF/J2000 plate carrée, centred on 0h, RA increasing to the left; half-float linear EXR [S]. "milkyway" = map without Hipparcos/Tycho stars; "hiptyc" = bright-star foreground [S]. Maps are clipped at 1.0: Sirius sums to 4.70e-5 units·sr and Vega to 4.42e-5, and every star down to Altair peaks at 1.0 [M], so bright stars are not photometric |
| takram `three-atmosphere/assets/stars.bin` (npm) | in package [M] | 90,960 | 9,096 stars × 10 B: int16×3 direction, uint8 magnitude over [−2, 8], uint8 RGB [S]. The count equals the BSC5 count |

### 1.8 Moon: SVS 4720 "CGI Moon Kit"

Base `https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/`. The page was updated 2026-01-09; the newer colour map was made in December 2025 [S].

| File | HTTP | Size B | Pixels and encoding |
|---|---|---|---|
| `lroc_color_2k.jpg` (2025 map preview) | 200, downloaded [M][V] | 457,942 | 2048×1024 RGB, centred on 0° longitude [M][S] |
| `lroc_color_16bit_srgb_4k.tif` | HEAD 200 [M] | 61,891,324 | 4096×2048, 16-bit sRGB [S] |
| `lroc_color_16bit_srgb_8k.tif`, `_16k.tif`, `lroc_color.exr` | page [S] | 232.0 MB, 909.4 MB, 942.8 MB | EXR is linear float16 [S] |
| `lroc_color_poles_{1k.jpg,2k,4k,8k,16k}.tif` (2019 map) | 200 [M] | 139,068 / 3,339,438 / 13,095,388 / 50,641,970 / 187,004,094 | polar gaps filled from LOLA albedo; "optimized for aesthetics, not science" [S] |
| `ldem_3_8bit.jpg` | 200, downloaded [M] | 111,552 | 1024×512, 8-bit [M] |
| `ldem_4.tif` / `ldem_4_uint.tif` | 200 [M] | 4,153,352 / 2,076,866 | 1440×720. Float: km relative to 1737.4 km. uint16: half-metres relative to 1,727,400 m [S][M] |
| `ldem_16.tif` / `ldem_16_uint.tif` / `ldem_64.tif` | HEAD 200 [M] | 66,378,634 / 33,201,026 / 1,061,775,722 | 5760×2880 / 5760×2880 / 23040×11520 [S] |

takram's `MoonNode` expects exactly this uint16 DEM convention (`displacementScale = 65535·0.5/1727400`) [S]. Not tested.

### 1.9 Physics inputs

| File | Source | Size B |
|---|---|---|
| ASTM G173 spectrum | `https://raw.githubusercontent.com/pvlib/pvlib-python/main/pvlib/data/ASTMG173.csv` (NREL original blocked) | 57,708 [M] |
| CIE 1924 V(λ) | `http://www.cvrl.org/database/data/lum/vl1924e_1.csv` | 10,360 [M] |
| ISS photo EXIF | Commons API `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=50&gsrsearch=<query>&prop=imageinfo&iiprop=metadata%7Csize%7Curl` | 10 queries cached, `assets-cache/exif/q*.json` [M] |

### 1.10 Licences and credit lines (for CREDITS.md)

| Asset | Terms or credit as found | Tag |
|---|---|---|
| BMNG | "Anyone using or republishing Blue Marble: Next Generation please credit 'NASA Earth Observatory'". Produced by Reto Stöckli, NASA Earth Observatory (NASA GSFC) | [S] science.nasa.gov BMNG page |
| GIBS imagery (if used at build time) | "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS)." | [S] nasa-gibs.github.io/gibs-api-docs |
| Black Marble 2016 | SVS 30876 credits: Miguel Román (NASA GSFC, scientist), Joshua Stevens (SSAI, image processing); NASA Earth Observatory. Exact EO credit sentence not verified | [S] |
| VIIRS Blue Marble 2015 | SVS 30763: "Please give credit for this item to: NASA's Goddard Space Flight Center"; animator Amy Moran (Global Science and Technology, Inc.), visualizer Jesse Allen (SSAI); mission Suomi NPP | [S] |
| GEBCO_08 (served in the NASA BMNG collection) | GEBCO's own terms not read; not NASA-made (rule 2 decision) | [S] / unverified |
| SVS Deep Star Maps 2020 | "Please give credit for this item to: NASA/Goddard Space Flight Center Scientific Visualization Studio. Gaia DR2: ESA/Gaia/DPAC. Constellation figures based on those developed for the IAU by Alan MacRobert of Sky and Telescope magazine (Roger Sinnott and Rick Fienberg)." | [S] |
| SVS CGI Moon Kit | "Please give credit for this item to: NASA's Scientific Visualization Studio" (visualizer Ernie Wright; scientist Noah Petro; colour from the LRO LROC WAC Hapke-normalized mosaic; heights from LRO LOLA) | [S] |
| BSC5 (HEASARC) | NASA HEASARC table `heasarc_bsc5p`, `table_security = public`. The catalogue itself was compiled at Yale University Observatory (Hoffleit and Warren) [L] | [S] |
| HYG | CC BY-SA 4.0 (v3: CC BY-SA 2.5): not NASA, do not ship | [S] |
| @takram/three-atmosphere, three-geospatial | MIT [M] (package.json) | |
| Basis Universal transcoder (three/examples/jsm/libs/basis, 57,529 B js + 527,333 B wasm) | Apache-2.0 [S] README | |
| ktx2-encoder 0.6.0 (build tool) | MIT [M] | |
| `stbn.bin` (takram repo, git LFS) | not determined | unverified |

---

## 2. Resolution reality check

### 2.1 Ground footprint of one 1440p pixel (centre of image) [C] `tools/gsd.py` → `out/gsd.txt`

IFOV = 2·tan(FOV/2)/1440: 0.802 mrad at 60° and 0.372 mrad at 30°. "Across" is perpendicular to the line of sight; "along" is foreshortened.

| Off-nadir | Range km (340) | Emission at ground | 60° FOV across × along m | 30° FOV across × along m |
|---|---|---|---|---|
| 0° | 340 | 0° | 273 | 127 |
| 30° | 396 | 31.8° | 318 × 374 | 147 × 173 |
| 45° | 494 | 48.1° | 396 × 594 | 184 × 276 |
| 60° | 746 | 65.8° | 598 × 1,460 | 277 × 677 |
| 65° | 940 | 72.7° | 754 × 2,532 | 350 × 1,175 |
| 68° | 1,146 | 77.6° | 919 × 4,278 | 426 × 1,985 |
| 70° | 1,389 | 81.8° | 1,114 × 7,837 | 517 × 3,637 |
| 71.5° | 1,835 | 87.4° | 1,472 × 31,859 | 683 × 14,786 |

At nadir, 300 km gives 241 m / 112 m and 350 km gives 281 m / 130 m. The horizon is at 72.75° / 71.68° / 71.43° off nadir for 300 / 340 / 350 km [C].

### 2.2 Texel size of candidate maps at the equator (E-W at 51.6° in brackets) [C] `out/physics.txt`

| Width px | m/texel | Source |
|---|---|---|
| 2048 | 19,568 (12,155) | cloud_combined_2048 |
| 4096 | 9,784 (6,077) | Low-tier globe |
| 5400 | 7,421 (4,610) | BMNG 3x5400 |
| 8192 | 4,892 (3,039) | WebGL2 max texture here, per dossier 06 |
| 10800 | 3,711 | VIIRS 2015 cloud source |
| 13500 | 2,969 (1,844) | Black Marble 3 km |
| 21600 | 1,855 (1,152) | BMNG global |
| 81920 (GIBS L7) | 489 (304) | BMNG 500 m |
| 86400 | 464 (288) | BMNG A1–D2 tiles |
| 163840 (GIBS L8) | 245 | MODIS mask |
| 1,310,720 (GIBS L11) | 30.6 (19.0) | Landsat WELD |

### 2.3 Magnification (texel ÷ pixel footprint) at 340 km [C]

| View | 8192 map | 21600 map | 500 m tiles |
|---|---|---|---|
| Nadir, 60° FOV | 17.9× | 6.8× | 1.8× |
| Nadir, 30° FOV | 38.5× | 14.6× | 3.9× |
| 60° off-nadir, 60° FOV (across / along) | 8.2× / 3.4× | 3.1× / 1.3× | 0.8× / 0.3× |
| 70° off-nadir, 60° FOV | 4.4× / 0.6× | 1.7× / 0.24× | minified |

Anything above about 2× reads as blur (rule of thumb [L]). Conclusion: no single global texture can be sharp under the station, while 500 m data is sharp beyond about 45° off-nadir and only mildly soft at nadir.

### 2.4 Streaming numbers [C] `tools/tiles_glint.py` → `out/tiles_glint.txt`

Tiles are counted as containing land if any GEBCO-5400 land pixel falls inside.

| Level (512² tiles) | Tiles with land, \|lat\|<60° | \|lat\|<70° | whole globe | Resident, ground radius 650 km (lat 0 / 30 / 51.6) | 1000 km |
|---|---|---|---|---|---|
| L5 (9°, 1.96 km/px) | 358 of 560 | 425 | 556 of 800 | — | — |
| L6 (4.5°, 978 m/px) | 1,092 of 2,240 | 1,321 | 1,777 of 3,200 | 12 / 14 / 18 | 24 / 26 / 36 |
| L7 (2.25°, 489 m/px) | 3,475 of 8,640 | 4,408 | 6,054 of 12,800 | 32 / 42 / 50 | 68 / 76 / 106 |
| L8 (1.125°, 245 m/px) | 12,109 | 15,159 | 21,745 | — | — |

- **Why 650 km.** Ground radius 650 km ≈ 60° off-nadir, where 500 m texels stop being minified (§2.3).
- **Motion.** The nadir point moves 7.31 km/s, so a new L7 row (250 km) is needed every 34 s. Near the 51.6° turning latitude the track runs east at about 7.0 km/s over 156 km wide columns: a new column every 22 s. Rough load: about 0.2–0.4 tiles/s, roughly 12 KB/s of JPEG [C].
- **Time warp.** At ×1000 (`MAX_RATE` in `src/sim/world.ts:25`) the nadir point moves 7,300 km/s. Drop near-field tiles above about ×10 [C].
- **On-screen motion.** The nadir ground moves 1.185°/s on screen, which is 25.8 px/s (0.43 px per frame at 60 fps) with a 60° FOV and 55.6 px/s with 30° [C]. The 393 km footprint of a 60° FOV is crossed in 56 s [C].

### 2.5 Anti-blur measures (in order of value)

1. 500 m BMNG land tiles in a resident ring of 650–1000 km around nadir, built at build time from the A1–D2 files of one month [C].
2. Keep seasonal colour in the 8192 monthly maps. Apply the near-field tiles as high-frequency luminance detail: `detail = near / lowpass(near)`, multiplied onto the seasonal base. This way one near-field month does not fight the snow and greenness of the current month. Proposal, untested.
3. Relief normals from GEBCO_08 21600 (about 36 m height steps) with sun-angle shading. Without them, low sun shows no relief, because BMNG base has none baked in [V][C].
4. Clouds on a shell above the ground (parallax, §5) with procedural sub-km detail; the source alpha is 3.7 km per texel.
5. Anisotropic filtering 16 (dossier 06: effective here) and trilinear mips for the foreshortened horizon (along-track footprint is 1.5–32 km).
6. Aerial perspective lowers contrast toward the limb [V], so blur there is masked.

---

## 3. Delivery

### 3.1 KTX2 measured [M] (`lab/ktx/encode.mjs`, `tools/ktx_psnr.py`, page `pages/ktx-check.html`)

Encoder: npm `ktx2-encoder` 0.6.0. Inputs:
- `globe4096x2048`: BMNG July 21600 → 4096×2048 Lanczos.
- `crop2048`: 2048² full-resolution crop of the 21600 map (Europe and North Africa, x 11400–13448, y 1800–3848).

| Input | Mode | Bytes | Bits/texel (with mips) | Encode time | Render vs source (1:1 quadrant, WebGL2 backend) |
|---|---|---|---|---|---|
| crop2048 | ETC1S q128, mips, sRGB | 553,316 | 1.06 | — | 34.05 dB, mean abs 3.52, p99 16. Blocky, muted greens [V] |
| crop2048 | UASTC + zstd, mips | 4,430,928 | 8.45 | 26.5 s | 48.16 dB, mean abs 0.63, p99 3. Looks identical [V] |
| globe4096×2048 | ETC1S | 551,404 | 0.53 | — | — |
| globe4096×2048 | UASTC + zstd | 4,403,414 | 4.20 | 29 s | — |

- **Files.** KTX2 vkFormat 0, 12–13 mip levels; supercompression 1 (BasisLZ) for ETC1S and 2 (zstd) for UASTC [M].
- **Transcode targets here** (SwiftShader, WebGPURenderer on the WebGL2 backend): ETC1S → `RGB_ETC2` (37492), UASTC → `RGBA_ASTC_4x4` (37808) [M]. Desktop BC7 targets were not observed.
- **Orientation.** KTX2 textures are not flipped: row 0 is at v = 0. TextureLoader images are flipped [M].
- **Encode time.** UASTC+zstd took 26.5 s for 2048² (4.2 MP) and 29 s for 4096×2048 (8.4 MP) on this 4-core VM [M]. Time grew much less than the pixel count, so a fixed overhead dominates and the cost of a 21600×10800 encode cannot be extrapolated from these two points; it was not measured.

### 3.2 Size estimates from the measured bits per texel [C]

| Texture | UASTC + zstd (4.2–8.45 bpt) | ETC1S (0.53–1.06 bpt) | JPEG source |
|---|---|---|---|
| 8192×4096 colour | 17.6–35.4 MB | 2.2–4.4 MB | WMS 8192 JPEG 2.37 MB [M] |
| 12 months at 8192 | 211–425 MB | 27–53 MB | — |
| 21600×10800 colour | 122–246 MB | 15–31 MB | 21.1 MB |
| One L7 tile 512² | 138–277 KB | 17–35 KB | 9.5–39.5 KB (GIBS samples) [M] |
| 3,475 land L7 tiles | 480–960 MB | 60–120 MB | about 35–140 MB (mid estimate about 100 MB) |

GPU memory with full mip chain (×4/3) [C]:

| Format | Bytes/texel | 8192×4096 | 4096×2048 | 512² |
|---|---|---|---|---|
| RGBA8 (JPEG or PNG decoded) | 4 | 178.9 MB | 44.7 MB | 1.40 MB |
| RG8 | 2 | 89.5 MB | 22.4 MB | 0.70 MB |
| BC7 / ASTC4x4 / R8 (UASTC, ETC1S with alpha) | 1 | 44.7 MB | 11.2 MB | 0.35 MB |
| BC1 / ETC2 RGB (ETC1S without alpha) | 0.5 | 22.4 MB | 5.6 MB | 0.17 MB |

### 3.3 Earth texture set per tier [C]

PROMPT §14 budgets: Ultra 3 GB, High 1.5 GB, Medium 700 MB, Low 300 MB, VR 1 GB.

| Tier | Colour (2 months resident for blending) | Night | Clouds | Height/normal | Near tiles | Earth total GPU |
|---|---|---|---|---|---|---|
| Ultra / High | 8192 ETC1S + mask in alpha, 2 × 44.7 MB | 8192 R8 44.7 | 8192 R8 44.7 | 8192 R8 height (normals in shader) 44.7 | L7: 50–106 × 1.40 MB RGBA8 = 70–148 MB | 290–370 MB |
| Medium / VR | 8192 ETC1S without alpha, 2 × 22.4 MB | 4096 R8 11.2 | 4096 R8 11.2 | 4096 R8 11.2 | L6: 18–36 × 1.40 MB = 25–50 MB | 105–130 MB |
| Low | 4096 ETC1S, 2 × 5.6 MB | 4096 ETC1S 5.6 | 2048 R8 2.8 | none | none | about 20 MB |

Download for the full set is roughly 27–53 MB (12 months ETC1S) + about 100 MB (one month of L7 JPEG land tiles) + a few MB each for night, clouds and height. That is about 140–180 MB, inside the 1 GB site and 100 MB per-file limits of PROMPT §18 (line 495 on 2026-12-07) if the near field stays as tiles [C].

### 3.4 Build pipeline (no runtime fetches, rule 8)

1. `curl -A "Mozilla/5.0"` each source from §1 into a build cache. Record SHA-256 and the credit line.
2. Resample with Lanczos in linear light where colour is averaged. Pack the water mask (`bath<255` from GEBCO 21600) into alpha.
3. Encode with ktx2-encoder or basisu: ETC1S q128 for colour, UASTC+zstd where §3.1 quality is needed.
4. Copy `three/examples/jsm/libs/basis/basis_transcoder.{js,wasm}` into the site and point `KTX2Loader.setTranscoderPath()` at it.
5. Show the Earth within about 1 s with a 4096 ETC1S file (0.55 MB) loaded first, then the 8192 file, then near tiles.

---

## 4. Atmosphere

### 4.1 Options

| Option | State | Verdict |
|---|---|---|
| three r187 built-ins | `examples/jsm/objects/Sky.js` / SkyMesh = Preetham analytic skydome [S] | ground-only model; unusable from orbit |
| Bruneton "Precomputed Atmospheric Scattering" (Bruneton and Neyret 2008; Bruneton's 2017 reimplementation) [L] | 4D scattering LUT; works from any altitude including space [L]; LUT precompute cost at start | core of takram |
| Hillaire 2020 (EGSR) | small per-frame LUTs (transmittance, multiple scattering, sky-view, aerial-perspective froxels) built for ground and flight views; space views need per-pixel raymarching [L] | its multiple-scattering LUT is inside takram; an own implementation was not prototyped |
| @takram/three-atmosphere `/webgpu` 0.19.1 | "Bruneton's Precomputed Atmospheric Scattering … uses the 4D scattering LUT … higher-order scattering is computed using the multiple scattering LUT proposed in Sébastien Hillaire's … It also performs raymarching of scattered light between the camera and scene objects by default, which completely eliminates artifacts due to floating-point precision" [S] takram WEBGPU.md | **use, with patches** |

### 4.2 takram package state [M][S]

| Item | Value |
|---|---|
| Versions (npm `latest`, 2026-12-07) | three-atmosphere 0.19.1 (published 2026-05-06), three-geospatial 0.9.1, three-clouds 0.7.6 [M] |
| Licence | MIT, all three [M] |
| Declared peer dependencies | three-atmosphere: `three >=0.170.0`, `react >=19.0`, `@react-three/fiber >=9.0.4`, `@react-three/drei >=10.0.2`, `@react-three/postprocessing >=3.0.4`, `postprocessing >=6.36.7`. three-geospatial: `three >=0.170.0`, `react >=19.0`, `@react-three/fiber >=9.0.4` [M] (package.json). CHANGELOG 0.18.0 and the WebGPU docs say the `/webgpu` entry needs `three >= 0.182.0` [S]. Installed here with `npm install --legacy-peer-deps` [M] |
| Real imports of the WebGPU entry | `three`, `three/webgpu`, `three/tsl`, `three/src/nodes/core/NodeUtils.js`, `three/examples/jsm/csm/CSMShadowNode.js`, `three/addons/loaders/EXRLoader.js`, plus its own files. No React, no postprocessing, no float16, no tiny-invariant [M] |
| Files to vendor | three-atmosphere `build/webgpu.js` 115,815 B + `build/shared2.js` 1,584 B; three-geospatial `build/webgpu.js` 57,664, `index.js` 41,893, `shared.js` 305, `shared2.js` 1,333, `shared3.js` 8,139 [M] |
| Exports used | `AtmosphereContext`, `AtmosphereLight`, `AtmosphereLightNode`, `aerialPerspective`, `skyBackground`, `SkyNode`, `SunNode`, `MoonNode`, `StarsNode`, `skyEnvironment`, `getSolarLuminance`, … (29 exports); three-geospatial `/webgpu`: `TemporalAntialiasNode`, `LensFlareNode`, `stbnTexture`, … (69 exports) [M] |
| Backends | WebGPU and WebGL2 (`forceWebGL`), both rendered here [M][V] |
| LUTs | computed on the GPU at runtime after the first frame. 4 `update` events took 0.33–0.60 s in SwiftShader [M] |
| Runtime downloads (unpatched) | `https://media.githubusercontent.com/media/takram-design-engineering/three-geospatial/eac103980f20c0956f2d3215833e73514be08462/packages/atmosphere/assets/stars.bin` and `.../9627216cc50057994c98a2118f3c4a23765d43b9/packages/core/assets/stbn.bin` (1,048,576 B = 128×128×64 R8) [M] `tools/netlog.cjs` |
| takram three-clouds | GLSL / postprocessing only. README: "WebGPU is not supported"; plans to "support rendering views from space" [S]. Not usable |

### 4.3 What breaks on r187 and the patches (as applied here)

- **Struct layout.** From three r185, TSL `struct()` returns a Proxy without `.layout`. takram ≤0.19.1 then fails at import with `Cannot read properties of undefined (reading 'name')`. Shimming only that gives the next error, `Unsupported layout type: [object Function]` [M]. The struct patch below fixes both; on three 0.184.0 the unpatched entry loads [M].
- **luminanceScale** is compiled in as a constant (`P(T)`, 1.3207e-5 ≈ pre-exposure at EV100 15.95) [M]. Patching it to `uniform` lets the app's exposure drive the sky at runtime. Checked: `ls=3, exp=1` against `ls=1, exp=3` gives mean abs 1.98/255, which is grain; `ls=1, exp=1` against `exp=3` gives 32.9/255 [M].
- **Local assets.** Change the two default URLs, then confirm with `tools/netlog.cjs` that "(no non-local requests)" is reported [M]. With `raymarchScattering = false`, `stbn.bin` is not requested at all [M].
- **Light registration.** `renderer.library.addLight(AtmosphereLightNode, AtmosphereLight)` still works in r187 but warns. It now just calls `AtmosphereLight.registerNode(AtmosphereLightNode)` [S] (`NodeLibrary.js:139–143`). `TempNode` deprecation warnings appear too [S].

Patch as run (`out/takram-r187-struct+lumscale.patch`; hunk headers, timestamps and unchanged context lines trimmed, changed lines verbatim). After it, Node imports the `/webgpu` entry on three 0.187.0 with 29 exports [M]:

```diff
--- three-atmosphere/build/webgpu.js.orig
+++ three-atmosphere/build/webgpu.js
-    layer0: Re.layout.name,
-    layer1: Re.layout.name
+    layer0: (Re.layout ?? Re).name,
+    layer1: (Re.layout ?? Re).name
-  rayleighDensity: te.layout.name,
+  rayleighDensity: (te.layout ?? te).name,
-  mieDensity: te.layout.name,
+  mieDensity: (te.layout ?? te).name,
-  absorptionDensity: te.layout.name,
+  absorptionDensity: (te.layout ?? te).name,
-        luminanceScale: P(T),
+        luminanceScale: this.luminanceScaleUniform = O(T),
--- three-geospatial/build/webgpu.js.orig
+++ three-geospatial/build/webgpu.js
 function Je(s) {
   if (typeof s == "string")
     return s;
+  if (s.isStructTypeNode === true)
+    return s.name;
   if ("layout" in s && s.layout instanceof Os) {
```

`P` and `O` are the build's local names for TSL `float` and `uniform`. The uniform is then available as `atmosphereContext.luminanceScaleUniform` [M]. Local-asset patch as run (`out/takram-local-assets.patch`):
- `three-geospatial/build/shared2.js`: `_ = \`https://media.githubusercontent.com/.../packages/core/assets/stbn.bin\`` → `_ = "/cache/takram/stbn.bin"`
- `three-atmosphere/build/shared2.js`: `d = \`https://media.githubusercontent.com/.../packages/atmosphere/assets/stars.bin\`` → `d = "/atm/node_modules/@takram/three-atmosphere/assets/stars.bin"`

In the app, use `import.meta.env.BASE_URL` paths (the site lives under a sub-path). Setting `stbnTexture.url` at runtime does not work: `.sample()` clones the node and `clone()` resets `url` to the default [S], and the request log still showed the remote fetch [M].

### 4.4 Renders made here (640×360 or 1280×720; ACES; `pages/takram-leo.html?...`)

| Shot | Setup | What it shows |
|---|---|---|
| `shots/takram_dbg_mode_plain_unlit_1.png` | unlit Earth mesh | geometry and texture mapping correct [V] |
| `shots/takram_dbg_plain3.png` | lit after waiting for LUTs | lit Earth. Frames before the 4th LUT update are black [M][V] |
| `shots/takram_ap_cmp.png` | WebGL2 (reversed depth off) vs WebGPU | identical [V] |
| `shots/takram_r187_final_sheet.png` | backends × views | mean abs 0.0215/255 (sunset view) and 1.98/255 (day view, STBN grain) [M] |
| `shots/takram_ap_exp_cmp.png`, `takram_leo_r187p_webgl_ap.png` | tone-mapping exposure 8 vs 3 | 8 gives milky haze. 3 (≈ EV100 14.4 with the default luminanceScale) looks right [V][C] |
| `shots/takram_limb_cmp.png` | AP only, Sun −14° / −19° | space above the limb stays black without `skyBackground()` [V] |
| `shots/takram_apbg_sheet.png` | AP + `skyBackground()` | Sun −14°: disc above the limb, blue band over orange; −19°: thin red and blue band; day over Libya: blue limb haze [V] |
| `shots/takram_localassets.png` | patched local assets, Sahara, Sun 25° | renders normally with no remote requests [M][V]. Single-frame STBN stipple visible |
| `shots/takram_rm_sheet.png`, `shots/takram_rm_limb_zoom.png` | `raymarchScattering` true vs false | day: same picture, rm=1 grainy and rm=0 smooth (mean abs 1.96). Sunset limb: rm=1 has a more saturated red band (213,125,128 vs 166,106,123 at the same pixel) [M][V] |

### 4.5 Integration recipe for this app

The lab used ECEF world axes with translation only; the rotation step below follows takram's docs [S] and has not been run in the app.

Excerpt of `pages/takram-leo.js` as run (three 0.187.0, both backends; lines 56–57, 64–69, 77–78, 91, 96–101, 106–110, 113–116 and 123–139 verbatim, other lines omitted where marked `// …`):

```js
  const renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL: q.get('r') === 'webgl', reversedDepthBuffer: q.get('rev') !== '0' })
  await renderer.init()
  // …
  const camera = new PerspectiveCamera(num('fov', 60), W / H, 100, 2e7)
  const atmosphereContext = new AtmosphereContext()
  atmosphereContext.camera = camera
  if (q.has('rm')) atmosphereContext.raymarchScattering = q.get('rm') === '1'
  renderer.contextNode = context({ ...renderer.contextNode.value, getAtmosphere: () => atmosphereContext })
  renderer.library.addLight(AtmosphereLightNode, AtmosphereLight)
  // …
  const camECEF = up.clone().multiplyScalar(A + alt) // spherical approximation of the geodetic position is enough here
  atmosphereContext.matrixWorldToECEF.value.makeTranslation(camECEF.x, camECEF.y, camECEF.z)
  // …
  atmosphereContext.sunDirectionECEF.value.copy(sun)
  // …
  const scene = new Scene()
  if (q.get('bg') === '1') {
    const bg = skyBackground()
    if (local) bg.starsNode.data = '/atm/node_modules/@takram/three-atmosphere/assets/stars.bin'
    scene.backgroundNode = bg
  }
  // …
  const earth = new Mesh(ellipsoidGeometry(num('seg', 720), num('seg', 720) / 2), (q.get('unlit') === '1' ? new MeshBasicNodeMaterial({ map: tex }) : new MeshStandardNodeMaterial({ map: tex, roughness: 1, metalness: 0 })))
  earth.position.copy(camECEF).negate()
  scene.add(earth)
  const light = new AtmosphereLight()
  scene.add(light, light.target)
  // …
  const passNode = pass(scene, camera, { samples: 0 })
  const pipeline = new RenderPipeline(renderer)
  if (mode === 'pass') pipeline.outputNode = passNode
  else pipeline.outputNode = aerialPerspective(passNode.getTextureNode('output'), passNode.getTextureNode('depth'))
  // …
  let lutUpdates = 0
  atmosphereContext.lutNode.addEventListener('update', () => { lutUpdates++ })
  if (mode !== 'plain' || q.get('unlit') !== '1') {
    draw()
    const tl = performance.now()
    while ((lutUpdates < 4 || atmosphereContext.lutNode.updating) && performance.now() - tl < num('lutwait', 120000)) {
      await new Promise((r) => setTimeout(r, 50))
    }
    window.__lut = { updates: lutUpdates, ms: Math.round(performance.now() - tl) }
  }
  // Runtime exposure through takram's luminanceScale (needs the lab patch that turns it into a uniform)
  if (q.has('ls')) {
    const u = atmosphereContext.luminanceScaleUniform
    if (!u) throw new Error('luminanceScaleUniform missing: lab patch not applied')
    window.__ls0 = u.value
    u.value = u.value * Number(q.get('ls'))
  }
```

Notes on this excerpt:
- The `bg.starsNode.data` line had no effect: the remote file was still requested until the constants were patched (§4.3).
- `window.__lut.ms` was 325, 548 and 601 ms in three runs [M].

App mapping. The app renders camera-relative: `engine.ts` places the station root at `−stationCom − rig.lifPosition` (line 231) and the sky's Earth centre at `−(world.station.position + rig.lifPosition)` (line 262). So the world origin is the camera, world axes are LIF = ECI axes, and units are metres (`R_EARTH_EQ = 6378137.0` in `src/core/constants.ts`) [S].

1. Each frame, `matrixWorldToECEF = M4(eciToEcefMatrix(jd)) · translation(world.station.position + rig.lifPosition)`. The lab confirmed takram works in metres [M]; the rotation part is untested.
2. `sunDirectionECEF = eciToEcef(world.sunDirection, jd)`. Set `matrixECIToECEF` from `eciToEcefMatrix(jd)` for the stars, and `moonDirectionECEF = eciToEcef(world.moonDirection, jd)` for the Moon.
3. `luminanceScaleUniform.value = exposureFromEv100(ev100)` with `toneMappingExposure = 1`. This gives the sky the same pre-exposure as the app's lights. Evidence that sky and AtmosphereLight-lit ground scale together: `ls=3, exp=1` against `ls=1, exp=3` differs by mean abs 1.98/255, which is STBN grain [M].
4. Far pass: Earth mesh, cloud shell, stars, Moon and `skyBackground()`, all with AP. Near pass: the station, without AP. Clamp to `LUMINANCE_LIMIT` after AP.
5. Hide the first frames until the 4th LUT `update` event, or render a black limb for the first 0.3–0.6 s.
6. `AtmosphereLight.indirect` must be off when an environment map is used (takram docs) [S]. Earthshine on the station should come from the app's own model (§6.4), not from takram.

### 4.6 Limb, terminator, orbital sunrise, Earth's shadow, aerial perspective

| Feature | Source of truth | Status here |
|---|---|---|
| Thin blue limb, orange/red layer at sunset | `skyBackground()` | seen [V] |
| Terminator reddening on the ground | AtmosphereLight transmittance on the Earth material + AP | seen at Sun −14° [V] |
| Earth's shadow on the atmosphere (sunset band in eclipse) | sky LUTs | Sun −19° gives a thin red/blue band [V] |
| Aerial perspective haze over the day side | `aerialPerspective()` | a strong blue-white veil at low sun [V]; tune against photos at EV ≈ 14.7 |
| Orbital sunrise and sunset timing | geometry | disc 8–27 s; tangent ray 50 → 0 km in 21–69 s (§6.7) |
| Refraction flattening of the setting Sun | not in takram: no "refract" in its builds or README [M] | not modelled; optional |

---

## 5. Other phenomena: numbers and technique

| Element | Numbers | Technique |
|---|---|---|
| Ocean sun glint | Cox–Munk isotropic σ² = 0.003 + 0.00512·U [L]; water Fresnel at normal incidence 0.0205. Sun and view at zenith, peak luminance at the surface [C] `out/tiles_glint.txt`: U 0.5 m/s 38,865 cd/m²; 2 → 16,321; 5 → 7,556; 7 → 5,564; 10 → 3,987; 15 → 2,708. At the top of the atmosphere about ×0.74 (assumed τ = 0.15 both ways). The 1/e radius on the ground from 340 km is 51–209 km. ISS "Sunglint" photo at EV100 16.26 [M] | Specular lobe only where the water mask says water: Beckmann with m² = σ². In three's GGX use α ≈ σ, i.e. roughness ≈ √σ ≈ 0.44 at U = 7 (approximate mapping) [C]. Optional wind map |
| Cloud parallax | apparent shift = h·tan(emission). 10 km cloud at 30° / 45° / 60° / 65° / 70° off-nadir: 6.2 / 11.2 / 22.3 / 32.1 / 69.6 km; 2 km cloud: 1.2…13.9 km [C]. At 60° off-nadir 22 km is about 15 px | Clouds on a separate shell (2–8 km) intersected per pixel, not painted on the ground. Optional relief from cloud brightness |
| Cloud shadows | offset = h·tan(z_sun). 10 km cloud at z 30° / 60° / 75° / 85°: 5.8 / 17.3 / 37.3 / 114 km [C] | Sample cloud alpha where the ground point's sun ray crosses the shell |
| Volumetric vs layered clouds | takram three-clouds does not do WebGPU or space views [S] | Layered shell(s) plus parallax and shadow; volumetric only for close-up storm tops (out of scope) |
| Cloud alpha source | `tools/cloud_alpha.py` on VIIRS 2015 vs BMNG July: model `C = B(1−a) + 0.85a` in linear light, a scaled by (1 − 2·saturation). Results: no-data 1.0%; area with a>0.2 51.8%, >0.5 36.9%, >0.8 20.4%; mean 0.370; recomposite error 9.93/255 [M]. Good over oceans and mid-latitudes; fails over Antarctica, Greenland and sea ice (snow read as cloud) and leaves faint glint and swath stripes in the tropics [V] `out/clouds/prev_*.jpg` | Ship 8192×4096 R8. Clamp alpha to 0 where BMNG is snow or ice, or replace \|lat\|>60° with `cloud_combined_2048` |
| City lights | Black Marble 2016 grey (lights only, clipped cores). ISS city photos median EV100 0.2 → clip luminance 1.2·2^0.2 = 1.38 cd/m² [M][C], so map full value to about 1.4–2 cd/m² and tune. 2016 lights exceed 1982–86 extent [L] | Emissive texture on the night side, fading through the terminator (sun elevation at the ground < −6°). Warm tint (sodium/mercury mix [L]). Optionally drop dim pixels to mimic the 1980s |
| Lightning | global about 44 flashes/s [L]. The visible disc is 2.53% of Earth, so about 1 flash/s in view, mostly tropical land in the evening [C from L]; flashes 0.2–0.5 s with several strokes [L] | Random emissive blobs inside cloud alpha on the night side, 10–20 km wide, flickering |
| Airglow | zenith 557.7 nm about 100–250 R [L]. 1 R at 557.7 nm = 1.933e-7 cd/m² [C] `out/physics2.txt`. Limb path through a 90–100 km shell ×51 gives 9.8e-4 to 2.5e-3 cd/m² [C]. That is 4–11% of clip at EV100 −5.7 (ISS airglow photo median [M]) and 0.2% at EV100 0 [C] | Thin emissive shell at 90–100 km (green) seen tangentially. Optional faint red 630 nm layer higher up (1 R = 4.54e-8 cd/m²) [C][L] |
| Aurora | IBC I–IV = 1, 10, 100, 1000 kR at 557.7 nm [L] → 1.9e-4 … 0.19 cd/m² [C]. ISS aurora photo median EV100 −3.1 (clip 0.14 cd/m²) [M][C]. Curtains from about 100 km (green) to 200–400 km (red) [L]; a 51.6° orbit reaches about 60° geomagnetic latitude in the southern Indian Ocean [L] | Emissive curtains (2–3 noise-animated sheets) along a geomagnetic band; the station can fly through the red tops |
| Sun disc | 0.5329° at 1 AU = 12.8 px at 60° FOV (25.6 at 30°). Mean 1.952e9 cd/m², centre 2.440e9 with linear limb darkening u = 0.6 [C]. Pre-exposed: 61,116 (mean) / 76,395 (centre) at EV 14.7; half float (65,504) is exceeded by the centre below EV100 14.92 and by the mean below 14.60 [C] | Analytic disc in the far pass, clamped. Glare and flare as a separate camera term scaled by 132,600 lx × exposure × visibility. takram `SunNode.angularRadius` default 0.004675 rad (1 AU value is 0.004650) [S] |
| Moon | 0.5° disc; full Moon 0.327 lx; disc 5,095 cd/m² [C]. Photos of the Moon over the limb, median EV100 13.3 [M] | Sphere with LROC colour (Hapke-normalized), normals from `ldem_4`, Lommel–Seeliger/Hapke shading scaled so phase 0 gives V = −12.74 |
| Stars | Faintest V reaching ≥1% / ≥50% of the clip luminance (one star, pointSize 1, 60° FOV on 1440p) [C] `tools/star_visibility.py`: EV 15: −5.0 / −9.2 (none); EV 13: −3.5 / −7.7 (none); EV 10: −1.2 / −5.5 (Sirius only, faint); EV 6: 1.8 / −2.4; EV 3: 4.1 / −0.2; EV 0: 6.3 / 2.1; EV −3: 8.6 / 4.3; EV −6: 10.8 / 6.6. pointSize 2 makes every limit 1.5 mag brighter; 30° FOV makes it 1.7 mag fainter. Whether 1% of clip is visible depends on the tone curve and display (not checked) | BSC5 points with flux conservation. takram `StarsNode` sets luminance = `10^(−0.4(m + 2.5·log10(Ω·4.25e10)))·108000` cd/m² × `luminanceScale` × colour × `intensity`, where Ω = (pointSize · 2/(viewport height · projection[1][1]))² is the solid angle of the point's square [S] (`build/webgpu.js`). That is physical when `intensity = 1` (default 1000) |
| Milky Way | SVS milkyway map scaled with the star calibration (assumption): sky mean 21.3 mag/arcsec² (3.3e-4 cd/m²), median 22.1, p99 19.2 (2.4e-3 cd/m²) [C]. The p99 is 9% of clip at EV −5.5 and invisible at EV 0 [C] | 4096×2048 8-bit texture with scale K; tune K against EV −5.5 photos |

---

## 6. Physical quantities

### 6.1 Sun [C] `tools/physics.py` → `out/physics.txt`

| Quantity | Value |
|---|---|
| ASTM G173 extraterrestrial integral, 280–4000 nm | 1,347.9 W/m² (file total 1,366.1) |
| Luminous efficacy of sunlight above the atmosphere | 97.43 lm/W |
| Illuminance at 1 AU, TSI 1361 W/m² | **132,604 lx** (takram implies 132,542 lx [M]) |
| Perihelion (early January) / aphelion (early July) | 137,149 lx, 1,408 W/m² / 128,281 lx, 1,317 W/m² |
| Angular diameter, perihelion / 1 AU / aphelion | 0.5420° (32.52′) / 0.5329° (31.97′) / 0.5241° (31.45′) |
| Solid angle at 1 AU | 6.7943e-5 sr |
| Mean disc luminance / centre (u = 0.6) | 1.952e9 / 2.440e9 cd/m² |
| Illuminance of a V = 0 star | 2.622e-6 lx (m = 13.95 − 2.5·log10 E) |

### 6.2 Moon [C]

| Phase angle | 0° | 30° | 60° | 90° | 120° |
|---|---|---|---|---|---|
| V | −12.73 | −11.95 | −11.12 | −10.13 | −8.78 |
| Illuminance, lx | 0.324 | 0.158 | 0.073 | 0.030 | 0.0085 |

Full Moon (V = −12.74): 0.327 lx; mean disc luminance 5,095 cd/m².

### 6.3 Stars and diffuse sky [C]

- **Total starlight.** All HYG stars give 4.109e-4 lx, equal to a single star of V −5.49. Sirius alone gives 9.88e-6 lx. The integer-magnitude bins 6 and 7 contribute most (6.56e-5 lx each), then 5 (5.39e-5) and 8 (4.51e-5); bins 10–12 together add 0.4% (`out/physics.txt`).
- **SVS map calibration** (`tools/starmap_calib2.py`). 2,971 isolated unsaturated stars with 4.5 ≤ V ≤ 7 and |dec| < 60° give U0 = 2.162e-4 map units·sr per V = 0 star (16–84%: 1.34e-4…2.8e-4), so K = 0.01213 cd/m² per map unit. hiptyc total: 3.73e-4 lx (V −5.38, consistent with HYG). The milkyway map at the same K gives 4.17e-3 lx; whether both maps share one scale is an assumption.
- **Point-star luminance when all flux lands in one pixel** (`out/physics2.txt`). Pixel solid angle is 6.43e-7 sr at 60° FOV and 1.385e-7 sr at 30°. Clip luminance = 1.2·2^EV100.

| V | L_eq 60° FOV cd/m² | % of clip at EV 15 | EV 3 | EV 0 | EV −3 | EV −6 |
|---|---|---|---|---|---|---|
| −1.44 (Sirius) | 15.4 | 0.039 | 160 | 1,280 | 10,200 | 81,900 |
| 0 | 4.08 | 0.010 | 42.5 | 340 | 2,720 | 21,700 |
| 2 | 0.646 | 0.0016 | 6.7 | 53.9 | 431 | 3,450 |
| 4 | 0.102 | 0.00026 | 1.07 | 8.5 | 68.3 | 546 |
| 6 | 0.0162 | 0.00004 | 0.17 | 1.35 | 10.8 | 86.6 |

At 30° FOV every value is ×4.64. Sun-lit exposures (EV ≥ 13) keep every star below 0.04% of clip, which matches PROMPT §7.3 ("при экспозиции под освещённую Солнцем станцию звёзд не видно"). Stars appear progressively as the exposure adapts in Earth's shadow; limiting magnitudes per EV are in the §5 table (`out/star_visibility.txt`).

### 6.4 Earthshine [C] `tools/earthshine.py`, `tools/earthshine_tilt.py`

The Earth is treated as a Lambertian sphere with uniform top-of-atmosphere reflectance ρ, integrated over the visible cap.

Nadir-facing plate with the Sun overhead: view factor F = (R/(R+h))² = 0.9121 / 0.9012 / 0.8986 at 300 / 340 / 350 km. The table below assumes uniform cap radiance ρ·E_sun/π (`out/physics.txt`); the cap quadrature further down gives 0.3% less.

| ρ (scene) | 0.06 ocean | 0.15 land | 0.30 global | 0.35 desert | 0.6 thick cloud | 0.8 bright cloud or snow |
|---|---|---|---|---|---|---|
| E at 340 km, lx | 7,170 | 17,926 | 35,852 | 41,828 | 71,705 | 95,606 |
| Ground luminance seen from orbit (ρ·E_sun/π), cd/m² | 2,533 | 6,331 | 12,663 | 14,773 | 25,325 | 33,767 |

Normalized nadir illuminance g(z) = E/(ρ·E_sun) at 340 km against the solar zenith angle at the sub-satellite point, from cap quadrature in `tools/earthshine.py` (`out/earthshine.txt`; each cap element lit by its own local solar zenith). g(0) = 0.8984 is 0.3% below the uniform-radiance view factor F = (R/(R+h))² = 0.9012, because even with the Sun at the sub-satellite zenith the cap edge is lit at up to 18.3° solar zenith. This is the table to use in `engine.ts`:

| z | 0 | 30 | 60 | 75 | 85 | 90 | 95 | 100 | 105 | ≥108 |
|---|---|---|---|---|---|---|---|---|---|---|
| g(z) | 0.8984 | 0.7781 | 0.4492 | 0.2325 | 0.0803 | 0.0180 | 0.0020 | 0.00023 | ~0 | 0 |

The app model `0.3·0.9·max(0, cos z)` matches g(z)·ρ within 3% up to z = 85°. It drops to 0 at 90°, while the true value there is still 716 lx [C].

Illuminance against surface orientation θ (angle between the surface normal and nadir), relative to the nadir-facing value:

| θ | 0 | 30 | 60 | 90 | 120 | 150 | 180 |
|---|---|---|---|---|---|---|---|
| z = 0 | 1.000 | 0.873 | 0.614 | 0.336 | 0.114 | 0.007 | 0 |
| z = 60 | 1.000 | 0.913 | 0.667 | 0.378 | 0.135 | 0.009 | 0 |
| Current app (directional + 0.15 ambient) | 1.150 | 1.016 | 0.650 | 0.150 | 0.150 | 0.150 | 0.150 |

- **Simple fit.** E(θ) ≈ a·max(0, cos θ) + b·(1 + cos θ)/2, with a = 0.388 and b = 0.588 at z = 0, and a = 0.310 and b = 0.691 at z = 60.
- **Agreement with dossier 07.** Dossier 07's closed-form cap gives 33% of the facing value at 90° and 11% at 120° (0.301 and 0.102 of 0.8985), matching this table. Dossier 07 measured the analytic cap `environmentNode` equal to a PMREM reference and a plain `HemisphereLight` as wrong, so the cap environment is the primary method.
- **Fallback mapping to three.js.** At z = 0 the fit error is at most 0.042 of the nadir value (at θ = 90°). Surfaces facing away from the Earth get too much: at 150° the fit gives 0.039 where the cap gives 0.007. The b term is a `HemisphereLight` with a black sky and ground colour = earthshine; the a term is a DirectionalLight from nadir.
- **Orientation of the sunward and anti-sun sides.** For a vertical surface facing the sunward or anti-sun horizon at z = 60, E is 6,757 / 5,236 lx (ρ = 0.3) [C].

### 6.5 Luminance and EV100 targets

Formula: EV100 = log2(L·100/12.5) for mid-grey average luminance; pre-exposure = 1/(1.2·2^EV100) [C].

| Scene | L cd/m² | EV100 [C] | ISS photo EXIF, Commons [M] `out/exif_ev.txt` |
|---|---|---|---|
| 18% grey card in full sun | 7,598 | 15.89 | — |
| White MLI or paint (0.8) in full sun | 33,767 | 18.04 | — |
| Day Earth, ocean, Sun overhead | 2,533 | 14.31 | day Earth observation n=46, median 14.7 (sunlit shots 12.3–17.6) |
| Day Earth, cloud 0.7 | 29,546 | 17.85 | Sahara n=41, median 15.0 (13.0–16.9) |
| Sunrise / sunset limb | — | — | n=5, medians 12.6 / 14.0 |
| Moon over the limb | — | — | n=17, median 13.3 |
| Night city at 1 cd/m² | 1 | 3.00 | city lights n=44, median 0.2 (−6.9…3.2) |
| Suburb 0.05 cd/m² | 0.05 | −1.32 | — |
| Earth under full Moon (ρ = 0.3) | 0.031 | −2.00 | aurora n=42, median −3.1 (−6.4…0) |
| Airglow limb / dark sky (22 mag/arcsec²) | 2e-4 | −9.29 | airglow n=42, median −5.7 (−8.6…−0.7); Milky Way n=4, median −5.5 |

EV100 of a photo = log2(N²/t) − log2(ISO/100). Example from the list: "ISS-62 City lights at the intersection of Europe and Asia.jpg", Nikon D5, 1 s, f/1.4, ISO 6400 → −5.03 [M]. These are 2010s ISS photos at about 400 km; the photographer's choice adds ±1–2 EV.

### 6.6 Dynamic range [C]

| Pair | Ratio | Stops |
|---|---|---|
| Sun disc mean / white MLI in sun | 1.95e9 / 33,767 | 15.8 |
| White MLI in sun / dark paint (0.05) in earthshine over ocean (114 cd/m²) | 296 | 8.2 |
| Bright cloud / ocean (day Earth) | 33,767 / 2,533 | 3.7 |
| City 1 cd/m² / Earth under full Moon | 32 | 5.0 |
| Sun disc / dark sky 1.8e-4 cd/m² | 1.1e13 | 43.3 |
| Exposure adaptation range: EV100 18 (white MLI) → −7 (stars, airglow) | | 25 |

### 6.7 Orbit (circular orbit, R_eq for altitude, J2 node rate) [C] `out/physics.txt`, `out/sunset.txt`

| h km | Period min | rev/day | v km/s | ground speed km/s (relative to rotating Earth at equator) | node drift °/day | Earth angular radius (dip) | horizon arc km | slant range to horizon km | visible fraction of Earth |
|---|---|---|---|---|---|---|---|---|---|
| 300 | 90.52 | 15.91 | 7.726 | 7.378 (7.099) | −5.27 | 72.75° (17.25°) | 1,918 | 1,978 | 2.25% |
| 340 | 91.33 | 15.77 | 7.703 | 7.312 (7.033) | −5.16 | 71.68° (18.32°) | 2,037 | 2,109 | 2.53% |
| 350 | 91.54 | 15.73 | 7.697 | 7.296 (7.017) | −5.13 | 71.43° (18.57°) | 2,065 | 2,141 | 2.60% |

Eclipse length in minutes against β (maximum β for i = 51.6° is 75.04°):

| β | 0 | 15 | 30 | 45 | 60 | 65 | 70 | 72 | 75 |
|---|---|---|---|---|---|---|---|---|---|
| 300 km | 36.6 | 36.3 | 35.2 | 32.8 | 27.0 | 22.9 | 15.0 | 8.2 | 0 |
| 340 km | 36.4 | 36.0 | 34.9 | 32.3 | 25.9 | 21.3 | 11.8 | 0 | 0 |
| 350 km | 36.3 | 36.0 | 34.8 | 32.2 | 25.6 | 20.9 | 10.9 | 0 | 0 |

Eclipse-free above |β| = 72.75° / 71.68° / 71.43°. There are 15–16 sunrises per day.

Orbital sunset by β [C] `tools/sunset.py` → `out/sunset.txt`. First value: seconds for the disc to disappear behind the solid limb. Second: seconds for the Sun-centre ray's tangent height to fall from 50 to 0 km (reddening).

| β | 0 | 30 | 50 | 60 | 65 |
|---|---|---|---|---|---|
| 300 km | 8.0 / 22.8 | 9.4 / 26.7 | 13.4 / 37.9 | 19.0 / 53.1 | 25.5 / 69.8 |
| 340 km | 8.1 / 21.4 | 9.5 / 25.2 | 13.7 / 36.0 | 19.8 / 51.4 | 27.2 / 69.3 |
| 350 km | 8.1 / 21.1 | 9.6 / 24.9 | 13.8 / 35.6 | 20.0 / 51.0 | 27.7 / 69.4 |

- **Ground motion** (`out/physics.txt`). Nadir angular rate 1.356 / 1.185 / 1.149 °/s at 300 / 340 / 350 km. An inertially fixed camera sees the nadir direction turn at 0.0663 / 0.0657 / 0.0655 °/s (orbit rate).

---

## 7. Recommended asset list (build-time downloads, shipped from the site)

| ID | Asset | Source URL (tested) | Source size | Build output | Est. shipped size [C] | Credit |
|---|---|---|---|---|---|---|
| E1 | Earth colour, 12 months | `https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-base/<month>/world.2004MM.3x21600x10800.jpg` (01, 04, 07, 10 probed) | 21–24 MB each | 8192×4096, linear-light Lanczos, water mask (E5) in alpha, KTX2 ETC1S q128. 4096 ETC1S copies for the Low tier and the first frame | 27–53 MB (+ about 7 MB for 4096) | NASA Earth Observatory (BMNG, R. Stöckli) |
| E2 | Earth near field, 500 m, one month (July) | `.../bmng-base/july/world.200407.3x21600x21600.{A1..D2}.jpg` | 350.9 MB | 2.25° tiles resampled to 512², land and coast, \|lat\|<60° = 3,475 tiles, JPEG q≈85 | about 35–140 MB | same |
| E3 | Night lights | `.../imagerecords/144000/144897/BlackMarble_2016_3km_gray.jpg` | 3,064,569 B | 8192×4096 R8 (or ETC1S grey) | about 1–4 MB | NASA Earth Observatory / Suomi NPP VIIRS (Black Marble 2016) |
| E4 | Cloud alpha | `https://svs.gsfc.nasa.gov/vis/a030000/a030700/a030763/global_vir_2015287_mosaic_sm.tif` + E1 July 21600 → `tools/cloud_alpha.py`, ice mask | 93.7 MB + 21.1 MB | 8192×4096 R8 (ETC1S grey). Low tier: `cloud_combined_2048.jpg` (829,367 B) | about 2–5 MB | NASA SVS / Suomi NPP VIIRS (Blue Marble 2015) |
| E5 | Height and water mask | `.../bmng/topography/gebco_08_rev_elev_21600x10800.jpg`, `.../bmng/bathymetry/gebco_08_rev_bath_21600x10800.jpg` | 14.1 MB + 23.1 MB | height 8192×4096 R8 (normals in shader); mask `bath<255` packed into E1 alpha | about 2–5 MB | GEBCO_08 via NASA BMNG (terms unverified; rule-2 owner decision, NASA fallback for the mask: GIBS `MODIS_Terra_L3_Land_Water_Mask`) |
| S1 | Point stars | `https://heasarc.gsfc.nasa.gov/FTP/heasarc/dbase/tdat_files/heasarc_bsc5p.tdat.gz` | 913,895 B | 9,096 stars → 10-byte records (takram StarsNode layout): J2000 unit vector int16×3, magnitude uint8 over [−2, 8], RGB from B−V. Precess to the model date in the shader or per session | 91 KB | NASA HEASARC (Yale BSC5) |
| S2 | Milky Way diffuse | `https://svs.gsfc.nasa.gov/vis/a000000/a004800/a004851/milkyway_2020_4k.exr` | 36.4 MB | 4096×2048 8-bit sRGB (about 5 stops of range), scale K = 0.01213 cd/m² per unit | about 1–3 MB | NASA/GSFC SVS; Gaia DR2: ESA/Gaia/DPAC (rule-2 question: owner decision, see Recommendation) |
| M1 | Moon colour | `https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/lroc_color_2k.jpg` (`_16bit_srgb_4k.tif` for telephoto) | 457,942 B | as is, or KTX2 | 0.46 MB | NASA's Scientific Visualization Studio |
| M2 | Moon relief | `.../a004720/ldem_4.tif` (float km) or `ldem_4_uint.tif` | 4.15 MB / 2.08 MB | normal map 2048×1024 | about 0.5–1 MB | same (LRO LOLA) |
| A1 | Atmosphere code | npm @takram/three-atmosphere 0.19.1, @takram/three-geospatial 0.9.1, with the 3 patches of §4.3 | 226 KB of build JS | vendored | 226 KB | MIT |
| A2 | STBN noise (only if `raymarchScattering`) | `https://media.githubusercontent.com/media/takram-design-engineering/three-geospatial/9627216cc50057994c98a2118f3c4a23765d43b9/packages/core/assets/stbn.bin` | 1,048,576 B | self-host | 1 MB | licence not determined; or generate own blue noise |
| T1 | KTX2 transcoder | `three/examples/jsm/libs/basis/basis_transcoder.{js,wasm}` | 585 KB | copy to the site | 585 KB | Apache-2.0 |

---

## 8. Technique per element (summary)

| Element | Technique | Inputs |
|---|---|---|
| Earth surface | WGS84 ellipsoid mesh in the far pass (camera-relative, floating origin), MeshStandardNodeMaterial, monthly colour blend, near-field detail tiles, GEBCO normals | E1, E2, E5 |
| Atmosphere, limb, terminator, Earth's shadow | takram `skyBackground()` + `aerialPerspective()` on the far pass; AtmosphereLight lights the Earth only | A1 |
| Ocean | specular Cox–Munk lobe masked by water; BMNG ocean colour as diffuse | E1 alpha |
| Clouds | shell at 2–8 km with parallax, ground shadows, procedural detail, terminator-lit edges via AtmosphereLight | E4 |
| Night side | Black Marble emission (fade with ground sun elevation), lightning blobs, airglow shell at 90–100 km, aurora curtains | E3 |
| Sun | analytic disc (limb darkening), clamp, separate glare and flare | constants §6.1 |
| Moon | lit sphere at the true direction and size, phase from geometry | M1, M2 |
| Stars | BSC5 points (true flux, `intensity = 1`, `pointSize` 1–2), precessed; Milky Way texture. Stars of V 8–11.5 are in neither layer (Gotcha 13) | S1, S2 |
| Earthshine on the station | dossier 07's analytic cap environment with uniform radiance ρ(under station)·E_sun·(g(z)/F)/π (primary); a/b hemisphere-plus-directional split of §6.4 as fallback | E1, E4 low-resolution copies on the CPU |
| Exposure | EV100 targets of §6.5 through the app's adapter; takram luminanceScale = exposure | — |

---

## 9. App changes (file → change); src/ was not edited here

| File | Change | Evidence |
|---|---|---|
| `src/render/exposure.ts:30` | `SUN_ILLUMINANCE = 128000` → `132600`. Add `sunIlluminance(au) = 132600 / au²` for the seasonal +3.4% / −3.3% (137,149 lx in early January, 128,281 lx in early July) | §6.1 [C] |
| `src/render/engine.ts`, `earthE` (line 252 on 2026-12-07) | E_nadir = ρ(under station)·E_sun·g(z) with the §6.4 table (tail to about 105°) instead of `SUN_ILLUMINANCE * 0.3 * 0.9 * Math.max(0, up.dot(world.sunDirection))` | §6.4 [C] |
| `src/render/engine.ts`, fields `earthLight` / `ambient` (lines 83–84) and their intensities (lines 253, 258) | primary: dossier 07's analytic Earth-cap `environmentNode` with uniform radiance ρ·E_sun·(g(z)/F)/π. Fallback: a HemisphereLight (sky black, ground = earthshine colour) of b·E_nadir plus the nadir DirectionalLight of a·E_nadir (a = 0.39, b = 0.59), no AmbientLight. Take the colour and ρ from a low-resolution E1/E4 sample under the station | §6.4 [C]; dossier 07 |
| `src/render/engine.ts`, `ev100 = 14.7` (line 87) | keep for day. Add night targets 0 / −3 / −5.5 to the adapter | §6.5 [M][C] |
| `src/render/engine.ts`, sky block (lines 260–265) | feed AtmosphereContext (`matrixWorldToECEF` = R(jd)·T(`world.station.position + rig.lifPosition`), `sunDirectionECEF`, `matrixECIToECEF`, `moonDirectionECEF`, `luminanceScaleUniform` = exposure) instead of the SkyPlaceholder uniforms | §4.5 |
| `src/space/skyPlaceholder.ts` | replace with the far-pass module (§4.5). Its `SUN_ANGULAR_RADIUS = 0.004652` is right (1 AU: 0.004650 rad); its glow `vec3(0.2,0.4,0.95)·exp(alt/−9)` has no physical basis | §4; source read [S] |
| `src/render/post.ts:33,50` | keep `LUMINANCE_LIMIT = 1e4`; apply it after AP as well. The Sun disc must be clamped in its own shader, because at EV100 < 14.92 its centre exceeds half float before `post.ts` runs. Glare from a separate term | §5, `out/star_visibility.txt` [C] |
| `CREDITS.md` | add the credit lines of §1.10 and §7 | [S] |

---

## 10. Code run here (excerpts)

Request logs from `tools/netlog.cjs` (lists every request not to localhost; with the `all` argument it also lists local `.bin` requests).

Unpatched build:

```
200	fetch	https://media.githubusercontent.com/media/takram-design-engineering/three-geospatial/eac103980f20c0956f2d3215833e73514be08462/packages/atmosphere/assets/stars.bin
200	fetch	https://media.githubusercontent.com/media/takram-design-engineering/three-geospatial/9627216cc50057994c98a2118f3c4a23765d43b9/packages/core/assets/stbn.bin
```

After the local-asset patch:

```
(no non-local requests)
```

After the patch, with `all`: `rm=1` requested both local files; `rm=0` requested only `stars.bin`:

```
200	fetch	http://localhost:5847/atm/node_modules/@takram/three-atmosphere/assets/stars.bin
200	fetch	http://localhost:5847/cache/takram/stbn.bin
```

```
200	fetch	http://localhost:5847/atm/node_modules/@takram/three-atmosphere/assets/stars.bin
```

KTX2 encode options (`lab/ktx/encode.mjs`, lines 8–9):

```js
  etc1s_q128: { isUASTC: false, qualityLevel: 128, compressionLevel: 2, generateMipmap: true, isKTX2SRGBTransferFunc: true },
  uastc_zstd: { isUASTC: true, needSupercompression: true, generateMipmap: true, isKTX2SRGBTransferFunc: true },
```

KTX2 load under WebGPURenderer (`pages/ktx-check.html`, lines 31–32; `KTX2Loader` imported from `three/addons/loaders/KTX2Loader.js` at line 21):

```js
  const loader = new KTX2Loader().setTranscoderPath('/atm/node_modules/three/examples/jsm/libs/basis/').detectSupport(renderer)
  tex = await loader.loadAsync(src)
```

---

## 11. Lab file index (absolute paths)

| Path | What |
|---|---|
| `/tmp/claude-0/s/134213740655/scratchpad/lab/environment/tools/physics.py` → `out/physics.txt` | Sun, Moon, orbit, texel sizes, earthshine plate, EV100 table, starlight |
| `.../tools/physics2.py` → `out/physics2.txt` | Rayleigh → cd/m², Sun disc pre-exposure, point-star clip table, airglow limb |
| `.../tools/earthshine.py`, `earthshine_tilt.py` → `out/earthshine*.txt` | cap integration, angular distribution |
| `.../tools/gsd.py` → `out/gsd.txt` | pixel footprints |
| `.../tools/star_visibility.py` → `out/star_visibility.txt` | limiting star magnitude per EV100, Sun-disc half-float limits |
| `.../tools/sunset.py` → `out/sunset.txt` | orbital sunset durations |
| `.../tools/tiles_glint.py` → `out/tiles_glint.txt` | land tile counts, resident sets, glint, parallax, shadows |
| `.../tools/exif_ev.py` → `out/exif_ev.txt` | ISS photo EV100 (cache `assets-cache/exif/`) |
| `.../tools/starmap_calib.py`, `starmap_calib2.py`, `exr2raw.mjs` → `out/starmap_calib2.txt`, `out/raw/*.f32` | SVS star map photometry |
| `.../tools/cloud_alpha.py` → `out/clouds/alpha_10800.png` (31.8 MB) and previews | cloud alpha |
| `.../tools/ktx_psnr.py` → `out/ktx_psnr.txt`; `/tmp/claude-0/s/134213740655/scratchpad/lab/ktx/{prep.py,encode.mjs,work/}` | KTX2 test |
| `.../tools/netlog.cjs`, `shot.cjs`, `server.mjs`, `sheet.py`, `imgdiff.py`, `probe.sh`, `struct_probe.mjs` | harness |
| `.../pages/takram-leo.html`, `takram-leo.js`, `takram-leo-r184.html`, `ktx-check.html` | test pages |
| `.../out/takram-r187-struct.patch`, `takram-r187-struct+lumscale.patch`, `takram-local-assets.patch`; `.../atm/` (patched install, `*.orig` originals) | takram patches |
| `/tmp/claude-0/s/134213740655/scratchpad/assets-cache/{earth,moon,stars,sun,probe,exif,takram}` | downloads (about 290 MB) |

---

## Could not verify here

- Real-GPU frame cost of takram (LUT build, raymarch, AP at 1440p), JPEG tile decode, and KTX2 transcoding on desktop BC7 targets. Everything here ran on SwiftShader.
- takram beyond the tested views:
  - AtmosphereLight on the station at orbital sunrise (sunlight reddening on the craft);
  - `indirect` light at 340 km;
  - MoonNode with SVS textures;
  - StarsNode with own data;
  - TRAA cleanup of STBN grain;
  - ellipsoid-versus-sphere seam at the limb at 1440p.
- The rotation step of `matrixWorldToECEF`, which follows the docs but was not run.
- An own Hillaire 2020 implementation was not prototyped.
- KTX2 with an alpha water mask, single-channel KTX2 (BC4), normal maps in KTX2, and WebP/AVIF tiles were not encoded or measured.
- Licences and rule 2 (PROMPT §3 allows NASA Earth, Moon and star data only):
  - GEBCO_08 terms, and whether NASA-hosted but GEBCO-made relief and bathymetry count as NASA data;
  - the exact Earth Observatory credit sentence for Black Marble;
  - the licence of `stbn.bin`;
  - whether the Gaia-derived SVS star maps carry ESA terms, and whether they count as NASA data.
- A NASA-only water mask at 8192×4096: the MODIS land-water mask tiles were fetched, but a WMS GetMap for that layer was not.
- A faint-star source for V 8–11.5 (HEASARC Tycho-2 table not probed).
- Whether a star at 1% of the clip luminance is visible after ACES and sRGB on a real display; the §5 limits use 1% and 50% as stated criteria.
- Which BMNG month GIBS serves (no time dimension).
- BMNG months other than 01, 04, 07 and 10 (URL pattern inferred).
- Bit depth of the GEBCO `_grey_geo.tif`.
- The milkyway map scale. Using the bright-star calibration gives a median of 22.1 mag/arcsec²; integrated starlight at high galactic latitude is often quoted near 23 [L], so K may be up to about 1 mag too bright.
- Night-light luminance calibration: 1.4–2 cd/m² at full value is inferred from photo EXIF, not measured.
- WELD coverage beyond the sampled tiles and the global L2 mosaic; DMSP 1992 night lights (login required).
- Literature values used without re-checking: Cox–Munk coefficients, airglow and aurora intensities and heights, lightning rate, geomagnetic latitude reach, refraction flattening, 1980s lamp colours.

## Gotchas

1. takram ≤0.19.1 crashes at import on three ≥0.185 (struct Proxy has no `.layout`); patch §4.3.
2. Unpatched takram downloads `stars.bin` and `stbn.bin` from media.githubusercontent.com at runtime, which breaks rule 8. Setting `stbnTexture.url` does not help, because clones reset it. Patch the constants. With `raymarchScattering = false`, STBN is not loaded at all.
3. takram LUTs are built asynchronously: the first frames are black until 4 `update` events have fired (0.3–0.6 s here).
4. `aerialPerspective()` alone leaves space above the limb black; add `scene.backgroundNode = skyBackground()`.
5. `luminanceScale` is a compile-time constant (1.3207e-5, the pre-exposure of EV100 15.95) unless patched. Without the patch, night exposures need `toneMappingExposure` from 6e4 (EV 0) to 4e6 (EV −6), and a dark sky of 1e-4 cd/m² becomes 1.3e-9 in the render target, below the smallest half-float value (6e-8), i.e. 0 [C].
6. STBN grain is visible in single frames with raymarching on; it needs TRAA, or use `raymarchScattering = false`.
7. takram stars default to `intensity = 1000` (×1000 too bright at night exposures) and `pointSize = 1`. SkyNode also shows the Moon and stars by default (`showMoon`, `showStars`).
8. `renderer.library.addLight()` warns in r187. The equivalent call is `AtmosphereLight.registerNode(AtmosphereLightNode)`.
9. `eoimages.gsfc.nasa.gov` is blocked; use `assets.science.nasa.gov` (same file names). The 8192 BMNG cloud map is 404 there.
10. The BMNG "topo" and "topo.bathy" maps have fixed-direction relief shading and visible sea floor; use "base" plus normals.
11. The Black Marble colour JPEG contains a dim blue surface; use the grey version for emission. Its cores are clipped at 255, and the epoch is 2016.
12. SVS star maps clip bright stars: every star down to Altair (V 0.76) peaks at 1.0, and Sirius sums about the same as Vega. Use catalogue points for bright stars.
13. BSC5 stops at V ≈ 8, and the SVS `milkyway` map omits all Hipparcos and Tycho stars (to V ≈ 11.5). Stars of V 8–11.5 are therefore in neither layer. HYG bins 8–10 carry 5.8e-5 lx, at least 14% of all starlight, and such stars reach ≥1% of clip at EV ≤ −3 (§5). Either accept the gap and record it in `docs/accuracy.md`, or add a faint-star source; HEASARC's Tycho-2 table was not probed.
14. HYG is CC BY-SA, not NASA. BSC5 from HEASARC is the NASA-hosted catalogue.
15. Positions are J2000 (BSC5, SVS maps) while the model date is 1982–86. Precession is about 13′ (0.22°, 5 px at 60° FOV on 1440p) and must be applied for horizon-relative star positions.
16. Dossier 06 measured an 8192 texture limit in the sandbox, and there `WebGPURenderer` draws black for an oversized texture instead of downscaling it. Author for an 8192 maximum edge: 13500 and 21600 sources must be downsampled or tiled at build time.
17. ETC1S at 1:1 is blocky (34 dB) with muted greens; UASTC is 48 dB but 8× larger. Choose per tier.
18. KTX2 textures are not flipped (row 0 at v = 0), unlike TextureLoader images.
19. The VIIRS-derived cloud alpha reads snow and sea ice as cloud, and shows glint and swath stripes in the tropics; mask them.
20. The pre-exposed Sun disc overflows half float (65,504): the limb-darkened centre at EV100 < 14.92, the disc mean at EV100 < 14.60 (`out/star_visibility.txt`). The app's day EV 14.7 already overflows the centre to Inf before `post.ts` clamps it, so clamp in the Sun shader.
21. GIBS EPSG:4326 tiles are 512², and a level-L tile spans 288/2^L degrees, not 360/2^L. The grid is therefore padded at coarse levels. L0 is 2×1 tiles; its second column holds only 72° of longitude, and the bottom 37.5% of each L0 tile is empty. L2 is 5×3 tiles with the last row half empty. From L3 (36°) on, the grid is exact. Row r = floor((90 − lat)/d), column c = floor((lon + 180)/d).
22. Near-field tiles cannot stream at high time warp (nadir moves about 7,300 km/s at ×1000); switch to the global maps above about ×10.
23. PROMPT §7.2 (line 205) says earthshine reaches "до четверти солнечной" (up to a quarter of sunlight). That holds only at the global-mean albedo: 0.27·E_sun on a nadir-facing surface with the Sun overhead. Under the station it ranges from 0.054·E_sun over ocean to 0.72·E_sun over bright cloud, so ρ must come from the map under the station.
