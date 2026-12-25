/**
 * "Beacon": a lamp is lit far out at sea, turns, blazes, breaks into lanterns on the water, and comes ashore.
 *
 * The opening line of 56 on the back hash and the closing line of 56 at the front are the same line. Everything
 * between is the light getting from one to the other. Written set by set with the edits the app itself makes.
 *
 * Steps are 8-to-5: x runs along the field from the 50 with side 2 positive, y runs back from the front sideline.
 */
import { APP_NAME } from '../brand'
import { newShow } from '../create'
import { coachNotes, quietKind } from '../spacing'
import type { PerformerId, Pt, Show } from '../types'
import { beacon } from './music'
import { Pen } from './pen'
import { hireBand } from './roster'

const pt = (x: number, y: number): Pt => ({ x, y })

/** A spot on a ring. 0 degrees points at the audience, positive degrees go round toward side 2. */
const ring = (c: Pt, r: number, deg: number): Pt => pt(c.x + r * Math.sin((deg * Math.PI) / 180), c.y - r * Math.cos((deg * Math.PI) / 180))

/** The three handles of an arc that runs round a ring. */
const sweep = (c: Pt, r: number, from: number, to: number): Pt[] => [ring(c, r, from), ring(c, r, (from + to) / 2), ring(c, r, to)]

/** Side 2's spots, with side 1's mirrored in front of them: the list then reads left to right. */
const mirrored = (half: Pt[]): Pt[] => [...half.map((p) => pt(-p.x, p.y)).reverse(), ...half]

/** A V of eight, evenly spaced all the way across: dx and dy from each person to the next one out. */
const chevron = (y: number, dx: number, dy: number): Pt[] => mirrored([0, 1, 2, 3].map((k) => pt(Math.hypot(dx, dy) / 2 + k * dx, y + k * dy)))

/** The way to turn to look at a spot. */
const toward = (c: Pt) => (p: Pt): number => (Math.atan2(c.x - p.x, p.y - c.y) * 180) / Math.PI

