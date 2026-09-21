# The Long Transept — a dark-fantasy 3D scene

A playable, real-time 3D scene: a solitary hooded figure carrying a small flame
through a ruined Gothic passage of towering arches, carved guardian statues,
hanging chains and layered mist.

Everything here — geometry, textures, animation, cloth, particles, lighting — is
generated procedurally at load time from code in this repository. There are no
downloaded models, no image files and no third-party runtime dependencies.

---

## 1. Read this first: what this is, and what it is not

The brief asked for Unreal Engine 5, or failing that another installed engine.
**No game engine was available in this environment, and none could be installed.**
That is not a preference — it was verified:

| Target | Status in this environment |
|---|---|
| Unreal Engine 5 | not installed |
| Blender (for asset prep) | not installed; `download.blender.org` → **HTTP 403** |
| Godot / Unity | not installed; `github.com/.../releases` → **HTTP 403** |
| npm registry (e.g. three.js) | **HTTP 403** — "forbidden by your security policy" |
| PyPI | **HTTP 403** — no distributions reachable |
| GPU | none — no `/dev/dri`, no `nvidia-smi` |

The egress proxy logged the denial directly:
`connect_rejected — gateway answered 403 to CONNECT — download.blender.org:443`.

The only 3D-capable runtime physically present was **Chromium's WebGL2 stack**.
So this scene is a **renderer written from scratch in WebGL2 and GLSL ES 3.00** —
custom PBR shading, cascaded-free shadow mapping, skeletal animation, a cloth
solver, a particle system and a post-processing chain. Because npm was also
blocked, even three.js was unavailable, so the renderer, math library, mesh
tooling, marching-tetrahedra polygoniser and PNG encoder are all hand-written.

**This runs in a browser.** That was flagged before any code was written rather
than substituted silently. It is a real 3D engine driving a real 3D scene, not a
video or a page mocked up to look like one — but if you need a UE5 project
specifically, this environment cannot produce one and you will need a machine
with UE5 and a GPU.

**No reference video reached this environment.** The filesystem was searched and
no media was attached. As instructed, this was raised rather than invented
around; you chose to proceed from the written description, so the composition,
proportions and colour script follow the brief's *Reference Appearance*
paragraph. Expect this to differ from your video in specifics — see §8.

---

## 2. Running it

No build step and no dependencies. Serve the folder over HTTP (ES modules will
not load from `file://`) and open it:

```bash
cd dark-fantasy-scene
python3 tools/serve.py 8099
# then open http://127.0.0.1:8099/index.html
```

Any static server works; `npx serve`, `python3 -m http.server` etc. are fine.

Requires a **WebGL2** browser. First load takes roughly 10–25 seconds: the
statues, capitals and the figure are sculpted as signed-distance fields and
polygonised on the fly, and the material textures are synthesised from noise.
A progress bar reports each stage.

### URL parameters

| Parameter | Values | Meaning |
|---|---|---|
| `quality` | `low` `medium` `high` `ultra` | preset (default `high`) |
| `mode` | `play` `cinematic` | start mode (default `play`) |
| `framing` | `wide` `vertical` | 16:9 or 9:16 (default `wide`) |
| `hud` | `0` `1` | hide/show the on-screen legend |

Example: `index.html?quality=medium&mode=cinematic&framing=vertical&hud=0`

### Controls

| Key | Action |
|---|---|
| `W A S D` | move (camera-relative) |
| `Shift` | slower, more deliberate walk |
| Mouse | third-person look (click to capture the pointer) |
| Wheel | dolly the camera in/out |
| `C` | toggle the cinematic |
| `V` | toggle vertical (9:16) / widescreen (16:9) framing |
| `H` | hide the HUD — **clean capture mode** |
| `F3` | performance overlay (separate from the HUD toggle) |
| `1` `2` `3` `4` | quality: low / medium / high / ultra |
| `F` | free-fly camera (inspect the level) |
| `R` | reset the figure to its start position |

