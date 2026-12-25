import { useEffect, useState, type ReactNode } from 'react'
import { APP_NAME } from '@core/brand'
import { bindPlayerToStore } from './audio/player'
import { DialogHost } from './dialogs/DialogHost'
import { Editor } from './Editor'
import { StartScreen } from './screens/StartScreen'
import { startCommandServices } from './state/commands'
import { startDocumentServices } from './state/documents'
import { loadSettings, startTheme } from './state/settings'
import { useStore } from './state/store'
import { Toasts } from './ui/Toasts'

export function App(): ReactNode {
  const screen = useStore((s) => s.screen)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    document.title = APP_NAME
    void loadSettings().finally(() => setReady(true))
  }, [])
  useEffect(() => {
    if (!ready) return
    const stops = [startTheme(), startCommandServices(), startDocumentServices(), bindPlayerToStore()]
    return () => stops.forEach((stop) => stop())
  }, [ready])
  if (!ready) return null
  return (
    <>
      {screen === 'editor' ? <Editor /> : <StartScreen />}
      <DialogHost />
      <Toasts />
    </>
  )
}
