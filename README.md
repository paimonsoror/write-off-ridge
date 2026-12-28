# Write-Off Ridge

![An insurance adjuster rides a tricycle and fills in a form, unaware of the giant cone about to land on them from a somersaulting ice cream van.](public/assets/social-card.jpg)

Tune a car, launch it down three kilometres of ramps, gaps and concrete pillars, and try to reach the bottom without writing it off. Finishing is hard. Finishing under 5% totaled is something to brag about. Failing should be worth watching again.

Or skip the road: **survival mode** sends you off a ski jump over forty parked cars, fourteen buses, a stranded fishing fleet or a freight train, and counts what you clear.

Or give up on arriving altogether: in a **crash test** you steer through claim forms that multiply the damage, have the best accident you can, and set off the airbag to have it again.

Runs entirely in the browser. No server, no accounts, no downloads.

## Play

Pick a vehicle, change its setup, choose one of seven downhill courses, eight survival jumps or the crash test, and press **Launch**.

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

On a phone, hold it sideways. The gas works itself: the left thumb slides to steer, the right thumb brakes on the road and flicks the car over in the air. In the ball, the wheel and the tire, pushing the right thumb up in the air winds them up, so they bounce on further, and pulling it down stops them sooner. The pause menu has a second way of steering.

- **Seven ways down**, six of them with weather that gets involved:
  - **Write-Off Ridge**: sun, sea and a road nobody maintained
  - **Rainbow's End**: drizzle, ducks and a pot of gold worth hitting
  - **Cold Shoulder Pass**: black ice, avalanches and a palace full of columns
  - **Monsoon Gorge**: the bridge is out, so the flood takes you down
  - **Pea Soup Pass**: fog with sheep in it
  - **Gale Force Bridge**: gusts that move you in mid-air. Watch the windsocks
  - **Lightning Alley**: lightning brings down the signs, and the signs are the ramps
- **Eight cars and six heavies**, from an 80s coupe to a school bus and a fire engine, each with its own interior, engine note and way of falling apart
- **Six rides**: two motorcycles, a quad, two scooters and a tricycle, each with a rider who may not stay on it. The run lasts as long as they keep sliding
- **Eight survival stages**, scored on what you clear, how far you fly, tricks, the landing and what is left of the car
- **A crash test**: three rounds in the same vehicle, one airbag each, and points for everything that goes wrong
- **Setup sliders** for weight, springs, damping, ride height, grip, downforce, chassis strength and crash bounce
- **Mods**: tires, suspension, wings, body kits, exhausts and nitrous. They change how the car drives and sounds, and most of them can be torn off
- **Air control** that levels the car for you, hands it to you, or leaves it to physics
- **Five cameras**, including the driver's seat, and slow-motion replays of your best stunt
- **The look of an animated film**: low sun, deep air and soft shadows, lit differently on every course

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
| `src/track` | The courses: one description each drives both the collision and the scenery |
| `src/weather` | Rain, snow, fog, wind and lightning, and what they do to grip and cars |
| `src/vehicles` | Car models built in code, their interiors, dents, loose panels, smoke and fire. `rides` holds the bikes and their riders |
| `src/mods` | What each part does, how it sounds and when it breaks off |
| `src/look` | How the game is drawn: the animated-film look, plus the older inked style (`?look=a`) |
| `src/stages` | Survival mode: the stages, their scenery and the scoring |
| `src/crash` | Crash tests: the yard, its scenery and the scoring |
| `src/core` | Game loop, cameras, sound, stunts and replays |
| `src/ui` | Garage, dashboard and the damage claim |
| `src/intro` | Loading and title screens |
| `src/phone` | All the screens of the phone version. `src/desktop.ts` starts the other one |
| `src/touch` | Driving with two thumbs |
| `dev` | Test pages for looking at one part at a time (dev server only) |
| `scripts` | Simulated playtests, screenshots and the pre-release check |

There are no model, texture or sound files: cars, scenery, materials and audio are all generated in code. The pictures in `public/assets` are rendered from the game itself.

The page picks the phone version when the main pointer is a finger. Add `?ui=phone` or `?ui=pc` to the address to get either one anywhere.

Useful while developing:

```sh
node scripts/playtest.ts --drivers expert,rookie   # simulated drivers, no browser (add --cars rides for the bikes)
node scripts/stage-playtest.ts                     # the same for the survival stages
node scripts/crash-balance.ts --cars all           # the same for the crash test
node scripts/verify-build.mjs                      # drives every course in a running preview, in Chrome
node scripts/verify-build.mjs http://localhost:4173 fps   # only the frame rate; needs a quiet computer
node scripts/verify-phone.mjs                      # plays the phone version with touches only
```

## Credits

Built with [Three.js](https://threejs.org), [Rapier](https://rapier.rs), [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com), and the typefaces Overpass and Covered By Your Grace. All cars and companies in the game are fictional.
