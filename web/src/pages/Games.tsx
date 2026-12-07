import { useEffect, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { MINI_GAMES, gameIsNew, gameText, type MiniGame } from '../games'
import { loadStoryIndex, type StoryUnit } from '../data'
import { pickLang, useLang } from '../lang'
import { fmt, useUI, type UIKey } from '../ui'
import { usePageTitle } from '../usePageTitle'

/**
 * 小游戏选择页（/game）。
 *
 * 顶栏「小游戏」原先直连 FADING AFFECTION；小游戏会越来越多，所以改成先到这里再选。
 * 卡片读 games.ts 的注册表——新游戏加一条记录、注册好路由就会出现在这里，
 * 所属活动详情页的入口卡也是同一份注册表驱动的。
 */
export default function Games() {
  const t = useUI()
  usePageTitle(t('nav_minigame'))
  const [units, setUnits] = useState<StoryUnit[] | null>(null)

  // 只为了给每张卡挂一条「所属活动」的链接；索引读不到时卡片照常显示，只是没有这一行
  useEffect(() => {
    loadStoryIndex().then(setUnits).catch(() => setUnits([]))
  }, [])

  const eventOf = (g: MiniGame) =>
    units?.find((u) => u.cat === 'event' && u.bucket.includes(g.eventBucket))

  return (
    <div className="wrap games-page">
      <div className="sec-head">
        <div>
          <div className="idx">MINI GAME</div>
          <h2>{t('games_title')}</h2>
        </div>
        <div className="meta">{MINI_GAMES.length} TITLES</div>
      </div>
      <p className="games-lead">{t('games_lead')}</p>

      <div className="games-grid">
        {MINI_GAMES.map((g, i) => (
          <GameTile key={g.id} g={g} no={i + 1} event={eventOf(g)} />
        ))}
      </div>

      <p className="pager-note">{t('games_note')}</p>
    </div>
  )
}

const STAT_KEY = { routes: 'games_stat_routes', locations: 'games_stat_locations', endings: 'games_stat_endings' } as const

function GameTile({ g, no, event }: { g: MiniGame; no: number; event?: StoryUnit }) {
  const t = useUI()
  const { lang } = useLang()
  const stats = (['routes', 'locations', 'endings'] as const)
    .map((k) => {
      const n = g.stats?.[k]
      return n != null ? fmt(t(STAT_KEY[k] as UIKey), { n }) : null
    })
    .filter((s): s is string => !!s)
  // 活动名按内容语言取；索引里没带其他语言时回退简中标题
  const eventTitle = event
    ? pickLang(lang, event.title, event.titles?.en, event.titles?.ko, event.titles?.ja)
    : null

  return (
    <article className="game-tile" style={{ '--g-accent': g.accent } as CSSProperties}>
      <Link to={`/game/${g.id}`} className="game-tile-main" aria-label={`${g.title} · ${gameText(lang, g.subtitle)}`}>
        <div className="game-poster">
          <img src={g.cover} alt="" loading="lazy" />
          <span className="game-no">No.{String(no).padStart(2, '0')}</span>
          {gameIsNew(g) && <span className="game-new">{t('games_new')}</span>}
        </div>
        <div className="game-body">
          <h3>{g.title}</h3>
          <p className="game-sub">{gameText(lang, g.subtitle)}</p>
          <p className="game-lead">{gameText(lang, g.lead)}</p>
          {stats.length > 0 && (
            <div className="game-meta">
              {stats.map((s) => <span key={s} className="tag">{s}</span>)}
            </div>
          )}
          <span className="game-go">{t('games_enter')} <i aria-hidden>→</i></span>
        </div>
      </Link>
      {event && eventTitle && (
        <Link className="game-event" to={`/story/${event.id}?ch=0`} title={event.title}>
          {t('games_from_event')}：{eventTitle}
        </Link>
      )}
    </article>
  )
}
