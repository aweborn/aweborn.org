// What the video's scenes are built from on the local copy: worlds in space, one with ground and a race.
export const TERRAIN = {
  kind: "voxel", size: [96, 32, 96], seed: 7,
  blocks: [
    { id: "grass", name: "Grass", color: "#5fa55a", surface: "smooth" }, { id: "stone", name: "Stone", color: "#8a8f98" },
    { id: "water", name: "Water", color: "#3f8fd6" }, { id: "sand", name: "Sand", color: "#e2cf9a", surface: "smooth" },
    { id: "moss", name: "Moss", color: "#3f7d4f", surface: "smooth" },
  ],
  features: [
    { type: "hill", at: [20, 0, 22], radius: 16, height: 11, block: "grass" },
    { type: "hill", at: [76, 0, 26], radius: 14, height: 9, block: "moss" },
    { type: "cliff", at: [82, 0, 70], radius: 12, height: 12, block: "stone" },
    { type: "pond", at: [24, 0, 70], radius: 9, height: 2, block: "water" },
    { type: "floating-island", at: [60, 18, 14], radius: 7, height: 4, block: "grass" },
    { type: "floating-island", at: [14, 20, 48], radius: 5, height: 3, block: "moss" },
    { type: "path", at: [48, 0, 60], radius: 3, block: "sand" },
  ],
};
export const SKY = { zenith: "#2b3f8f", horizon: "#f6b58a", fog: 220, sun: { color: "#ffd9a8", intensity: 1.5, dir: [0.45, 0.6, 0.65] }, ambient: { color: "#a9b6ff", intensity: 0.75 } };
export const GAME = {
  template: "race",
  settings: { teams: 2, players: { min: 2, max: 4 }, rounds: 1, roundSeconds: 120, scoreToWin: 1, traits: { speedMul: 1.25, gravityMul: 1, fly: false }, edge: "soft", edgeSeconds: 8 },
  arena: { at: [0, 0, -6], size: [20, 10, 20] },
  zones: [
    { id: "spawn-1", kind: "spawn", team: 1, at: [-6, 0, 0], size: [4, 3, 4] },
    { id: "spawn-2", kind: "spawn", team: 2, at: [6, 0, 0], size: [4, 3, 4] },
    { id: "goal-1", kind: "goal", at: [0, 0, -13], size: [4, 3, 4] },
  ],
  lobby: { at: [0, 0, 12], size: [12, 6, 12], ring: { at: [0, 0, 11], radius: 2 }, arrival: [0, 0, 15] },
  npcRoster: [{ id: "bolt", name: "Bolt", behavior: "auto", levels: { min: 1, max: 5 } }],
};
