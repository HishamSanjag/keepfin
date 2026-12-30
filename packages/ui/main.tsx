import './webBridge'
import {createRoot} from 'react-dom/client'
import {installSpringVars} from './motion/cssVars'
import {loadUiPrefs} from './uiPrefs'
import './styles/fonts.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import './styles/shell.css'
import './styles/capture.css'
import './styles/preview.css'
import './styles/queue.css'
import './styles/library.css'
import './styles/gallery.css'
import './styles/video-list.css'
import './styles/mini-player.css'
import './styles/spaces.css'
import './styles/settings.css'
import './styles/appearance.css'
import './styles/whats-new.css'
import './styles/setup.css'
import './styles/activity.css'
import './styles/home.css'
import './styles/home-follow.css'
import './styles/player.css'
import './styles/frame.css'
import './styles/page.css'
import './styles/items.css'
import './styles/upload.css'
import './styles/phone.css'

installSpringVars()
// The screens read their saved layout when they load, so a server's per-person choices come first.
void loadUiPrefs().then(async () => {
  const [{App}, {initAppearance}, {startStore}] = await Promise.all([import('./App'), import('./appearance'), import('./store')])
  initAppearance()
  startStore()
  createRoot(document.getElementById('root')!).render(<App />)
})