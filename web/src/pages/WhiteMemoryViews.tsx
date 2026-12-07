/**
 * WHITE MEMORY 各界面的「画」：标题 / 主菜单 / 地图 / 探索 / 结算 / 回忆，以及弹窗。
 *
 * 全部按原版 prefab 的 1080×1920 设计坐标摆放（单位 px），整体缩放交给 .wm-stage。
 * 数字来源：prefab 布局（nikke_extract/scripts/export_whitememory_layout.py 导出的
 * 10 个界面）+ 用户 54 秒录屏的逐帧实测，取舍与依据见 docs/whitememory.md。
 */
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import {
  wmEndingLabel, wmRich, wmUiPng,
  type WmEndingRow, type WmItem, type WmLocation, type WmRichSeg,
} from '../whitememoryData'
import type { LogBlock, WmPhase } from '../whitememoryScenario'
import WhiteMemorySpine from './WhiteMemorySpine'

export const WM_W = 1080
export const WM_H = 1920

export type WmUi = (key: string, vars?: Record<string, string | number>) => string

const rgb = (r: number, g: number, b: number) => `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`

/** 染色值：prefab 里的 Image.m_Color 直接乘 255，录屏里采到的近似值写在旁边 */
export const WM_COLOR = {
  ink: '#fcfcf9',
  /** 地图「开始探索」笔刷 Image.m_Color (1,.486,0)；录屏 #ff8300 */
  orange: rgb(1, 0.486, 0),
  /** 随身听面板文字与按钮描边；录屏 #e3a200 / #e29200 */
  amber: '#e8a400',
  arrow: '#ff6705',
  forked: rgb(0.835, 0.412, 0.016),
  cardHot: '#f89b08',
  green: rgb(0, 1, 0.318),
  sysGreen: '#13d800',
  hintGreen: '#1fd000',
  cyan: rgb(0, 0.811, 0.934),
  descGray: rgb(0.717, 0.717, 0.717),
}

/* ---------------- 基础件 ---------------- */

type Box = {
  x?: number; y?: number; w?: number; h?: number; rot?: number; o?: number
  cls?: string; style?: CSSProperties
}

/** 直接贴图（本身就带颜色的素材） */
function Img({ n, x = 0, y = 0, w, h, rot = 0, o = 1, cls, style, flip }: Box & { n: string; flip?: boolean }) {
  return (
    <img className={cls} src={wmUiPng(n)} alt="" draggable={false}
      style={{
        position: 'absolute', left: x, top: y, width: w, height: h, opacity: o,
        transform: `rotate(${rot}deg)${flip ? ' scaleX(-1)' : ''}`, ...style,
      }} />
  )
}

/** 白稿贴图染色：贴图当遮罩、底色当染料（等同 Unity Image.m_Color）。
 *  grain 再把原贴图以正片叠底盖回去，保住纸纹笔触里的深色颗粒。 */
function Tint({ n, c, x = 0, y = 0, w, h, rot = 0, o = 1, cls, style, grain, children, flip }: Box & {
  n: string; c: string; grain?: boolean; children?: ReactNode; flip?: boolean
}) {
  // 遮罩要拆成 image / size / repeat / position 四个属性写：React 的 maskImage 只接受 url()，
  // 带上 "center / 100% 100%" 整条声明会被丢掉，白稿就变成一块纯色矩形
  const src = wmUiPng(n)
  return (
    <div className={cls} style={{
      position: 'absolute', left: x, top: y, width: w, height: h, opacity: o, backgroundColor: c,
      transform: `rotate(${rot}deg)${flip ? ' scaleX(-1)' : ''}`, isolation: 'isolate',
      WebkitMaskImage: `url(${src})`, maskImage: `url(${src})`,
      WebkitMaskSize: '100% 100%', maskSize: '100% 100%',
      WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat',
      WebkitMaskPosition: 'center', maskPosition: 'center',
      ...style,
    }}>
      {grain ? (
        <img src={wmUiPng(n)} alt="" draggable={false}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', mixBlendMode: 'multiply', opacity: 0.92 }} />
      ) : null}
      {children}
    </div>
  )
}

/** 一行文字 */
function Tx({ x = 0, y = 0, w, h, size, color = WM_COLOR.ink, align = 'left', lh, cls, style, children }: {
  x?: number; y?: number; w: number; h?: number; size: number; color?: string
  align?: 'left' | 'center' | 'right'; lh?: number; cls?: string; style?: CSSProperties; children: ReactNode
}) {
  return (
    <div className={cls} style={{
      position: 'absolute', left: x, top: y, width: w, height: h, fontSize: size, color,
      lineHeight: lh ? `${lh}px` : 1.3, textAlign: align, whiteSpace: 'pre-wrap', ...style,
    }}>{children}</div>
  )
}

/** 笔刷按钮：ele_whitememory_btn_bg 染色，内容绝对定位在笔刷矩形里。
 *  stripe 是叠在笔刷形状里的一层底纹（CSS background），用来做「开始探索」上的斜向擦痕 */
