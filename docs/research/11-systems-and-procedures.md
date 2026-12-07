# 11 — Systems and procedures for a functional simulation: Soyuz T, rendezvous and docking, Salyut-7 systems, the 1985 rescue

Topic key `systems`. Compiled 2026-12-07. Units: metres, degrees, kg, s, N; pressures also in mm Hg where the instruments and sources use it (1 mm Hg = 133.32 Pa). Confidence tags: [A] two or more independent sources agree, [B] one credible source, [C] measured or computed by me (object and method named), [D] my estimate or inference. Times are UTC unless marked ДМВ (декретное московское время, UTC+3, the time base of Savinykh's diary) or МСК (Moscow civil time: UTC+4 in summer 1985, UTC+3 in winter). Source keys are explained in §13. Lab scripts are listed at the end.

## Ten-line summary

1. **Soyuz T as a vehicle.** 6 850 kg at launch [A], ≈6 600 kg at the T-13 final approach [D]; КТДУ-426 main engine 3.09 kN, Isp 292 s [A]; 14 ДПО-Б of ≈135 N and 12 ДПО-М of ≈26 N [A]. Derived accelerations: closing 0.077 m/s², backing and lateral 0.041 m/s², main engine 0.47 m/s², pitch/yaw 0.17 °/s² per ДПО-М [D]. The РУО commands rate: 0.8 °/s at the soft stop, 2.4 °/s at the hard stop; releasing it holds attitude [B].
2. **Igla rendezvous** needs a live, attitude-controlled target that turns its port to the ship [A]. Soyuz T flew ≈25.5 h one-day profiles [A]. T-13 flew 2 days (50.17 h) to the vicinity, then approached fully by hand with the ЛПР-1 laser rangefinder (145–6000 m, ±10 m, 6.7°) and a pocket calculator [A].
3. **Manual approach law** (SoyCOM charts, Soyuz TM era). Hold line-of-sight rate ≈ 0 and keep range rate in a corridor: 5–8 m/s beyond 2.8 km, falling to ≈2 m/s at 0.5 km. Station-keeping is at 50–200 m. Isochrones: 15, 20 and 25 min from rest at 1.0, 2.1 and 3.2 km [C from chart / B].
4. **ССВП contact limits.** Vx 0.1–0.35 m/s; Vy,z < 0.1 m/s; roll ±10°; pitch/yaw ±7°; rates ±0.6 °/s; miss ±340 mm [A]. The sequence runs capture → retraction → hooks (3–5 min) → latches (2–3 min). The leak check takes 45–60 min, and the hatches open by hand [B].
5. **T-13 playable scenario, 8 June 1985.** Orbital sunrise 08:09:10 UTC [C]; station seen at ≈10 km, "red, ten times brighter than Jupiter". Manual from 4.4 km (7.8 m/s, 1.5 km miss); hover 200 m above; fly-around. Contact 08:50 UTC, 16 min before shadow and at the end of the 19-min pass over the USSR [A/C].
6. **Salyut-7 station.** 19 824 kg [A]. «Каскад» attitude control: gyros, IR vertical, ion sensors, optical sights [A]. ОДУ: 2 × 2.94 kN engines, 32 × ≈137 N thrusters, 6 tanks, refuelled by Progress [A]. Each array tracks the Sun about its own radial axis [A]. Decay 60–280 m/day depending on the date [C].
7. **Power.** 3 arrays (51–60 m², ≈4–4.5 kW new) plus a NiCd buffer battery of 8 «блок 800». Any block's charge sensor can stop charging [A]. February 1985 brought two faults: the radio burned out and battery 4's charge sensor stuck on "charged" [A]. The 10–24 June revival is step-listed in §6.
8. **Atmosphere.** Nominal 700–960 mm Hg, pO2 160–240, pCO2 ≤ 7–9 mm Hg [B]. On 8 June 1985: ПхО at 693 mm Hg, air +3…+4 °C, frost [A]. +15 °C on 19 June; humidity normal only at the end of July [B].
9. **Communications.** 18 НИП with coordinates [B]. Computed for 8 June 1985: ≈12 passes a day of 5–25 min (≈3 h a day) and ≈7 h of silent orbits [C]; tracking ships added more. Call signs: «Памир» (T-13), «Чегет» (T-14); ЦУП was «Заря» [A/B].
10. **Suits, instruments, orbit.**
    - Orlan-Д/ДМ: 400 hPa O2, power and voice by umbilical, 5–6 h [A].
    - EVA of 2 Aug 1985: timeline with computed light and the Evpatoria zone [C].
    - Globus ИНК-2С: globe axis at 51.8°, period 91.85 ± 5 min, 1 Hz 27 V ratchet drive [B].
    - 6 element sets with β angle and day/night split [C]; computed sunrise times agree with the diaries.

## 1. Conventions and frames

| Item | Definition | Conf. / source |
|---|---|---|
| Station x | from the FRONT docking plane (mating plane of the ПхО docking unit) toward aft; x = 0 at the front docking plane | project, dossier 01 |
| Station azimuth θ | 0° at the dorsal array (plane III), increasing clockwise looking front→aft: II = 90°, I = 180° (nadir side, science opening), IV = 270° | project, dossier 01 |
| Station body axes (dynamics) | +X_st = +x (aft); +Z_st toward θ = 0° (plane III); +Y_st toward θ = 270° (plane IV); right-handed. Arrays II and IV lie on the Y_st axis | [D]. The Soviet axis labels of Salyut-7 are unpublished. The diary's "ось «у» перпендикулярно орбите… закрутили вокруг оси «у»" (18 June 1985) gives more power only if Y is the II–IV array axis (§5.3), so this choice is consistent |
| Soyuz x | 0 at its own docking plane (ССВП ring mating plane), +X toward the engine | dossier 02, SOYCOM |
| Soyuz azimuth φ | 0° at stabilisation plane I: the side of the Igla dish mast, opposite the ВСК periscope on plane III. Clockwise looking from the docking end toward the engine: I 0°, IV 90°, III 180°, II 270°. +Y → plane I, +Z → plane IV; wings on II (crew's right) and IV (crew's left) | [B] dossier 02 |
| Ship at the front port | its +x is opposite to the station x: θ = θ0 − φ, where θ0 is the station azimuth of Soyuz plane I. Not established; §6.3 argues θ0 = 0° | [D] |
| LVLH (relative motion) | origin at the station CoM; x_L along orbital velocity (V-bar); z_L radially outward (away from Earth); y_L = z_L × x_L = orbit normal (H) | project choice |
| Relative quantities | ρ range; ρ' = dρ/dt (negative = closing); Ω_ЛВ inertial angular rate of the line of sight (ЛВ) | SOYCOM |
| Time | UTC. ДМВ = UTC+3. МСК in summer 1985 (31 Mar–29 Sep) = UTC+4, otherwise UTC+3 | [A] on the diary's use of ДМВ, checked three ways (§11.4): T-13 launch "09:39:51.932" ДМВ = 06:39:52 UTC; station "seen at 11:00, right after leaving the shadow" vs computed sunrise 08:09 UTC; Progress-24 "TV at 5:48" vs computed sunrise 02:47 UTC. [D] on the 1985 summer-time dates (Soviet rule: last Sundays of March and September) |
| Pressure | 760 mm Hg = 101.3 kPa; 400 hPa = 300 mm Hg = 0.41 kgf/cm² | — |

## 2. Soyuz T flight dynamics (item 1)

### 2.1 Masses and propellant

| Quantity | Value | Conf., source |
|---|---|---|
| Mass at launch (whole spacecraft; shroud and escape tower excluded) | 6 850 kg | [A] dossier 02, SF, AX |
| T-13 changes | third seat removed (the right seat; T-13 flew two men); Igla removed. ЛПР-1 rangefinder, the extra wide-angle sight ВП-1 and duplicate hand controllers mounted at the right-hand window. Propellant, water and consumables filled to maximum; night-vision devices carried | [A] KON, AIF, HB1, HB4 |
| Propellant (N2O4/UDMH, shared by КТДУ and ДПО) | capacity ≈700–900 kg (sources differ, K11); Soyuz TM tables give 440–892 kg | [B] each value; [D] use 880 kg full for T-13 |
| Tanks | two sections, each with 1 oxidizer and 1 fuel tank (БО1/БГ1, БО2/БГ2) and 2 helium spheres (ШБ1–4); squib valves ПК1/ПК2 join the sections | [B] SOYCOM p. 123 (TM) |
| Oxidizer/fuel ratio | 1.85 | [B] SOYCOM |
| Pressurisation | tanks 14–22 kgf/cm²; helium 350 → 30 kgf/cm² | [B] SOYCOM |
| Mass at the start of the manual approach, 8 June | ≈6 550–6 650 kg | [D]. Phasing from a ≈200 × 230 km insertion orbit to 357 km needs ≈100–120 m/s; at Isp 292 s that is ≈240–290 kg |
| Propellant per 1 m/s | ≈2.3 kg on the КТДУ, ≈2.7 kg on the ДПО-Б | [D] m·Δv/(Isp·g0) |
| Manual approach budget | ≈15–25 m/s from 4.4 km, ≈40–70 kg | [D]: braking 7.8 m/s, lateral nulling 3–5 m/s, fly-around 3–6 m/s, berthing and margins |

### 2.2 Engines (КДУ)

| Engine | Count | Thrust | Isp / flow | Notes | Conf. |
|---|---|---|---|---|---|
| КТДУ-426 (СКД, сближающе-корректирующий двигатель) | 1, on the axis at the aft end | 315 kgf = 3 089 N | 292 s; ≈1.07 kg/s | gimbal ±5° (TM); chamber 8.68 atm; single burn ≤ 570 s; unit mass 270 kg, 1.2 × 2.1 m; nozzle covers open in 15–25 s | [A] thrust and Isp (KOS, KBHM); AX gives 400 kgf (K1) |
| ДПО-Б (11Д428А), berthing and attitude | 14 (Nos. 13–26) | 13.3 kgf (TM) / 14 kgf (T) = 130–137 N | 55 g/s → ≈245 s | the 4 aft ones (13–16) form the backup deorbit engine ДПО-Бт | [A] thrust |
| ДПО-М (11Д427), attitude | 12 (Nos. 1–12) | 2.7 kgf (TM) / 2.5 kgf (T) = 25–26 N | 11 g/s → ≈245 s | — | [A] |
| Feed | ДПО-Б and odd ДПО-М from manifold 1; even ДПО-М from manifold 2; valves ЭКО3/ЭКГ3 join them | — | — | — | [B] SOYCOM |

### 2.3 Thruster map

Numbers and planes are from SOYCOM KDU Fig. 1 (= kosmonavtika fig3-2-6). Positions were read by me on that figure, scaled on the 2.72 m ПАО diameter [C]. Soyuz T is assumed identical to TM [D]; Pillet shows the same layout.

| Thrusters | Plane (φ) | x (m) | Force on the ship | Use |
|---|---|---|---|---|
| ДПО-Б 13, 14, 15, 16 | I, II, III, IV | ≈6.9 (aft ring) | −X (toward the docking end). Nozzles canted 20° outward; their lines of action cross the axis near x ≈ 3.9, i.e. near the CoM | closing, ДПО-Бт deorbit |
| ДПО-Б 17, 18 | IV, II | ≈4.4–4.9 (forward ring, ПАО adapter) | +X | backing off, braking the closing rate |
| ДПО-Б 19, 20 | I | forward ring | −Y | lateral |
| ДПО-Б 23, 24 | III | forward ring | +Y | lateral |
| ДПО-Б 21, 22 | II | forward ring | +Z | lateral. Radial by my reading; dossier 02 calls them tangential (K2) |
| ДПО-Б 25, 26 | IV | forward ring | −Z | lateral, same remark |
| ДПО-М 1–2, 3–4, 5–6, 7–8 | I, II, III, IV | ≈6.9 | radial exhaust; inward force ±Y/±Z about 2.9 m behind the CoM | pitch, yaw |
| ДПО-М 9, 11 and 10, 12 | II and IV | forward ring | tangential | roll [D] |

### 2.4 Mass properties and control authority [D]

| Quantity | Value | Basis |
|---|---|---|
| CoM | x ≈ 3.9–4.2 m | [D]: СА plus the propellant-filled ПАО dominate. The canted aft ДПО-Б lines of action cross the axis near x ≈ 3.9 [C], and designers aim them at the CoM |
| I_xx | 4–5 × 10³ kg·m² | [D] |
| I_yy ≈ I_zz | 2.5–3 × 10⁴ kg·m² | [D] 6.6 t spread over 7 m |
| Closing (−X), 4 aft ДПО-Б | 4 × 135 × cos 20° = 507 N → 0.077 m/s² | from [A] thrust |
| Backing (+X), ДПО-Б 17 + 18 | 270 N → 0.041 m/s² | |
| Lateral ±Y, ±Z, pair | 270 N → 0.041 m/s² | |
| КТДУ | 3 089 N → 0.47 m/s² | |
| Pitch or yaw, one ДПО-М | 26 N × 2.9 m = 75 N·m → 0.17 °/s² (pair 0.34 °/s²) | |
| Roll, one ДПО-М at r ≈ 1.1 m | 29 N·m → 0.37 °/s² | |
| Time to reach 0.8 °/s (soft stop) | ≈2.5–5 s | |
| Minimum impulse | ≈0.05–0.1 s per firing | [D] not published |

Simulation note: integrate translation and rotation at a fixed step. The project clock's 1/120 s is ample here. The ДПО-Б lateral thrusters sit ≈0.5 m aft of the CoM, so each lateral burn leaves a small pitch/yaw torque that the attitude loop (БЦВК or БУПО) cancels with ДПО-М pulses. That coupling is what makes manual translation feel real [D].

### 2.5 Control modes (СУД; «Аргон-16» digital circuit ДК, analogue circuit АК)

| Mode | What it does | Numbers | Conf. |
|---|---|---|---|
| ОСК | builds and holds orbital attitude (IR vertical ИКВ + gyros) | ≤ 15 min to build, accuracy 1.5°, < 1 kg propellant | [B] SOYCOM |
| ИСКТ | inertial hold of the attitude current at the command «Текущее положение» | drift ≤ 1.1 °/h | [B] |
| Programmed turn | quaternion slew | 3.5 °/s in the approach and before separation; 0.3 °/s if the angle < 36°; otherwise done in ≤ 120 s | [B] |
| ОСК turn about Y by 180° / orbital pitch rate | — | ω'z = 0.75 °/s; orbital ω''z = 0.067 °/s | [B] SOYCOM Fig. 6 (p. 108) |
| «Закрутка» | one-axis sun pointing (+Y at the Sun), then spin about Y, then СУД off | ω_закр = 2.2 °/s | [B] Fig. 6 |
| РОДК (manual, ДК) | РУО deflection → commanded rate via БЦВК; ВСК-4 for reference | chart (below) | [B] |
| РО АК (manual, АК) | РУО → БУПО → thrusters; РУО back at neutral = 3-axis hold | same chart (Fig. 9) | [B] |
| РУД (manual berthing) | command «РУД» on КСП-Л; РУО and РУД both live; translation along X, Y, Z while the РУД is deflected | on/off per axis [D] | [B] |
| АК limits | the analogue circuit supports manual approach from ≤ 5 km, berthing, docking and the deorbit burn | — | [B] SOYCOM p. 109 |
| Special program | 7 June 1985: test load of "специальная программа сближения со станцией «Салют-7»" into the computer, plus a check of the attitude thrusters | — | [B] SAV |

**РУО law** [B, read from SOYCOM Fig. 5, p. 108]: dead zone ≈15 % of the soft-stop travel [C]. Rate then rises linearly to 0.8 °/s at the soft stop (МУ). It rises steeply to 2.4 °/s at the hard stop (ЖУ), reached at ≈1.45 × the МУ travel [C], and stays flat beyond. The law is symmetric and applies on each axis. The same chart applies in АК.

**T-13 controls** [A HB1, KON]. For the far approach the commander used the duplicate handles at the right-hand window, beside the ЛПР-1 and the ВП-1 sight. At about 50 m he moved back, switched to the standard handles and used the ВСК-4 periscope for docking. The ship therefore approached "по-крабьи, боком": its right side (plane II, φ = 270° [D, from dossier 02]) faced the station, so it translated sideways and turned nose-on before berthing.

## 3. Rendezvous and docking (item 2)

### 3.1 Igla (НИИ ТП, chief designer А. С. Мнацаканян)

| Item | Data | Conf. |
|---|---|---|
| Principle | radio system with active and passive sets. The ship measures range, range rate and line-of-sight angles to the target transponder | [A] EW, MHH |
| Target cooperation | target antennas must be aligned: the station turns its docking port toward the approaching ship. MHH: Kurs "could lock on even if its antennas were not aligned with those on the target station". Progress-24 diary: "4:29:15 станция начала разворот на «Прогресс»" | [A] MHH, SAV |
| Antennas | diagram (Commons): passive station has transmit antennas A on booms, receive antennas B on booms, and a transmit dish C on a lattice mast at the front. Active ship has a transmit/receive dish D on its mast, receive antennas B fore and aft, and a transmit antenna E | [B] image R1 |
| Acquisition | ≈20–25 km ("как только расстояние… достигнет 20–25 км, они установили бы прямое сообщение") | [B] HB2 |
| Final phase | from 400 m, parallel guidance with berthing on the docking axis | [B] SOYCOM (Kurs era, same logic) |
| Known failures | Soyuz-15 (1974) and Soyuz-23 (1976) failed to dock. T-6 (June 1982): computer failure at ≈900 m, Dzhanibekov docked by hand. T-8 (1983): antenna did not deploy, manual attempt nearly collided | [A] EW, HB2, KON |
| T-13 | Igla removed: the dead station could not answer | [A] |

### 3.2 Profiles and timelines

| Flight | Launch → docking | Notes | Conf. |
|---|---|---|---|
| Soyuz T-5, T-6, T-7, T-9, T-10, T-11, T-12, T-14 | 25.63, 25.28, 25.34, 25.56, 26.6, 25.37, 25.59, 25.6 h | one-day profile, automatic Igla with manual backup | [A] SF |
| Soyuz T-13 | 06-06 06:39:52 → 06-08 08:50 UTC = 50.17 h | two-day profile. "Several trajectory corrections" by ground ballistics (TASS); then a manual approach. Station seen on the 35th orbit of the flight | [A] SAV, SF, KON |
| Progress-24 (aft port), 23 June 1985 | rendezvous mode 01:22:30; range measurements 01:28; station turns 01:29:15; closing 30 m/s at 01:30:10. Ground telemetry from 3 km; TV picture 02:48 at orbital sunrise (computed 02:47:00); berthing from 400 m. Smooth contact, retraction, hooks closed at 02:54 UTC | ДМВ − 3 h. Station held «гравитационная стабилизация» for the approach (20 June planning) | [B] SAV; [C] sunrise |

### 3.3 Automatic final approach numbers (Kurs era, TM; for comparison and an "automatic" mode)

| Item | Value | Conf. |
|---|---|---|
| Automatic approach start | ρ < 900 km | [B] SOYCOM |
| Braking burns | ΔV_скд3 at ρ = 3–5 km, then ΔV_скд4 aimed at a point 300 m out on the docking axis; burns of 5–8 m/s | [B] |
| Transition to proximity | ρ < 400 m, ρ' < 2 m/s, Ω_ЛВ < 0.3 °/s | [B] |
| Fly-around | from 400 m at 2–2.5 m/s, to 150 m with ρ' = 0 | [B] |
| Station-keeping | 100–200 m (automatic); 50–150 m (manual) | [B] |
| Berthing | ≈0.25 m/s, slowing to contact at 0.1–0.35 m/s | [B] |
| Lighting | approach planned with the target lit by the Sun, which is at 30–60° and behind or below the ship | [B] |

### 3.4 Manual approach (steering law and procedure)

**ЛПР-1 «Каралон» (1Д13)**, a military laser rangefinder ("лазерный прибор разведки") [A HB1, KON, RW]:

| Parameter | Value | Conf. |
|---|---|---|
| Range through a window | 145–6000 m (military spec 145 m–20 km; 5 km on a tank-size target) | [A] SOYCOM, RW |
| Error | ±10 m (SoyCOM); RMS ±3.5 m (RW) | [B] each |
| Sight field / magnification | 6.7°, ×7 | [A] SOYCOM, RW |
| Measurement cycle | hold «ИЗМЕРЕНИЕ-1»; after ≈5 s a green "ready" light shows in the left ocular; release; red digits show range in metres for 4 ± 1 s; all zeros = miss. Admissible: 5 doubtful in 20 | [B] SOYCOM |
| Battery | 300 measurements; 5 h continuous | [B] |
| Mass | 2.5 kg with its power source | [B] RW |
| Indicators in the left ocular | range digits; "target closer than minimum range"; no-echo (zeros); ready (green); battery low (red); multiple targets | [B] SOYCOM Fig. 4 |

Range rate came from two measurements at a fixed interval. On Soyuz TM the БВК-1 calculator was cabled to the ЛПР-1. On T-13 Savinykh used a stopwatch and an «Электроника Б3-36» pocket calculator strapped to his suit leg with Velcro, and compared against a printed graph [A SAV, KON].

**Steering law** (SOYCOM Figs 8-8 and 8-9, transfer to manual on the lit side at ρ < 5 km, ДПО only; curve values read by me [C]):

| ρ | ρ' allowed (closing), m/s | Ω_ЛВ max, °/s |
|---|---|---|
| ≥ 2.8 km | 5–8 | ≈0.05–0.065 |
| 2.0 km | 4.6–6.6 | ≈0.07 |
| 1.5 km | 4.0–5.9 | ≈0.08 |
| 1.0 km | 3.4–5.0 | 0.10–0.13 |
| 0.5 km | ≈1.7–2.5 | ≈0.2–0.25 |
| 0 | 0 (both bounds meet at the origin) | — |

Isochrones (time to station-keeping): starting at rest at 1.0, 2.1 and 3.2 km takes 15, 20 and 25 min. A higher initial closing rate shortens the time along each line [C, Fig. 8-9]. Fig. 8-8 marks 6 events: ДПО burns to null Ω_ЛВ; transfer to manual; visual measurements available; ЛПР-1 measurements available; last СКД burn; miss.

**Procedure** (SOYCOM for TM, adapted to T-13 [A where both agree]):

| Step | Who | Action | Duration |
|---|---|---|---|
| 1 | ground / БЦВК | bring the ship to the transfer criteria: ρ ≤ 5–7 km, ρ' and Ω_ЛВ inside the corridor | remote phase |
| 2 | FE (TM: in the БО at the window; T-13: CDR at the right window) | ЛПР-1 range every 30 s (T-13) | 5 s warm-up + ~5 s readout per shot |
| 3 | FE | ρ' from two ranges; compare with the graph; call range, rate and fuel | continuous |
| 4 | CDR | РУО: keep the station still in the sight (Ω_ЛВ → 0) with lateral ДПО-Б. РУД: keep ρ' in the corridor (±X burns) | continuous, 15–25 min |
| 5 | CDR | station-keeping at 50–150 m (TM) or 200 m (T-13) | as long as needed |
| 6 | crew | (TM) FE returns to the СА; CDR flies around to the target port with РУО + РУД, using the ВСК-4 «Причал» view | 5–15 min |
| 7 | CDR | berthing: align the target cross, close at ≈0.2–0.3 m/s, slow to 0.1–0.2 at contact | 3–10 min from 50 m |

Phase correction (TM, ΔV_пр = 10 m/s). At the computed pass under the station the ship pitches 90° (−X along the orbital radius). The CDR puts the ВСК-4 cross on the station and the FE enters a flag into the БЦВК. The computer reads the pitch angle and corrects only the phase (along-track) error: ΔX = Y·tg Δα − X [B SOYCOM].

### 3.5 Targets, sights and lights

| Item | Data | Conf. |
|---|---|---|
| ВСК-4 periscope (Soyuz) | on plane III, axis 6° off −Y; central field 15°; eight peripheral tubes 14° × 30°. Positions «Ориент» 0° (looks along −Y) and «Причал» 84° (looks forward along −X) | [B] dossier 10 (TM) |
| ВП-1 (T-13 only) | extra wide-angle sight, a large black tube at the right-hand window | [A] KON, HB1 |
| Station front-port target | white plate with a red cross near the front of the ПхО | [C] dossier 01 |
| Station aft-port target | «мишень» on the агрегатный отсек | [B] dossier 01, OFF |
| Alignment cue | "Кресты совмещены. Рассогласование корабля и станции в допуске" (Dzhanibekov, 8 June 1985): the ВСК reticle cross and the target cross superposed | [B] SAV |
| Station rendezvous aids | outside the АО: antennas, light beacons («световые индексы»), targets, TV camera | [B] OFF |
| Ship lights | floodlight «ФАРА» (КСП command), used for undocking or approach in shadow | [B] SOYCOM, dossier 10 |

### 3.6 ССВП docking mechanism

**Contact limits** [A SOYCOM, KOS]:

| Parameter | Limit |
|---|---|
| Longitudinal closing speed Vx | 0.1–0.35 m/s |
| Lateral speeds Vy, Vz | < 0.1 m/s each |
| Roll misalignment | ±10° |
| Pitch and yaw misalignment | ±7° |
| Relative angular rates | ±0.6 °/s |
| Centre miss (eccentricity) | ±340 mm |

**Mechanism data** [B SOYCOM]: retraction drive (ПСМ) force ≤ 1 500 kgf. Rod extension 6–9.5 min; head-latch extension/retraction 2–3 min; hook (МГС) opening/closing 3–5 min. The time spread comes from bus-voltage variation. Each ring has 8 hook locks, each an active and a passive hook. Ring latching force 20 t (40 t when both sides' hooks close). Four spring pushers give 300 kgf in total and 0.12–0.15 m/s separation. Transfer hatch Ø 800 mm; system mass 200 kg; active unit АСА 5 dockings, passive ПСА 20.

**Sensors and indications** [B SOYCOM]:

| Sensor | Count | Fires when | Indication (ВКУ / ТСЭ) |
|---|---|---|---|
| ДК1 contact | 4, under the four sectors of the rod head | head touches the cone | «КАСАНИЕ» |
| ДЗГ head capture | 2 | head enters the cone receiver, latches engage: first mechanical link | capture |
| ДК2 butt contact | — | head reaches the cone bottom: «СЦЕПКА». If the limits were not met, a miss | «СЦЕПКА» or «ПРОМАХ» |
| ДКР undocking monitor | 2 | ring gap 40 mm during retraction | (undocking: first link broken) |
| ДЗС interface closed | 4 | ring gap 3.5 mm | «стык закрыт» |
| ДОГ interface sealed | 4 | ring gap 1 mm, during hook closure | interface sealed |
| ready | — | ССВП armed | «ССВП ГТ» |

**Automatic sequence after contact** (durations [B] where given, else [D]):

| Step | Event | Duration |
|---|---|---|
| 0 | Rod extended before the approach (command «ШТАНГА СМ ВЫДВ») | 6–9.5 min |
| 1 | Contact; dampers absorb the energy; head latches pass the cone stops → capture (first link) | < 1 s, plus damping ≈10–30 s [D] |
| 2 | Retraction with alignment in 3 axes until ДЗС (3.5 mm) | ≈3–6 min [D]; not published |
| 3 | Hooks close (second, rigid link); ДОГ = sealed | 3–5 min |
| 4 | Head latches retract (break the first link) | 2–3 min |
| 5 | Rod to final position; ship СУД switches off automatically | ≈1–3 min [D] |
| 6 | Station hooks also closed for stiffness | 3–5 min |

If the automatic sequence fails, the crew completes it with ПК СА commands. Those are on the КСП rows: ШТАНГА СМ ВЫДВ, ШТАНГА СМ ВТЯН, ЗАЩЕЛКИ ВЫДВ, ЗАЩЕЛКИ ВТЯН, КРЮКИ ЗАКР, КРЮКИ ОТКР, ССВП, РЕЗЕРВ ССВП, ПОДГОТ РЕЗЕРВ РАССТЫК; the matrix is in dossier 10 §5 [B].

**Miss behaviour for the sim** [D]:
- Outside the limits the head strikes the cone off-centre or too slowly. With Vx < 0.1 m/s the latches do not snap past the stops: no capture, a soft rebound.
- With Vx > 0.35 m/s or lateral > 0.1 m/s the head rides out of the cone: «ПРОМАХ», rebound at ≈50–70 % of the impact speed.
- Recovery: back off to 10–30 m with +X ДПО-Б, re-align and re-approach. The rod stays extended, so there is no re-arm delay.

### 3.7 Leak check and hatch opening (СКГС)

**Composition** [B SOYCOM]:
- Valves on the БО СКГС panel:
  - ККС: check valve for the minor volume МП, the 2.5 L space between the two seals.
  - ККТ: check valve for the greater volume БП, the 250 L tunnel between the hatches.
  - КВД БО-СУ: equalisation valve between the БО and the docking unit.
  - КСД СУ: dump valve of the docking unit, with a plug.
- КВД СУ-ОБ is on the station side.
- Gauges: МВ vacuum-pressure gauge, 1–960 mm Hg, error < 2. КЭИ indicator (МДДА sensor), 1–1000 mm Hg; its error is printed as "< 95" (probably a typo).
- A manual pressure-equalisation plug («заглушка ручного выравнивания давления») sits on the hatch. Savinykh's «пробка», unscrewed 1–2 turns, is this kind of plug [D].
- Feeding the БП takes < 1 min from the БО and < 30 min from the station side.

| Step | Valves | Duration |
|---|---|---|
| 1 Pressurise МП from the БО | ККС + КВД БО-СУ open | < 1 min |
| 2 Watch the МП pressure trend on the МВ | ККС open; ККТ, КВД closed | part of the 45–60 min check |
| 3 Pressurise the БП (tunnel) from the БО | ККТ + КВД БО-СУ open | < 1 min |
| 4 Watch the БП trend | ККТ open; ККС, КВД closed | rest of 45–60 min |
| 5 Equalise ship and station | ККТ, КВД БО-СУ, КВД СУ-ОБ open; watch МВ and КЭИ | a few minutes |
| 6 Open the hatches by hand (handle with stop lever: working or emergency). Fit the plug on КСД СУ before transferring | — | ≈5 min [D] |
| 7 Ship conservation | within 1–2 orbits (≤ 3 h) after the hatch opening: air hoses, fans, purification units off, combined power «ОБЪЕДИН ПИТАНИЕ» from the station | ≈1 h [D] |

### 3.8 Undocking (TM procedure)

| Step | Duration |
|---|---|
| Close the transfer hatches; dump the tunnel with КСД СУ; leak-check the hatches with ККТ and МВ | ≈30 min |
| Station hooks opened first; ship: ССВП power on, РУО and ВСК-4 ready, floodlight in shadow | — |
| «РАССТЫКОВКА» command at Т.РАССТЫК. Hooks open; the pushers separate the craft | actual separation 3–4 min after the command; 0.12–0.15 m/s |
| Back-off burn (TM program) | +X burn of 15 s, 180 s after separation [B] |

## 4. Scenario: Soyuz T-13 approach and docking, 8 June 1985 (item 3)

### 4.1 Initial state for the playable scenario

| Item | Value | Conf. |
|---|---|---|
| Start | T0 = 08:10:00 UTC (11:10 ДМВ), one minute after orbital sunrise 08:09:10 UTC; station over 22°S 44°W, the South Atlantic | [C] SGP4 from the 85159.28 set; Sun to 0.01° |
| Shadow entry | 09:06:00 UTC (umbra) | [C] |
| Docking pass over the USSR (el ≥ 5°) | 08:30:30 (НИП-19 Дунаевцы) to 08:49:30 (НИП-13 Улан-Удэ), 19 min | [C] |
| Station orbit | 357 × 359 km (mean elements), geodetic height 357–375 km; i 51.64°; P 91.70 min; β −28.4° | [C] |
| Station attitude | uncontrolled. "Станция ориентирована на нас боком" (side-on). Rotation slow: "практически застабилизировалась". Two array panels not parallel, ≈80° apart | [A] on slow, K4 on the axis. Use 0.05–0.15 °/s about a random axis with the long axis near ⟂ to the line of sight [D] |
| Sighting | ≈10 km, "красная-красная, в десяток раз ярче, чем Юпитер", turning white as the Sun rose | [A] SAV, KON, HB3 |
| First call | ρ = 7.2 km, ρ' = −12.8 m/s, station drifting sideways | [B] SAV |
| Ship | ≈6.6 t [D]; propellant ≈600–700 kg left [D]; suits on, СА–БО hatch closed since 07:30 ДМВ | [B] SAV |
| Consistent example state (LVLH, Soyuz relative to station) | r = (−6.70, +0.90, −2.40) km; v = (+12.28, +1.07, +4.40) m/s. Gives ρ = 7.17 km, ρ' = −12.8 m/s, 2.7 m/s across the line of sight. On a straight line that would miss by ≈1.5 km, as reported at 4.4 km | [D] constructed to match the calls; the real geometry is unpublished |

### 4.2 Timeline 8 June 1985

| Time ДМВ (UTC) | Range / rate | Event | Conf. |
|---|---|---|---|
| 02:40 (23:40 on 7 June) | — | crew starts preparing equipment for the rendezvous | [B] SAV |
| 07:30 (04:30) | — | Sokol suits on; СА–БО hatch closed. Calculator fixed to the right leg with Velcro | [B] SAV |
| ≈11:09 (08:09) | ≈10 km | station seen right after orbital sunrise (diary: "в 11 часов") | [A] SAV + [C] |
| ≈11:10 (08:10) | 7.2 km, 12.8 m/s | "она отходит в сторону" | [B] SAV |
| ≈11:14 (08:14) [D] | 4.4 km, 7.8 m/s | "расхождение 1,5 км… надо переходить в ручной режим". Ground agrees; the computer's approach program is switched off and the ship goes manual (K3: other accounts give 2.5 or 3 km) | [B] SAV |
| from then | every 30 s | CDR: ЛПР-1 ranges and continuous nulling of lateral rate. FE: stopwatch, calculator, graph, fuel watch | [A] SAV, KON |
| ≈08:17 [D] | 3.170 km, 4.5 m/s | "сближение идёт устойчиво"; Sun always to the side | [B] SAV |
| ≈08:20 [D] | 2 240 m, 6 m/s | "гаси скорость" (inside the 4.6–6.6 m/s corridor) | [B] SAV |
| ≈08:30 [D] | 200 m, 0 | hover slightly ABOVE the station, station against the Earth. Ground reminds them of the time to shadow | [A] SAV, KON |
| ≈08:30–08:45 [D] | 200 m → 0 | fly-around to the front port at ≤ 1.5 m/s. "Зависаем над ней, разворачиваемся…"; glare from the Sun ("по солнышку у нас не все хорошо"); "Кресты совмещены… гашу скорость… ждем касания" | [B] SAV |
| 11:50 ДМВ = 12:50 МСК (08:50) | contact | "Есть касание. Есть мехзахват". Station over 35.8°N 109.8°E [C]; 16 min before shadow | [A] SAV/TASS |
| after | — | ground: "После стягивания проверьте давление". Leak check; then hatch work (§4.4) | [B] |

### 4.3 Success, failure and scoring

| Condition | Rule | Basis |
|---|---|---|
| Capture | contact within the ССВП limits (§3.6) | [B] |
| Light | dock before 09:06 UTC shadow, or keep station-keeping through the night (T-13 had night-vision devices; the front target is unlit on a dead station) | [C], [A] |
| Comms | the ground hears the crew from 08:30:30 to 08:49:30 UTC on land stations; a later contact is out of ground coverage | [C] |
| Propellant | warn below ≈150 kg left: the ship must keep a deorbit reserve [D] | [D] |
| Abort | the ДПО-Б +X burn breaks the approach; re-approach on the next lit pass (+91.7 min) | [D] |
| Score hints | time from 4.4 km to contact (≈36 min historically), propellant used, peak Ω_ЛВ, contact speed | [D] |

### 4.4 After capture: entering the dead station, 8 June 1985

| Step | Action (diary words) | Duration / values | Conf. |
|---|---|---|---|
| 1 | retraction and hooks; leak check of the joint. The ship's display shows no station pressure, so the ground fears a depressurised station | 45–60 min nominal | [B] SAV, SOYCOM |
| 2 | "Открывайте люк корабля" — БО forward hatch "отодрали"; "люк потный" | — | [B] SAV |
| 3 | "Аккуратно отворачивайте пробку на 1–2 оборота и быстро уходите в бытовой отсек. Приготовьте все к закрытию люка" — listen for hiss | "Немножко шипит… Зашипело. Выравнивается" | [B] |
| 4 | "Закрывайте люк"; watch for 3 min | "Давление без изменений… начинает выравниваться. Очень уж медленно" | [B] |
| 5 | reopen; work the plug wider | 700 mm Hg, Δ 20–25 mm → 714 mm Hg, "идет перетечка" | [B] |
| 6 | open the station's ПхО hatch: lock first, then the lid | "Колотун, братцы!"; first estimate "+5" | [B] |
| 7 | half-close the hatch to the БО; take the porthole covers off; screw the plug back on the opened hatch; try the light: "никакой реакции, хотя бы один светодиодик" | — | [B] |
| 8 | at 17:36 ДМВ (14:36 UTC; no land station, so probably a tracking ship [C/D]) | ПхО +3…+4 °C, 693 mm Hg | [B] |
| 9 | gas analysis through the РО–ПхО equalisation valve with indicator tubes for NH3, CO2, CO and other combustion products. Tubes held in the hands to warm them | one session (≈10 min) | [B] |
| 10 | next orbit: on Ryumin's order, gas masks on; open the hatch to the РО | +91 min | [B] |
| 11 | РО: dark, masks off, no smoke smell; open a porthole shutter (day side); light switch at the main post — nothing; fans silent | — | [B] |
| 12 | "Перейти в корабль, закрыть люки и спать. Никаких команд не выдавать" | day total 16 h | [B] |

## 5. Station dynamics and attitude (item 4)

### 5.1 Mass by configuration

| Configuration (example date) | Mass, t | Conf. |
|---|---|---|
| Salyut-7 alone (launch) | 19.82 | [A] |
| + Soyuz T at the front (8 June 1985) | ≈26.4–26.7 | [D] sum |
| + Soyuz T + Progress (23 June–15 July 1985) | ≈33.6 | [D] Progress ≈7.2 t |
| + 2 × Soyuz T (Sept 1985, T-13 + T-14) | ≈33.3 | [D] |
| + Kosmos-1686 (TKS) + Soyuz T-14 (Oct–Nov 1985) | ≈43–47 | [B] MHH ≈43 t; sum ≈46.7 |
| Station propellant | capacity unknown; ≈2 t [D]. Progress brings up to ≈1 t of propellant and oxygen | [B] BLU for the Progress figure |

### 5.2 Mass properties [D]

| Case | CoM x (m) | I_xx (kg·m²) | I_transverse (kg·m²) |
|---|---|---|---|
| Station alone | ≈7.8 | ≈5 × 10⁴ (arrays included) | ≈2.3 × 10⁵ |
| + Soyuz T at the front (Soyuz CoM at x ≈ −4.0) | ≈4.8 | ≈5.5 × 10⁴ | ≈9.5 × 10⁵ |
| + Soyuz T front + Progress aft | ≈7 | ≈6 × 10⁴ | ≈2.5 × 10⁶ |

Station attitude authority [D]:
- Alone: one 137 N side thruster at the АО (x ≈ 12.7, lever ≈4.9 m) gives ≈0.17 °/s² in pitch or yaw; a pair gives ≈0.34 °/s². Roll pair at r ≈ 2.1 m gives ≈0.66 °/s².
- With the Soyuz at the front: a Soyuz forward-ring ДПО-Б pair (lever ≈9.4 m to the complex CoM) gives ≈0.15 °/s²; one aft ДПО-М (lever ≈11.7 m) gives ≈0.018 °/s².
- Spinning the complex up to 0.3 °/s costs ≈0.1–0.5 kg of Soyuz propellant.

### 5.3 Attitude control: «Каскад» and modes

| Element | Data | Conf. |
|---|---|---|
| Sensors | local-vertical builder (IR), ion sensors giving the velocity-vector direction, gyroscopic instruments, visual optical instruments (sights) | [A] OFF, MHH |
| Posts | central control post in the РО (operations of nearly all systems incl. engine burns and some navigation measurements); two astro-orientation posts in the РО | [B] OFF |
| Actuators | 32 ДО (primary + backup) ≈14 kgf; no gyrodynes (those came with Mir) | [A] OFF, MHH |
| Navigation | «Дельта» autonomous navigation system (orbit prediction on board) | [B] |
| Modes | orbital (ОСК) with «курсовой угол» 0 or 180°, the ПхО forward or aft; inertial on gyros; solar orientation (incl. spin); gravity-gradient (e.g. May 1982 with the Progress end to Earth); Igla mode (docking port toward the approaching ship); manual from the central post with the sight | [A] SAV, BLU, MHH |
| Gyro handling | diary phrases «встали на гироскопы», «разарретирование гироскопов»; for EVA the station is put in the required attitude, gyros off, held inertially | [B] SAV, dossier 03 |
| Noise | thrusters "very noisy" inside (Lebedev) | [B] BLU |
| 1985 restoration | Каскад tested 14 June ("Станция отлично слушается") after the КРЛ was restored on 13 June | [A] SAV, MHH |
| Spin mode of 18 June 1985 | "гравитационная ориентация": Y axis ⟂ orbit plane, spin about Y at 0.3 °/s (≈4.6 × orbital rate) "для заряда буфера"; Sun near the orbit plane (β −9.5° computed) | [B] SAV, [C] β |
| Program turn rates | ≈0.2–0.5 °/s [D] (not published; Soyuz uses 0.3–3.5 °/s) | [D] |

Why the 18 June mode gives more power [D]. If Y_st is the II–IV axis (§1), arrays II and IV turn about the same axis as the spin. With β ≈ 0 they track the Sun perfectly through every spin phase, while array III sweeps. A spin about the I–III axis would instead point the II/IV drive axes at the Sun twice per turn, giving zero power. This supports the frame choice.

### 5.4 Propulsion (ОДУ)

| Item | Data | Conf. |
|---|---|---|
| Type | объединённая двигательная установка: pressure-fed N2O4/UDMH, common tanks for main engines and thrusters, refuellable from Progress | [A] OFF, MHH |
| Main engines (корректирующие) | 2 × ≈300 kgf (2.94 kN); nozzle positions not identified (dossier 01 recommends R ≈ 1.6, az 90/270) | [A] thrust |
| Attitude thrusters | 32 × ≈14 kgf (137 N), primary and backup sets; 8 aft-facing nozzles seen (R ≈ 1.2, x = 13.0), 24 on the АО side wall | [A] count/thrust, [C/D] layout (dossier 01) |
| Tanks | 6 | [B] OFF |
| Isp | main ≈300 s, thrusters ≈250 s | [D] |
| 1984 repair | the oxidizer line leaked; bypass installed on EVA (Kizim/Solovyov) | [A] dossier 03 |
| Boost Δv | 1 km of altitude ≈ 0.57 m/s | [D] physics |

### 5.5 Solar array drives

| Item | Data | Conf. |
|---|---|---|
| Kinematics | each of the 3 arrays (planes II 90°, III 0°, IV 270°; axis radial at x ≈ 5.3) turns about its own radial axis: 1 degree of freedom | [A] OFF, dossier 01 |
| Control | autonomous automatic Sun orientation of each array; the Salyut-7 changes removed the array sun sensors, screens and other items (OFF list) | [B] OFF |
| Ground command | arrays can be turned by ground command, e.g. 180° to present the other side during the add-on work. On 2 Aug 1985 only "по команде с Земли только в зоне Евпатории" | [B] SAV |
| Slew rate | not published; [D] 0.5–1 °/s (180° within one Evpatoria pass of ≈7 min) | [D] |
| Failed state 1985 | two panels ≈80° apart at arrival. On 9 June arrays II and IV were turned "вниз" (away from the Sun); only III could give power | [B] SAV |
| Tracking law | already in `src/sim/solarTracking.ts` (single axis, best angle) | — |

### 5.6 A dead station: natural motion [D]

With no control and no power, a station at 357 km drifts under gravity-gradient and aerodynamic torques. A long body tends to librate about the local vertical and then settle into a slow tumble. The observed state after 4 months (side-on, slowly rotating or "practically stabilised", K4) fits a rate ≤ 0.1–0.2 °/s. For the sim, initialise with that rate and integrate the gravity-gradient torque 3n²(R̂ × I·R̂) (n = 0.0011 rad/s). Aerodynamic torque is ≈10⁻³–10⁻² N·m; ignore it for durations under an hour.

### 5.7 Orbit maintenance and decay

| Period | Mean height (km) | Decay (m/day, from the mean-motion trend) | Manoeuvres seen in the archive | Conf. |
|---|---|---|---|---|
| May 1982 | 344–347 | −234 | — | [C] |
| June–July 1983 | 330 | −281 | +10.1 km boost completed before 1983-06-23 12:01 | [C] |
| July 1984 | 344.5 | −67 | +14.5 km before 1984-07-15 22:27; +13.3 km between 07-22 21:56 and 08-02 06:27 (archive gap) | [C] |
| June 1985 (dead station) | 358.2 | −45…−60 | none | [C] |
| Sept 1985 | 345 | −132 | ≈+0.8 km between 09-23 18:50 and 09-24 22:14 | [C] |
| May 1986 | 337.5 | −76 | — | [C] |
| Aug 1986 | — | — | Kosmos-1686 raised Salyut-7 to ≈475–492 km (KON: "до 500 км") | [B] KON |

The TLE ndot field disagrees with the trend: ≈290 m/day in June 1985 against a measured 45–60 m/day. Use the trend (K12).

## 6. Electrical power (item 5)

### 6.1 СЭП composition

| Element | Data | Conf. |
|---|---|---|
| Arrays | 3 wings on planes II, III, IV, rotating, ≈2.75 × 6.3 m panels (dossier 01). Total area ≈60 m² (OFF) or 51 m² (MHH); measured ≈52 m² (dossier 01) | [A] count/rotation; K8 area |
| Power when new | ≈4.5 kW (MHH), 4 kW (BLU) | [B] each |
| Add-on panels | 1983, dorsal array III: 2 panels, Si, ≈+800 W. 1984, array IV (270°): 2 panels, GaAs, 4.56 m² each, ≈+1.2 kW. 1985 (2 Aug), array II (90°): 2 panels | [A] dossier 03 |
| Buffer battery | Cd-Ni («кадмиево-никелевая буферная батарея»); 8 blocks «блок 800»; habr: "семь основных и одна резервная" | [A] OFF, SAV, MHH, HB2; KON says 10 blocks (K7) |
| Charge control | each block has a charge-state sensor (pressure sensor in a cell, «банка»). Any one, main or reserve, can stop charging for the whole battery. The on-board computer commanded charging once a day. Charging normally needs power for the automatics | [A] HB2, BLU, SAV |
| Bus voltage | not published for Salyut-7; Mir 28.6 ± 0.5 V DC (BLU); Soyuz panel 27 V | [D] model 27–28.5 V |
| Block capacity | not published | [D] model 8 × ≈1.3 kWh (≈45 Ah at 28 V) usable to 30 % depth for the 35-min night |
| Salyut-7 changes | array screens removed, sun sensors deleted, buffer-battery ventilation changed, amplifier-converters and logic unit modified | [B] OFF |
| Combined supply | Soyuz «ОБЪЕДИН ПИТАНИЕ» normally feeds the ship from the station. In 1985 the ground planned the reverse: station sockets fed from the ship, to run the «Весна» tape recorder, the regenerator and so on | [B] SOYCOM, SAV |

### 6.2 The February 1985 failure

| Time | Event | Source |
|---|---|---|
| 11 Feb 1985, end of the night shift | current protection of the long-range radio transmitter trips (frame С-190); automatic switch to the reserve transmitter; logged | [A] KON, HB2 |
| 11 Feb, next shift | operators re-enable the main transmitter without waiting for the designers. A series of short circuits destroys the transmitters, the receivers and the command decoders: the station is "deaf and mute" | [A] KON, HB2 |
| 11 Feb 13:20:51 МСК (10:20:51 UTC) | last signal: "«Салют-7» замолчал и перестал отвечать на команды" | [B] HB2 |
| Savinykh's version | "12 февраля… неисправность в одном из блоков командной радиолинии… автоматическое переключение на второй передатчик. С Земли выдали команду о возобновлении действия первого передатчика… на следующем сеансе связи информации со станции уже не было вовсе" | [B] SAV (K5 on the date) |
| Following weeks | battery 4's charge sensor reads "charged". Charging stops; arrays effectively disconnected; the battery drains to zero; systems, thermal control and attitude die. Without telemetry nobody could block the sensor | [A] HB2, BLU (MHH: "a sensor in the solar array pointing system", K6) |
| 2 Mar 1985 | Pravda: station "законсервирована", flying automatically | [B] MHH |
| Spring 1985 | Soviet air-defence optics see the station as one piece; KON: "не вращается" | [A] SAV, KON |

### 6.3 Revival, 8–24 June 1985 (per Savinykh; steps for a playable "restore the power" mission)

| Date | Step | Duration / values | Conf. |
|---|---|---|---|
| 8 Jun | inspection only; no light, no fans; no commands | — | [A] |
| 9 Jun | check the stations's battery blocks: all fully discharged; the "Земля" plan: "у нас есть три хороших блока… «тащить минус» от солнечных батарей до этих блоков… завтра утром один блок на подзарядку". Two lines of work: power the station sockets from the Soyuz, and build an autonomous charging circuit | work day | [B] SAV |
| 9 Jun | array check: "та панель, которая по правому борту… направлены вниз. Это четвертая плоскость… и по второй — тоже вниз… Остается только одна, третья". Savinykh proposes turning the station 180° | — | [B] SAV |
| 9–10 Jun | find the bad blocks by continuity checks: 2 of 8 dead. Make a cable: in the trunk find the connector from the arrays, connect the home-made cable, twist 16 wires by hand in the cold, tape the joints | most of a day | [A] SAV, BLU |
| 10 Jun | connect the "+" connectors on all good blocks except №4 ("с ним мы больше работать не будем") | before the next session | [B] SAV |
| 10 Jun | turn the complex with the Soyuz in РО АК: "разворачиваемся по тангажу до попадания Солнца в визире… начинаем тормозить" (pitch until the Sun is in the ВСК, null the rate). Then "пошел на разворот по часовой стрелке": spin about the Sun line (Soyuz Y, «закрутка вокруг оси У… чтобы четвертая батарея была освещена»). "Будем считать, что заряд начался" | one pass (≈15–20 min) | [B] SAV |
| 10 Jun | first block on charge, then 2 charged + 1 charging by the evening, 2 more overnight. Air heaters on (MHH) | ≈3–5 h per block [D] | [A] SAV, MHH |
| 11 Jun | 5 blocks charged; loads connected; light at post 1; food heated. New regenerators fail to start (cold) | — | [B] SAV |
| 12 Jun | «блок 190» found burnt; antenna switch stuck, freed by knocking on its bracket. New regenerators connected. First «Родник» tank thawed; hot tea | — | [B] SAV |
| 13 Jun | transmitter 1 found failed and removed from the circuit; new «блок 190» (frame С-190) installed and checked; ПВУ tests. By evening the ground can send commands over the КРЛ. Test of attitude control, rendezvous equipment and propulsion: passed, so a Progress can be sent | full day | [A] SAV, KON, MHH |
| 14 Jun | panel clock started and synchronised with the ground; water from the heater ("самовар"); Каскад test; propulsion tests; orientation mode: "Станция отлично слушается"; cylinders above zero after a night of heating | — | [B] SAV |
| 16 Jun | КРЛ apparatus in order; light and heat; «Родник» running ("пошла вода"); the main water distribution and heating unit found frozen and broken | — | [B] SAV |
| 17 Jun | condensate purification block of 5 columns found burst by ice; the spare was damaged too | — | [B] SAV |
| 18 Jun | Y-spin at 0.3 °/s for buffer charging; "работаем только на пяти блоках аккумулятора вместо восьми"; < 15 °C | — | [B] SAV |
| 19 Jun | +15 °C; crew sleeps in the station | — | [B] SAV |
| 23 Jun | Progress-24 docks aft 02:54 UTC: 3 «блок 800» batteries, purification columns, the water heating/supply unit, ≈40 kg of parts | hatch opened 13:30 ДМВ | [A] SAV, MHH |
| 24 Jun | "Отремонтировали СЭП, заменив 3 блока 800"; hot tea | — | [B] SAV |
| later | replaceable pump panel of the cooling loop installed (pumps past their life) | — | [B] SAV |
| 2 Aug | third add-on pair on array II by EVA | §9.3 | [A] |

Inferences for θ0 and the 10 June spin [D]:
- The ВСК «Ориент» position looks along −Y of the Soyuz.
- "Sun in the sight" therefore means −Y points at the Sun.
- If the Soyuz at the front port has θ0 = 0° (its plane I on the station's dorsal side, as photo P1 in dossier 02 suggests for the aft port), its −Y points at the station's nadir side (plane I).
- Arrays facing "down" then face the Sun at normal incidence, and the spin about Y keeps them lit.
- The account is self-consistent with θ0 = 0°, so use it for the front port until a photo settles it.

### 6.4 Minimal power model for the sim [D]

```
P_array(i)   = P_max(i) · max(0, cos γ_i) · lit        (γ_i incidence after the drive angle; lit = not in shadow)
P_max        ≈ 1.4 kW per original wing (4.2–4.5 kW total) + add-ons by date (§6.1)
Charge       only if every block's charge sensor reads "not full" (a stuck sensor stops all charging)
Battery      8 blocks × 1.3 kWh, usable 30 % per night; block states: good / dead / excluded
Bus          27–28.5 V; load shedding below ≈24 V; nothing works with all blocks flat (no relays, no telemetry)
Loads (crew aboard, rough): lighting 0.2–0.4 kW, fans/ventilation 0.3 kW, thermal pumps and heaters 0.5–1.5 kW,
             radio/telemetry 0.3 kW, Каскад 0.2–0.5 kW, science 0–1.5 kW
```

## 7. Atmosphere, water and thermal (item 6)

### 7.1 Nominal parameters

| Parameter | Salyut (BLU) | Soyuz TM СОГС (SOYCOM) | Conf. |
|---|---|---|---|
| Total pressure | 700–960 or 760–960 mm Hg (K9) | 450–970 mm Hg | [B] |
| pO2 | 160–240 mm Hg | 140–310 and < 40 % of total | [B] |
| pCO2 | ≤ 7–9 mm Hg | < 10 | [B] |
| pH2O | 7–16.4 mm Hg | 8–15 | [B] |
| Temperature | 19–24.5 °C (living area 15–25) | — | [B] |
| Relative humidity | 20–80 % | — | [B] |
| Air speed | 0.1–0.8 m/s | — | [B] |
| O2 consumption | ≈1 kg per person per day | 25 L/h per person (≈0.86 kg/day) | [A] |
| CO2 output | — | 20 L/h per person | [B] |
| Air mass to fill the station | ≈130 kg | — | [B] BLU |
| Free volumes | РО ≈39 m³ (?), ПхО ≈7 m³ | БО 6 m³, СА 4 m³ (full) | [B] OFF, SOYCOM |

### 7.2 Equipment

| System | Data | Conf. |
|---|---|---|
| O2 and CO2 | regenerators with KO2 cartridges (O2 out, CO2 in); CO2 absorbers; on Soyuz a «блок очистки атмосферы» | [A] BLU, SAV |
| Launch-day lesson (6 June 1985) | the ground had fitted the post-landing O2 regenerator instead of the CO2 absorber, so Soyuz pressure rose to 870 mm Hg. It was dumped by ground command in steps (870, 820, 808, 750, 738, 739 mm). The rise stopped only when the purification unit was switched off | [B] SAV (a good failure scenario) |
| Water | «Родник» water supply: 2 tanks, ≈400 L (BLU); condensate regeneration (СРВ-К) with a block of 5 purification columns, ≈0.85 L/day recovered; water heater («самовар»); drinking-water container | [B] |
| Water budget 1985 | ship water for 8 days, to 14 June; with the ship's reserve and two thawed portable containers, to 21 June | [B] SAV |
| Thermal | СТР with two independent liquid loops (internal and external); radiators over most of the forward РО hull; air heaters; wall heaters (switched on only after the frost evaporated, to keep water out of equipment); replaceable pump panel | [A] OFF, MHH, SAV |
| Ventilation | fans; without them a cloud of CO2 builds up round a motionless crewman, so in 1985 one man worked while the other watched. Air ducts laid to the cold Soyuz where dew formed | [A] KON, SAV |

### 7.3 Cold-station data, 1985

| Date | Place | Value | Conf. |
|---|---|---|---|
| 8 Jun, first entry | ПхО | +3…+4 °C air (first impression "+5"); 693 mm Hg | [A] SAV, dossier 03 (RW gives −3…−5 °C, K13) |
| 8 Jun | РО | dark; frost on walls and equipment; spit froze on a thermoplate in 3 s | [A] SAV, KON, MHH |
| 10 Jun | РО | frost on windows "как на окнах зимой"; hoar frost on metal near the hull; crew sleeps in the Soyuz БО | [B] SAV |
| 12 Jun | — | first «Родник» tank thawed | [B] |
| 14 Jun | ОДУ/balloons | cylinders above 0 °C after a night of heating | [B] |
| 18 Jun | — | < 15 °C, CO2 above normal (headache), some fans still off | [B] |
| 19 Jun | — | +15 °C; station now warmer than the Soyuz | [B] |
| end of June | — | water tanks thawed | [B] MHH |
| end of July | — | normal humidity | [B] MHH |
| 2 Aug | — | 13 °C, much moisture on windows, structure and near the sleep stations (K14) | [B] SAV |

Thermal model hint [D]: dead station air ≈ +3 °C with structure below 0 °C. Recovery takes ≈10 days to +15 °C with limited power. Heaters must lag the dew point, or condensation shorts the wiring.

## 8. Communications (item 7)

### 8.1 On-board radio

| Craft | Equipment | Conf. |
|---|---|---|
| Salyut-7 | radio complex: trajectory measurements, ground commands, telemetry, voice and telegraph, TV. Command radio link (КРЛ) on frame С-190 («блок 190»): transmitters 1 and 2, antenna switch, receivers, command decoders. Program-timing unit ПВУ | [A] OFF, SAV, KON |
| Soyuz TM (T presumably similar) | «Рассвет» voice system on HF and VHF, with intercom; «Клёст-М» TV with docking TV; «Квант-В» КРЛ (ranging, commands, data, TV, time sync); СБИ telemetry | [B] SOYCOM (TM); T names not confirmed |

### 8.2 Ground stations (НИП of the КИК). Coordinates are from the RW table; NIP-7 from FPL

| Station | Coordinates |
|---|---|
| ЦКП Голицыно-2 | 55°35′16″N 37°02′36″E |
| НИП-1 Байконур (Тюратам) | 45°54′31″N 63°19′53″E |
| НИП-3 Сары-Шаган | 45°53′23″N 73°36′53″E |
| НИП-4 Енисейск | 58°26′56″N 92°15′59″E |
| НИП-6 Елизово (Kamchatka) | 53°06′05″N 158°21′33″E |
| НИП-7 Ключи (Kamchatka) | ≈56.3°N 160.8°E [D] (the RW coordinate is post-1992 Barnaul) |
| НИП-9 Красное Село | 59°42′51″N 30°11′32″E |
| НИП-10 Симферополь | 45°03′19″N 33°53′06″E |
| НИП-11 Тбилиси (Сартичала) | 41°42′22″N 45°09′43″E |
| НИП-12 Колпашево | 58°20′12″N 82°53′11″E |
| НИП-13 Улан-Удэ | 51°52′23″N 107°56′16″E |
| НИП-14 Щёлково | 55°56′59″N 37°58′00″E |
| НИП-15 Галёнки (Ussuriysk) | 44°01′28″N 131°45′26″E |
| НИП-16 Евпатория | 45°10′13″N 33°15′11″E |
| НИП-17 Якутск | 61°58′33″N 129°39′14″E |
| НИП-18 Воркута | 67°33′30″N 64°09′43″E |
| НИП-19 Дунаевцы | 48°51′25″N 26°42′25″E |
| НИП-20 Солнечный | 50°43′30″N 136°38′36″E |
| НИП-21 Майданак | 38°41′06″N 66°57′08″E |
| НИП-22 Евпатория (2nd site) | 45°11′21″N 33°11′14″E |

Conf.: [B] RW for the coordinates; [A] for the station list (RW + FPL). Manned flights were served by the КИС «Квант-П» [B]. Array rotation commands on 2 Aug 1985 went "только в зоне Евпатории" [B SAV].

### 8.3 Tracking ships (Морской космический флот, 11 ships in 1979)

«Космонавт Юрий Гагарин», «Академик Сергей Королёв», «Космонавт Владимир Комаров», «Космонавт Виктор Пацаев», «Космонавт Владислав Волков», «Космонавт Георгий Добровольский», «Космонавт Павел Беляев», «Боровичи», «Невель», «Кегостров», «Моржовец» [B RW]. Their 1985 positions are unknown. Typical: the North and South Atlantic. On 8 June 1985 at 14:36 UTC (the 17:36 ДМВ session in the diary) the station was over the eastern USA heading for Newfoundland. No land station saw it, so the session was probably via a ship [C/D]. «Молния» satellites relayed ground-to-ground traffic; no space-to-space relay existed for Salyut [B].

### 8.4 Session statistics, computed for 8 June 1985

Method [C]: SGP4 from the 85159.28 set, 18 land НИП above, elevation ≥ 5°, merged when gaps < 1 min.

| UTC | Duration |
|---|---|
| 00:49:50–01:02:40 | 12.8 min |
| 02:23:10–02:38:00 | 14.8 |
| 03:49:50–04:12:50 | 23.0 |
| 05:22:20–05:45:10 | 22.8 |
| 06:55:50–07:20:20 | 24.5 |
| 08:30:30–08:49:30 | 19.0 (docking pass) |
| 10:06:00–10:21:50 | 15.8 |
| 11:41:40–11:57:00 | 15.3 |
| 13:17:10–13:28:00 | 10.8 |
| 14:55:20–14:55:40 | 0.3 |
| 22:14:30–22:19:20 | 4.8 |
| 23:43:00–23:55:20 | 12.3 |

Total ≈176 min/day on land stations. Silent orbits («глухие витки») run ≈15:00–22:14 UTC. Single-station passes last 2.5–7.7 min, with maximum elevation up to 84°. Sim rule [D]: a link exists when any НИП (or a configured ship) sees the station above 5–7°. There is no voice delay; the ground speaks as «Заря».

### 8.5 Call signs

| Craft | Call sign | Conf. |
|---|---|---|
| Soyuz T-5 | Эльбрус | [B] SF |
| T-6 | Памир | [B] SF |
| T-7 | Днепр | [B] SF |
| T-8 | Океан | [B] SF |
| T-9 | Протон | [B] SF |
| T-10 | Маяк | [B] SF |
| T-11 | Юпитер | [B] SF |
| T-12 | Памир | [B] SF |
| T-13 | Памир (Памир-1 Джанибеков, Памир-2 Савиных) | [A] SAV, SF, MHH |
| T-14 | Чегет (Grechko "Чегет Памирович"; Savinykh became «Чегет-2» when his couch moved to T-14) | [A] SAV, SF |
| T-15 | Маяк | [B] SF |
| ЦУП | «Заря» | [B] KON |

## 9. Orlan-Д and Орлан-ДМ life support (item 8)

### 9.1 Data for the sim (appearance and stowage: dossier 03 §5–6)

| Parameter | Орлан-Д (Salyut-7, 1982–84) | Орлан-ДМ (from 2 Aug 1985) | Conf. |
|---|---|---|---|
| Type | semi-rigid, rear entry through the backpack door; self-donning ≈5 min | same | [A] |
| Operating pressure | 400 hPa (300 mm Hg) O2 | same | [A] |
| Reduced pressure mode | ≈270 hPa (0.27 kgf/cm²) | same | [D] by analogy with later Orlans |
| Mass | 73.5 kg | 88 kg | [B] |
| Autonomy | 5 h (5.5 h claimed for the Salyut-7 kit, K10) | 6 h | [B] |
| Power, voice, telemetry | umbilical (электрофал) 15–20 m, also a safety line; no own batteries or radio | same | [A] |
| In-airlock service | external connectors take air and cooling water from the station while waiting in the ПхО | — | [B] WtO via dossier 03 |
| CO2 removal | regeneration cartridges in the new interface units («блоки стыковки с регенерационными патронами») | — | [B] OFF |
| Cooling | liquid-cooling garment (КВО); backpack sublimator, rechargeable (Salyut-6 had an evaporator); "вышли из скафандров сухие" after 5 h | same | [A] KOS, SAV |
| O2 reserve, LiOH capacity, water for the sublimator | not found | not found | open; [D] model O2 for 6 h + 30 min emergency |
| Lamps | none | two helmet lamps | [B] |
| Chest controls | lever switches and a red lever (Д); ring-pull handles (ДМ); wrist mirror on ДМ | — | [B] dossier 03 |
| Metabolic load | 200–400 kcal/h, peaks to 600 (Orlan-MKS figures: 300/600 kcal/h) | | [D] |
| Pressure-loss warning | 0.45 kgf/cm² differential is the Soyuz Sokol limit, not Orlan | — | n/a |

### 9.2 Airlock procedure: the 2 August 1985 EVA as a timed reference

Light and zones were computed with SGP4 from the 85214.63 set [C]; actions are from SAV and dossier 03.

| ДМВ (UTC) | Step | Conf. |
|---|---|---|
| 1 Aug | prepare the ПхО; move film cassettes and logbooks into the Soyuz, in case the hatch does not seal again | [B] SAV |
| 04:00 (01:00) | wake (3 h sleep); 04:30 medical check (breathing sensor belt replaced) | [B] |
| ≈06–09 (03–06) | station put to rest, РО lights off; crew in КВО moves to the ПхО. РО–ПхО and ПхО–Soyuz hatches closed. Don suits (Savinykh first) ≈5 min each; leak checks; purge («продувка») and desaturation (≈30 min O2 prebreathe) | [B] SAV, dossier 03 |
| (planned 10:00, real 10:15) (07:15) | ПхО dumped to 15 mm Hg, no lower ("долго шёл сброс"); hatch opens easily; debris blows out | [A] SAV + dossier 03 |
| (07:16:20) | orbital sunrise; Sun behind them, horizon below | [C] matches "солнце было сзади" |
| (07:16–08:12) | protective ring on the hatch seal; out on a carabiner; feet in the «якорь». Container (1.2 × 0.7 × 0.3 m) passed out and installed on array II; connectors mated | [B] SAV |
| (08:12:50–08:48:00) | shadow: container removed, one panel deployed by helmet lamps and moonlight | [B] SAV; [C] times |
| (08:48–09:14) | ≈20 min waiting for the Evpatoria zone; "летели над Африкой… на траверсе Италия" | [C] 09:12:30 over 32.7°N 13.7°E (Libyan coast, Sicily abeam) |
| (09:14:00–09:21:40) | Evpatoria pass: array II turned by ground command to present its other side | [C] zone, [B] action |
| after | winch cable stuck: welded to its guides («лирки»), freed by jerking; panel winched up; pin in the top socket | [B] SAV |
| … | material-sample cassettes swapped; French dust trap installed | [B] |
| (12:15) | hatch closed after exactly 5 h; ПхО repressurised; crew dry; hands sore | [A] |

Remaining day/night switches during the EVA [C]: sun 08:48:00–09:44:30, shadow 09:44:30–10:19:40, sun 10:19:40–11:16:10, shadow 11:16:10–11:51:20, sun from 11:51:20. Evpatoria passes: 07:40, 09:14, 10:50 and 12:26 UTC.

## 10. Instruments (item 9)

### 10.1 Globus ИНК-2С (индикатор навигационный космический)

| Feature | Data | Conf. |
|---|---|---|
| Use | Soyuz from 1967 to TMA (2002); upper right of the Soyuz panel (dossier 10). A station copy at the central post is not confirmed [D] | [B] GLB |
| Globe | axis tilted so the crosshair traces 51.8° orbits; the two globe halves turn about the poles to set the node | [B] |
| Period setting | knob in min / 0.1 / 0.01 min; ±5 min about 91.85 min; spiral cone cam with followers, slip clutch and ratchet | [B] |
| Drive | two ratchet solenoids, one for the orbit, one for Earth rotation. 1 Hz pulses of 27 V, 100 ms; one tooth per pulse; the orbit solenoid also drives the orbital-time digit wheels | [B] |
| Outputs | latitude dial oscillating ±51.8° (cam); longitude dial = cam + Earth rotation through a differential; light/shadow dial (two concentric dials set by two knobs, fixed red legend); orbit counter; 360° potentiometer giving the orbital position as a voltage | [B] |
| Landing site | 3-position rotary switch «МП» (место посадки) / «З» (Земля) / «Откл». Motor turns the globe forward by the preset "landing angle" (knob, worm gear, limit switch); EL lamp «Место посадки»; accuracy ≈150 km | [B] |
| Connector | 32-pin РС32ТВ; EL light on AC | [B] |
| Inputs from the ship | none for position. It is a dead-reckoning model, corrected by hand (БЧК/ИНК correction in checklists) | [B] |

Sim algorithm [D]:

```
on each 1-s tick:
  orbital phase += 360°/P_set
  Earth angle   += 360°/86164 s
lat = asin(sin 51.8° · sin u)
lon = λ_node + atan2(cos 51.8° · sin u, cos u) − Earth angle
light/shadow dial: entry/exit arcs set by the crew from ground data
landing mode «МП»: show the point a preset fraction of an orbit ahead
drift vs the true SGP4 position: (P_set − P_true)/P_true per orbit (≈1 km/orbit for a 0.01 min error)
```

### 10.2 Clocks and timers

| Item | Data | Conf. |
|---|---|---|
| Soyuz T panel clock | on the «Нептун» panel (dossier 10); Moscow time (ДМВ) | [B] dossier 10 |
| Station panel clock | stopped with the power loss; restarted 14 June 1985 and synchronised with the ground ("часы идут точно") | [B] SAV |
| Stopwatch | hand stopwatch used by the FE for range-rate timing on T-13 | [A] SAV, KON |
| Calculator | «Электроника Б3-36» (red LED, 8 digits [D]) | [A] KON, SAV |
| ЛПР-1 | 5 s warm-up, 4 ± 1 s readout | [B] SOYCOM |

### 10.3 Station central post and annunciators

| Item | Data | Conf. |
|---|---|---|
| Central control post | in the РО; controls nearly all systems including engine burns and some navigation measurements | [B] OFF |
| Lighting panel | toggle at the main post (Savinykh tried it on 8 June; nothing worked); "light at post 1" on 11 June | [B] SAV |
| Display content | TM telemetry of СЭП, СТР, atmosphere, propellant; station-pressure display reached the ship only via telemetry (absent in 1985) | [B] SAV |
| Layout and lettering | not found here; see the station-interior dossier | open |

Sim rule [D]: every lamp and display needs bus power. On a dead station nothing lights, "хотя бы один светодиодик".

### 10.4 Airlock (ПхО) panel and valves

| Item | Data | Conf. |
|---|---|---|
| EVA control panel | «Пульт управления системой выхода в открытый космос» in the ПхО (OFF cutaway item 20); white panel marked "2" in a photo | [B] OFF, dossier 03 |
| Equalisation valve РО–ПхО | used on 8 June 1985 to draw station air through gas-indicator tubes | [B] SAV |
| Dump to vacuum | valves dump ПхО air overboard; 1985: stuck at 15 mm Hg, 15 min late | [A] dossier 03, SAV |
| Suit service | umbilical sockets, air and cooling-water connectors | [B] dossier 03 |
| Hatch | Ø 0.8 m clear, opens inward; protective ring over the seal during EVA | [A] dossier 03, SAV |
| Gauge | ПхО pressure gauge (vacuum-pressure type) [D] | [D] |

### 10.5 Sights and optical aids

| Item | Data | Conf. |
|---|---|---|
| ВСК-4 (Soyuz) | §3.5 | [B] |
| ВП-1 (T-13) | additional wide-angle sight at the right window | [A] |
| ЛПР-1 | §3.4 | [A] |
| Station sights | visual optical instruments of the Каскад system at the central post and the two astro-orientation posts; > 20 windows for orientation and observation | [B] OFF |
| Night vision | night-vision devices carried on T-13 | [B] HB4/AIF |

## 11. Orbital elements (item 10)

The orbit itself is in `src/sim/elementArchive.ts`. This section adds what the sim does not have: β angle, day/night split, decay rates, manoeuvres and regression checks.

### 11.1 Nearest sets for the six dates

Mean-element heights are above 6 378.137 km; β, day/night and geodetic height were computed with SGP4 [C].

| Date | Set epoch (UTC) | i | Ω | e | ω | M | n (rev/d) | hp/ha (km) | P (min) | β at date | day/night (min) | Geodetic h (km) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1982-05-13 | 05-13 04:49:26 | 51.5942 | 31.1367 | 0.0001940 | 289.6382 | 70.4438 | 15.75123046 | 343.5/346.1 | 91.42 | −3.6° | 55.0/36.4 | 344–361 |
| 1983-06-28 | 06-27 20:47:04 | 51.6086 | 60.1807 | 0.0008741 | 285.8755 | 73.8722 | 15.79893284 | 325.4/337.1 | 91.15 | −12.5° | 55.0/36.2 | 329–343 |
| 1984-07-25 | 07-22 21:56:25 (archive gap to 08-02 06:27) | 51.5918 | 183.9664 | 0.0015150 | 307.5285 | 52.4052 | 15.75292063 | 334.1/354.5 | 91.41 | +47.4° on 07-25 12:00 | 59.8/31.6 | 337–358 |
| 1985-06-08 | 06-08 06:44:47 | 51.6386 | 353.9354 | 0.0001277 | 335.2582 | 24.8452 | 15.70409401 | 357.4/359.1 | 91.70 | −28.4° (08:50) | 56.7/35.0 | 357–375 |
| 1985-09-25 | 09-24 22:14:19 (next 09-25 13:28) | 51.6258 | 157.7383 | 0.0011418 | 302.7153 | 56.8605 | 15.75064684 | 337.3/352.6 | 91.43 | −19.3° | 55.6/35.8 | 341–357 |
| 1986-05-28 | 05-27 23:36:05 | 51.6235 | 339.6376 | 0.0004598 | 201.8514 | 158.3071 | 15.77597160 | 334.7/340.9 | 91.28 | −30.1° (05:43) | 56.4/34.9 | 335–354 |

Extra sets [C]: 1985-06-23 (85174.107) β +9.6°; 1985-06-10 β −28.4°; 06-14 β −22.0°; 06-18 β −9.5°. The last matches the diary's "Солнце сейчас почти в плоскости орбиты".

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

### 11.3 What the sim lacks

| Need | Data | Conf. |
|---|---|---|
| Decay for free-running predictions | §5.7 table (use the trend, not ndot) | [C] |
| Manoeuvre list | §5.7; the archive seams place them automatically, and these are cross-checks | [C] |
| β and day/night per date | §11.1 | [C] |
| Gaps | 17 days in Oct 1982; 1984-07-23 → 08-02 (docs/accuracy.md) | [A] |
| Relative states for scenarios | T-13 §4.1 (constructed); Progress-24 starts at sunrise 02:47 UTC on 23 June, 7 min before docking | [D]/[C] |

### 11.4 Regression checks (sim vs history)

Single-set SGP4 with a 0.01° Sun gives ±10–20 s timing [C]. The archive's seamed solution should agree within ≈30 s.

| Check | Computed | Historical text |
|---|---|---|
| 1985-06-08 sunrise | 08:09:10 UTC at 22.1°S 43.9°W | "в 11 часов… сразу после выхода из тени" (ДМВ) |
| 1985-06-08 shadow | 09:06:00 UTC | ground reminded the crew of the time left to shadow |
| 1985-06-08 08:50 UTC | 35.8°N 109.8°E, sunlit, Улан-Удэ LOS 08:49:30 | docking 12:50 МСК, heard by the ground |
| 1985-06-23 sunrise | 02:47:00 UTC; docking point 49.9°N 32.5°E in the Евпатория/Дунаевцы zone | TV picture 5:48 ДМВ, docking 02:54 UTC |
| 1985-08-02 sunrise | 07:16:20 UTC | hatch open 10:15 ДМВ "солнце сзади" |
| 1985-08-02 Evpatoria | 09:14:00–09:21:40 UTC, preceded by Libya/Sicily at 09:12 | "летели над Африкой… на траверсе Италия… в ожидании зоны" |

## 12. Conflicts between sources

| Key | Topic | Version 1 | Version 2 | Use |
|---|---|---|---|---|
| K1 | КТДУ-426 thrust | 315 kgf (KOS, KBHM) | 400 kgf (AX) | 315 kgf |
| K2 | ДПО-Б 21/22/25/26 | radial (my reading of SOYCOM Fig. 1) | tangential (dossier 02) | radial; check on the figure again |
| K3 | start of manual approach | 4.4 km (SAV diary, primary) | 2.5 km (HB); 3 km; 1.5–2 km (dossier 03 K14) | 4.4 km |
| K4 | station rotation at arrival | "медленно вращалась", "rolled slowly about its long axis" (HB, MHH) | "практически застабилизировалась" (SAV); "не вращается" (KON, military optics) | ≤ 0.1–0.2 °/s |
| K5 | failure date | 11 Feb 1985, 13:20:51 МСК (HB2, KON) | 12 Feb (SAV) | 11 Feb |
| K6 | why the power died | charge sensor of battery 4 stuck at "full" (HB2, BLU) | "a sensor in the solar array pointing system" (MHH) | battery-4 sensor; the radio failure is a separate fault |
| K7 | number of battery blocks | 8 (SAV, MHH; HB2: 7 + 1 reserve) | 10 (KON) | 8 |
| K8 | array area | ≈60 m² (OFF) | 51 m² (MHH); ≈52 m² measured (dossier 01) | 51–52 m² geometry |
| K9 | station pressure range | 700–960 mm Hg | 760–960 mm Hg (both in BLU) | 700–960 |
| K10 | Orlan-Д autonomy | 5 h | 5.5 h (OFF) | 5 h nominal |
| K11 | Soyuz T propellant | ≈700 kg (AX) | ≈900 kg (KOS); TM 440–892 | 880 kg full |
| K12 | decay June 1985 | ≈290 m/day from the TLE ndot | 45–60 m/day from the mean-motion trend | trend |
| K13 | air at entry | +3…+4 °C (SAV) | −3…−5 °C (RW) | +3 °C air, structure below 0 |
| K14 | humidity | normal at end of July (MHH) | "очень много влаги" on 2 Aug (SAV) | damp station in early August |

## 13. Notes per source

- **SAV**. Савиных В. П., «Записки с мёртвой станции». Diary with transcripts of air–ground talks; text at epizodsspace.narod.ru/bibl/savinyh/01–07.html (copy in `refs-tools/text/sav_0*.txt`). Primary for T-13: ranges, rates, hatch steps, revival steps, EVA. Times in ДМВ, verified against computed sunrises. Its date of the February failure (12 Feb) differs from the others.
- **KON**. И. Конюхов, «Подлинная история «Салюта-7»», VK, 16 Dec 2023, https://vk.ru/@6045331-salyut-7. A careful popular article and the source for:
  - the С-190 frame and the operator reset;
  - the ЛПР-1 «Каралон» 1Д13 and the ВП-1 sight at the right window;
  - the "crab" approach;
  - the Б3-36 calculator;
  - the 35th orbit;
  - ЦУП «Заря»;
  - Kosmos-1686 raising the orbit.
  Says 10 battery blocks.
- **HB1**. habr 401989, «Как на самом деле сближались со станцией «Салют-7»». ЛПР-1 rather than a tank rangefinder; equipment at the right window; duplicate handles, with the switch to the standard ones at ≈50 m. Cites A. Kostin's interview.
- **HB2**. habr 215627, «Советская операция по спасению мёртвой космической станции». Translation of an English-language article. Failure sequence and the 13:20:51 МСК time; 20–25 km Igla acquisition; 7 + 1 batteries and the battery-4 sensor; 5 km goal.
- **HB3**. habr 216973, «Салют-7. Ремонт на орбите». **HB4**: habr 407419, on the 2017 film vs reality. Both are secondary; HB4 gives the night-vision devices and the ≈10 km sighting.
- **AIF**. АиФ articles «Спасти «Салют-7»…» and an interview with Savinykh: seat and Igla removed, rangefinder on the side window, +4 °C.
- **SOYCOM**. Soyuz Crew Operations Manual, NAS15-10110, ROP-19, 1999 (Soyuz TM, Kurs era), https://www.planet4589.org/space/articles/pao/CrewManual1999.pdf. PDF page = printed page. Source of:
  - КДУ, СУД modes, the РУО chart and Fig. 6 rates;
  - ЛПР-1;
  - steering law and isochrones;
  - ССВП limits and sensors, СКГС, undocking;
  - СОГС.
  T-era applicability is assumed [D] unless another source confirms.
- **OFF**. Official Soviet text on second-generation Salyuts in the Russian edition of Gatland, epizodsspace.narod.ru/bibl/getlend/23.html. Source of:
  - ОДУ (2 × 300 kgf, 32 × 14 kgf, 6 tanks);
  - Каскад composition and the central post;
  - array tracking; Cd-Ni battery and ≈60 m²;
  - the Salyut-7 change list;
  - the ПхО EVA panel.
- **MHH**. D. Portree, Mir Hardware Heritage, NASA RP-1357 (1995), nasa.gov SP-4225 copies. Rescue narrative: 8 batteries with 2 destroyed, air heaters 10 June, attitude control 13 June, Progress-24 cargo, humidity. Also the Igla vs Kurs antenna remark.
- **BLU**. B. J. Bluth, M. Helppie, Soviet Space Stations as Analogs, 2nd ed., NASA grant NAGW-659 (1986/87). Atmosphere ranges; 1985 repair summary with the stuck gauge and 40-min work segments; Mir 28.6 V; Progress refuelling.
- **KOS**. N. Pillet, kosmonavtika.com. Soyuz КДУ page (thrusts, layout); ССВП pages (limits, ДЗС/ДОГ, pushers); Orlan history and visit pages (Orlan-Д sublimator, ДМ suits №8/№10 by Kosmos-1669).
- **KBHM**. "Liquid Propellant Rocket Engines: KBKhM" page (КТДУ-426 data). **AX**: astronautix (400 kgf, 700 kg).
- **SF**. spacefacts.de mission pages: launch-to-docking times, call signs.
- **RW**. ru.wikipedia: КИК station table with coordinates; tracking-ship list; ЛПР-1 (1Д13) data. **EW**: en.wikipedia Igla, Soyuz T.
- **GLB**. K. Shirriff, "Inside the Globus INK" (righto.com 2023/01) and "Reverse-engineering the electronics in the Globus" (2023/03).
- **RSW**. russianspaceweb: Orlan-MKS (analogue figures only), KIK infrastructure. **FPL**: fplib/astronautix mirror "Soviet Space Tracking Systems" (IP-7 Klyuchi, IP-11 Sartichali).
- **TLE**. planet4589.org element-history file S13138 (J. McDowell). 4 286 sets from 1982-04-19 to 1991-02-07. Same basis as the sim archive.
- Computations [C] are by `light_check.mjs`, `vis_check.mjs`, `beta.mjs` (SGP4 via the project's satellite.js) and `tle_window.py`/`tle_pick.py`.

## 14. Reference images

| # | URL | Licence | Shows | Description |
|---|---|---|---|---|
| R1 | https://commons.wikimedia.org/wiki/File:Igla_docking_system_antennas.jpg | CC BY-SA 2.0 (MarcRic, Flickr) | Igla antenna layout on station and ship | 850 × 650 line drawing titled "Igla System — Diagram of antennas position". Legend: red transmit, blue receive, green transmit/receive. Lower left, "Passive Spacecraft" (a Salyut front end): two red transmit antennas A on booms, two blue receive antennas B on booms, and a red transmit dish C on a lattice mast over the forward section. Upper right, "Active Spacecraft" (Soyuz): green transmit/receive dish D on a mast over the БО; blue receive antennas B on booms at the БО front and at the aft skirt; small red transmit antenna E near the БО/СА junction |
| R2 | CrewManual1999.pdf p. 108 (SOYCOM) | NASA contract deliverable, no stated licence; reference only | РУО law and the ГВЦ manoeuvre cycle | Top: Fig. 5. Q_руо (°/s) against РУО deflection: flat dead zone, slope to 0.8 at МУ (мягкий упор), steeper to 2.4 at ЖУ (жёсткий упор), flat beyond; symmetric. Bottom: Fig. 6, orbit around the Earth with 8 numbered ship positions: «Закрутка осью Y на Солнце» ω_закр = 2.2 °/s; ОСК build with a 180° turn about Y (ω'z = 0.75 °/s); orbital rate ω''z = 0.067 °/s; burn in ИСКТ; manual sun pointing in РО АК |
| R3 | same PDF, pp. 183–184, Figs 8-8 and 8-9 | as R2 | manual approach corridor | Fig. 8-9 has ρ (0–4 000+ m, grid 200 m) on x, ρ' (0–8 m/s) up and Ω_ЛВ (°/s) down. Bold ρ'max curve: 0 → 5 m/s at 1 km → 8 m/s from 2.8 km. Bold ρ'min: 0 → 3.4 at 1 km → 5 from 2.4 km. Ω_ЛВ max curve below the axis. Thin isochrones "15", "20", "25" cross ρ' = 0 at 1.0, 2.1 and 3.2 km. Caption «Критерии перехода в режим ручного управления и потребное время на ручное сближение до зависания» |
| R4 | same PDF, p. 86, Fig. 4 | as R2 | ЛПР-1 | Binocular-style rangefinder: right optical ocular, left indicator ocular with range digits and five indicator lights (too-close, no echo, ready green, battery red, multiple targets) |
| R5 | same PDF, p. 64, Fig. 1 СКГС | as R2 | leak-check plumbing | Two docked rings with the rubber seal; МП (between seals) and БП (tunnel); valve block КВД СУ-ОБ, КВД БО-СУ, КСД-СУ, ККС, ККТ; МДДА sensors for КЭИ and telemetry; МВ gauge; caps of КСД СУ and of manual equalisation |
| R6 | same PDF, p. 122, КДУ Fig. 1 (also https://www.kosmonavtika.com/vaisseaux/soyouz/tech/kdu/fig3-2-6.jpg) | as R2; kosmonavtika © | thruster numbering | Side and end views of the ПАО with ДПО-Б 13–26 and ДПО-М 1–12 by plane; source of §2.3 |
| R7 | https://static.righto.com/images/globus-overview/globus-w600.jpg | © K. Shirriff, reference only | Globus ИНК-2С front | Globe under a fixed crosshair in a square bezel; latitude dial at the left, longitude dial on top, light/shadow dial at the bottom, period and landing-angle knobs, orbit counter; EL «Место посадки» lamp at the upper left |
| R8 | https://vk.ru/@6045331-salyut-7 (photos in the article) | © holders, reference only | T-13 equipment | Soyuz T-13 trainer cabin with the big black ВП-1 tube at the right and the two ЛПР-1 eyepieces below it, extra hand controllers lower; ЛПР-1 on a tripod; «Электроника Б3-36» calculator; station seen from T-13 |
| R9 | https://habr.com/ru/articles/401989/ (images) | © holders, reference only | ЛПР-1, trainer | ЛПР-1 photo; trainer photo from A. Kostin's interview where the rangefinder eyepieces can be seen |
| R10 | https://www.kosmonavtika.com/vaisseaux/ssvp/tech/2/2.html (figures) | kosmonavtika ©, reference only | ССВП | Probe-and-drogue drawings, rod head with 4 latches, ring with 8 hook pairs, Progress M-66 approaching Pirs with the rod extended |

## 15. Open questions

1. Igla on Soyuz T: acquisition range, measured quantities and accuracy, and the Soyuz T ВКУ rendezvous format (the TM Ф43/Ф44 are known, T is not).
2. ССВП retraction (стягивание) duration and rod stroke; damper stiffness for a contact model.
3. Station propellant capacity, ОДУ Isp, thruster layout (24 side thrusters) and main-engine nozzle positions.
4. Buffer battery: block capacity (Ah), bus voltage, charge controller logic, array current per wing; the meaning of «блок 800».
5. Orlan-Д/ДМ: reduced-pressure mode, O2 bottle volume and pressure, CO2 cartridge life, sublimator water, chest-panel warnings.
6. Station central-post layout and lettering, and whether a Globus was fitted on Salyut-7.
7. T-13 relative geometry (above/below, out-of-plane) at 7.2 km; exact times of the range calls; station rotation axis and rate on 8 June (K4).
8. θ0 for a Soyuz at the front port (which station azimuth faces Soyuz plane I).
9. Which tracking ships were on station in June–September 1985 and where; minimum elevation used by the КИК for voice.
10. Failure date and cause (K5, K6); start range of the manual approach (K3); КТДУ thrust (K1); ДПО-Б 21/22/25/26 direction (K2).
11. Spin rate used with the Soyuz on 10 June 1985 to light array IV.

## Lab files

Scripts in `/tmp/claude-0/s/134213740655/scratchpad/refs-tools/systems/` (scratch; may be wiped):

- `tle_pick.py`: nearest S13138 set to given UTC dates, with heights and ndot decay.
- `tle_window.py`: all sets within ± N days, mean heights for trends.
- `light_check.mjs`: SGP4 plus Sun; sunrise/sunset and sub-satellite point for one set.
- `vis_check.mjs`: НИП passes, elevation ≥ N°.
- `beta.mjs`: β, day/night split, geodetic height range.
- `h2t.py`, `get.sh`, `wikitext.sh`, `pdfpages.py`, `tx_dump.py`: fetch and text helpers.

Downloads are in `/tmp/claude-0/s/134213740655/scratchpad/refs/systems/`: CrewManual1999.pdf, S13138.txt, igla_antennas_800.jpg, HTML/wiki sources. Rendered manual pages are in `scratchpad/work/soycom_pages/`.