---

## 3. What is in the scene

**Architecture.** Seven bays of a ruined Gothic passage on a modular kit:
compound piers with moulded plinths, entasis-swelled engaged shafts and annulets;
foliate capitals sculpted as SDFs; two-centred (equilateral) pointed arches built
from individual voussoir stones with layered archivolt mouldings; diagonal and
transverse vault ribs with fragments of surviving webbing; coursed ashlar walls
with tight bed joints, a solid backing and a ragged collapsing crest; a
terminating wall pierced by a broken tracery window that motivates the cold key
light. Arch apex sits at **13.26 m** against a **1.80 m** figure — the scale
contrast that makes the character feel small is geometric, not a camera trick.

**Statues.** Two distinct sculpts, neither a primitive:
a crouching winged grotesque (hunched shoulders, folded wings with finger struts
and a thin membrane, horns, splayed claws, curled tail, dorsal spines) and a
hooded mourner sentinel (deep cowl, crossed forearms, hanging sleeves, pooled
hem). Both are modelled as signed-distance fields and polygonised into real
meshes, then eroded, chipped and instanced with per-instance damage seeds.

**The figure.** A hooded robe — see §5.

**Dressing.** Individually broken rubble chunks (icosphere + layered erosion +
a fracture plane), fallen voussoirs and column drums, worn flagstones, and real
interlocking chain links swept along a numerically solved catenary.

---

## 4. Rendering

Forward renderer, HDR throughout:

1. **Shadow pass** — depth-only, front-face culled to limit peter-panning,
   with a slope-scaled bias and 3×3 PCF via a hardware comparison sampler.
2. **Scene pass** — Cook–Torrance GGX specular + Lambert diffuse. Three light
   terms: a cold blue-green key down the passage (shadowed), an unshadowed cool
   bounce fill, and the warm flame as a point light with inverse-square falloff
   and a soft range cutoff. Hemisphere ambient modulated by baked cavity
   occlusion.
3. **Materials** — world-space **triplanar** projection at two incommensurate
   scales, so there are no UV seams on procedural geometry and no visible tiling.
   Tangent-space normals are blended with the whiteout method. Albedo carries
   roughness in its alpha channel.
4. **Atmosphere** — height fog integrated analytically along the view ray, with
   sinusoidal banding so it reads as *layered* mist rather than uniform haze, and
   a cooler, denser tone low down where mist pools.
5. **Particles** — additive billboards: flame tongues, rising embers that cool
   from white-hot to dull red, and drifting dust through the whole volume.
6. **Post** — soft-knee bright pass, separable Gaussian bloom at half
   resolution, ACES filmic tonemap, restrained saturation, vignette, and film
   grain that also dithers the fog gradients against banding.

---

## 5. The character

**Rig.** 26 bones. The mesh binds in a **32° A-pose**, not with the arms down:
with the arms hanging, the wrist bones run within centimetres of the hips and
capture torso vertices, which tears the robe apart when the arm moves.

**Deformation — deliberately not one skinned blob.** Linear-blend skinning of a
single sculpted mass melts at the shoulders and cowl, so the figure is split:

* **Torso, mantle and cowl** — one SDF sculpt, skinned with weights that vary
  **only with height**. Neighbouring vertices therefore always get near-identical
  weights and the mesh cannot tear. Measured worst-case edge stretch under a full
  walk cycle with the flame arm raised: **1.12×** (an earlier all-in-one skinned
  version measured 201×).
* **Sleeves** — *not* skinned. Re-swept every frame along the live shoulder →
  elbow → wrist → hand chain with parallel-transport frames, so the elbow never
  collapses. 440 triangles; negligible cost.
* **Hands and boots** — rigid attachments riding a single bone.
* **Skirt** — simulated, see below.

