import { Link } from 'react-router-dom'
import { miniGamesFor } from '../games'

/**
 * 活动详情页分支卡区里的小游戏入口。
 *
 * 样式与分支剧情小卡完全一致（封面 + 标题）；挂哪几款由 games.ts 的注册表
 * 按活动的 bucket 决定（不写数字 id——重建数据库后 id 会漂移）。
 * 封面是各小游戏自己的 3:4 海报：FADING AFFECTION 是动态标题 Spine 截出的一帧
 * （原始动画在 public/spine/MinigameTitle_fadingaffection_01/）。
 */
export default function GameBranchCard({ bucket }: { bucket: string }) {
  return (
    <>
      {miniGamesFor(bucket).map((g) => (
        <Link key={g.id} to={`/game/${g.id}`} className="sb-card">
          <div className="sb-cover">
            <img src={g.cover} alt={g.title} loading="lazy" />
          </div>
          <h3 className="sb-title">{g.title}</h3>
        </Link>
      ))}
    </>
  )
}
