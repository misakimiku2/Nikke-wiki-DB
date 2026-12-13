import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  accentFor, charPortraitSmall, loadCharImages, loadCharMi, loadCharacters, loadStoryCast,
  isStoryUnitVisible, loadStoryFlow, loadStoryIndex, loadStorySms, loadStoryUnit, loadStoryVoice, mainBase, nf,
  type CharImages, type Character, type CounselFlow, type StoryCgRef, type StoryDetail, type StorySmsData, type StorySmsGroup, type StorySegment, type StoryUnit, type StoryVoiceEvent, type StoryVoiceSpan,
} from '../data'
import SpinePlayer from '../components/SpinePlayer'
import PlayPauseIcon from '../components/PlayPauseIcon'
import StorySmsInline from '../components/StorySmsInline'
import EventHero, { eventHeroSlug } from '../components/EventHero'
import StoryBranches from '../components/StoryBranches'
import GameBranchCard from '../components/GameBranchCard'
import commanderAvatar from '../assets/commander.webp'
import { miniGamesFor } from '../games'
import { usePageTitle } from '../usePageTitle'
import { commanderName, pickLang, useLang, type ContentLang } from '../lang'
import { fmt, useUI, voiceLangLabel, type UIKey } from '../ui'

/** 段落标题按内容语言取值（ts = [en, ko, ja]），缺语言回退中文。 */
function segTitle(lang: ContentLang, seg: Pick<StorySegment, 't' | 'ts'>): string {
  return pickLang(lang, seg.t, seg.ts?.[0], seg.ts?.[1], seg.ts?.[2])
}

type Frame = {
  fg: string | null
  /** 有实时模型的 CG 名；阅读背景直接播模型，不再用离线合成动图 */
  fgSpine: string | null
  /** 背景图 hash；null = 空（清空/黑屏转场命令帧不渲染，舞台保持空） */
  bg: string | null
  /** 点击背景时打开二级查看页所用的 CG 名 */
  n: string | null
}

/** 纯色板命令帧的名字（black/none 转场）：没有对应 CG 页面，点击层不得以它们为目标 */
const CG_CMD_NAMES = new Set(['black', 'none'])
const COMMANDER_AVATAR = commanderAvatar
const COMMANDER_SPIDS = new Set(['Self', 'Choice', 'commander', 'commander_op_r'])

/** 阅读器书签：记录单元 + 单元内全局行号，跳转复用 `?line=` 深链定位。 */
type StoryBookmark = {
  key: string
  unitId: number
  line: number
  title: string
  chapter: number | null
  chapterTitle: string
  speaker: string
  text: string
  at: number
}

const BOOKMARK_STORE = 'story-bookmarks'

function loadStoryBookmarks(): StoryBookmark[] {
  try {
    const raw = localStorage.getItem(BOOKMARK_STORE)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter((b) => b && typeof b.key === 'string') : []
  } catch { return [] }
}

function saveStoryBookmarks(list: StoryBookmark[]) {
  try { localStorage.setItem(BOOKMARK_STORE, JSON.stringify(list)) } catch { /* ignore */ }
}

/** 阅读进度按「剧情 + 章节」存 sessionStorage，供从角色页返回时恢复。 */
function storyScrollKey(detail: StoryDetail, chapterParam: string | null): string {
  const multi = CHAPTER_CATS.has(detail.cat) && detail.segments.length > 1
  if (!multi || chapterParam === null) return `story-scroll:${detail.id}:all`
  const n = Number(chapterParam)
  return Number.isInteger(n) && n >= 0 && n < detail.segments.length
    ? `story-scroll:${detail.id}:${n}`
    : `story-scroll:${detail.id}:all`
}

/** 剧情语音共用一个 AudioContext 和最近几张章节雪碧图，避免为每句台词建新上下文。 */
const STORY_AUDIO: { ctx: AudioContext | null; cache: Map<string, AudioBuffer> } = {
  ctx: null, cache: new Map(),
}

function storyAudioCtx(): AudioContext {
  if (!STORY_AUDIO.ctx) {
    const Ctor = window.AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) throw new Error('当前浏览器不支持 Web Audio')
    STORY_AUDIO.ctx = new Ctor()
  }
  return STORY_AUDIO.ctx
}

function cacheStoryBuffer(url: string, buf: AudioBuffer) {
  STORY_AUDIO.cache.set(url, buf)
  while (STORY_AUDIO.cache.size > 8) {
    const first = STORY_AUDIO.cache.keys().next().value
    if (first === undefined) break
    STORY_AUDIO.cache.delete(first)
  }
}

/**
 * 语音包缓存：Cloudflare Pages 不认 Range（整包 200 返回），所以按包整取一次、
 * 之后所有段落都从内存里切字节。只留最近 2 个包，避免占太多内存。
 */
const STORY_PACKS = new Map<string, Promise<ArrayBuffer>>()
function loadStoryPack(url: string): Promise<ArrayBuffer> {
  const hit = STORY_PACKS.get(url)
  if (hit) return hit
  const p = fetch(url, { cache: 'force-cache' }).then((r) => {
    if (!r.ok) throw new Error(`voice ${r.status}`)
    return r.arrayBuffer()
  })
  p.catch(() => STORY_PACKS.delete(url))
  STORY_PACKS.set(url, p)
  while (STORY_PACKS.size > 2) {
    const first = STORY_PACKS.keys().next().value
    if (first === undefined) break
    STORY_PACKS.delete(first)
  }
  return p
}

/** 没有角色档案的 NPC / 指挥官使用的默认头像。 */
function DefaultAvatar() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="14.5" r="7.5" fill="currentColor" />
      <path d="M5 37c.8-8.5 6.4-13 15-13s14.2 4.5 15 13z" fill="currentColor" />
    </svg>
  )
}

/** 正文渲染序列：普通台词行，或一组选项（数字为段内 0-based 行下标） */
type SeqItem = { t: 'line'; i: number } | { t: 'choice'; lines: number[] }

