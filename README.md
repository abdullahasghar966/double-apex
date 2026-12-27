# Double Apex

**Draw one line. A Formula 1 car drives it. Then a basketball flies it.**

A racing line through a corner and the arc of a jump shot are the same curve. This is a playable proof. You draw a single stroke from gate to gate. The car takes all of it against the clock, the world turns 90°, and the ball leaves from where you started and peaks where your line peaks.

The two sports want different things. The fastest legal line takes 2.266 s and throws the ball 1.2 m past the rim. The best line found that also scores takes 2.354 s. That is the target.

## What to look at

- **The quarter turn.** Seen from above, the curve lies on the road. Seen from the side, it hangs in the air. The camera turns with the plane of the curve, so on screen the line never moves; the arena swings around it. ([`src/app/camera.ts`](src/app/camera.ts))
- **The maths is real.** A textbook 51.5° three-pointer, laid flat at 1:10, enters the corner wide, brushes the inside kerb and leaves wide. The corner was solved to fit the shot, not drawn by eye. ([`scripts/fit-corner.ts`](scripts/fit-corner.ts))
- **Both are slowest at the apex.** The speed traces in the film come straight from the two simulations.
- **No asset files.** Car, ball, net, hoop, hardwood, crowd and every sound are generated in code. The page loads a script and two typefaces.

## How it works

| Part | Approach |
| --- | --- |
| Car | Quasi-steady-state lap simulation: grip-limited speed from curvature with downforce, then a forward pass for traction and power and a backward pass for braking. [`src/sim/car.ts`](src/sim/car.ts) |
| Ball | Fixed-step flight with rim, glass, net and floor contacts. A near miss has half its error forgiven. [`src/sim/shot.ts`](src/sim/shot.ts) |
| Target times | Multi-start coordinate search over 11 offsets across the road, under the same track limits as the player. [`scripts/fit-ideal.ts`](scripts/fit-ideal.ts) |
| Floor | All markings are geometry sharing one shader. Layers are drawn top first behind a stencil, so each pixel is shaded once. [`src/world/paint.ts`](src/world/paint.ts) |
| Reflections | One mirrored pass at reduced size, softened by mip level. [`src/world/mirror.ts`](src/world/mirror.ts) |
| Car model | Lofted from cross-sections, livery painted in object space. [`src/world/car.ts`](src/world/car.ts) |

It renders only when something moves, redraws shadows only when a caster moves, and lowers its resolution if frames run long.

**Accessibility.** The game can be played from the keyboard with sliders. With reduced motion on, camera moves become cuts. Sound is off until you turn it on.

## Run it

```sh
npm install
npm run dev
npm test
```

Three.js, TypeScript and Vite. No UI or animation libraries.

---

An independent piece. Not affiliated with or endorsed by the NBA or Formula 1.
Typefaces: Anybody and Archivo, both under the SIL Open Font License.
