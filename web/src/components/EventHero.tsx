import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { StoryDetail } from '../data'
import { pickLang, useLang } from '../lang'
import { fmt, useUI, type UIKey } from '../ui'

/**
 * 剧情主视觉卡片（主线 / 活动 / 支线故事章节目录页顶部）。
 *
 * 游戏开屏页在客户端里是「分层贴图 + Timeline」，但 Timeline 只驱动几个组节点
 * （board_camera / board_title / 粒子），贴图之间是刚性跟随。之前按层各自动
 * 画，一播就散架（气球和篮筐脱开），所以这里只用合成好的一整张 poster.webp，
 * 整幅画做一次极慢推镜——图层不可能再错位。
 *
 * 艺术图优先级：
 *   1. EVENT_HERO 登记的专属开屏主视觉（public/event/<slug>/poster.webp，3:4）；
 *   2. 该单元的剧情封面 CG（public/cover/<hash>.webp，同样是 3:4）；
 *   3. 两者都没有 → 不渲染图片区，退化为纯文字卡片。
 * 换活动时只需在 public/event/<slug>/ 放 poster.webp 并登记 EVENT_HERO。
 */
const EVENT_HERO: Record<number, string> = {
  161: 'skyontherock',
  // A.C.P.U.! HO HO HOLD IT!：PART1/PART2 共用同一张主视觉。
  // 由 nikke_extract/scripts/compose_acpu_poster.py 从 event_enter 的 opening 分层合成
  // （prefab 是长卷 + Timeline，运行期位置要拟合，不能直接按 RectTransform 排）。
  162: 'acpuhohoholdit',
  164: 'acpuhohoholdit',
}

export function eventHeroSlug(id: number): string | null {
  return EVENT_HERO[id] ?? null
}

export default function EventHero({
  detail,
  slug,
  cover,
  summary,
}: {
  detail: StoryDetail
  slug: string | null
  cover?: string | null
  summary?: string
}) {
  // 专属 poster 优先，否则用剧情封面 CG；两者都无则 art = null
  const art = slug
    ? `/event/${slug}/poster.webp`
    : cover
      ? `/cover/${cover}.webp`
      : null
  const { lang } = useLang()
  const t = useUI()
  const locTitle = pickLang(lang, detail.title, detail.titles?.en, detail.titles?.ko, detail.titles?.ja)
  const kicker = t(`cat_${detail.cat}` as UIKey)
  const firstChapter = detail.segments[0]
  // 简介目前只有简体中文：中文界面优先展示，其他语言回退到首段摘录
  const hasSummary = lang === 'zh' && Boolean(summary?.trim())
  const preview = hasSummary ? summary!.trim() : (firstChapter?.l ?? [])
    .map((row) => pickLang(lang, row?.[2] ?? '', row?.[3], row?.[4], row?.[5]).replace(/\n/g, ' '))
    .filter(Boolean)
    .join(' ')
    .slice(0, 108)

  // 简介默认只展示 4 行；只有确实被截断时才出现展开按钮
  const ledeRef = useRef<HTMLParagraphElement | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)

  useEffect(() => {
    setExpanded(false)
    setOverflows(false)
  }, [detail.id])

  useEffect(() => {
    const el = ledeRef.current
    if (!el || !hasSummary) return
    const measure = () => {
      if (expanded) return
      setOverflows(el.scrollHeight > el.clientHeight + 2)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [preview, expanded, hasSummary])

  return (
    <section className={`event-hero${art ? '' : ' no-art'}`} aria-label={fmt(t('hero_card_aria'), { n: locTitle })}>
      {art && (
        <div className="eh-art">
          <div className="eh-stage">
            <img className="eh-poster" src={art} alt={fmt(t('hero_poster_alt'), { n: locTitle })} />
          </div>
        </div>
      )}

      <div className="eh-info">
        <span className="eh-kicker">{kicker}</span>
        <h2 className={`eh-title${slug ? '' : ' eh-title-alt'}`}>{locTitle}</h2>
        <div className="eh-meta">
          <span>{detail.segments.length} {t('unit_chapters')}</span>
          <span>{detail.segments.reduce((a, s) => a + s.l.length, 0)} {t('unit_lines')}</span>
          <span>{t('hero_text_lang')}</span>
        </div>
        {preview && (hasSummary ? (
          <div className={`eh-lede-wrap${expanded ? ' open' : ''}`}>
            <p ref={ledeRef} className="eh-lede full">{preview}</p>
            {overflows && (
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
        ) : (
          <p className="eh-lede">{preview}…</p>
        ))}
        <div className="eh-actions">
          <Link className="btn primary" to={`/story/${detail.id}?ch=0`}>{t('story_start')}</Link>
          {detail.id === 663 && (
            <Link className="btn eh-game-link" to="/game/fadingaffection">
              FADING AFFECTION
            </Link>
          )}
        </div>
      </div>
    </section>
  )
}