function BookmarkIcon({ filled = false, size = 14 }: { filled?: boolean; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path
        d="M6.8 3.2h10.4a.9.9 0 0 1 .9.9V21l-6.1-4.2L5.9 21V4.1a.9.9 0 0 1 .9-.9z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  )
}

type Block = {
  t: string
  g: string
  lines: { sp: string; spid: string; txt: string; no: number; cid?: number }[]
  runs: Map<number, number>
  seq: SeqItem[]
  vk?: Record<string, string>
  kc?: Record<string, number>
}

/** 这些分类按「章节列表 → 单章正文」阅读。主线各章含多节，也走章节列表。 */
const CHAPTER_CATS = new Set(['main', 'event', 'nikke', 'favorite', 'gaiden', 'sub', 'side_story'])

/** 解析一组 CG → 前景帧 + 配对背景层（游戏中动态 CG = bg 层 + Spine 前景层） */
function resolveCg(list: StoryCgRef[]): Frame {
  if (!list.length) return { fg: null, fgSpine: null, bg: null, n: null }
  const fgItem = list.find((x) => !x.n.endsWith('_bg') && x.n !== 'black')
  if (fgItem) {
    const base = fgItem.n.replace(/_bg$/, '')
    // 动态合集成员帧（上游只给背景板 token，导出端前插了封面主帧）：尾随的
    // 成员图只是原 token 记录，不进 bg 层——封面模型自带完整背景，垫板会
    // 与模型的背景错位重影
    const pair = list.find((x) => x.n === base + '_bg')
    return {
      fg: fgItem.h,
      fgSpine: fgItem.d || null,
      bg: pair ? pair.h : null,
      n: fgItem.n,
    }
  }
  // 黑屏转场命令帧（bg 列表末值 black，空 hash 纯色板）：不再渲染纯黑——
  // 纯色转场在阅读器里观感奇怪，black 与 none 一样保持空舞台；
  // 数据里的 black 标记仅保留场景切换语义（分片/审计用），前端不画。
  if (list[0].n === 'black') return { fg: null, fgSpine: null, bg: null, n: 'black' }
  // 只有一块背景板（token 是 X_bg 或 cgb 场景板）：d 带模型名时照样播模型，
  // 旧版这里丢掉 d，X_bg 行只剩背景板不动
  return { fg: null, fgSpine: list[0].d || null, bg: list[0].h, n: list[0].n }
}

/**
 * 阅读 CG 背景：桌面在右侧大区域，移动端（≤980px）铺满整个阅读区。
 * 透明度完全由滚动进度驱动（无定时动画）——滚轮往下滚渐显、往回滚渐隐。
 * bg 层 + 前景层双层合成；动态 CG 的前景层在静态合成图加载后换成实时 Spine 模型。
 * 点击背景跳到 CG 二级查看页。
 *
 * 显示区间按「行」切分：段落在第 N 行切到某张 CG 时，这张图从该行一直显示到
 * 下一次切换（或本段结束），而不是整段都顶着一张图。
 *
 * 容器不透明度 = JS 写入的滚动进度 --cov × CSS 上限 --rb-max：
 * 移动端背景铺在正文后面，上限压得更低保证可读性（数值见 index.css）。
 */
function StoryCgBg({
  frames,
  onOpen,
  btnGate,
  pauseWhileScrolling,
}: {
  frames: Frame[]
  onOpen: (name: string) => void
  /** 额外显示门槛（移动端 HUD 收起时为 false），paint 每帧读 ref */
  btnGate?: React.MutableRefObject<boolean>
  /** 移动端：滚动时暂停实时模型渲染，把 GPU 让给滚动 */
  pauseWhileScrolling?: boolean
}) {
  const t = useUI()
  const btnRef = useRef<HTMLButtonElement>(null)
  const fgSlots = [useRef<HTMLImageElement>(null), useRef<HTMLImageElement>(null)]
  const bgSlots = [useRef<HTMLImageElement>(null), useRef<HTMLImageElement>(null)]
  const fgActive = useRef(0)
  const bgActive = useRef(0)
  const curFg = useRef<string | null>(null)
  const curBg = useRef<string | null>(null)
  const spansRef = useRef<{ top: number; bottom: number; run: number }[]>([])
  const raf = useRef(0)
  const paintRef = useRef<() => void>(() => {})
  const framesRef = useRef(frames)
  framesRef.current = frames

  /** 邻近 CG 预取：滚到下一段前把图放进浏览器缓存，换图时不用当场解码掉帧 */
  const prefetched = useRef(new Set<string>())
  const lastRun = useRef(-1)
  const lastCov = useRef(-1)
  const prefetch = (hash: string | null) => {
    if (!hash || prefetched.current.has(hash)) return
    prefetched.current.add(hash)
    const img = new Image()
    img.decoding = 'async'
    img.src = `/img/l/${hash}.webp`
  }

  // 实时模型：只在当前可见区间是动态 CG 时挂载，滚走就卸载，避免后台空转
  const [spineName, setSpineName] = useState<string | null>(null)
  const [spineKey, setSpineKey] = useState(0)
  const curSpine = useRef<string | null>(null)
  const spineReady = useRef(false)
  const spineLayerRef = useRef<HTMLDivElement>(null)
  /** 所有画面层合成完之后，由这个容器统一施加不透明度 */
  const layersRef = useRef<HTMLDivElement>(null)

  const onModelReady = () => {
    spineReady.current = true
    paintRef.current()
  }

  // 缓存每一段 CG 的行区间（文档坐标）
  const measure = () => {
    const sy = window.scrollY
    const spans: { top: number; bottom: number; run: number }[] = []
    document.querySelectorAll<HTMLElement>('.seg[data-g]').forEach((el) => {
      const anchors = Array.from(el.querySelectorAll<HTMLElement>('[data-run]'))
      if (!anchors.length) return
      const segBottom = el.getBoundingClientRect().bottom + sy
      anchors.forEach((a, i) => {
        const top = a.getBoundingClientRect().top + sy
        const bottom =
          i + 1 < anchors.length ? anchors[i + 1].getBoundingClientRect().top + sy : segBottom
        spans.push({ top, bottom, run: Number(a.dataset.run) })
      })
    })
    spans.sort((a, b) => a.top - b.top)
    spansRef.current = spans
  }

  useEffect(() => {
    // 等字体/布局稳定后测量并立即重绘（mount 时 paint 跑在 measure 前，行坐标还没缓存）
    const remeasure = () => { measure(); paint() }
    const t1 = window.setTimeout(remeasure, 60)
    const t2 = window.setTimeout(remeasure, 400)

    const FADE = 0.55 // 渐变区占视口高度的比例
    // 两层（背景图 + 人物切片）各自必须保持不透明，否则会「透过人物看到背景」。
    // 整体淡入淡出只施加在合成后的容器上；不透明度上限 --rb-max 按断点/主题在 CSS 里定，
    // JS 只负责写入 0~1 的滚动进度（--cov），移动端正文压在图上，上限比桌面低得多。

    // 双槽交叉换图：写入非活动槽，返回新活动槽下标
    const swap = (slots: typeof fgSlots, active: React.MutableRefObject<number>, hash: string) => {
      const nextIdx = 1 - active.current
      const img = slots[nextIdx].current
      if (!img) return active.current
      img.style.opacity = '0'
      img.src = `/img/l/${hash}.webp`
      img.onload = () => { img.onload = null; paintRef.current() }
      img.style.zIndex = '2'
      const prev = slots[active.current].current
      if (prev) prev.style.zIndex = '1'
      active.current = nextIdx
      return nextIdx
    }

    const paint = () => {
      raf.current = 0
      const spans = spansRef.current
      if (!spans.length) return
      const sy = window.scrollY
      const vh = window.innerHeight
      const zone = vh * FADE

      // 取可视权重最高的 CG 区间：进入/退出深度连续计算
      let best = -1
      let bestCov = 0
      for (const s of spans) {
        const overlap = Math.min(s.bottom, sy + vh) - Math.max(s.top, sy)
        if (overlap <= 0) continue
        const inD = Math.min(1, (sy + vh - s.top) / zone)
        const outD = Math.min(1, (s.bottom - sy) / zone)
        const w = Math.min(inD, outD)
        if (w > bestCov) { bestCov = w; best = s.run }
      }

      const frame = best >= 0 && bestCov > 0.001 ? framesRef.current[best] : null

      // 跑到新的 CG 区间时，顺手预取前后相邻帧（每个图只取一次）
      if (best !== lastRun.current) {
        lastRun.current = best
        for (const i of [best + 1, best - 1]) {
          const near = framesRef.current[i]
          if (!near) continue
          prefetch(near.fg)
          prefetch(near.bg)
        }
      }

      const wantSpine = frame?.fgSpine || null
      if (wantSpine !== curSpine.current) {
        curSpine.current = wantSpine
        spineReady.current = false
        setSpineName(wantSpine)
        setSpineKey((k) => k + 1)
      }

      // 合成后的统一不透明度：两层先不透明地叠好，再整体淡入/淡出。
      // 变化小于 0.2% 时不写，减少滚动途中无意义的重绘
      const cov = Math.min(1, bestCov)
      if (layersRef.current && Math.abs(cov - lastCov.current) > 0.002) {
        lastCov.current = cov
        layersRef.current.style.setProperty('--cov', String(cov))
      }

      const btn = btnRef.current
      const setFg = (hash: string | null, hasSpine: boolean, name: string | null) => {
        if (hash && hash !== curFg.current) {
          const nextIdx = 1 - fgActive.current
          const img = fgSlots[nextIdx].current
          if (img) {
            img.style.opacity = '0'
            img.src = `/img/l/${hash}.webp`
            img.onload = () => { img.onload = null; paintRef.current() }
            img.style.zIndex = '2'
            const prev = fgSlots[fgActive.current].current
            if (prev) prev.style.zIndex = '1'
            fgActive.current = nextIdx
          }
          curFg.current = hash
        }
        const img = fgSlots[fgActive.current].current
        // 动态 CG：静态合成图先顶着，模型渲染出第一帧后让位。
        // 层本身只用 0/1 表示显隐，绝不单独半透明，否则人物会透出后面的背景图。
        const cover = hasSpine && spineReady.current ? 0 : 1
        if (img) {
          img.style.opacity = hash ? String(cover) : '0'
          // 命令帧（black/none）没有 CG 页面；隐藏时清掉旧目标，
          // 否则透明层被点穿会跳到失效的 /cg/<名字>
          if (name && !CG_CMD_NAMES.has(name) && hash) img.dataset.cg = name
          else delete img.dataset.cg
        }
        if (btn) {
          const show = !!hash && bestCov > 0.01 && (btnGate?.current ?? true)
          btn.style.opacity = show ? String(Math.min(1, bestCov)) : '0'
          // 淡出状态下别再吃点击（移动端按钮浮在正文之上，透明时不能挡操作）
          btn.style.pointerEvents = show ? 'auto' : 'none'
          if (name && !CG_CMD_NAMES.has(name) && hash) btn.dataset.cg = name
          else delete btn.dataset.cg
        }
        if (!hash) curFg.current = null
      }
      const setBg = (hash: string | null, name: string | null) => {
        if (hash && hash !== curBg.current) {
          swap(bgSlots, bgActive, hash)
          curBg.current = hash
        }
        const img = bgSlots[bgActive.current].current
        if (img) {
          img.style.opacity = hash ? '1' : '0'
          if (name && !CG_CMD_NAMES.has(name) && hash) img.dataset.cg = name
          else delete img.dataset.cg
        }
      }

      if (!frame) {
        setFg(null, false, null)
        setBg(null, null)
        if (btn) { btn.style.opacity = '0'; btn.style.pointerEvents = 'none' }
        if (spineLayerRef.current) spineLayerRef.current.style.opacity = '0'
        return
      }
      setFg(frame.fg, !!wantSpine, frame.n)
      setBg(frame.bg, frame.n)
      if (spineLayerRef.current) {
        spineLayerRef.current.style.opacity = wantSpine && spineReady.current ? '1' : '0'
      }
    }
    paintRef.current = paint

    const onScroll = () => { if (!raf.current) raf.current = requestAnimationFrame(paint) }
    // 移动端地址栏收放会频繁触发 resize，但宽度没变、行坐标也没变：
    // 只有宽度变化才重新测量，避免滚动途中反复 getBoundingClientRect 造成卡顿
    let lastW = window.innerWidth
    const onResize = () => {
      if (window.innerWidth !== lastW) {
        lastW = window.innerWidth
        measure()
      }
      onScroll()
    }
    paint()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      if (raf.current) cancelAnimationFrame(raf.current)
    }
  }, [])

  return (
    <>
      <div className="reader-bg">
        {/* 渐隐 mask 只作用于画面层。容器统一控制不透明度，内部两层始终不透明，
            避免人物透出背景。 */}
        <div className="reader-bg-layers" ref={layersRef} style={{ '--cov': 0 } as React.CSSProperties}>
          {[0, 1].map((i) => (
            <img key={`b${i}`} ref={bgSlots[i]} alt="" className="slot slot-bg"
              onClick={(e) => { const cg = e.currentTarget.dataset.cg; if (cg && !CG_CMD_NAMES.has(cg)) onOpen(cg) }} />
          ))}
          {[0, 1].map((i) => (
            <img key={`f${i}`} ref={fgSlots[i]} alt="" className="slot slot-fg"
              onClick={(e) => { const cg = e.currentTarget.dataset.cg; if (cg && !CG_CMD_NAMES.has(cg)) onOpen(cg) }} />
          ))}
          {spineName && (
            <div key={spineKey} ref={spineLayerRef} className="slot-spine" style={{ opacity: 0 }}>
              <SpinePlayer
                name={spineName}
                controls={false}
                fitMode="cover"
                pauseWhileScrolling={pauseWhileScrolling}
                onReady={onModelReady}
              />
            </div>
          )}
        </div>
      </div>
      {/* 查看按钮必须挂在 .reader-bg 之外：.reader-bg 是 z-index 0 且 pointer-events:none
          的层叠上下文，移动端正文层（z-index 1）盖满全屏，真实触摸的命中测试到不了
          上下文内部的按钮（JS click 能触发、手指点不动的根因）。fixed + 高 z-index 悬空。 */}
      <button
        ref={btnRef}
        className="reader-bg-open"
        style={{ opacity: 0 }}
        onClick={(e) => {
          const cg = e.currentTarget.dataset.cg
          if (cg && !CG_CMD_NAMES.has(cg)) onOpen(cg)
        }}
        title={t('reader_open_cg')}
      >
        ⤢
      </button>
    </>
  )
}

