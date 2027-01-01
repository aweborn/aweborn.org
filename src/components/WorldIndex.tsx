import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import type { WorldIndexEntry } from '@aweborn/shared/crdt-schema'
import { ORIGIN_WORLD_ID } from '@aweborn/shared/crdt-schema'
import {
  creatorLabel,
  formatCoords,
  isDreamtEdition,
  isFaceUp,
  refresh,
  useWorldIndexStore,
  worldEntryFor,
  useIndexEntries,
} from '../stores/worldIndexStore'
import { useUniverseStore } from '../stores/universeStore'
import { getPlayerSnapshot, subscribePlayer } from '../lib/player'
import { inputManager } from '../systems/InputManager'
import { targetLock } from '../systems/TargetLock'
import { showNotice, teleportSystem } from '../systems/TeleportSystem'
import { WorldCard } from './WorldCard'
import { matchesBinding, keyLabel } from '../stores/keybindingStore'
import { CardPaintingControl } from './CardPaintingControl'
import { CardCheckout } from './CardCheckout'
import { CARD_CHECKOUT_ON } from '../lib/cardCheckout'
import { CARD_PRICE_CENTS } from '@aweborn/shared/cards'
import { groupBySet, refreshCardSets, setLabels, useCardSets, type CardSetLabel } from '../lib/cardSets'
import { announceTitle, refreshBuildRequests, useBuildRequestsStore } from '../lib/builders'
import { AskRow, WorldBuilders } from './BuildersPanel'

/**
 * World Index (Phase 08B): every world you've found, as cards. Press M (or
 * the HUD chip). Sighted worlds are face-down; visited ones show their art.
 * Pick one to see details and have the HUD show the way to it (a lock: an arrow and the
 * distance). There is no warp since 2026-12-31: you fly there, or a card or link takes you.
 */

type Filter = 'all' | 'visited' | 'sighted'

const NO_CHARACTERS: readonly string[] = []
const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function usePlayerCharacters(): readonly string[] {
  const player = useSyncExternalStore(subscribePlayer, getPlayerSnapshot)
  return player?.characters ?? NO_CHARACTERS
}

function isTypingTarget(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
}

function counts(entries: Map<string, WorldIndexEntry>) {
  let visited = 0
  for (const e of entries.values()) if (e.state === 'visited') visited++
  return { visited, sighted: entries.size - visited, total: entries.size }
}

const byRecent = (a: WorldIndexEntry, b: WorldIndexEntry) =>
  (b.lastVisitedAt ?? b.discoveredAt) - (a.lastVisitedAt ?? a.discoveredAt)

// ── HUD chip ─────────────────────────────────────────────────────────

export function WorldIndexChip() {
  const entries = useIndexEntries()
  const toggle = useWorldIndexStore((s) => s.toggle)
  const revealSeq = useWorldIndexStore((s) => s.reveal?.seq ?? 0)
  const asks = useBuildRequestsStore((s) => s.requests.length)
  const [pulse, setPulse] = useState(false)
  const { total } = counts(entries)

  // The revealed card flies into the chip (CardReveal); glow as it lands.
  useEffect(() => {
    if (!revealSeq) return
    const on = setTimeout(() => setPulse(true), 3300)
    const off = setTimeout(() => setPulse(false), 4600)
    return () => {
      clearTimeout(on)
      clearTimeout(off)
    }
  }, [revealSeq])

  return (
    <button
      type="button"
      id="world-index-chip"
      className={`wi-chip${pulse ? ' wi-chip--pulse' : ''}`}
      onClick={toggle}
      aria-haspopup="dialog"
      title="World Index (M)"
    >
      <svg className="wi-chip-icon" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3.5" y="5" width="11" height="15" rx="2" transform="rotate(-10 9 12.5)" />
        <rect x="9.5" y="4" width="11" height="15" rx="2" transform="rotate(8 15 11.5)" />
      </svg>
      <span className="wi-chip-label">World Index</span>
      <span className="wi-chip-count">{total}</span>
      {asks > 0 && (
        <span className="wi-chip-asks" title={`${asks} asking to build`}>
          {asks}
          <span className="visually-hidden"> asking to build</span>
        </span>
      )}
      <kbd className="wi-chip-kbd">M</kbd>
    </button>
  )
}

