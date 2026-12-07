/**
 * Набор процедурного моделирования: сетки, профили, тела вращения и протяжки, контуры и плиты,
 * оболочки и гнутые листы, трубы и жгуты, фермы, шум и деформации, мелкая фурнитура.
 * Справочник — docs/kit.md. Внутренние модули check.ts и loop.ts наружу не выдаются.
 */
export * from './tess'
export * from './mesh'
export * from './profile'
export * from './lathe'
export * from './sweep'
export * from './primitives'
export * from './toThree'
export * from './contour'
export * from './plate'
export * from './shell'
export * from './path'
export * from './lattice'
export * from './noise'
export * from './deform'
export * from './hardware'