function Brush({ x, y, w, h, color, disabled, onClick, cls = '', style, children, label, stripe }: {
  x: number; y: number; w: number; h: number; color: string; disabled?: boolean
  onClick?: () => void; cls?: string; style?: CSSProperties; children?: ReactNode; label?: string; stripe?: string
}) {
  return (
    <button type="button" className={`wm-btn ${cls}`} disabled={disabled} onClick={onClick} aria-label={label}
      style={{ position: 'absolute', left: x, top: y, width: w, height: h, ...style }}>
      <Tint n="ele_whitememory_btn_bg" c={color} w={w} h={h} grain />
      {stripe ? <Tint n="ele_whitememory_btn_bg" c="rgba(0, 0, 0, 0)" w={w} h={h} style={{ backgroundImage: stripe }} /> : null}
      {children}
    </button>
  )
}

/** NEW 角标：icn_w_new 是黑描边白字的白稿，prefab 把它染成绿色 (0,1,.318)。
 *  染色用「绿底 + 正片叠底」而不是遮罩，黑描边才留得下来 */
function NewBadge({ x = 0, y = 0 }: { x?: number; y?: number }) {
  // 绿字 + 黑描边：先用白稿当遮罩铺一层绿色字，再把原贴图以正片叠底盖回去留下黑描边
  const m = `url(${wmUiPng('icn_w_new')}) center / 100% 100% no-repeat`
  return (
    <span className="wm-new" style={{ left: x, top: y }}>
      <i style={{ WebkitMask: m, mask: m }} />
      <img src={wmUiPng('icn_w_new')} alt="" draggable={false} />
    </span>
  )
}

/** 「中断」：图标与文字分别定位（地图页和探索页原版就不在同一个位置）。
 *  (ix, iy) 是图标中心，(lx, ly) 是文字中心 */
function StopBtn({ ix, iy, lx, ly, size = 28, text, onClick }: {
  ix: number; iy: number; lx: number; ly: number; size?: number; text: string; onClick: () => void
}) {
  const left = Math.min(ix, lx) - 80
  const top = iy - 46
  return (
    <button type="button" className="wm-ghost" onClick={onClick} aria-label={text}
      style={{ position: 'absolute', left, top, width: Math.max(ix, lx) + 80 - left, height: ly + 30 - top }}>
      <Tint n="icn_gameout" c="#fdfdfd" x={ix - 31.5 - left} y={iy - 32.5 - top} w={63} h={65} />
      <Tx x={lx - 100 - left} y={ly - size * 0.75 - top} w={200} h={size * 1.5} size={size} align="center">{text}</Tx>
    </button>
  )
}

function CloseX({ x, y, dark, onClick, label }: { x: number; y: number; dark?: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" className="wm-ghost" onClick={onClick} aria-label={label}
      style={{ position: 'absolute', left: x, top: y, width: 100, height: 100 }}>
      <Tint n="icn_w_x" c={dark ? '#111111' : '#fdfdfd'} x={8} y={8} w={84} h={84} />
    </button>
  )
}

/** 标题 / 主菜单的插画。prefab 给的是 2800×2000 的框 + preserveAspect，图按原比例落成
 *  2800×1920、正好贴住画面上下沿；比它更宽的屏幕两侧就是黑底，原版并不把图拉宽铺满。 */
export function WmArt({ n }: { n: string }) {
  return <Img n={n} x={-860} y={0} w={2800} h={1920} />
}

/** 插画四周的压暗渐变 + 上下两条网点（prefab 的 img_gradi_* / img_pattern_*，都只有插画那么宽） */
function WmFrame() {
  return (
    <>
      <div className="wm-shade wm-shade-l" />
      <div className="wm-shade wm-shade-r" />
      <div className="wm-shade wm-shade-t" />
      <div className="wm-shade wm-shade-b" />
      <div className="wm-dots wm-dots-t" />
      <div className="wm-dots wm-dots-b" />
    </>
  )
}

/** 纸纹底：prefab 是 (-500,-200) 2080×2320 的一张拉大的纸（bg_list × .679），更宽的屏幕两侧露出黑底 */
export function WmPaper() {
  const pos: CSSProperties = { position: 'absolute', left: -500, top: -200, width: 2080, height: 2320 }
  return (
    <>
      <img src={wmUiPng('ele_whitememory_bg_list')} alt="" draggable={false} style={{ ...pos, filter: 'brightness(.679)' }} />
      <div className="wm-vignette" style={pos} />
    </>
  )
}

/* ---------------- 标题页 ---------------- */

export function WmTitle({ scale, reduce, onGo }: { scale: number; reduce: boolean; onGo: () => void }) {
  return (
    <div className="wm-view wm-title" role="button" tabIndex={0} aria-label="TOUCH TO CONTINUE"
      onClick={onGo} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onGo() }}>
      <WmArt n="ele_whitememory_bg" />
      <Img n="ele_whitememory_title" x={270} y={288} w={540} h={260} cls="wm-in" />
      <WhiteMemorySpine dir="/whitememory/spine/EventTitle_WhiteMemory_01" name="EventTitle_WhiteMemory_01"
        origin={[551.1, 2018.2]} unit={1} scale={scale} reduce={reduce} />
      <WmFrame />
      <div className="wm-touch wm-in">TOUCH TO CONTINUE</div>
    </div>
  )
}

