# 3D models on the GPU box, always animated

Alex, 2026-12-29: *"wanna start the 3d model generation? and we need to add animation to its generation, it's not fun to have the 3d model not come with animation. Even if it's inanimate, there should be an animation to some effect right?"*

**State, 2026-12-30: built, installed on the box, four samples made. Off.** The game still makes 3D models with Meshy and nothing in the game asks the box for one. The worker refuses the recipe until the box is given `MODEL3D_DIR`; the box does not have it. The operator's page has a 3D mode that will work once it does ([turning it on](#turning-it-on)).

## What a job does

`POST /jobs { recipe: "model3d", inputs: { prompt, seed?, motion?, rig? } }` returns a GLB with one animation clip called `idle`.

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

## Kept loaded: what it would buy (measured 2026-12-31, branch `claude/3d-keep-loaded`, nothing built)

Today every 3D job starts three programs and loads three models. This measures the same steps with each model loaded once and reused ([model3d/bench_shape.py](./model3d/bench_shape.py), [model3d/bench_rig.py](./model3d/bench_rig.py); `shape.py` was split so a loaded pipeline can be reused, and that split has only been run through the bench, not through a worker job). A10G, 22.1 GB usable, general-audience prompts, a test worker beside the live one. The judge was down 00:53:57 to 01:05:19 UTC.

| Step | As jobs run today | Loading alone | Making, kept loaded | Holds on the card |
|---|---|---|---|---|
| Picture (Z-Image-Turbo in ComfyUI) | 86 to 97 s | about 80 s | **10.2 to 10.5 s** | 12.2 GB |
| Mesh (TRELLIS) | 62 to 72 s | 25 to 33 s (78 s first after boot) | **21.6 to 23.3 s** | 5.6 GB idle; 10.0 to 11.4 GB while making |
| Rig (SkinTokens), characters only | 55 to 70 s | 49 s (18 Python, 7 Blender helper, 24 weights) | **15.1 to 16.5 s** | 1.4 GB idle, 4.2 GB after its first rig |
| Front-finding, idle animation | 0.8 s, 0.1 s | | 0.8 s, 0.1 s | none |

Inside the mesh step, kept loaded: generating 11.0 to 12.3 s, simplifying and unwrapping 3.6 to 4.4 s, painting the texture 5.7 s, finding the front 0.8 s, writing the file 0.5 s. About 11 s of that is processor work that no card speeds up. The first model after loading took 32 to 33 s (it was also the largest, 926,000 raw triangles, so warm-up and size are not separated). Nine meshes and four rigs were made; the files checked validate.

**All loaded and warm, the making adds up to about 33 s for a thing and 49 s for a character**, against 215 to 240 s today. That is the floor if memory were no limit. The earlier guess here (40 s and 80 s) was right for a thing and too slow for a character.

**What fits on this card (measured):**

| Loaded together | Result |
|---|---|
| Picture + judge (what live players use) | Fits: 19.4 to 20.0 GB |
| Picture + mesh | Loads (17.9 GB), then every mesh ran out of memory, 5 of 5 |
| Mesh + rig, judge stopped | Fits: 4 meshes and 3 rigs made |
| Mesh + rig + judge | Idle 17.3 GB. A fisherman was made (10.0 GB at peak); the chest, which needs 11.4 GB, ran out of memory |
| Picture + mesh + rig + judge | Does not fit: 29 GB idle, about 35 GB while making |

So on this card the picture model and the mesh model cannot both stay: each job must put one away. Keeping mesh and rig loaded and reloading the picture model every job gives about **112 s for a thing and 128 s for a character** (sum of the measured parts, not run end to end), with the judge off the card throughout, which 18+ pictures cannot have. Not measured: whether ComfyUI can park the picture model in ordinary memory and bring it back in seconds rather than 80; if it can, this card gets close to the floor without the judge.

**A fault to fix before building this:** the kept-loaded TRELLIS process keeps about 2.2 GB more after every model (5.3, 7.5, 9.7, 11.8, 14.0 GB), and a garbage collection does not release it. On an empty card the fifth model ran out of memory. Not found yet; it does not happen today because each job is a new process.

**Bigger memory or a faster card (estimates from the split above, not measured):** a 48 GB card (L40S) holds everything at once, about 35 GB at peak, which is what turns 215 s into roughly 33 and 49 s; being a faster card too, perhaps 25 and 35 s. An 80 GB A100 or H100 adds nothing more from memory and would only shorten the 21 s (thing) or 37 s (character) that is card work, to perhaps 17 to 20 s and 22 to 25 s, because the 11 s of processor work stays. Memory is worth about five times; speed after that less than two. AWS's price pages could not be read from here, so no prices.

### Parking the picture model in ordinary memory (measured 2026-12-31, second round)

It does not get this card near the floor.

