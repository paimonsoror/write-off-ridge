# Write-Off Ridge

![A burning coupe cartwheels down a coast road while a yellow supercar sails over it.](public/assets/social-card.jpg)

Tune a car, launch it down a 3.2 km mountain highway full of ramps, gaps and concrete pillars, and try to reach the bottom without writing it off. Finishing is hard. Finishing under 5% totaled is something to brag about. Failing should be worth watching again.

Runs entirely in the browser. No server, no accounts, no downloads.

## Play

Pick a car, change its setup, press **Launch**.

| Key | On the road | In the air |
|---|---|---|
| `W` `S` / up, down | Throttle, brake | Flip |
| `A` `D` / left, right | Steer | Roll |
| `Space` | Handbrake | Faster tricks |
| `F` | Nitrous, if fitted | Nitrous, unwisely |
| `C` | Next camera | |
| `R` | Restart | |
| `M` | Mute | |
| `Esc` | End the run | |
| `V` | Watch the replay (on the results screen) | |

On your roof? Hold left or right to roll back over.

- **Six cars**, each with its own interior, engine note and way of falling apart
- **Setup sliders** for weight, springs, damping, ride height, grip, downforce, chassis strength and crash bounce
- **Mods**: tires, suspension, wings, body kits, exhausts and nitrous. They change how the car drives and sounds, and most of them can be torn off
- **Air control** that levels the car for you, hands it to you, or leaves it to physics
- **Five cameras**, including the driver's seat, and slow-motion replays of your best stunt
- **A hand-inked look**, with outlines and pen hatching drawn live

On the way: a survival mode (how many parked cars can you clear?) and bikes, a quad, scooters and a tricycle, with riders.

## Run it locally

Needs Node 22.

```sh
npm install
npm run dev       # http://localhost:5173
npm run build     # type-check, then build to dist/
npm run preview   # serve the build on http://localhost:4173
npm test
```

`dist/` is a static site. `vercel.json` is included, and any static host will do.

## How it fits together

| Folder | What's in it |
|---|---|
| `src/shared` | The types and car specs everything else agrees on |
| `src/physics` | Suspension, tires, crashes and damage on top of Rapier, at a fixed 120 Hz |
| `src/track` | The course: one description drives both the collision and the scenery |
| `src/vehicles` | Car models built in code, their interiors, dents, loose panels, smoke and fire. `rides` holds the bikes and riders, not in the game yet |
| `src/mods` | What each part does, how it sounds and when it breaks off |
| `src/look` | The inked, cel-shaded drawing style |
| `src/stages` | Survival mode's stages, not in the game yet |
| `src/core` | Game loop, cameras, sound, stunts and replays |
| `src/ui` | Garage, dashboard and the damage claim |
| `src/intro` | Loading and title screens |
| `dev` | Test pages for looking at one part at a time (dev server only) |
| `scripts` | Simulated playtests, screenshots and the pre-release check |

There are no model, texture or sound files: cars, scenery, materials and audio are all generated in code. The pictures in `public/assets` are rendered from the game itself.

Useful while developing:

```sh
node scripts/playtest.ts --drivers expert,rookie   # simulated drivers, no browser
node scripts/verify-build.mjs                      # checks a running preview in Chrome
```

## Credits

Built with [Three.js](https://threejs.org), [Rapier](https://rapier.rs), [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com), and the typefaces Overpass and Covered By Your Grace. All cars and companies in the game are fictional.