// ── Panel ────────────────────────────────────────────────────────────

export function WorldIndex() {
  const open = useWorldIndexStore((s) => s.open)
  const setOpen = useWorldIndexStore((s) => s.setOpen)
  const entries = useIndexEntries()
  const ready = useWorldIndexStore((s) => s.ready)
  const inOrigin = useUniverseStore((s) => s.activeWorldId === ORIGIN_WORLD_ID)
  const characters = usePlayerCharacters()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [buyFirst, setBuyFirst] = useState(false)
  const focus = useWorldIndexStore((s) => s.focus)
  const asks = useBuildRequestsStore((s) => s.requests)
  const announce = useBuildRequestsStore((s) => s.announce)

  // New asks to build in your worlds (they waited while you were away): tell you once
  useEffect(() => {
    if (!announce) return
    showNotice({ kind: 'arrived', title: announceTitle(announce.fresh), detail: 'Answer in your World Index (M).', color: announce.fresh[0]?.worldColor })
  }, [announce])

  // Opened on one world: show it, maybe on its checkout.
  useEffect(() => {
    if (!open || !focus) return
    setSelectedId(focus.worldId)
    setBuyFirst(focus.buy)
    useWorldIndexStore.getState().clearFocus()
  }, [open, focus])

  // M toggles (the game's input is disabled while the panel is open, so listen directly).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!matchesBinding(e, 'worldIndex') || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      if (isTypingTarget(e.target)) return
      const state = useWorldIndexStore.getState()
      // Don't open on top of another modal (account panel, donation).
      if (!state.open && document.querySelector('dialog[open]')) return
      e.preventDefault()
      state.toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Store → <dialog>.
  useEffect(() => {
    const d = dialogRef.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      inputManager.setEnabled(false)
      void refresh()
      void refreshBuildRequests()
      refreshCardSets()
    } else if (!open && d.open) {
      d.close()
    }
  }, [open])

  const onClose = useCallback(() => {
    inputManager.setEnabled(true)
    setOpen(false)
    setSelectedId(null)
    setBuyFirst(false)
  }, [setOpen])

  // Light dismiss fallback for browsers without <dialog closedby> (Safari).
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return
    const onClick = (e: MouseEvent) => {
      if (e.target !== dialog) return
      const r = dialog.getBoundingClientRect()
      const inside = r.top <= e.clientY && e.clientY <= r.bottom && r.left <= e.clientX && e.clientX <= r.right
      if (!inside) dialog.close()
    }
    dialog.addEventListener('click', onClick)
    return () => dialog.removeEventListener('click', onClick)
  }, [])

  const { visited, sighted, total } = counts(entries)
  const list = useMemo(() => {
    const all = [...entries.values()]
      .filter((e) => filter === 'all' || e.state === filter)
      .sort(byRecent)
    return all
  }, [entries, filter])
  const cardSets = useCardSets()
  const labels = useMemo(() => setLabels(cardSets), [cardSets])
  // "All" groups by set (M6d); Visited / Sighted stay one flat list
  const grouped = useMemo(() => {
    if (filter !== 'all') return null
    const g = groupBySet(entries, cardSets, isFaceUp)
    return g.groups.length ? { groups: g.groups, rest: g.rest.sort(byRecent) } : null
  }, [entries, cardSets, filter])

  const selected = selectedId ? entries.get(selectedId) ?? null : null
  // A world can sit in two sets: only its first card keeps the plain id
  const shown = new Set<string>()

  const renderCard = (e: WorldIndexEntry, i: number, setId = '', number = '') => {
    const idSuffix = shown.has(e.worldId) && setId ? `-${setId}` : ''
    shown.add(e.worldId)
    return (
    <li key={e.worldId} className="wi-item" style={{ '--wi-i': Math.min(i, 24) } as CSSProperties}>
      <button
        type="button"
        id={`wi-card-${e.worldId}${idSuffix}`}
        className="wi-card-btn"
        onClick={() => setSelectedId(e.worldId)}
        aria-label={`${e.world?.name ?? 'A faded world'}, ${isFaceUp(e) && e.worldId !== ORIGIN_WORLD_ID ? 'visited' : e.state}${number ? `, card ${number}` : ''}`}
      >
        <WorldCard entry={e} myCharacters={characters} tilt setLabel={labels.get(e.worldId)} />
      </button>
      <span className="wi-caption">
        {isFaceUp(e) ? (
          <span className="wi-caption-state">{e.worldId === ORIGIN_WORLD_ID ? 'The Portal' : 'Visited'}</span>
        ) : (
          <>
            <span className="wi-caption-name">{e.world?.name ?? 'Faded world'}</span>
            <span className="wi-caption-state">Sighted</span>
          </>
        )}
        {e.pending && <span className="wi-pending" title="Saved on this device. It syncs when you're online." />}
      </span>
    </li>
    )
  }

  return (
    <dialog
      ref={dialogRef}
      id="world-index-dialog"
      className="pa-dialog wi-dialog"
      aria-labelledby="wi-title"
      onClose={onClose}
      {...{ closedby: 'any' }}
    >
      <div className="pa-panel wi-panel">
        <button type="button" className="pa-close" onClick={() => setOpen(false)} aria-label="Close">×</button>

        <header className="wi-head">
          <div>
            <h2 id="wi-title" className="wi-title">World Index</h2>
            <p className="wi-sub">
              {total === 0 ? (
                'Every world you find becomes a card.'
              ) : (
                <>
                  <strong>{visited}</strong> visited · <strong>{sighted}</strong> sighted
                </>
              )}
            </p>
          </div>
          {/* The way back to Origin that is always there, for everyone, guests too (Alex, 2026-12-31) */}
          {!selected && !inOrigin && (
            <button type="button" id="wi-origin" className="wi-origin" onClick={() => { setOpen(false); void teleportSystem.goToOrigin() }}>
              <span aria-hidden="true">✦ </span>Go to Origin
            </button>
          )}
          {!selected && total > 0 && (
            <div className="wi-filters" role="radiogroup" aria-label="Show">
              {(['all', 'visited', 'sighted'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  id={`wi-filter-${f}`}
                  role="radio"
                  aria-checked={filter === f}
                  className="wi-filter"
                  onClick={() => setFilter(f)}
                >
                  {f === 'all' ? 'All' : f === 'visited' ? 'Visited' : 'Sighted'}
                </button>
              ))}
            </div>
          )}
        </header>

        {!selected && asks.length > 0 && (
          <section className="wi-asks" aria-labelledby="wi-asks-title">
            <h3 id="wi-asks-title" className="wi-set-name">Asking to build</h3>
            <ul className="builders-list wi-asks-list">
              {asks.map((a) => (
                <AskRow
                  key={`${a.worldId}-${a.requester}`}
                  ask={a}
                  showWorld
                  onOpenWorld={entries.has(a.worldId) ? () => setSelectedId(a.worldId) : undefined}
                />
              ))}
            </ul>
          </section>
        )}

        {selected ? (
          <WorldDetail
            key={selected.worldId}
            entry={selected}
            characters={characters}
            setLabel={labels.get(selected.worldId)}
            startBuying={buyFirst}
            onBack={() => { setSelectedId(null); setBuyFirst(false) }}
            onShowWay={() => setOpen(false)}
          />
        ) : total === 0 ? (
          <div className="wi-empty">
            <img className="wi-empty-card" src="/cards/back.svg" alt="" />
            <p>{ready ? 'Fly close to a world to sight it. Step inside to reveal its card.' : 'Opening your index…'}</p>
          </div>
        ) : list.length === 0 ? (
          <div className="wi-empty wi-empty--filtered">
            <p>{filter === 'visited' ? 'No visited worlds yet. Step inside one to reveal its card.' : 'Nothing waiting. Every world you\u2019ve sighted, you\u2019ve visited.'}</p>
          </div>
        ) : grouped ? (
          <div className="wi-scroll">
            {grouped.groups.map((g) => {
              const headId = `wi-set-${g.set.id}`
              return (
                <section key={g.set.id} className="wi-set" aria-labelledby={headId}>
                  <header className="wi-set-head">
                    <h3 id={headId} className="wi-set-name">{g.set.name}</h3>
                    <span className="wi-set-count">
                      <strong>{g.discovered}</strong> / {g.slots.length} discovered
                    </span>
                    <progress className="wi-set-progress" max={g.slots.length} value={g.discovered} aria-labelledby={headId} />
                  </header>
                  <ul className="wi-grid wi-grid--set" aria-label={`${g.set.name} cards`}>
                    {g.slots.map((s, i) =>
                      s.entry ? (
                        renderCard(s.entry, i, g.set.id, s.number)
                      ) : (
                        <li key={s.worldId} className="wi-item wi-item--missing" style={{ '--wi-i': Math.min(i, 24) } as CSSProperties}>
                          <div className="wi-missing" role="img" aria-label={`Card ${s.number || i + 1}: not found yet`}>
                            <img src="/cards/back.svg" alt="" draggable={false} />
                            {s.number && <span className="wi-missing-no">{s.number.split(' / ')[0]}</span>}
                          </div>
                          <span className="wi-caption">
                            <span className="wi-caption-state">Not found yet</span>
                          </span>
                        </li>
                      ),
                    )}
                  </ul>
                </section>
              )
            })}
            {grouped.rest.length > 0 && (
              <section className="wi-set" aria-labelledby="wi-set-rest">
                <header className="wi-set-head">
                  <h3 id="wi-set-rest" className="wi-set-name">Other worlds</h3>
                  <span className="wi-set-count"><strong>{grouped.rest.length}</strong> found</span>
                </header>
                <ul className="wi-grid wi-grid--set" aria-label="Other worlds">
                  {grouped.rest.map((e, i) => renderCard(e, i))}
                </ul>
              </section>
            )}
          </div>
        ) : (
          <ul className="wi-grid" aria-label="Your worlds">
            {list.map((e, i) => renderCard(e, i))}
          </ul>
        )}
      </div>
    </dialog>
  )
}

