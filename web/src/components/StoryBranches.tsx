import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { nf, type StoryBranch } from '../data'
import { pickLang, useLang } from '../lang'
import { useUI } from '../ui'

/**
 * 活动详情页主视觉卡下方的分支剧情小卡。
 *
 * 分支单元仍然有独立详情与直链，只是从剧情目录里隐藏；这里按 build/story_branches.json
 * 的映射把它们挂回父活动，避免 VOLT ROAD / BFG! CLEAN UP! 这类小游戏剧情散落成孤立卡片。
 */
const COLLAPSE_AT = 6

export default function StoryBranches({ branches, extra, extraCount }: {
  branches: StoryBranch[]
  /** 追加在分支卡前面的额外卡片（如小游戏入口）；不计入折叠阈值 */
  extra?: ReactNode
  /** extra 里实际有几张卡（一个活动可能挂多款小游戏）；缺省按 1 张算 */
  extraCount?: number
}) {
  const { lang } = useLang()
  const t = useUI()
  const [expanded, setExpanded] = useState(false)

  if (!branches?.length && !extra) return null
  const collapsible = branches.length > COLLAPSE_AT
  const shown = collapsible && !expanded ? branches.slice(0, COLLAPSE_AT) : branches

  return (
    <section className="story-branches" aria-label={t('story_branches')}>
      <div className="sb-head">
        <h2>{t('story_branches')}</h2>
        <span className="sb-count">{nf(branches.length + (extra ? extraCount ?? 1 : 0))}</span>
        {collapsible && (
          <button
            type="button"
            className="cast-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? t('story_cast_collapse') : t('story_cast_expand')}
          </button>
        )}
      </div>
      <div className="sb-row">
        {extra}
        {shown.map((b) => {
          const title = pickLang(lang, b.title, b.titles?.en, b.titles?.ko, b.titles?.ja)
          return (
            <Link key={b.id} to={`/story/${b.id}?ch=0`} className="sb-card">
              <div className="sb-cover">
                {b.cover
                  ? <img src={`/cover/${b.cover}.webp`} alt="" loading="lazy" />
                  : <span className="sb-fallback" aria-hidden>{title.slice(0, 1)}</span>}
              </div>
              <h3 className="sb-title">{title}</h3>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
