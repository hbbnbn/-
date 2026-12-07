/** Физические и астрономические постоянные. Единицы СИ: метры, килограммы, секунды, радианы. */

export const DEG = Math.PI / 180
export const RAD = 180 / Math.PI
export const TAU = Math.PI * 2

/** Гравитационный параметр Земли, м³/с². */
export const MU_EARTH = 3.986004418e14
/** Экваториальный радиус Земли (WGS-84), м. */
export const R_EARTH_EQ = 6378137.0
/** Полярный радиус Земли (WGS-84), м. */
export const R_EARTH_POLAR = 6356752.3142
/** Средний радиус Земли, м. Используется там, где Земля считается шаром (тень, горизонт). */
export const R_EARTH_MEAN = 6371008.8
/** Вторая зональная гармоника геопотенциала. */
export const J2_EARTH = 1.08262668e-3
/** Сжатие эллипсоида WGS-84. */
export const EARTH_FLATTENING = 1 / 298.257223563

/** Астрономическая единица, м. */
export const AU = 149597870700
/** Радиус Солнца, м. */
export const R_SUN = 6.957e8
/** Радиус Луны, м. */
export const R_MOON = 1.7374e6

export const SECONDS_PER_DAY = 86400
/** Юлианская дата эпохи J2000.0. */
export const JD_J2000 = 2451545.0
