# 08. What 1980s Soviet hardware looks like in orbit, and how to reproduce it in real time

Scope: the appearance of Salyut-7 with a docked Soyuz T in LEO, 1982–1986, including a first-person EVA, rendered photoreal in the browser on three.js r187. Every number below was measured or fetched in this session unless it is marked as coming from another dossier (01, 02, 07) or flagged [unverified].

## Summary (ten lines)

1. I opened 77 reference images, 53 of them exterior or EVA colour photographs. 27 SpaceFacts items are mis-filed: 13 photographs under "drawings"; 5 paintings or diagrams and 8 B/W frames under "photos"; 1 photo of a TV monitor. One more frame is published under two different missions.
2. Measured in the photos, Salyut-7's shroud is orange-tan terracotta: linear luminance 0.32–0.39 of the white enamel beside it in two prints (0.09 in a high-contrast print). The repo value `0x8a4a32` is too dark and too red. Use `#b2764b`, linear Y ≈ 0.23.
3. Blankets depend on the era. Teal satin in 1975 (`#5b7d6b`, strong neutral sheen); faded green, then silvery crinkled cloth, on the Salyut-7 transfer compartment in 1982–84 (dossier 01); charcoal with a silver sheen on Soyuz TM in 1996; cream glass cloth with stains and soot on Mir in 1995–97.
4. Ageing shows as yellow-brown blotches (stained white at 0.58–0.70 of the clean tone), black-brown thruster soot fans, brown oxidised silicone with crazing (Mir array, NASA TM-1999-209399), faded maroon bands and rusty-orange frame tapes. Nothing is vertical. There are no rain streaks.
5. Photometry. The sun subtends 1919″ (0.533°), so penumbrae grow about 9.3 mm per metre of occluder distance. Earth's Bond albedo is 0.294. Earthshine on nadir-facing surfaces is about 27 % of sunlight and visibly blue (STS-63 frame). Faces that look at space get almost nothing.
6. Film artefacts are part of the "real" look. Soviet prints have lifted, warm or maroon blacks (`#1b0a02`…`#291516`, one `#180101`). NASA scans have near-neutral blacks (`#040506`). The same frame printed twice differs from warm to cool. Grain, halation, sun starbursts in visors, window veils and ghost reflections all appear in the set.
7. The lab here (r187, WebGL2 backend on SwiftShader) confirms the photometric set-up. Terracotta/white in the render was 0.30 against 0.295 designed. Earthshine/sun on white was 0.226 against about 0.28 expected. This confirms `HemisphereLight.intensity` acts as irradiance, like `DirectionalLight`.
8. The lab also reproduced four CG give-aways and their causes. Distant procedural cell grids turned grey-lavender. A point-light sun with a rough clearcoat lit a whole array at once instead of a per-cell sparkle. Shadow-map stair-steps appeared under a handrail on a 45 mm stand-off. Foil with no Earth environment rendered black.
9. A film-look post was built and run here. It is about 25 lines of TSL: halation bloom, veil, an S-curve, saturation, black lift and cast, grain and vignette. It turns the AgX salmon terracotta (177,138,111) into the print-like (218,155,88).
10. No existing browser or real-time visualisation of 1980s Soviet hardware reaches photo quality. NASA Eyes (three.js today) and Heavens-Above (three.js) set the bar only for engineering, not for looks.

## Recommendation

- Put the corrected albedos in `src/materials/ids.ts` first (§11). Then add the era-dependent blanket variants, the terracotta/white shell, and a stain/soot/contamination mask driven by world-space ram/wake and thruster positions.
- Light the scene only with the sun (a 0.53° disc: PCSS or contact shadows as in dossier 07) and the analytic blue earthshine from dossier 07. Never use a grey ambient.
- For arrays: use baked, mipmapped cell textures or a far-field average BRDF; a cover glass with roughness about 0.02 plus sun-disc widening; per-cell tilt of 0.5–1°.
- Ship two camera looks, "NASA scan" and "Soviet print", on the post chain in §8, and keep pure black only for the instrument view.

---

## 1. Photographs examined (what each actually shows)

Files are in `/tmp/claude-0/s/134213740655/scratchpad/refs/appearance/`. Contact sheets are in `…/lab/appearance/view/cs/`, and raw notes in `…/lab/appearance/meta/photo_notes.md`.

Licences:
- `c_*` NASA (AST, STS): public domain.
- Commons: `Restos_de_salyut_7` CC BY-SA 4.0 (Carloszelayeta); Rozhkov Kaluga CC BY-SA 4.0; DonSimon Kaluga CC BY 4.0.
- `sf_*` (SpaceFacts): rights unknown, reference only, do not ship.

### 1a. Exterior colour photographs