- **ComfyUI's own unload does not park.** `POST /free {"unload_models": true}` returns at once and clears the card (12.2 GB to 0.4 GB), but it lets go of ordinary memory too (ComfyUI 21.5 GB to 5.6 GB). The next picture took 85.5, 85.2 and 84.7 s, the same as cold.
- **The 85 s is the disk.** The picture model is 20.3 GB of files (12.3 GB model, 8.0 GB text encoder); reading them took 76.7 s, about 265 MB a second. Read a second time, from memory: 1.7 s.
- **With the files already in memory a picture takes 17 s** (twice; 10.5 s when the model is already on the card). So the move from memory to the card is about 6 s.
- **But they do not stay in memory.** The box has 31.7 GB. Loaded, ComfyUI holds 21.5 GB of its own, which pushes the 20.3 GB of cached files out; after the unload only 6.8 GB of cache was left. So the files have to be read from disk again for every job. Holding them needs about 42 GB of ordinary memory beside everything else, or a faster disk.
- **Whole jobs in a row, judge running** (mesh and rig kept loaded, picture unloaded after each picture, files read back in the background, the wait for them counted): a chest **124 s**, a fisherman with a rig **129 s**; the third and fourth jobs ran out of card memory, from the fault below. The picture step was 52 to 58 s because the card had only 8 GB free for it and the files were only partly back.
- **Judge stopped: no clean numbers.** A live job arrived as that run began (see below), so the two jobs that finished (244 s and 154 s) were sharing the card and say nothing.
- **The fault showed again every time:** 2.2 GB more after each model (5.3, 7.5, 9.7, 11.8 GB). Collecting garbage and emptying PyTorch's cache between models does not stop it. What stays is the mesh decoder's working grids, about 1.3, 0.8, 0.6 and 0.5 GB a model, with nothing in Python that I could find holding them. Until that is found, a kept-loaded mesh program has to be restarted every two or three models (25 to 40 s).
- **The local disk was then tested (below): it is only a little faster.**

**What went wrong:** my kept-loaded programs were holding the card when a live 3D job came from the operator page at 01:39 UTC, and that job failed after 164 s with out of memory. The queue was quiet when I started, but nothing made my programs give way once a job arrived. A measurement like this needs the bench to watch the live worker and let go at once, or a time when nobody is using the page.

### The box's local disk (measured 2026-12-31, third round)

It does not fix the reload. The box (g5.2xlarge) has a 412 GB local NVMe disk, an instance store: the machine image formats it empty and mounts it at `/opt/dlami/nvme` at every boot, so whatever is on it is gone after each stop. Nothing used it.

| The picture model's 20.3 GB | Network disk | Local disk |
|---|---|---|
| Read cold, one after the other | 76.5 s (265 MB/s) | 61.3 and 62.4 s (330 MB/s) |
| 12.3 GB file in 8 parallel streams | 45.9 s (268 MB/s) | 36.9 s (334 MB/s) |
| A picture with the model loaded cold | 84 to 85 s | 72.2, 68.5 and 68.7 s |
| Copying the files onto it | | 134.5 s |

Cold reads were made by dropping only those files from the page cache, so live jobs kept theirs. The pictures ran on a second ComfyUI (port 8198, started by hand, its models folder on the local disk), with the judge running and the live ComfyUI untouched; they failed at the last step, decoding the picture, on a library mismatch in my hand-started copy, so the times cover loading and drawing and miss under a second of decoding. Warm on that copy: 10.2 s. No mesh or rig jobs were run this round: 15 s off the picture step would not change those numbers.

**To make it permanent** would take a step at every boot that copies the 20.3 GB over (134 s, in the background, with the network disk used until it finishes) and ComfyUI's model folders pointed at the copy. That buys about 15 s on each cold load of the picture model. Not worth building. Reading in parallel does not help on either disk, so the limit is the disks' own throughput. Not tested: a network disk provisioned for more throughput, which costs more each month.

## Turning it on

For the operator's page only; the game's switch is a separate, unbuilt step.

1. This work is on `main` (the box runs what `main` says, and the page deploys from it).
2. On the box: add `MODEL3D_DIR=/opt/model3d` to `/etc/aweborn-gpu-worker.env`, then `sudo systemctl restart aweborn-gpu-worker`. `/health` then says `model3d: true`. A rebuilt box gets the install from `box/setup.sh`, and the line only if the stack passes `MODEL3D_ON=1`.
3. `http://aweborn-vps:1241/`, pick "3D model (animated)". The viewer is Google's `<model-viewer>` (Apache-2.0), loaded by the browser from Google's CDN when a model is shown; no prompt goes there.

**Known and not fixed:** while it rigs, SkinTokens runs a small helper that listens on every interface of the box (port 59876) for about a minute. The box's firewall admits only the Tailnet, and the Tailnet policy lets `tag:server` reach port 8190 only, so nothing else can reach it; it should still be bound to 127.0.0.1.

## Files

| Path | What |
|---|---|
| `src/animate.ts`, `src/motion.ts` | The idle clips, the rig check, and the rules that pick a motion |
| `src/model3d.ts` | The steps of a job, and the two processes it starts |
| `model3d/shape.py`, `model3d/trellis/pipeline.json` | Picture to textured GLB |
| `recipes/model3d.json` | The recipe: inputs, and the words put around the prompt for the picture |
| `box/setup-model3d.sh` | The install |
| `src/animate.test.ts`, `src/model3d.test.ts`, `src/glb-fixtures.ts` | Tests with no GPU; every output goes through Khronos's validator |
