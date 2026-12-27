# Double Apex

**Draw one line. A Formula 1 car drives it. Then a basketball flies it.**

A racing line through a corner and the arc of a jump shot are the same curve. This is a playable proof. You draw a single stroke from gate to gate. The car takes all of it against the clock, the world turns 90°, and the ball rides your line on the way up, lets go, and flies on its own momentum over the peak you drew.

The two sports want different things. The fastest legal line takes 2.192 s and throws the ball 75 cm past the rim. The best line found that also scores takes 2.270 s. That is the target.

## What to look at

- **The quarter turn.** Seen from above, the curve lies on the road. Seen from the side, it hangs in the air. The camera turns with the plane of the curve, so on screen the line never moves; the arena swings around it. ([`src/app/camera.ts`](src/app/camera.ts))
- **The maths is real.** A textbook 51.5° three-pointer, laid flat at 1:10, enters the corner wide, brushes the inside kerb and leaves wide. The corner was solved to fit the shot, not drawn by eye. ([`scripts/fit-corner.ts`](scripts/fit-corner.ts))
- **Both are slowest at the apex.** The speed traces in the film come straight from the two simulations.
- **Made from scratch.** Car, ball, net, hoop, hardwood, crowd and every sound come from code in this repo. No stock models, photographs, textures or recordings.

## The loading page

A car circles a ring with a ball bouncing in the middle. The line behind the car is real progress: most of it is bytes received, the rest is parts of the arena built. When it closes, the ring tips up and becomes the rim, the ball drops through, and the page opens through the hoop. It is inline in the page and weighs a few kilobytes, repeat visitors skip the ending, and if a file fails it says so and offers a reload. ([`src/boot.ts`](src/boot.ts))

## How it works

| Part | Approach |
| --- | --- |
| Car handling | Quasi-steady-state lap simulation: grip-limited speed from curvature with downforce, then a forward pass for traction and power and a backward pass for braking. [`src/sim/car.ts`](src/sim/car.ts) |
| Release | From any point on the climb exactly one throw passes through the top of the drawn line. The ball lets go where that throw points most nearly along the line, so it leaves without a kink. [`src/sim/throw.ts`](src/sim/throw.ts) |
| Aim | The rim, laid flat, sits on the road at the last gate. Finishing there shoots straight; wide of it sends the ball left, tight of it right, and off-centre hits kick off the ring to that side. [`src/sim/throw.ts`](src/sim/throw.ts) |
| Ball flight | Rigid-body flight at 1,920 steps a second with a regulation ring, ball and glass. Contacts are resolved at the true nearest point with energy loss and friction against the ball's spin, so swishes, rattles, banks and rim-outs all come out of the simulation. After release there is no steering, no assist and no randomness; air resistance is left out. Tuned with [`scripts/tune-shot.ts`](scripts/tune-shot.ts). [`src/sim/shot.ts`](src/sim/shot.ts) |
| Net | 84 weighted knots joined by cords that can go slack but not stretch. Cords and ball push on each other through contact and friction, so the net opens, bags, whips and slows the ball without any animation. The breakaway ring dips on its hinge and shakes the net with it. Tuned with [`scripts/tune-net.ts`](scripts/tune-net.ts). [`src/sim/net.ts`](src/sim/net.ts) |
| Target times | Multi-start coordinate search over 11 offsets across the road, under the same track limits as the player. [`scripts/fit-ideal.ts`](scripts/fit-ideal.ts) |
| Floor | All markings are geometry sharing one shader. Layers are drawn top first behind a stencil, so each pixel is shaded once. [`src/world/paint.ts`](src/world/paint.ts) |
| Reflections | One mirrored pass at reduced size, softened by mip level. [`src/world/mirror.ts`](src/world/mirror.ts) |
| Car model | Lofted from cross-sections. Metallic flake, twill carbon, panel gaps and lettering are computed in object space. Occlusion is ray traced offline, per vertex. [`src/world/car.ts`](src/world/car.ts), [`scripts/bake-car-ao.ts`](scripts/bake-car-ao.ts) |
| Ball | Moulded pebbles and rolled-in channels as real surface slope, not a picture. [`src/world/hoop.ts`](src/world/hoop.ts) |
| Crowd | Seventy-two people sculpted as distance fields, each with their own build, face, hair, clothes and pose, lit by the arena rig and rendered once to a 280 KB sheet. Thirteen thousand of them sit in the stands as upright cards that turn to the camera, in one draw. [`scripts/crowd.ts`](scripts/crowd.ts), [`src/world/people.ts`](src/world/people.ts) |
| Lens | Linear light, bloom, grading, grain and a post-process edge filter. Fast machines get 4x multisampling. [`src/world/lens.ts`](src/world/lens.ts) |

It renders only when something moves. Reflections and shadows take alternate frames, so no single frame carries both. Every camera setup is visited once behind the loading page, so nothing is prepared mid-scroll. A governor holds the frame rate and lets resolution give way instead, by drawing into a smaller corner of the same buffers, which costs nothing to change.

**Accessibility.** The game can be played from the keyboard with sliders. With reduced motion on, camera moves become cuts. Sound is off until you turn it on.

## Run it

```sh
npm install
npm run dev
npm test
```

To rebuild the baked pieces: `npm run bake` for the car's occlusion, and open `/scripts/crowd.html` while the dev server runs for the crowd.

Three.js, TypeScript and Vite. No UI or animation libraries.

---

Designed and built by [Abdullah Asghar](https://github.com/abdullahasghar966). Live at [double-apex.vercel.app](https://double-apex.vercel.app).

An independent piece. Not affiliated with or endorsed by the NBA or Formula 1.
Typefaces: Anybody and Archivo, both under the SIL Open Font License.