| # | File | Actual content (date) | Label status | Used for |
|---|---|---|---|---|
| 1 | c_AST-02-090 | Soyuz 19, small, through an Apollo window. Magenta window-frame ghost arcs and heavy blue-grey veiling glare; Earth washed out (1975) | ok | window veil and ghosts |
| 2 | c_AST-09-572 (1920 and 3840) | Soyuz 19 full view on black. Teal satin blankets, arrays, Earth limb with thin blue band (1975) | ok | teal blanket, neutral NASA black `#040506` |
| 4 | c_Kvant-1 1995 (500 px) | Kvant-1 aft. Silver-grey crinkled blankets, white radiator band, brown band, rust-brown stained module below | ok | Mir-era ageing |
| 5 | c_Mir_collision_damage STS086-720-091 | Spektr after the 1997 collision. Khaki-tan, heavily discoloured crumpled blankets; white radiators; array backs bronze-tan with grid; ocean and cumulus below | ok | 11-year ageing (not 1985) |
| 6 | c_Mir_from_STS-81 | Whole Mir on black. White modules, silver-tan blankets, golden-brown arrays, gold-toned Progress (1997) | ok | overall tonality |
| 7 | c_Mir_on_12_June_1998 | Arrays dark rust-brown, modules rust-stained, blue limb (end of life) | ok | upper bound of ageing |
| 9 | c_STS-76 survey | Core, Kvant, Kvant-2 and Strela over snowy terrain. White modules with rust-brown bands; violet-brown cells; gold frames; red/white striped cone (1996) | ok | cells, harness |
| 10 | c_STS063-316-013 | Faces turned to the Earth are lit blue, faces to the sun white, everything else black. Red LED data imprint (1995) | ok | earthshine colour |
| 11 | c_STS071-107-020 | White module with silver/white crinkled blanket. Array back cream-tan with grid; white folded truss mast; "black" sky renders maroon-brown with grain (1995) | ok | array backs, scan cast |
| 12 | c_STS074-345-022 | Base Block array front. Per-cell glint mosaic (blue/violet/silver/brown), gold harness strip, boom, maroon sky (1995) | ok | sparkle mosaic |
| 13 | c_STS074-348-017 | Module wall. White enamel with yellow-brown blotches, patched panels, faded maroon band, black U-rails, small porthole with ring, dark cover with red strip (1995) | ok | paint ageing |
| 14 | c_STS074-722-017 (500 px) | Base Block, black handrails, brown streaks, cirrus; Hasselblad frame number on rebate | ok | — |
| 15 | c_STS076-705-039 (1920 and 3840) | Soyuz TM. Charcoal-black blankets with silver sheen and crinkles; light-grey radiator band; data imprint 960324 055216; underexposed scan (1996) | ok | charcoal blanket, scale (≈1.3 mm/px at full res) |
| 16 | c_STS079-354-023 | Close-up of cream glass-cloth blankets: square rip-stop pattern, quilt dimples, stitched seams, torn edges. 3 nozzle cups, black-brown soot fans, yellow-brown stains (1996) | ok | glass cloth, soot, stains |
| 17 | c_STS084-332-029 | Mir at low sun. Arrays blue-green speckled glint mosaic, gold frames, radiator louvres lit gold-white (1997) | ok | glints |
| 18 | c_STS086-348-006 | Strela tip and antenna box. Beige riveted panels with brown mottling, rust-brown wrapped boom, black rails (1997) | ok | wrapped-boom ageing |
| 19 | c_STS086-375-015 | Mir from above. Array backs cream-white with grid; maroon sky with strong grain (1997) | ok | grain |
| 20 | c_STS086-401-031 | Array close-up. Pale slate-blue cells about 2:1 in dark grid lines, per-cell tint spread, frame rails rusty orange, gold rod/hinge (1997) | ok | cell look |
| 21 | c_Soyuz_19 ASTP | Soyuz against bright cloud. Teal satin blankets with big wrinkles and seams, white SM radiator with dark lines, brown-orange OM/DM band, dark blue cells with white frames (1975) | ok | blanket wrinkle scale |
| 26 | sf drawings2/soyuz-29_eva_1 | PHOTO, Salyut-6 EVA 1978. Orlan-D helmet in the hatch; copper-orange hatch ring with bolt circle; teal-blue satin crinkled blankets; white tape | filed as drawing | hatch ring, Salyut-6 blanket colour |
| 27 | sf drawings2/soyuz-29_eva_2 | PHOTO. Orlan-D close: scuffed white helmet, gold visor reflecting the crewmate, cream fabric with red piping; magenta print cast | filed as drawing | helmet, visor |
| 28 | sf drawings2/soyuz-t-12_savitskaya | PHOTO, Salyut-7, 25 Jul 1984. Orlan-D cream with red stripes on silvery crinkled metallic blankets (ПхО); array with dark cells and silver grid; white diamond with red cross | filed as drawing | Salyut-7 ПхО 1984 |
| 29 | sf drawings2/soyuz-t-14_salyut | PHOTO, Sep 1985, Salyut-7 + Soyuz T-14 seen from above (dossier 01 §17). Array backs cream with grid; add-on backs striped white/tan; terracotta Ø4.15 zone with panel seams and white limb patches | filed as drawing | terracotta tone |
| 30 | sf drawings2/soyuz-t-15_mir | PHOTO, Mir core 1986. One wing shows deep blue cells in a checkerboard of lighter and darker blocks; the other shows gold-tan backs | filed as drawing | cell-block variation |
| 31 | sf drawings2/soyuz-t-15_salyut | PHOTO, Jun 1986, Salyut-7 + Kosmos-1686 at distance, very underexposed; shadows black with blue cast | filed as drawing | — |
| 33 | sf drawings2/soyuz-t-6_salyut | PHOTO, 1982. Salyut-7 from distance: array backs white-pink, bluish shadows, pinkish-terracotta; many print scratches and dust specks | filed as drawing | scratches |
| 39 | sf photos2/salyut-t_soyuz-t-5 | PHOTO, 1982, aft three-quarter view (probably dossier 01 photo 5). Soyuz T at the front port: OM/DM dark grey with silver crinkle sheen, array backs cream with square grid and diagonal X; station ПхО grey; Ø2.9 white; Ø4.15 alternating orange-terracotta and white bands | ok | terracotta, Soyuz T |
| 42 | sf photos2/soyuz-31_salyut-6 | PHOTO, 1978. Salyut-6 + Soyuz, station white/silver-green; Earth strongly cyan | ok | print cast |
| 46 | sf photos2/soyuz-37_orbit | Autographed print: Soyuz silhouette at a twilit limb; whole print sepia-olive | ok | print cast |
| 48 | sf photos2/soyuz-t-10_panel | PHOTO through a porthole, 1984. Station wing: dark navy cells in long rows, silver stringers, perforated silver beam, brackets; porthole vignette; dust specks | ok | array detail |
| 50 | sf photos2/soyuz-t-13_salyut-7 | PHOTO, 1985. Salyut-7 + Soyuz over a cloud deck: arrays dark, body white with brown band, high-key | ok | dark arrays |
| 51 | sf photos2/soyuz-t-14_salyut-7_2 | PHOTO, Sep 1985. Salyut-7 + Soyuz T-14 over ocean: dark arrays with add-ons, terracotta-brown + white bands, silvery ПхО/Ø2.9 | ok | high-contrast print |
| 58 | sf photos2/soyuz-t-15_salyut-7 | PHOTO, 1986, end-on. Circular silver-grey aft bulkhead with rings and docking cone; deep-blue cells, white rails; navy print "black" | ok | aft face |
| 59 | sf photos2/soyuz-t-2_salyut | PHOTO, 1980. Soyuz silhouette over cyan Earth with white-yellow-blue limb layers | ok | — |
| 60 | sf photos2/soyuz-t-4_salyut | PHOTO, 1981, Salyut-6 + Soyuz T. Red-brown terracotta aft section, silver-grey mid-section, cream array backs with grid and X | ok | Salyut-6 shroud |
| 66 | sf photos2/soyuz-tm-3_mir-kvant | PHOTO, 1987. White modules with black bands; gold-brown array backs; black sky printed maroon-red `#180101` | ok | print cast |
| 67 | sf photos2/soyuz-tm-3_mir | PHOTO, 1987. Mir + Kvant + Soyuz TM: white modules, silver blankets, cream array backs; nearly neutral | ok | — |
| 69 | sf photos2/soyuz-tm-4_mir | PHOTO, 1988. Mir small over a cloud deck; arrays dark | ok | — |
| 70 | sf photos2/soyuz-tm-4_mir_2 | PHOTO. Mir front over deep-blue ocean: beige aged blankets, lattice-mast array with tan panels | date doubtful [unverified] | — |
| 74 | sf photos2/soyuz-tm-8_kvant2 | PHOTO, 1990. White modules with brown/maroon bands, violet arrays, cloud streets | ok | — |
| 75 | sf photos2/soyuz-tm-8_mir_1 | PHOTO, 1990. Mir over desert: brown-stained blankets | ok | — |
| 76 | sf photos2/soyuz-tm-8_mir_2 | PHOTO through a window, 1990. Defocused dark frame and red-brown smear (window reflection) | ok | window artefacts |
| 77 | sf photos2/soyuz-tm-8_undocking | PHOTO, 1990. Mir + Kvant-2 + Soyuz; very saturated blue print, blown clouds | ok | — |

