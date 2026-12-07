# 11 — Systems and procedures for a functional simulation: Soyuz T, rendezvous and docking, Salyut-7 systems, the 1985 rescue

Topic key `systems`. Compiled 2026-12-07. Units: metres, degrees, kg, s, N; pressure also in mm Hg where the instruments and sources use it (1 mm Hg = 133.32 Pa). Confidence tags: [A] two or more independent sources agree; [B] one credible source; [C] measured or computed by me (object and method named); [D] my estimate or inference. Times are UTC unless marked ДМВ (декретное московское время, UTC+3, the time base of Savinykh's diary) or МСК (Moscow civil time: UTC+4 in summer time, 31 Mar – 29 Sep 1985; UTC+3 otherwise). Source keys are in §13, lab scripts at the end. Every Russian quotation was checked word for word against a local copy of its source.

Fact-check pass (topic key `systems-verify`, 2026-12-07): 43 claims were re-checked against evidence independent of the original citation: other publications, my own SGP4 runs (python-sgp4 with my own Sun and shadow code, not the project's satellite.js scripts), my own 300–600 dpi readings of the SOYCOM drawings, the Soyuz T-13 element sets, and arithmetic. Errors are corrected in place and marked "(corrected, §16)"; evidence and verdicts are in §16 Verification log. Biggest changes:
- Fig. 8-9: Ω_ЛВ max is ≈1.45× higher than first read (0.17 °/s at 1 km, 0.35 °/s inside 0.4 km); ρ'min is −3 m/s, not −1.5; the 25-min isochrone starts at 3.4 km.
- Thrusters: ДПО-Б 21/22/25/26 are radial (K2 resolved). The direction of the aft ДПО-Б cant is disputed and no longer fixes the CoM.
- The ССВП limits rest on SOYCOM alone, so they are [B].
- T-13 saw the station on its 33rd orbit and docked on its 34th, not the 35th.
- The Aug 1986 boost reached 474 km mean, not 500.
- The array panel is now dossier 01's corrected 2.95 × 6.55 m.
- Added: a 34 V charge cut-off, the Soyuz 23–34 V bus, the T-13 phasing orbit and the БПС fallback approach.

## Ten-line summary

1. **Soyuz T**: 6 850 kg at launch [A], ≈6 600 kg at the T-13 final approach [D]; КТДУ-426 3.09 kN, Isp 292 s [A]; 14 ДПО-Б of ≈135 N and 12 ДПО-М of ≈26 N [A]; derived accelerations: closing 0.077 m/s², backing and lateral 0.041 m/s², main engine 0.47 m/s², pitch or yaw 0.17 °/s² per ДПО-М [D]; the РУО commands a rate (0.8 °/s at the soft stop, 2.4 °/s at the hard stop) and holds attitude at neutral [B].
2. **Igla** needs a live target that keeps its docking port turned to the ship [A]; Soyuz T flew one-day profiles of ≈25.5 h [A]. T-13 (Igla removed) took 50.17 h: anti-missile radars tracked the station, the last 4.4–7 km were flown by hand with the commander ranging on the ЛПР-1 laser rangefinder (145–6000 m, ±10 m) and the flight engineer timing with a stopwatch and an «Электроника Б3-36», and the on-board computer derived the relative motion from what they entered [A].
3. **Manual approach law** (SoyCOM chart, Soyuz TM; my reading [C] of a [B] source):
   - closing rate under ρ'max: 8 m/s beyond 2.8 km, 5 m/s at 1 km, ≈2.6 m/s at 0.5 km;
   - line-of-sight rate under Ω_ЛВ max: 0.08 °/s at 5 km, 0.10 at 2 km, 0.17 at 1 km, 0.30 at 0.5 km, 0.35 inside 0.4 km;
   - ρ'min = −3 m/s (the ship may still be opening);
   - a second bold curve (5 → 3.5 → 1.8 m/s) has no legible label, so its meaning is unknown (§3.4);
   - the 15, 20 and 25 min isochrones start at rest at 1.0, 2.1 and 3.4 km (corrected, §16).
4. **ССВП docking** [B] (SOYCOM; KOS only reproduces it) (corrected, §16): contact at Vx 0.1–0.35 m/s, Vy,z < 0.1 m/s, roll ±10°, pitch and yaw ±7°, rates ±0.6 °/s, miss ±340 mm; capture → retraction → 8 hook locks close (3–5 min) → head latches retract (2–3 min); then a 45–60 min leak check and hatches opened by hand [B].
5. **T-13 scenario, 8 June 1985**: orbital sunrise 08:09:10 UTC [C]; station seen at ≈10 km, "красная-красная, в десяток раз ярче, чем Юпитер"; first call 7.2 km at 12.8 m/s; manual control from 4.4 km (7.8 m/s, 1.5 km miss); hover at ≈200 m; fly-around; contact at 08:50 UTC on the ship's 34th orbit [C], 16 min before shadow and ≈30 s after the last land station of a 19-min pass over the USSR dropped below 5° [A/C].
6. **Salyut-7**: 19 824 kg as quoted everywhere (dossier 01: that is the Salyut-6 figure; ≈19 920 kg is implied for Salyut-7) [B, disputed]; attitude system «Каскад» (IR vertical, ion sensors, gyros, sights) [A] and the «Дельта» navigation system [B]; ОДУ with 2 × 2.94 kN engines, 32 × ≈137 N thrusters and 6 tanks, refuelled by Progress [A]; each solar array turns about its own radial axis [A]; decay 45–280 m/day depending on the date; Kosmos-1686 boosted it to 474 km mean in August 1986 [C].
7. **Power**: 3 arrays (51–60 m², ≈4–4.5 kW when new) and a Cd-Ni buffer battery of 8 blocks («блок 800») [A]; one stuck charge sensor can stop all charging [A], and it cut the arrays off at 34 V [B]; model the bus as 23–34 V [D]; on 11 Feb 1985 a ground restart of a tripped transmitter burned out the command radio link and the batteries ran flat, with four versions of why charging stopped (§6.2); the 9–26 June revival is listed step by step in §6.3.
8. **Atmosphere**: nominal 700–960 mm Hg, pO2 160–240, pCO2 ≤ 7–9 mm Hg, 19–24.5 °C [B]; on 8 June 1985 the ПхО held 693 mm Hg at +3…+4 °C, with frost on the structure [A]; +15 °C on 19 June; humidity normal only at the end of July [B].
9. **Communications**: 19 НИП ground stations plus the ЦКП, with coordinates [B] (count corrected, §16); on 8 June 1985 ≈12 passes a day, mostly 5–25 min (≈3 h in all), and ≈7 h of silent orbits [C], plus tracking ships; call signs «Памир» (T-13) and «Чегет» (T-14) [A]; ЦУП «Заря» [B].
10. **Suits, instruments, orbit**: Orlan-Д/ДМ at 0.40 kgf/cm² O2 (392 hPa, usually quoted as 40 kPa) with umbilical power and voice, 5–6 h [A]; the 2 Aug 1985 EVA timed against computed light and Evpatoria passes [C]; Globus ИНК with period counter, «МП/З/ОТКЛ» switch and 1 Hz 27 V ratchet drive [B]; six element sets with β and the day/night split [C], whose computed sunrises match the diary to the minute.

## 1. Conventions and frames

| Item | Definition | Conf. / source |
|---|---|---|
| Station x | from the FRONT docking plane (mating plane of the ПхО docking unit) toward aft; x = 0 at that plane | project, dossier 01 |
| Station azimuth θ | 0° at the dorsal array (plane III), increasing clockwise looking front→aft: II = 90°, I = 180° (nadir side, science opening), IV = 270° | project, dossier 01 |
| Crew's sides | "правый борт" = plane IV. Dzhanibekov, 9 June 1985: "та панель, которая находится по правому борту, ее солнечные батареи направлены вниз. Это — четвертая плоскость". "Right" is therefore meant facing forward (toward the ПхО) with the head toward plane III; dossier 03 also calls the az-270° array "starboard". Floor = plane I | [A] SAV, dossier 03; floor [D] |
| Station body axes (dynamics) | +X_st = +x (aft); +Z_st toward θ = 0° (plane III); +Y_st toward θ = 270° (plane IV); right-handed | [D] project frame only. No Soviet axis labels for Salyut-7 were found; the diary's station «ось у» (18 June 1985, §5.3) may be either the I–III or the II–IV axis |
| Soyuz x | 0 at its own docking plane (ССВП ring mating plane), +X toward the engine | dossier 02, SOYCOM |
| Soyuz azimuth φ | 0° at stabilisation plane I (the side of the Igla dish mast, opposite the ВСК periscope on plane III); clockwise looking from the docking end toward the engine: I 0°, IV 90°, III 180°, II 270°. +Y → plane I, +Z → plane IV; wings on II and IV | [B] dossier 02 |
| Soyuz at the front port | θ = θ0 − φ, where θ0 is the station azimuth of Soyuz plane I. With θ0 = 0°: Soyuz II and IV face station II and IV, Soyuz I faces station III, Soyuz III faces station I | [C/D]. Photo P5 of dossier 03 (T-5 at the front, 1982) shows the Soyuz wings parallel to the lateral arrays, so θ0 = 0° or 180°; the 10 June 1985 manoeuvre favours 0° (§6.3) |
| LVLH (relative motion) | origin at the station CoM; x_L along the orbital velocity (V-bar); z_L radially outward; y_L = z_L × x_L (orbit normal) | project choice |
| Relative quantities | ρ range; ρ' = dρ/dt (negative = closing; SoyCOM charts plot closing speed as positive); Ω_ЛВ inertial angular rate of the line of sight (линия визирования) | SOYCOM |
| Diary time base | ДМВ = UTC+3, checked three ways (§11.4): launch "в 09.39.51.932" = 06:39:52 UTC; station seen "в 11 часов… сразу после выхода из тени" vs computed sunrise 08:09:10 UTC; Progress-24 on the TV screen at 5.48 vs computed sunrise 02:47:00 UTC | [A] SAV + [C] |
| Pressure | 760 mm Hg = 101.3 kPa; 400 hPa = 300 mm Hg = 0.408 kgf/cm²; 1 kgf/cm² = 980.7 hPa = 735.6 mm Hg, so the Orlan's 0.40 kgf/cm² = 392 hPa = 294 mm Hg | — |

## 2. Soyuz T flight dynamics (item 1)

### 2.1 Masses and propellant

| Quantity | Value | Conf., source |
|---|---|---|
| Launch mass (spacecraft only) | 6 850 kg | [A] dossier 02, SF, AX |
| T-13 changes | third seat and the automatic rendezvous system (Igla) removed. At the right-hand window: the ЛПР-1 rangefinder, the extra wide-angle sight ВП-1 and duplicate hand controllers. Extra propellant, water and air regenerators. HB2: night-vision devices "на тот случай, если им придется стыковаться на ночной стороне" | [A] KON, AIF, HB1, HB2, HB3. The removed seat was probably the right-hand one, which freed the right window [D] |
| Propellant (N2O4/UDMH, shared by the КТДУ and the ДПО) | ≈700–900 kg capacity (K11); Soyuz TM tables give 440–892 kg | [B] each; use 880 kg full for T-13 [D] |
| Tanks | two sections, each with 1 oxidizer and 1 fuel tank (БО1/БГ1, БО2/БГ2) and 2 helium spheres (ШБ1–4); squib valves ПК1/ПК2 join the sections | [B] SOYCOM p. 123 (TM) |
| Mixture ratio; pressures | O/F 1.85; tanks 14–22 kgf/cm²; helium 350 → 30 kgf/cm² | [B] SOYCOM |
| Mass at the start of the manual approach, 8 June | ≈6 550–6 650 kg | [D]: phasing from a ≈200 × 230 km insertion orbit (198 × 222 km per ru.wiki) up to 357 km needs ≈100–120 m/s, i.e. ≈240–290 kg at Isp 292 s |
| T-13 phasing orbit (added, §16) | ≈298 × 334 km mean (P 90.84 min) from the 5th orbit (6 June 13:51 UTC) to at least the 31st (8 June 05:14 UTC). On it the ship gained ≈3.4° (≈400 km) on the station per orbit. The final raise to 357 km (≈25–35 m/s) came in the last three hours before docking | [C] planet4589 element history S15804 (Soyuz T-13), mean heights from the Kozai mean motion |
| Propellant per 1 m/s | ≈2.3 kg (КТДУ); ≈2.7 kg (ДПО-Б) | [D] m·Δv/(Isp·g0) |
| Manual approach budget from 4.4 km | ≈15–25 m/s, ≈40–70 kg | [D]: braking 7.8 m/s, lateral nulling 3–5, fly-around 3–6, berthing and margin |

### 2.2 Engines (КДУ)

| Engine | Count | Thrust | Isp / flow | Notes | Conf. |
|---|---|---|---|---|---|
| КТДУ-426 (СКД, сближающе-корректирующий двигатель) | 1, on the axis at the aft end | 315 kgf = 3 089 N | 292 s; ≈1.07 kg/s | gimbal ±5° (TM); chamber 8.68 atm; single burn ≤ 570 s; unit mass 270 kg; nozzle covers open in 15–25 s. E50 on 7К-СТ: pressure-fed, gimballed chamber, four axial ДПО as backup | [A] thrust and Isp (KOS, KBHM); AX gives 400 kgf (K1); [B] E50 |
| ДПО-Б (11Д428А), berthing and attitude | 14 (Nos. 13–26) | 13.3 kgf (TM) / 14 kgf (T) = 130–137 N | 55 g/s → ≈245 s | the 4 aft ones (13–16) form the backup deorbit engine ДПО-Бт | [A] |
| ДПО-М (11Д427), attitude | 12 (Nos. 1–12) | 2.7 kgf (TM) / 2.5 kgf (T) = 25–26 N | 11 g/s → ≈245 s | — | [A] |
| Feed | ДПО-Б and the odd ДПО-М on manifold 1, the even ДПО-М on manifold 2; valves ЭКО3/ЭКГ3 join them | — | — | — | [B] SOYCOM |

### 2.3 Thruster map

Numbers and planes are from SOYCOM КДУ Fig. 1 (p. 122; the same drawing as kosmonavtika fig3-2-6). Positions were read by me on that figure, scaled on the 2.72 m ПАО diameter [C]. Soyuz T is assumed to share the TM layout [D].

| Thrusters | Plane (φ) | x (m) | Force on the ship | Use |
|---|---|---|---|---|
| ДПО-Б 13, 14, 15, 16 | I, II, III, IV | ≈6.9 (aft ring) | −X (toward the docking end), 4 × F cos 20° together. Nozzle axes at 20° to the ship axis. The direction of the cant is disputed (K19). As printed in SOYCOM Fig. 1 and in the kosmonavtika redraw (fig3-2-8), the nozzle of 13 points aft and toward the axis. If so, the thrust lines cross the axis ≈3.3 m behind the aft ring, not at the CoM (corrected, §16; was "canted 20° outward; their lines of action cross the axis near x ≈ 3.9, i.e. near the CoM") | closing; ДПО-Бт deorbit |
| ДПО-Б 17, 18 | IV, II | ≈4.4–4.9 (forward ring, ПАО adapter) | +X | backing off, braking |
| ДПО-Б 19, 20 | I | forward ring | −Y; radial, parallel nozzles | lateral |
| ДПО-Б 23, 24 | III | forward ring | +Y; radial, parallel nozzles | lateral |
| ДПО-Б 21, 22 | II | forward ring | +Z; radial nozzles splayed ≈±13° either side of the plane, so a pair gives 2 × F cos 13° ≈ 263 N | lateral. K2 resolved as radial on SOYCOM section B-B at 300 and 600 dpi; dossier 02's "tangential" does not fit the drawing (corrected, §16) |
| ДПО-Б 25, 26 | IV | forward ring | −Z; radial, splayed like 21 and 22 | lateral |
| ДПО-М 1–2, 3–4, 5–6, 7–8 | I, II, III, IV | ≈6.9 | radial exhaust; ±Y/±Z force ≈2.8 m behind the CoM | pitch, yaw |
| ДПО-М 9, 11 and 10, 12 | II and IV | forward ring | tangential | roll [C] (section B-B) |

### 2.4 Mass properties and control authority [D]

| Quantity | Value | Basis |
|---|---|---|
| CoM | x ≈ 4.1–4.2 m | [D] module build-up with dossier 02's masses and stations: БО 1 100 kg at x ≈ 1.15, СА 3 000 kg at ≈3.7, ПАО 2 750 kg at ≈5.85, wings ≈2 × 60 kg. Result: 4.17 m at launch, ≈4.10 m at 6.6 t. The thruster cant cannot fix it (corrected, §16; was "x ≈ 3.9–4.2, the canted aft ДПО-Б lines of action meet the axis near x ≈ 3.9 [C]") |
| I_xx | 4–5 × 10³ kg·m² | [D]; module build-up 4.6–5 × 10³ |
| I_yy ≈ I_zz | 2.3–3 × 10⁴ kg·m² | [D] 6.6 t spread over 7 m; module build-up I_yy ≈ 2.4–2.5 × 10⁴, I_zz ≈ 2.3 × 10⁴ |
| Closing (−X), 4 aft ДПО-Б | 4 × 135 × cos 20° = 507 N → 0.077 m/s² | from [A] thrust |
| Backing (+X), ДПО-Б 17 + 18 | 270 N → 0.041 m/s² | |
| Lateral ±Y (parallel pair) / ±Z (splayed pair) | 270 N / 263 N → 0.041 / 0.040 m/s² | |
| One aft ДПО-Б alone | ≈280 N·m (lever ≈2.1 m) → ≈0.65 °/s² if the nozzles point toward the axis as printed; ≈10–50 N·m if they point outward | [D], K19 |
| КТДУ | 3 089 N → 0.47 m/s² | |
| Pitch or yaw, one ДПО-М | 26 N × 2.8–2.9 m ≈ 75 N·m → 0.17 °/s² (pair 0.34 °/s²) | |
| Roll, one ДПО-М at r ≈ 1.1 m | 29 N·m → 0.37 °/s² | |
| Time to reach 0.8 °/s | ≈2.5–5 s | |
| Minimum impulse bit | ≈0.05–0.1 s per firing | [D] not published |

Simulation note [D]. Integrate translation and rotation at the project's fixed 1/120 s step. The forward-ring lateral ДПО-Б sit ≈0.5 m from the CoM, so each lateral burn leaves a small pitch or yaw torque. The attitude loop (БЦВК, or the БУПО in the analogue circuit) cancels it with ДПО-М pulses; that coupling is what makes manual translation feel real.

### 2.5 Control modes (СУД: digital circuit ДК with the «Аргон-16» БЦВК, analogue circuit АК with the БУПО)

| Mode | What it does | Numbers | Conf. |
|---|---|---|---|
| ОСК | builds and holds orbital attitude (IR vertical + gyros) | ≤ 15 min to build; 1.5°; < 1 kg propellant | [B] SOYCOM p. 109 |
| ИСКТ | inertial attitude hold | drift ≤ 1.1 °/h | [B] |
| Programmed turn | automatic turn to a computed attitude | 3.5 °/s in the approach phase and in descent before separation; 0.3 °/s when the turn angle is < 36°; otherwise a rate that completes the turn within 120 s | [B] p. 109 |
| ГВЦ example cycle (Fig. 6) | 1 «Закрутка осью Y на Солнце» → 2 build ОСК with a 180° turn about Y (ОСКр) → 3–4 hold ОСКр → 5 turn about Z and fly in ОСКр → 6 correction burn in ИСКТ → 7 solar orientation (Y axis) built by hand in РО АК → 8 «Закрутка осью Y на Солнце» and СУД off | ω_закр = 2.2 °/s; turn ω'z = 0.75 °/s; orbital ω''z = 0.067 °/s | [B] SOYCOM pp. 108–109 |
| РОДК (manual, digital) | РУО deflection → commanded rate through the БЦВК; ВСК-4 for reference | law below | [B] |
| РО АК (manual, analogue) | РУО → БУПО → thrusters; РУО at neutral = 3-axis hold | same law | [B] |
| РУД (manual berthing) | command «РУД» on the КСП; РУО and РУД both live; translation along X, Y, Z while the РУД is deflected | on/off per axis [D] | [B] |
| АК limits | the analogue circuit covers manual approach from ≤ 5 km, berthing, docking and the deorbit burn | — | [B] p. 109 |
| T-13 special program | 7 June 1985: "Провели тестовую закладку специальной программы сближения со станцией «Салют-7», проверяли работу двигателя ориентации корабля" | — | [B] SAV |

**РУО law** [B, SOYCOM Fig. 5, p. 108; ratios measured by me on the chart, C]: dead zone ≈15–20 % of the soft-stop travel; linear to 0.8 °/s at the soft stop (МУ, мягкий упор); steeper to 2.4 °/s at the hard stop (ЖУ, жёсткий упор), reached at ≈1.4–1.45 × the МУ travel; flat beyond. Symmetric, on each axis, the same in АК.

**T-13 controls and approach attitude.** A normal approach was nose first: "Мы шли осью «X», продольной осью корабля на станцию… А сейчас мы шли иллюминатором" [B SAV]. T-13 came in "по-крабьи, боком" with its right-hand window toward the station [A SAV, KON]; that is probably plane II, φ = 270° [D, from dossier 02]. The crew sat in the СА with the СА–БО hatch closed, so the T-13 equipment was at the СА's right window [D]. The commander flew the far approach with the duplicate handles there, ranging on the ЛПР-1 [A HB1, HB4, KON]. At about 50 m he was to move to the standard handles for berthing ("сблизившись до примерно 50 метров, пересесть, переключить ручки управления на штатные") [B HB1].

## 3. Rendezvous and docking (item 2)

### 3.1 Igla

| Item | Data | Conf. |
|---|---|---|
| Developer, history | НИИ точных приборов (НИИ ТП), which also built its successor Kurs (E50). First prototypes late 1965; first automatic docking 30 Oct 1967 (EW) | [B] each |
| Principle | radio system with active (ship) and passive (target) sets; measures range, range rate and line-of-sight angles | [A] EW, MHH |
| Target cooperation | E50: Igla "требовало непрерывной ориентации станции стыковочным агрегатом на корабль и приводило к большим затратам топлива", which is why Kurs replaced it. MHH: Kurs "could lock on even if its antennas were not aligned". Progress-24 diary: "в 4.29.15 станция начала разворачиваться навстречу «Прогрессу»" | [A] E50, MHH, SAV |
| Antennas | Commons diagram, image R1 (§14) | [B] |
| Working ranges | 1970s practice (E50): Igla, "начиная с дальности 25 км, сводила взаимно ориентируемые корабли на расстояние 100 метров"; the commander then switched to manual and docked with the optical sight, the external TV camera and the hand controllers, using the light indices («огни-индексы») on the passive craft. HB2: link at 20–25 km | [A] E50, HB2 |
| Failures | Soyuz-15 (1974): failed to dock to Salyut-3, no manual backup; Soyuz-23 (1976): failed to dock, too little propellant for a manual attempt [B EW]. T-6 (1982): Igla dropped out under 1 km and Dzhanibekov docked by hand [B KON]. T-8 (1983): the Igla antenna did not deploy and the manual attempt nearly hit the station [B KON] | as given |
| T-13 | Igla removed; the dead station could not answer | [A] |

### 3.2 Profiles and timelines

| Flight | Launch → docking | Notes | Conf. |
|---|---|---|---|
| Soyuz T-5, T-6, T-7, T-9, T-10, T-11, T-12, T-14 | 25.63, 25.28, 25.34, 25.56, 26.6, 25.37, 25.59, 25.6 h | one-day profile; automatic Igla with manual backup | [A] SF |
| Soyuz T-13 | 06-06 06:39:52 → 06-08 08:50 UTC = 50.17 h | Two-day profile. E50: the station's orbit was measured with the radars of the anti-missile defence; "Параметры движения корабля относительно станции вычислялись бортовой цифровой машиной по информации, которая вводилась космонавтами, использовавшими для наблюдения станции и проведения необходимых измерений оптические приборы и лазерный дальномер". TASS: "было проведено несколько коррекций траектории движения, в результате которых корабль приблизился к станции «Салют-7» на заданное расстояние. Дальнейшее сближение выполнялось экипажем вручную с использованием аппаратуры определения дальности и бортового вычислительного комплекса". KON: the launch time was chosen so that the crew would see the station "на 35 витке". By the T-13 element sets (NORAD revolution numbers) and my count of ascending nodes, the sighting at 08:09 was on the 33rd orbit and the docking on the 34th; the 33rd node fell at 08:16:10 (corrected, §16) | [A] E50, SAV (TASS quoted), SF; orbit count [C] |
| Progress-24 (aft port), 23 June 1985, ДМВ | rendezvous mode 4.22.30; ranges from 4.28; 4.29.15 the station turns toward the ship; 4.30.10 closing at 30 m/s, "немного выше расчетной". The crew read lateral rates and range to the ЦУП, "так как у них телеметрии еще не было"; from 3 km the ground had range and rate itself. TV picture at 5.48; from 400 m in the berthing zone "как по рельсам"; light contact, retraction, hooks closed; docked 02:54 UTC | station in gravity-gradient stabilisation for the approach (planned 20 June) | [B] SAV; [C] sunrise 02:47:00 UTC |

### 3.3 Automatic final approach (Kurs era, TM; for an "automatic" mode)

| Item | Value | Conf. |
|---|---|---|
| Automatic approach start | ρ ≤ 900 km | [B] SOYCOM |
| Lateral correction | lateral impulse ≈80 min before the transfer to proximity operations; aim point 1 km out on the station's ОСК Z axis | [B] |
| Reduced radar test | at ρ = 15 km | [B] |
| Braking | ΔV_скд3 at ρ = 3–5 km; the aim point then moves to 300 m on the docking-unit X axis; ΔV_скд4 correction | [B] |
| Transition to proximity | ρ < 400 m, \|ρ'\| < 2 m/s, \|Ω_ЛВ\| < 0.3 °/s; then fly-around to the chosen port, station-keeping, berthing | [B] |
| Station-keeping | 100–200 m | [B] |
| Contact | 0.1–0.35 m/s | [B] |
| Ballistic precision approach (БПС, «баллистическое прецизионное сближение»), the fallback when the СУД can no longer estimate the relative motion (added, §16) | Ground-guided manoeuvres put the ship 8 km ahead of the station. There its relative velocity is nulled and it keeps station with a phase offset. A two-impulse manoeuvre then puts it on a co-elliptic orbit (constant height difference), along which it drifts slowly into ρ < 1.5 km. The scheme needs extra radio-tracking passes and meets the manual-transfer criteria with P > 0.6. It is the TM-era descendant of the T-13 method [D] | [B] SOYCOM §8.2.4.3, p. 186, Fig. 8-11 |

### 3.4 Manual approach

**ЛПР-1 «Каралон-М» (1Д13)**, a military laser rangefinder, "лазерный прибор разведки" [A HB1, KON, RW]:

| Parameter | Value | Conf. |
|---|---|---|
| Range | 145–6000 m through a spacecraft window (SOYCOM). Military spec 145 m – 20 km; 5 000 m on a tank-size target (RW) | [B] each |
| Error | ±10 m (SOYCOM); RMS ±3.5 m (RW) | [B] each |
| Field / magnification | 6.7° (SOYCOM); ×7 (RW) | [B] each |
| Mass | 2.5 kg with its power source | [B] RW |
| Mounting (TM) | special bracket on the БО cupola or window; cable to the БВК-1 calculator, which derives range rate from two ranges | [B] SOYCOM p. 87 |
| Measurement cycle | aim through the right (optical) ocular; press and hold «ИЗМЕРЕНИЕ 1», which ranges the target nearest the instrument; after 5 s a green ready light shows in the left (indicator) ocular; release; red digits then show the range in metres for 4 ± 1 s, all zeros = miss. Up to 5 doubtful readings in 20 are acceptable. The «ПОДСВЕТ ВКЛ» switch lights the reticle strokes for dark backgrounds | [B] SOYCOM pp. 86–87 |
| Battery | 300 measurements; 5 h continuous | [B] SOYCOM |
| Left-ocular indications | 5-digit range; target closer than the preset minimum; no probe pulse (all zeros); ready (green); battery low (red); several targets | [B] SOYCOM Fig. 4 |

T-13 used no БВК-1. Savinykh timed with a stopwatch and computed on an «Электроника Б3-36» [B KON for the model]. He fixed the calculator to his right leg with Velcro: "Я закрепил на ворсовую молнию на правой ноге свою «вычислительную машину» — калькулятор для вычисления параметров сближения" [A SAV, KON].

**Steering law** (SOYCOM Figs 8-8 and 8-9, printed p. 184 = PDF 182). Conditions: transfer to manual on the lit side at ρ < 5 km, ДПО only. Curve values are my readings on the 200 m × 1 m/s grid [C]. The fact-check re-digitised the chart at 400 dpi (§16).

| ρ | ρ'max (upper bold curve), m/s | second bold curve, m/s | Ω_ЛВ max, °/s (0.1 °/s per grid cell) |
|---|---|---|---|
| 5.0 km | 8.0 | 5.0 | 0.08 |
| 4.0–4.5 km | 8.0 | 5.0 | 0.085 |
| 2.8–3.5 km | 8.0 (flat beyond 2.8 km) | 5.0 | 0.09 |
| 2.5 km | ≈7.6 | 5.0 (flat from 2.3 km) | 0.09 |
| 2.0 km | ≈6.7 | ≈4.7 | 0.10 |
| 1.5 km | ≈5.9 | ≈4.0 | 0.12 |
| 1.0 km | 5.0 | ≈3.5 | 0.17 |
| 0.75 km | — | — | 0.23 |
| 0.5 km | ≈2.6 | ≈1.8 | ≈0.30 |
| ≤ 0.38 km | falls to 0 at ρ = 0 | falls to 0 at ρ = 0 | 0.35, flat to the axis |

The first reading gave Ω_ЛВ max as 0.05–0.25 °/s, about 1.45× too low. That fits a "0,2" tick taken on the third grid line below the ρ axis; its label box is centred on the second (corrected, §16).

Reading notes:
- Caption: «Критерии перехода в режим ручного управления и потребное время на ручное сближение до зависания».
- ρ'min:
  - The «ρ'min» label stands beside a bold horizontal line 3.0 grid cells below the ρ axis, from ρ = 0 to ≈2.76 km.
  - The isochrones run down onto that line, so the lower half carries ρ' as well as Ω_ЛВ.
  - ρ'min is therefore ≈ −3 m/s: the ship may still be opening at up to 3 m/s at transfer (corrected, §16; was −1.5 m/s).
- The second bold curve is therefore not the lower bound. Its label is not legible and its meaning is open (§15).
- Unexplained marks: a thin vertical connector at ρ ≈ 2.46 km joins ρ'max (≈7.5 m/s) to the 5 m/s level; a small «ω_лв, °/с» box sits in the top-left cell.
- Isochrones (time to station-keeping):
  - They cross ρ' = 0 at 1.0, 2.1 and 3.4 km for 15, 20 and 25 min (corrected, §16; was 3.2 km for 25 min).
  - The 15-min line starts at ρ = 0, ρ' ≈ −2.9 m/s; the 20- and 25-min lines start on the ρ'min line.
  - A higher initial closing rate shortens the time along each line.
- Cross-check: SOYCOM's Kurs criterion for the transfer to proximity operations, |Ω_ЛВ| < 0.3 °/s at ρ < 400 m (§3.3), sits just inside the corrected 0.35 °/s.
- Fig. 8-8 events: 1 ДПО burns to null Ω_ЛВ; 2 transfer to manual; 3 visual measurements possible; 4 ЛПР-1 measurements possible; 5 last СКД burn; 6 miss.
- The T-13 calls against the chart [D]:
  - 4.4 km at 7.8 m/s: just under the 8 m/s limit.
  - 3.17 km at 4.5 m/s: below the second curve.
  - 2 240 m at 6 m/s, "идем в графике": between ρ'max ≈7.2 and the second curve ≈4.9. The T-13 "график" was the crew's own graph, not necessarily this TM chart.
  - 980 m at 5 m/s: on ρ'max (≈4.9); Savinykh then said "начинай, гаси скорость".
- Sim use [D]: treat ρ'max, ρ'min and Ω_ЛВ max as the transfer criteria (hard advisories). Show the second curve as an unlabelled reference line, not as a limit.

**Procedure** (SOYCOM for TM; T-13 differences marked). Durations are [D] unless the source gives them.

| Step | Who | Action | Duration |
|---|---|---|---|
| 1 | ground / БЦВК | bring the ship inside the transfer criteria: ρ ≤ 5 km. T-13: manual from 7 km (E50) or 4.4 km (SAV), K3 | remote phase |
| 2 | TM: FE at the БО window. T-13: CDR at the right-hand window | repeated ЛПР-1 ranges. T-13: "Командир каждые тридцать секунд по дальномеру должен замерять расстояние до станции, а я делал расчет скорости, сравнивая с графиком" [B SAV] | ≈10 s per shot; every 30 s on T-13 |
| 3 | FE | range rate from two ranges; compare with the graph; call range, rate and fuel. T-13: "Замер дальности, второй замер через фиксированное время, вычисляю скорость. Володя непрерывно гасит боковую скорость и непрерывно докладывает о дальности"; "В руке - секундомер, перед глазами - панель управления, контроль расхода топлива" [B SAV] | continuous |
| 4 | CDR | РУО: keep the station still in the sight (Ω_ЛВ → 0) with lateral ДПО-Б. РУД: keep ρ' under ρ'max with ±X burns | 15–25 min |
| 5 | CDR | station-keeping at 50–150 m (TM); ≈200 m on T-13 | as needed |
| 6 | crew | TM: FE back to the СА; CDR flies around to the target port with РУО + РУД and the ВСК-4 «Причал» view | 5–15 min |
| 7 | CDR | berthing: align the crosses, close at ≈0.2–0.3 m/s, 0.1–0.2 m/s at contact | 3–10 min from 50 m |

**Phase correction** (TM, ΔV_пр = 10 m/s) [B SOYCOM]:
1. The ship pitches 90°, so −X lies along the ОСК Y axis (the local vertical).
2. The commander puts the ВСК-4 cross on the station.
3. The flight engineer enters a flag into the БЦВК.
4. The computer derives only the along-track phase error from the pitch angle: ΔX = Y·tg Δα − X.

### 3.5 Targets, sights and lights

| Item | Data | Conf. |
|---|---|---|
| ВСК-4 periscope (Soyuz) | on plane III; axis 6° off −Y; central field 15°; eight peripheral tubes 14° × 30°. Positions «Ориент» 0° (looks along −Y) and «Причал» 84° (looks forward, along −X). HB4: the standard periscope ("ВСК-1" in its text) "могла использоваться с расстояния нескольких сотен метров" | [B] dossier 10; [D] look directions; [B] HB4 |
| ВП-1 pilot sight | collimating sight: a half-transparent glass on which an integral light unit projects the reticle, for objects at infinity and the angle to the station. Field 10°; magnification 1; exit aperture 18 mm, offset 110 mm from the axis; 27 V; reticle brightness knob. TM: stowed in the right seat container for launch, fitted on the БО cupola before the approach, jettisoned with the БО. T-13: a "большая черная труба" at the right-hand window | [B] SOYCOM pp. 85–86; [A] KON, HB1 for T-13 |
| ВНУК-К night sight (TM) | image-intensifier attachment to the ВСК-4, or used alone through a window. Field 12 × 20° with the ВСК-4, 37° alone; gain 600 or 900; f = 36 mm, 1:1.8; a 30-min pause after every 5 h. For attitude checks and target acquisition in shadow | [B] SOYCOM pp. 82–85 |
| Station front-port target | white plate with a red cross near the front of the ПхО | [C] dossier 01 |
| Station aft rendezvous aids | outside the АО, as part of the rendezvous system: "антенны, световые индексы, мишени, телевизионная камера" | [B] OFF |
| Alignment call | "Кресты совмещены. Рассогласование корабля и станции в допуске… гашу скорость… ждем касания" (Dzhanibekov, 8 June 1985) | [B] SAV |
| Ship lights | floodlight «ФАРА» (КСП command) for work in shadow | [B] SOYCOM, dossier 10 |

### 3.6 ССВП docking mechanism

**Contact limits** [B SOYCOM pp. 60 and 144] (corrected, §16; was [A]). KOS reproduces SOYCOM, so it is not a second source; my word-for-word recheck against SOYCOM found no transcription error:

| Parameter | Limit |
|---|---|
| Longitudinal closing speed Vx | 0.1–0.35 m/s |
| Lateral speeds Vy, Vz | < 0.1 m/s each |
| Roll misalignment | ±10° |
| Pitch and yaw misalignment | ±7° |
| Relative angular rates | ±0.6 °/s |
| Centre miss (eccentricity) | ±340 mm |

**Mechanism data** [B SOYCOM]:
- Rod drive (ПСМ) force ≤ 1 500 kgf at retraction.
- Timings: rod extension 6–9.5 min (printed «6 ± 9,5 min», evidently a range); head-latch extension or retraction 2–3 min; hook opening or closing 3–5 min. The spread comes from bus voltage (23–34 V on Soyuz TM, §6.1).
- Hooks: 8 lock mechanisms on the ring, each with an active and a passive hook. Latching force 20 t, 40 t when both sides' hooks close.
- Separation: 4 spring pushers, 300 kgf in total, 0.15 m/s.
- Transfer hatch Ø 800 mm; system mass 200 kg; service life АСА 5 dockings, ПСА 20.

**Sensors and indications** [B SOYCOM]:

| Sensor | Count | Fires when | Indication |
|---|---|---|---|
| ДК1 contact | 4, under the four sectors of the rod head | head touches the cone | «КАСАНИЕ» |
| ДЗГ head capture | 2 | head latches catch in the cone receiver: first mechanical link | capture |
| ДК2 | at the head butt | head reaches the cone bottom: «СЦЕПКА»; if the limits were not met, a miss | «СЦЕПКА» / «ПРОМАХ» |
| ДКР undocking monitor | 2 | 40 mm ring gap during retraction; at undocking they confirm separation | — |
| ДЗС interface closed | 4 | 3.5 mm ring gap | interface closed |
| ДОГ interface sealed | 4 | 1 mm ring gap, during hook closure | interface sealed |
| ready | — | ССВП armed | «ССВП ГТ» |

**Sequence after contact** (durations [B] where SOYCOM gives them, else [D]):

| Step | Event | Duration |
|---|---|---|
| 0 | rod extended before the approach («ШТАНГА СМ ВЫДВ») | 6–9.5 min |
| 1 | contact; dampers absorb the energy; head latches pass the cone stops → capture | < 1 s; damping ≈10–30 s [D] |
| 2 | retraction with alignment in 3 axes until ДЗС (3.5 mm) | ≈3–6 min [D] |
| 3 | hooks close (rigid second link); ДОГ = sealed | 3–5 min |
| 4 | head latches retract (first link released) | 2–3 min |
| 5 | rod to its final position; the ship's СУД switches off | ≈1–3 min [D] |

If the automatic sequence stops, the crew completes it from the КСП [B, dossier 10 §5]. Commands: ШТАНГА СМ ВЫДВ/ВТЯН, ЗАЩЕЛКИ ВЫДВ/ВТЯН, КРЮКИ ЗАКР/ОТКР, ССВП, РЕЗЕРВ ССВП, ПОДГОТ РЕЗЕРВ РАССТЫК.

**Miss behaviour for the sim** [D]:
- Vx < 0.1 m/s: the latches do not pass the stops. No capture; a soft rebound.
- Vx > 0.35 m/s, lateral speed > 0.1 m/s or miss > 340 mm: the head rides out of the cone. Show «ПРОМАХ»; rebound at ≈50–70 % of the impact speed.
- Recovery: back off 10–30 m with +X, realign, re-approach. The rod stays extended.

### 3.7 Leak check and hatch opening (СКГС)

**Composition** [B SOYCOM p. 64, Fig. 1]:
- Valve block on the ship:
  - ККС (клапан контроля стыка): to the minor volume МП, 2.5 L between the seals.
  - ККТ (клапан контроля туннеля): to the greater volume БП, the 250 L tunnel.
  - КВД БО-СУ: equalisation between the БО and the docking unit.
  - КСД СУ: docking-unit dump valve, with a cap.
- Station side: КВД СУ-ОБ (equalisation between the docking unit and the orbital block).
- Gauges: МВ vacuum-pressure gauge, 1–960 mm Hg, error < 2 mm Hg. The КЭИ display is fed by an МДДА (манометрический датчик абсолютного давления), 1–1000 mm Hg; its error is printed as "<95 mm of Hg".
- Fig. 1 draws a «Заглушка ручного выравнивания давления» (manual pressure-equalisation cap) on the station side. Savinykh's «пробка», unscrewed 1–2 turns to admit station air, is evidently this cap [D].
- Filling the БП takes < 1 min from the БО and < 30 min from the station.

| Step | Valves | Duration |
|---|---|---|
| 1 Pressurise the МП from the БО, then watch its trend on the МВ | ККС, fed through КВД БО-СУ [D on the combination] | part of 45–60 min |
| 2 Pressurise the tunnel БП, then watch its trend | ККТ, fed through КВД БО-СУ [D] | rest of 45–60 min |
| 3 Equalise ship and station | ККТ, КВД БО-СУ, КВД СУ-ОБ open; watch МВ and КЭИ | minutes |
| 4 Open the hatches by hand (removable handle; stop lever with working and emergency positions); fit the cap on КСД СУ before transferring | — | ≈5 min [D] |
| 5 Ship conservation within 1–2 orbits (≤ 3 h): air hoses, fans, condensate, «ОБЪЕДИН ПИТАНИЕ» (ship fed by the station) | — | ≈1 h [D] |

### 3.8 Undocking (TM procedure) [B SOYCOM]

| Step | Duration |
|---|---|
| Pre-undocking hatch check: open КСД СУ and dump the docking unit; then watch the БП pressure on the МВ with ККТ open and КСД СУ closed | ≈30 min [D] |
| Prepare the РУО and ВСК-4; floodlight in shadow; ССВП power on | — |
| At the preset Т.РАССТЫК the undocking command is issued; separation is seen 3–4 min later, at 0.12–0.15 m/s | 3–4 min |
| ССВП power off after the post-undocking operations | — |

## 4. Scenario: Soyuz T-13 approach and docking, 8 June 1985 (item 3)

### 4.1 Initial state

| Item | Value | Conf. |
|---|---|---|
| Start | T0 = 08:10:00 UTC (11:10 ДМВ), 50 s after orbital sunrise at 08:09:10 UTC over south-east Brazil (22.1°S 43.9°W) | [C] SGP4 from the 85159.28 set; low-precision Sun. Independent re-run: 08:09:05 at 22.3°S 44.1°W (§16) |
| Shadow entry | 09:06:00 UTC (re-run: penumbra 09:05:43) | [C] |
| Docking pass over the USSR (el ≥ 5°) | 08:30:30 (НИП-19 Дунаевцы) to 08:49:30 (НИП-13 Улан-Удэ). Above 0° Улан-Удэ keeps the station until 08:51:00, so the 08:50 contact fell in the pass's last low-elevation minute | [C]; re-run identical to 1 s (§16) |
| Ship's orbit count | station sighted on the 33rd orbit; 33rd ascending node 08:16:10; contact on the 34th orbit | [C] S15804 element sets (added, §16) |
| Station orbit | 357 × 359 km mean elements; geodetic height 357–375 km; i 51.64°; P 91.70 min; β −28.4° | [C] |
| Station appearance | SAV: "Станция ориентирована на нас боком. Очень ярко высвечена, как будто она высечена из алюминия с желтой добавкой". KON: "Металлическая бочка горела багрянцем в косых солнечных лучах, неторопливо меняя цвет на белый" | [A] |
| Station attitude | uncontrolled. During the approach the ЦУП saw two array panels "развернуты относительно друг друга примерно на 80 градусов", so array orientation had failed (SAV). MHH: arrays "pointing randomly as it rolled slowly about its long axis"; HB3: "медленно вращалась, солнечные батареи были повернуты как попало"; SAV at the hover: "практически застабилизировалась" (K4) | [A] slow rotation; [D] use 0.05–0.15 °/s about a random axis, long axis near ⟂ to the line of sight |
| First call | ρ = 7.2 km, ρ' = −12.8 m/s, "она отходит в сторону" | [B] SAV |
| Ship | ≈6.6 t; ≈600–650 kg propellant left; Sokol suits on, СА–БО hatch closed since 07:30 ДМВ | [D] mass and propellant; [B] SAV |
| Example state (LVLH, Soyuz relative to station) | r = (−6.70, +0.90, −2.40) km; v = (+12.28, +1.07, +4.40) m/s → ρ = 7.17 km, ρ' = −12.8 m/s, 2.7 m/s across the line of sight (0.021 °/s). On a straight line this misses by ≈1.5 km, as reported at 4.4 km | [D] built to match the calls; the real geometry is unpublished |

### 4.2 Timeline, 8 June 1985

| ДМВ (UTC) | Range / rate | Event | Conf. |
|---|---|---|---|
| 02:40 (23:40 on 7 June) | — | crew starts preparing for the rendezvous | [B] SAV |
| 07:30 (04:30) | — | Sokol suits on; СА–БО hatch closed; calculator on the right leg | [B] SAV |
| before 11:00 (08:00) | — | the ground's last recommendations end: "С самого начала работы мы будем стараться не мешать вам. Но по вашим переговорам будем все понимать и не вмешиваться без крайней нужды в ваши действия" | [B] SAV |
| 11:09 (08:09) | ≈10 km | station seen right after sunrise ("в 11 часов… сразу после выхода из тени"); "примерно в 10 километрах" (HB3) | [A] SAV + [C] time; [B] HB3 range |
| ≈11:10 (08:10) | 7.2 km, 12.8 m/s | "она отходит в сторону" | [B] SAV |
| ≈11:14 (08:14) [D] | 4.4 km, 7.8 m/s | "расхождение 1,5 км". Savinykh: "мы идем не в графике… станция уже в стороне, далеко… нам надо переходить в ручной режим". ЦУП agrees and the approach program is switched off | [B] SAV; K3 |
| from then | — | CDR: ЛПР-1 range every 30 s and continuous lateral nulling. FE: stopwatch, calculator, graph, propellant. Savinykh's view is blocked: "ее заслоняет в иллюминаторе плечо Володи" | [A] SAV, KON |
| ≈08:17 [D] | 3.170 km, 4.5 m/s | "Сближение идет устойчиво… Все время видим Солнце сбоку" | [B] SAV |
| ≈08:20 [D] | 2 240 m, 6 m/s | "Идем в графике. Какая же она яркая!" | [B] SAV |
| ≈08:21–08:23 [D] | 1 865, 1 640, 1 280 m | "Цвет станции до сих пор остается серебряным"; "Пока трудно сказать по панелям, вращаются они или нет, потому, что Солнце все время подсвечивает с нашей стороны" | [B] SAV |
| ≈08:24 [D] | 980 m, 5 m/s | Savinykh: "Начинай, гаси скорость", then "Гаси, гаси скорость". Dzhanibekov to the ground: "Гашу скорость" | [B] SAV |
| ≈08:30 [D] | 200 m | hover: "На расстоянии 200 метров выполнили «зависание», сократив скорость сближения до нуля. Вот так и летели мы рядом со станцией, но немного выше. Она была видна на фоне Земли". "Земля несколько раз напомнила нам о времени, оставшемся до начала тени, но не настаивала на немедленном начале стыковки". KON: "метрах в двухстах от цели Джанибеков решил «зависнуть» и отдохнуть", while «Заря» urged them on: "еще несколько минут и они войдут в тень Земли" | [A] SAV, KON |
| ≈08:30–08:48 [D] | 200 m → 0 | fly-around to the front port, ranging by the sight: "Расстояние 200 метров, включаем двигатели на разгон. Сближение идет с небольшой скоростью, в пределах 1,5 м/сек. Скорость вращения станции в пределах нормы, она практически застабилизировалась. Вот мы зависаем над ней, разворачиваемся… по солнышку у нас не все хорошо… Вот изображение улучшилось. Кресты совмещены…". KON: "мы обогнали ее, а затем, наоборот, подошли сзади" | [A] SAV, KON |
| 11:50 ДМВ = 12:50 МСК (08:50) | contact | "Есть касание. Есть мехзахват". Station over 35.8°N 109.8°E [C], 16 min before shadow | [A] SAV, TASS |
| after | — | ground: "Работайте по своей документации… После стягивания проверьте давление" | [B] SAV |

### 4.3 Rules, scoring, endings

| Condition | Rule | Basis |
|---|---|---|
| Capture | contact within the ССВП limits (§3.6) | [B] |
| Light | dock before 09:06 UTC, or keep station-keeping through the 35-min night. Night-vision devices are aboard; the dead station shows no lights | [C], [B] HB2 |
| Comms | land stations hear the crew 08:30:30–08:49:30 UTC; later contact needs a ship | [C] |
| Propellant | warn below ≈150 kg, the deorbit reserve | [D] |
| Abort | +X ДПО-Б burn, back off; retry on the next lit pass (+91.7 min) | [D] |
| Mission odds | specialists told the Military-Industrial Commission that the chance of a successful docking was "0,7-0,8" | [B] E50 |
| Fallback ending | if the station could not be revived, the plan was to deorbit it into the ocean with the Soyuz engines | [B] KON |
| Score hints | time from 4.4 km to contact (≈36 min historically), propellant used, peak Ω_ЛВ, contact speed | [D] |

### 4.4 After capture: into the dead station

| Step | Action and words | Values | Conf. |
|---|---|---|---|
| 1 | leak check of the joint. "Из-за отсутствия информации на нашем дисплее о давлении внутри станции Земля опасалась возможной ее разгерметизации" | 45–60 min nominal | [B] SAV, SOYCOM |
| 2 | ground: "Открывайте люк корабля" — Savinykh: "Люк отодрали"; "Люк потный" | — | [B] SAV |
| 3 | ground: "Аккуратно отворачивайте пробку на 1-2 оборота и быстро уходите в бытовой отсек. Приготовьте все к закрытию люка". Dzhanibekov: "Ну, отвернул. Зашипело. Выравнивается деление" | — | [B] |
| 4 | "Закрывайте люк"; watch about 3 min | "Давление без изменений… начинает выравниваться. Очень уж медленно" | [B] |
| 5 | reopen; "Давление 700 мм. Перепад образовался в 20-25 мм"; ground: "Пошевелите пробку" | "Давление 714 мм" — "Идет перетечка?" — "Идет" | [B] |
| 6 | open the station's ПхО hatch | "Колотун, братцы!"; Dzhanibekov's estimate "плюс пять может быть есть" | [B] |
| 7 | try the lights | "Выдали команду. Никакой реакции, хотя бы один светодиодик, что-нибудь загорелось бы" | [B] |
| 8 | 17:36 ДМВ session (14:36 UTC; no land station in view [C], so probably a ship [D]) | "Градусов три-четыре тепла. Прохладненько"; "Давление 693 мм. Приступаем к газовому анализу"; ground: hold the indicator tubes in the hands to warm them | [B] |
| 9 | gas analysis: air drawn from the РО through the РО–ПхО equalisation valve and through indicator tubes for ammonia, CO2, CO and other combustion products. The analysis showed "атмосфера в норме"; permission to equalise and open the hatch | ≈10 min [D] | [B] |
| 10 | Ryumin "дал указание надеть противогазы и разрешил переход" | — | [B] |
| 11 | РО dark; masks off, no smell of smoke. "Нырнул к полу, открыл шторку иллюминатора. Летим на дневной стороне орбиты и слой яркого света лег зайчиком на потолке". "Подплыл к главному посту управления, включил тумблер на пульте освещения" — nothing; the fans left switched on by Kizim, Solovyov and Atkov are silent; rusks and salt tablets taped to the table ("хлеб-соль от предыдущих хозяев") | — | [B] |
| 12 | Ryumin: "Перейти в корабль, закрыть люки и спать. Никаких команд не выдавать. Мы здесь будем думать" | day total 16 h | [B] |

## 5. Station dynamics and attitude (item 4)

### 5.1 Mass by configuration

| Configuration | Mass, t | Conf. |
|---|---|---|
| Salyut-7 alone | 19.82 as quoted; ≈19.92 implied for Salyut-7 | [B] disputed. GCAT, MHH and ru.wiki all quote 19 824 kg, but dossier 01 (Spaceflight 1987 on Glushko's tables) shows that it is the Salyut-6 figure (corrected, §16; was [A]) |
| + Soyuz T front (8–23 June 1985) | ≈26.5 | [D] |
| + Soyuz T front + Progress-24 aft (23 June – 15 July 1985) | ≈33.6 | [D] with Progress-24 at 7 250 kg (GCAT, flagged uncertain); dates [A] dossier 03 |
| + Soyuz T-13 + T-14 (18–25 Sept 1985) | ≈33.4 | [D] |
| + Kosmos-1686 + Soyuz T-14 (Oct–Nov 1985) | ≈43–46 | [B] MHH ≈43; [D] sum 45.7 with GCAT's 19 000 kg for Kosmos-1686 and 6 850 kg for T-14 (corrected, §16; was 46.7) |
| 1983 with Kosmos-1443 + Soyuz | ≈47 | [B] KON |
| Station propellant | capacity not found; ≈2 t [D]. A Progress typically brought 1 000 kg of propellant and 1 300 kg of cargo | [B] BLU |

### 5.2 Mass properties [D]

| Case | CoM x (m) | I_xx (kg·m²) | I_transverse (kg·m²) |
|---|---|---|---|
| Station alone | ≈7.8 | ≈5 × 10⁴ (arrays included) | ≈2.3 × 10⁵ |
| + Soyuz T front (Soyuz CoM at x ≈ −4.0) | ≈4.8 | ≈5.5 × 10⁴ | ≈9.5 × 10⁵ |
| + Soyuz T front + Progress aft | ≈7 | ≈6 × 10⁴ | ≈2.0–2.5 × 10⁶ (my independent build-up gives 2.0 × 10⁶) |

Station attitude authority [D]:
- Station alone: one 137 N side thruster at x ≈ 12.7 (lever ≈4.9 m) gives ≈0.17 °/s² in pitch or yaw, a pair ≈0.34 °/s². A roll pair at r ≈ 2.1 m gives ≈0.66 °/s².
- Complex with the Soyuz at the front: a Soyuz forward-ring ДПО-Б pair (lever ≈9.4 m) gives ≈0.15 °/s²; one aft ДПО-М (lever ≈11.7 m) gives ≈0.018 °/s².
- Spinning the complex up to 0.3 °/s costs ≈0.1–0.5 kg of Soyuz propellant.

### 5.3 Attitude control: «Каскад» and modes

| Element | Data | Conf. |
|---|---|---|
| Composition | построитель местной вертикали (IR); ion sensors for the velocity vector; control units; visual optical instruments; gyroscopic instruments; small liquid thrusters | [A] OFF, MHH |
| Navigation | OFF: on Salyut-7 "введена в штатную эксплуатацию система высокоточной автономной навигации «Дельта», прошедшая всестороннюю экспериментальную проверку на станции «Салют-6»". 25 June 1985: "«Дельта» работает, все тестовые режимы выполнены, только очень плохая индикация. Нужен пульт. Работает режим печати трассы" | [A] OFF, SAV |
| Posts | central control post at the front of the РО by the hatch to the ПхО, for two crew; it controls nearly all systems, including the correction engines and some navigation measurements. Two astro-orientation posts are in the same part. More than 20 portholes for orientation, navigation, photography and observation | [B] OFF |
| Actuators | 32 thrusters of ≈14 kgf (primary + backup). No gyrodynes (those came with Mir) | [A] OFF, MHH |
| Modes | orbital (ОСК); "Выполнили ориентацию с курсовым углом 0-180, это значит летим вперед переходным отсеком" (SAV, Sept 1985); inertial on gyros; solar with spin; gravity-gradient; Igla mode (port turned toward the approaching ship); manual from the central post | [A] SAV, BLU, MHH |
| Gravity-gradient, 25 May 1982 | MHH: the crew "reoriented Salyut 7 so the aft end of the Progress pointed toward Earth. This placed the station in gravity-gradient stabilization." Lebedev called the attitude jets "very noisy", like "hitting a barrel with a sledgehammer" | [B] MHH |
| EVA attitude | station put in the required attitude, gyros off, held inertially | [B] dossier 03 |
| 1985 restoration | MHH: "On June 13 the attitude control system was successfully reactivated". 13 June: test of attitude control, rendezvous equipment and propulsion, needed before a Progress could be sent. 14 June: "Сегодня мы провели тесты двигательной установки, выполнили режим ориентации. Станция отлично слушается" | [A] MHH, SAV |
| Spin mode, 18 June 1985 | "Выполнили гравитационную ориентацию. Солнце сейчас почти в плоскости орбиты, поэтому ось «у» поставили перпендикулярно орбите и закрутили станцию вокруг оси «у» с угловой скоростью 0,3 град/сек. Такая ориентация дает больше притока электроэнергии для заряда буфера". β was −9.5° [C] | [B] SAV |
| Kosmos-1686 boosts | 4 Oct 1985: "проснулся утром в 7.40 от сильных толчков. Это включились двигатели на «Космосе-1686» для коррекции орбиты"; after docking the complex held orbital attitude, "всеми иллюминаторами к Земле" | [B] SAV |
| Program turn rates | ≈0.2–0.5 °/s | [D] not published |

**Which axis was «ось у» on 18 June?** [D] Take the spin axis perpendicular to the orbit and the Sun close to the orbit plane:
- Spin about the II–IV axis: arrays II and IV turn about the spin axis and can track fully; array III averages ≈64 % (2/π).
- Spin about the I–III axis: array III tracks fully; II and IV average ≈64 % each.
- The two lateral arrays put more mass along the II–IV line, so the I–III axis probably has the greatest transverse inertia and II–IV is the intermediate axis. A free spin about the intermediate axis is unstable. With the Soyuz docked, a 0.3 °/s spin about it would tumble within minutes (e-folding of a few minutes for a 1–2 % inertia difference) unless actively held.
- The Soyuz convention (+Y toward plane I) would also make «ось у» the I–III axis.
- Both point to the I–III axis, but keep both cases selectable in the sim.

### 5.4 Propulsion (ОДУ)

| Item | Data | Conf. |
|---|---|---|
| Type | объединённая двигательная установка: pressure-fed N2O4/UDMH with common tanks for the main engines and thrusters; refuellable from Progress | [A] OFF, MHH |
| Main engines | 2 × ≈300 kgf (2.94 kN); nozzle positions not identified (dossier 01 suggests R ≈ 1.6 m, az 90/270) | [A] thrust |
| Thrusters | 32 × ≈14 kgf (137 N); 8 aft-facing nozzles seen (R ≈ 1.2, x = 13.0), 24 on the АО side wall. A GlobalSecurity search snippet puts them in four groups 90° apart around the outside of the aft docking port; the page itself is paywalled, so this is unverified | [A] count and thrust (OFF, MHH "32 × 14 kg"); [C/D] layout (dossier 01) |
| Tanks | 6 | [B] OFF |
| Isp | main ≈300 s, thrusters ≈250 s | [D] |
| 1983–84 failure and repair | oxidizer line burst 9 Sep 1983. EVAs: 26 Apr 1984 replacement valve on the reserve line; 29 Apr bypass line between two fill fittings; 3/4 May second bypass; 8 Aug the faulty pipe crimped shut with a pneumatic press brought by Soyuz T-12 | [B] dossier 03 (WtO, MHH, RW agree) |
| After the repair | MHH: "in spite of the repair, Salyut 7's main propulsion system was not used again to boost the station's orbit". Later boosts came from docked Progress ships, Kosmos-1669 and Kosmos-1686 | [B] MHH |
| Boost Δv | 1 km of altitude ≈ 0.57 m/s | [D] |

### 5.5 Solar array drives

| Item | Data | Conf. |
|---|---|---|
| Kinematics | each of the 3 arrays (II 90°, III 0°, IV 270°; radial axis at x ≈ 5.4 ± 0.15, dossier 01 as corrected there; was 5.3) turns about its own radial axis: one degree of freedom | [A] OFF, dossier 01 |
| Control | OFF: "Панели солнечных батарей являются поворотными относительно корпуса станции. Автономная автоматическая система обеспечивает ориентацию каждой из них на Солнце". Salyut-7 changes: "в системе энергопитания сняты экраны солнечных батарей, исключены солнечные датчики, изменена схема вентиляции буферных батарей, доработаны усилители-преобразователи и блок логики". How the arrays found the Sun without sun sensors is not stated | [B] OFF |
| Ground command | arrays can be turned by command, e.g. 180° to bring the other edge round for add-on work; on 2 Aug 1985 "по команде с Земли только в зоне Евпатории" | [B] SAV, dossier 03 |
| Slew rate | 0.5–1 °/s (180° within a 7-min Evpatoria pass) | [D] |
| June 1985 state | 8 June: two panels ≈80° apart. 9 June: arrays IV and II "направлены вниз"; ground: "значит и вторая плоскость отвернута от Солнца. Остается только одна, третья плоскость" | [B] SAV |
| Tracking law | `src/sim/solarTracking.ts` (single axis, best angle) | — |

### 5.6 A dead station: natural motion [D]

**Behaviour.**
- With no control and no power, a station at 357 km drifts under gravity-gradient and aerodynamic torques.
- After 4 months it was reported side-on and slowly rotating, or "practically stabilised" (K4). Model a rate of ≤ 0.1–0.2 °/s.

**Torques.**
- Gravity gradient: 3n²(R̂ × I·R̂), with n = 0.00114 rad/s. With ΔI ≈ 1.8 × 10⁵ kg·m² it peaks near 0.35 N·m.
- Aerodynamic: ≈10⁻²–4 × 10⁻² N·m (q ≈ 6 × 10⁻⁵ Pa at 360 km near solar minimum, ≈100 m² side-on, 1–3 m CoP offset). On the bare station that changes the rate by up to ≈0.01–0.04 °/s per hour if it does not average out, so include it for runs longer than about an hour.

**Intermediate-axis instability.** A free spin about the axis of intermediate inertia is unstable. Dzhanibekov saw this aboard on 25 June 1985: a wing nut spun off its stud and flipped over every ≈40 cm of flight [B KON]. Spins about the axis of greatest inertia are the safe passive mode.

### 5.7 Orbit maintenance and decay

| Period | Mean height (km) | Decay (m/day, trend of mean height) | Manoeuvres in the archive | Conf. |
|---|---|---|---|---|
| May 1982 | 344.8 | −234 | — | [C] |
| June 1983 | 331 | −281 | ≈+10 km boost completed before 1983-06-23 12:01 | [C] |
| July 1984 | 344.5 | −67 | ≈+14.5 km around 1984-07-15 22:27; +13.3 km between 07-22 21:56 and 08-02 06:27 (archive gap) | [C] |
| June 1985 (dead station) | 358.2 | −45…−60 | none | [C] |
| Sept 1985 | 345 | −132 | ≈+0.8 km between 09-23 18:50 and 09-24 22:14 | [C] |
| May 1986 | 337.8 | −76 | — | [C] |
| Aug 1986 | 331.8 (17 Aug) → 474.4 (23 Aug) | — | MHH: Kosmos-1686 "boosted Salyut 7 to a record-high mean orbital altitude of 475 km". The archive shows the boosts: 331.8 km mean on 17 Aug, 358.6 on 19 Aug 19:27, 465.3 on 21 Aug 00:44, 472.1 on 22 Aug, then 474.4 km, circular (e ≈ 0.00001), by 23 Aug. KON's "до 500 км" is wrong; ru.wiki's 474 × 492 km are plausible geodetic heights (corrected, §16) | [C] archive; MHH confirmed |

The TLE ndot field gives ≈290 m/day for June 1985 against 45–60 m/day from the trend; use the trend (K12). The re-check gives 286 m/day from ndot; every trend and manoeuvre in the table was reproduced within 8 m/day and 0.1 km (§16).

## 6. Electrical power (item 5)

### 6.1 СЭП composition

| Element | Data | Conf. |
|---|---|---|
| Arrays | 3 rotating wings on II, III and IV. Main panels ≈2.95 × 6.55 m, inner edge at R ≈ 1.7, per dossier 01 as corrected in its own fact-check (corrected, §16; was 2.75 × 6.3 m, the Salyut-4 drawing). OFF: "три панели солнечных батарей общей площадью около 60 м2 работают совместно с кадмиево-никелевой буферной батареей". MHH: 51 m². Gross outline of the corrected panels: 3 × 2.95 × 6.55 ≈ 58 m² (was "≈52 m² measured") | [A] count, rotation, Cd-Ni; K8 area |
| Sizing | BLU: the three original arrays were sized so that even with 40 minutes dark in every 90 they could power the station, which would then run "at about 55% of the panel's full" output | [B] BLU |
| Power when new | ≈4.5 kW (MHH), 4 kW (BLU) | [B] each |
| Add-on panels (one pair per wing, along its two long edges) | dorsal III (az 0°): 1 and 3 Nov 1983, silicon, from Kosmos-1443; WtO 5 × 1.5 m and +25 % each (+800 W), MHH +50 % for the pair. IV (az 270°): 18 May 1984, GaAs, from Progress 21; WtO 4.56 m² each, +1.2 kW (MHH "two 9 m² extensions"). II (az 90°): 2 Aug 1985, from Progress 24, one panel of experimental design | [A] dates; figures per dossier 03 |
| Buffer battery | Cd-Ni, 8 blocks: "6 из 8 батарей, судя по всему, были пригодны к восстановлению"; "каждая из семи основных и одной резервной" (HB2). Replacements "3 блока 800" (SAV) | [A] OFF, SAV, MHH, HB2; KON says 10 (K7) |
| Charge control | each block has a charge sensor; SAV names it a pressure sensor ("найти блок 800, в котором залип датчик давления"). HB2: any of the seven main and one reserve blocks "имел право отключить систему подзарядки"; "один раз в день, когда бортовой компьютер посылал команду на зарядку", the battery-4 sensor stopped it at once. The charge automatics "требовала электроэнергию" themselves | [A] HB2, BLU, SAV |
| Bus voltage | No direct Salyut-7 figure. ru.wiki «Союз Т-13» (citing tainy.info): the failed sensor was the one that disconnected the batteries from the arrays "при достижении номинального напряжения 34 вольта"; each orbit the computer reconnected the arrays and the sensor cut them off at once [B]. Soyuz TM: network 23–34 V, read on a 0–40 V scale; arrays 26 A at 34 V in solar orientation (SOYCOM p. 55) [B]. Mir: 28.6 ± 0.5 V DC (BLU); Soyuz panel 27 V | [D] model a 23–34 V window: ≈27–28 V under load, charging stops at 34 V (added, §16) |
| Block capacity | not found for the station. For scale, Soyuz TM: buffer battery ББ 340 A·h (100 cycles), reserve battery РБ 280 A·h, СА battery 100 A·h, bus current < 85 A (SOYCOM p. 55) [B] | [D] model ≈1.3 kWh per block (≈45 Ah at 28 V), 30 % depth per night |
| Ship-to-station supply | Soyuz «ОБЪЕДИН ПИТАНИЕ» normally feeds the ship from the station. On 9 June 1985 the ground proposed to "запитать бортовые розетки от системы энергопитания корабля", but: "если в электрических цепях станции окажется неисправность, которая выведет из строя систему электропитания корабля, то его спуск и возвращение на Землю становятся невозможными" | [B] SOYCOM, SAV |

### 6.2 The February 1985 failure

| Time | Event | Source |
|---|---|---|
| 1984 | a Progress brought a spare instrument frame С-190 for later installation | [B] KON |
| 2 Oct 1984 | crew leaves; the station "со 2 октября 1984 года была законсервирована" and flies automatically | [B] SAV |
| 11 Feb 1985 | current protection trips on the long-range radio transmitter: "«выбило пробки» на раме С-190, которую в любом случае пора менять" (KON); HB4/Chertok: the main transmitter was past its service life. Automatic switch to the reserve transmitter | [A] KON, HB4, HB2 |
| later, 11 Feb | operators re-enable the main transmitter without waiting for the designers. KON: "на несчастной раме С-190 выгорело всё, включая приёмники и дешифраторы команд с Земли – станция стала «глухой» и «немой»" | [A] KON, HB2, HB4 |
| 11 Feb, 13:20:51 МСК (10:20:51 UTC) | "«Салют-7» замолчал и перестал отвечать на команды центра" | [B] HB2 |
| Savinykh's version | "12 февраля 1985 года… неисправность в одном из блоков командной радиолинии… произошло автоматическое переключение на второй передатчик. С Земли выдали команду о возобновлении действия первого передатчика… но на следующем сеансе связи информации со станции уже не было вовсе" | [B] SAV (K5) |
| Why charging stopped (K6) | (a) the battery-4 sensor kept reading "charged" and cut the daily charge command (HB2); BLU: "a gauge that was stuck in the fully charged position… the solar batteries were automatically disconnected". (b) MHH: "a sensor had failed in the solar array pointing system, preventing the batteries from recharging"; the batteries ran down, "accounting for the break in radio contact". (c) Chertok via HB4: "ток короткого замыкания в 100-120 ампер разрядил аккумуляторы станции и вывел из строя программно-временное устройство", the unit that commanded charging; thermal control stopped; −20 °C was expected inside. (d) KON: "короткое замыкание «высадило» буферные аккумуляторы, а какой-то сопутствующий отказ не давал им заряжаться" | as given |
| 2 Mar 1985 | Pravda (MHH): "the planned program of work on Salyut 7 has been fulfilled completely, at the present time the station has been deactivated and is continuing its flight in automatic mode" | [B] MHH |
| spring 1985 | military optics show the station intact "и даже не вращается… наверняка колеблется" | [B] KON |

### 6.3 Revival, 8–26 June 1985 (a playable "restore the power" mission)

| Date | Step | Duration / values | Conf. |
|---|---|---|---|
| 8 Jun | inspection only; no light, fans silent; "Никаких команд не выдавать" | — | [A] SAV, HB2 |
| 9 Jun | a «Родник» valve is frozen ("из клапана торчит сосулька"). Ground: "С «Родником» временно работу прекращаем. Бежим в другую сторону. Нам надо понять, сколько «живых» блоков аккумуляторов, которые можно реанимировать… мы готовим предложение, как от солнечной батареи станции выйти напрямую на эти блоки" | — | [A] SAV, HB2 |
| 9 Jun | array check: "та панель, которая находится по правому борту, ее солнечные батареи направлены вниз. Это — четвертая плоскость… и по этой плоскости — тоже вниз". Ground: "Остается только одна, третья плоскость". Savinykh: "Может наоборот на 180 градусов развернуться?" Ground: "Да, на 180 градусов… У нас есть три хороших блока. Надо теперь «тащить минус» от солнечных батарей до этих блоков… Завтра утром надо поставить один блок на подзарядку… Мы боимся, что накапливается углекислый газ. Надо организовать вентиляцию" | — | [B] SAV |
| 9–10 Jun | find dead blocks by continuity checks: 2 of 8. Find the array connector in the cable trunk and attach a home-made cable: "пришлось голыми руками, в холоде скручивать электрические жилы этого кабеля и изолировать" (16 wires, HB2). BLU: "working with a flashlight and in 40 minute segments" | most of a day | [A] SAV, HB2, BLU |
| 10 Jun | ground: "будем делать закрутку вокруг оси «у» с помощью системы управления корабля «Союз Т-13»: чтобы четвертая батарея была освещена. До следующего сеанса связи нужно, чтобы вы подключили на всех хороших блоках плюсовые разъемы, кроме четвертого… потом сделаем закрутку и начнем питать первый блок" | — | [B] SAV |
| 10 Jun | manual, РУО in РО АК. Ground: "разворачиваемся по тангажу до попадания Солнца в визире. И как только оно пришло, начинаем тормозить"; "ручку в нейтральное положение и гасить закрутку". Dzhanibekov: "Хорошо. Ручку вниз. Работаю по тангажу… Солнце в центральном поле зрения… пошел на разворот по часовой стрелке". Ground: "будем считать, что заряд начался… исторический момент" | one pass, ≈15–20 min [D] | [B] SAV |
| 10 Jun | "И вот 10 июня первая батарея была поставлена на заряд!" The blocks "все оказались полностью разряжены. Два блока зарядили и ещё один поставили на зарядку, а ночью и утром — ещё два блока". Air heaters on (MHH). Frost; crew sleeps in the Soyuz БО and works "в теплых комбинезонах, в пуховых шапках" | ≈3–5 h per block [D] | [A] SAV, MHH |
| 11 Jun | "зарядили пять блоков и подключили к нагрузке другие. Включили на первом посту свет… разогрели консервы и хлеб". Station regenerators connected, but they would not start in the cold | — | [B] SAV |
| 12 Jun | all day on the connectors of «блок 190»: it had burnt out, and the antenna switch was stuck until "постучав по кронштейну, на котором он крепится, сдвинули его с мертвой точки". New regenerators fitted. First «Родник» tank thawed; drinking-water container filled; "к вечеру уже попробовали горячего чая". TV session | — | [B] SAV |
| 13 Jun | transmitter 1 found failed and removed from the circuit. "Поставили новый блок 190, к концу дня проверили его и подключили. Провели тесты программно-временного устройства и вот уже к вечеру Земля смогла выдавать команды по командной радиолинии". Test of attitude control, rendezvous equipment and propulsion passed, so a Progress can be sent | full day | [A] SAV, KON, MHH |
| 14 Jun | panel clock started: "Сверили время с Землей, часы идут точно". Water from the "самовар"; cylinders above zero after a night of heating; propulsion tests and an orientation mode: "Станция отлично слушается" | — | [B] SAV |
| 16 Jun | "Мы установили исправную аппаратуру командной радиолинии, появились свет и тепло. Сегодня «пошла вода»! Начал таять лед в системе «Родник»". The main water distribution and heating unit is broken; KON and MHH: a film or TV lamp («киносвет») heated drinks | — | [A] SAV, KON, MHH |
| 17 Jun | the condensate purification block behind the right-side panels: "Оторваны две крышки колонок полностью, а остальные три тоже потеряли герметичность"; the spare: "В местах сварки перемычек, соединяющих колонки, трещины" | — | [B] SAV |
| 18 Jun | 0.3 °/s spin for buffer charging (§5.3): "работаем только на пяти блоках аккумулятора вместо восьми"; below 15 °C; CO2 high; some fans still off because of the cold | — | [B] SAV |
| 19 Jun | crew sleeps in the station, "где сейчас теплее чем в корабле"; +15 °C | — | [B] SAV |
| 23 Jun | Progress-24 docks aft at 02:54 UTC. Hatch opened at 13.30 ДМВ; unloaded "3 блока аккумуляторов, которые нужно установить взамен вышедших из строя, блок колонок очистки и блок разогрева и подачи воды". MHH: also propellant, array extensions, a new water heater and about 40 kg of other parts | — | [A] SAV, MHH |
| 24 Jun | ground's day summary: "1. Отремонтировали СЭП, заменив 3 блока 800. 2. Наконец-то попили горячий чай!" | — | [B] SAV |
| 25–26 Jun | 25 June: the spare thermal-control panel is dug out of the Progress and connected. 26 June, until 22.36: "Установили сменную панель насосов гидроблоков в контуре охлаждения. Гидроблоки выработали свой ресурс давно" | ≈1.5 days | [B] SAV |
| 2 Aug | third add-on pair on array II, by EVA | §9.2 | [A] |

KON adds two points [B]:
- "Двигателями «Союза» станцию закрутили на Солнце, но зарядка буферных батарей не пошла"; charging started only after the direct connection. In SAV the connection was made before the 10 June spin.
- "Экономя ресурс фонарика, трудились в основном на дневной стороне Земли, в тени уходили на «Союз» греться". SAV on 10 June: "работаем на «ночной» стороне орбиты с фонариком" (K15).

**Inference [D]: the 10 June geometry and θ0.**
1. SOYCOM's solar orientation points the Soyuz Y axis at the Sun, and the ВСК-4 in «Ориент» looks along −Y. "Sun in the sight" therefore puts −Y on the Sun, and the spin about Y keeps it there.
2. Arrays II and IV turn about the station II–IV axis, so their faces are perpendicular to it. For the plan to light array IV, Soyuz Y had to lie along the station I–III axis, i.e. θ0 = 0° or 180°.
3. Photo P5 (dossier 03) independently allows only 0° or 180°.
4. If "вниз" means toward the floor (plane I), the lit face points to plane I, and Soyuz −Y must point there. That gives θ0 = 0°.
5. Use θ0 = 0° at the front port until a photo settles it. The spin itself was about the station I–III axis.

### 6.4 Minimal power model for the sim [D]

```
P_array(i) = P_max(i) · max(0, cos γ_i) · lit      γ_i: incidence after the drive angle; lit: not in shadow
P_max      ≈ 1.4 kW per original wing (4.2–4.5 kW total) + add-ons by date (§6.1)
Charge     only while every enabled block's sensor reads "not full" and the charge automatics are powered
Battery    8 blocks × 1.3 kWh; usable 30 % per night; block state good / dead / excluded; a stuck sensor stops all charging
Bus        23–34 V window, ≈27–28 V under load; charge cut-off at 34 V; shed loads below ≈24 V;
           with all blocks flat nothing works (no relays, no telemetry, no КРЛ)
Loads      lighting 0.2–0.4 kW; fans 0.3 kW; thermal pumps and heaters 0.5–1.5 kW; radio and telemetry 0.3 kW;
           «Каскад» 0.2–0.5 kW; science 0–1.5 kW
```

## 7. Atmosphere, water and thermal (item 6)

### 7.1 Nominal parameters

| Parameter | Salyut (BLU) | Soyuz TM СОГС (SOYCOM) | Conf. |
|---|---|---|---|
| Total pressure | 700–960 or 760–960 mm Hg (both in BLU, K9) | 450–970 mm Hg; СА relief valve (БАРД) 740–870 mm Hg | [B] |
| pO2 | 160–240 mm Hg | 140–310 and < 40 % of total | [B] |
| pCO2 | ≤ 7–9 mm Hg | < 10 | [B] |
| pH2O | 7.0–16.4 mm Hg | 8–15 | [B] |
| Air temperature | 19.0–24.5 °C; living area 15–25 °C | — | [B] |
| Relative humidity | 20–80 % | — | [B] |
| Air speed (fans run continuously) | 0.1–0.8 m/s | — | [B] |
| O2 use | ≈1 kg per person per day | 25 L/h per person (≈0.86 kg/day) | [A] |
| CO2 output | — | 20 L/h per person | [B] |
| Air to renew the whole atmosphere | ≈130 kg | — | [B] BLU |
| Free volumes | РО Ø 4.15 m max, 9.1 m long (OFF; dossier 01 shows 9.1 m is the inherited Salyut-1 figure, while OFF's own sections add up to 3.5 + 1.2 + 2.7 = 7.4 m), 39 m³ free (74 m³ inside the pressure hull); ПхО ≈7 m³ (Ø 2 m, 1.7 m long; 3 m with the docking unit) | БО 6 m³, СА 4 m³ (full) | [B] OFF, SOYCOM |

### 7.2 Equipment

| System | Data | Conf. |
|---|---|---|
| Station O2 and CO2 | BLU: "oxygen is generated by utilizing oxides and superoxide of alkali metals"; regenerators also take up CO2. Salyut-7 got "более совершенные регенераторы, поглотители, вентиляторы и пылесборники" (OFF); its fans were "less noisy and are equipped with dust collectors" (BLU) | [A] BLU, OFF |
| Soyuz T O2 and CO2 | "вместо регенераторов применялась подача кислорода из шар-баллонов в переходном отсеке, регулируемая с помощью газоанализатора, а удаление углекислого газа осуществлялось поглотительными патронами разработки завода «Наука»" | [B] E50 |
| Launch-day fault, 6 June 1985 | "Из-за ошибки на Земле с подключением блока, вырабатывающего кислород, вместо блока очистки атмосферы" cabin pressure rose and "достигло критической отметки 870 мм". After the fix it was dumped on ground commands: "870, 820, 808, 750, 738, 739 мм"; "около 18 часов, после восьми часов полета" the ground said "Закрывайте, больше не надо". 870 is also the top of the TM БАРД range [D] | [B] SAV; a ready failure scenario |
| Water | «Родник»: "two tanks holding about 400 liters of water", refilled from Progress (BLU). Condensate recovery "about 0.85 liters of water per person each day"; five purification columns of 1.5 L each (the first two a mixed-effect filter, the other three activated carbon; ion-exchange resins and activated charcoal). Water heater, the "самовар" | [B] BLU, SAV |
| Water budget 1985 | ship's water to 14 June; with the reserve and two thawed portable containers, to 21 June. «Родник» running from 16 June | [A] SAV, HB2 |
| Thermal | "два независимых жидкостных контура (охлаждения и обогрева) с наружными радиационными теплообменниками, вентиляторы, насосы" (OFF); radiators cover most of the forward РО hull. Replaceable pump panel in the cooling loop (SAV). MHH: "Wall heaters were turned on only after all the frost had evaporated, in order to prevent water from entering equipment" | [A] OFF, MHH, SAV |
| Ventilation | without fans a bubble of oxygen-poor air forms round a motionless man: "работать приходилась по очереди: один что-то делает, второй наблюдает, чтобы тот не начал задыхаться" (KON); AIF also "по очереди… страхуя друг друга". 9–10 June: the ground asked for an air duct into the РО; "у нас работает один регенератор" (Dzhanibekov). MHH: the crew relied on the Soyuz T-13 air regeneration until the station's was restored | [A] KON, AIF, SAV, HB2, MHH |

### 7.3 Cold-station data, 1985

| Date | Place | Value | Conf. |
|---|---|---|---|
| 8 Jun | ПхО | +3…+4 °C ("Градусов три-четыре тепла", SAV); "не выше 4 градусов тепла" (AIF); "ниже нуля" (Savinykh in an AIF interview); 693 mm Hg | [A] near zero; K13 |
| 8–9 Jun | РО | dark; frost on walls and equipment ("Frost covered the walls and apparatus", MHH). Spit froze within three seconds: "Немедленно делаю. Плюнул. И замерзло. В течение трех секунд" — "Это ты прямо на иллюминатор или куда?" — "Нет, на термоплату. Вот тут резина замерзла. Она стала, как камень, твердая" | [A] SAV, KON, HB4, MHH |
| 10 Jun | РО | frost on the windows "как на окнах зимой в деревне", hoar frost even on metal parts near the hull; crew sleeps in the Soyuz БО | [B] SAV |
| 14 Jun | — | cylinders above 0 °C after a night of heating | [B] SAV |
| 18 Jun | — | below 15 °C; CO2 above normal (headache); some fans off | [B] SAV |
| 19 Jun | — | +15 °C; the station warmer than the Soyuz | [B] SAV |
| end of June | — | water tanks thawed | [B] MHH |
| end of July | — | "Normal atmospheric humidity" | [B] MHH |
| 2 Aug | — | 13 °C; "очень много влаги" on windows and structure and near the sleep stations | [B] SAV (K14) |

Thermal-model hint [D]:
- Dead-station air sits at ≈ +3 °C while the structure stays below 0 °C.
- Recovery to +15 °C took ≈10 days on limited power.
- Heaters must lag the dew point, or the frost turns to dew on the wiring. KON: "если он выпадет росой" the restored electrics could be lost.

## 8. Communications (item 7)

### 8.1 On-board radio

| Craft | Equipment | Conf. |
|---|---|---|
| Salyut-7 | radio complex for trajectory measurements, ground commands, telemetry, telephone and telegraph, and TV. Command radio link (КРЛ) on frame С-190 («блок 190»): transmitters 1 and 2, antenna switch, receivers, command decoders. Program-timing unit ПВУ | [A] OFF, SAV, KON, HB4 |
| DOS heritage (Salyut-1) | taken from the 7К-ОК Soyuz: IR vertical, ion-flow sensors and pilot's sight; solar arrays, buffer battery and charge-regulation system; voice radio «Заря»; telemetry РТС-9; orbit radio control «Рубин»; command link ДРС; central pilot console; Igla; oxygen regenerators | [B] E50; Salyut-7 names unconfirmed |
| Soyuz T (7К-СТ) | new КРЛ «Квант-В» with a digital program channel; digital telemetry; voice radio «Заря» (МНИИ РС); new TV «Клёст-М» (ВНИИТ); the array frame doubles as the HF antenna | [B] E50 |
| Soyuz TM | «Рассвет» voice (HF/VHF); «Клёст-М» TV with docking TV; «Квант-В» КРЛ; СБИ telemetry | [B] SOYCOM |

### 8.2 Ground stations (НИП of the КИК)

| Station | Coordinates |
|---|---|
| ЦКП Голицыно-2 | 55°35′16″N 37°02′36″E |
| НИП-1 Байконур (Тюратам) | 45°54′31″N 63°19′53″E |
| НИП-3 Сары-Шаган | 45°53′23″N 73°36′53″E |
| НИП-4 Енисейск | 58°26′56″N 92°15′59″E |
| НИП-6 Елизово | 53°06′05″N 158°21′33″E |
| НИП-7 Ключи | ≈56.3°N 160.8°E [D]; the RW coordinate is the post-1992 Barnaul site |
| НИП-9 Красное Село | 59°42′51″N 30°11′32″E |
| НИП-10 Симферополь | 45°03′19″N 33°53′06″E |
| НИП-11 Тбилиси (Сартичала) | 41°42′22″N 45°09′43″E |
| НИП-12 Колпашево | 58°20′12″N 82°53′11″E |
| НИП-13 Улан-Удэ | 51°52′23″N 107°56′16″E |
| НИП-14 Щёлково | 55°56′59″N 37°58′00″E |
| НИП-15 Галёнки | 44°01′28″N 131°45′26″E |
| НИП-16 Евпатория | 45°10′13″N 33°15′11″E |
| НИП-17 Якутск | 61°58′33″N 129°39′14″E |
| НИП-18 Воркута | 67°33′30″N 64°09′43″E |
| НИП-19 Дунаевцы | 48°51′25″N 26°42′25″E |
| НИП-20 Солнечный | 50°43′30″N 136°38′36″E |
| НИП-21 Майданак | 38°41′06″N 66°57′08″E |
| НИП-22 Евпатория (second site) | 45°11′21″N 33°11′14″E |

Confidence: [B] RW for the coordinates; [A] for the station list (RW + FPL). The table holds 19 НИП plus the ЦКП; the old summary's "18 НИП" was a miscount (corrected, §16). Manned flights were served by the КИС «Квант-П» [B RW]. On 2 Aug 1985 array commands could be sent "только в зоне Евпатории" [B SAV].

### 8.3 Tracking ships

The Морской космический флот had 11 ships in 1979 [B RW]: «Космонавт Юрий Гагарин», «Академик Сергей Королёв», «Космонавт Владимир Комаров», «Космонавт Виктор Пацаев», «Космонавт Владислав Волков», «Космонавт Георгий Добровольский», «Космонавт Павел Беляев», «Боровичи», «Невель», «Кегостров», «Моржовец». Their 1985 positions were not found.

On 8 June 1985 at 14:36 UTC (the diary's 17:36 ДМВ session) the station was over the eastern USA heading for the North Atlantic, out of sight of every land station; that session probably went through a ship [C/D]. «Молния» satellites carried ground-to-ground traffic [B]; no data-relay satellite served Salyut-7 [D].

### 8.4 Session statistics, computed for 8 June 1985

Method [C]: SGP4 from the 85159.28 set; 18 land sites; elevation ≥ 5°; passes merged when the gap is under 1 min. Independent re-run with all 20 entries of §8.2, the 85158.84 set before 06:45 and the 85159.28 set after it: the same 12 passes within ±0.5 min, 177.5 min in all (§16).

| UTC | Duration |
|---|---|
| 00:49:50–01:02:40 | 12.8 min |
| 02:23:10–02:38:00 | 14.8 |
| 03:49:50–04:12:50 | 23.0 |
| 05:22:20–05:45:10 | 22.8 |
| 06:55:50–07:20:20 | 24.5 |
| 08:30:30–08:49:30 | 19.0 (docking) |
| 10:06:00–10:21:50 | 15.8 |
| 11:41:40–11:57:00 | 15.3 |
| 13:17:10–13:28:00 | 10.8 |
| 14:55:20–14:55:40 | 0.3 |
| 22:14:30–22:19:20 | 4.8 |
| 23:43:00–23:55:20 | 12.3 |

Totals: ≈176 min/day on land stations; silent orbits ("глухие витки") ≈15:00–22:14 UTC; single-station passes 2.5–7.8 min with maximum elevation up to 86° (НИП-20 Солнечный). Sim rule [D]: a link exists while any НИП, or a configured ship, sees the station above 5–7°; no voice delay; the ground speaks as «Заря».

### 8.5 Call signs

| Craft | Call sign | Conf. |
|---|---|---|
| Soyuz T-5 | Эльбрус | [A] SF, RW (corrected, §16; was [B]) |
| T-6 | Памир | [A] SF, RW |
| T-7 | Днепр | [A] SF, RW |
| T-8 | Океан | [A] SF, RW |
| T-9 | Протон | [A] SF, RW |
| T-10 | Маяк | [A] SF, RW |
| T-11 | Юпитер | [A] SF, RW |
| T-12 | Памир | [A] SF, RW |
| T-13 | Памир (Памир-1 Джанибеков, Памир-2 Савиных) | [A] SAV, SF, MHH, KON, RW |
| T-14 | Чегет. Savinykh became «Чегет-2» "с момента переноса моего ложемента из «Союза Т-13» в «Союз Т-14»". Grechko, who returned in T-13, on the air: "Говорит Чегет Памирович!" | [A] SAV, SF, RW |
| T-15 | Маяк | [A] SF, RW |
| ЦУП | «Заря» ("«Заря» (позывной ЦУПа)") | [B] KON |

## 9. Orlan-Д and Орлан-ДМ life support (item 8)

### 9.1 Data for the sim

Appearance and stowage are in dossier 03, §5–6.

| Parameter | Орлан-Д (Salyut-7, 1982–84) | Орлан-ДМ (from 2 Aug 1985) | Conf. |
|---|---|---|---|
| Type | semi-rigid; rear entry through the backpack door; self-donning in ≈5 min | same | [A] |
| Operating pressure | 0.40 kgf/cm² (+0.01/−0.05) O2 = 392 hPa (+10/−49) = 294 mm Hg; usually rounded to 40 kPa or 400 hPa (300 mm Hg) | same | [A] ru.wiki (Zvezda data), en.wiki (refined, §16) |
| Reduced-pressure mode | ≈265 hPa (0.27 kgf/cm²) | same | [D] by analogy with later Orlans; a targeted search found no source for Orlan-Д/ДМ |
| Mass | 73.5 kg | 88 kg | [B]; ru.wiki and en.wiki agree |
| Autonomy | 5 h. OFF on the Salyut-7 kit: "заменены блоки стыковки на новые, снабженные регенерационными патронами, ликвидирован блок фильтров воды и заменена опора, что позволило увеличить время работы в скафандре до 5,5 ч" (K10) | 6 h | [B] each |
| Power, voice, telemetry | 15–20 m umbilical (электрофал), also a safety line; no battery or radio of its own | same, improved | [A] |
| Service in the airlock | external connectors supply station air and cooling water while waiting, so suit stores are used only outside | — | [B] WtO via dossier 03 |
| Cooling | liquid-cooling garment; sublimator in the backpack. 2 Aug 1985: "вышли из скафандров сухие — система терморегулирования работала очень четко" | same | [A] KOS, SAV |
| O2 reserve, CO2 cartridge life, feedwater | not found | not found | open; [D] model 6 h + 30 min emergency |
| Lamps | none | two helmet lamps | [B] dossier 03, SAV |
| Chest controls | lever switches and a red lever | ring-pull handles; wrist mirror for reading the chest panel | [B] dossier 03 photos |
| Metabolic load | 200–400 kcal/h, peaks of 600 | same | [D] (Orlan-MKS figures 300/600 kcal/h) |
| Delivery of the ДМ suits | — | Progress 24 (MHH) or Kosmos-1669, suits №8 and №10 (KOS). SAV, 25 June: "С этим грузовиком пришло все оборудование для выхода". McDowell's Orlan table (after Abramov 1995) lists ДМ-10 and ДМ-8 as "Delivered aboard Kosmos-1669?" but dates the row "1985 Jun 21?", which is the Progress-24 launch date (Kosmos-1669 flew on 19 July); the two hints conflict. ru.wiki «Салют-7» also names Kosmos-1669 | K16 |
| Suit numbers | Д-45 and Д-46 launched with the station; Д-47 probably delivered by Progress-19, Feb 1984 | ДМ-10 and ДМ-8 on 2 Aug 1985 (which crewman wore which is not stated); the same pair was used on the two 1986 EVAs | [B] McDowell's Orlan table (added, §16) |

### 9.2 Airlock procedure: the 2 August 1985 EVA as a timed reference

Light and zones were computed with SGP4 from the 85214.63 set [C]; actions are from SAV and dossier 03.

| ДМВ (UTC) | Step | Conf. |
|---|---|---|
| 1 Aug | ПхО prepared; film cassettes and logbooks moved into the Soyuz in case the hatch would not seal again | [B] SAV |
| 4.00 (01:00) | wake after three hours of sleep; 4.30 medical check: breathing did not record, so the medical belt was replaced | [B] SAV |
| ≈06–09 (03–06) | station put to rest, РО lights off; crew in cooling garments moves to the ПхО; РО–ПхО and ПхО–Soyuz hatches closed; suits donned; leak checks; purge and desaturation | [B] SAV, dossier 03; times [D] |
| planned 10.00, done 10.15 (07:15) | ПхО dumped to 15 mm Hg and no lower: "расчетное время — 10.00, мы выполнили в 10.15, долго шел сброс". "Люк открылся без особых усилий"; debris and a long-lost screwdriver float out; "пыль ярко светилась в лучах солнца, которое было сзади" | [A] SAV, dossier 03 |
| (07:16:20) | orbital sunrise | [C] |
| (07:16–08:12) | protective ring on the hatch seal; out on a carabiner; feet in the «якорь». Container (1.2 × 0.7 × 0.3 m) passed out and fitted on array II; connectors mated | [B] SAV |
| (08:12:50–08:48:00) | shadow: container removed and one panel deployed. "Тень была с луной, да к тому же фонарики, которые установлены на шлеме нового скафандра, хорошо освещали рабочее место" | [B] SAV; [C] times |
| (08:48–09:14) | "в течение 20 минут была возможность в ожидании зоны посмотреть на Землю… летели над Африкой, приближаясь к побережью Средиземного моря. На траверсе — Италия" | [B] SAV; [C] at 09:12:30 over 32.7°N 13.7°E |
| (09:14:00–09:21:30) | Evpatoria pass: array II turned by ground command to bring its other edge round | [C] zone; [B] action |
| after | winch cable jammed, welded to its guides («лирки»), freed by jerking; panel winched out; pin in its socket | [B] SAV |
| … | material-sample cassettes exchanged; French cosmic-dust trap fitted, to close during the crossing of the Giacobini–Zinner comet's tail | [B] SAV |
| (12:15) | "В космосе были ровно пять часов. Но вышли из скафандров сухие"; "На руках следы сдавления. Колет руки" | [A] SAV, dossier 03 |

Light during the EVA [C]:

| From (UTC) | To (UTC) | Light |
|---|---|---|
| 08:48:00 | 09:44:30 | sun |
| 09:44:30 | 10:19:40 | shadow |
| 10:19:40 | 11:16:10 | sun |
| 11:16:10 | 11:51:20 | shadow |
| 11:51:20 | — | sun |

Other Evpatoria (НИП-16) passes at el ≥ 5° [C]: 07:40:20–07:45:20 and 10:49:50–10:57:00 UTC; the next, 12:25:50–12:32:50, came after the hatch was closed.

## 10. Instruments (item 9)

### 10.1 Globus ИНК (индикатор навигационный космический)

| Feature | Data | Conf. |
|---|---|---|
| Use | on Soyuz from 1967 "until it was replaced by a computer display in Soyuz-TMA (2002)"; listed on the TM ПК СА as «ИНК-2С». A station copy is not confirmed | [B] GLB, SOYCOM |
| Globe | "the globe's equator is a solid piece of metal that rotates around the horizontal axis of the unit"; a second gear train inside turns the globe about its north-south axis; both are driven through concentric fixed shafts. Fixed crosshair; an orbit-track arc crosses the window | [B] GLB |
| Period | counter «ПЕРИОД» in minutes, tenths and hundredths (e.g. "90,11"); "±5 minutes from the nominal period of 91.85 minutes"; speed set by a cone-shaped spiral cam with followers, slip clutch and ratchet | [B] GLB |
| Drive | two ratchet solenoids (orbit and Earth rotation): "27-volt pulses at 1 hertz", one tooth per pulse | [B] GLB |
| Displays | latitude scale «Ш» (±51.8°, cam-driven); longitude scale «Д» (cam plus Earth rotation through a differential); orbit counter «ВИТКИ»; light/shadow scale «ТЕНЬ/СВЕТ» set by two knobs; a 360° potentiometer output | [B] GLB, photo R7 |
| Landing site | rotary switch «МП» (место посадки) / «З» (Земля) / «ОТКЛ». A motor turns the globe ahead by the preset "landing angle" («УГОЛ ПОСАДКИ», set by a knob through a worm gear), stopped by limit switches; an EL indicator lights; accuracy ≈150 km | [B] GLB |
| Electrics | board with four relays and a germanium power transistor; 32-pin RS32TV (РС32ТВ) connector | [B] GLB |
| Inputs | none for position: a dead-reckoning model set by hand | [B] GLB |

Sim algorithm [D]:

```
every 1 s:  u        += 360°/P_set           (orbital phase)
            earthRot += 360°/86164 s
lat = asin(sin 51.8° · sin u)
lon = λ_node + atan2(cos 51.8° · sin u, cos u) − earthRot
light/shadow arcs: set by the crew from ground data
«МП»: show the point a preset landing angle ahead
error from a period mis-set: ΔP/P per orbit, e.g. 0.01 min → ≈4–5 km along track per orbit
```

### 10.2 Clocks and timers

| Item | Data | Conf. |
|---|---|---|
| Soyuz T panel clock | on the «Нептун» panel | [B] dossier 10 |
| Soyuz TM | electronic clock БЧК on the ПК СА | [B] SOYCOM |
| Station panel clock | stopped with the power; 14 June 1985: "В этот день мы включили часы на пульте. К нашей радости они пошли. Сверили время с Землей, часы идут точно" | [B] SAV |
| Stopwatch | Savinykh's range-rate timing on T-13 | [A] SAV, KON |
| Calculator | «Электроника Б3-36» on the suit leg | [A] KON, SAV |
| ЛПР-1 timing | 5 s warm-up; 4 ± 1 s display | [B] SOYCOM |

### 10.3 Station central post

| Item | Data | Conf. |
|---|---|---|
| Central control post | front of the РО by the ПхО hatch; two seats; controls nearly all systems, including the correction engines | [B] OFF |
| Lighting panel | 8 June: "включил тумблер на пульте освещения" at the главный пост управления, with no result; 11 June: "Включили на первом посту свет" | [B] SAV |
| Telemetry to the ship | station pressure normally reaches the ship's display; absent on 8 June 1985 | [B] SAV |
| Layout and lettering | not found here; see the station-interior dossier | open |

Sim rule [D]: every lamp and display needs bus power. On a dead station nothing lights: "хотя бы один светодиодик".

### 10.4 Airlock (ПхО) panel and valves

| Item | Data | Conf. |
|---|---|---|
| EVA control panel | «Пульт управления системой выхода в открытый космос», item 20 of the official cutaway; a white panel marked "2" in photo P13 | [A] OFF, dossier 03 |
| РО–ПхО equalisation valve | used on 8 June 1985 to draw station air through indicator tubes | [B] SAV |
| Dump | ПхО air dumped overboard through valves; on 2 Aug 1985 it stalled at 15 mm Hg, 15 min late | [A] dossier 03, SAV |
| Suit service | umbilical sockets; air and cooling-water connectors | [B] dossier 03 |
| Hatch | Ø 0.8 m clear, opens inward; protective ring over the seal during EVA | [A] dossier 03, SAV |

### 10.5 Sights and optical aids

| Item | Data | Conf. |
|---|---|---|
| ВСК-4, ВП-1, ВНУК-К | §3.5 | [B] |
| ЛПР-1 | §3.4 | [A] |
| Station sights | visual optical instruments of «Каскад» at the central post and the two astro-orientation posts; more than 20 portholes | [B] OFF |

## 11. Orbital elements (item 10)

The orbit itself is already in `src/sim/elementArchive.ts`. This section gives what the simulation lacks: β, the day/night split, decay, manoeuvres and regression checks.

### 11.1 Nearest sets for the six dates

hp and ha are mean-element heights above 6 378.137 km. β, the day/night split and the geodetic heights were computed with SGP4 [C].

| Date | Set epoch (UTC) | i | Ω | e | ω | M | n (rev/d) | hp/ha (km) | P (min) | β | day/night (min) | geodetic h (km) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1982-05-13 | 05-13 04:49:26 | 51.5942 | 31.1367 | 0.0001940 | 289.6382 | 70.4438 | 15.75123046 | 343.5/346.1 | 91.42 | −3.6° | 55.0/36.4 | 344–361 |
| 1983-06-28 | 06-27 20:47:04 | 51.6086 | 60.1807 | 0.0008741 | 285.8755 | 73.8722 | 15.79893284 | 325.4/337.1 | 91.15 | −12.5° (06-28 12:00, with the 06-28 04:22 set; −12.3° at the T-9 docking 10:46; −10.7° at 00:00) (time base added, §16) | 55.0/36.2 | 329–343 |
| 1984-07-25 | 07-22 21:56:25 (next set 08-02 06:27:07) | 51.5918 | 183.9664 | 0.0015150 | 307.5285 | 52.4052 | 15.75292063 | 334.1/354.5 | 91.41 | +47.4° (07-25 12:00) | 59.8/31.6 | 337–358 |
| 1985-06-08 | 06-08 06:44:47 | 51.6386 | 353.9354 | 0.0001277 | 335.2582 | 24.8452 | 15.70409401 | 357.4/359.1 | 91.70 | −28.4° (08:50) | 56.7/35.0 | 357–375 |
| 1985-09-25 | 09-24 22:14:19 (next 09-25 13:28) | 51.6258 | 157.7383 | 0.0011418 | 302.7153 | 56.8605 | 15.75064684 | 337.3/352.6 | 91.43 | −19.3° | 55.6/35.8 | 341–357 |
| 1986-05-28 | 05-27 23:36:05 | 51.6235 | 339.6376 | 0.0004598 | 201.8514 | 158.3071 | 15.77597160 | 334.7/340.9 | 91.28 | −30.1° (05:43) | 56.4/34.9 | 335–354 |

Extra β values in 1985 [C]: 10 June −28.4°; 14 June −22.0°; 18 June −9.5°, matching "Солнце сейчас почти в плоскости орбиты"; 23 June +9.6°.

### 11.2 Raw element lines (planet4589 history file S13138)

```
1982-05-13
1 13138U          82133.20100540  .00058978           38997-3 0   392
2 13138  51.5942  31.1367 0001940 289.6382  70.4438 15.75123046  3718
1983-06-28
1 13138U          83178.86602097  .00047364           25225-3 0  6346
2 13138  51.6086  60.1807 0008741 285.8755  73.8722 15.79893284 68678
1984-07-25
1 13138U          84204.91417954  .00022397           14836-3 0  2823
2 13138  51.5918 183.9664 0015150 307.5285  52.4052 15.75292063130626
1985-06-08
1 13138U 82033  A 85159.28110381  .00049957 +00000-0 +40438-3 0 06964
2 13138 051.6386 353.9354 0001277 335.2582 024.8452 15.70409401180885
1985-06-23
1 13138U 82033  A 85174.10730322  .00052329 +00000-0 +42176-3 0 07188
2 13138 051.6482 278.1977 0002385 017.7116 342.3948 15.70495301183219
1985-08-02
1 13138U 82033  A 85214.63039359  .00012786 +00000-0 +99999-4 0 07733
2 13138 051.6469 071.1131 0003728 151.9039 208.2307 15.71476465189580
1985-09-25
1 13138U          85267.92661940  .00025968           17347-3 0  8531
2 13138  51.6258 157.7383 0011418 302.7153  56.8605 15.75064684197974
1986-05-28
1 13138U          86147.98340144  .00023363           14057-3 0  1833
2 13138  51.6235 339.6376 0004598 201.8514 158.3071 15.77597160236570
```

### 11.3 What the simulation lacks

| Need | Data | Conf. |
|---|---|---|
| Decay for free-running predictions | §5.7 (trend, not ndot) | [C] |
| Manoeuvre list | §5.7; the archive seams place them automatically, so these are cross-checks | [C] |
| β and day/night per date | §11.1 | [C] |
| Gaps | up to 17 days in October 1982; 10 days from 23 July to 2 Aug 1984 | [B] docs/accuracy.md; [C] archive |
| Relative states for scenarios | T-13 §4.1 (constructed); Progress-24: orbital sunrise 02:47 UTC on 23 June, 7 min before docking | [D]/[C] |

### 11.4 Regression checks (simulation against history)

A single-set SGP4 run with a low-precision Sun gives ±10–20 s on these events [C]. The archive's seamed solution should agree within ≈30 s. An independent re-run (python-sgp4, my own Sun, conical shadow and station-elevation code; §16) agrees with every row below within 17 s and 0.2° of position.

| Check | Computed | Historical text |
|---|---|---|
| 1985-06-08 sunrise | 08:09:10 UTC at 22.1°S 43.9°W | "в 11 часов… сразу после выхода из тени" (ДМВ) |
| 1985-06-08 shadow | 09:06:00 UTC | KON: «Заря» urged the crew on, "еще несколько минут и они войдут в тень Земли" (at the hover) |
| 1985-06-08 08:50 UTC | 35.8°N 109.8°E, sunlit; Улан-Удэ LOS 08:49:30 | docking at 12:50 МСК, heard on the ground |
| 1985-06-23 sunrise | 02:47:00 UTC; docking point 49.9°N 32.5°E, in the Дунаевцы/Евпатория zone | TV picture at 5.48 ДМВ; docking 02:54 UTC |
| 1985-08-02 sunrise | 07:16:20 UTC | hatch opened at 10.15 ДМВ with the Sun behind them |
| 1985-08-02 Evpatoria | 09:14:00–09:21:30 UTC, after passing Libya and Sicily at 09:12 | "летели над Африкой… На траверсе — Италия… в ожидании зоны" |

## 12. Conflicts between sources

| Key | Topic | Version 1 | Version 2 (and more) | Use |
|---|---|---|---|---|
| K1 | КТДУ-426 thrust | 315 kgf (KOS, KBHM) | 400 kgf (AX) | 315 kgf |
| K2 | ДПО-Б 21/22/25/26 | radial (my reading of SOYCOM Fig. 1) | tangential (dossier 02) | radial, resolved: section B-B re-read at 300 and 600 dpi shows radial nozzles splayed ≈±13° (§16) |
| K3 | start of manual approach | 4.4 km (SAV, primary) | 7 km (E50, which wrongly names the T-13 target system «Курс»); automatic to 2.5 km (HB3); 3 or 1.5–2 km (dossier 03 K14) | 4.4 km for manual control; 7 km for the start of ranging |
| K4 | station rotation at arrival | "rolled slowly about its long axis" (MHH); "медленно вращалась" (HB3) | "практически застабилизировалась" (SAV); "даже не вращается… наверняка колеблется" (KON); "неориентированной, нестабилизированной, замерзшей" (E50) | ≤ 0.1–0.2 °/s |
| K5 | date of the failure | 11 Feb 1985, 13:20:51 МСК (HB2; KON and HB4/Chertok give 11 Feb) | 12 Feb (SAV) | 11 Feb |
| K6 | why charging stopped | battery-4 sensor stuck at "full" (HB2, BLU) | array-pointing sensor (MHH); the short circuit destroyed the ПВУ that commanded charging (Chertok via HB4); the short drained the batteries and a related fault blocked charging (KON) | sensor version for gameplay; the ПВУ version as an alternative |
| K7 | battery blocks | 8 (SAV, MHH; HB2 7 + 1) | 10 (KON) | 8 |
| K8 | array area | ≈60 m² (OFF, ru.wiki, OTA captions) | 51 m² (MHH); dossier 01's corrected panels give ≈58 m² gross outline (was "≈52 m² measured") | geometry from dossier 01 (≈58 m² outline); power from §6.4, not from an area (corrected, §16) |
| K9 | station pressure range | 700–960 mm Hg | 760–960 mm Hg (both in BLU) | 700–960 |
| K10 | Orlan-Д autonomy | 5 h | 5.5 h for the modified Salyut-7 kit (OFF) | 5 h nominal |
| K11 | Soyuz T propellant | ≈700 kg (AX) | ≈900 kg (KOS); TM 440–892 | 880 kg full |
| K12 | decay in June 1985 | ≈290 m/day from the TLE ndot field | 45–60 m/day from the mean-height trend | trend |
| K13 | air at entry | +3…+4 °C (SAV); ≤ +4 °C (AIF article); "чуть выше нуля" (KON) | "ниже нуля" (Savinykh, AIF interview); −3…−5 °C (RW) | +3 °C air; structure below 0 |
| K14 | humidity | normal at the end of July (MHH) | "очень много влаги" on 2 Aug (SAV) | damp in early August |
| K15 | June 1985 work by day or night | "на «ночной» стороне орбиты с фонариком" (SAV, 10 June) | mostly on the day side, warming up in the Soyuz in shadow (KON); 40-min segments by flashlight (BLU) | short shifts; flashlight indoors |
| K16 | delivery of the Orlan-ДМ | Progress 24 (MHH; SAV: "все оборудование для выхода" came with it) | Kosmos-1669, suits №8 and №10 (KOS, ru.wiki); McDowell "Kosmos-1669?" but dated "1985 Jun 21?" (the Progress-24 launch) | open; leans Kosmos-1669 |
| K17 | orbit of the T-13 sighting | "на 35 витке" (KON) | 33rd orbit at the sighting, 34th at docking (T-13 element sets, my node count) | 33 / 34 (added, §16) |
| K18 | Fig. 8-9 lower half | Ω_ЛВ 0.05–0.25 °/s, ρ'min −1.5 m/s (first reading) | Ω_ЛВ 0.08–0.35 °/s, ρ'min −3 m/s (400 dpi re-reading, "0,2" on the second grid line) | second reading (added, §16) |
| K19 | cant of the aft ДПО-Б 13–16 | outward, thrust lines through x ≈ 3.9 (first reading) | toward the axis as printed in SOYCOM Fig. 1 and the kosmonavtika redraw; thrust lines cross the axis ≈3.3 m behind the ship | disputed. Closing force 4F cos 20° either way; make single-thruster torque a parameter, default as printed (added, §16) |
| K20 | Kosmos-1686 boost, Aug 1986 | 475 km mean (MHH) | "до 500 км" (KON) | 474.4 km mean, confirmed by the element archive (added, §16) |

## 13. Notes per source

**Primary and near-primary accounts**
- **SAV**: В. П. Савиных, «Записки с мёртвой станции» (diary with air-to-ground transcripts), epizodsspace.narod.ru/bibl/savinyh/01–07.html; local copies `refs-tools/text/sav_0*.txt`. Primary for the T-13 approach calls, the hatch and revival steps, the 2 Aug EVA and the TASS text. Times in ДМВ, checked against computed sunrises. Dates the failure 12 February.
- **OFF**: official Soviet description of the second-generation Salyuts in the Russian edition of Gatland's encyclopaedia, https://epizodsspace.narod.ru/bibl/getlend/23.html. Compartments and volumes; the central and astro-orientation posts; «Каскад» and «Дельта»; the ОДУ (2 × 300 kgf, 32 × 14 kgf, 6 tanks); Cd-Ni battery, ≈60 m² of arrays and the Salyut-7 change list; the СТР loops; rendezvous aids on the АО; the ПхО EVA panel (cutaway item 20); the 5.5 h Orlan.
- **E50**: «Ракетно-космическая корпорация «Энергия» имени С. П. Королёва 1946–1996» (RKK Energia, 1996), online at testpilot.ru/espace/bibl/energia-50 (as cited in dossier 03); local text `refs/systems/energia50`. Igla's pointing requirement; 1970s docking practice; the T-13 method (anti-missile radars, crew inputs to the БЦВМ, 7 km manual start, 0.7–0.8 odds); Soyuz T radio and life support; the DOS-1 heritage list; the chronology (Progress-24 21 June – 16 July; T-13 6 June – 26 Sept 1985). Calls the T-13 target system «Курс» in error.

**Secondary accounts of the 1985 rescue**
- **KON**: И. Конюхов, «Подлинная история «Салюта-7»», VK, 16 Dec 2023, https://vk.ru/@6045331-salyut-7. Careful popular article. The spare С-190 frame and the operator restart; ЛПР-1 «Каралон» (1Д13), ВП-1 and the "crab" approach; Б3-36 and Velcro; 35th orbit (off by two: the element sets give the 33rd, K17); 200 m hover; ЦУП «Заря»; work in turns; the spit test and dew risk; the Dzhanibekov effect; T-6 and T-8 Igla failures; the fallback deorbit plan; the 500 km boost (wrong: 474 km, K20). Says 10 battery blocks.
- **HB1**: habr 401989, «Как на самом деле сближались со станцией «Салют-7»». ЛПР-1 rather than a tank rangefinder; equipment at the right window; change to the standard handles at ≈50 m; cites A. Kostin's interview.
- **HB2**: habr 215627, «Советская операция по спасению мертвой космической станции», a translation of an article by Nickolai Belakovski. Failure sequence and 13:20:51 МСК; Igla link at 20–25 km; night-vision devices; 7 + 1 batteries and the battery-4 sensor; 16 wires; transcripts (frozen «Родник» valve, one regenerator).
- **HB3**: habr 216973, «Салют-7. Ремонт на орбите». Station first seen ≈10 km away; automatic approach to 2.5 km; "медленно вращалась".
- **HB4**: habr 407419, the 2017 film against the facts. Summarises Chertok, «Ракеты и люди», book 4: transmitter past its service life, 100–120 A short circuit, destroyed ПВУ, −20 °C expected. Also: the standard periscope usable only from a few hundred metres; commander ranged, flight engineer calculated; ЛПР-1 photo credited 6ppc.ru.
- **AIF**: «Спасти «Салют-7». Подлинная история подвига советских космонавтов» (seat and automatic rendezvous system removed, rangefinder on the side window, extra propellant, water and regenerators, ≤ +4 °C, work in turns) and the interview «Космонавт Виктор Савиных: «Вплыли — жуткая тишина, темнота и холод»» ("ниже нуля"), both at aif.ru.

**NASA documents**
- **SOYCOM**: Soyuz Crew Operations Manual, NAS15-10110, ROP-19, 1999 (Soyuz TM, Kurs era), https://www.planet4589.org/space/articles/pao/CrewManual1999.pdf. Printed page = PDF page up to at least p. 170; PDF 180 = printed 182, PDF 182 = printed 184 (Figs 8-8, 8-9), PDF 184 = printed 187. КДУ, СУД modes, the РУО chart and Fig. 6 (pp. 108–109); ВНУК-К, ВП-1, ЛПР-1 (pp. 82–87); steering law and isochrones; ССВП limits and sensors, СКГС (p. 64), undocking; СОГС. Applying it to Soyuz T is [D] unless another source agrees.
- **MHH**: D. Portree, Mir Hardware Heritage, NASA RP-1357 (1995). Rescue narrative (8 batteries with 2 destroyed; air heaters 10 June; attitude control 13 June; Progress-24 cargo; TV light; humidity); the 2 March Pravda announcement; Kurs vs Igla antennas; Lebedev's noisy thrusters; no main-engine boosts after 1984; the record 475 km boost.
- **BLU**: B. J. Bluth, M. Helppie, Soviet Space Stations as Analogs, 2nd ed., NASA grant NAGW-659 (1986/87). Atmosphere and climate ranges; regenerators; «Родник» and water recovery; array sizing; the 1985 repair (flashlight, 40-min segments, stuck gauge); Mir's 28.6 V bus; Progress cargo.

**Hardware and reference sites**
- **KOS**: N. Pillet, kosmonavtika.com: Soyuz КДУ page (thrusts, layout); ССВП technical pages; Orlan history and visit pages (Orlan-Д sublimator; ДМ suits №8/№10 via Kosmos-1669).
- **GLB**: K. Shirriff, "Inside the Globus INK" (righto.com, Jan 2023) and "Reverse-engineering the electronics in the Globus" (Mar 2023).
- **KBHM**: lpre.de, "Liquid Propellant Rocket Engines: KBKhM" (КТДУ-426). **AX**: astronautix (400 kgf, 700 kg).
- **SF**: spacefacts.de mission pages (launch-to-docking times, call signs).
- **RW**: ru.wikipedia: the КИК station table with coordinates, the tracking-ship list, ЛПР-1. **EW**: en.wikipedia: Igla (1965 prototypes, 1967 first docking, Soyuz-15 and -23), Soyuz T.
- **FPL**: mirror of M. Wade's tracking-network page (IP-7 Klyuchi, IP-11 Sartichali). **RSW**: russianspaceweb, Orlan-MKS (analogue figures only).
- **WtO**: Walking to Olympus (NASA EVA chronology), used via dossier 03.

**Added in the fact-check (§16)**
- **GCAT**: J. McDowell, General Catalog of Artificial Space Objects, satcat.tsv (planet4589.org). Masses: Salyut-7 19 824 kg; Soyuz T-13 6 850 kg (descent module 2 850 kg); Progress-24 and Kosmos-1669 7 250 kg (flagged uncertain); Kosmos-1686 19 000 kg. T-13 separation 06:48:40 UTC, docking 8 June 08:50.
- **S15804**: planet4589.org element history for Soyuz T-13. Phasing orbit and revolution numbers.
- **MCD-OR**: J. McDowell, Orlan EVA table (planet4589.org, after Abramov, Acta Astronautica 36, 1995). Suit numbers per station and EVA.
- **RW (added pages)**: ru.wikipedia «Союз Т-5» … «Союз Т-15» infoboxes (call signs); «Союз Т-13» (launch, docking, mass, 198 × 222 km insertion orbit, the 34 V cut-off citing tainy.info); «Орлан (скафандр)» (Zvezda data: 0.4 kgf/cm², masses, autonomy).
- **LOZ**: А. Лозга, habr 687526 (2022). Independent popular account: ballistics brought T-13 "на 5 км"; laser rangefinder, calculator and graphical templates; T-8 prompted manual long-range rendezvous; on T-15 the Igla on the free port had failed and the rangefinder was used again.
- **KZC**: kazcosmos.gov.kz news 25597 (Roscosmos text): "На иллюминатор был установлен прибор ночного видения и лазерный дальномер"; the station seen "в 11 часов по московскому времени", which repeats the diary's ДМВ hour (МСК was UTC+4 then, which would put the sighting before sunrise); also the launch-day oxygen-unit error.

**Data and computations**
- **TLE**: planet4589.org element history S13138 (J. McDowell), 4 286 sets from 1982-04-19 to 1991-02-07; the same basis as the simulation archive.
- Computations marked [C] use `light_check.mjs`, `vis_check.mjs` and `beta.mjs` (SGP4 through the project's satellite.js) and `tle_window.py` / `tle_pick.py`.

## 14. Reference images

| # | URL | Licence | Shows | Description |
|---|---|---|---|---|
| R1 | https://commons.wikimedia.org/wiki/File:Igla_docking_system_antennas.jpg | CC BY-SA 2.0 (MarcRic, Flickr) | Igla antenna layout on target and ship | Line drawing titled "Igla System — Diagram of antennas position". Colour legend at upper left: red transmit, blue receive, green transmit/receive. Lower left, "Passive Spacecraft": a Salyut seen from the front quarter (forward section with round portholes), with two red transmit antennas A on long booms, two blue receive antennas B on booms and a red transmit dish C on a lattice mast over the forward section. Upper right, "Active Spacecraft": a Soyuz with a green transmit/receive dish D on a lattice mast over the БО, blue receive antennas B on booms at the БО front and at the aft skirt, and a small red transmit antenna E on a short boom below the hull |
| R2 | CrewManual1999.pdf, printed p. 108 (drawings) and p. 109 (Fig. 6 caption) | NASA contract deliverable, no licence stated; reference only | РУО law and the ГВЦ cycle | Top, Fig. 5: Q_руо (°/с) against «откл. РУО»: flat dead zone, linear rise to 0,8 at МУ, steeper to 2,4 at ЖУ, flat beyond; mirror-symmetric; legend «МУ-мягкий упор, ЖУ-жесткий упор». Bottom, Fig. 6: Earth at the centre («центр Земли») with dashed local-vertical lines «МВ»; «Солнце» at upper right with sun rays; the ship drawn at eight numbered orbit positions with X and Y arrows; labels ω_закр = 2,2 °/с, ω'z = 0,75 °/с, ω''z = 0,067 °/с, ω_РО АК; an «НП» arrow for the flight direction. Right-hand legend «Положения ТК на орбите» lists the eight steps of §2.5 |
| R3 | same PDF, printed p. 184 (PDF 182), Figs 8-8 and 8-9 | as R2 | manual approach criteria | Fig. 8-9: x axis ρ in metres (labels "10 00" … "40 00", grid 200 m); y axis ρ' in m/s (0–8, grid 1) with ω_лв; lower half Ω_лв in °/s with a "0,2" tick, its label box centred on the second grid line below the ρ axis (0.1 °/s per cell). Bold curves: ρ'max (0 → 5 at 1 km → 8 at 2.8 km, flat); a second bold curve (0 → 3.5 at 1 km → 5 at 2.3 km, flat); in the lower half a bold Ω_лв curve (0.35 °/s near the origin, 0.08 at 5 km) and a bold horizontal line labelled "ρ'min", 3 cells below the axis (−3 m/s). Thin S-curves are the isochrones "15", "20", "25". Caption «Рис. 8-9: Критерии перехода в режим ручного управления и потребное время на ручное сближение до зависания» |
| R4 | same PDF, printed p. 86, Fig. 4 | as R2 | ЛПР-1 | Plan view of the binocular-like body with two eyecups at the bottom; a «ВЫКЛ/ВКЛ» switch at left, a small gauge window in the middle, a «ПОДСВ.» «ВЫКЛ/ВКЛ» switch at lower right; arrow "А". "Вид А": side view with the «ИЗМЕРЕНИЕ» buttons 1 and 2 above an eyecup. Below, «ОКУЛЯР ИНДИКАТОРА (ЛЕВЫЙ)»: a circle with a row of 5 range digits and three small lamps, with leader lines to «индикатор дальности», «индикатор наличия цели ближе установленной минимальной дальности», «индикатор отсутствия зондирующего импульса (при этом во всех разрядах высвечиваются нули)», «индикатор готовности к измерению (зеленый)», «индикатор разрядки аккумулятора (красный)», «индикатор наличия нескольких целей» |
| R5 | same PDF, printed p. 64, Fig. 1 | as R2 | СКГС leak-check plumbing | Station «ОС» at left and ship «ТК» at right: drogue cone with the probe head inside; «Резиновое уплотнение» at the ring; «КВД СУ-ОБ» with its valve and «Заглушка КСД СУ» on the station side at top left; «Заглушка ручного выравнивания давления» on the station side at mid-left; «БП» and «МП» marked at the bottom of the joint. A dashed «Блок клапанов» on the ship holds ККС, ККТ and КВД БО-СУ; «КСД СУ» at the top; lines to «МДДА (КЭИ)» and «МДДА (РТС)» and to the «МВ» dial. Above the drawing, the limits table (МВ 1–960 mm Hg, < 2; КЭИ 1–1000, "<95"; БП 250 l; МП 2,5 l; feed < 1 min from the БО, < 30 min from the ОБ). Legend items 1–16 below |
| R6 | same PDF, printed p. 122, КДУ Fig. 1; also https://www.kosmonavtika.com/vaisseaux/soyouz/tech/kdu/fig3-2-6.jpg | as R2; kosmonavtika © | thruster numbering | side and end views of the ПАО with ДПО-Б 13–26 and ДПО-М 1–12 by plane; basis of §2.3 |
| R7 | https://static.righto.com/images/globus-overview/globus-w600.jpg (local copy `refs/systems/globus-w600.jpg`, 1200 × 914) | © K. Shirriff; reference only | Globus front panel | Grey-green box with mounting lugs. Centre-left: globe behind a round window with a fixed crosshair and an orbit-track arc. Left edge: vertical latitude scale «Ш», blue above 0 and yellow below. Top: longitude scale «Д». Upper left: unlit rectangular EL window. Upper right: rotary switch «МП · З · ОТКЛ.» and counter «ПЕРИОД 90,11 мин.» with a large knob below. Lower right: counters «ВИТКИ 004,8» and «УГОЛ ПОСАДКИ 074» with knobs, and a big black knob «ОРБИТА». Bottom: «ТЕНЬ/СВЕТ» knob and a horizontal light/shadow scale with red and blue numbers |
| R8 | https://vk.ru/@6045331-salyut-7 (photos in the article) | © holders; reference only | T-13 equipment | captioned photos: the T-13 trainer cabin with "большая черная труба дополнительного визира ВП-1", under it the two ЛПР-1 eyepieces, lower the extra hand controllers; the «Электроника Б3-36» calculator; ЛПР-1 «Каралон» on a tripod |
| R9 | https://habr.com/ru/articles/401989/ and https://habr.com/ru/articles/407419/ (images) | © holders; reference only | ЛПР-1 | photo of the ЛПР-1 (credited 6ppc.ru in HB4) and the trainer photo from A. Kostin's interview |
| R10 | https://www.kosmonavtika.com/vaisseaux/ssvp/tech/2/2.html | kosmonavtika ©, figures credited to SoyCOM, Syromiatnikov, ESA and NASA; reference only | ССВП | Fig. 1.1 the probe-and-cone mechanism with the docking rings; 2.1.1–2.1.2 probe retracted and extended; 2.1.3 Progress M-66 approaching Pirs with the probe out (NASA); 3.2.2 close-up of the Progress M-09M ring with a hook pair and sensors ДОГ3, ДКР2, ДЗС3 (NASA); 4.1.1 docking sequence (ESA) |

## 15. Open questions

1. Igla on Soyuz T: measured quantities, accuracy and the cockpit display. The Soyuz T ВКУ rendezvous format is unknown; the TM formats Ф43/Ф44 are known.
2. Fig. 8-9: ρ'min is the bold line at −3 m/s (§16). Still open: what the second bold curve is (it has no legible label), and what the top-left "ω_лв, °/с" box and the vertical connector at ≈2.46 km mean. The direction of the aft ДПО-Б cant (K19) needs a photograph of a Soyuz aft bulkhead taken square to the axis.
3. ССВП retraction time and rod stroke; damper stiffness for a contact model.
4. Station propellant capacity, ОДУ Isp, the positions of the 24 side thrusters and of the main-engine nozzles.
5. Buffer battery: block capacity in Ah, bus voltage, the charge-controller logic, current per wing, and what «800» in «блок 800» means.
6. How the Salyut-7 arrays found the Sun after their sun sensors were deleted (OFF). If the arrays relied on the station's attitude knowledge, that would fit MHH's "sensor… in the solar array pointing system".
7. Orlan-Д/ДМ: reduced-pressure setting, O2 bottle volume and pressure, CO2 cartridge life, sublimator water, chest-panel warnings; which ship brought the ДМ suits (K16).
8. Layout and lettering of the station central post; whether Salyut-7 carried a Globus.
9. T-13 geometry at 7.2 km (above or below, out of plane; at the 200 m hover the ship was "немного выше" the station, which was seen against the Earth); exact times of the range calls; the station's rotation axis and rate on 8 June (K4).
10. θ0 for a Soyuz at the front port. The 1985 inference gives 0°; a photo of T-13 or T-14 at the front port with plane markings would settle it.
11. Which hull axis was the station's «ось у» on 18 June, and the Soviet axis convention for Salyut.
12. Which tracking ships were at sea in June–September 1985, and where; the minimum elevation the КИК used for voice.
13. The spin rate used with the Soyuz on 10 June 1985.
14. Failure date and cause (K5, K6); start range of the manual approach (K3; LOZ adds "на 5 км"); КТДУ thrust (K1). K2 is resolved (radial).
15. Salyut-7 launch mass (19 824 kg quoted vs ≈19 920 kg implied; dossier 01); station bus voltage and battery-block capacity (only the 34 V cut-off is sourced).

## Lab files

Scripts in `/tmp/claude-0/s/134213740655/scratchpad/refs-tools/systems/` (scratch; may be wiped):
- `tle_pick.py`: nearest S13138 set for given UTC dates, with heights and ndot decay.
- `tle_window.py`: all sets within ± N days, with mean heights for trends.
- `light_check.mjs`: SGP4 plus the Sun; sunrise and sunset with the sub-satellite point for one set.
- `vis_check.mjs`: НИП passes above a minimum elevation.
- `beta.mjs`: β, the day/night split and the geodetic height range.
- `qcheck.py`: checks that quoted phrases occur in source texts (normalises case, ё, quotes, dashes, spaces); phrase lists `phr*.txt`.
- `quote_audit.py`: extracts every straight-quoted passage of a Markdown file, splits it at ellipses and checks each fragment against the source texts; used for the final pass on this dossier (remaining misses are OCR column breaks in MHH and BLU, a soft hyphen in E50 and typographic quotes, all checked by hand).
- `h2t.py`, `get.sh`, `wikitext.sh`, `pdfpages.py`, `tx_dump.py`: fetch and text helpers.

Downloads are in `/tmp/claude-0/s/134213740655/scratchpad/refs/systems/` (CrewManual1999.pdf, S13138.txt, energia50/, igla_antennas_800.jpg, globus-w600.jpg, wiki and HTML sources). Rendered manual pages are in `scratchpad/work/soycom_pages/` and `scratchpad/work/crops11/`.

Fact-check files (scratch; may be wiped):
- Scripts in `/tmp/claude-0/s/134213740655/scratchpad/refs-tools/systems-verify/`:
  - `orb.py`: python-sgp4 with my own low-precision Sun, conical shadow, GMST, geodetic and elevation code; commands for elements, light, β, sub-point, НИП passes and height trends.
  - `t13nodes.py`: ascending-node count for Soyuz T-13.
  - `t13h.py`: T-13 mean heights.
  - `wt.sh`, `h2t.py`: fetch and text helpers.
- Downloads in `/tmp/claude-0/s/134213740655/scratchpad/refs/systems-verify/`: S13138, S15804, GCAT satcat, CrewManual1999.pdf, wiki pages, kosmonavtika figures.
- Derived texts and 300–600 dpi page renders in `/tmp/claude-0/s/134213740655/scratchpad/work/systems-verify/`.

## 16. Verification log (fact-check pass `systems-verify`, 2026-12-07)

Method:
- Each claim was checked against evidence that does not depend on the source the dossier cites: another publication, my own reading of a drawing at higher resolution, my own computation with different code, or arithmetic.
- Orbit events were recomputed with python-sgp4 (the Vallado port) and my own Sun, shadow and elevation code. The dossier's [C] values came from the project's satellite.js scripts, so the two computations share only the element sets.
- Verdicts:
  - confirmed: the independent evidence agrees;
  - corrected: changed in place, marked "(corrected, §16)";
  - disputed: sources or readings conflict; both are kept, with a recommendation;
  - unverifiable: no independent evidence was reachable.

| # | Claim as it stood (section) | Independent evidence | Verdict |
|---|---|---|---|
| 1 | Soyuz T launch mass 6 850 kg [A] (§2.1) | GCAT: total 6 850 kg, descent module 2 850 kg; ru.wiki «Союз Т-13»: 6.85 t | confirmed |
| 2 | КТДУ-426 3 089 N at Isp 292 s → ≈1.07 kg/s; ДПО Isp ≈245 s (§2.2) | arithmetic: 3 089/(292 × 9.807) = 1.079 kg/s; ДПО-Б 130–137 N at 55 g/s → 241–254 s; ДПО-М 26.5 N at 11 g/s → 246 s | confirmed (internal consistency; no new source for the thrust, K1 stays) |
| 3 | Derived accelerations: 0.077, 0.041, 0.47 m/s²; 0.17 °/s² pitch, 0.37 °/s² roll per ДПО-М (§2.4) | recomputed with 6 600 kg, I_yy 2.5 × 10⁴, I_xx 4.5 × 10³ | confirmed; ±Z pair refined to 263 N (0.040 m/s²) for the 13° splay |
| 4 | 2.3 kg of propellant per m/s on the КТДУ, 2.7 on the ДПО-Б (§2.1) | m/(Isp·g0): 6 600/2 864 = 2.30; ДПО-Б at 245 s 2.75, or 2.9 for the canted aft set | confirmed |
| 5 | ДПО-Б 21/22/25/26 "radial by my reading, tangential per dossier 02" (K2) | SOYCOM КДУ Fig. 1, section B-B, at 300 and 600 dpi: radial nozzles, each pair splayed ≈±13° about its plane, construction lines through the centre; 9–12 tangential; 19/20 and 23/24 radial and parallel. Kosmonavtika photo fig3-2-9 (Soyuz TM-33) labels 25, 26, 17, 10, 12 on plane IV | corrected: K2 resolved as radial |
| 6 | Aft ДПО-Б 13–16 "canted 20° outward; lines of action cross the axis near x ≈ 3.9, i.e. near the CoM" [C] (§2.3) | Same figure at 600 dpi, plus the separately drawn kosmonavtika redraw fig3-2-8. The 20° lies between the ship axis and a nozzle axis that runs aft and toward the axis: 13, at the top, slopes down; 15, at the bottom, slopes up, less clearly. The KOS text gives only "un angle de 20° avec l'axe longitudinal"; the aft-bulkhead photo fig3-2-7 is inconclusive | disputed (K19). Both readings kept; default as printed. The closing force 4F cos 20° is the same either way |
| 7 | Soyuz CoM x ≈ 3.9–4.2 m, partly inferred from the cant (§2.4) | module build-up (dossier 02 masses and stations, wings 2 × 60 kg): 4.17 m at launch, 4.10 m at 6.6 t | corrected: 4.1–4.2 m [D], cant inference removed |
| 8 | I_yy ≈ I_zz 2.5–3 × 10⁴, I_xx 4–5 × 10³ kg·m² [D] (§2.4) | same build-up: I_yy 2.4–2.5 × 10⁴, I_zz 2.3 × 10⁴, I_xx 4.6–5 × 10³ | confirmed; range widened to 2.3–3 × 10⁴ |
| 9 | РУО law: dead zone 15–20 %, 0.8 °/s at МУ, 2.4 °/s at ЖУ reached at 1.4–1.45 × the МУ travel (§2.5) | my own measurement on SOYCOM Fig. 5: dead zone ≈16 %, ЖУ at 1.41–1.44 × | confirmed |
| 10 | ОСК ≤ 15 min, 1.5°, < 1 kg; ИСКТ ≤ 1.1 °/h; turns at 3.5 and 0.3 °/s, ≤ 120 s (§2.5) | word-for-word re-read of SOYCOM p. 109 | confirmed (transcription only; still a single source) |
| 11 | ЛПР-1: 145–6000 m, ±10 m, 6.7°, 5 s, 4 ± 1 s, 300 shots, 5 h; military spec 145 m – 20 km, ±3.5 m, ×7, 2.5 kg (§3.4) | SOYCOM pp. 86–87 re-read; ru.wiki «ЛПР-1» (citing military encyclopaedias) re-read; the two specs are compatible | confirmed |
| 12 | Fig. 8-9 ρ'max: 8 m/s beyond 2.8 km, 5 at 1 km, ≈2.5 at 0.5 km (§3.4) | my 400 dpi digitisation on the 200 m × 1 m/s grid: 2.57, 5.05, 5.92, 6.75, 7.62, 8.0 m/s at 0.5, 1.0, 1.5, 2.0, 2.5, 2.8 km | confirmed (±0.15 m/s) |
| 13 | Second bold curve 5 → 3.4 → 1.7 m/s, "probably the lower bound" (§3.4) | same digitisation: 1.80, 3.47, 4.71 m/s at 0.5, 1.0, 2.0 km, 5.0 from 2.3 km. The «ρ'min» label belongs to a different line | values confirmed; interpretation withdrawn, meaning open |
| 14 | Ω_ЛВ max 0.05–0.25 °/s (§3.4) | The "0,2" label box is centred on the second grid line below the ρ axis, so 0.1 °/s per cell. Readings: 0.35 (ρ ≤ 0.38 km), 0.30 (0.5), 0.23 (0.75), 0.17 (1.0), 0.12 (1.5), 0.10 (2.0), 0.09 (2.5–3.5), 0.08 (5 km). SOYCOM's Kurs criterion, \|Ω\| < 0.3 °/s at ρ < 400 m, fits | corrected (≈1.45× higher) |
| 15 | ρ'min ≈ −1.5 m/s [C, ambiguous] (§3.4) | the bold line lies 3.0 cells below the axis from ρ = 0 to 2.76 km, and the 20- and 25-min isochrones end on it | corrected: −3 m/s |
| 16 | Isochrones cross ρ' = 0 at 1.0, 2.1 and 3.2 km (summary, §3.4) | digitised crossings 1.00, 2.12, 3.40 km | corrected: 3.4 km for 25 min |
| 17 | ССВП contact limits [A SOYCOM, KOS] (§3.6) | KOS's ССВП pages credit SoyCOM for their figures; no other primary found (the NTRS ISS-mechanism paper has no Soyuz limits). Values re-read on SOYCOM pp. 60 and 144 | corrected tag: [B], values unchanged |
| 18 | T-13 launch 06:39:52, docking 08:50 UTC, 50.17 h (§3.2) | ru.wiki «Союз Т-13»; GCAT (separation 06:48:40, docking 08:50) | confirmed |
| 19 | "Station seen on the 35th orbit" (§3.2, from KON) | S15804 element sets: revolution field 5 at 6 June 13:51, 31 at 8 June 05:14. My node count from separation gives 33 ascending nodes before docking, the 33rd at 08:16:10 | corrected: sighting on the 33rd orbit, docking on the 34th (K17) |
| 20 | 8 June sunrise 08:09:10 at 22.1°S 43.9°W; shadow 09:06:00; 08:50 over 35.8°N 109.8°E; 14:36 over the eastern USA (§4, §8.3, §11.4) | re-run: 08:09:05 at 22.3°S 44.1°W; penumbra 09:05:43; 35.75°N 109.79°E; 37.9°N 85.9°W | confirmed |
| 21 | Docking pass 08:30:30–08:49:30 (el ≥ 5°); contact "at the end of" it (summary, §4.1) | re-run: 08:30:29–08:49:29. Улан-Удэ stays above 0° until 08:50:59 | confirmed; annotated: contact ≈30 s after the 5° loss of signal |
| 22 | 8 June pass table: 12 passes, ≈176 min, silent ≈15:00–22:14 (§8.4) | re-run with all 20 sites of §8.2: 12 passes, 177.5 min, every start and end within ±0.5 min. The table itself sums to 176.2 min | confirmed |
| 23 | β and day/night per date (§11.1, §5.3) | re-run: 1982-05-13 −3.62°; 1984-07-25 +47.38°; 1985-06-08 −28.43°; 06-10 −28.35°; 06-14 −21.99°; 06-18 −9.46°; 06-23 +9.63°; 1985-09-25 −19.33°; 1986-05-28 −30.13°. 1983-06-28: day 54.8, night 36.1 min | confirmed |
| 24 | 1983-06-28 β −12.5°, listed against the 06-27 20:47 set (§11.1) | −12.5° holds only at 12:00 on 28 June, with the next set; −10.7° at 00:00, −12.3° at the T-9 docking (10:46) | corrected: time base added |
| 25 | Element table, raw lines, periods and mean heights (§11.1, §11.2) | parsed the same S13138 file independently: epochs, elements and periods (1440/n) match; heights within 0.5 km (μ convention) | confirmed |
| 26 | Decay trends −234, −281, −67, −45…−60, −132, −76 m/day; ndot ≈290 m/day (§5.7) | own regression on mean heights: −238, −281, −68, −41…−59, −140, −74; ndot-implied 286 m/day | confirmed |
| 27 | Archive manoeuvres: 1983 +10 km; 1984 +14.5 and +13.3 km; Sept 1985 +0.8 km (§5.7) | +10.1 (06-23 04:27–12:01), +14.5, +13.3 (in the gap), +0.7 km | confirmed |
| 28 | Aug 1986: MHH 475 km and KON "до 500 км", tagged [A] together (§5.7) | archive: 331.8 → 358.6 → 465.3 → 472.1 → 474.4 km mean from 17 to 23 Aug, e ≈ 0.00001 | corrected: 474.4 km; KON is wrong (K20) |
| 29 | 2 Aug 1985 light and Evpatoria passes; 23 June sunrise 02:47:00 (§9.2, §11.4) | re-run: sunrise 07:16:14; shadows 08:12:38–08:47:53, 09:44:19–10:19:33, 11:15:59–11:51:12; Evpatoria 07:40:19–07:45:19, 09:13:59–09:21:39, 10:49:49–10:56:59, 12:25:49–12:32:49; 09:12:30 over 32.7°N 13.7°E; 23 June sunrise 02:46:58 with docking at 49.9°N 32.5°E | confirmed |
| 30 | Salyut-7 19 824 kg [A] (summary, §5.1) | GCAT, MHH and ru.wiki quote it, but dossier 01 (Spaceflight 1987 on Glushko's tables) shows it is the Salyut-6 figure; ≈19 920 kg is implied for Salyut-7 | disputed: [B]; use 19.9 ± 0.1 t |
| 31 | Complex masses ≈33.6 t and 43–47 t (sum 46.7) (§5.1) | GCAT: Progress-24 7 250 kg (flagged uncertain), Kosmos-1686 19 000 kg, Soyuz T-14 6 850 kg; sums 33.7 and 45.7 t | corrected: 45.7 t |
| 32 | Array panels 2.75 × 6.3 m, "≈52 m² measured" (§6.1, K8) | dossier 01's own fact-check measured the 1985 top view: 2.95 × 6.55 m from R 1.7, so 3 × 2.95 × 6.55 ≈ 58 m² outline | corrected |
| 33 | Bus voltage "not found", model 27–28.5 V (§6.1, §6.4) | ru.wiki «Союз Т-13» (citing tainy.info): the failed sensor cut the arrays off "при достижении номинального напряжения 34 вольта"; SOYCOM p. 55: Soyuz TM network 23–34 V | gap filled: 23–34 V window, 34 V charge cut-off |
| 34 | "18 НИП ground stations" (summary) | the §8.2 table lists 19 НИП plus the ЦКП | corrected |
| 35 | Call signs T-5 to T-15 [B SF] (§8.5) | ru.wiki mission infoboxes give the same eleven call signs | confirmed: [A] |
| 36 | Orlan-Д/ДМ 400 hPa, 73.5/88 kg, 5/6 h (§9.1) | ru.wiki (Zvezda data: 0.4 +0.01/−0.05 kgf/cm²) and en.wiki give the same masses and autonomy | confirmed; pressure refined to 0.40 kgf/cm² = 392 hPa |
| 37 | Orlan reduced-pressure mode ≈0.27 kgf/cm² [D] (§9.1) | a targeted search found only the 0.4 kgf/cm² main mode | unverifiable; stays [D] |
| 38 | Delivery of the Orlan-ДМ: Progress-24 or Kosmos-1669 (K16) | McDowell's Orlan table says "Kosmos-1669?" but dates the row "1985 Jun 21?", the Progress-24 launch date; ru.wiki «Салют-7» names Kosmos-1669 | disputed: still open, leans Kosmos-1669 |
| 39 | Manual approach from 4.4 km (SAV) vs 7 km (E50) (K3) | LOZ (habr 2022): ballistics delivered T-13 "на 5 км" | disputed (unchanged); 4.4 km for manual control |
| 40 | T-13 refit: rangefinder at the window, night-vision devices [A] (§2.1) | KZC (Roscosmos text): "прибор ночного видения и лазерный дальномер" on the window | confirmed |
| 41 | Station dynamics arithmetic (§5.2, §5.4, §5.6) | Recomputed: 0.17 / 0.34 / 0.66 °/s² for the bare station; 0.15 and 0.018 °/s² for the complex; 0.1–0.5 kg to spin it up to 0.3 °/s; gravity-gradient torque 1.5 n² ΔI = 0.35 N·m; aerodynamic torque 0.01–0.04 N·m; 1 km ≈ 0.57 m/s. Complex with Progress: my build-up gives 2.0 × 10⁶ kg·m² against the dossier's 2.5 × 10⁶ | confirmed (within [D]) |
| 42 | T-13 example state (§4.1) | recomputed: ρ 7.17 km, ρ' −12.81 m/s, 2.68 m/s across the line of sight (0.021 °/s), straight-line miss 1.47 km | confirmed |
| 43 | Globus: a 0.01 min period error → 4–5 km along track per orbit (§10.1) | 0.01/91.7 × 40 000 km = 4.4 km | confirmed |

**Internal consistency** (step 3 of the check):
- Arithmetic that holds:
  - the §8.4 durations sum to 176.2 min;
  - every period in §11.1 equals 1440/n;
  - every epoch in §11.2 converts to the §11.1 date and time;
  - ДМВ/МСК/UTC conversions in §4.2 agree (11:50 ДМВ = 12:50 МСК = 08:50 UTC);
  - the 1985 summer-time dates are right;
  - the §4.1 example state reproduces its stated range, rate and miss;
  - 4.4 km to contact took 36 min (08:14 → 08:50).
- Fixed:
  - the summary's 18 НИП (19 + ЦКП in the table);
  - array axis x 5.3 (dossier 01 now 5.4);
  - panel 2.75 × 6.3 (dossier 01 now 2.95 × 6.55);
  - CoM inferred from a disputed cant;
  - the Kosmos-1686 complex sum.
- Flagged, not changed: OFF's РО length of 9.1 m against its own sections (7.4 m), per dossier 01.

**Coverage against the brief** (items 1–10):
- Item 1, Soyuz dynamics: CoM and inertia were rebuilt from module masses; thruster directions settled except the aft cant.
- Item 2, rendezvous: the БПС fallback was added; the Fig. 8-9 criteria were corrected.
- Item 3, T-13 scenario: added the phasing orbit (298 × 334 km), the orbit count and the low-elevation contact.
- Item 4, station dynamics: the Aug 1986 boost profile was added.
- Item 5, power: added the 34 V cut-off, the Soyuz 23–34 V bus and the TM battery capacities for scale.
- Items 6 and 9, atmosphere and instruments: unchanged; spot-checked arithmetic only.
- Item 7, communications: station count fixed; passes confirmed; call signs raised to [A].
- Item 8, Orlan: pressure refined; suit numbers added.
- Item 10, orbit: every [C] value was reproduced with independent code.

Remaining gaps are listed in §15 (items 2, 4–7, 12 and 15 above all).