/* ---------------- 主菜单 ---------------- */

export function WmHome({ scale, reduce, canResume, newEndings, newItems, startText, noteText,
  recallText, inventoryText, onStart, onRecall, onInventory }: {
  scale: number; reduce: boolean
  canResume: boolean; newEndings: boolean; newItems: boolean
  startText: string; noteText: string; recallText: string; inventoryText: string
  onStart: () => void; onRecall: () => void; onInventory: () => void
}) {
  return (
    <div className="wm-view wm-home">
      <WmArt n="ele_whitememory_bg_02" />
      <WhiteMemorySpine dir="/whitememory/spine/EventTitle_WhiteMemory_02" name="EventTitle_WhiteMemory_02"
        origin={[540, 1933]} unit={1.3} scale={scale} reduce={reduce} />
      {/* 录屏里字标比 prefab 的 y=278 高出约 140（三帧实测都在 136），以录屏为准 */}
      <Img n="ele_whitememory_title_02" x={312} y={136} w={455.7} h={233} cls="wm-in" />
      <WmFrame />

      {/* 录屏里两个按钮比插画晚半秒左右淡入。图标 / 文字相对笔刷的位置取自录屏实测 */}
      <div className="wm-late">
        <Brush x={140} y={587} w={413.7} h={115.9} color="#030303" onClick={onRecall} label={recallText}>
          <Tint n="icn_album_glow" c="#fdfdfd" x={90} y={6} w={70} h={70} />
          <Tx x={146} y={16.5} w={200} h={54} size={34} align="center">{recallText}</Tx>
          {newEndings ? <NewBadge x={327.4} y={-2.6} /> : null}
        </Brush>
        <Brush x={38.7} y={883} w={413.7} h={115.9} color="#030303" onClick={onInventory} label={inventoryText}>
          <Tint n="icn_backpack" c="#fdfdfd" x={90} y={5} w={70} h={70} />
          <Tx x={141.3} y={15.5} w={210} h={54} size={34} align="center">{inventoryText}</Tx>
          {newItems ? <NewBadge x={327.4} y={-2.6} /> : null}
        </Brush>
      </div>

      {/* 随身听面板：原版是斜置的 3D 机壳，录屏里整块（机壳 + 屏幕里的内容）带着约 -6° 的倾角，
          以机壳中心为轴；屏幕内容按「未旋转的机壳坐标」摆，随外壳一起转（下面的坐标都用录屏实测
          再反解回未旋转的机壳系）。
          录屏里它比按钮更晚出现，并伴着一道横向的故障条 */}
      <div className="wm-later wm-device">
        <Img n="icn_w_device" x={0} y={0} w={983.3} h={614} />
        <i className="wm-dev-light" />
        <Tint n="icn_w_memory" c={WM_COLOR.amber} x={310.4} y={155.5} w={265} h={29.4} />
        <div className="wm-disc" style={{ left: 629.6, top: 141.7 }}><i /><b>∞</b></div>
        <div className="wm-note" style={{ left: 299.3, top: 181.4, width: 320, textAlign: 'center' }}>{noteText}<span className="wm-note-tri" /></div>
        <button type="button" className="wm-start" onClick={onStart} aria-label={startText}>
          <span className="wm-start-label">{startText}</span>
          <Img n="ele_arrow_glow" x={358.3} y={18.3} w={105} h={136} flip style={{ filter: 'saturate(2.4)' }} />
        </button>
      </div>
    </div>
  )
}

/* ---------------- 地图（FORKED ROAD） ---------------- */

/** 四张拍立得的落点取自 prefab；旋转角按录屏实测（四张都顺时针 3~5°） */
const CARDS = [
  { x: 88.6, y: 334.6, rot: 4.0 },
  { x: 567.5, y: 458.6, rot: 5.0 },
  { x: 73.6, y: 949.6, rot: 4.5 },
  { x: 563.5, y: 1107.6, rot: 3.0 },
]
const PINS: [number, number][] = [[285, 346], [641.5, 479.5], [395, 958], [762, 1117]]

export type WmCardInfo = { cgSrc: string | null; pct: number; complete: boolean; unlocked: boolean }

