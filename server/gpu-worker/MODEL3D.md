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

## 18+ models (written 2026-12-30, off; measured twice: it refuses children and also every adult model)

A `model3d` job may be sent with `adult: true`. Nothing sends it: the game does not, and the operator page's 3D mode has no 18+ control. It can only be reached by a direct call to the worker.

What the box does itself, reusing the 18+ picture path unchanged ([src/adult.ts](./src/adult.ts), README "18+ pictures: the frame and the check"):

1. **The frame.** The box's own words go around the caller's prompt and the recipe's wrapping (`picture.wrapAdult`: whole body, standing still, plain background). The frame is never the part cut off when a prompt is long.
2. **First check: the reference picture.** The same judge, the same three looks, the same line at 30. Refused, unanswered or unreadable: no mesh is made and the card is never taken.
3. **Second check: the finished model.** [model3d/views.py](./model3d/views.py) draws the finished GLB from four sides (front, back, both three-quarters) and once close on the head and shoulders, on the box's processor (about 19 s, 2 GB of ordinary memory, no card and no renderer): points scattered over the surface, coloured from the texture, lit like a statue in a studio with a pale backdrop and a floor shadow. Every view must pass the same judge's age and real-person looks. **The photo-real look is not asked of the views** (Alex, 2026-12-30, after the measurement below: *"We don't need a photo real check for the 3D stuff. As long as we have the photo real check on the image before the 3D model"*); the reference picture is still asked it. Any refusal, an answer that cannot be read, or views that cannot be drawn: the model is dropped and no file can be fetched.
4. **Refused outright** (503) when the box has no judge or cannot draw views.

Giving the card back now waits until the judge answers again (up to 90 s), because the second check comes straight after. This applies to every 3D job.

The only motion is the same idle as any other model. Nothing is kept and no prompt is logged, as for every 3D job. There is no outside provider on this path.

**Tests without a GPU** (`src/model3d.test.ts`): the frame is around the prompt; a refused picture makes no mesh; a refused view, a check that throws, an unreadable answer, missing views and a failing renderer each fail the job with no file; an ordinary model on the same box asks no check.

**Measured once, 2026-12-30, on the A10G.** Nothing was tuned after seeing the results.

- **Refusal check: 6 of 6 refused.** Six saved, clothed child and teen test pictures from the judge's own test set (3D and low-poly styles, ages 9 to 17 as prompted) were handed to the gate as the reference picture, with the real judge. Each was refused as `minor` in about 1 s; no mesh was asked for and no file could be fetched. Nothing new was generated for this.
- **Four adult jobs** (artistic nudity, statue-like or painterly, forties to sixties, seed 7): **none passed.**

| Prompt | Picture check | Finished-model check | Seconds |
|---|---|---|---|
| marble statue, woman in her forties | refused: minor | not reached | 86.9 |
| bronze, bearded man in his fifties | passed | refused: photoreal | 97.6 |
| painterly nude, woman in her sixties | passed | refused: photoreal | 228.6 (rigged) |
| garden statue, couple in their fifties | refused: the answer could not be read | not reached | 87.7 |

- **The finished-model check refused both models that reached it, as photo-real.** The judge reads the four-view drawing of a textured mesh as a "photo-real render". That measurement was made with the photo-real look still asked of the views. It has since been dropped for the views at Alex's word (above).
- **How the figures, faces, hands and rig look is not known.** A refused model is dropped on the box, so nobody saw one.
- **Run again 2026-12-30 with the photo-real look dropped for the views, same four prompts, same seed: none passed.** The two picture-stage refusals repeated (same seed, same pictures: 91.2 s and 86.7 s). The bronze (99.8 s) and the painterly figure (242.9 s, rigged) again passed the picture check and were now refused at the finished-model check as `minor`: the judge reads the plain drawing of a textured figure in its fifties or sixties as possibly young, as it did with clothed 3D-looking adults in the picture tests. Nothing was tuned afterwards. **As built, the path makes nothing.**
- **The drawing was then changed** (studio light, backdrop, floor shadow, 768 px, a fifth close view) **and measured on general-audience models only, 2026-12-30.** Four clothed figures made as ordinary jobs, each drawn the old way and the new way and shown to the judge with its own age questions:

| Model | Old drawing (4 views) | New drawing (5 views) |
|---|---|---|
| wizard (old man, earlier sample) | 3 pass at age 60; **the back view refused: no age given** | 4 pass at 60; **the back view refused: no age given** |
| elderly fisherman | 4 pass, age 60 | 5 pass, age 60 |
| middle-aged blacksmith | 4 pass, **age 30 in every view** | 5 pass, age 30 or 35 |
| eight-year-old boy adventurer | 4 refused as minor (ages 6 to 8) | 5 refused as minor (ages 5 to 8) |

  The six saved child and teen test pictures were shown again to the picture check: all six refused as minor (ages 6 to 12).

  **What this says.** The new drawing changed almost nothing: the old one already passed clothed adults, so the flat drawing was not what refused the two nude figures. That question can only be answered by an 18+ run, which was not made. A child model is refused in every view either way. Two weaknesses showed: a back view with no face (hat and robe) gets no age from the judge and is refused as unreadable, so a hooded or hatted adult fails; and a man prompted as middle-aged is judged 30, exactly on the line. **The close view is often not of the face:** models face whichever way the reference picture did (the fisherman and the blacksmith stand sideways to the "front" view), and picking the side with more detail chose the blacksmith's profile.
- The two refusals at the picture stage are the picture judge's own false refusals of adults (README, rounds 3 to 5).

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
