import { perfect } from '../src/sim/track.ts';

/** The film shot, thrown a little too hard, too soft, too flat and too high. */
export const spray = Array.from({ length: 260 }, (_, i) => ({ ...perfect, vu: perfect.vu + ((i % 26) - 13) * 0.03, vv: perfect.vv + (Math.floor(i / 26) - 5) * 0.09 }));