/**
 * 阅读器左侧目录面板：分类切换 + 当前分类的作品列表；正在阅读的作品会
 * 展开它的章节，便于在作品/章节之间直接跳转。可整体收起。
 */
function ReaderNav({
  open, onOpen, onClose, index, detail, panelCat, setPanelCat, chapterIndex, backTo,
  bookmarks, onRemoveBookmark,
}: {
  open: boolean
  onOpen: () => void
  onClose: () => void
  index: StoryUnit[]
  detail: StoryDetail
  panelCat: string
  setPanelCat: (cat: string) => void
  chapterIndex: number | null
  backTo: string
  bookmarks: StoryBookmark[]
  onRemoveBookmark: (key: string) => void
}) {
  const cats = useMemo(() => {
    const seen: { cat: string; label: string; n: number }[] = []
    for (const u of index) {
      const hit = seen.find((s) => s.cat === u.cat)
      if (hit) hit.n += 1
      else seen.push({ cat: u.cat, label: u.label, n: 1 })
    }
    return seen
  }, [index])
  const { lang } = useLang()
  const t = useUI()

  const list = useMemo(
    () => index.filter((u) => u.cat === panelCat),
    [index, panelCat],
  )

  const activeRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (!open) return
    // 打开面板时把当前作品滚到可视区域
    const t = window.setTimeout(
      () => activeRef.current?.scrollIntoView({ block: 'nearest' }), 80)
    return () => window.clearTimeout(t)
  }, [open, panelCat, detail.id])

  const narrow = () => { if (window.innerWidth <= 1100) onClose() }

  // 角色页里的咨询分片不在剧情目录中，不显示目录面板
  if (!cats.some((c) => c.cat === panelCat)) return null

  return (
    <>
      {open && <div className="rn-backdrop" onClick={onClose} />}
      <aside className={`reader-nav-panel${open ? ' open' : ''}`} aria-hidden={!open}>
        <div className="rn-head">
          <span>{t('reader_toc')}</span>
          <button className="rn-close" onClick={onClose} aria-label="收起目录">×</button>
        </div>

        {bookmarks.length > 0 && (
          <div className="rn-bookmarks">
            <div className="rn-bm-head">
              <BookmarkIcon filled size={12} />
              <span>{t('reader_bookmark')}</span>
              <em>{bookmarks.length}</em>
            </div>
            {bookmarks.map((b) => (
              <div className="rn-bm" key={b.key}>
                <Link
                  to={`/story/${b.unitId}?line=${b.line}`}
                  className="rn-bm-main"
                  onClick={narrow}
                  title={b.text}
                >
                  <span className="rn-bm-title">
                    {b.title}{b.chapterTitle ? ` · ${b.chapterTitle}` : ''}
                  </span>
                  <span className="rn-bm-text">
                    {b.speaker ? `${b.speaker}：` : ''}{b.text}
                  </span>
                </Link>
                <button
                  type="button"
                  className="rn-bm-del"
                  onClick={() => onRemoveBookmark(b.key)}
                  title={t('reader_bookmark_remove')}
                  aria-label={t('reader_bookmark_remove')}
                >×</button>
              </div>
            ))}
          </div>
        )}

        <div className="rn-cats">
          {cats.map((c) => (
            <button
              key={c.cat}
              className={`rn-cat${panelCat === c.cat ? ' on' : ''}`}
              onClick={() => setPanelCat(c.cat)}
            >
              {t(`cat_${c.cat}` as UIKey)}<em>{c.n}</em>
            </button>
          ))}
        </div>

        <div className="rn-list">
          {list.map((u) => (
            <div key={u.id}>
              <Link
                ref={u.id === detail.id ? activeRef : undefined}
                to={`/story/${u.id}`}
                className={`rn-item${u.id === detail.id ? ' on' : ''}`}
                onClick={narrow}
              >
                <span className="rn-title">
                  {pickLang(lang, u.title, u.titles?.en, u.titles?.ko, u.titles?.ja)}
                </span>
                <span className="rn-meta">{nf(u.lines)}</span>
              </Link>
              {u.id === detail.id && detail.segments.length > 1
                && detail.bucket !== 'MessengerDialogTable' && (
                <div className="rn-chapters">
                  {detail.segments.map((seg, i) => (
                    <Link
                      key={seg.g + i}
                      to={`/story/${detail.id}?ch=${i}`}
                      className={`rn-ch${chapterIndex === i ? ' on' : ''}`}
                      onClick={narrow}
                    >
                      <span>{String(i + 1).padStart(2, '0')}</span>
                      {segTitle(lang, seg) || `第 ${i + 1} 章`}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="rn-foot">
          <Link to={backTo} className="rn-back" onClick={narrow}>{t('reader_back_index')}</Link>
        </div>
      </aside>

      {!open && (
        <button className="reader-nav-edge" onClick={onOpen} title={t('reader_toc')}>{t('reader_toc')}</button>
      )}
    </>
  )
}

export default function StoryReader() {
  const { id } = useParams()
  const { lang } = useLang()
  const t = useUI()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [detail, setDetail] = useState<StoryDetail | null>(null)
  const unitTitle = detail
    ? pickLang(lang, detail.title, detail.titles?.en, detail.titles?.ko, detail.titles?.ja)
    : ''
  usePageTitle(detail ? `${unitTitle} · ${detail.label}` : null)
  const [index, setIndex] = useState<StoryUnit[]>([])
  const [chars, setChars] = useState<Character[]>([])
  const [smsData, setSmsData] = useState<StorySmsData | null>(null)
  // 剧情选项分支（export_story_flow.py）：按段落 group_key 索引；picks 记录每处选项的选择
  const [flowMap, setFlowMap] = useState<Record<string, CounselFlow>>({})
  const [picks, setPicks] = useState<Record<string, number>>({})
  // 章节目录页顶部的登场角色卡：story_cast.json 给出本单元的角色（按台词数降序）
  const [cast, setCast] = useState<Character[]>([])
  const [imgs, setImgs] = useState<CharImages>({})
  const [mi, setMi] = useState<Set<string>>(new Set())
  const [voiceEvent, setVoiceEvent] = useState<StoryVoiceEvent | null>(null)
  // 登场角色默认只露 3 排，多的折叠（MIRACLE SNOW 这类大群体活动一次全铺太长）
  const [castExpanded, setCastExpanded] = useState(false)
  const [castClamp, setCastClamp] = useState<{ h: number; rows: number } | null>(null)
  const castRowRef = useRef<HTMLDivElement | null>(null)

  // 左侧目录面板：展开状态记在 localStorage，窄屏默认收起
  const [navOpen, setNavOpen] = useState(() => {
    try {
      const saved = localStorage.getItem('reader-nav')
      if (saved === '0') return false
      if (saved === '1') return true
    } catch { /* ignore */ }
    return window.innerWidth >= 1320
  })
  const rememberNav = (open: boolean) => {
    setNavOpen(open)
    try { localStorage.setItem('reader-nav', open ? '1' : '0') } catch { /* ignore */ }
  }
  const [panelCat, setPanelCat] = useState('')
  useEffect(() => { if (detail) setPanelCat(detail.cat) }, [detail])

  // 窄屏（≤980px，与 CSS 断点一致）下背景层铺满正文区，可用开关关闭；
  // 桌面端布局不遮挡正文，保持常开。
  const [narrow, setNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 980px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 980px)')
    const fn = (e: MediaQueryListEvent) => setNarrow(e.matches)
    mq.addEventListener('change', fn)
    return () => mq.removeEventListener('change', fn)
  }, [])

  // 移动端 CG 背景开关，记在 localStorage（默认开）
  const [bgOn, setBgOn] = useState(() => {
    try { return localStorage.getItem('reader-cgbg') !== '0' } catch { return true }
  })
  const toggleBg = () => {
    setBgOn((v) => {
      const next = !v
      try { localStorage.setItem('reader-cgbg', next ? '1' : '0') } catch { /* ignore */ }
      return next
    })
  }

  // 移动端 HUD 收起/展开（默认收起：悬浮键会压住正文右下角）
  const [hudOpen, setHudOpen] = useState(() => {
    try { return localStorage.getItem('reader-hud') === '1' } catch { return false }
  })
  const hudOpenRef = useRef(hudOpen)
  hudOpenRef.current = hudOpen
  const toggleHud = () => {
    setHudOpen((v) => {
      const next = !v
      try { localStorage.setItem('reader-hud', next ? '1' : '0') } catch { /* ignore */ }
      return next
    })
    // ⤢ 的显隐由 paint 每帧驱动，切收展后主动触发一次重绘
    window.dispatchEvent(new Event('resize'))
  }

  // 阅读器书签：存在 localStorage，跨单元/章节共享
  const [bookmarks, setBookmarks] = useState<StoryBookmark[]>(loadStoryBookmarks)
  const [bmToast, setBmToast] = useState('')
  const bmToastTimer = useRef<number | null>(null)
  const flashBm = (msg: string) => {
    setBmToast(msg)
    if (bmToastTimer.current !== null) window.clearTimeout(bmToastTimer.current)
    bmToastTimer.current = window.setTimeout(() => setBmToast(''), 1600)
  }
  useEffect(() => () => {
    if (bmToastTimer.current !== null) window.clearTimeout(bmToastTimer.current)
  }, [])

  useEffect(() => {
    setDetail(null)
    setPicks({})
    if (!id) return
    loadStoryIndex().then((index) => setIndex(index.filter(isStoryUnitVisible))).catch(() => {})
    loadStoryUnit(id).then((story) => {
      if (!isStoryUnitVisible(story)) {
        navigate('/story', { replace: true })
        return
      }
      setDetail(story)
    }).catch(() => setDetail(null))
    loadCharacters().then(setChars).catch(() => {})
    loadStoryFlow().then(setFlowMap).catch(() => {})
  }, [id, navigate])

  // 登场角色卡：单元 → 角色 id（story_cast.json）→ 角色档案；头像素材顺手预热
  useEffect(() => {
    loadCharImages().then(setImgs).catch(() => {})
    loadCharMi().then(setMi).catch(() => {})
  }, [])
  useEffect(() => {
    if (!detail || chars.length === 0) return
    loadStoryCast().then((units) => {
      const byId = new Map(chars.map((c) => [c.id, c]))
      setCast((units[String(detail.id)] || [])
        .map((cid) => byId.get(cid))
        .filter((c): c is Character => !!c))
    }).catch(() => setCast([]))
  }, [detail, chars])

  // 折叠测量：卡片排布随视口宽度变（桌面 flex 定宽 / 手机 grid 均分），
  // 所以不假设每排几个，直接按 offsetTop 数排，裁到第三排底部；宽度变化时重测。
  useEffect(() => {
    setCastExpanded(false)
    const el = castRowRef.current
    if (!el || cast.length === 0) { setCastClamp(null); return }
    const measure = () => {
      const cards = Array.from(el.querySelectorAll<HTMLElement>('.cast-card'))
      if (!cards.length) { setCastClamp(null); return }
      // offsetTop 相对的是最近的定位祖先而不是本行容器，先归一到第一张卡的顶部
      const base = cards[0].offsetTop
      const tops = [...new Set(cards.map((c) => c.offsetTop - base))].sort((a, b) => a - b)
      if (tops.length <= 3) { setCastClamp(null); return }
      setCastClamp({ h: tops[2] + cards[0].offsetHeight, rows: tops.length })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [cast])

  // 内嵌短信：所有剧情单元都可能带 Messenger 段，按单元/段落分组
  useEffect(() => {
    if (!detail || smsData) return
    loadStorySms().then(setSmsData).catch(() => {})
  }, [detail, smsData])

  const inlineSms = useMemo(() => {
    const map: Record<string, Record<number, StorySmsGroup[]>> = {}
    if (!detail || !smsData) return map
    for (const it of smsData.items) {
      if (it.unit !== detail.id) continue
      const seg = map[it.anchor] || (map[it.anchor] = {})
      ;(seg[it.at] || (seg[it.at] = [])).push(it)
    }
    return map
  }, [detail, smsData])

  const pos = useMemo(() => index.findIndex((u) => String(u.id) === id), [index, id])
  // 上/下话只在同一分类内跳，避免活动最后一个跳到主线
  const catUnits = useMemo(() => {
    if (pos < 0) return []
    const cat = index[pos].cat
    return index.filter((u) => u.cat === cat)
  }, [index, pos])
  const catPos = useMemo(() => catUnits.findIndex((u) => String(u.id) === id), [catUnits, id])
  const prev = catPos > 0 ? catUnits[catPos - 1] : null
  const next = catPos >= 0 && catPos < catUnits.length - 1 ? catUnits[catPos + 1] : null

  // 返回目录时回到进入前的分类（分类参数在 Story 页里写进了 URL）
  const backTo = useMemo(() => {
    if (!detail) return '/story'
    if (!index.some((u) => u.cat === detail.cat)) return '/story'
    return detail.cat === 'main' ? '/story' : `/story?cat=${detail.cat}`
  }, [detail, index])

  const speakerMap = useMemo(() => {
    const m: Record<string, Character> = {}
    for (const c of chars) if (c.speaker) m[c.speaker] = c
    return m
  }, [chars])

  const charsById = useMemo(() => new Map(chars.map((c) => [c.id, c])), [chars])

  // 部分 NPC 的剧情 speaker id 对不上角色档案的 speaker_id，但中文名能对上；
  // 英文/韩文模式按名字再兜底一次。
  const nameMap = useMemo(() => {
    const m: Record<string, Character> = {}
    for (const c of chars) if (c.names.zh) m[c.names.zh] = c
    return m
  }, [chars])

  // 给每行编号，和搜索索引的 lineIdx 对齐，用于跳转定位；
  // 同时把段内 CG 事件摊平成全局 run 列表（每个 run = 一张图从某行开始显示）
  const jumpLine = params.get('line') != null ? Number(params.get('line')) : null
  const { blocks, frames } = useMemo(() => {
    const frames: Frame[] = []
    let n = 0
    if (!detail) return { blocks: [] as Block[], frames }
    const blocks: Block[] = detail.segments.map((seg) => {
      const segStart = n
      const lines = seg.l.map(([sp, spid, zh, en, ko, ja]) => {
        const c = speakerMap[spid] || nameMap[sp]
        const isCommander = COMMANDER_SPIDS.has(spid) || sp === '指挥官'
        const spDisp = lang === 'zh'
          ? sp
          : isCommander
            ? commanderName(lang)
            : pickLang(lang, sp, c?.names.en, c?.names.ko, c?.names.ja)
        return { sp: spDisp, spid, txt: pickLang(lang, zh, en, ko, ja), no: n++, cid: c?.id }
      })
      const runs = new Map<number, number>()   // 行下标 -> run 序号
      for (const [at, refs] of seg.e || []) {
        if (!refs.length) continue
        const idx = Math.max(0, Math.min(at, lines.length - 1))
        runs.set(idx, frames.push(resolveCg(refs)) - 1)
      }
      // 有选项分支时按 next 指针游走渲染：到选项组停下，选了才继续、只走选中分支。
      // 例外：带 ?line= 跳转的段落（从 CG 查看器/搜索深链进来）线性渲染全部台词
      // ——未选择的选项会把后面的台词和 CG 锚点一起藏掉，深链目标正好落在选项
      // 之后时整段「空白」。跳转段落里选项组不再拦路。
      const K = lines.length
      const flow = flowMap[seg.g]
      const isJumpSeg = jumpLine != null && jumpLine >= segStart && jumpLine < n
      let seq: SeqItem[] = lines.map((_, i) => ({ t: 'line', i }))
      if (flow && flow.choices.length && !isJumpSeg) {
        const nextMap = flow.next
        const startMap = new Map(flow.choices.map((c) => [c[0] - 1, c.map((x) => x - 1)]))
        const step = (x: number): number | null => nextMap[x + 1] != null ? nextMap[x + 1] - 1 : (x < K - 1 ? x + 1 : null)
        seq = []
        let cur: number | null = 0
        let guard = 0
        while (cur != null && cur >= 0 && cur < K && guard++ < 2000) {
          const grp = startMap.get(cur)
          if (grp) {
            seq.push({ t: 'choice', lines: grp })
            const key = `${detail.id}:${seg.g}:${grp[0]}`
            const pk = picks[key]
            if (pk == null) break
            const target = grp[pk]
            cur = step(target)
            continue
          }
          seq.push({ t: 'line', i: cur })
          cur = step(cur)
        }
      }
      return { t: seg.t, g: seg.g, lines, runs, seq, vk: seg.vk, kc: seg.kc }
    })
    return { blocks, frames }
  }, [detail, flowMap, picks, lang, speakerMap, nameMap, jumpLine])

  // 阅读器只展示 CG / 动态 CG；场景换景只留空帧当边界，不计入「有 CG」
  const isCgFrame = (f: Frame | undefined) => !!(f && (f.fg || f.fgSpine))
  const hasCg = frames.some(isCgFrame)

  useEffect(() => {
    const target = params.get('line')
    if (!target || !detail) return
    const raf = requestAnimationFrame(() => {
      const el = document.getElementById(`L${target}`)
      if (!el) return
      // 手动算偏移，避开顶栏 + 头部（头部高度按元素实测，移动端更高）
      const head = document.querySelector<HTMLElement>('.reader-head')
      const offset = head ? head.offsetHeight + 76 : 190
      const y = el.getBoundingClientRect().top + window.scrollY - offset
      window.scrollTo({ top: Math.max(0, y) })
      el.classList.add('hit')
    })
    return () => cancelAnimationFrame(raf)
  }, [detail, params])

  const chapterParam = params.get('ch')
  useEffect(() => {
    // 切章节时回到顶部；带 line 的搜索/CG 跳转由上面的 effect 定位
    if (params.get('line')) return
    window.scrollTo({ top: 0 })
  }, [chapterParam])

  // 语音索引按单元按需加载：清单很小，正文只拉当前单元那份
  useEffect(() => {
    setVoiceEvent(null)
    if (!detail) return
    let alive = true
    loadStoryVoice(detail.bucket).then((ev) => {
      if (alive) setVoiceEvent(ev)
    }).catch(() => { /* 无语音时保持 null */ })
    return () => { alive = false }
  }, [detail])

  // 角色头像：优先竖版立绘裁成头肩像；没有立绘的 NPC / 指挥官走默认头像
  const avatarMap = useMemo(() => {
    const m: Record<number, string | null> = {}
    for (const c of chars) {
      const base = mainBase(imgs, c.id)
      m[c.id] = base ? charPortraitSmall(base, mi) : null
    }
    return m
  }, [chars, imgs, mi])

  const [playingVoice, setPlayingVoice] = useState<string | null>(null)
  const [voiceLang, setVoiceLang] = useState<'ja' | 'en' | 'ko' | 'zh'>(() => {
    try {
      const saved = localStorage.getItem('reader-voice-lang')
      return saved === 'ko' || saved === 'en' || saved === 'zh' ? saved : 'ja'
    } catch { return 'ja' }
  })
  const [autoOn, setAutoOn] = useState(false)
  const [autoPos, setAutoPos] = useState(0)
  const [autoNo, setAutoNo] = useState<number | null>(null)
  /** 自动播放正在念的语音 key：让当前行的语音按钮同步显示暂停态 */
  const [autoVoiceKey, setAutoVoiceKey] = useState<string | null>(null)
  const [lineMenu, setLineMenu] = useState<number | null>(null)
  const voiceNodeRef = useRef<AudioBufferSourceNode | null>(null)
  const voiceTokenRef = useRef(0)
  /** 手动语音的播放起点：暂停时用「已播时长」换算出恢复位置 */
  const voiceStartRef = useRef<{ key: string; ctxTime: number; offset: number; dur: number } | null>(null)
  /** 手动语音暂停位置：AudioBufferSourceNode 不能暂停，恢复时新建 source 从该偏移继续 */
  const voicePausedRef = useRef<{ key: string; offset: number } | null>(null)

  const voiceFor = (seg: { g: string; vk?: Record<string, string> }, li: number) => {
    const key = seg.vk?.[String(li)]
    if (!key || !voiceEvent) return null
    const spans = voiceEvent.lines[key]
    if (!spans) return null
    const prefer = voiceLang
    const vl = spans[prefer] ? prefer : Object.keys(spans).find((l) => spans[l])
    if (!vl) return null
    const grp = voiceEvent.groups[seg.g]?.[vl]
    const span: StoryVoiceSpan | undefined = spans[vl]
    if (!grp?.f || !span) return null
    return { key, url: grp.f, o: grp.o, l: grp.l, s: span.s, e: span.e }
  }

  /** 语音按「包 + 字节区间」取：索引里 o/l 指向包内该段的 ogg，整包缓存后切片解码。 */
  const loadVoiceBuffer = async (
    v: { url: string; o?: number; l?: number },
  ): Promise<AudioBuffer> => {
    const cacheKey = v.o != null ? `${v.url}@${v.o}` : v.url
    const hit = STORY_AUDIO.cache.get(cacheKey)
    if (hit) return hit
    let body: ArrayBuffer
    if (v.o != null && v.l != null) {
      const all = await loadStoryPack(v.url)
      // slice 复制一段独立缓冲：避免 decodeAudioData 分离包本体，后续段落还要用
      body = all.slice(v.o, v.o + v.l)
    } else {
      const r = await fetch(v.url, { cache: 'force-cache' })
      if (!r.ok) throw new Error(`voice ${r.status}`)
      body = await r.arrayBuffer()
    }
    const buf = await storyAudioCtx().decodeAudioData(body)
    cacheStoryBuffer(cacheKey, buf)
    return buf
  }

  const stopVoice = (clearPaused = true) => {
    voiceTokenRef.current += 1
    const src = voiceNodeRef.current
    voiceNodeRef.current = null
    voiceStartRef.current = null
    if (clearPaused) voicePausedRef.current = null
    if (src) {
      src.onended = null
      try { src.stop() } catch { /* already stopped */ }
      try { src.disconnect() } catch { /* already disconnected */ }
    }
    setPlayingVoice(null)
  }

  /** 手动语音暂停：记下已播时长后停掉音源，下次播同一句从该位置继续 */
  const pauseVoice = () => {
    const st = voiceStartRef.current
    if (st && voiceNodeRef.current) {
      const elapsed = storyAudioCtx().currentTime - st.ctxTime
      const offset = Math.min(Math.max(0, st.dur - 0.05), st.offset + Math.max(0, elapsed))
      voicePausedRef.current = { key: st.key, offset }
    }
    stopVoice(false)
  }

  const toggleVoice = async (
    v: { key: string; url: string; o?: number; l?: number; s: number; e: number },
  ) => {
    if (autoOn) {
      // 自动播放正念这一行：按钮是暂停态，点它只暂停自动播放（当前行高亮保留）
      if (autoVoiceKey === v.key) { pauseAuto(); return }
      // 点的是别的行：放弃自动播放，改为手动播这一句
      stopAuto()
    } else if (autoPaused) {
      // 自动播放已暂停：点暂停时那一行的按钮 = 从暂停处继续自动播放
      if (autoPausedRef.current?.voiceKey === v.key) { resumeAuto(); return }
      stopAuto()
    }
    if (playingVoice === v.key) { pauseVoice(); return }
    // 恢复手动暂停的同一句：从暂停位置继续，而不是从头播
    const resume = voicePausedRef.current?.key === v.key ? voicePausedRef.current.offset : 0
    stopVoice()
    const token = voiceTokenRef.current
    // 必须在用户点击的同一轮里创建/恢复 AudioContext，await 之后再 resume 可能被自动播放策略拦截
    const ctx = storyAudioCtx()
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    try {
      const buf = await loadVoiceBuffer(v)
      if (token !== voiceTokenRef.current) return
      const dur = Math.max(0.001, v.e - v.s)
      const off = resume > 0 ? Math.min(resume, Math.max(0, dur - 0.05)) : 0
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.connect(ctx.destination)
      src.onended = () => {
        if (voiceNodeRef.current !== src) return
        voiceNodeRef.current = null
        voiceStartRef.current = null
        setPlayingVoice(null)
      }
      voiceNodeRef.current = src
      voiceStartRef.current = { key: v.key, ctxTime: ctx.currentTime, offset: off, dur }
      setPlayingVoice(v.key)
      src.start(0, Math.max(0, v.s + off), Math.max(0.001, dur - off))
    } catch {
      setPlayingVoice(null)
    }
  }

  /* ---------- 整章自动播放 ---------- */
  const autoItemsRef = useRef<{ no: number; text: string; voice: ReturnType<typeof voiceFor> }[]>([])
  const autoSessionRef = useRef(0)
  const autoTimerRef = useRef<number | null>(null)
  const autoResolveRef = useRef<(() => void) | null>(null)
  const autoNodeRef = useRef<AudioBufferSourceNode | null>(null)
  /** 自动播放正在播的语音片段起点，暂停时据此换算出恢复偏移 */
  const autoClipStartRef = useRef<{ ctxTime: number; offset: number; dur: number } | null>(null)
  /** 暂停进度：恢复时从这一行的语音暂停点继续，而不是整行重播 */
  const autoPausedRef = useRef<{ pos: number; voiceKey: string | null; offset: number } | null>(null)
  const [autoPaused, setAutoPaused] = useState(false)

  const stopAuto = (resetPos = false) => {
    autoSessionRef.current += 1
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current)
      autoTimerRef.current = null
    }
    autoResolveRef.current?.()
    autoResolveRef.current = null
    const src = autoNodeRef.current
    autoNodeRef.current = null
    if (src) {
      src.onended = null
      try { src.stop() } catch { /* already stopped */ }
      try { src.disconnect() } catch { /* already disconnected */ }
    }
    autoClipStartRef.current = null
    autoPausedRef.current = null
    setAutoOn(false)
    setAutoPaused(false)
    setAutoNo(null)
    setAutoVoiceKey(null)
    if (resetPos) setAutoPos(0)
  }

  /** 暂停自动播放（不是结束）：当前行高亮与进度保留，恢复时从本行接着走 */
  const pauseAuto = () => {
    const clip = autoClipStartRef.current
    const offset = clip
      ? Math.min(Math.max(0, clip.dur - 0.05),
        clip.offset + Math.max(0, storyAudioCtx().currentTime - clip.ctxTime))
      : 0
    autoPausedRef.current = {
      pos: autoPos,
      voiceKey: autoVoiceKey,
      offset: autoVoiceKey ? offset : 0,
    }
    autoSessionRef.current += 1
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current)
      autoTimerRef.current = null
    }
    autoResolveRef.current?.()
    autoResolveRef.current = null
    const src = autoNodeRef.current
    autoNodeRef.current = null
    if (src) {
      src.onended = null
      try { src.stop() } catch { /* already stopped */ }
      try { src.disconnect() } catch { /* already disconnected */ }
    }
    autoClipStartRef.current = null
    setAutoOn(false)
    setAutoPaused(true)
    setAutoVoiceKey(null)
  }

  const waitAuto = (ms: number) => new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => {
      autoTimerRef.current = null
      autoResolveRef.current = null
      resolve()
    }, ms)
    autoTimerRef.current = timer
    autoResolveRef.current = resolve
  })

  const playAutoClip = (
    v: { url: string; o?: number; l?: number; s: number; e: number },
    session: number,
    startOffset = 0,
  ) =>
    new Promise<void>((resolve) => {
      const ctx = storyAudioCtx()
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
      loadVoiceBuffer(v).then((buf) => {
        if (session !== autoSessionRef.current) { resolve(); return }
        const dur = Math.max(0.001, v.e - v.s)
        const off = startOffset > 0 ? Math.min(startOffset, Math.max(0, dur - 0.05)) : 0
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.connect(ctx.destination)
        src.onended = () => {
          if (autoNodeRef.current !== src) return
          autoNodeRef.current = null
          autoClipStartRef.current = null
          autoResolveRef.current = null
          resolve()
        }
        autoNodeRef.current = src
        autoClipStartRef.current = { ctxTime: ctx.currentTime, offset: off, dur }
        autoResolveRef.current = resolve
        src.start(0, Math.max(0, v.s + off), Math.max(0.001, dur - off))
      }).catch(() => {
        autoResolveRef.current = null
        resolve()
      })
    })

  /** 无配音文本的停留时间：中文/日文/韩文按字数，英文按词数，并计入标点停顿。 */
  const readingMs = (text: string) => {
    const cjk = (text.match(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length
    const words = text.trim().split(/\s+/).filter(Boolean).length
    const punct = (text.match(/[，。！？、；：…—,.!?;:]/g) || []).length
    const base = cjk > 0 ? 700 + cjk * 62 : 500 + words * 250
    return Math.min(9000, Math.max(1400, base + punct * 120))
  }

  const scrollToAuto = (no: number) => {
    const el = document.getElementById(`L${no}`)
    if (!el) return
    const rect = el.getBoundingClientRect()
    const head = document.querySelector<HTMLElement>('.reader-head')
    const top = Math.min(240, (head?.offsetHeight ?? 160) + 32)
    if (rect.top < top || rect.bottom > window.innerHeight - 90) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }

  const runAuto = async (start: number, session: number, firstOffset = 0) => {
    const items = autoItemsRef.current
    for (let i = start; i < items.length; i++) {
      if (session !== autoSessionRef.current) return
      const item = items[i]
      setAutoPos(i)
      setAutoNo(item.no)
      setAutoPaused(false)
      scrollToAuto(item.no)
      if (item.voice) {
        setAutoVoiceKey(item.voice.key)
        await playAutoClip(item.voice, session, i === start ? firstOffset : 0)
        if (session !== autoSessionRef.current) return
        setAutoVoiceKey(null)
      } else {
        await waitAuto(readingMs(item.text))
      }
      if (session !== autoSessionRef.current) return
      await waitAuto(350)
    }
    if (session !== autoSessionRef.current) return
    setAutoOn(false)
    setAutoPaused(false)
    setAutoNo(null)
    setAutoPos(0)
  }

  const startAuto = (from?: number) => {
    const items = autoItemsRef.current
    if (!items.length) return
    // 在点击手势里先解锁 AudioContext，后面的自动切句才不会因浏览器自动播放策略被拦截
    const ctx = storyAudioCtx()
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    stopVoice()
    stopAuto()
    const start = from != null ? from : (autoPos >= items.length ? 0 : autoPos)
    setAutoOn(true)
    setAutoPos(start)
    const session = autoSessionRef.current + 1
    autoSessionRef.current = session
    void runAuto(start, session)
  }

  /** 从暂停处继续：本行语音接着暂停点播，之后继续自动往下 */
  const resumeAuto = () => {
    const p = autoPausedRef.current
    const items = autoItemsRef.current
    if (!p || !items.length) { startAuto(); return }
    const ctx = storyAudioCtx()
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    stopVoice()
    stopAuto()
    setAutoOn(true)
    setAutoPos(p.pos)
    const session = autoSessionRef.current + 1
    autoSessionRef.current = session
    void runAuto(p.pos, session, p.offset)
  }

  const startAutoAt = (no: number) => {
    const idx = autoItemsRef.current.findIndex((item) => item.no === no)
    if (idx >= 0) startAuto(idx)
  }

  const toggleAuto = () => {
    setLineMenu(null)
    if (autoOn) { pauseAuto(); return }
    if (autoPaused) { resumeAuto(); return }
    startAuto()
  }

  // 配音语言是全局偏好（localStorage），本剧缺该语言时 voiceFor 逐行回退，
  // 不把偏好改写成别的语言——否则看完一部无中配的剧情后，偏好会被永久改成日配。
  useEffect(() => {
    try { localStorage.setItem('reader-voice-lang', voiceLang) } catch { /* ignore */ }
  }, [voiceLang])

  // 换章、换界面语言、换配音语言或选择分支时，停止自动播放并回到章首
  useEffect(() => {
    stopAuto(true)
  }, [chapterParam, detail?.id, picks, lang, voiceLang])

  const scrollKeyRef = useRef<string | null>(null)
  const restoredScrollRef = useRef<Set<string>>(new Set())
  const scrollSaveTimerRef = useRef<number | null>(null)

  const saveScrollNow = () => {
    const key = scrollKeyRef.current
    if (!key) return
    try { sessionStorage.setItem(key, String(window.scrollY)) } catch { /* ignore */ }
  }

  // 从角色页浏览器返回时，等正文挂载后再恢复阅读位置
  useEffect(() => {
    if (!detail) return
    const key = storyScrollKey(detail, chapterParam)
    if (restoredScrollRef.current.has(key)) return
    restoredScrollRef.current.add(key)
    let y = 0
    try { y = Number(sessionStorage.getItem(key) || 0) } catch { /* ignore */ }
    if (!(y > 0)) return
    const timer = window.setTimeout(() => {
      window.scrollTo({ top: y, behavior: 'auto' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [detail, chapterParam])

  useEffect(() => {
    const onScroll = () => {
      if (scrollSaveTimerRef.current !== null) return
      scrollSaveTimerRef.current = window.setTimeout(() => {
        scrollSaveTimerRef.current = null
        saveScrollNow()
      }, 250)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (scrollSaveTimerRef.current !== null) {
        window.clearTimeout(scrollSaveTimerRef.current)
        scrollSaveTimerRef.current = null
      }
      saveScrollNow()
    }
  }, [])

  useEffect(() => {
    if (lineMenu == null) return
    const close = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('.line-tools')) setLineMenu(null)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [lineMenu])

  useEffect(() => () => {
    stopAuto(true)
    voiceTokenRef.current += 1
    const src = voiceNodeRef.current
    voiceNodeRef.current = null
    if (src) {
      src.onended = null
      try { src.stop() } catch { /* already stopped */ }
      try { src.disconnect() } catch { /* already disconnected */ }
    }
  }, [])

  if (!detail) return <div className="loading">LOADING…</div>
  scrollKeyRef.current = storyScrollKey(detail, chapterParam)

  // 活动 / 个人剧情 / 支线 / 日常（多章节）先进章节目录，点章节才显示正文；
  // 主线一章就是一篇长文，保持原来的整章阅读
  const isMulti = CHAPTER_CATS.has(detail.cat) && detail.segments.length > 1
  let chapterIndex: number | null = null
  if (isMulti) {
    if (chapterParam !== null) {
      const n = Number(chapterParam)
      if (Number.isInteger(n) && n >= 0 && n < detail.segments.length) chapterIndex = n
    }
    if (chapterIndex === null) {
      // 搜索/CG 的 ?line= 是「单元内第几行」，换算成它所在的章节
      const lineParam = params.get('line')
      if (lineParam !== null) {
        const target = Number(lineParam)
        let acc = 0
        for (let i = 0; i < detail.segments.length; i++) {
          if (target < acc + detail.segments[i].l.length) { chapterIndex = i; break }
          acc += detail.segments[i].l.length
        }
      }
    }
  }

  const total = blocks.reduce((a, b) => a + b.lines.length, 0)
  const currentUnit = index.find((u) => u.id === detail.id)
  const chapterSeg = chapterIndex !== null ? detail.segments[chapterIndex] : null
  const chapterTitle = chapterSeg && chapterIndex !== null
    ? (segTitle(lang, chapterSeg) || `第 ${chapterIndex + 1} 章`)
    : ''
  const shownBlocks = chapterIndex !== null ? blocks.slice(chapterIndex, chapterIndex + 1) : blocks
  const shownTotal = chapterSeg ? chapterSeg.l.length : total
  const chapterHasCg = chapterIndex !== null
    ? [...(blocks[chapterIndex]?.runs.values() ?? [])].some((ri) => isCgFrame(frames[ri]))
    : hasCg
  const prevCh = chapterIndex !== null && chapterIndex > 0 ? chapterIndex - 1 : null
  const nextCh = chapterIndex !== null && chapterIndex < detail.segments.length - 1 ? chapterIndex + 1 : null

  // 自动播放只走当前屏幕上真实可见的台词（选项未选中的分支不会被播到）
  const autoItems: { no: number; text: string; voice: ReturnType<typeof voiceFor> }[] = []
  for (const seg of shownBlocks) {
    for (const item of seg.seq) {
      if (item.t !== 'line') continue
      const ln = seg.lines[item.i]
      autoItems.push({ no: ln.no, text: ln.txt, voice: voiceFor(seg, item.i) })
    }
  }
  autoItemsRef.current = autoItems
  const availVoiceLangs = voiceEvent
    ? (['ja', 'en', 'ko', 'zh'] as const).filter((l) => voiceEvent.langs.includes(l))
    : []
  // 选择器高亮：偏好语言本剧没有时，显示实际生效的第一种语言
  const activeVoiceLang = availVoiceLangs.includes(voiceLang)
    ? voiceLang
    : availVoiceLangs[0]

  const removeBookmark = (key: string) => {
    setBookmarks((prev) => {
      const next = prev.filter((b) => b.key !== key)
      saveStoryBookmarks(next)
      return next
    })
  }

  /** 当前阅读位置对应的行号：取视口顶部（避开 sticky 头部）第一条可见台词。 */
  const currentBookmarkLine = () => {
    const els = Array.from(document.querySelectorAll<HTMLElement>('.reader .line[id^="L"]'))
    if (!els.length) return null
    const head = document.querySelector<HTMLElement>('.reader-head')
    // 头部滚出视口后（移动端非 sticky）不能继续跟随它的负坐标，否则会误取第一行
    const anchor = Math.max(24, (head ? head.getBoundingClientRect().bottom : 0) + 16)
    const pick = els.find((el) => el.getBoundingClientRect().bottom >= anchor) || els[els.length - 1]
    const no = Number(pick.id.slice(1))
    return Number.isFinite(no) ? no : null
  }

  /** 收藏/取消收藏当前行 */
  const toggleBookmark = () => {
    const no = currentBookmarkLine()
    if (no === null) return
    const key = `${detail.id}:${no}`
    if (bookmarks.some((b) => b.key === key)) {
      removeBookmark(key)
      flashBm(t('reader_bookmark_removed'))
      return
    }
    let acc = 0
    let speaker = ''
    let text = ''
    let chapter: number | null = null
    let chapterTitle = ''
    for (let i = 0; i < detail.segments.length; i++) {
      const seg = detail.segments[i]
      if (no < acc + seg.l.length) {
        const ln = blocks[i]?.lines[no - acc]
        speaker = ln?.sp ?? ''
        text = ln?.txt ?? seg.l[no - acc]?.[2] ?? ''
        if (isMulti) {
          chapter = i
          chapterTitle = segTitle(lang, seg) || `第 ${i + 1} 章`
        }
        break
      }
      acc += seg.l.length
    }
    const next = [{
      key, unitId: detail.id, line: no,
      title: unitTitle, chapter, chapterTitle, speaker, text, at: Date.now(),
    }, ...bookmarks].slice(0, 80)
    setBookmarks(next)
    saveStoryBookmarks(next)
    flashBm(t('reader_bookmark_added'))
  }

  if (isMulti && chapterIndex === null) {
    const catWord = detail.cat === 'event' ? '活动' : '话'
    return (
      <>
        <ReaderNav
          open={navOpen}
          onOpen={() => rememberNav(true)}
          onClose={() => rememberNav(false)}
          index={index}
          detail={detail}
          panelCat={panelCat || detail.cat}
          setPanelCat={setPanelCat}
          chapterIndex={chapterIndex}
          backTo={backTo}
          bookmarks={bookmarks}
          onRemoveBookmark={removeBookmark}
        />
        {/* 移动端目录入口：竖签在窄屏隐藏，列表页同样用右下角 HUD */}
        {narrow && (
          <div className="reader-hud">
            <button className="hud-btn" onClick={() => rememberNav(true)} title={t('reader_toc')}>
              目录
            </button>
          </div>
        )}
        <div className="reader">
        <div className="reader-head">
          <Link to={backTo} className="reader-back">{t('reader_back_index')}</Link>
          {currentUnit?.branchOf && (
            <Link to={`/story/${currentUnit.branchOf}`} className="reader-back sb-back">
              {t('story_branch_back')}
            </Link>
          )}
          <div className="reader-title">
            <span className="reader-cat">{t(`cat_${detail.cat}` as UIKey)}</span>
            <h1>{unitTitle}</h1>
            <span className="reader-count">{nf(total)} {t('unit_lines')} · {detail.segments.length} {t('unit_chapters')}</span>
          </div>
          <div className="reader-nav">
            {prev && (
              <Link to={`/story/${prev.id}`} title={prev.title} className="nav-btn">
                {catWord === '活动' ? t('reader_prev_event') : t('reader_prev_ep')}
              </Link>
            )}
            {next && (
              <Link to={`/story/${next.id}`} title={next.title} className="nav-btn">
                {catWord === '活动' ? t('reader_next_event') : t('reader_next_ep')}
              </Link>
            )}
          </div>
        </div>

        <div className="reader-body chapters">
          {(detail.cat === 'main' || detail.cat === 'event' || detail.cat === 'side_story') && (
            <EventHero
              detail={detail}
              slug={eventHeroSlug(detail.id)}
              cover={currentUnit?.cover}
              summary={currentUnit?.summary}
            />
          )}
          <StoryBranches
            branches={currentUnit?.branches ?? []}
            extra={miniGamesFor(detail.bucket).length ? <GameBranchCard bucket={detail.bucket} /> : undefined}
          />
          {cast.length > 0 && (
            <section className="story-cast">
              <h2 className="cast-heading">{t('story_cast')}</h2>
              <div
                ref={castRowRef}
                className={`cast-row${castClamp && !castExpanded ? ' clamped' : ''}`}
                style={castClamp && !castExpanded
                  ? ({ ['--cast-clamp-h' as string]: `${castClamp.h}px` })
                  : undefined}
              >
                {cast.map((c) => {
                  const base = mainBase(imgs, c.id)
                  const src = charPortraitSmall(base, mi)
                  const nm = pickLang(lang, c.name, c.names.en, c.names.ko, c.names.ja)
                  return (
                    <Link
                      key={c.id}
                      to={`/characters/${c.id}`}
                      className="cast-card"
                      style={{ ['--tint' as string]: accentFor(c.id) }}
                    >
                      <span className="cast-visual">
                        {src ? <img src={src} alt={nm} loading="lazy" />
                          : <span className="cast-fallback">{nm.slice(0, 1)}</span>}
                      </span>
                      <span className="cast-name" title={nm}>{nm}</span>
                    </Link>
                  )
                })}
              </div>
              {castClamp && (
                <button
                  type="button"
                  className="cast-toggle"
                  onClick={() => setCastExpanded((v) => !v)}
                >
                  {castExpanded
                    ? t('story_cast_collapse')
                    : lang === 'zh'
                      ? `展开全部登场角色 · 共 ${cast.length} 人`
                      : t('story_cast_expand')}
                </button>
              )}
            </section>
          )}
          {detail.segments.map((seg, i) => {
            const first = seg.l[0]
            const preview = first
              ? pickLang(lang, first[2] || '', first[3], first[4], first[5]).replace(/\n/g, ' ')
              : ''
            return (
              <Link key={seg.g + i} to={`/story/${detail.id}?ch=${i}`} className="chapter-row">
                <span className="chapter-no">{String(i + 1).padStart(2, '0')}</span>
                <span className="chapter-main">
                  <span className="chapter-name">{segTitle(lang, seg) || `第 ${i + 1} 章`}</span>
                  {preview && <span className="chapter-preview">{preview}</span>}
                </span>
                <span className="chapter-meta">{nf(seg.l.length)} {t('unit_lines')}</span>
                <span className="chapter-arrow">→</span>
              </Link>
            )
          })}
        </div>

        <div className="reader-foot">
          <Link to={backTo} className="btn">{t('reader_back_index')}</Link>
          {next && (
            <Link to={`/story/${next.id}`} className="btn primary">
              {catWord === '活动' ? t('reader_next_event_colon') : t('reader_next_ep_colon')}
              {pickLang(lang, next.title, next.titles?.en, next.titles?.ko, next.titles?.ja)} →
            </Link>
          )}
        </div>
        </div>
      </>
    )
  }

  // 背景层显隐：桌面常开；移动端按开关渲染（关掉时不挂载 Spine 模型，省电省内存）
  const showBg = chapterHasCg && (!narrow || bgOn)

  return (
    <>
      <ReaderNav
        open={navOpen}
        onOpen={() => rememberNav(true)}
        onClose={() => rememberNav(false)}
        index={index}
        detail={detail}
        panelCat={panelCat || detail.cat}
        setPanelCat={setPanelCat}
        chapterIndex={chapterIndex}
        backTo={backTo}
        bookmarks={bookmarks}
        onRemoveBookmark={removeBookmark}
      />
    <div className={`reader ${showBg ? 'has-cg' : ''}`}>
      {/* 背景层：透明度跟随滚动进度，动态 CG 直接播实时模型，点击进入二级查看页 */}
      {showBg && (
        <StoryCgBg
          key={chapterIndex ?? 'all'}
          frames={frames}
          onOpen={(cgName) => navigate(`/cg/${encodeURIComponent(cgName)}`)}
          btnGate={hudOpenRef}
          pauseWhileScrolling={narrow}
        />
      )}

      {/* 移动端阅读 HUD（≤980px 渲染）：头部不再 sticky，滚走后靠它访问自动播放/
          书签/背景开关/目录。默认收起只留切换键（悬浮键会压住正文右下角）。
          ⤢ 查看 CG 的悬浮按钮固定在展开组之上（见 CSS .reader-bg-open）。 */}
      {narrow && (
        <div className="reader-hud">
          {hudOpen && autoItems.length > 0 && (
            <button
              type="button"
              className={`hud-btn${autoOn ? ' on' : ''}`}
              onClick={toggleAuto}
              aria-pressed={autoOn}
              title={autoOn ? t('reader_auto_pause') : t('reader_auto_play')}
              aria-label={autoOn ? t('reader_auto_pause') : t('reader_auto_play')}
            >
              <PlayPauseIcon playing={autoOn} size={16} />
            </button>
          )}
          {hudOpen && (
            <button
              type="button"
              className="hud-btn"
              onClick={toggleBookmark}
              title={t('reader_bookmark_add')}
              aria-label={t('reader_bookmark_add')}
            >
              <BookmarkIcon size={16} />
            </button>
          )}
          {hudOpen && chapterHasCg && (
            <button
              type="button"
              className="hud-switch"
              role="switch"
              aria-checked={bgOn}
              onClick={toggleBg}
              title={t('reader_bg_toggle')}
            >
              <span>{t('reader_bg_switch')}</span>
              <span className="hud-switch-track" aria-hidden="true"><i /></span>
            </button>
          )}
          {hudOpen && (
            <button className="hud-btn" onClick={() => rememberNav(true)} title={t('reader_toc')}>
              目录
            </button>
          )}
          <button
            type="button"
            className="hud-btn hud-toggle"
            onClick={toggleHud}
            aria-expanded={hudOpen}
            title={hudOpen ? t('reader_hud_hide') : t('reader_hud_show')}
          >
            {hudOpen ? '⌄' : '⌃'}
          </button>
        </div>
      )}

      <div className="reader-head">
        <Link to={chapterIndex !== null ? `/story/${detail.id}` : '/story'} className="reader-back">
          {chapterIndex !== null ? t('reader_back_chapters') : t('reader_back_index')}
        </Link>
        {currentUnit?.branchOf && (
          <Link to={`/story/${currentUnit.branchOf}`} className="reader-back sb-back">
            {t('story_branch_back')}
          </Link>
        )}
        <div className="reader-title">
          <span className="reader-cat">{t(`cat_${detail.cat}` as UIKey)}</span>
          <h1>{chapterIndex !== null ? chapterTitle : unitTitle}</h1>
          <span className="reader-count">{nf(shownTotal)} {t('unit_lines')}</span>
          <button
            type="button"
            className="reader-bookmark"
            onClick={toggleBookmark}
            title={t('reader_bookmark_add')}
            aria-label={t('reader_bookmark_add')}
          >
            <BookmarkIcon />
            <span>{t('reader_bookmark')}</span>
          </button>
        </div>
        {chapterIndex !== null && <div className="reader-sub">{unitTitle}</div>}
        <div className="reader-nav">
          {chapterIndex !== null ? (
            <>
              {prevCh !== null && <Link to={`/story/${detail.id}?ch=${prevCh}`} className="nav-btn">{t('reader_prev_ch')}</Link>}
              {nextCh !== null && <Link to={`/story/${detail.id}?ch=${nextCh}`} className="nav-btn">{t('reader_next_ch')}</Link>}
            </>
          ) : (
            <>
              {prev && <Link to={`/story/${prev.id}`} title={prev.title} className="nav-btn">← 上话</Link>}
              {next && <Link to={`/story/${next.id}`} title={next.title} className="nav-btn">{t('reader_next_ep')}</Link>}
            </>
          )}
        </div>
        {availVoiceLangs.length > 1 && (
          <div className="reader-auto">
            <span className="auto-lang-label">{t('reader_voice_lang')}</span>
            <div className="auto-langs" role="group" aria-label={t('reader_voice_lang')}>
              {availVoiceLangs.map((l) => (
                <button
                  key={l}
                  type="button"
                  className={activeVoiceLang === l ? 'on' : ''}
                  onClick={() => setVoiceLang(l)}
                  aria-pressed={activeVoiceLang === l}
                >
                  {voiceLangLabel(l, t)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="reader-body">
        {shownBlocks.map((seg, si) => (
          <section key={seg.g + si} className="seg" data-g={seg.g}>
            {chapterIndex === null && segTitle(lang, seg)
              && <h2 className="seg-title">{segTitle(lang, seg)}</h2>}
            {seg.seq.map((item) => {
              if (item.t === 'choice') {
                const first = item.lines[0]
                const key = `${detail.id}:${seg.g}:${first}`
                const sel = picks[key]
                return (
                  <div className="cc-choice" key={`choice${first}`}>
                    <span className="cc-choice-label">{t('cc_choice')}</span>
                    {item.lines.map((li, oi) => (
                      <button
                        key={li}
                        className={sel === oi ? 'on' : ''}
                        onClick={() => setPicks((p) => ({ ...p, [key]: oi }))}
                      >
                        <i />
                        <span>{seg.lines[li].txt}</span>
                      </button>
                    ))}
                  </div>
                )
              }
              const li = item.i
              const ln = seg.lines[li]
              const ch = ln.cid != null ? charsById.get(ln.cid) : undefined
              const cardId = seg.kc?.[String(li)] ?? ln.cid
              const card = cardId != null ? charsById.get(cardId) : undefined
              const isNarr = !ln.sp
              const run = seg.runs.get(li)
              const self = COMMANDER_SPIDS.has(ln.spid)
              const avatar = self ? COMMANDER_AVATAR : card ? avatarMap[card.id] : null
              const avatarHref = !self && card ? `/characters/${card.id}` : null
              const cardName = card
                ? pickLang(lang, card.names.zh, card.names.en, card.names.ko, card.names.ja)
                : ln.sp
              const nameCh = ch ?? (self ? undefined : card)
              const avatarNode = (
                <span className={`line-avatar${self ? ' commander' : ''}${avatar ? '' : ' default'}`}>
                  {avatar
                    ? <img src={avatar} alt="" loading="lazy" />
                    : <DefaultAvatar />}
                </span>
              )
              const v = voiceFor(seg, li)
              const speaking = !!v && (playingVoice === v.key || (autoOn && autoVoiceKey === v.key))
              return (
                <Fragment key={ln.no}>
                  {inlineSms[seg.g]?.[li]?.map((g) => (
                    <StorySmsInline key={g.g} group={g} chars={chars} />
                  ))}
                  <div
                    id={`L${ln.no}`}
                    data-run={run}
                    className={`line ${isNarr ? 'narr' : 'chat'}${autoNo === ln.no ? ' auto-current' : ''}`}
                  >
                    {ln.sp ? (
                      <div className="chat-row">
                        {avatarHref ? (
                          <Link
                            to={avatarHref}
                            className="line-avatar-link"
                            onClick={saveScrollNow}
                            aria-label={`${t('reader_open_character')}: ${cardName}`}
                            title={cardName}
                          >
                            {avatarNode}
                          </Link>
                        ) : avatarNode}
                        <div className="chat-body">
                          <div className={`chat-meta${v ? ' has-voice' : ''}`}>
                            <span className="spk" style={{ color: nameCh ? accentFor(nameCh.id) : undefined }}>
                              {ln.sp}
                            </span>
                            {v && (
                              <button
                                type="button"
                                className={`line-voice${speaking ? ' on' : ''}`}
                                onClick={() => toggleVoice(v)}
                                aria-pressed={speaking}
                                aria-label={speaking ? t('reader_voice_pause') : t('reader_voice')}
                                title={speaking ? t('reader_voice_pause') : t('reader_voice')}
                              >
                                <PlayPauseIcon playing={speaking} size="12" />
                              </button>
                            )}
                          </div>
                          <p>{ln.txt}</p>
                        </div>
                      </div>
                    ) : (
                      <p>{ln.txt}</p>
                    )}
                    <div className={`line-tools${lineMenu === ln.no ? ' open' : ''}`}>
                      <button
                        type="button"
                        className={`line-more${lineMenu === ln.no ? ' open' : ''}`}
                        onClick={() => setLineMenu(lineMenu === ln.no ? null : ln.no)}
                        aria-label={t('reader_more')}
                        aria-expanded={lineMenu === ln.no}
                        title={t('reader_more')}
                      >
                        ···
                      </button>
                      {lineMenu === ln.no && (
                        <div className="line-menu" role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => { setLineMenu(null); startAutoAt(ln.no) }}
                          >
                            <PlayPauseIcon playing={false} size="10" />
                            <span>{t('reader_auto_from_here')}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </Fragment>
              )
            })}
            {inlineSms[seg.g]?.[seg.lines.length]?.map((g) => (
              <StorySmsInline key={g.g} group={g} chars={chars} />
            ))}
          </section>
        ))}
      </div>

      <div className="reader-foot">
        {chapterIndex !== null ? (
          <>
            <Link to={`/story/${detail.id}`} className="btn">{t('reader_back_chapters')}</Link>
            {nextCh !== null && (
              <Link to={`/story/${detail.id}?ch=${nextCh}`} className="btn primary">
                {t('reader_next_ch_colon')}{segTitle(lang, detail.segments[nextCh]) || fmt(t('chapter_fmt'), { n: nextCh + 1 })} →
              </Link>
            )}
          </>
        ) : (
          <>
            <Link to={backTo} className="btn">{t('reader_back_index')}</Link>
            {next && (
              <Link to={`/story/${next.id}`} className="btn primary">
                {t('reader_next_ep_colon')}{pickLang(lang, next.title, next.titles?.en, next.titles?.ko, next.titles?.ja)} →
              </Link>
            )}
          </>
        )}
      </div>
    </div>

    {bmToast && <div className="reader-toast" role="status">{bmToast}</div>}

    {/* 桌面端自动播放：只保留图标（移动端放进右下角 HUD） */}
    {!narrow && autoItems.length > 0 && (
      <div className="auto-dock">
        <button
          type="button"
          className={`auto-play${autoOn ? ' on' : ''}`}
          onClick={toggleAuto}
          aria-pressed={autoOn}
          title={autoOn ? t('reader_auto_pause') : t('reader_auto_play')}
          aria-label={autoOn ? t('reader_auto_pause') : t('reader_auto_play')}
        >
          <PlayPauseIcon playing={autoOn} size={16} />
        </button>
      </div>
    )}
    </>
  )
}