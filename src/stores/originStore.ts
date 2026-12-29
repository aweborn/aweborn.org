/**
 * Inside Origin (Phase 11, slices 1 and 4): which of its fixed places the player stands at,
 * whether they are talking to the Wellkeeper, and which teacher of Firstlight they stand at
 * or talk to. Written by the interior loop (Scene), read by the labels in the world and the
 * two sheets.
 */
import { create } from 'zustand'
import type { OriginFixtureId } from '@aweborn/shared/origin-interior'
import type { TeacherId } from '@aweborn/shared/teachers'

interface OriginState {
  /** The place within reach right now (null: none, or not in Origin). */
  near: OriginFixtureId | null
  /** The Wellkeeper's sheet is open. */
  talking: boolean
  /** The teacher within reach right now. */
  nearTeacher: TeacherId | null
  /** The teacher whose sheet is open. */
  talkingTo: TeacherId | null
  setNear: (near: OriginFixtureId | null) => void
  setTalking: (talking: boolean) => void
  setNearTeacher: (near: TeacherId | null) => void
  setTalkingTo: (teacher: TeacherId | null) => void
}

export const useOriginStore = create<OriginState>((set, get) => ({
  near: null,
  talking: false,
  nearTeacher: null,
  talkingTo: null,
  // Called every frame: only a change is a store write
  setNear: (near) => {
    if (get().near === near) return
    // Walking away from the Wellkeeper ends the talk
    set(near === 'wellkeeper' ? { near } : { near, talking: false })
  },
  setTalking: (talking) => set(talking ? { talking, talkingTo: null } : { talking }),
  setNearTeacher: (nearTeacher) => {
    if (get().nearTeacher === nearTeacher) return
    // Walking away from a teacher ends the talk; so does walking up to another
    set(nearTeacher !== null && nearTeacher === get().talkingTo ? { nearTeacher } : { nearTeacher, talkingTo: null })
  },
  setTalkingTo: (talkingTo) => set(talkingTo ? { talkingTo, talking: false } : { talkingTo }),
}))