**Cloth (this is a real simulation, not a rigged approximation).** The robe below
the waist is a 38 × 20 position-based Verlet cloth: 760 particles and 4,370
structural, shear and bend constraints, pinned to a waist ring driven by the
pelvis, relaxed over 4–9 iterations depending on quality, and collided each
iteration against the leg and pelvis bones as capsules plus the ground. It
carries inverse-mass weighting, so a constraint against a pinned particle applies
its full correction to the free end — splitting it 50/50 makes the skirt fall
metres behind a walking figure. Cost: **~2.9 ms/step**. Wind adds a slow gust.
The rigid garment and the cloth overlap by a few centimetres so no seam shows.

**Locomotion, and why the feet do not slide.** Sliding is removed structurally,
not masked:

* the gait phase advances with **distance travelled**, not time, so stride
  length always matches speed;
* each foot is **two-bone IK'd to a world-space plant position that is frozen for
  the entire stance phase**, so a planted foot cannot move relative to the ground;
* the pelvis is settled 7.6 cm so the knee never locks straight — otherwise the
  IK target sits outside leg reach and the foot floats short of the floor.

Measured over 1,200 frames of walking:

| Gait speed | Median slide while planted | Worst single frame | Ground penetration |
|---|---|---|---|
| 0.65 m/s | 4.5e-7 m/s | 0.032 m/s | 0 frames |
| 1.05 m/s | 4.5e-7 m/s | 0.070 m/s | 0 frames |
| 1.60 m/s | 4.5e-7 m/s | 0.086 m/s | 0 frames |

Median slide is floating-point noise. The worst-case figure is a single frame at
footfall as the plant target commits — about 1.2 mm of movement. Successive
footfall spacing is exactly 1.040 m every step, matching 2 × stride.

**Motion set.** Idle (breathing, drift, weight settle), slow deliberate walk
(pelvis bob, lateral weight shift, chest counter-rotation against the pelvis,
heel-strike-to-toe-off ankle roll), stopping, turning (rate-limited, with a lean),
and raising the flame-bearing hand — driven by arm IK to a world target so the
flame lands exactly where intended, with a slow living drift while held. All
transitions are continuous blends of the same parameters; there are no clip
boundaries to pop.

**The flame** is parented just beyond the cupped hand. It drives a real point
light, so it lights the figure's own fabric, the nearby stone and the floor, and
its intensity flickers on layered incommensurate frequencies (never a visible
sine).

---

## 6. Quality settings

There are two tiers of quality, and it matters which is which:

**Runtime** — keys `1`–`4` change these live, with no reload:
render scale, shadow map size, bloom iterations, cloth solver iterations.

**Load-time (asset) quality** — set only by the `quality` URL parameter, because
the statues, capitals and the figure are polygonised from SDFs during loading:
SDF voxel sizes, statue LOD, particle capacities, rubble and chain density.
Pressing `1`–`4` does **not** re-sculpt the geometry; reload with
`?quality=low` (etc.) to change it.

| Preset | Render scale | Shadow map | Statue voxel | Cloth iters | Scene triangles (at load) |
|---|---|---|---|---|---|
| low | 0.62x | 1024 | 0.072 | 4 | 0.53 M |
| medium | 0.80x | 1536 | 0.058 | 5 | 0.67 M |
| high | 1.00x | 2048 | 0.044 | 7 | 0.99 M |
| ultra | 1.00x | 3072 | 0.034 | 9 | 1.64 M |

(Totals are measured, scene plus figure plus cloth, not estimated.)

Statues and capitals are instanced, so their cost multiplies by placement count.
Two LODs are built per statue and instances beyond 13.5 m from the play area take
the coarse one — this alone cut the medium preset from 1.32 M to 0.67 M triangles.

## 7. Performance — measured, not estimated

Measured with `tools/benchmark.mjs`, which forces the GPU to finish (via
`readPixels`) before timing, so the numbers are not queue-depth illusions.
The scene was loaded at `quality=low`, then the runtime presets were switched,
which is why the triangle count is constant across rows — it isolates the cost
of render scale and shadow resolution.