export function WmMap({ locations, cards, selected, quickEndOpen, desc, quickEndText, startText, stopText,
  onSelect, onStart, onQuickEnd, onStop }: {
  locations: WmLocation[]
  cards: WmCardInfo[]
  selected: number | null
  quickEndOpen: boolean
  desc: string
  quickEndText: string
  startText: string
  stopText: string
  onSelect: (i: number) => void
  onStart: () => void
  onQuickEnd: () => void
  onStop: () => void
}) {
  return (
    <div className="wm-view wm-map">
      <Tint n="ele_whitememory_title_select" c={WM_COLOR.forked} x={57} y={52.7} w={449.7} h={94.5} cls="wm-in" />
      {/* 说明文字：prefab 写的是 28 号，录屏里实际约 23 号、单行 */}
      <Tx x={146} y={141.5} w={820} h={30} size={23} color={WM_COLOR.descGray} cls="wm-in">{desc}</Tx>
      <StopBtn ix={976} iy={111.3} lx={970.7} ly={176.7} text={stopText} onClick={onStop} />

      {/* 层序照录屏：卡片 → 红线 → 图钉（红线压在卡片上，图钉压在线头上）。
          卡片内部坐标都相对 431×525 的卡面（prefab 的 btn_first_select_*）：相纸 500×600 从 (-34.5,-37.5) 铺出，
          照片窗 (19,20.1) 393×359；下面的名字 / 说明是运行时排的版，位置按录屏 */}
      {locations.map((loc, i) => {
        const c = CARDS[i]
        const info = cards[i]
        const unlocked = info?.unlocked ?? false
        const hot = selected === i
        return (
          <button type="button" key={loc.id} className={`wm-card${hot ? ' hot' : ''}${unlocked ? '' : ' lock'}`}
            onClick={() => onSelect(i)} aria-label={unlocked ? loc.name : undefined} aria-pressed={hot}
            style={{ left: c.x, top: c.y, '--rot': `${c.rot}deg`, animationDelay: `${0.36 + i * 0.14}s` } as CSSProperties}>
            <Tint n="ele_whitememory_bg_frame" c="var(--paper)" x={-34.5} y={-37.5} w={500} h={600} grain />
            <span className="wm-card-photo">
              {unlocked && info?.cgSrc ? <img src={info.cgSrc} alt="" draggable={false} /> : null}
              <i className="wm-card-dim" />
              {unlocked ? (
                <>
                  <Tint n="ele_dust" c="#000000" x={13.3} y={277} w={88} h={24.5} />
                  <Tint n="ele_dust" c="#000000" x={13.3} y={297} w={120.6} h={28.4} />
                  <span className="wm-card-pct" style={{ color: info.complete ? '#f29615' : '#ffffff' }}>{info.pct}%</span>
                  <i className="wm-card-bar"><b style={{ width: `${info.pct}%` }} /></i>
                  {info.complete ? <Tint n="ele_chapter_mq_complete_01" c="#f29615" x={51} y={144.7} w={288.9} h={69.3} /> : null}
                </>
              ) : <Tint n="ele_whitememory_unknown" c="#8c8c8c" x={36.5} y={116} w={320} h={127} />}
            </span>
            <span className="wm-card-name">{loc.name}</span>
            <span className="wm-card-desc">{loc.descLines.join('\n')}</span>
          </button>
        )
      })}
      <Img n="ele_whitememory_deco_01" x={267.1} y={342.6} w={504} h={801} cls="wm-string" />
      {locations.map((loc, i) => (
        <span key={loc.id} className={`wm-pin${selected === i ? ' hot' : ''}${cards[i]?.unlocked ? '' : ' lock'}`}
          style={{ left: PINS[i][0] - 52, top: PINS[i][1] - 52, animationDelay: `${0.36 + i * 0.14}s` }}>
          <i className="wm-pin-bg"><i className="wm-pin-in" /></i>
          <Tint n={loc.icon} c="var(--icn)" x={25} y={25} w={54} h={54} />
        </span>
      ))}

      {/* 底部两支笔刷：位置 / 大小 / 字号都按录屏实测；「哨所警戒」没开时是灰笔刷 + 更深的字 */}
      <div className="wm-later">
        <Brush x={99} y={1741.5} w={418} h={125} color={quickEndOpen ? '#484848' : '#242424'} cls="wm-quick"
          disabled={!quickEndOpen} onClick={onQuickEnd} label={quickEndText}>
          <Tint n="icn_checkpoint" c={quickEndOpen ? '#262626' : '#555555'} x={87.6} y={20.8} w={80.2} h={80.2} />
          <Tx x={122.5} y={36.3} w={240} h={54} size={33} align="center" color={quickEndOpen ? '#262626' : '#5d5d5d'}>{quickEndText}</Tx>
        </Brush>
        <Brush x={520} y={1732} w={450} h={136} color={selected == null ? '#2e2e2e' : WM_COLOR.orange} cls="wm-go"
          disabled={selected == null} onClick={onStart} label={startText}
          stripe="repeating-linear-gradient(-32deg, rgba(255, 255, 255, .13) 0 16px, rgba(255, 255, 255, 0) 16px 34px)">
          <span className="wm-go-icn"><i>»</i></span>
          <Tx x={152.5} y={41} w={210} h={62} size={40} align="center" color={selected == null ? '#7d7d7d' : '#ffffff'}>{startText}</Tx>
        </Brush>
      </div>
    </div>
  )
}

/* ---------------- 探索 ---------------- */

