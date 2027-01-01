# 3D models on the GPU box, always animated

Alex, 2026-12-29: *"wanna start the 3d model generation? and we need to add animation to its generation, it's not fun to have the 3d model not come with animation. Even if it's inanimate, there should be an animation to some effect right?"*

**State, 2026-12-30: built, installed on the box, four samples made. Off.** The game still makes 3D models with Meshy and nothing in the game asks the box for one. The worker refuses the recipe until the box is given `MODEL3D_DIR`; the box does not have it. The operator's page has a 3D mode that will work once it does ([turning it on](#turning-it-on)).

## What a job does

`POST /jobs { recipe: "model3d", inputs: { prompt, seed?, motion?, rig? } }` returns a GLB with two animation clips: `idle`, and `talk` (see "Speaking" below).

| Step | What | Where |
|---|---|---|
| 1 | The prompt becomes a reference picture: one object, plain white background, three-quarter view | the `z-image-turbo` recipe, with the words in `recipes/model3d.json` put around the prompt |
| 2 | The picture becomes a textured mesh, about 40,000 triangles, a 1024 texture | TRELLIS-image-large, run by `model3d/shape.py` as its own process |
| 3 | Creatures and characters get a skeleton and skin weights | SkinTokens (TokenRig), as its own process |
| 4 | Every model gets its `idle` clip, as plain glTF keyframes | `src/animate.ts`, no GPU |

