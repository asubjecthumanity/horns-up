import type { ReactNode } from 'react'
import type { Uniform } from '@core/types'

/** Two people in the band's colours, front on: a player at attention and a guard member with a flag. */
export function UniformFigure({ uniform: u }: { uniform: Uniform }): ReactNode {
  return (
    <svg className="st-figure" viewBox="0 0 250 300" role="img" aria-label="A player and a guard member in these colors">
      <path className="shadow" d="M22 287h196" />
      <g transform="translate(76 0)">
        <Player u={u} />
      </g>
      <g transform="translate(172 0)">
        <Guard u={u} />
      </g>
    </svg>
  )
}

function Player({ u }: { u: Uniform }): ReactNode {
  return (
    <>
      <path fill="#15171b" d="M-23 279h20v8h-24q-1-6 4-8zM3 279h20q5 2 4 8H3z" />
      <path fill={u.trousers} d="M-22 166h44l-1 115H3l-3-92-3 92h-18z" />
      <path fill={u.accent} d="M-22 170h4l1 111h-4zM18 170h4l-1 111h-4z" />
      {/* Arms first, so the jacket's edge falls in front of them. */}
      <path fill={u.jacket} stroke="#0003" d="M-23 92q-13 2-15 18l-4 56h12l9-50zM23 92q13 2 15 18l4 56H30l-9-50z" />
      <path fill={u.accent} d="m-41 154-1 12h12l2-12zM41 154l1 12H30l-2-12z" />
      <path fill="#f4f4f0" d="M-42 166h12l1 9q-1 8-7 8t-7-8zM42 166H30l-1 9q1 8 7 8t7-8z" />
      <path fill={u.jacket} d="M-24 91q24-9 48 0l1 78q-25 8-50 0z" />
      <path fill={u.accent} d="M-24 95 24 160v-15L-13 90zM-25 162q25 8 50 0v7q-25 8-50 0z" />
      <path fill={u.accent} d="M-11 87q11 5 22 0v5q-11 6-22 0z" />
      <path fill="#c99a74" d="M-6 74H6v13Q0 91-6 87z" />
      <path fill="#d8aa84" d="M-14 54h28v12q0 16-14 18-14-2-14-18z" />
      <path fill="#2a1e18" d="M-15 50h30v10h-3v-4h-24v4h-3z" />
      <Hat u={u} />
    </>
  )
}

function Hat({ u }: { u: Uniform }): ReactNode {
  const chin = <path fill="none" stroke="#e8c25a" strokeWidth="1.6" d="M-14 57q0 26 14 28 14-2 14-28" />
  switch (u.hatStyle) {
    case 'shako':
      return (
        <>
          <path fill={u.plume} stroke="#0003" d="M-4 22Q-9 4-2-1q3-3 6 1 6 6 1 22z" />
          <path fill={u.hat} d="M-15 52-13 20h26l2 32z" />
          <path fill={u.accent} d="M-13.300 25l.3-5h26l.3 5zM-15 47h30v5h-30z" />
          <path fill={u.accent} d="m0 29 3 5 5 1-4 4 1 6-5-3-5 3 1-6-4-4 5-1z" />
          <path fill="#101216" d="M-16 52h32q2 5-2 6-14-5-28 0-4-1-2-6z" />
          {chin}
        </>
      )
    case 'aussie':
      return (
        <>
          <path fill={u.plume} stroke="#0003" d="M14 48q15-13 11-30-1-8-9-6-4 2-1 7 3 13-6 25z" />
          <path fill={u.hat} d="M-14 50q-3-22 6-24 8 4 16 0 9 2 6 24z" />
          <path fill={u.accent} d="M-14 44h28v6h-28z" />
          <path fill={u.hat} d="M-29 53q29-9 45-3 9-4 9-17 6 16-5 22-24-4-49-2z" />
          {chin}
        </>
      )
    case 'cap':
      return (
        <>
          <path fill={u.hat} d="M-20 38q3-10 20-10t20 10l-5 9h-30z" />
          <path fill={u.accent} d="M-15 46h30v6h-30z" />
          <path fill="#101216" d="M-15 52h30q2 6-3 6-12-4-24 0-5 0-3-6z" />
        </>
      )
    case 'none':
      return <path fill="#2a1e18" d="M-15 60q-3-24 15-24t15 24h-3v-4h-24v4h-3z" />
  }
}

function Guard({ u }: { u: Uniform }): ReactNode {
  return (
    <>
      <path stroke="#b9bfc6" strokeWidth="3.500" strokeLinecap="round" d="M34 16v226" />
      <path fill={u.silk} stroke="#0002" d="M36 20q16-10 31 2t15 1q-6 30 1 58-8 9-22 0t-25 1z" />
      <path fill="#d8aa84" d="M-12 268h9v14h-13q-1-3 4-4zM12 268H3v14h13q1-3-4-4z" />
      <path fill={u.guard} d="M-14 164h28l0 106H2l-2-82-2 82h-12z" />
      <path fill="#000" opacity="0.45" d="M-14 164h28l0 106H2l-2-82-2 82h-12z" />
      <path fill={u.guard} d="M-17 96q17-7 34 0l-3 40 3 32q-17 6-34 0l3-32z" />
      <path fill={u.silk} d="M-14.500 132h29l-.5 8h-28z" />
      <path fill={u.guard} d="M17 96q6 1 8 7l12 32-9 4-14-28zM-17 96q-7 1-8 8l-8 36 9 3 10-30z" />
      <path fill="#d8aa84" d="m28 139 9-4q3 6-1 9-6 2-8-5zM-33 140l9 3-4 24q-4 5-8 0z" />
      <path fill="#c99a74" d="M-5 76H5v16q-5 4-10 0z" />
      <path fill="#d8aa84" d="M-12 52h24v13q0 14-12 17-12-3-12-17z" />
      <path fill="#2a1e18" d="M-13 62q-4-24 13-25 17 1 13 25h-2q-1-9-7-12-7 3-15 3-1 4-2 9z" />
      <circle fill="#2a1e18" cx="0" cy="35" r="6.500" />
    </>
  )
}
