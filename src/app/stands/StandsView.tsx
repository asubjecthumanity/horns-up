import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { create } from 'zustand'
import type { PerformerId } from '@core/types'
import { compileShow } from '@core/motion'
import { labelOf } from '@core/ops'
import { useStore, type Ui } from '@app/state/store'
import { Button, IconButton, Segmented } from '@app/ui/kit'
import { StandsEngine, type CameraPose, type CameraPreset, type Mood } from './StandsEngine'
import './stands.css'

interface Look {
  mood: Mood
  /** Null until someone chooses: then only the view from above has them, where uniforms are hard to tell apart. */
  dots: boolean | null
  /** Whose eyes to look through. */
  eyes: PerformerId | null
  /** Where a camera moved by hand was left. */
  parked: CameraPose | null
}

/** Kept outside the component so switching to the chart and back does not lose the view. */
const useLook = create<Look>(() => ({ mood: 'night', dots: null, eyes: null, parked: null }))

const CAMERAS: { value: CameraPreset; label: string; hint: string }[] = [
  { value: 'box', label: 'Press box', hint: 'What the judges see' },
  { value: 'director', label: 'Director', hint: 'Up on the podium, facing the band' },
  { value: 'front', label: 'Front row', hint: 'From the first row of the stands' },
  { value: 'field', label: 'Sideline', hint: 'Standing beside the band' },
  { value: 'top', label: 'Overhead', hint: 'Straight down, like the chart' },
  { value: 'performer', label: 'Performer', hint: 'Through the eyes of whoever is selected' },
  { value: 'free', label: 'Free', hint: 'Drag to swing, right-drag to slide, scroll to move closer' },
]

const cameraOf = (s: Ui): CameraPreset => s.show3dCamera
const goTo = (camera: CameraPreset): void => useStore.getState().setUi({ show3dCamera: camera })

function lookThrough(id: PerformerId): void {
  useLook.setState({ eyes: id })
  goTo('performer')
}

function chooseCamera(camera: CameraPreset): void {
  if (camera !== 'performer') return goTo(camera)
  const { selection, show } = useStore.getState()
  const known = useLook.getState().eyes
  lookThrough(selection[0] ?? (known && compileShow(show).indexOf.has(known) ? known : show.performers[0]!.id))
}