export function sampleShow(): Show {
  const d = new Pen(hireBand(newShow({ title: 'Sample show', ensemble: 'Harbor High School Band' })))
  d.show = {
    ...d.show,
    designer: APP_NAME,
    music: { ...beacon, composer: APP_NAME },
    notes: HOW_IT_WAS_MADE,
    uniform: { ...d.show.uniform, jacket: '#1d3557', trousers: '#f1f1ec', accent: '#f2c230', hat: '#1d3557', plume: '#f2c230', guard: '#1b7a78', silk: '#f2c230' },
  }
  d.prop({ name: 'Podium', shape: 'rect', width: 3, depth: 3, height: 2.5, color: '#6b7a72', walkable: true }, pt(0, -4))
  d.prop({ name: 'Lantern', shape: 'ellipse', width: 6, depth: 4, height: 1.2, color: '#f2c230', walkable: true }, pt(0, 6))

  // Every section splits down the 50. These lists run outward from it, so a shape built from them mirrors itself.
  const p = (code: string, from: number, to = from): PerformerId[] => d.people(code, from, to)
  const L = {
    T: p('T', 6, 1), M: p('M', 2, 1), F: p('F', 4, 1), C: p('C', 4, 1),
    saxes: [...p('A', 3, 1), ...p('X', 2, 1)],
    low: [...p('U', 2, 1), ...p('E', 2, 1), ...p('B', 3, 1)],
  }
  const R = {
    T: p('T', 7, 12), M: p('M', 3, 4), F: p('F', 5, 8), C: p('C', 5, 8),
    saxes: [...p('A', 4, 6), ...p('X', 3), ...p('R', 1)],
    low: [...p('U', 3, 4), ...p('E', 3, 4), ...p('B', 4, 6)],
  }
  type Half = typeof L
  const front = (h: Half): PerformerId[] => [...h.T, ...h.F, ...h.C]
  const back = (h: Half): PerformerId[] => [...h.low, ...h.M, ...h.saxes]
  const outward = (list: PerformerId[]): PerformerId[] => list.slice().reverse()
  const woodsL = [...L.F, ...L.C, ...L.saxes]
  const woodsR = [...R.F, ...R.C, ...R.saxes]
  const winds = [...front(L), ...back(L), ...front(R), ...back(R)]
  const battery = [...p('Y', 1), ...p('S', 1, 4), ...p('Q', 1), ...p('D', 1, 4), ...p('Y', 2)]
  const guard = p('G', 1, 8)
  const solo = p('T', 1)

  const drums = (y: number): void => { d.form('line', [pt(-10, y), pt(10, y)], battery, {}, 'given') }
  const flagLine = (x: number, y: number): void => { d.form('line', [pt(-x, y), pt(x, y)], guard, {}, 'given') }
  const flagArc = (x: number, y: number, middle: number): void => { d.form('arc', [pt(-x, y), pt(0, middle), pt(x, y)], guard, {}, 'given') }
  const flags = (spots: Pt[]): void => d.stand(guard, spots)

  // ───────────── Horizon: one line, far away, backs turned

  // 1
  const pairs = (h: Half): PerformerId[] => front(h).flatMap((id, i) => [id, back(h)[i]!])
  d.stand(p('DM', 1), [pt(0, -4)])
  d.form('line', [pt(-55, 56), pt(55, 56)], [...outward(pairs(L)), ...pairs(R)], {}, 'given')
  d.hold(8)
  d.face(winds, 180)
  drums(64)
  flagLine(42, 42)
  d.note('all', 'Backs to the audience, two steps apart, dead straight. This line comes back at the very end.')

  // 2: the winds turn to the front on the spot while the guard floats forward
  d.set(8)
  d.face(winds, 0)
  flagLine(42, 34)
  d.note('winds', 'Turn to the front on count 1, all together, over your left shoulder. Horns up on count 5.')

  // 3: every other person steps out of the line, starting at the 50
  d.set(16)
  d.form('arc', [pt(-53, 44.5), pt(0, 37.5), pt(53, 44.5)], [...outward(front(L)), ...front(R)], {}, 'given')
  d.form('arc', [pt(-55, 52), pt(0, 45), pt(55, 52)], [...outward(back(L)), ...back(R)], {}, 'given')
  // Whole counts, so people can count them: two from each quarter of the line leave on every count.
  const quarters = [front(L), back(L), front(R), back(R)]
  for (let k = 0; k < 7; k++) d.move({ kind: 'straight', performerIds: quarters.flatMap((q) => q.slice(k * 2, k * 2 + 2)), delay: k })
  drums(54)
  flagArc(54, 31, 23)
  for (const half of [guard.slice(0, 4).reverse(), guard.slice(4)]) d.move({ kind: 'straight', performerIds: half, ripple: 1 })
  d.note('winds', 'The move opens from the 50 like a curtain. Eight people leave on each count, two by two, and all arrive together on 16.')
  d.note('guard', 'One of you leaves on each count, from the 50 out. Let the flag show it.')

  // ───────────── Lamp: rings of light round one point

  // 4
  const lamp = pt(0, 50)
  d.set(16)
  d.form('arc', sweep(lamp, 18, -48, 48), [...outward(L.low), ...R.low], {}, 'given')
  d.form('arc', sweep(lamp, 26, -52, 52), [...outward(L.M), ...outward(L.T), ...R.T, ...R.M], {}, 'given')
  d.form('arc', sweep(lamp, 36, -44, -90), woodsL, {}, 'given')
  d.form('arc', sweep(lamp, 36, 44, 90), woodsR, {}, 'given')
  drums(47)
  d.form('arc', sweep(lamp, 44, -56, 56), guard, {}, 'given')
  d.note('all', 'Every ring has the same middle: the 50, six steps in front of the back hash. Guide to your ring, not to your neighbor.')
  d.note('winds', 'Woodwinds leave a wide window at the front. The brass melody comes straight through it.')

  // 5: the woodwinds run round their ring and close the shutter to a narrow window
  d.set(16)
  const ringPath = (side: number): Pt[] => [36, 28, 22, 18].map((a) => ring(lamp, 36, side * a))
  d.move({ kind: 'follow', performerIds: woodsL, path: ringPath(-1), smooth: true })
  d.move({ kind: 'follow', performerIds: woodsR, path: ringPath(1), smooth: true })
  d.form('arc', sweep(lamp, 44, -58, 58), guard, {}, 'given')
  d.note('winds', 'Woodwinds follow the leader: walk the exact ground of the flute in front of you. Brass hold still and play over the top.')

  // ───────────── Doors: straight lines, sharp corners

  // 6
  const doorX = [-22.5, -7.5, 7.5, 22.5]
  const doorY = 31
  const tilt = 18
  const door = (i: number, length: number): Pt[] => {
    const hinge = pt(doorX[i]!, doorY)
    return [ring(hinge, 14, -tilt), ring(hinge, length - 14, 180 - tilt)]
  }
  const brassL = [...p('T', 1, 6), ...L.M, ...L.low]
  const brassR = [...R.T, ...R.M, ...R.low]
  d.set(16)
  d.along('line', door(0, 26), [L.F, L.C, L.saxes])
  d.form('line', door(1, 28), brassL, {}, 'given')
  d.form('line', door(2, 28), brassR, {}, 'given')
  d.along('line', door(3, 26), [R.F, R.C, R.saxes])
  drums(52)
  flagLine(33.25, 9)
  d.note('all', 'Four files leaning the same way. Cover down through the file first, then check the interval across.')

  // 7: the two files on side 1 swing on their middles, and the picture snaps into mirror image
  d.set(12)
  d.hold(4)
  d.move({ kind: 'gate', performerIds: woodsL, pivot: pt(doorX[0]!, doorY), degrees: -2 * tilt })
  d.move({ kind: 'gate', performerIds: brassL, pivot: pt(doorX[1]!, doorY), degrees: -2 * tilt })
  flagArc(35, 20, 9)
  d.note('all', 'Side 1 gates on the middle of each file: big steps at the ends, almost nothing in the center. Side 2 stands like a wall.')

  // 8
  d.set(16)
  d.along('polygon', [pt(0, 34), pt(0, 14)], [solo, p('T', 2, 6), L.M, L.F, L.C, L.saxes, L.low, R.low, R.saxes, R.C, R.F, R.M, R.T], { sides: 4 })
  drums(59)
  flags(chevron(6.3, 8, 8))
  d.note('all', 'The point of the diamond is trumpet 1 on the 50. Two steps apart all the way round, corners square.')

  // ───────────── Rays: breathe in, then the hit

  // 9: seven spokes, pulled in tight
  const angles = [-81, -54, -27, 0, 27, 54, 81]
  const spokes = (hub: Pt, from: number, to: number): { kind: 'line'; points: Pt[]; places: number }[] =>
    angles.map((a) => ({ kind: 'line', points: [ring(hub, from, a), ring(hub, to, a)], places: 8 }))
  const spots = (rays: number[], places: number[]): [number, number][] => rays.flatMap((r) => places.map((k): [number, number] => [r, k]))
  const small = pt(0, 43.5)
  d.set(16)
  d.fill(spokes(small, 6, 20), [
    { ids: [...L.low, ...R.low], spots: spots([0, 1, 2, 3, 4, 5, 6], [0, 1]) },
    { ids: solo, spots: spots([3], [7]) },
    { ids: [...p('T', 2, 3), ...p('T', 7, 9)], spots: spots([3], [2, 3, 4, 5, 6]) },
    { ids: [...p('T', 4, 6), ...p('T', 10, 12)], spots: spots([2, 4], [5, 6, 7]) },
    { ids: [...L.M, ...R.M], spots: spots([2, 4], [3, 4]) },
    { ids: [...L.saxes, ...R.saxes], spots: [...spots([1, 2, 4, 5], [2]), ...spots([0, 6], [2, 3, 4])] },
    { ids: [...L.C, ...R.C], spots: [...spots([1, 5], [3]), ...spots([0, 6], [5, 6, 7])] },
    { ids: [...L.F, ...R.F], spots: spots([1, 5], [4, 5, 6, 7]) },
  ])
  drums(50)
  // Guard fill the gaps between the spokes, looking outward: that is the way they are about to run.
  const gaps = mirrored([13.5, 40.5, 67.5, 94.5].map((a) => ring(pt(0, 0), 1, a)))
  const around = (c: Pt, r: number): Pt[] => gaps.map((g) => pt(c.x + g.x * r, c.y + g.y * r))
  flags(around(small, 25))
  guard.forEach((id, i) => d.face([id], toward(pt(gaps[i]!.x * 99, gaps[i]!.y * 99))(pt(0, 0))))
  d.note('all', 'Breathe in. Get small, get quiet, and hide the size of what comes next.')

  // 10: the same spokes at twice the size
  const hub = pt(0, 48.5)
  const crews = d.crews(8)
  d.set(16)
  d.hold(8)
  spokes(hub, 12, 40).forEach((s, i) => d.form('line', s.points, crews[i]!, {}, 'given'))
  drums(54)
  flags(around(hub, 42))
  d.note('all', 'The hit. Same ray, same neighbors, twice the interval. Arrive on 16 with the chord and freeze through the ritardando.')
  d.note('percussion', 'Cymbals: the crash is on the arrival, not before it.')

  // ───────────── Lanterns: seven small lights on the water

  // 11: each ray curls into a ring; trumpet 1 steps onto the lantern
  const lanterns = angles.map((a) => ring(hub, 28, a))
  const inRing = crews.map((ids) => ids.filter((id) => id !== solo[0]))
  d.set(16)
  angles.forEach((a, i) => {
    const c = lanterns[i]!
    const ids = inRing[i]!
    // Places on a circle run clockwise. The two ends of the ray meet on the side away from the 50.
    const half = 180 / ids.length
    if (i < 3) d.form('circle', [c, ring(c, 3.5, a - 90 - half)], ids, {}, 'given')
    else d.form('circle', [c, ring(c, 3.5, a + 90 - half)], outward(ids), {}, 'given')
    d.face(ids, toward(c))
  })
  d.stand(solo, [pt(0, 6)])
  d.move({ kind: 'curve', performerIds: solo, bend: 3 })
  flags(chevron(10.5, 10, 7.5))
  d.face(guard, toward(pt(0, 6)))
  d.note('winds', 'Curl into seven rings and finish facing the middle of yours. Play to each other.')
  d.note('sec_T', 'Trumpet 1 walks a curved path to the lantern and plays the solo from there.')

  // 12: the lanterns turn
  d.set(8)
  lanterns.forEach((c, i) => {
    d.move({ kind: 'gate', performerIds: inRing[i]!, pivot: c, degrees: i < 3 ? -90 : 90 })
    d.face(inRing[i]!, toward(c))
  })
  flags(chevron(10, 9.6, 4.5))
  d.face(guard, toward(pt(0, 6)))
  d.note('winds', 'A quarter turn, always facing the middle. Side 1 turns one way and side 2 the other.')

  // 13: they drift apart, and the soloist comes home
  d.set(16)
  const drift = [-40, -28, -14, 0, 14, 28, 40].map((x) => pt(x, 25.5 + (x * x) / 100))
  drift.forEach((c, i) => d.form('circle', [c, ring(c, 4, 22.5)], crews[i]!, {}, 'order'))
  flagArc(43, 26, 13)
  d.note('all', 'Slow, even steps. The rings float; nobody should see a foot move.')

  // ───────────── Landfall: the light comes ashore

  // 14: every ring opens and joins hands with the next
  d.set(16)
  const wave = [pt(-53, 36), ...[-3, -2, -1, 0, 1, 2, 3].map((k) => pt(k * 15, k % 2 ? 31 : 41)), pt(53, 36)]
  let place = 0
  d.fill([{ kind: 'curve', points: wave, places: 56 }], crews.map((ids) => ({ ids, spots: ids.map((): [number, number] => [0, place++]) })), 'order', true)
  flagLine(45.5, 20)
  d.note('all', 'Seven rings become one line. The tempo climbs from 96 to 160 through this move: keep the steps small and watch the drum major.')
  const line = d.crews(56)[0]!
  const squads = angles.map((_, i) => line.slice(i * 8, i * 8 + 8))

  // 15: march 6, freeze 2, march 8
  d.set(16)
  const vee = (x: number): Pt => pt(x, 52 - Math.abs(x) / 2)
  d.form('line', [vee(-55), vee(-1)], line.slice(0, 28), {}, 'given')
  d.form('line', [vee(1), vee(55)], line.slice(28), {}, 'given')
  d.freeze(winds, 6, 8)
  drums(60)
  flags(chevron(32, 9, -4))
  d.note('winds', 'March 6, freeze for 2, march 8. The freeze is the drum fill: show it.')
  d.note('percussion', 'This one is yours. Keep marching through the freeze.')

  // 15A: the V snaps into steps
  d.set(4, { subset: true })
  d.hold(4)
  const stairs = (joined: number): void => squads.forEach((ids, i) => {
    const x = (i - 3) * 16
    const y = 52 - 8 * Math.max(joined, Math.abs(i - 3))
    d.form('line', [pt(x - 7, y), pt(x + 7, y)], ids, {}, 'given')
  })
  stairs(0)
  d.note('all', 'Four quick counts from one long V to seven flat stairs. Shoulders square, and hold.')

  // 16, 17, 18: the middle marches down the stairs and collects a pair of squads every 8 counts
  for (const joined of [1, 2, 3]) {
    d.set(8)
    stairs(joined)
    drums(60 - 8 * joined)
    flags(chevron(32 - 5 * joined, 9 + 2 * joined, joined - 4))
    d.note('all', [
      'Squad 4 marches 8 to 5 and picks up its neighbors. If you are waiting, do not move and do not play until the line reaches you.',
      'Forty now. New people start on the left foot with everyone else.',
      'All 56. One line, two steps apart: the horizon from set 1, twenty-eight steps closer.',
    ][joined - 1]!)
  }

  // 19: the company front
  d.set(16)
  d.hold(8)
  d.form('line', [pt(-55, 12), pt(55, 12)], line, {}, 'given')
  drums(20)
  flagLine(56, 5)
  d.note('all', 'Sixteen steps, 8 to 5, straight at the audience. Guide to the center with your eyes only. Hold the last chord until the cut-off.')

  // Two things the coaching notes ask about are meant: 56 people two steps apart make a wide band, and when the
  // lanterns turn, people from different rings line up by accident for one set.
  const turning = coachNotes(d.show).filter((n) => n.kind === 'uneven' && d.show.sets[n.setIndex!]?.name === '12')
  return { ...d.show, limits: { ...d.show.limits, quiet: [quietKind('wide'), ...turning.map((n) => n.key)] } }
}

const HOW_IT_WAS_MADE = `Beacon, a two-minute show for 56 winds, 11 drummers, 8 guard and a drum major.

The idea: a light on the horizon, a lamp that turns and blazes, lanterns on the water, landfall. The first picture and the last are the same line of 56.

Take it apart:
Set 1 is one line form. Set 3 is two arcs: the winds leave eight at a time, and the guard ripple out from the 50.
Set 4 is five arcs that share one center. Set 5 is follow the leader round the same ring.
Set 7 is two gate turns. Side 2 does nothing, and that is why it reads.
Set 8 is one polygon. Sets 9 and 10 are the same seven lines, small and then large.
Set 11 is seven circles, set 12 turns them, set 13 moves them. Trumpet 1 walks a curved path.
Set 14 is a single curve that all seven circles unroll onto.
Set 15 has stops on counts 6 and 8, so the winds freeze while the battery keeps moving.
Set 15A is a subset. Sets 16 to 18 add people to one line, eight counts at a time.

Try moving a handle on any of the shapes: everyone on it follows.`
