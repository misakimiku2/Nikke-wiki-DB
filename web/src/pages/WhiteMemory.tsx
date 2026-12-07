/**
 * WHITE MEMORY（OVER ZONE 活动小游戏「白色记忆」）在网站里的本体：/game/whitememory
 *
 * 视图：标题 → 主菜单 ⇄ 地图（FORKED ROAD）→ 探索 → 结算 → 回主菜单；
 * 浮层：回忆、随身物品、道具详情、结局重看、中断确认、哨所警戒确认。
 * 游戏规则是档案馆版（见 whitememoryData.ts 的 WM_CONTENT）：
 *   - 一部剧情、4 片区域、21 个结局；结局可无限收集，道具与解锁条件跨周目保留。
 *   - 地点 2~4 分别要看过 TRUE 2 / TRUE 3 / TRUE 1 才开。
 *   - 「中断」把本局走过的路存起来，主菜单的开始按钮变成「继续」。
 * 数据来自 /data/whitememory.json（六张 EventTextAdventure* 表），
 * 素材在 /whitememory_ui、/whitememory/spine、/whitememory_audio。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import {
  loadWhiteMemoryData, wmArchive, wmCgSrc, wmChoicesOf, wmGrantOf, wmLines, wmLocationProgress,
  wmLocationUnlocked, wmMementoOf, wmPageView, wmStrip, wmText, wmUi, WM_EMPTY_SAVE, WM_MEMENTOS,
  type WmData, type WmEndingRow, type WmGame, type WmItem, type WmLocation, type WmSave,
} from '../whitememoryData'
import { ScenarioRunner, type WmPhase, type WmRunStep } from '../whitememoryScenario'
import { FadingAudio, DEFAULT_GAINS, type FadingAudioGains, type FadingAudioMap } from '../fadingAudio'
import { usePageTitle } from '../usePageTitle'
import { useLang, pickLang, type ContentLang } from '../lang'
import {
  WmTitle, WmHome, WmMap, WmExplore, WmReward, WmRecall, WmRecallPopup, WmInventory,
  WmItemPopup, WmStopPopup, WmQuickEndPopup, WmPaper,
  type WmCardInfo, type WmSheetData, WM_H, WM_W,
} from './WhiteMemoryViews'
import './white-memory.css'

const LS_SAVE = 'nikke_wm_save_v1'
const LS_MUTE = 'nikke_wm_mute'
const LS_VOL = 'nikke_wm_volume_v1'

type View = 'title' | 'home' | 'map' | 'explore' | 'reward'
type Popup = null | 'inventory' | 'item' | 'recall' | 'ending' | 'stop' | 'quickend'

/** 站点级文案（原版界面文案都走 Locale 表，这里只有工具条和确认框的几个词） */
const SITE = {
  mute: ['静音', 'Mute', '음소거', 'ミュート'],
  unmute: ['取消静音', 'Unmute', '음소거 해제', 'ミュート解除'],
  fullscreen: ['小游戏全屏', 'Fullscreen', '전체화면', '全画面表示'],
  exit_fullscreen: ['退出全屏', 'Exit fullscreen', '전체화면 종료', '全画面を終了'],
  back_games: ['小游戏', 'Mini games', '미니게임', 'ミニ게ーム'],
  clear_save: ['清除存档', 'Clear save', '저장 데이터 삭제', 'セーブを消去'],
  clear_confirm: [
    '清除「白色记忆」的全部本地进度？\n（收录的结局、随身物品、中断保存的探索都会重置）',
    'Clear all local progress of WHITE MEMORY?\n(Endings, items and the interrupted run will be reset.)',
    '「화이트 메모리」의 모든 로컬 진행도를 삭제할까요?\n(결말, 소지품, 중단한 탐색이 모두 초기화됩니다.)',
    '「ホワイトメモリ」のローカル進捗をすべて消去しますか？\n（エンディング・アイテム・中断中の探索が初期化されます）',
  ],
  close: ['关闭', 'Close', '닫기', '閉じる'],
  cancel: ['取消', 'Cancel', '취소', 'キャンセル'],
  loading: ['正在读取活动数据…', 'Loading event data…', '이벤트 데이터를 읽는 중…', 'イベントデータを読み込み中…'],
  load_error: ['数据加载失败：', 'Failed to load data: ', '데이터 로드 실패: ', 'データの読み込みに失敗しました：'],
  quickend_note: [
    '档案馆版没有奖励次数：选「哨所警戒」会直接收录 NORMAL END「结束探索」。',
    'There is no reward count in the archive: standing guard simply records the NORMAL END “Searched”.',
    '아카이브에는 보상 횟수가 없습니다. 「초소 경계」를 고르면 NORMAL END를 바로 기록합니다.',
    'アーカイブには報酬回数がありません。「監視塔の見張り」を選ぶと NORMAL ENDをすぐ記録します。',
  ],
} as const