**Important:** this environment has **no GPU**. Chromium falls back to
**SwiftShader**, a CPU software rasteriser. These numbers therefore measure
software rasterisation on 4 cores, not the renderer's behaviour on real hardware.

| Preset | Render target | Triangles | Draws | CPU sim | GPU draw | Total | FPS |
|---|---|---|---|---|---|---|---|
| low | 794x446 | 531 k | 44 | 2.64 ms | 1367 ms | 1370 ms | 0.73 |
| medium | 1024x576 | 531 k | 44 | 2.90 ms | 2023 ms | 2026 ms | 0.49 |
| high | 1280x720 | 531 k | 44 | 3.73 ms | 2859 ms | 2863 ms | 0.35 |
| ultra | 1280x720 | 531 k | 44 | 4.49 ms | 2918 ms | 2922 ms | 0.34 |

The meaningful result is the split. **CPU simulation — the whole cloth solve,
skeletal animation, foot IK, sleeve re-sweep and all three particle systems —
costs 2.6–4.5 ms per frame**, so the simulation side alone would sustain
roughly 220–380 fps. The remaining ~99.9% is SwiftShader filling pixels, and it
scales with resolution (2.6x the pixels -> 2.09x the time), which is the
signature of a fill-rate-bound software rasteriser. On any real GPU the draw
cost collapses and the scene should run comfortably at high frame rates.

**This has not been verified on real GPU hardware**, because none was available
here. Treat the GPU projection as a projection, and the CPU figures as measured.
The cloth solver is the largest single CPU cost (~2.9 ms at 760 particles and
4,370 constraints); dropping to `low` cloth iterations roughly halves it.

## 8. Honest differences from the brief

* **Not Unreal Engine 5, and browser-based.** Forced by the environment (§1),
  disclosed before implementation rather than substituted quietly.
* **No reference video was received**, so composition, proportions and colour
  balance follow the written description. Specific camera angles, the exact
  architecture silhouette and the character's precise costume will differ from
  your footage. Send key frames and these are all tunable — camera path in
  `src/game/cinematic.js`, colour script in the `LOOK` object in
  `src/render/renderer.js`.
* **No GPU verification.** Every image in `capture/` was rendered through
  SwiftShader. Anti-aliasing is limited (there is no MSAA; the post chain does
  not include TAA or FXAA), so captures show more edge crawl than GPU output would.
* **Performance on real hardware is projected, not measured.**
* **Face is never shown.** The cowl is modelled as a hollow shell with a
  recessed head so the face stays in shadow, as described. This is a deliberate
  reading of the brief, not an omission.
* **Shadows are a single map**, not cascaded. Fine at this scene's scale, but
  contact shadows soften at the far end of the passage.
* **No SSAO.** Occlusion is baked per-vertex as a cavity term plus
  material-level weathering. Screen-space AO was skipped because it would have
  cost more than it returned on a software rasteriser.
* **The aisle arcades are sparsely dressed** compared with the central passage,
  which is where detail was concentrated per the brief's "one compact, highly
  detailed environment".

---

## 9. What is in `capture/`

Everything here was rendered by `tools/capture.mjs` through headless Chromium in
this environment, with the HUD hidden. No frame was retouched.

| Path | What |
|---|---|
| `capture/wide/*.png` | 1280x720, quality `high` — four points along the cinematic plus a close view of a guardian statue |
| `capture/vertical/*.png` | 720x1280, quality `high` — the same beats in the reference's vertical framing |
| `capture/cinematic-vertical.webm` | the full 13 s cinematic, 540x960 at 24 fps, quality `medium` (VP8) |
| `capture/*/stats.json` | triangle counts and render target for that capture |

The raw frame sequence is gitignored (regenerate with
`tools/capture.mjs --mode cinematic`, then `tools/encode-video.sh`).

