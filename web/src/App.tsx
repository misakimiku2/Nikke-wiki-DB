import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { Link, NavLink, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import Home from './pages/Home'
import Characters from './pages/Characters'
import CharacterDetail from './pages/CharacterDetail'
import Story from './pages/Story'
import StoryReader from './pages/StoryReader'
import Search from './pages/Search'
import Notice, { NoticeDetail } from './pages/Notice'
import CgGallery from './pages/CgGallery'
import CgView from './pages/CgView'
import CgAlbums from './pages/CgAlbums'
import StoryCovers from './pages/StoryCovers'
import Games from './pages/Games'
import WhiteMemory from './pages/WhiteMemory'
import FadingAffection from './pages/FadingAffection'
import FadingUiEditor from './pages/FadingUiEditor'
import CgSceneEditor from './pages/CgSceneEditor'
import { applyTheme, getInitialTheme, type Theme } from './theme'
import { LANGS, useLang } from './lang'
import { useUI, type UIKey } from './ui'

/** 顶栏导航（桌面横排 / 移动端抽屉共用同一份配置；drawerOnly 只进抽屉；
    iconOnly 桌面只显示图标，抽屉里仍显示文字） */
const NAV: { to: string; end?: boolean; label: UIKey; drawerOnly?: boolean; iconOnly?: boolean }[] = [
  /* 搜索放最前：桌面用放大镜图标，给常用导航字标腾出位置 */
  { to: '/search', label: 'nav_search', iconOnly: true },
  { to: '/', end: true, label: 'nav_home' },
  { to: '/characters', label: 'nav_characters' },
  { to: '/story', label: 'nav_story' },
  { to: '/cg', label: 'nav_cg' },
  /* 小游戏先进选择页（/game）：注册表在 games.ts，各游戏有自己的 /game/<id> */
  { to: '/game', label: 'nav_minigame' },
  { to: '/notice', label: 'notice_title', drawerOnly: true },
]

/**
 * 点进新页面回到顶部。之前没有这一步，从列表页深处点进角色页会保留列表的
 * 滚动位置，直接落在页面中段（马士丁这类短页面正好是巴拉短信区）。
 * 浏览器前进/后退（POP）不抢，保留原位置。
 */
function ScrollToTop() {
  const { pathname } = useLocation()
  const navType = useNavigationType()
  useEffect(() => {
    if (navType === 'POP') return
    window.scrollTo(0, 0)
  }, [pathname, navType])
  return null
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme)
  const { lang, setLang } = useLang()
  const t = useUI()
  /** 当前内容语言（按钮上显示短码，下拉里列出全称） */
  const currentLang = LANGS.find((l) => l.key === lang) ?? LANGS[0]
  const [menuOpen, setMenuOpen] = useState(false)
  const [langOpen, setLangOpen] = useState(false)
  const langMenuRef = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  // 路由变化收起移动端抽屉 / 语言下拉；抽屉打开时锁住页面滚动
  useEffect(() => {
    setMenuOpen(false)
    setLangOpen(false)
  }, [pathname])
  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [menuOpen])
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])
  // 语言下拉：点外部或按 Esc 收起
  useEffect(() => {
    if (!langOpen) return
    const onDown = (e: PointerEvent) => {
      if (!langMenuRef.current?.contains(e.target as Node)) setLangOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setLangOpen(false) }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [langOpen])

  /**
   * 切换主题。支持 View Transitions 的浏览器从点击处做圆形遮罩向四周扩散；
   * 不支持的浏览器回退为原有的整体渐变。
   */
  const toggleTheme = (e: MouseEvent<HTMLButtonElement>) => {
    const next = theme === 'dark' ? 'light' : 'dark'
    // 圆心取点击处；键盘触发（clientX/Y 为 0）时取按钮中心
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX || rect.left + rect.width / 2
    const y = e.clientY || rect.top + rect.height / 2

    // 清掉 URL 上的 theme 参数，否则刷新会被它覆盖
    const url = new URL(window.location.href)
    if (url.searchParams.has('theme')) {
      url.searchParams.delete('theme')
      window.history.replaceState(null, '', url.toString())
    }

    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void>; ready: Promise<void> }
    }
    if (!doc.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTheme(next)
      return
    }

    // 切换期间关掉页面自己的颜色渐变，圆形遮罩里呈现的才是干净的新主题
    const root = document.documentElement
    root.classList.add('theme-switching')
    const vt = doc.startViewTransition(() => {
      flushSync(() => setTheme(next))
    })
    vt.ready
      .then(() => {
        const maxR = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
        try {
          root.animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${maxR}px at ${x}px ${y}px)`] },
            { duration: 520, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' },
          )
        } catch {
          /* WAAPI 不支持 pseudoElement 时退回默认交叉淡入 */
        }
      })
      .catch(() => {})
    vt.finished.finally(() => root.classList.remove('theme-switching'))
  }

  return (
    <>
      <ScrollToTop />
      <header className="topbar">
        <div className="topbar-in">
          <Link to="/" className="brand">
            <img className="brand-logo" src="/site-logo.webp" alt="NIKKE 资料库" />
          </Link>
          <nav className="nav">
            {NAV.filter((n) => !n.drawerOnly).map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                title={n.iconOnly ? t(n.label) : undefined}
                aria-label={n.iconOnly ? t(n.label) : undefined}
                className={({ isActive }) => [isActive ? 'on' : '', n.iconOnly ? 'nav-icon' : ''].filter(Boolean).join(' ')}
              >
                {n.iconOnly ? <SearchIcon /> : t(n.label)}
              </NavLink>
            ))}
          </nav>
          <div className="topbar-actions">
            <div className="lang-menu" ref={langMenuRef}>
              <button
                className="lang-toggle"
                onClick={() => setLangOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={langOpen}
                title={`内容语言：${currentLang.label}`}
                aria-label={`内容语言：${currentLang.label}`}
              >
                <span>{currentLang.short}</span>
                <ChevronIcon />
              </button>
              {langOpen && (
                <div className="lang-dropdown" role="menu">
                  {LANGS.map((l) => (
                    <button
                      key={l.key}
                      role="menuitemradio"
                      aria-checked={lang === l.key}
                      className={lang === l.key ? 'on' : ''}
                      onClick={() => {
                        setLang(l.key)
                        setLangOpen(false)
                      }}
                    >
                      <span>{l.label}</span>
                      <i aria-hidden>{l.short}</i>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              className="theme-toggle"
              onClick={toggleTheme}
              title={theme === 'dark' ? '切换到亮色' : '切换到暗色'}
              aria-label="切换主题"
            >
              {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
            </button>
            {/* 移动端：导航收进抽屉（≤860px 显示按钮，桌面隐藏） */}
            <button
              className="menu-toggle"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-label={menuOpen ? '关闭菜单' : '打开菜单'}
            >
              {menuOpen ? <CloseIcon /> : <MenuIcon />}
            </button>
          </div>
        </div>
      </header>
      {menuOpen && (
        <div className="mobile-menu" onClick={() => setMenuOpen(false)}>
          <nav className="mobile-nav" onClick={(e) => e.stopPropagation()} aria-label="站点导航">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) => (isActive ? 'on' : '')}
                onClick={() => setMenuOpen(false)}
              >
                {t(n.label)}
                <i aria-hidden>→</i>
              </NavLink>
            ))}
          </nav>
        </div>
      )}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/characters" element={<Characters />} />
        <Route path="/characters/:id" element={<CharacterDetail />} />
        <Route path="/story" element={<Story />} />
        <Route path="/story/:id" element={<StoryReader />} />
        <Route path="/search" element={<Search />} />
        <Route path="/notice" element={<Notice />} />
        <Route path="/notice/:slug" element={<NoticeDetail />} />
        <Route path="/cg" element={<CgGallery />} />
        <Route path="/cg/:name" element={<CgView />} />
        <Route path="/game" element={<Games />} />
        <Route path="/game/whitememory" element={<WhiteMemory />} />
        <Route path="/game/fadingaffection" element={<FadingAffection />} />
        {/* UI 拼图编辑器同样是 dev-only：把原版 UI 纹理拖到画布上肉眼拼位置，
            导出 JSON / CSS 后再精确落到 fading.css，省去靠截图描述的往返 */}
        {import.meta.env.DEV && <Route path="/game/fadingaffection/editor" element={<FadingUiEditor />} />}
        {/* 动态 CG 场景拼接（只服务活动首页那种多模型 CG，与小游戏 UI 编辑器无关） */}
        {import.meta.env.DEV && <Route path="/game/cgscene" element={<CgSceneEditor />} />}
        {/* 图集整理后台只存在于 dev：import.meta.env.DEV 在生产构建里被静态替换成
            false，这条路由（连同未用到的导入）会被整体摇掉，正式站点没有入口 */}
        {import.meta.env.DEV && <Route path="/cg/albums" element={<CgAlbums />} />}
        {import.meta.env.DEV && <Route path="/story/covers" element={<StoryCovers />} />}
        <Route path="*" element={<Stub code="404" title="页面不存在" note="回到首页" />} />
      </Routes>
    </>
  )
}

/** 顶栏搜索：桌面导航里的放大镜图标 */
function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.6-3.6" />
    </svg>
  )
}

/** 语言下拉按钮上的小箭头 */
function ChevronIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

/** 移动端抽屉开关：三横线 / 关闭叉 */
function MenuIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  )
}

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />
    </svg>
  )
}

function Stub({ code, title, note }: { code: string; title: string; note: string }) {
  return (
    <div className="wrap">
      <div className="sec-head">
        <div>
          <div className="idx">{code}</div>
          <h2>{title}</h2>
        </div>
      </div>
      <div className="empty">
        {note}
        <div style={{ marginTop: 26 }}>
          <Link to="/" className="btn">
            返回首页
          </Link>
        </div>
      </div>
    </div>
  )
}