/** 主菜单 / 地图的曲子。表里没有任何 BGM 字段；event_bgm_wm_grassland（Jukebox 曲名 Liliweiss）
 *  是这套小游戏自己的曲子里最像「坐着听随身听」的一首，主菜单用它只是推断。 */
const MENU_BGM = 'event_bgm_wm_grassland'
/** 探索页按地点换曲（key 名与四个地点一一对应） */
const LOC_BGM: Record<number, string | null> = {
  1: 'event_bgm_wm_forest', 2: 'event_bgm_wm_riverside', 3: 'event_bgm_wm_outskirts', 4: 'event_bgm_wm_grassland',
}
/** 结局页：bad / normal / true 是 7 秒的短音，hidden 有 80 秒，都按一次性音效放 */
const END_BGM: Record<string, string> = {
  normal: 'event_bgm_wm_nmend', bad: 'event_bgm_wm_badend', true: 'event_bgm_wm_trueend', hidden: 'event_bgm_wm_hiddenend',
}
const WIND = 'ambient_scn_coldwind'

const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0)
const ids = (v: unknown): number[] => (Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number') : [])

function loadSave(): WmSave {
  try {
    const v = JSON.parse(localStorage.getItem(LS_SAVE) || 'null')
    if (v && typeof v === 'object') {
      const trace: WmRunStep[] = []
      if (v.run && Array.isArray(v.run.trace)) {
        for (const s of v.run.trace) {
          if (s && typeof s.p === 'number') trace.push({ p: s.p, c: typeof s.c === 'number' ? s.c : null })
        }
      }
      return {
        endings: ids(v.endings), items: ids(v.items), chosen: ids(v.chosen), visited: ids(v.visited),
        seenEndings: num(v.seenEndings), seenItems: num(v.seenItems),
        run: v.run && typeof v.run.locationId === 'number' && trace.length ? { locationId: v.run.locationId, trace } : null,
      }
    }
  } catch { /* 坏档当新档 */ }
  return { ...WM_EMPTY_SAVE, endings: [], items: [], chosen: [], visited: [] }
}

function loadGains(): FadingAudioGains {
  const one = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1)
  try {
    const v = JSON.parse(localStorage.getItem(LS_VOL) || 'null') as Partial<FadingAudioGains> | null
    if (v && typeof v === 'object') return { bgm: one(v.bgm), sfx: one(v.sfx) }
  } catch { /* ignore */ }
  return { ...DEFAULT_GAINS }
}

async function loadWmAudio(): Promise<FadingAudioMap> {
  const r = await fetch('/data/whitememory_audio.json', { cache: 'no-cache' })
  if (!r.ok) return {}
  const j = await r.json()
  return j?.items && typeof j.items === 'object' ? (j.items as FadingAudioMap) : {}
}