- **Ambient idle, for things.** Eight clips that mix: `bob`, `spin`, `sway`, `pulse`, `breathe`, `wobble`, `rattle`, `flicker`. The whole model moves about a pivot: the base (a tree sways from its foot), the top (a lantern swings from its hook) or the centre (a crystal floats). `flicker` is a quick irregular change of size, not of light: glTF's core format cannot animate a material.
- **Skeletal idle, for rigged models.** Written for whatever skeleton comes back: the trunk breathes, every chain off it (head, tail, arms, ears) sways with the phase running down the chain, and chains that reach the ground are left almost still so feet do not slide.
- **Which one:** `src/motion.ts`, plain rules on the prompt's words, first match wins (a "wizard's lantern" is a lantern; a "fox statue" is a statue). A caller can say `motion: "sway+flicker@top"` and `rig: "on" | "off"`. No model call is made for this.
- **The fallback.** A rig is used only if `rigLooksSane` passes it: 4 to 256 bones, weights that add up, at least three bones that move something, no single bone holding nearly everything, a skeleton about the size of the mesh. Otherwise, or if the rigger fails, the model gets the ambient clip and the job's `detail.rig` says why.
- **The card.** ComfyUI lets go of its weights and the judge is stopped for steps 2 and 3, then started again (the worker's user may run exactly those two `systemctl` commands). An 18+ picture asked for during a 3D job is refused by the box, which is the safe failure.
- **Speaking: the `talk` clip (Alex, 2026-12-31: "is there a way to provide speaking animation by default for humanoid and mammal like creatures?", then "we don't need lip sync for our needs").** Every model carries a second clip, `talk`, 3 seconds, looping. It is body movement, not lip sync. On a skeleton: the head nods, turns and tilts, the chest leans a little, arms or a tail gesture out of step with one another, and chains that reach the ground stay out of the clip, so feet stay planted. The bones have no names, so the head is found by shape: the chain off the trunk that is not a leg and sits highest, furthest forward (models face +Z) and nearest the middle. With no skeleton the whole thing swells and tips about the same pivot its idle uses.
  - **How to play it.** The clip starts and ends on the rest pose and is only a swing about rest, so it goes **on top of** `idle`, not instead of it, with its weight following the voice: take the loudness of the speech audio (RMS over about 50 ms), scale it to 0..1, smooth it (quick to rise, slow to fall) and use that as the clip's weight; in a pause it falls to 0 and only `idle` is left. In three.js, which the game uses: `AnimationUtils.makeClipAdditive(talk)`, then `mixer.clipAction(talk)` with `blendMode = AdditiveAnimationBlendMode`, `play()` once, and `setEffectiveWeight(loudness)` each frame. The operator page's "Talk" button does exactly this with a made-up loudness (about four syllables a second, a breath between phrases). **The game is not wired to it.**
  - **Checked, bluntly (2027-01-01, in a cloud container, no GPU box):** the head finder and the clip were run on four public rigged models (Khronos's Fox, CesiumMan, RiggedFigure, BrainStem) and filmed in headless Chrome through the page's own talk code. The neck was found on all four. The fox reads well: the head nods with the rhythm and the tail answers. The person reads as someone speaking with small emphasis: head and forearms move, but it is subtle, closer to "listening and nodding" than to acting. **Not done:** our own fox and wizard were not re-baked (their files could not be brought to the container), no job was run on the box, and the deployed page was not opened at phone sizes. `npx tsx src/rebake.ts in.glb out.glb` re-bakes a saved model.
- **Nothing is kept.** The picture and the meshes live in a temporary folder that is removed when the job ends. The log line carries the id, seconds, sizes and which idle, never the prompt.

## What was installed, and each licence

Read from each project's own repository and model card on 2026-12-29.

| Piece | Version | Licence | Note |
|---|---|---|---|
| TRELLIS-image-large (Microsoft) | code `193e050`, weights revision `25e0d31` | MIT | 3.0 GB of weights on disk. Its radiance-field decoder is not loaded |
| DINOv2 ViT-L/14 with registers (Meta) | code `7764ea0` | Apache-2.0 | how TRELLIS reads the picture |
| U-2-Net, through rembg | | Apache-2.0, rembg MIT | cuts the object out of the background |
| FlexiCubes (inside TRELLIS) | `815e075` | Apache-2.0 | |
| spconv, xformers, xatlas, fast-simplification, trimesh, utils3d, SciPy, OpenCV | | Apache-2.0, BSD, MIT | |
| SkinTokens / TokenRig (VAST) | code `273b691`, weights revision `79736ca` | MIT | 1.6 GB. Needs Qwen3-0.6B's config (Apache-2.0), no weights |
| Blender as a Python module (`bpy` 5.0) | | GPL | SkinTokens reads and writes meshes with it, in its own process. Same footing as ComfyUI: we run it, we do not link or ship it |
| flash-attn | 2.8.3, the project's own wheel | BSD-3 | |
| Khronos glTF validator | test only | Apache-2.0 | |

Every weight file is in `models.json` with its SHA-256, was fetched and matched on the box, and is in our bucket. `box/setup-model3d.sh` installs all of it; nothing is compiled.

**Left out on purpose:**

- **TRELLIS.2** (Microsoft, MIT) was the first choice and is not usable under our rule. Its picture encoder is DINOv3, which is under Meta's own DINOv3 licence and is gated on Hugging Face (someone must accept the terms with an account). Its GLB export imports nvdiffrast, whose licence says research or evaluation only. And its README asks for at least 24 GB; the A10G has 23.
- **nvdiffrast and diff-gaussian-rasterization.** TRELLIS v1's own export also needs both (NVIDIA's and Inria's licences: research only). Neither is installed. `model3d/shape.py` paints the texture itself: each texel takes the colour of the model's own coloured points nearest to its place on the surface. Every piece that runs is MIT, Apache-2.0 or BSD.
- **kaolin, open3d, plyfile**: TRELLIS imports them for things this path never calls; `shape.py` gives the import a stand-in.
- **Tencent Hunyuan3D**: its licence.

**For Counsel:** SkinTokens' model card says it was trained on ArticulationXL 2.0, VRoid Hub and ModelsResource. The licence on the weights is MIT; where the training models came from is a separate question. **UniRig** (the same lab's earlier model, MIT, about 8 GB) is the alternative: its public checkpoint is trained on Articulation-XL 2.0 only. It takes three commands instead of one and was not installed.

## Measured, 2026-12-30, on the A10G

Four jobs through the worker, seed 7, one after another. The GLBs and a moving capture of each are in Alex's Drive (`aweborn/3d-test-2026-12-29`), not here.

| | lantern | crystal | fox | wizard |
|---|---|---|---|---|
| Prompt | a hanging iron lantern with warm amber glass panes and a ring on top | a floating blue crystal shard with glowing facets | a red fox with a bushy white-tipped tail | an old wizard in long blue robes and a pointed hat, holding a wooden staff |
| Picture | 85 s | 85 s | 92 s | 92 s |
| Mesh and texture | 65 s | 65 s | 62 s | 57 s |
| Rig | | | 69 s | 54 s |
| Idle clip | under 0.1 s | under 0.1 s | 0.1 s | under 0.1 s |
| **Whole job** | **154 s** | **154 s** | **227 s** | **208 s** |
| Most card memory, mesh step | 10.2 GB | 10.2 GB | 9.9 GB | 10.1 GB |
| Most card memory, rig step | | | 4.5 GB | 4.1 GB |
| Idle | sway, from the top | bob + pulse | skeletal, 32 bones | skeletal, 21 bones |
| File | 3.0 MB, 39,156 triangles | 2.7 MB | 3.1 MB | 3.0 MB |
| Card time at $1.21 an hour | $0.052 | $0.052 | $0.076 | $0.070 |

- **Card memory** in the mesh step is what PyTorch held at most; the rig step is a once-a-second reading of the whole card, so it can miss a short peak. SkinTokens' README asks for 14 GB.
- **Most of the time is loading, not making.** The picture takes 9 s warm; here it is 85 to 92 s because each 3D job clears the card, so Z-Image-Turbo loads again every time. Inside the mesh step, 33 to 36 s is starting Python and loading TRELLIS; the mesh itself is 12 to 16 s and the texture 6 s. Kept loaded, a thing would take about 40 s and a creature about 80 s. Not built: Z-Image-Turbo and TRELLIS would have to share the card.
- **All four pass Khronos's validator** with no errors. The rigged two carry one warning from Blender's export (`NODE_SKINNED_MESH_NON_ROOT`), which players ignore.

**Against Meshy** (`server/genai-service`, a credit priced at $0.02): a model is 15 credits on Lite, **$0.30**, or 30 on the full model, **$0.60**; rigging and one clip add about 13 credits, so an animated character is about **$0.56** on Lite. Ours: **$0.05 for a thing, $0.07 to $0.08 for a rigged creature**, in card time. That is not the whole cost: a box woken for one model also pays its boot (about 2.6 minutes) and the 15 quiet minutes before it sleeps, about $0.35 together, and the disk is billed all month. Ours is cheaper per model only when the box is already awake or makes several.

## What looks good, and what does not

Looked at in Google's model-viewer, rendered from the GLBs. Four models, one seed each: a first look, not a study.

- **Good:** all four are recognisably what was asked, with clean silhouettes and no holes or floating specks. The fox and the wizard look like finished stylised game characters. The painted texture came out sharper than expected.
- **The texture is a painting of one picture.** Highlights and shading from the reference picture are baked into the colour, there are no roughness or normal maps (every surface is matte), and the lantern's glass is opaque. Meshy gives PBR maps; this does not.
- **Thin and hanging parts get lost.** The lantern's hook and chain were in the picture and are not in the mesh. The back of every model is the model's guess.
- **The rig, bluntly:** it held up in the idle and has not been pushed further. Legs stay planted, the fox's tail sways with the tip lagging, heads turn, nothing tears. But the motion is only a few degrees, so this says little about how the weights behave in a walk. Bones are named `bone_0`, `bone_1`…, with no head, hand or foot labelled, so standard clips cannot be put on these skeletons without mapping them first. The wizard's staff is bound to his arm and swings with it, its tip lifting off the ground; his robe is rigged as two legs. The bone count changed between two runs on the same fox mesh (34, then 32): the rigger samples.
- **The skeletal idle is subtle.** It reads as "alive", not as a character acting. Text-to-motion for arbitrary skeletons has no released open weights yet (UniMate is announced, not released); HY-Motion and Puppeteer are the ones to look at later.
- **Not checked:** the models inside the game itself (its loader, its decimation, its collider); a failed rig on a real model (the fallback is tested with pretend ones only); two-legged creatures other than the wizard; anything with wings; seeds other than 7; the operator's page against the real box.

## Facing forward, and who gets a skeleton (2026-12-30, branch `claude/3d-fixes`)

**Facing.** TRELLIS puts a model's front anywhere: of the first seven models two stood sideways and one (a dragon, on the operator page) had its back to the viewer. The mesh step now turns the model so its front faces +Z, where glTF and the page's viewer expect it ([model3d/facing.py](./model3d/facing.py), numpy and PIL only, under a second):

1. The model's coloured points are drawn small from 24 sides, and the side most like the reference picture is where the picture's camera stood.
2. If the model has a clear upright mirror plane (shape and colour both count, so a face is not taken for the back of a head), the front lies in it, at the end nearer that camera.
3. Otherwise the model is turned to face the way its picture did. With no usable picture it is left as made.

The job's detail says which (`facing.method`: `mirror`, `picture` or `left as made`) and by how much it was turned.

**Rigging.** A fisherman, a blacksmith and a boy came back without a skeleton: the word list in `src/motion.ts` did not know them. Two changes. The operator page now asks the text model "does this have a body that should be rigged" and tells the box `rig: on` or `off` (`genai-service/src/rig-ask.ts`; same verified hosts and zero retention as the page's rewriter, nothing logged); with no key, no answer or an unclear one it sends `auto`. And the word list, which decides on `auto`, now knows ordinary people and trades. A rig that looks broken still falls back to the ambient idle.

**Tests without a GPU:** `python3 model3d/test_facing.py` (5 tests on made-up figures: turned to five directions and brought back within 12 degrees; a figure holding a rod; a lopsided thing; no picture), `src/animate.test.ts` for the words, `genai-service/src/rig-ask.test.ts` for the question.

**On the box, 2026-12-30, five ordinary jobs with the branch's code** (a test worker beside the live one): fisherman and dragon twice each with different seeds, blacksmith once. All five were rigged (the word list; the text model's question runs in the genai service and was not exercised on the box), all five face the viewer in `<model-viewer>` with its default camera, and all validate with no errors. 214 to 225 s each.

**Not shown:** none of the five needed more than a 15 degree turn (0, 0, 5, 10 and -15), so a real model that starts sideways or backwards being turned round has only been shown on made-up figures. The models that stood wrong earlier were made through the unrigged wording of the picture prompt, or with other seeds.

**Seen in passing:** the box's own daily update (`apt-daily-upgrade`) restarted ComfyUI at 23:02 UTC in the middle of a job, which failed with `fetch failed`. Nothing in this repository does that; it can hit a player's picture the same way.

## Turning it on

For the operator's page only; the game's switch is a separate, unbuilt step.

1. This work is on `main` (the box runs what `main` says, and the page deploys from it).
2. On the box: add `MODEL3D_DIR=/opt/model3d` to `/etc/aweborn-gpu-worker.env`, then `sudo systemctl restart aweborn-gpu-worker`. `/health` then says `model3d: true`. A rebuilt box gets the install from `box/setup.sh`, and the line only if the stack passes `MODEL3D_ON=1`.
3. `http://aweborn-vps:1241/`, pick "3D model (animated)". The viewer is Google's `<model-viewer>` (Apache-2.0), loaded by the browser from Google's CDN when a model is shown; no prompt goes there.

**Known and not fixed:** while it rigs, SkinTokens runs a small helper that listens on every interface of the box (port 59876) for about a minute. The box's firewall admits only the Tailnet, and the Tailnet policy lets `tag:server` reach port 8190 only, so nothing else can reach it; it should still be bound to 127.0.0.1.

## Files

| Path | What |
|---|---|
| `src/animate.ts`, `src/motion.ts` | The idle and talk clips, the rig check, and the rules that pick a motion |
| `src/rebake.ts` | Bakes idle and talk into a GLB on disk, no GPU |
| `src/model3d.ts` | The steps of a job, and the two processes it starts |
| `model3d/shape.py`, `model3d/trellis/pipeline.json` | Picture to textured GLB |
| `recipes/model3d.json` | The recipe: inputs, and the words put around the prompt for the picture |
| `box/setup-model3d.sh` | The install |
| `src/animate.test.ts`, `src/model3d.test.ts`, `src/glb-fixtures.ts` | Tests with no GPU; every output goes through Khronos's validator |
