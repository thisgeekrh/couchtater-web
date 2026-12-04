import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AppProvider, useApp, type Tab } from './state'
import { Icon } from './ui/parts'
import { Home } from './ui/Home'
import { Library } from './ui/Library'
import { Detail } from './ui/Detail'
import { StreamPicker } from './ui/StreamPicker'
import { VideoPlayer } from './ui/VideoPlayer'
import { Books, BookDetail } from './ui/Books'
import { AudioPlayer } from './ui/AudioPlayer'
import { Search } from './ui/Search'
import { Settings } from './ui/Settings'
import './styles.css'

const tabs: { id: Tab; label: string; icon: string }[] = [
  { id: 'couch', label: 'Couch', icon: 'sofa' },
  { id: 'movies', label: 'Movies', icon: 'film' },
  { id: 'shows', label: 'Shows', icon: 'tv' },
  { id: 'books', label: 'Books', icon: 'books' },
  { id: 'search', label: 'Search', icon: 'search' }
]

function Shell() {
  const { tab, goTab, stack, resetKey, playing, pickStream, playError, setPlayError } = useApp()
  const top = stack[stack.length - 1]

  let page
  if (top?.name === 'detail') page = <Detail key={top.item.source + top.item.key} item={top.item} />
  else if (top?.name === 'book') page = <BookDetail key={top.id} id={top.id} />
  else if (tab === 'couch') page = <Home key={resetKey} />
  else if (tab === 'movies') page = <Library key={'m' + resetKey} kind="movie" />
  else if (tab === 'shows') page = <Library key={'s' + resetKey} kind="show" />
  else if (tab === 'books') page = <Books key={'b' + resetKey} />
  else if (tab === 'search') page = <Search key={'q' + resetKey} />
  else page = <Settings />

  return (
    <div className="app">
      <nav className="rail" aria-label="Menu">
        <img className="logo" src="/couchtater-web/logo.png" alt="Couch Tater" />
        {tabs.map(t => (
          <button key={t.id} className={tab === t.id && !top ? 'on' : ''} onClick={() => goTab(t.id)} aria-label={t.label}>
            <Icon name={t.icon} />
            {t.label}
          </button>
        ))}
        <div className="spacer" />
        <button className={tab === 'settings' && !top ? 'on' : ''} onClick={() => goTab('settings')} aria-label="Settings">
          <Icon name="gear" />
          Settings
        </button>
      </nav>
      <main className="main">{page}</main>
      <AudioPlayer />
      {pickStream && <StreamPicker item={pickStream} />}
      {playing && <VideoPlayer key={playing.url} request={playing} />}
      {playError && (
        <div className="sheet" onClick={() => setPlayError(undefined)}>
          <div className="panel">
            <h2>Couldn't play that</h2>
            <p className="error">{playError}</p>
            <button className="btn" onClick={() => setPlayError(undefined)}>OK</button>
          </div>
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProvider>
      <Shell />
    </AppProvider>
  </StrictMode>
)
