import { useCallback, type ReactNode } from 'react'
import { ChartView } from './chart/ChartView'
import { ToolRail } from './chart/ToolRail'
import { ViewBar } from './chart/ViewBar'
import { SidePanel } from './panels/SidePanel'
import { StandsView } from './stands/StandsView'
import { useSettings } from './state/settings'
import { useStore } from './state/store'
import { CountTrack } from './track/CountTrack'
import { TitleBar } from './TitleBar'
import { useDrag } from './ui/kit'
import './editor.css'

export function Editor(): ReactNode {
  const view = useStore((s) => s.view)
  const panelOpen = useStore((s) => s.panelOpen)
  const height = useSettings((s) => s.trackHeight)
  const setSettings = useSettings((s) => s.set)
  const drag = useDrag({
    start: () => {
      from = useSettings.getState().trackHeight
    },
    move: useCallback((_dx: number, dy: number) => useSettings.setState({ trackHeight: Math.max(118, Math.min(360, from - dy)) }), []),
    end: () => setSettings({ trackHeight: useSettings.getState().trackHeight }),
  })
  return (
    <div className="editor" data-panel={panelOpen} style={{ gridTemplateRows: `auto minmax(0, 1fr) ${height}px` }}>
      <TitleBar />
      <ToolRail />
      <main className="stage" data-view={view}>
        {view !== 'stands' && <section className="stage-pane" aria-label="Chart"><ChartView /><ViewBar /></section>}
        {view !== 'chart' && <section className="stage-pane" aria-label="View from the stands"><StandsView /></section>}
      </main>
      {panelOpen && <SidePanel />}
      <div className="track-dock">
        <div className="track-grip" role="separator" aria-orientation="horizontal" aria-label="Resize the count track" onPointerDown={drag} />
        <CountTrack />
      </div>
    </div>
  )
}
let from = 0