export default function WhiteMemory() {
  const { lang } = useLang()
  const [raw, setRaw] = useState<WmData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const game = useMemo(() => (raw ? wmArchive(raw) : null), [raw])
  const site = (key: keyof typeof SITE) => pickLang(lang, SITE[key][0], SITE[key][1], SITE[key][2], SITE[key][3])
  const t = useCallback((key: string, vars?: Record<string, string | number>) => (raw ? wmUi(raw, key, lang, vars) : ''), [raw, lang])
  usePageTitle(raw ? `${raw.title} · ${t('event_contents_whitememory')}` : 'WHITE MEMORY')

  /* ---------- 存档 ---------- */
  const [save, setSave] = useState<WmSave>(loadSave)
  const saveRef = useRef(save)
  const commitSave = useCallback((next: WmSave) => {
    saveRef.current = next
    setSave(next)
    try { localStorage.setItem(LS_SAVE, JSON.stringify(next)) } catch { /* ignore */ }
  }, [])

  /* ---------- 舞台尺寸 ---------- */
  // 数据到货之前根节点还不存在（首屏画的是「读取中」），所以用回调 ref：根节点挂上才开始量
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null)
  const [box, setBox] = useState({ w: 0, h: 0, k: 0 })
  useEffect(() => {
    if (!rootEl) return
    const measure = () => {
      const r = rootEl.getBoundingClientRect()
      if (!r.width || !r.height) return
      setBox({ w: r.width, h: r.height, k: Math.min(r.width / WM_W, r.height / WM_H) })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(rootEl)
    return () => ro.disconnect()
  }, [rootEl])
  const k = box.k
  /** 铺出舞台的底图尺寸（设计像素）：可视区宽高 ÷ 缩放。量出来之前先用竖屏自己的大小 */
  const cover = useMemo(
    () => (k > 0 ? { w: Math.ceil(box.w / k) + 2, h: Math.ceil(box.h / k) + 2 } : { w: WM_W, h: WM_H }),
    [box, k],
  )

  /* ---------- 音频 ---------- */
  const [audioMap, setAudioMap] = useState<FadingAudioMap | null>(null)
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem(LS_MUTE) === '1' } catch { return false } })
  const [gains] = useState<FadingAudioGains>(loadGains)
  const sound = useRef<FadingAudio | null>(null)
  useEffect(() => {
    loadWhiteMemoryData().then(setRaw).catch((e) => setError(String(e)))
    loadWmAudio().then(setAudioMap).catch(() => setAudioMap({}))
  }, [])
  /* 初始静音 / 音量在构造时就带上（实例比 effect 晚到，见 fadingAudio 注释） */
  const mutedRef = useRef(muted)
  const gainsRef = useRef(gains)
  useEffect(() => {
    if (audioMap && !sound.current) sound.current = new FadingAudio(audioMap, { muted: mutedRef.current, gains: gainsRef.current })
  }, [audioMap])
  useEffect(() => {
    mutedRef.current = muted
    sound.current?.setMuted(muted)
    try { localStorage.setItem(LS_MUTE, muted ? '1' : '0') } catch { /* ignore */ }
  }, [muted, audioMap])
  useEffect(() => () => {
    // 切到站内其它页面时小游戏已经卸载，循环层得一起停，不然 BGM 会一直响
    sound.current?.stopBgm()
  }, [])
  const ui = (key: string) => sound.current?.playUi(key)

  /* ---------- 视图 / 浮层 ---------- */
  const [view, setView] = useState<View>('title')
  const [popup, setPopup] = useState<Popup>(null)
  /** 浮层是从哪个界面打开的（从主菜单 / 地图打开时底下那首主菜单曲继续响） */
  const [popupFrom, setPopupFrom] = useState<View>('home')
  const [veil, setVeil] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [peekItem, setPeekItem] = useState<WmItem | null>(null)
  const [peekEnding, setPeekEnding] = useState<WmEndingRow | null>(null)
  const [reward, setReward] = useState<{ pageId: number; isNew: boolean } | null>(null)
  const [toast, setToast] = useState<{ id: number; text: string; dim: boolean; icon: string | null } | null>(null)
  const [flash, setFlash] = useState<{ id: number; text: string } | null>(null)
  const toastId = useRef(0)
  const flashTimer = useRef(0)
  const veilTimer = useRef(0)
  const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const gameRef = useRef<WmGame | null>(null)
  gameRef.current = game
  const rawRef = useRef<WmData | null>(null)
  rawRef.current = raw
  const viewRef = useRef<View>(view)
  viewRef.current = view
  const locRef = useRef<WmLocation | null>(null)
  /** 结局页出完时记下「这次进结算该显示什么」；不能用 state（用户点一下才切到结算页），
   *  也不能在渲染时回写（会把 ended() 写进去的值冲掉） */
  const rewardRef = useRef<typeof reward>(null)

  const showToast = useCallback((text: string, dim: boolean, icon: string | null) => {
    setToast({ id: ++toastId.current, text, dim, icon })
  }, [])
  const showFlash = useCallback((text: string) => {
    setFlash({ id: ++toastId.current, text })
    clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setFlash(null), 2200)
  }, [])

  /* ---------- 推进引擎 ---------- */
  const runner = useRef<ScenarioRunner | null>(null)
  const [tick, setTick] = useState(0)
  const traceRef = useRef<WmRunStep[]>([])
  const lastSheet = useRef<WmSheetData | null>(null)
  const [prev, setPrev] = useState<WmSheetData | null>(null)

  /** 到达某页：记「到过」，发道具 */
  const arrive = useCallback((pid: number) => {
    const g = gameRef.current
    const d = rawRef.current
    if (!g || !d) return
    const s = saveRef.current
    const next: WmSave = { ...s, visited: s.visited.includes(pid) ? s.visited : [...s.visited, pid] }
    const item = wmGrantOf(g, pid)
    if (item) {
      if (s.items.includes(item.id)) {
        showToast(wmUi(d, 'event_text_adventure_loot_item_already_gain', lang), true, null)
        sound.current?.playUi('uis_event_wm_itemalreadyget')
      } else {
        next.items = [...s.items, item.id]
        showToast(wmUi(d, 'event_text_adventure_loot_item_gain', lang, { 0: item.name }), false, `/whitememory_ui/${item.icon}.png`)
        sound.current?.playUi('uis_event_wm_itemget')
      }
    }
    commitSave(next)
  }, [commitSave, lang, showToast])
  /** 结局页正文出完：收录结局 + 纪念品，清掉中断进度 */
  const ended = useCallback((pid: number) => {
    const g = gameRef.current
    if (!g) return
    const page = g.pages[String(pid)]
    if (!page || page.tailKind !== 'ending') return
    const s = saveRef.current
    const isNew = !s.endings.includes(pid)
    const memento = wmMementoOf(g, pid)
    commitSave({
      ...s,
      endings: isNew ? [...s.endings, pid] : s.endings,
      items: memento && !s.items.includes(memento.id) ? [...s.items, memento.id] : s.items,
      run: null,
    })
    rewardRef.current = { pageId: pid, isNew }
    sound.current?.playUi('uis_event_wm_result')
  }, [commitSave])

  useEffect(() => {
    const d = rawRef.current
    if (!d) return
    const r = new ScenarioRunner({
      page: (id) => wmPageView(d, id, lang),
      choicesOf: (pid) => wmChoicesOf(d, pid, lang, saveRef.current),
    }, reduce)
    r.onChange = () => { traceRef.current = r.trace; setTick((n) => n + 1) }
    r.onType = () => sound.current?.playTyping()
    r.onArrive = arrive
    r.onEnding = ended
    runner.current = r
    // 换语言会重建引擎：正在看的那一局按走过的路原样补出来，不会停在半截
    if (viewRef.current === 'explore' && traceRef.current.length) r.resume(traceRef.current)
    else traceRef.current = []
    return () => { r.dispose(); if (runner.current === r) runner.current = null }
  }, [raw, lang, reduce, arrive, ended])

  /* ---------- 换幕 ---------- */
  /** 标题 → 主菜单、结算 → 主菜单：原版是「淡到黑 → 黑场 → 淡入」，其余换幕直接切 */
  const go = useCallback((next: View, fade = false) => {
    clearTimeout(veilTimer.current)
    if (!fade || reduce) { setView(next); setVeil(0); return }
    setVeil(1)
    veilTimer.current = window.setTimeout(() => { setView(next); setVeil(0) }, 520)
  }, [reduce])

  const resetSheets = () => { lastSheet.current = null; setPrev(null) }

  function startExplore(loc: WmLocation | null, resume: boolean) {
    const r = runner.current
    if (!r) return
    locRef.current = loc
    setSelected(null)
    resetSheets()
    setPopup(null)
    setView('explore')
    const run = resume ? saveRef.current.run : null
    if (run) r.resume(run.trace)
    else if (loc) r.start(loc.startPage)
  }

  function backToMap() {
    commitSave({ ...saveRef.current, run: null })
    locRef.current = null
    resetSheets()
    setReward(null)
    setView('map')
  }

  /* ---------- 玩家操作 ---------- */
  const choose = (i: number) => {
    const r = runner.current
    const blk = r?.pending
    const c = blk?.items[i]
    if (!r || !blk || !c) return
    if (c.locked) { showFlash(t('event_text_adventure_can_not_select')); sound.current?.playUi('nv_needselect'); return }
    if (!r.choose(i)) return
    if (!saveRef.current.chosen.includes(c.id)) commitSave({ ...saveRef.current, chosen: [...saveRef.current.chosen, c.id] })
    ui('uis_event_wm_btn')
    if (c.sfx) sound.current?.playSfx(c.sfx)
  }

  /* ---------- 探索页要画的东西 ---------- */
  const r = runner.current
  const pageId = r?.pageId ?? null
  const phase: WmPhase = view === 'explore' && r ? r.phase : 'idle'
  const page = pageId != null ? game?.pages[String(pageId)] ?? null : null
  /** 「➜ 已选文案」回显：日志里最后一组已经选过的选项 */
  const echo = useMemo(() => {
    if (!r) return null
    for (let i = r.blocks.length - 1; i >= 0; i--) {
      const b = r.blocks[i]
      if (b.t === 'choices' && b.chosen != null) return b.items[b.chosen]?.text ?? null
    }
    return null
    // tick：引擎每推进一步都会让这个 memo 重算
  }, [r, tick])
  const cur: WmSheetData | null = useMemo(() => {
    if (!r || !page || !raw) return null
    const blocks = r.blocks.filter((b) => b.page === pageId)
    if (!blocks.length) return null
    return {
      id: page.id, blocks, echo,
      cgSrc: wmCgSrc(raw, page.cg, 'm'),
      raw: wmLines(raw, page.key, lang, page.lines).filter((l) => wmStrip(l) !== ''),
    }
  }, [r, page, pageId, raw, lang, echo, tick])
  /** 新页的第一批 block 到了，旧页才开始淡出（原版：点选项后旧内容整体淡出 ≈250ms） */
  const curId = cur?.id ?? null
  useEffect(() => {
    if (curId == null) return
    const old = lastSheet.current
    if (old && old.id !== curId) {
      setPrev(old)
      const timer = window.setTimeout(() => setPrev(null), 270)
      return () => clearTimeout(timer)
    }
    setPrev(null)
  }, [curId])
  useEffect(() => { if (cur) lastSheet.current = cur }, [cur])
  /** 下一页已经入队但还没落第一个 block（换页的空档）：继续显示上一页 */
  const shown: WmSheetData | null = cur ?? (lastSheet.current && lastSheet.current.id !== pageId ? lastSheet.current : null)
  const leaving: WmSheetData | null = prev && cur && prev.id !== cur.id ? prev : null
  const shownPhase: WmPhase = cur ? phase : 'idle'
  /** 走到没有出口也不是结局的页（「折返回去」）：原版在这里给出「退回」 */
  const deadEnd = phase === 'ending' && !!page && page.tailKind !== 'ending'
  const endingKind = phase === 'ending' && page?.tailKind === 'ending' ? page.endingKind ?? null : null

  /** 点正文：打字中 → 补全本页；无选项页 → 立刻翻页；结局页 → 进结算 */
  function tap() {
    const run = runner.current
    if (!run) return
    if (run.phase === 'typing') { run.skip(); return }
    if (run.phase !== 'ending') return
    if (deadEnd) { backToMap(); return }
    if (rewardRef.current) { setReward(rewardRef.current); setView('reward'); ui('uis_event_wm_btn') }
  }

  function stopExplore() {
    const run = runner.current
    const loc = locRef.current
    if (run && loc) commitSave({ ...saveRef.current, run: { locationId: loc.id, trace: run.trace.map((s) => ({ p: s.p, c: s.c })) } })
    setPopup(null)
    locRef.current = null
    resetSheets()
    setView('home')
    ui('uis_event_wm_btn')
  }

  function quickEnd() {
    const g = game
    const run = runner.current
    if (!g || !run) return
    setPopup(null)
    locRef.current = null
    resetSheets()
    commitSave({ ...saveRef.current, run: null })
    setView('explore')
    run.start(g.quickEndPage)
  }

  function openPopup(p: Exclude<Popup, null>, from: View) {
    setPopupFrom(from)
    setPopup(p)
    // 打开即算看过：主菜单上的 NEW 角标随之熄灭
    if (p === 'inventory') {
      if (save.seenItems !== save.items.length) commitSave({ ...save, seenItems: save.items.length })
      ui('uis_event_wm_inventory')
    } else if (p === 'recall') {
      if (save.seenEndings !== save.endings.length) commitSave({ ...save, seenEndings: save.endings.length })
      ui('uis_whitememory_main_tab')
    }
  }

  function closePopup() {
    setPopup((p) => {
      if (p === 'item') { setPeekItem(null); return 'inventory' }
      if (p === 'ending') { setPeekEnding(null); return 'recall' }
      return null
    })
  }

  function clearSave() {
    if (!window.confirm(site('clear_confirm'))) return
    commitSave({ ...WM_EMPTY_SAVE, endings: [], items: [], chosen: [], visited: [] })
    locRef.current = null
    resetSheets()
    setReward(null)
    setPopup(null)
    setView('home')
  }

  /* ---------- 全屏 ---------- */
  const [isFullscreen, setIsFullscreen] = useState(false)
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  function toggleFullscreen() {
    if (!rootEl) return
    const el = rootEl
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else el.requestFullscreen?.().catch(() => {})
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closePopup() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /* ---------- BGM ---------- */
  const locNo = locRef.current?.no ?? save.run?.locationId ?? 0
  const fromMenu = popupFrom !== 'explore'
  useEffect(() => {
    if (view === 'explore' && endingKind) {
      sound.current?.playBgm(null)
      sound.current?.playAmbient(null)
      sound.current?.playSfx(END_BGM[endingKind] ?? null)
    }
  }, [view, endingKind, audioMap])
  useEffect(() => {
    const onMenu = view === 'title' || view === 'home' || view === 'map'
      || (popup != null && fromMenu && view !== 'explore')
    sound.current?.setShell(MENU_BGM, onMenu)
    if (onMenu) { sound.current?.playBgm(null); sound.current?.playAmbient(null); return }
    if (view === 'explore' && !endingKind) {
      sound.current?.playBgm(LOC_BGM[locNo] ?? null)
      sound.current?.playAmbient(WIND)
    }
  }, [view, popup, fromMenu, locNo, endingKind, audioMap])

  /* ---------- 派生数据 ---------- */
  const items = useMemo(() => game?.items.map((it) => ({ ...it, iconSrc: `/whitememory_ui/${it.icon}.png` })) ?? [], [game])
  const ownedItems = useMemo(() => items.filter((it) => save.items.includes(it.id)), [items, save.items])
  const locs = useMemo(() => raw && game ? game.locations.map((l) => ({
    ...l,
    name: wmText(raw, l.nameKey, lang, l.name),
    descLines: wmLines(raw, l.descKey, lang, l.descLines),
  })) : [], [raw, game, lang])
  const endingRows = useMemo(() => raw && game ? game.endings.map((row) => {
    return { ...row, cgSrc: wmCgSrc(raw, row.cg, 'm'), titleText: wmText(raw, row.titleKey, lang, row.title) }
  }) : [], [raw, game, lang])
  const cards: WmCardInfo[] = useMemo(() => {
    if (!raw || !game) return []
    return game.locations.map((l) => {
      const pr = wmLocationProgress(game, l.id, save.visited)
      return {
        cgSrc: wmCgSrc(raw, l.cg, 'm'), pct: pr.pct, complete: pr.total > 0 && pr.done >= pr.total,
        unlocked: wmLocationUnlocked(l, save),
      }
    })
  }, [raw, game, save])
  const locById = (id: number | null | undefined) => locs.find((l) => l.id === id) ?? null
  const loc = locRef.current ?? locById(save.run?.locationId)
  const resumeLoc = locById(save.run?.locationId)
  const canResume = !!save.run && !!resumeLoc
  const rewardPage = reward ? game?.pages[String(reward.pageId)] ?? null : null
  const rewardRow = reward ? game?.endings.find((e) => e.id === reward.pageId) ?? null : null
  const mementoId = reward ? WM_MEMENTOS[reward.pageId] ?? null : null
  const rewardMemento = mementoId ? items.find((it) => it.id === mementoId) ?? null : null
  const peekItemFull = peekItem ? items.find((it) => it.id === peekItem.id) ?? null : null
  const peekPage = peekEnding && game ? game.pages[String(peekEnding.id)] : null
  /** 收录了但还没在回忆里看过的新结局 */
  const freshEndings = save.endings.slice(save.seenEndings)

  if (error) return <div className="wm-fatal">{site('load_error')}{error}</div>
  if (!raw || !game) return <div className="wm-fatal">{site('loading')}</div>

  const headerTitle = loc
    ? t('event_text_adventure_location', { 0: loc.name })
    : t('event_text_adventure_end_diary')

  const popStage = (() => {
    switch (popup) {
      case 'inventory':
        return (
          <WmInventory items={ownedItems} title={t('event_text_adventure_loot_item_title')}
            info={t('event_text_adventure_loot_item_description')} closeLabel={site('close')}
            onPick={(it) => { setPeekItem(it); setPopup('item') }} onClose={closePopup} />
        )
      case 'item':
        return peekItemFull ? <WmItemPopup item={peekItemFull} closeLabel={site('close')} onClose={closePopup} /> : null
      case 'recall':
        return (
          <WmRecall rows={endingRows} picked={save.endings} title={t('event_text_adventure_recall_page')}
            info={t('event_text_adventure_recall_page_description')} closeLabel={site('close')}
            noEndingText={t('event_text_adventure_ending_not_collected')} freshIds={freshEndings}
            onPick={(row) => { setPeekEnding(row); setPopup('ending'); ui('uis_event_wm_btn') }} onClose={closePopup} />
        )
      case 'ending':
        return peekPage && peekEnding ? (
          <WmRecallPopup no={String(peekEnding.index).padStart(2, '0')} kind={peekEnding.kind}
            title={wmText(raw, peekPage.ending?.titleKey ?? null, lang, peekPage.ending?.title ?? '')}
            cgSrc={wmCgSrc(raw, peekPage.cg, 'l')} lines={wmLines(raw, peekPage.key, lang, peekPage.lines)}
            closeLabel={site('close')} onClose={closePopup} />
        ) : null
      case 'stop':
        return (
          <WmStopPopup title={t('event_text_adventure_stop_game_title')} desc={t('event_text_adventure_stop_game_description')}
            okText={t('event_text_adventure_stop_game')} cancelText={site('cancel')}
            onOk={stopExplore} onCancel={() => setPopup(null)} />
        )
      case 'quickend':
        return (
          <WmQuickEndPopup title={t('whitememory_quick_end_title_localkey')} desc={t('whitememory_quick_end_description_localkey')}
            note={site('quickend_note')} okText={t('whitememory_quick_end_start_localkey')} closeLabel={site('close')}
            onOk={quickEnd} onClose={() => setPopup(null)} />
        )
      default: return null
    }
  })()

  // 调试钩子：只在开发构建里挂（自动化截图脚本靠它读状态）
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    ;(window as unknown as Record<string, unknown>).__wm = {
      view, popup, phase, pageId, reward: rewardRef.current, trace: traceRef.current,
      endings: save.endings, items: save.items, chosen: save.chosen, run: save.run,
    }
  }
  const paperView = view === 'map' || view === 'explore' || view === 'reward'
  // 工具条贴在根节点左下角（原版的「返回 / 主页」也在那儿）；竖屏整块都是舞台时才退到舞台内侧
  const side = (box.w - WM_W * k) / 2
  const toolLeft = side >= 190 ? 8 : Math.max(8, side + 10)

  return (
    <div ref={setRootEl} className={`wm-root${isFullscreen ? ' wm-full' : ''}`} style={{ '--k': k } as CSSProperties}>
      <div className="wm-stage">
        {paperView ? <WmPaper /> : null}
        {view === 'title' ? (
          <WmTitle scale={k} reduce={reduce}
            onGo={() => { ui('uis_whitememory_intro'); go('home', true) }} />
        ) : null}
        {view === 'home' ? (
          <WmHome scale={k} reduce={reduce} canResume={canResume}
            newEndings={save.seenEndings < save.endings.length} newItems={save.seenItems < save.items.length}
            startText={t(canResume ? 'event_text_adventure_button_gameload' : 'event_text_adventure_button_gamestart')}
            noteText={`※ ${t('event_text_adventure_ending_save_infinitemod')}`}
            recallText={t('event_text_adventure_button_memory')} inventoryText={t('event_text_adventure_button_lootitem')}
            onRecall={() => openPopup('recall', 'home')} onInventory={() => openPopup('inventory', 'home')}
            onStart={() => {
              if (canResume && resumeLoc) { ui('uis_event_wm_startexp'); startExplore(resumeLoc, true) }
              else { ui('uis_event_wm_btn'); setSelected(null); go('map') }
            }} />
        ) : null}
        {view === 'map' ? (
          <WmMap locations={locs} cards={cards} selected={selected}
            quickEndOpen={save.endings.length > 0}
            desc={t('event_text_adventure_first_select_description')}
            quickEndText={t('whitememory_quick_end_start_localkey')}
            startText={t('event_text_adventure_button_gamestart')} stopText={t('event_text_adventure_stop_game')}
            onSelect={(i) => {
              const l = locs[i]
              if (!l) return
              if (!cards[i]?.unlocked) {
                const name = l.unlock ? wmText(raw, l.unlock.nameKey ?? null, lang, l.unlock.name) : ''
                showFlash(l.unlock ? t('event_text_adventure_open_condition_ending', { 0: name }) : t('event_text_adventure_open_condition_hidden'))
                sound.current?.playUi('nv_needselect')
                return
              }
              setSelected(i)
              sound.current?.playUi('uis_event_wm_pin')
            }}
            onStart={() => {
              const l = selected != null ? locs[selected] : null
              if (!l) { showFlash(t('event_text_adventure_require_first_select')); sound.current?.playUi('nv_needselect'); return }
              ui('uis_event_wm_startexp')
              startExplore(l, false)
            }}
            onQuickEnd={() => { setPopup('quickend'); ui('uis_event_wm_btn') }}
            onStop={() => { ui('uis_event_wm_btn'); go('home') }} />
        ) : null}
        {view === 'explore' && shown ? (
          <WmExplore title={headerTitle} locationIcon={loc?.icon ?? locs[0]?.icon ?? ''} sheet={shown}
            prev={leaving} phase={shownPhase} deadEnd={deadEnd} endText={t('event_text_adventure_this_is_last_page')}
            inventoryText={t('event_text_adventure_button_lootitem')} stopText={t('event_text_adventure_stop_game')}
            revertText={t('event_text_adventure_button_revert')} toast={toast}
            onTap={tap} onChoice={choose}
            onStop={() => { ui('uis_event_wm_btn'); setPopup('stop') }}
            onRevert={() => { ui('uis_event_wm_btn'); backToMap() }}
            onInventory={() => openPopup('inventory', 'explore')} />
        ) : null}
        {view === 'reward' && rewardRow && rewardPage?.ending ? (
          <WmReward row={rewardRow} title={wmText(raw, rewardPage.ending.titleKey, lang, rewardPage.ending.title)}
            isNew={!!reward?.isNew} memento={rewardMemento} cgSrc={wmCgSrc(raw, rewardPage.cg, 'm')}
            sysText={t(reward?.isNew ? 'event_text_adventure_ending_record_success' : 'event_text_adventure_ending_record_denied')}
            rewardText={t(rewardMemento ? 'event_text_adventure_reward_description' : 'no_reward_in_archive')}
            hint={wmLines(raw, rewardPage.ending.hintKey, lang, rewardPage.ending.hintLines).join('')}
            touchText={t('event_text_adventure_touch_to_end')} emptyText="EMPTY"
            onTap={() => { ui('uis_event_wm_btn'); setReward(null); go('home', true) }} />
        ) : null}
        {flash ? <div key={flash.id} className="wm-flash">{flash.text}</div> : null}
      </div>
      {popup ? <button type="button" className="wm-scrim" aria-label={site('close')} onClick={closePopup} /> : null}
      {popup ? <div className="wm-stage wm-pop-stage">{popStage}</div> : null}
      <div className="wm-veil" style={{ opacity: veil }} />
      <div className="wm-tools" style={{ left: toolLeft, bottom: 10 }}>
        <button type="button" className="wm-tool" onClick={() => setMuted(!muted)}
          title={site(muted ? 'unmute' : 'mute')} aria-label={site(muted ? 'unmute' : 'mute')}>{muted ? '🔇' : '🔊'}</button>
        <button type="button" className="wm-tool" onClick={toggleFullscreen}
          title={site(isFullscreen ? 'exit_fullscreen' : 'fullscreen')}>⛶</button>
        <button type="button" className="wm-tool" onClick={clearSave} title={site('clear_save')} aria-label={site('clear_save')}>🗑</button>
        <Link className="wm-tool" to="/game" title={site('back_games')}>← {site('back_games')}</Link>
      </div>
    </div>
  )
}