/** The show as the audience sees it. Counts go straight from the store to the engine; React only draws the controls. */
export function StandsView(): ReactNode {
  const host = useRef<HTMLDivElement>(null)
  const [engine, setEngine] = useState<StandsEngine | null>(null)
  const [failed, setFailed] = useState(false)
  const camera = useStore(cameraOf)
  const show = useStore((s) => s.show)
  const { mood, dots, eyes } = useLook()

  useEffect(() => {
    const el = host.current!
    const canvas = document.createElement('canvas')
    canvas.className = 'stands-canvas'
    el.prepend(canvas)
    let made: StandsEngine
    try {
      made = new StandsEngine(canvas)
    } catch {
      canvas.remove()
      setFailed(true)
      return
    }
    const first = useStore.getState()
    const look = useLook.getState()
    // Set before there is a show, so the view opens in place instead of flying in.
    made.setMood(look.mood)
    made.setCamera(cameraOf(first) === 'free' && look.parked ? look.parked : cameraOf(first), look.eyes ?? undefined)
    made.resize()
    made.setShow(first.show, first.media)
    made.setFrame(compileShow(first.show).frame(first.count), first.count)
    made.setSelection(first.selection)
    made.onCameraMoved = () => cameraOf(useStore.getState()) !== 'free' && goTo('free')

    const stop = useStore.subscribe((s, before) => {
      if (!s.show) return
      const edited = s.show !== before.show || s.media !== before.media
      if (edited) made.setShow(s.show, s.media)
      if (edited || s.count !== before.count) made.setFrame(compileShow(s.show).frame(s.count), s.count)
      if (edited || s.selection !== before.selection) made.setSelection(s.selection)
      if (s.playing && s.count !== before.count) made.keepPace(performance.now())
    })
    const observer = new ResizeObserver(() => made.resize())
    observer.observe(el)
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      // Pinches arrive as ctrl+wheel with much smaller numbers than a scroll.
      made.dolly(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    setEngine(made)
    return () => {
      useLook.setState({ parked: made.getCamera() })
      stop()
      observer.disconnect()
      el.removeEventListener('wheel', wheel)
      setEngine(null)
      made.dispose()
      canvas.remove()
    }
  }, [])

  useEffect(() => engine?.setMood(mood), [engine, mood])
  useEffect(() => engine?.setShowDots(dots ?? camera === 'top'), [engine, dots, camera])
  useEffect(() => engine?.setCamera(camera, eyes ?? undefined), [engine, camera, eyes])

  const drag = useRef<{ x: number; y: number; id: number; slide: boolean; moved: boolean } | null>(null)
  const byKeyboard = useRef(false)
  const down = (e: PointerEvent<HTMLDivElement>): void => {
    byKeyboard.current = false
    if (drag.current || e.button === 1) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, slide: e.button === 2 || e.shiftKey, moved: false }
  }
  const move = (e: PointerEvent): void => {
    const d = drag.current
    if (!d || !engine || e.pointerId !== d.id) return
    const [dx, dy] = [e.clientX - d.x, e.clientY - d.y]
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    Object.assign(d, { x: e.clientX, y: e.clientY, moved: true })
    if (d.slide) engine.pan(dx, dy)
    else engine.orbit(dx, dy)
  }
  const up = (e: PointerEvent): void => {
    const d = drag.current
    if (!d || !engine || e.pointerId !== d.id) return
    drag.current = null
    if (d.moved || e.button !== 0 || e.type === 'pointercancel') return
    const id = engine.pick(e.clientX, e.clientY)
    const adding = e.shiftKey || e.metaKey || e.ctrlKey
    if (id || !adding) useStore.getState().select(id ? [id] : [], adding ? 'toggle' : 'replace')
  }
  const key = (e: KeyboardEvent): void => {
    // After a click the arrows keep their usual job of moving people and counts.
    if (!engine || !byKeyboard.current || e.altKey || e.metaKey || e.ctrlKey) return
    const turns: Record<string, [number, number]> = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 30], ArrowDown: [0, -30] }
    const turn = turns[e.key]
    if (turn) engine.orbit(...turn)
    else if (e.key === '+' || e.key === '=') engine.dolly(1.15)
    else if (e.key === '-') engine.dolly(1 / 1.15)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  if (failed)
    return (
      <div className="stands-failed" role="alert">
        <h2>The view from the stands could not open</h2>
        <p>This computer’s graphics did not start. Restart the computer, or update its graphics driver, and open this view again. Everything else still works on the chart.</p>
        <Button look="primary" onClick={() => useStore.getState().setUi({ view: 'chart' })}>Go to the chart</Button>
      </div>
    )

  const watching = camera === 'performer' ? show.performers.find((p) => p.id === eyes) : undefined
  return (
    <div className="stands">
      <div
        ref={host}
        className="stands-field"
        role="application"
        aria-label="The show from the stands. Arrow keys swing the camera, plus and minus move closer and farther. Alt with arrows steps through counts and sets."
        tabIndex={0}
        onFocus={(e) => (byKeyboard.current = e.target.matches(':focus-visible'))}
        onKeyDown={key}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onContextMenu={(e) => e.preventDefault()}
        onDoubleClick={(e) => {
          const id = engine?.pick(e.clientX, e.clientY)
          if (id) lookThrough(id)
        }}
      />
      {watching && <p className="stands-who">Through the eyes of {[labelOf(show, watching), watching.name].filter(Boolean).join(' ')}. Drag to look around.</p>}
      <div className="stands-bar">
        <Segmented label="Camera" value={camera} options={show.performers.length ? CAMERAS : CAMERAS.filter((c) => c.value !== 'performer')} onChange={chooseCamera} />
        <IconButton icon={mood === 'night' ? 'moon' : 'sun'} label={mood === 'night' ? 'Change to afternoon' : 'Change to night'} tipSide="top" onClick={() => useLook.setState({ mood: mood === 'night' ? 'afternoon' : 'night' })} />
        <IconButton icon="people" label="Section colours on the ground" pressed={dots ?? camera === 'top'} tipSide="top" onClick={() => useLook.setState({ dots: !(dots ?? camera === 'top') })} />
      </div>
    </div>
  )
}