### 1b. EVA and suit colour photographs

| # | File | Actual content | Label status |
|---|---|---|---|
| 32 | sf drawings2/soyuz-t-5_eva_lebedev | PHOTO, 1982. Orlan-D at the hatch, clear visor, cream fabric, warm yellow-orange print | filed as drawing |
| 34 / 52 | sf drawings2/soyuz-tm-7_eva-chretien and sf photos2/soyuz-t-15_eva_kizim_1 | The same frame (same pose, same visor scratches, same patches, same tether; `view/compare_34_52.jpg`). #34 is printed warm yellow-brown; #52 is cooler, with saturated blue arm bands | at least one label is wrong (1988 vs 1986) |
| 35 | sf drawings2/soyuz-tm-8_serebrov | PHOTO, 1990. Orlan-DMA on the 21KS unit: white suit, blue straps, gold visor | filed as drawing |
| 36 | sf eva2/soyuz-t-5_berezovoy | PHOTO, 1982. Helmet close-up, clear visor, scuffed white helmet; flare burst at the top edge; warm-orange print | ok |
| 53–55 | sf photos2/soyuz-t-15_eva_kizim_2/3/4 | PHOTOs. Red-striped Orlan with СССР sleeve patch, gold visor, violet-blue Earth (#53). Blue wrist and arm bands seen through a round porthole (#54). Whole frame cyan cast (#55) | ok |
| 72 | sf photos2/soyuz-tm-7_eva_chretien_2 | PHOTO, 1988. Orlan-DMA: white suit, blue hoses, blue-tipped glove fingers; maroon "black" | ok |
| 73 | sf photos2/soyuz-tm-8_eva_viktorenko | PHOTO, 1990. Gold visor as a mirror with a sun starburst (diffraction spikes); white folds | ok |

### 1c. Not exterior colour photographs (mislabelled or out of scope)

| File | What it is |
|---|---|
| sf photos2/soyuz-t-9_kosmos | painting (Salyut-7 + Kosmos-1443 with glowing outlines) |
| sf photos2/soyuz-t-15_mir-soyuz | painted cutaway with numbered callouts |
| sf photos2/mire_base | colour cutaway diagram |
| sf photos2/progress | B/W ink drawing |
| sf photos2/soyuz-32_krt-10 | colour illustration |
| sf photos2/soyuz-26_docking | B/W frame |
| sf photos2/soyuz-t-9_eva, t-9_eva_2 | B/W TV frames |
| sf photos2/soyuz-t-10_eva_Kizim_1 | B/W TV frame |
| sf photos2/soyuz-t-9_eva_3 | B/W photo |
| sf photos2/soyuz-t-15_grider | B/W photo |
| sf photos2/soyuz-tm-5_undocking | B/W photo |
| sf photos2/soyuz-tm-2_eva | B/W halftone |
| sf photos2/soyuz-32_eva, soyuz-32_krt-10_2 | 16 mm film stills with cyan cast |
| sf photos2/soyuz-tm-4_docking | photo of a TV monitor |
| sf drawings2/salyut-7_3_visit, _3_visit_2; photos2/soyuz-t-12_eva_preparations; photos2/soyuz-26_seva | interiors |
| sf drawings2/soyuz-19_apollo | Apollo seen from Soyuz |
| c_Kaluga ×2 | ground-test Soyuz ПАО in a museum (white enamel tanks and tubing, stencilled labels) |
| c_Restos_de_salyut_7 | re-entered fragment (pale yellow-green primer skin, grey charred shell) |

## 2. Colour measurements in the photos

Tools: `tools/sample.py`, `tools/classify.py`, `tools/hueclass.py`, all run with `python3 -I`. The hue-class overlays are `view/cls_a.jpg`, `view/hc_a.jpg` and `view/hc_b.jpg`; I inspected them to confirm the classes hit the intended surfaces.

Linear values come from the sRGB EOTF applied to print/scan pixels. They are tone-curve-distorted:
- contrasty prints exaggerate ratios;
- flat DPLA scans compress them, so those ratios are lower bounds on contrast.

| Photo | Surface | Median sRGB | Linear Y | Ratio to in-frame white | Chroma (r/g/b % of linear sum) |
|---|---|---|---|---|---|
| #39 Salyut-7 1982 | white band | `#cdc0c0` | 0.591 | 1 | 36/32/31 |
| #39 | terracotta band | `#bf713d` | 0.233 | **0.39** | 69/24/8 |
| #29 Salyut-7 1985 (top view) | white patch | `#e7e5e1` | 0.693 | 1 | 35/33/32 |
| #29 | terracotta | `#a7774c` | 0.220 | **0.32** | ≈59/29/12 |
| #51 Salyut-7 1985 sunlit (contrasty) | white / brown | `#dce8d7` / `#5b3b08` | 0.721 / 0.067 | 0.09 | — |
| #2 Soyuz 19 (NASA scan) | saturated teal blanket / white ring | `#4e695a` / `#989d8b` | 0.127 / 0.382 | **0.33** | teal 23/45/32 |
| #21 Soyuz 19 | array cells (backlit) | `#1b1d24` | 0.015 | — | 27/30/43 |
| #20 Mir cells, close, overexposed | cells | `#92a4b5` | 0.36 | — | 26/33/41 |
| #16 Mir glass cloth (flat scan) | clean / yellow-brown stain / soot class | `#b8bfb9` / `#a8a48a` / `#797a6a` | 0.535 / 0.373 / 0.187 | 1 / **0.70** / **0.35** | stain 39/36/25 vs clean 33/35/33 |
| #13 Mir paint (flat scan) | white / stain / faded maroon / dark rails | `#abb3b0` / `#8d867e` / `#847474` / `#4d596c` | 0.439 / 0.254 / 0.192 / 0.102 | 1 / **0.58** / 0.44 / 0.23 | — |
| #10 STS-63 | earthshine-lit face | `#9edaf8` (42 % clipped) | — | — | **17.5/35.3/47.2** (blue) |
| #15 Soyuz TM scan | radiator lit / floor | 61–111 / ≈(25,25,30) | — | — | — (underexposed; charcoal blanket sits at the floor) |

Black level of "empty space" by source:

| Source | Black |
|---|---|
| Soyuz 19 (NASA) | `#040506` |
| STS-84 | `#060807` |
| STS-63 | `#080808` |
| Salyut-7 1982 print (#33) | `#111019` |
| STS-71 35 mm | `#1b0a02` |
| STS-86 35 mm | `#291516` |
| TM-3 print | `#180101` |
| STS-79 film rebate | `#2d1105` |

Derived base colours (assumed white enamel Y ≈ 0.78, `#e6e4dc` [unverified, §Could not verify]):

| Surface | Base colour | Linear Y |
|---|---|---|
| Terracotta | `#b2764b` (range `#9a6440`–`#c2845a`) | 0.23 (0.15–0.30) |
| Teal satin | `#5b7d6b` | 0.18 |
| Stain | white × 0.58–0.70, blue reduced about 25 % | — |
| Soot | ≤ 0.35 × the clean surface, black-brown | — |

## 3. Materials catalogue (PBR, for `MeshPhysicalNodeMaterial`)

| Material | Where (1982–86) | Photo evidence | Base sRGB | Roughness | Metal | Sheen | Clearcoat | Aniso | Detail scale (mm) | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
| ЭВТИ, satin, green/teal | Soyuz (1975); Salyut-6; Salyut-7 ПхО at launch (dossier 01) | #2, #21, #26 | `#5b7d6b` | 0.65–0.75 | 0 | 0.5–0.7, colour `#dfe8e2`, sheenRough 0.3–0.4 | 0 | 0 | wrinkles 10–30; sag 200–500; seams/tape ≈26 | sheen desaturates large areas (hue classifier put them in "white") |
| ЭВТИ, silvery crinkled | Salyut-7 ПхО 1984 | #28 | `#a8a9a4` | 0.3–0.5 | 0.4–0.6 | 0.2 | 0 | 0 | crinkles 5–20 | sparkles; needs Earth env, otherwise black (lab) |
| ЭВТИ, charcoal | Soyuz T (dark green-black, dossier 01), Soyuz TM | #15, #39 | `#2c2e31` | 0.55–0.7 | 0 | 0.5, colour `#9aa0a8` | 0 | 0 | as above | silver sheen reads as crinkle highlights |
| Glass cloth, cream (aged) | Mir 1995–97; outer layers generally | #16 | `#dcd8c8` → stained `#a8a48a` tone | 0.8–0.9 | 0 | 0.3–0.5 | 0 | 0 | rip-stop ≈5–10 (texture only), quilting ≈80–150 [estimate], stitches 2–4 | torn edges, peel |
| White enamel (radiators, handrails 1982–86) | Ø2.9 zone, rails, bands | #13, #29, #39, #51 | `#e6e4dc` | 0.6–0.75 | 0 | 0 | 0 | 0 | panel gaps 2–5; fasteners 5–10 | ages to blotchy yellow-brown |
| Terracotta glass-fibre shroud | Ø4.15 zone and АО | #29, #39, #51, #60 | `#b2764b` | 0.75–0.85 | 0 | 0 | 0 | 0 | panel seams; grid ≈400–550 [lab assumption; layout in dossier 01] | hue in prints is orange-tan, not brick red |
| Bare / chem-polished Al | brackets, rings | — | `#dcdddf` | 0.25–0.4 | 1 | 0 | 0 | 0–0.5 (machined rings: circular) | tool marks 0.1–1 | OST 92-1480-78: chem-polished Al A_s 0.13–0.30 |
| Anodic oxide on Al (solar reflector class) | radiator / thermal plates | — | `#cfd0cc` | 0.45–0.6 | 0 (dielectric film) | 0 | 0 | 0 | — | OST: A_s 0.15–0.45, ε 0.80–0.93 |
| Black anodic or chrome black | instrument bodies | — | `#232426` | 0.4–0.6 | 0 | 0 | 0 | 0 | — | OST: A_s 0.70–0.95 |
| Copper-orange hatch ring | Salyut-6 hatch | #26, #49 | `#c98a62` | 0.35–0.5 | 1 | 0 | 0 | 0.3 circular | bolt circle | — |
| Solar cells (front) | all arrays | #12, #17, #20, #30, #48, #50, #51 | per cell `#0a1638`…`#1a2350`, a few odd cells | base 0.3 | 0 | 0 | 1, rough ≈0.02 + sun-disc widening | 0 | cell ≈40×20 [unverified for Salyut-7], gaps ≈1, fingers 1.6 pitch | per-cell glass tilt σ 0.5–1° → sparkle mosaic; dark from most angles |
| Array back | all arrays | #11, #19, #29, #39, #60 | `#ddd5bd` with darker grid; add-on backs striped white/tan | 0.85–0.95 | 0 | 0 | 0 | 0 | grid per panel; diagonal X on Soyuz T backs | woven mesh on the Mir array back (NASA) |
| Gold braided harness | array edges | #9, #12 | `#c59a45` | 0.35–0.5 | 1 | 0 | 0 | 0.6 along the braid | braid 1–2 | — |
| Frame tape, aged | Mir arrays | #20 | `#9a5a32` | 0.7 | 0 | 0 | 0 | 0 | — | 10-year look only |
| Handrails | Salyut-6/7 white; Mir black or dark grey | #28/#39 vs #13/#18 | `#e6e4dc` / `#2a2b2e` | 0.55 / 0.6 | 0 | 0 | 0 | 0 | — | — |
| Windows (outer pane) | ПхО, Ø4.15 | dossier 01 ("green-glass portholes"), #13 | `#0b0f0d` | 0.02 | 0 | 0 | 1 | 0 | metal rim ring 10–20 wide | parallax interior (§7) |
| Nozzles | ДПО / СКД | #3, #16 | outside `#b8babc` metal, inside `#3a3430` | 0.4 / 0.6 | 1 / 0 | 0 | 0 | 0.3 circular | — | soot decal around (§4) |
| Orlan fabric | EVA suit | #27, #28, #32, #34, #53, #54 | `#d9d2c0`; stripes `#b02a22`; DM bands `#2f4f9a` | 0.85 | 0 | 0.3 | 0 | 0 | weave <1; folds 10–50 | prints swing from warm to magenta: do not copy print colour |
| Helmet shell / gold visor | EVA | #27, #73 | `#e8e6df` scuffed / gold F0 `#ffd27a` | 0.4 / 0.05 | 0 / 1 | 0 | 0.5 / 0 | 0 | scuffs 1–20 | the visor mirrors the station: needs reflections |

## 4. Weathering

| Effect | Evidence | Where and direction | Magnitude | Implementation |
|---|---|---|---|---|
| UV yellowing/browning of binders | #13, #16 (Mir); LDEF M0003-18: A276 darkened on the trailing (AO-shielded) edge, stayed white but eroded on the leading edge (NTRS 19930019088) | wake side and AO-shielded faces | white to 0.58–0.70 of clean, blue −25 % | world-space mask: `dot(n, -ram)` × fbm blotches |
| AO bleaching and erosion | LDEF as above | ram-facing | white stays white but chalky | roughness +0.1, slight desaturation on ram faces |
| Silicone contamination (brown, crazed "mud tile") | Mir array returned on STS-89 after >10 years: brown oxidised-silicon layer that crazed and spalled (NASA TM-1999-209399); the search summary of a related report gives +41 % α_s on the handhold fabric [summary only] | arrays, handrails, near sources | visible brown film | decal plus crazing normal; Mir era only |
| Plume soot | #16 | radial fans from nozzles, directional, sharp-edged | ≤0.35 × clean | per-thruster cone decal in world space |
| Faded blankets | dossier 01 (green at launch, "faded and greyish" by Jul 1982; silvery 1984; grey/brownish 1985); #5, #7 for Mir | sun-facing faces fade most [inference] | strong over 2–3 years | era parameter selects the blanket variant |
| Rust-coloured tapes and frames | #20, #18 | array frames, wrapped booms | 10-year look | Mir only; not for 1982–86 |
| Sag, tears, peel | #16, #5 | blanket edges, around nozzles | wrinkles 10–30 mm, flaps 50–200 mm | geometry + normal |
| Micrometeoroid pits | Mir array impacts (NTRS search results) | cover glass, paint | sub-mm, invisible beyond about 1 m [estimate] | sparse decal in EVA close-ups only |
| No rain streaks | every photo examined: stains are blotchy or radial, never gravity-aligned | — | — | do not use gravity-based dirt generators |

## 5. Photometry

| Quantity | Value | Source | Consequence |
|---|---|---|---|
| Sun apparent diameter | 1919″ at 1 AU (1887–1952″) = 0.533° | NASA Sun fact sheet (fetched) | penumbra = 9.3 mm per m of occluder distance; a rail on a 45 mm stand-off gives 0.4 mm, i.e. razor-sharp |
| Solar irradiance | 1361 W/m² | NASA Earth fact sheet | app uses 128 klx (`exposure.ts`) |
| Earth Bond albedo | 0.294 (geometric 0.434); "about 29 % reflected" | NASA fact sheet; NASA Earth Observatory | earthshine ≈ 0.3 × 0.8985 × 128 klx ≈ 34.5 klx on a nadir face over sunlit Earth (form factor from dossier 07) = 27 % of sun |
| Earthshine colour | STS-63 Earth-facing faces chroma 17.5/35.3/47.2 % | measured (#10) | blue, but varies with cloud cover; lab used (0.80, 1.00, 1.25) [assumption] |
| Space-facing shadow | ≈0 (only station inter-reflections) | all photos: black | deep black next to a blue-grey underside |
| Atmospheric fill | none: black sky in every NASA scan | §2 | no sky light, no fog |
| Sunlit white vs earthshine white | 1 : 0.23–0.28 (lab 0.226) | lab probe | 2 stops: film keeps both |
| Sunlit white vs space-facing shadow | >10 stops | — | film and our curve clip shadows to the print black |
| Exposure | EV100 14.7 → white (ρ 0.78) at normal incidence ≈ 0.99 of display white before the curve | lab probe (0.92 at cos 0.86) | the app default is right for sunlit white |
| Specular hot spots | sun on metal/glass: L ≈ sun radiance × F; far above 65504 in half float | dossier 07; lab clamps `hdr.min(64)` before bloom | clamp before bloom; starbursts are a lens property, not a material one |

## 6. Camera and film look

| Aspect | Soviet prints (SpaceFacts scans) | NASA scans (Hasselblad 70 mm, 35 mm) | Use in the app |
|---|---|---|---|
| Cameras | Salyut-7: Praktica B-200, KATE-140, MKF-6M (Geocarto Int. 1989 abstract, via search snippet; full text blocked) | data-back imprints (red LED on 35 mm, green on 70 mm); frame numbers on the rebate | 35 mm FOV for hand-held, 6×6 for "NASA" |
| Blacks | lifted and tinted: `#111019`…`#291516`, `#180101` | `#040506`–`#080808` | lift (0.09, 0.035, 0.025) Soviet; (0.015, 0.017, 0.022) NASA |
| Cast | warm/yellow (#32, #34, #36), magenta (#26, #27), cyan (#42, #55), sepia (#46); the same frame varies (#34/#52) | near neutral | one "print" preset with a mild warm cast; never fit albedo to print colour |
| Saturation | high (orange terracotta, cyan Earth) | moderate | 1.18 / 1.05 |
| Grain | visible on 35 mm (#11, #19) | fine on 70 mm | mid-tone-weighted, re-seeded per frame |
| Halation and flare | flare burst at the frame edge (#36); starburst in the visor (#73) | glints with halation (#17) | red-weighted bloom; starburst only on visor/glass glints |
| Window artefacts | red-brown smear and defocused frame (#76); porthole vignette (#48, #54) | ghost arcs and blue veil (#1) | "through-window" camera mode: veil + ghost |
| Damage | scratches and dust (#33, #48) | scan dust | optional in photo mode only |

## 7. three.js r187 techniques (cost, WebGPU need, status)

| Technique | Recommended form | Cost (from) | WebGPU needed? | Status |
|---|---|---|---|---|
| Sun shadows | `CSMShadowNode` 4 cascades, splits [1.2, 4, 12, 30] m, 1.13 mm texels, 128 MB | dossier 07 | no | 07 tested |
| Penumbra 0.53° | PCSS filterNode (+9 ms); flip comparisons under reversed depth | dossier 07 | no | 07 tested; lab shows the stair-steps without it (7.8 mm texels, `a_close_soviet.png`) |
| Contact shadows / AO | GTAO at half resolution + SSS, then TRAA | dossier 07 | no | 07 |
| Earthshine | analytic Earth-cap `environmentNode` (0.8985 facing, 0.301 at 90°, 0 from 161°), or `HemisphereLight` as a cheap proxy (intensity = irradiance, verified here) | negligible | no | lab ratio 0.226 vs 0.28 |
| Foil / metal reflections | the same Earth env plus station probe; otherwise metal goes black | env sample per pixel | no | lab: black foil sphere |
| Multi-scale normals | 4-tap finite-difference height (`localNormalFromHeight3D`), not `bumpMap` | 4× height cost | no | 07 + lab blanket |
| Quilted fabric / crinkled foil | height = pillows + abs-noise folds + creases; rip-stop as colour/roughness only; break regularity with jittered quilt cells | ≈10–20 noise calls per pixel; bake for distance | no | lab: a regular quilt grid looks tiled (`lab_a_sheet.jpg`) → jitter it |
| Solar cells | per-cell tint, glass tilt, clearcoat; must fade masks to mean coverage, and better bake to a mipmapped atlas | cheap if baked | no | lab: the fade fix ran, but the far panel still shows mid-grey-lavender (131,132,144) → bake |
| Sun glint | clearcoat roughness ≈0.02 widened by the sun disc (α′ = √(α² + 0.0047²)) [proposed, untested] | 0 | no | lab: rough coat + point sun → whole panel blown out (`b_nasa_glint.png`) |
| Procedural wear masks | world-space ram/wake dot × fbm; thruster-cone decals; contamination near arrays | 2–4 noise calls | no | lab (shell) |
| Decals | `DecalGeometry` or projected decals in material nodes | per decal | no | untested here |
| Windows with interior | parallax/interior-mapping cube, plus a reflection layer | 1 cube sample | no | untested here |
| LOD / instancing for 10⁴ parts | `InstancedMesh` / `BatchedMesh`; uniforms with `.setGroup(renderGroup)`; never toggle `light.visible` (1–1.5 s rebuild) | dossier 07 | no; GPU culling via compute needs WebGPU | 07 |
| Code-generated textures | MRT bake of albedo/ORM/normal (flip V) | one-off | no | 07 |
| Camera model | exposure (EV100), bloom/halation, veil, S-curve, grain, vignette; DOF (`DepthOfFieldNode`); available in r187: `FilmNode`, `LensflareNode`, `lensDirt`, `ChromaticAberrationNode` | lab chain ≈+20 ms on SwiftShader at 960×540 (77–101 vs 57 ms frame; not a GPU number) | no | lab tested |

## 8. Lab: what was run

The lab is in `/tmp/claude-0/s/134213740655/scratchpad/lab/appearance/`:
- server: `tools/server.mjs` on port 5347;
- runners: `tools/run.cjs` and `tools/runc.sh`;
- pages: `pages/scene_a.js`, `pages/appmat.js`, `pages/materials.js`.

It used three 0.187.0 with `WebGPURenderer` on the WebGL2 backend (SwiftShader), at 960×540.

Scene:
- banded terracotta/white Ø4.15 shell with seams and stains;
- quilted glass-cloth Ø2.9 section;
- teal satin sphere and silver foil sphere;
- white rails;
- a cell panel;
- sun 128 klx and HemisphereLight earthshine, both pre-exposed at EV100 14.7.

Results:

| Shot | Measurement | Result |
|---|---|---|
| `a_probe.png` (linear probe) | white sunward | 0.92 relative (expected 0.93) |
| | terracotta/white Y | 0.30 (design 0.295) |
| | earthshine underside / sunward white | 0.226 (expected ≈0.28) |
| `a_plain.png` (AgX) | white | (199,199,196) |
| | terracotta | (177,138,111): salmon, desaturated |
| | sky | 0 |
| `a_film_soviet.png` | white | (235,223,201) |
| | terracotta | (218,155,88) |
| | sky | (21,11,9) |
| `a_film_nasa.png` | white | (225,225,223) |
| | terracotta | (202,154,102) |
| | sky | (5,5,6) |
| `a_close_soviet.png` | rail shadows | stair-stepped |
| `b_nasa_glint.png` | panel at the mirror angle | fully blown out, large halo |
| `c_nasa_fixmetal.png` | far panel | still (131,132,144) |

Film-look post, as run (`pages/scene_a.js`):

```js
	const soviet = film === 'soviet';
	// halation (red-weighted bloom around overexposed edges) + veiling glare (lens/window flare: a small fraction of mean scene light)
	const halo = bloom( hdr.min( 64 ), 0.06, 0.5, 1.2 );
	const tint = soviet ? vec3( 1.0, 0.55, 0.35 ) : vec3( 1.0, 0.8, 0.7 );
	const veil = vec3( soviet ? 0.006 : 0.003 );
	const x = hdr.add( halo.rgb.mul( tint ) ).add( veil );
	// film characteristic: Narkowicz ACES fit as the negative/print S-curve
	const a = x.mul( x.mul( 2.51 ).add( 0.03 ) ).div( x.mul( x.mul( 2.43 ).add( 0.59 ) ).add( 0.14 ) ).clamp( 0, 1 );
	let d = sRGBTransferOETF( a );
	// print/scan: saturation, colour cast, lifted and tinted blacks (measured: Soviet prints #1b0a02..#291516, NASA #040506)
	const sat = soviet ? 1.18 : 1.05;
	const l = luminance( d );
	d = mix( vec3( l ), d, sat );
	const cast = soviet ? vec3( 1.04, 0.99, 0.90 ) : vec3( 1.0, 1.0, 1.0 );
	const lift = soviet ? vec3( 0.09, 0.035, 0.025 ) : vec3( 0.015, 0.017, 0.022 );
	d = lift.add( d.mul( cast ).mul( vec3( 1 ).sub( lift ) ) );
	// grain: per-pixel hash, strongest in mid-tones (display space)
	const seed = screenCoordinate.x.add( screenCoordinate.y.mul( 4099 ) ).add( frame.mul( 7919 ) );
	const g = hash( seed ).add( hash( seed.add( 1013 ) ) ).sub( 1.0 );            // triangular-ish noise in [-1,1]
	const grainAmp = float( soviet ? 0.045 : 0.03 ).mul( l.mul( l.oneMinus() ).mul( 4 ).add( 0.15 ) );
	d = d.add( g.mul( grainAmp ) );
	// vignette (cos^4-like) of a 50-80 mm lens on 6x6 / 35 mm
	const r2 = screenUV.sub( 0.5 ).mul( vec2( W / H, 1 ) ).lengthSq();
	d = d.mul( float( 1 ).sub( r2.mul( 0.45 ) ) );
	pipeline.outputNode = vec4( d.clamp( 0, 1 ), 1 );
```

This needs `pipeline.outputColorTransform = false`, because the chain does its own OETF.

Cell-mask fix, as run (`pages/materials.js`, in my lab copy only):

```js
	// fade to the mean cell coverage once a cell is smaller than ~2 px (otherwise distant arrays turn grey: gap colour wins)
	const meanCover = ( 1 - gap / cell[ 0 ] ) * ( 1 - gap / cell[ 1 ] );
	const inCell = mix( inCell2.x.mul( inCell2.y ), float( meanCover ), smoothstep( 0.2, 0.5, max( w.x, w.y ) ) ).toVar( 'inCell' );
```

## 9. Existing real-time and browser spacecraft visualisations

| Product | Tech (verified how) | What it does well | Gap vs our target |
|---|---|---|---|
| NASA's Eyes on the Earth (web) | three.js: the bundle `eyes.nasa.gov/apps/earth/index.js` (2.7 MB) contains `THREE` ×129, `WebGLRenderer` ×42, `gltf` ×763, `Unity` ×0 (fetched here). A 2013 SAE article says the earlier version used Unity (search snippet) | real orbits, glTF craft, Earth | engineering look; small models; no materials or ageing |
| Heavens-Above ISS 3D | three.js (`three.min.js` in the page, fetched) | live ISS attitude and position | schematic model |
| NASA 3D Resources | glTF/GLB downloads; the Mir model is 5,836 polygons (data.gov metadata, search) | free geometry | low-poly, untextured |
| Mission: ISS (Magnopus, Meta Quest) | VR built from NASA models; spacewalk and docking (company page, search) | presence, EVA interaction | ISS only; not browser |
| Google Arts & Culture ISS 3D model | web viewer (search result only) | accessible | not photoreal |
| ISS Experience (Felix & Paul) | 360° filmed VR (space.com, search) | real photographic reference for EVA feel | not real-time CG |

No browser or real-time reconstruction of Salyut-7 or Soyuz T with physically grounded materials turned up in the searches. The quality bar is therefore set by the NASA and Soviet photographs in §1, not by any existing app.

## 10. Top 10 contributors and top 10 give-aways

| # | Biggest contributors to a photograph-like result | Biggest CG give-aways |
|---|---|---|
| 1 | Right relative albedos (white ≈0.78, terracotta ≈0.23, teal ≈0.18, charcoal blankets near black) | Grey ambient fill or a generic HDRI instead of black space plus blue earthshine |
| 2 | Single hard sun with a 0.53° penumbra; no fill except earthshine | Stair-stepped or uniformly soft shadows (lab: 7.8 mm texels under a rail on a 45 mm stand-off) |
| 3 | Blue earthshine on Earth-facing faces (≈23–27 % of sun) and black space-facing shadows | Perfectly regular quilting or tiling repeats |
| 4 | Blanket relief at three scales: sag 0.2–0.5 m, wrinkles 10–30 mm, seams/stitches | Distant arrays turning grey from aliased procedural cells (lab) |
| 5 | Arrays dark from most angles, with a per-cell sparkle mosaic near the mirror angle; cream gridded backs | Whole-panel sun glint from a point sun with a rough coat (lab) |
| 6 | Ageing matched to the date (1982 clean, 1984–85 faded ПхО, wake-side yellowing, soot fans) | Black metal and foil because there is no Earth environment (lab) |
| 7 | Film response: S-curve, clipped highlights with halation, lifted/tinted blacks, grain, vignette | Uniform, spotless colour, or Mir-1998 rust on a 1982 Salyut |
| 8 | Specular hot spots and visor starbursts, Earth reflected in the gold visor and foil | AgX/neutral curve turning terracotta to salmon (lab: (177,138,111) vs film (218,155,88)) |
| 9 | Small-part density: rails, cables, antennas, connectors, stencils breaking the silhouette | Pure `#000000` blacks and noiseless gradients in "photo" mode |
| 10 | Camera behaviour: 35 mm / 6×6 FOV, DOF in EVA close-ups, a through-window mode with veil and ghosts | Bloom and lens flares everywhere (lab glint halo); bloom without an overexposed source |

## 11. `src/materials/ids.ts`: corrected values and missing materials

Format: sRGB hex, roughness, metalness, plus extras for `library.ts`. "keep" means no evidence against the current value.

| Identifier | Current | Corrected | Evidence |
|---|---|---|---|
| mock.* | — | keep (mock-ups) | — |
| paint.white | e9e8e2 0.7 | `e6e4dc` 0.6–0.75; add stain mask (×0.58–0.70, blue −25 %) | #13, #29, #39; §2 |
| paint.white.gloss | eeeeea 0.3 | keep; no exterior evidence of glossy white (roughness ≥0.35 suggested) | — |
| paint.grey.light | a9acae 0.6 | keep | — |
| paint.grey.dark | 3c3f42 0.65 | keep (cone "dark grey / grey-green", dossier 01) | dossier 01 |
| paint.black | 101113 0.7 | `2a2b2e` 0.6–0.8 (the black coatings in OST 92-1480-78 have A_s 0.70–0.95, i.e. reflect ≥5 %; `101113` is ≈0.5 %) | OST 92-1480-78; #13 dark rails ≥0.23 of white in a flat scan |
| paint.red | b3241c 0.5 | keep; add faded variant `9a5a5a` | #13 faded maroon 0.44 of white |
| paint.orange / yellow / green | — | keep (markings, no exterior evidence) | — |
| metal.aluminium | c9cbcd 0.35 1 | `dcdddf` 0.25–0.4 1 | OST: chem-polished Al A_s 0.13–0.30 → R 0.70–0.87 |
| metal.aluminium.matte | b4b6b8 0.6 1 | split: anodised (metal) `c4c6c8` 0.45–0.6 1; white anodic film (dielectric) `cfd0cc` 0.5 **0** | OST class 1: A_s 0.15–0.45 |
| metal.anodized.gold | c08a2e 0.4 1 | keep; anisotropy 0.6 for braid | #9, #12; dossier 01 "bronze disc" |
| metal.anodized.black | 17181a 0.5 1 | `232426` 0.45 **0** (dye/oxide layer is dielectric) | OST A_s 0.70–0.95 |
| metal.steel | a6a8aa 0.3 1 | `b8babc` 0.3 1 | [physics, not measured here] |
| metal.titanium | 8d8a85 0.45 1 | `b5b0a8` 0.45 1 | [physics, not measured here] |
| metal.nozzle | 6b5a4e 0.5 1 | outside `b8babc` 0.4 1; inside `3a3430` 0.6 0 + soot decal | #3, #16 |
| metal.copper | b87333 0.4 1 | `c98a62` 0.35–0.5 1 (hatch ring), anisotropy 0.3 | #26, #49 |
| metal.brass | b5a26a 0.4 1 | `d8c48a` 0.4 1 | [physics] |
| blanket.green | 55735f 0.8 | `5b7d6b` 0.7; sheen 0.6, sheenColor `dfe8e2`, sheenRoughness 0.35 | #2 measured |
| blanket.grey | 8e9296 0.8 | for the 1984 ПхО: `a8a9a4` 0.4, metalness 0.5, crinkle normal 5–20 mm | #28; dossier 01 |
| blanket.grey.dark | 45484b 0.8 | `2c2e31` 0.6; sheen 0.5 `9aa0a8` (Soyuz T/TM) | #15, #39 |
| blanket.white | dedcd4 0.8 | `dcd8c8` 0.85; sheen 0.4; rip-stop 5–10 mm texture | #16 |
| blanket.black | 1c221f 0.8 | keep | — |
| blanket.foil | c8c4b8 0.3 1 | keep; roughness 0.15–0.45 by crease; requires env | lab |
| solar.cells | 0d1226 0.2 0.1 | per-cell `0a1638`…`1a2350`, base rough 0.3, **metal 0**, clearcoat 1 @0.02 + sun widening, tilt σ 0.5–1° | #12, #17, #20, #30 |
| solar.cells.gaas | 10141f 0.2 0.1 | keep, but GaAs on Salyut-7 is unverified | — |
| solar.back | e2e0d8 0.7 | `ddd5bd` 0.9 + grid; add striped add-on back | #11, #29, #39 |
| glass.porthole | 0b0d10 0.05 | `0b0f0d` 0.02, clearcoat 1, + interior parallax | dossier 01 "green glass" |
| glass.lens | 0a0c12 0.03 | keep | — |
| fabric.white | dddbd2 0.9 | `d9d2c0` 0.85, sheen 0.3 | #27, #28, #34 |
| fabric.beige | b8ab90 0.9 | keep | — |
| polymer.* | — | keep | — |
| composite.terracotta | 8a4a32 0.7 | **`b2764b` 0.75–0.85** (range `9a6440`–`c2845a`); seams; aged ×0.8 | #29, #39 measured |
| light.* | — | keep | — |

Missing materials to add:

| Identifier | Base | Roughness | Metalness | Extras |
|---|---|---|---|---|
| composite.terracotta.aged | `8c5a36` | 0.8 | 0 | — |
| paint.white.stained | white × `a8a48a`·1.25 | 0.7 | 0 | — |
| blanket.silver.crinkle | `a8a9a4` | 0.4 | 0.5 | — |
| blanket.charcoal.sheen | `2c2e31` | 0.6 | 0 | sheen `9aa0a8` |
| blanket.glasscloth.aged | `cfc8b2` | 0.85 | 0 | sheen 0.4 |
| solar.back.striped | `ddd5bd` / `c8b894` stripes | 0.9 | 0 | — |
| harness.gold.braid | `c59a45` | 0.4 | 1 | anisotropy 0.6 |
| tape.frame.rusty (Mir only) | `9a5a32` | 0.7 | 0 | — |
| decal.soot | `2a2420` | 0.9 | 0 | radial fan |
| decal.silicone.brown (Mir only) | `6b4a2a` | 0.6 | 0 | crazing normal |
| fabric.orlan | `d9d2c0` | 0.85 | 0 | — |
| fabric.orlan.stripe.red | `b02a22` | 0.85 | 0 | — |
| fabric.orlan.band.blue | `2f4f9a` | 0.85 | 0 | — |
| helmet.white.scuffed | `e8e6df` | 0.4 | 0 | clearcoat 0.5 |
| visor.gold | `ffd27a` | 0.05 | 1 | — |
| metal.hatch.copper | `c98a62` | 0.4 | 1 | — |
| glass.porthole.green | `0b0f0d` | 0.02 | 0 | clearcoat 1 |

## Sources (fetched or searched in this session)

NASA fact sheets:
- https://nssdc.gsfc.nasa.gov/planetary/factsheet/sunfact.html
- https://nssdc.gsfc.nasa.gov/planetary/factsheet/earthfact.html

NASA Earth Observatory:
- https://earthobservatory.nasa.gov/features/EnergyBalance/page4.php

NASA technical reports (NTRS):
- https://ntrs.nasa.gov/citations/19990116723 (de Groh & McCue, NASA/TM-1999-209399)
- https://ntrs.nasa.gov/citations/19930019088 (Jaggers et al., LDEF M0003-18)
- related Mir array results: https://ntrs.nasa.gov/citations/20010028475 and https://ntrs.nasa.gov/citations/20040086988 (search results)

Soviet coatings standard (OST 92-1480-78):
- https://dnaop.com/html/81799/doc-%D0%9E%D0%A1%D0%A2_92-1480-78

Salyut-7 cameras:
- https://informahealthcare.com/doi/abs/10.1080/07493878.1989.10641753 (abstract snippet via search; page returned 403)

Visualisations:
- https://eyes.nasa.gov/apps/earth/
- https://heavens-above.com/ISS_3D.aspx
- https://catalog.data.gov/dataset/nasa-3d-models-mir
- https://www.magnopus.com/projects/mission-iss
- https://www.space.com/space-explorers-iss-experience-vr

Salyut-7 add-on arrays (Progress 21, two 9 m² extensions, May 1984):
- https://en.wikipedia.org/wiki/Salyut_7 (search result)

Photographs: see §1.

## Could not verify here

- The visible reflectance and α_s of the Soviet white radiator enamel. The white Y ≈ 0.78 is assumed; the Soviet standard found covers only galvanic/anodic coatings.
- The exact outer layer of ЭВТИ on Salyut-7 and Soyuz T: which cloth, and whether a metallised outer layer explains the 1984 "silvery" look.
- GaAs cells on the Salyut-7 add-on panels (no source found). Also the cell dimensions on Salyut-7 arrays.
- Film stocks (Svema, ORWO, Kodak) and lens focal lengths actually used on Salyut-7. Only the camera models come from an abstract snippet.
- Which label of the duplicated EVA frame (#34/#52) is correct. The date of #70.
- The +41 % α_s figure for the Mir handhold fabric (search summary only, not the paper).
- Earthshine colour as a function of cloud cover. The lab used an assumed (0.80, 1.00, 1.25).
- GPU frame costs. All lab timings are SwiftShader and say nothing about real GPUs.
- Whether sun-disc roughness widening gives the per-cell sparkle in practice (proposed, not run).
- The engine of Mission: ISS and of the Google Arts & Culture viewer.

## Gotchas

- Print colour is not albedo. One frame printed twice ranged from warm brown to cool with blue (#34/#52). Fit ratios within a frame, never absolute print RGB.
- Your eye adapts. The Soyuz TM radiator looked light grey on screen but measured only sRGB 61–111.
- SpaceFacts categories are unreliable. 27 items were mis-filed (photographs under "drawings"; paintings, diagrams and B/W frames under "photos"), and one frame carries two mission labels.
- In r187, `HemisphereLight.intensity` behaves as irradiance, the same convention as `DirectionalLight`. Do not divide or multiply by π.
- Procedural grids (cells, quilting, seams) must fade to their mean once cells drop below about 2 px. Even with that fix, a far array stayed grey-lavender in the lab. Bake to mipmapped textures.
- With a point-light sun, a clearcoat of roughness 0.06 makes every cell glint at once. The mosaic needs a smoother coat plus a sun-disc term.
- Metal and foil under a black environment render black. Hook the Earth environment from dossier 07 into every metallic material.
- With `outputColorTransform = false` you must apply your own OETF. Clamp HDR (`min(64)`) before bloom; half floats overflow above 65504 (dossier 07).
- AgX desaturates warm mid-tones; terracotta became salmon. Use the film chain, or a punchier look, for "photo" modes.
- Downloads: upload.wikimedia.org returned 429; thumb.wikimedia.org works only at standard widths (1920/500, otherwise 400). informahealthcare returned 403; I did not fight it.
- Do not reproduce data-back imprints, film rebates or scratches outside an explicit photo mode. They are artefacts, not the look of the hardware.