Capture is **offline and deterministic**: frames are produced at a fixed
timestep via `window.__scene.renderCinematicFrame(t)`, so the result is
correctly paced at 24 fps no matter how long each frame took to rasterise. On
this machine each 540x960 frame took about 4.5 s (SwiftShader, plus PNG
encoding), so the 312-frame cinematic takes roughly 23 minutes to capture here.

Reproduce:

```bash
python3 tools/serve.py 8099 &
node tools/capture.mjs --mode stills --quality high --framing vertical \
  --width 720 --height 1280 --out ./capture/vertical
node tools/capture.mjs --mode cinematic --quality medium --framing vertical \
  --width 540 --height 960 --fps 24 --out ./capture/cinematic-vertical
bash tools/encode-video.sh ./capture/cinematic-vertical/frames \
  ./capture/cinematic-vertical.mp4 24
```

---

## 10. Tests

`node tools/functional-test.mjs` drives the built scene in headless Chromium and
checks the playable claims rather than asserting them. All 10 pass:

```
PASS  W key moves the figure                     travelled 3.54 m
PASS  outer wall blocks the figure               stopped at x=7.06 (wall face 7.40, radius 0.34)
PASS  pier blocks the figure                     stopped 1.53 m from centre (1.19 + 0.34)
PASS  no ground penetration                      lowest point y=0.0060
PASS  vertical / widescreen framing              wide 620x349, vertical 244x434
PASS  quality presets change render scale        low 198x112 ... high 320x180
PASS  cinematic is 10-15 s                       13s
PASS  cinematic moves the figure down the passage z 6.0 -> -0.1 -> -6.5
PASS  HUD toggles for clean capture
PASS  performance overlay is independent of HUD
```

The two collision results land on their predicted values exactly, which is the
point of stating the arithmetic in the assertion.

`node tools/build-test.mjs` separately builds all four quality presets in Node
with no browser. It exists because a single-quality smoke test never exercises
the other presets: `ultra` used to throw during scene build, since a density
multiplier above 1.0 indexed past the end of a placement list.

---

## 11. Asset attribution and licensing

**No third-party assets are used.** Nothing was downloaded, purchased, or
imported. Every mesh, texture, animation and shader in this project is generated
by code in this repository:

| Asset | Source | Licence |
|---|---|---|
| All geometry (architecture, statues, character, rubble, chains) | procedural — `src/geom/`, `src/char/` | this repository |
| All textures (stone, fabric, iron, spark, noise) | synthesised from Perlin/worley noise — `src/assets/textures.js` | this repository |
| All animation | procedural — `src/char/anim.js` | this repository |
| All shaders | hand-written GLSL — `src/render/shaders.js` | this repository |
| Maths, mesh tooling, polygoniser, PNG encoder | hand-written — `src/core/`, `src/geom/`, `tools/png.js` | this repository |

The only external tools used are **Chromium** (rendering), **Playwright**
(headless capture; dev-only) and **ffmpeg** (video encoding; dev-only). None ship
in the runtime.

---

## 12. Layout

```
dark-fantasy-scene/
  index.html                 entry point + HUD
  src/
    core/      math.js noise.js gl.js
    geom/      builder.js sdf.js polygonize.js architecture.js statue.js scene.js
    char/      skeleton.js mesh.js parts.js anim.js cloth.js
    render/    shaders.js renderer.js
    fx/        particles.js
    game/      camera.js collision.js cinematic.js
    assets/    textures.js
    main.js
  tools/
    serve.py               static server
    capture.mjs            headless stills + cinematic frame sequence
    benchmark.mjs          measured performance
    inspect-char.mjs       in-engine character close-ups
    encode-video.sh        frames -> mp4
    png.js                 dependency-free PNG encoder
    mesh-preview.mjs       offline CPU rasteriser (development aid)
    sdf-preview.mjs        offline CPU raymarcher (development aid)
  capture/                 rendered output
```

The two `*-preview` tools are offline CPU renderers written to inspect geometry
during development without a GPU. They are development aids, not part of the
runtime.
