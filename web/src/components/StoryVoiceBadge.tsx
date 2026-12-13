import { useUI, voiceLangLabel } from '../ui'

/**
 * 剧情卡封面右上角的「有配音」小角标。
 * 点击由外层 <Link> 接管，这里只做视觉标识；langs 缺省/为空时不渲染。
 */
export default function StoryVoiceBadge({ langs }: { langs?: string[] }) {
  const t = useUI()
  if (!langs?.length) return null
  const title = `${t('story_voice_tag')} · ${langs.map((l) => voiceLangLabel(l, t)).join(' / ')}`
  return (
    <span className="story-voice" title={title} aria-label={title}>
      <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden>
        <path d="M11 5 6 9H2v6h4l5 4V5z" fill="currentColor" />
        <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"
          fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </span>
  )
}
