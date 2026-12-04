import { Link } from 'react-router-dom'

/**
 * 详情页分支卡区里的 FADING AFFECTION 小游戏入口。
 *
 * 样式与分支剧情小卡完全一致（封面 + 标题）；封面是动态标题 Spine 截出的
 * 一帧静态图（用 Playwright 驱动系统 Edge 对放大后的卡片截图，再裁 3:4），
 * 原始动画在 public/spine/MinigameTitle_fadingaffection_01/。
 */
export default function GameBranchCard() {
  return (
    <Link to="/game/fadingaffection" className="sb-card">
      <div className="sb-cover">
        <img src="/fading_ui/fadingaffection_cover.webp" alt="FADING AFFECTION" loading="lazy" />
      </div>
      <h3 className="sb-title">FADING AFFECTION</h3>
    </Link>
  )
}