/** 一页要画的东西：引擎里属于当前页的 block，加上把它带进来的那次选择的回显 */
export type WmSheetData = {
  id: number
  blocks: LogBlock[]
  echo: string | null
  cgSrc: string | null
  /** 本页去掉空行的原始正文行（带富文本标签） */
  raw: string[]
}

/** 带打字进度的一行正文（富文本 <color> 片段按已出现字数截断） */
function TypedLine({ segs, shown, caret }: { segs: WmRichSeg[]; shown: number; caret: boolean }) {
  const out: ReactNode[] = []
  let left = shown
  for (let i = 0; i < segs.length && left > 0; i++) {
    const s = segs[i]
    const t = s.text.slice(0, left)
    left -= s.text.length
    out.push(s.color ? <span key={i} style={{ color: s.color }}>{t}</span> : t)
  }
  return <div className="wm-line">{out}{caret ? <i className="wm-caret" /> : null}</div>
}

function Sheet({ sheet, phase, deadEnd, endText, onChoice, onTap, leaving }: {
  sheet: WmSheetData
  phase: WmPhase
  deadEnd: boolean
  endText: string
  onChoice: (i: number) => void
  onTap: () => void
  leaving: boolean
}) {
  const cgBlock = sheet.blocks.find((b) => b.t === 'cg')
  const lineBlocks = sheet.blocks.filter((b) => b.t === 'line')
  const choices = sheet.blocks.find((b) => b.t === 'choices')
  return (
    <div className={`wm-sheet${leaving ? ' leave' : ''}`} onClick={onTap}>
      {sheet.echo ? (
        <div className="wm-echo">
          <Tint n="ele_arrow_01" c={WM_COLOR.cyan} x={33} y={40.5} w={40} h={19} />
          <span>{sheet.echo}</span>
        </div>
      ) : null}
      {cgBlock && sheet.cgSrc ? (
        <div className="wm-cg"><div className="wm-cg-clip"><img src={sheet.cgSrc} alt="" draggable={false} /></div></div>
      ) : null}
      {lineBlocks.length ? (
        <div className="wm-lines">
          {lineBlocks.map((b, i) => {
            if (b.t !== 'line') return null
            // 原文里的空行在引擎里只记成 gap：渲染时补一行 52 的间距
            return (
              <div key={b.id} style={b.gap ? { marginTop: 52 } : undefined}>
                <TypedLine segs={wmRich(sheet.raw[i] ?? b.text)} shown={b.shown}
                  caret={i === lineBlocks.length - 1 && phase === 'typing'} />
              </div>
            )
          })}
        </div>
      ) : null}
      {choices && choices.t === 'choices' ? (
        <div className="wm-select" onClick={(e) => e.stopPropagation()}>
          <div className="wm-deco">
            <i className="wm-deco-shadow" />
            <i className="wm-deco-line" />
            <Tint n="ele_miraclesnow_deco_snow" c="#dddddd" x={472.75} y={32.75} w={54.5} h={54.5} />
          </div>
          {choices.items.map((c, i) => {
            const hasCond = !!c.lockText && !c.hidden
            return (
              <button type="button" key={c.id} className={`wm-opt${c.locked ? ' lock' : ''}${choices.chosen === i ? ' pick' : ''}${c.hidden ? ' hid' : ''}`}
                style={{ '--i': i } as CSSProperties} onClick={() => onChoice(i)} aria-disabled={c.locked}>
                {c.locked
                  ? <Tint n="icn_w_select_bg" c={c.hidden ? '#4f4f4f' : '#1f1f1f'} x={-25} y={-20} w={1050} h={190} />
                  : <Img n="icn_w_select_bg_02" x={-27.1} y={-19.8} w={1054.2} h={189.6} />}
                <span className={`wm-opt-main${hasCond ? ' cond' : ''}`}>
                  <span className="wm-opt-text">
                    {c.hidden ? <Tint n="icn_w_lock" c="#9a9a9a" x={-58} y={-8} w={35} h={50} /> : null}
                    {c.hidden ? '?' : c.text}
                  </span>
                  {hasCond ? (
                    <span className={`wm-opt-cond${c.locked ? ' bad' : ' ok'}`}>{c.lockText}</span>
                  ) : null}
                </span>
                {c.chosenBefore ? <Img n="icn_w_check" x={-23} y={50.5} w={209} h={43} /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
      {phase === 'ending' ? (
        <div className="wm-end">
          <div className="wm-end-line" />
          <div className="wm-end-mark">-END-</div>
          {deadEnd ? null : <div className="wm-end-go">{endText}</div>}
        </div>
      ) : null}
    </div>
  )
}

export function WmExplore({ title, locationIcon, sheet, prev, phase, deadEnd, endText, inventoryText, stopText,
  revertText, toast, onTap, onChoice, onStop, onRevert, onInventory }: {
  title: string
  locationIcon: string
  sheet: WmSheetData
  /** 正在淡出的上一页 */
  prev: WmSheetData | null
  phase: WmPhase
  deadEnd: boolean
  endText: string
  inventoryText: string
  stopText: string
  revertText: string
  toast: { id: number; text: string; dim: boolean; icon: string | null } | null
  onTap: () => void
  onChoice: (i: number) => void
  onStop: () => void
  onRevert: () => void
  onInventory: () => void
}) {
  const scroll = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  /** 内容长高的量：正文按已出现字数、其它块按 1000 计，变了就贴底 */
  const grown = sheet.blocks.reduce((n, b) => n + (b.t === 'line' ? b.shown : 1000), 0)
  useEffect(() => {
    const el = scroll.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [grown, sheet.id])

  return (
    <div className="wm-view wm-explore">
      <Tint n={locationIcon} c="#fdfdfd" x={493.4} y={44.7} w={110.1} h={108.5} cls="wm-in" />
      <Tx x={248.45} y={138.1} w={600} h={49.8} size={32} align="center" cls="wm-in">{title}</Tx>
      <StopBtn ix={918.9} iy={98.5} lx={918.9} ly={163.4} size={30} text={stopText} onClick={onStop} />
      {/* 「退回」：prefab btn_game_return，和右上角的「中断」同一个版式（图标 + 下方小字） */}
      {deadEnd ? (
        <button type="button" className="wm-ghost wm-in" onClick={onRevert} aria-label={revertText}
          style={{ position: 'absolute', left: 78, top: 66, width: 200, height: 117.2 }}>
          <Tint n="ele_arrow_01" c="#fdfdfd" x={122.9} y={3.8} w={40} h={19} style={{ transform: 'scaleX(-1)' }} />
          <Tx x={0} y={77.6} w={200} h={39.6} size={30} align="center">{revertText}</Tx>
        </button>
      ) : null}
      <div className="wm-scroll" ref={scroll}
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8 }}>
        {prev ? (
          <div className="wm-sheet-old">
            <Sheet sheet={prev} phase={prev.blocks.some((b) => b.t === 'choices') ? 'choices' : 'typing'}
              deadEnd={false} endText={endText} onChoice={() => {}} onTap={() => {}} leaving />
          </div>
        ) : null}
        <Sheet sheet={sheet} phase={phase} deadEnd={deadEnd} endText={endText}
          onChoice={onChoice} onTap={onTap} leaving={false} />
      </div>
      <Brush x={605.6} y={1750.3} w={430.7} h={133.4} color="#262626" onClick={onInventory} label={inventoryText} cls="wm-in">
        <Tint n="icn_backpack" c="#fdfdfd" x={10.1} y={6.1} w={89.8} h={89.8} />
        <Tx x={62.75} y={25.2} w={240} h={56} size={32} align="center" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{inventoryText}</Tx>
      </Brush>
      {toast ? (
        <div key={toast.id} className={`wm-toast${toast.dim ? ' dim' : ''}`}>
          {toast.icon ? <img src={toast.icon} alt="" draggable={false} /> : null}<span>{toast.text}</span>
        </div>
      ) : null}
    </div>
  )
}

/* ---------------- 结算 ---------------- */

export function WmReward({ row, title, isNew, memento, cgSrc, sysText, rewardText, hint, touchText, emptyText, onTap }: {
  row: WmEndingRow
  title: string
  isNew: boolean
  memento: (WmItem & { iconSrc: string | null }) | null
  cgSrc: string | null
  sysText: string
  rewardText: string
  hint: string
  touchText: string
  emptyText: string
  onTap: () => void
}) {
  return (
    <div className="wm-view wm-reward" onClick={onTap} role="button" tabIndex={0} aria-label={touchText}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onTap() }}>
      <div className="wm-spot" />
      {cgSrc ? <img className="wm-reward-ghost" src={cgSrc} alt="" draggable={false} /> : null}

      <div className="wm-rwd wm-rwd-head">
        <span className="wm-badge"><b>{String(row.index).padStart(2, '0')}</b></span>
        <Img n={wmEndingLabel(row.kind)} x={199} y={110} w={429} h={85} />
        <Tx x={216} y={201} w={800} h={52} size={40} color="#cfcfcf">{title}</Tx>
      </div>

      <div className="wm-rwd wm-rwd-system">
        <div className="wm-rwd-bar">
          <Tint n="ele_system" c={WM_COLOR.sysGreen} x={49} y={-13} w={305} h={99} />
        </div>
        <div className="wm-rwd-box">
          <span className="wm-film">
            <Tint n="icn_album_glow" c="#ffffff" x={0} y={0} w={104} h={104} />
            {isNew ? <i className="wm-n">N</i> : null}
          </span>
        </div>
        <Tx x={0} y={291} w={848} h={52} size={30} color="#b0b0ad" align="center">{sysText}</Tx>
      </div>

      <div className="wm-rwd wm-rwd-reward">
        <div className="wm-rwd-bar">
          <Tint n="ele_reward" c={memento ? WM_COLOR.sysGreen : '#8a8a8a'} x={39} y={-12} w={325} h={97} />
        </div>
        <div className="wm-rwd-box">
          {memento && memento.iconSrc ? (
            <span className="wm-rwd-item">
              <img src={memento.iconSrc} alt="" draggable={false} /><b>{memento.name}</b>
            </span>
          ) : <span className="wm-empty">{emptyText}</span>}
        </div>
        <Tx x={0} y={290} w={848} h={52} size={30} color="#b0b0ad" align="center">{rewardText}</Tx>
      </div>

      {hint ? (
        <div className="wm-rwd wm-rwd-hint">
          <div className="wm-rwd-bar">
            <Tint n="ele_hint" c={WM_COLOR.sysGreen} x={69} y={-11.5} w={265} h={96} />
          </div>
          <div className="wm-rwd-box"><p>{hint}</p></div>
        </div>
      ) : null}
      <div className="wm-rwd-foot">{touchText}</div>
    </div>
  )
}

/* ---------------- 回忆 / 随身物品 / 弹窗 ---------------- */

/** 纸面板：ele_whitememory_bg_frame 当遮罩（撕边相纸），内容相对面板左上角定位 */
function Paper({ x, y, w, h, rot = 0, color = '#e9e7e4', cls, children }: {
  x: number; y: number; w: number; h: number; rot?: number; color?: string; cls?: string; children?: ReactNode
}) {
  return (
    <Tint n="ele_whitememory_bg_frame" c={color} x={x} y={y} w={w} h={h} rot={rot} cls={cls} grain>
      {children}
    </Tint>
  )
}

/** 回忆：结局清单。原版是整屏界面（不是弹窗），列表条目版式取自 prefab 模板 btn_recall_whitememory */
export function WmRecall({ rows, picked, title, info, closeLabel, noEndingText, freshIds, onPick, onClose }: {
  rows: (WmEndingRow & { cgSrc: string | null; titleText: string })[]
  /** 已收录的结局页 id */
  picked: number[]
  title: string
  info: string
  closeLabel: string
  noEndingText: string
  /** 收录了但还没在回忆里看过的（点亮 NEW） */
  freshIds: number[]
  onPick: (row: WmEndingRow) => void
  onClose: () => void
}) {
  return (
    <div className="wm-view wm-recall">
      <WmPaper />
      <Tint n="icn_album_glow" c="#ffffff" x={42.3} y={85.8} w={94.6} h={94.6} cls="wm-in" />
      <Tx x={129.6} y={102.1} w={720} h={59.6} size={60} cls="wm-in">{title}</Tx>
      <Tx x={59.7} y={173.6} w={784} h={56} size={32} color="#d4d4d4" cls="wm-in">{info}</Tx>
      <div className="wm-count wm-in"><span>{picked.length}/{rows.length}</span></div>
      <CloseX x={930} y={96} onClick={onClose} label={closeLabel} />
      <div className="wm-recall-list">
        {rows.map((r, i) => {
          const got = picked.includes(r.id)
          return (
            <button type="button" key={r.id} className={`wm-recall-row${got ? '' : ' lock'}`}
              onClick={() => { if (got) onPick(r) }} style={{ top: i * 172 }}>
              <span className="wm-recall-no"><b>{String(r.index).padStart(2, '0')}</b></span>
              <span className="wm-recall-thumb">
                {got && r.cgSrc ? <img src={r.cgSrc} alt="" draggable={false} /> : null}
                {got ? null : <Tint n="ele_no_signal" c="#4d4d4d" x={103} y={50} w={241} h={42} />}
              </span>
              {got ? (
                <>
                  <span className="wm-recall-kind"><Img n={wmEndingLabel(r.kind)} x={0} y={0} w={262} h={52} /></span>
                  <span className="wm-recall-title">{r.titleText}</span>
                  {freshIds.includes(r.id) ? <NewBadge x={868} y={-20} /> : null}
                </>
              ) : <span className="wm-recall-title lock">{noEndingText}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** 结局重看：白纸 + 结局 CG + 正文 */
export function WmRecallPopup({ no, kind, title, cgSrc, lines, closeLabel, onClose }: {
  no: string; kind: WmEndingRow['kind']; title: string; cgSrc: string | null; lines: string[]; closeLabel: string; onClose: () => void
}) {
  return (
    <div className="wm-pop">
      <Paper x={-12} y={28} w={1049} h={1432} rot={-1.6} />
      <Paper x={16} y={241} w={1049} h={1432}>
        <Tx x={60} y={44} w={500} h={64} size={50} color="#000000">NO.{no}</Tx>
        <div className="wm-recall-detail">
          {cgSrc ? <img className="wm-recall-cg" src={cgSrc} alt="" draggable={false} /> : null}
          <div className="wm-recall-head">
            <span className="wm-recall-head-label"><Tint n={wmEndingLabel(kind)} c="#ffffff" x={0} y={0} w={262} h={52} /></span>
            <span className="wm-recall-head-title">{title}</span>
          </div>
          <div className="wm-recall-text">{lines.map((l, i) => l === '' ? <p key={i} className="gap" /> : <p key={i}>{l}</p>)}</div>
        </div>
      </Paper>
      <CloseX x={920} y={285} dark onClick={onClose} label={closeLabel} />
    </div>
  )
}

/** 随身物品：白纸 + 深色格子清单 */
export function WmInventory({ items, title, info, closeLabel, onPick, onClose }: {
  items: (WmItem & { iconSrc: string | null })[]
  title: string
  info: string
  closeLabel: string
  onPick: (item: WmItem) => void
  onClose: () => void
}) {
  return (
    <div className="wm-pop">
      <Paper x={-12} y={28} w={1049} h={1432} rot={-1.6} />
      <Paper x={16} y={241} w={1049} h={1432}>
        <Tint n="icn_backpack" c="#000000" x={48} y={76} w={80} h={80} />
        <Tx x={130} y={78} w={760} h={60} size={60} color="#000000" lh={60}>{title}</Tx>
        <Tx x={60} y={156} w={896} h={52} size={32} color="#000000">{info}</Tx>
        <div className="wm-inv-list">
          {items.map((it) => (
            <button type="button" key={it.id} className="wm-inv-cell" onClick={() => onPick(it)} aria-label={it.name}>
              <span className="wm-inv-slot">
                <Tint n="ele_whitememory_item_line" c="#656565" x={8} y={8} w={223} h={223} />
                {it.iconSrc ? <img src={it.iconSrc} alt="" draggable={false} /> : null}
              </span>
              <span className="wm-inv-name">{it.name}</span>
            </button>
          ))}
        </div>
      </Paper>
      <CloseX x={920} y={285} dark onClick={onClose} label={closeLabel} />
    </div>
  )
}

/** 道具详情 */
/** 道具详情：prefab adventure_inventory_popup_whitememory
 *  —— 相纸 1049×1032 @(15.6,441.3)，中间 364×364 的道具框，框底一行名字，下面 899×798 的深色说明区 */
export function WmItemPopup({ item, closeLabel, onClose }: {
  item: WmItem & { iconSrc: string | null }; closeLabel: string; onClose: () => void
}) {
  return (
    <div className="wm-pop">
      <Paper x={15.6} y={441.3} w={1048.8} h={1032.5} />
      <div className="wm-item-list">
        <div className="wm-item-slot">
          <Tint n="ele_whitememory_item_line" c="#656565" x={0} y={0} w={364} h={364} />
          {item.iconSrc ? <img src={item.iconSrc} alt="" draggable={false} /> : null}
          <span className="wm-item-name">{item.name}</span>
        </div>
        <div className="wm-item-desc">{item.descLines.map((l, i) => l === '' ? <p key={i} className="gap" /> : <p key={i}>{l}</p>)}</div>
      </div>
      <CloseX x={920} y={485} dark onClick={onClose} label={closeLabel} />
    </div>
  )
}

/** 「中断游戏」确认框 */
export function WmStopPopup({ title, desc, okText, cancelText, onOk, onCancel }: {
  title: string; desc: string; okText: string; cancelText: string; onOk: () => void; onCancel: () => void
}) {
  return (
    <div className="wm-pop">
      <div className="wm-dialog">
        <h3>{title}</h3>
        <p>{desc}</p>
        <div className="wm-dialog-btns">
          <Brush x={0} y={0} w={340} h={96} color="#2e2e2e" onClick={onCancel} label={cancelText}>
            <Tx x={0} y={22} w={340} h={52} size={34} align="center">{cancelText}</Tx>
          </Brush>
          <Brush x={380} y={0} w={340} h={96} color={WM_COLOR.orange} onClick={onOk} label={okText}>
            <Tx x={0} y={22} w={340} h={52} size={34} align="center">{okText}</Tx>
          </Brush>
        </div>
      </div>
    </div>
  )
}

/** 「哨所警戒」确认框：版式照 prefab adventure_quickend_popup（哨塔插画 + 说明 + 橙色功能键） */
export function WmQuickEndPopup({ title, desc, note, okText, closeLabel, onOk, onClose }: {
  title: string; desc: string; note: string; okText: string; closeLabel: string; onOk: () => void; onClose: () => void
}) {
  return (
    <div className="wm-pop">
      <Tint n="ele_whitememory_bg_frame" c="#121212" x={36} y={430} w={1009} h={1089} grain />
      <div className="wm-quick-art">
        <img src={wmUiPng('eventscene_whitememory_quick_end_bg')} alt="" draggable={false} />
      </div>
      <CloseX x={900} y={474} onClick={onClose} label={closeLabel} />
      <div className="wm-quick-title">
        <Tint n="icn_checkpoint" c={WM_COLOR.orange} x={0} y={15} w={70} h={70} />
        <span>{title}</span>
      </div>
      <p className="wm-quick-desc">{desc}</p>
      <i className="wm-quick-dots" />
      <p className="wm-quick-note">{note}</p>
      <button type="button" className="wm-solid-btn" onClick={onOk}>{okText}</button>
    </div>
  )
}
