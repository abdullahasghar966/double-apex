/** Regulation sizes in metres, on the plane (u, v): u runs from the shooter to the rim, v is height. */
export type P = { u: number; v: number };

export const RIM: P = { u: 3.62, v: 3.05 };
/** Regulation ring: 45.72 cm across the inside, bent from 5/8-inch rod, 3.05 m up. */
export const RIM_R = 0.2286;
export const WIRE_R = 0.0079;
/** Size 7: 74.9 cm around, 23.8 cm across. */
export const BALL_R = 0.1192;
