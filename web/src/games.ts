import type { ContentLang } from './lang'
import { pickLang } from './lang'

/**
 * 小游戏注册表——选择页（/game）与各活动详情页的入口卡都从这里读。
 * 新小游戏上站时：加一条记录 + 在 App.tsx 注册 `/game/<id>` 路由即可，
 * 选择页卡片、活动页入口卡、NEW 角标都会自动跟上。
 */

/** 四语文案：zh = 简中原文，顺序与站内 Locale_* 数据列一致 */
export type GameText = { zh: string; en: string; ko: string; ja: string }

export type MiniGame = {
  /** 稳定 id，同时是路由段：/game/<id> */
  id: string
  /** 标题 logo 文字（各语言区通用，不翻译） */
  title: string
  subtitle: GameText
  /** 一句话简介（选择页卡片） */
  lead: GameText
  /** 所属活动剧情单元的 bucket 片段。按 bucket 判定而不是数字 id——
   *  重建数据库后 id 会漂移（Marian 曾是 663，现为 670），bucket 是稳定的。 */
  eventBucket: string
  /** 3:4 海报（600×800 webp），也是活动详情页入口卡的封面 */
  cover: string
  /** 卡片点缀色：取自该小游戏自己的界面配色 */
  accent: string
  /** 上站日期（YYYY-MM-DD） */
  added: string
  /** NEW 角标展示到哪一天（YYYY-MM-DD，含当天）；不写就不亮 */
  freshUntil?: string
  /** 规模数字，只用于展示 */
  stats?: { endings?: number; routes?: number; locations?: number }
}

export const MINI_GAMES: MiniGame[] = [
  {
    id: 'fadingaffection',
    title: 'FADING AFFECTION',
    subtitle: { zh: '渐逝的爱意', en: 'Fading Affection', ko: '사라지는 애정', ja: '消えゆく愛情' },
    lead: {
      zh: '三段记录，三种人生。每一次死亡都会留下记忆，每一个结局都可能改写前路。记忆是钥匙，开启新的路线、地点与真相。',
      en: 'Three records, three lives. Every death leaves a memory, and every ending may rewrite the path ahead. Memories are keys, opening new routes, places, and truths.',
      ko: '세 개의 기록, 세 개의 인생. 모든 죽음은 기억을 남기고, 모든 결말은 앞길을 바꿀 수 있습니다. 기억은 열쇠이며, 새로운 경로와 장소, 진실을 열어갑니다.',
      ja: '三つの記録、三つの人生。すべての死は記録を残し、すべての結末が前路を変える可能性があります。記録は鍵であり、新しいルート、場所、真実を開きます。',
    },
    eventBucket: 'event_marian',
    cover: '/fading_ui/fadingaffection_cover.webp',
    accent: '#8fb3cf',
    added: '2026-11-22',
    stats: { routes: 3, endings: 35 },
  },
  {
    id: 'whitememory',
    title: 'WHITE MEMORY',
    subtitle: { zh: '白色记忆', en: 'White Memory', ko: '화이트 메모리', ja: 'ホワイトメモリー' },
    lead: {
      zh: '一头突然出现的鹿，把白雪公主引进了森林。岔路口的每一次选择都通向不同的记忆，结局与道具会留在这台随身听里。',
      en: 'A deer that appears from nowhere leads Snow White into the forest. Every fork in the road leads to a different memory, and endings and items stay on this walkman.',
      ko: '어디선가 나타난 사슴이 스노우 화이트를 숲으로 이끕니다. 갈림길의 모든 선택은 다른 기억으로 이어지고, 결말과 아이템은 이 워크맨에 남습니다.',
      ja: 'どこからか現れた一頭の鹿が、スノーホワイトを森へ誘います。分かれ道のすべての選択は異なる記憶へ通じ、結末とアイテムはこのウォークマンに残ります。',
    },
    eventBucket: 'event_overzone',
    cover: '/whitememory/cover.webp',
    accent: '#e58a1e',
    added: '2026-12-05',
    freshUntil: '2027-01-05',
    stats: { locations: 4, endings: 21 },
  },
]

export const gameText = (lang: ContentLang, t: GameText): string => pickLang(lang, t.zh, t.en, t.ko, t.ja)

export function gameById(id: string): MiniGame | undefined {
  return MINI_GAMES.find((g) => g.id === id)
}

/** 某个活动详情页该挂哪些小游戏入口卡（按 bucket 判定） */
export function miniGamesFor(bucket: string): MiniGame[] {
  return MINI_GAMES.filter((g) => bucket.includes(g.eventBucket))
}

/** NEW 角标：日期落在 freshUntil（含当天）之前才亮。写死截止日而不是「上站后 N 天」——
 *  补录的老游戏不该因为上站日期晚就顶着一个 NEW。 */
export function gameIsNew(g: MiniGame, now = Date.now()): boolean {
  if (!g.freshUntil) return false
  // 截止日按本地当天 24:00 算：'2027-01-05' 会被解析成 UTC 零点，东八区要再加一天
  const end = Date.parse(g.freshUntil) + 86400_000
  return Number.isFinite(end) && now < end
}