// ── Detail ───────────────────────────────────────────────────────────

function WorldDetail({
  entry,
  characters,
  setLabel,
  startBuying = false,
  onBack,
  onShowWay,
}: {
  entry: WorldIndexEntry
  characters: readonly string[]
  setLabel?: CardSetLabel
  startBuying?: boolean
  onBack: () => void
  onShowWay: () => void
}) {
  const inWorld = useUniverseStore((s) => s.activeWorldId !== null)
  const pos = useUniverseStore.getState().playerPosition // a snapshot is enough (updates every frame)
  const [copied, setCopied] = useState(false)
  const [buying, setBuying] = useState(startBuying)
  const w = entry.world
  const isOrigin = entry.worldId === ORIGIN_WORLD_ID
  const target = worldEntryFor(entry)
  const distance = target
    ? Math.hypot(target.resolvedPosition.x - pos.x, target.resolvedPosition.y - pos.y, target.resolvedPosition.z - pos.z)
    : null
  const here = distance !== null && distance < 8

  // What is left of "Warp here": the lock, with no leap. The HUD names the world, says how far
  // it is and points to it when it is out of view; the player flies there.
  const showWay = () => {
    if (!target) return
    targetLock.lockRemote(target)
    onShowWay()
    showNotice({
      kind: 'arrived',
      title: `Showing the way: ${target.name}`,
      detail: document.documentElement.classList.contains('touch-ui')
        ? 'Follow the arrow and fly there.'
        : `Follow the arrow and fly there. Press ${keyLabel('lockOn')} or Esc to drop it.`,
      color: target.color,
    })
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`https://aweborn.org/w/${entry.worldId}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      /* clipboard blocked: nothing to do */
    }
  }

  const found = entry.method === 'link' ? 'Arrived by link' : 'Spotted in flight'
  const dreamt = isDreamtEdition(entry)
  const parentId = target?.parentWorldId ?? w?.parentWorldId
  const parentWorld = parentId ? useUniverseStore.getState().worlds.get(parentId) : undefined
  // Cards of worlds you've been inside, that are still in the universe (Origin is Alex's own card)
  const canBuy = CARD_CHECKOUT_ON && !isOrigin && isFaceUp(entry) && !!target
  // A world's makers can have the image model paint its card (not 18+ worlds: they have no cards)
  const iMakeIt = !!w && (characters.includes(w.creator) || (w.coCreators ?? []).some((c) => characters.includes(c)))
  const canPaint = iMakeIt && !isOrigin && isFaceUp(entry) && !!target && target.tier !== 'adult'

  return (
    <div className="wi-detail">
      <button type="button" id="wi-back" className="wi-back" onClick={onBack}>
        ← All worlds
      </button>
      <div className={`wi-detail-body${buying ? ' wi-detail-body--buying' : ''}`}>
        <div className="wi-detail-card">
          <WorldCard entry={entry} myCharacters={characters} tilt live setLabel={setLabel} />
        </div>
        {buying ? (
          <div className="wi-detail-info">
            <CardCheckout entry={entry} onBack={() => setBuying(false)} />
          </div>
        ) : (
        <div className="wi-detail-info">
          <div className="wi-badges">
            <span className={`wi-state wi-state--${isFaceUp(entry) ? 'visited' : 'sighted'}`}>
              {isOrigin ? 'The Aweborn Portal' : entry.state === 'visited' ? 'Visited' : 'Sighted'}
            </span>
            {!isOrigin && (
              <span className={`wi-edition wi-edition--${dreamt ? 'dreamt' : 'solid'}`}>
                {dreamt ? '◇ Dreamt Edition' : '✦ Solid Edition'}
              </span>
            )}
          </div>
          <h3 className="wi-detail-name" style={{ '--wc-color': w?.color ?? '#8b8fa8' } as CSSProperties}>
            {w?.name ?? 'A faded world'}
          </h3>
          <p className="wi-detail-by">by {creatorLabel(w?.creator, characters)}</p>

          <dl className="wi-facts">
            <div>
              <dt>Found</dt>
              <dd>
                {dateFmt.format(entry.discoveredAt)} · {found}
              </dd>
            </div>
            {setLabel && (
              <div>
                <dt>Set</dt>
                <dd>{setLabel.name}{setLabel.number && <span className="wi-mono"> · {setLabel.number}</span>}</dd>
              </div>
            )}
            {!isOrigin && (
              <div>
                <dt>Edition</dt>
                <dd>
                  {dreamt
                    ? 'Dreamt — discovered outside the Living Frontier'
                    : 'Solid — discovered inside the Living Frontier'}
                </dd>
              </div>
            )}
            {!isOrigin && (
              <div>
                <dt>Visits</dt>
                <dd>
                  {entry.visitCount === 0
                    ? 'Not yet. Step inside to reveal its card.'
                    : `${entry.visitCount} · last ${dateFmt.format(entry.lastVisitedAt ?? entry.visitedAt ?? entry.discoveredAt)}`}
                </dd>
              </div>
            )}
            {w && (
              <div>
                <dt>Where</dt>
                <dd className="wi-mono">
                  {parentId
                    ? `Portal inside ${parentWorld?.name ?? 'another world'} ${formatCoords(w.position)}`
                    : `sector ${w.sector} · ${formatCoords(w.position)}`}
                  {!parentId && distance !== null && !here && <span className="wi-dist"> · {Math.round(distance).toLocaleString()} u away</span>}
                </dd>
              </div>
            )}
          </dl>

          {entry.pending && (
            <p className="wi-note">Saved on this device. It syncs to your player when you&rsquo;re online.</p>
          )}

          <div className="wi-actions">
            <button
              type="button"
              id="wi-show-way"
              className="pa-btn pa-btn--primary"
              onClick={showWay}
              disabled={!target || inWorld || here}
            >
              {here ? 'You\u2019re here' : 'Show the way'}
            </button>
            <button type="button" id="wi-copy-link" className="pa-btn pa-btn--ghost" onClick={copyLink}>
              {copied ? 'Link copied' : 'Copy link'}
            </button>
          </div>
          {inWorld && !here && target && <p className="wi-hint">Leave this world first, then it can show you the way.</p>}
          {!inWorld && !here && target && <p className="wi-hint">An arrow points to it and says how far it is. You fly there.</p>}
          {w && (
            <WorldBuilders
              worldId={entry.worldId}
              fallback={{ creator: w.creator, coCreators: w.coCreators }}
              canAsk={entry.state === 'visited' && !isOrigin}
            />
          )}
          {canPaint && <CardPaintingControl worldId={entry.worldId} />}
          {canBuy && (
            <button type="button" id="wi-get-card" className="wi-get-card" onClick={() => setBuying(true)}>
              <span className="wi-get-card-label">Get this card</span>
              <span className="wi-get-card-sub">Printed, with a chip · ${CARD_PRICE_CENTS / 100}</span>
            </button>
          )}
        </div>
        )}
      </div>
    </div>
  )
}
