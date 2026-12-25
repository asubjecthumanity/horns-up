import { Component, type ReactNode } from 'react'
import { saveShow } from '@app/state/documents'
import { useStore } from '@app/state/store'
import { Button } from './kit'
import './trouble.css'

interface Props { children: ReactNode; /** What to do instead of showing the page below. */ onError?: () => void }

/** Catches a drawing failure, so one bad spot never takes the show, or the way out, with it. */
export class Trouble extends Component<Props, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }
  override componentDidCatch(error: unknown): void {
    console.error(error)
    if (!this.props.onError) return
    this.props.onError()
    this.setState({ failed: false })
  }
  override render(): ReactNode {
    if (!this.state.failed || this.props.onError) return this.state.failed ? null : this.props.children
    return <TroublePage onRetry={() => this.setState({ failed: false })} />
  }
}

function TroublePage({ onRetry }: { onRetry: () => void }): ReactNode {
  const last = useStore((s) => s.past.at(-1)?.label)
  const { undo, closeShow } = useStore.getState()
  return (
    <main className="trouble">
      <h1>The app could not draw this show</h1>
      <p>Your work is still here. Save a copy first. Then {last ? 'undo the last thing you did, or ' : ''}try again.</p>
      <div className="trouble-ways">
        <Button look="primary" onClick={() => void saveShow(true)}>Save a copy…</Button>
        {last && <Button onClick={() => { undo(); onRetry() }}>{`Undo ${last.charAt(0).toLowerCase()}${last.slice(1)}`}</Button>}
        <Button onClick={onRetry}>Try again</Button>
        <Button onClick={() => { closeShow(); onRetry() }}>Close the show</Button>
      </div>
    </main>
  )
}
