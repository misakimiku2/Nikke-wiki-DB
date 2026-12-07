/**
 * WHITE MEMORY 探索页的剧情推进引擎（与 React 解耦的纯逻辑）。
 *
 * 原版探索页是一卷自上而下滚动的「日志」：每一页先出素描 CG，再逐行逐字出正文；
 * 正文出完要么直接接下一页，要么停在一个选项组上等玩家点。点了之后整组选项收成
 * 一行青色的「➜ 已选文案」，下一页内容接在它下面。这里把这卷日志抽象成 block 序列，
 * 用一条 rAF 时间线驱动（与 FADING 同样的理由：嵌入式/后台窗口里定时器会被节流，
 * 按已耗时间推算进度才不会卡住）。
 *
 * 引擎只认识「页面视图 / 选项视图」这两个最小接口，具体字段怎么从导出 JSON 映射
 * 过来是 whitememoryData.ts 的事（见 WmScenarioSource）。
 */

export type WmPageView = {
  id: number
  /** 正文行；空串表示段落间的空行（只停顿，下一行上方留一行空白） */
  lines: string[]
  /** 素描 CG 名（EventScene_WhiteMemory_*），没有则不出图 */
  cg: string | null
  /** 结局页：正文出完进结算，不再往后翻 */
  ending: boolean
  /** 无选项时的下一页；结局页或死路为 null */
  next: number | null
}

export type WmChoiceView = {
  id: number
  text: string
  /** 被条件锁住：变暗 + 红字提示，点了只弹提示不推进 */
  locked: boolean
  lockText: string | null
  sfx: string | null
  dest: number | null
  /** 条件没满足且原表要求隐藏：整条只显示「?」 */
  hidden?: boolean
  /** 以前的周目里选过这一条（选项上盖 CHECKED 章） */
  chosenBefore?: boolean
}

export type WmScenarioSource = {
  page: (id: number) => WmPageView | null
  choicesOf: (pageId: number) => WmChoiceView[]
}

export type WmCgBlock = { t: 'cg'; id: number; page: number; cg: string }
export type WmLineBlock = { t: 'line'; id: number; page: number; text: string; shown: number; gap: boolean }
export type WmChoicesBlock = { t: 'choices'; id: number; page: number; items: WmChoiceView[]; chosen: number | null }
export type LogBlock = WmCgBlock | WmLineBlock | WmChoicesBlock

/** 一局探索的完整历史（存档用）：按顺序记录到过哪些页、在哪一页选了第几项 */
export type WmRunStep = { p: number; c: number | null }

/** 节奏（毫秒）。按用户录屏以 20fps 逐帧量出来的，依据见 docs/whitememory.md：
 *  正文约 34ms 一个字，换行几乎不停顿（空行只多等一个字的时间），正文打完到选项
 *  浮出很快，没有选项的页面则要停一秒左右才翻页。 */
export const WM_TIMING = {
  /** 每个字符的停留 */
  type: 34,
  /** 一行打完后到下一行开始 */
  lineGap: 40,
  /** 空行（段落间）比普通换行多停的量 */
  blankGap: 45,
  /** CG 与正文同时随页面淡入，不单独停留 */
  cgHold: 0,
  /** 无选项的页面正文出完后，到下一页开始 */
  pageGap: 900,
  /** 点了选项之后，旧页收起、新页落下的间隔 */
  choiceHold: 180,
}

type Step =
  | { kind: 'show'; block: WmCgBlock; hold: number }
  | { kind: 'type'; block: WmLineBlock; gap: number; entered: boolean }
  | { kind: 'wait'; ms: number }
  | { kind: 'choices'; block: WmChoicesBlock }
  | { kind: 'pageEnd' }

export type WmPhase = 'idle' | 'typing' | 'choices' | 'ending'

export class ScenarioRunner {
  blocks: LogBlock[] = []
  /** 当前页（最后一个入队的页） */
  pageId: number | null = null
  phase: WmPhase = 'idle'
  /** 本局走过的路（存档用） */
  trace: WmRunStep[] = []
  /** 当前等待玩家点的选项组（phase === 'choices' 时非空） */
  pending: WmChoicesBlock | null = null
  /** 实时推进中到达某一页（记「访问过」、道具授予提示）；resume 补日志时不触发 */
  onArrive: ((pageId: number) => void) | null = null
  /** 每揭示一个字符（打字音；调用方自行限频） */
  onType: (() => void) | null = null
  /** 日志有任何变化（React 用它触发重渲染） */
  onChange: (() => void) | null = null
  /** 结局页正文出完 */
  onEnding: ((pageId: number) => void) | null = null

  private steps: Step[] = []
  private stepAt = 0
  private stepStart = 0
  private raf = 0
  private running = false
  private seq = 0

  /** 不逐字（prefers-reduced-motion）：整行直接出 */
  private instant: boolean

  private src: WmScenarioSource

  constructor(src: WmScenarioSource, instant = false) {
    this.src = src
    this.instant = instant
  }

  /** 从某页开始新的一局 */
  start(pageId: number, now = performance.now()) {
    this.reset()
    this.queuePage(pageId)
    this.run(now)
  }

  /** 「继续探索」：按存档里的历史把整卷日志补出来（不重打），停在最后一次
   *  未完成的选择上。历史最后一项 c === null 有三种情况：该页有选项 → 停在选项上；
   *  是结局页 → 直接进结算；否则 → 从它的下一页接着正常打字。 */
  resume(history: WmRunStep[], now = performance.now()) {
    this.reset()
    for (let i = 0; i < history.length; i++) {
      const step = history[i]
      const page = this.src.page(step.p)
      if (!page) break
      const last = i === history.length - 1
      const choices = this.src.choicesOf(step.p)
      const mark = this.blocks.length
      this.appendPageDone(step.p)
      if (step.c != null) {
        const item = choices[step.c]
        if (!item) break
        this.push(this.makeChoices(choices)).chosen = step.c
        // trace 里那一项的 c 也要同步（实时路径是在 choose() 里写的）
        this.trace[this.trace.length - 1].c = step.c
        // 中断发生在「点了选项、下一页还没入队」的时候：直接从目标页开头接着打
        if (last) this.startPage(item.dest, now)
        continue
      }
      if (!last) {
        // 中间没有选项的页是靠 next 自动翻过去的；有选项却没选 = 存档不自洽
        if (choices.length || page.ending) break
        continue
      }
      if (choices.length) {
        this.pending = this.push(this.makeChoices(choices))
        this.phase = 'choices'
      } else if (page.ending) {
        this.phase = 'ending'
      } else {
        // 这一页打到一半被中断：整页重打（先把刚补的已完成态撤掉）
        this.blocks.length = mark
        this.trace.pop()
        this.queuePage(step.p)
        this.run(now)
      }
      break
    }
    this.emit()
  }

  /** 点选项。锁定项不推进（返回 false，由界面弹提示）。 */
  choose(index: number, now = performance.now()): boolean {
    const blk = this.pending
    if (!blk || this.phase !== 'choices' || !blk.items[index]) return false
    if (blk.items[index].locked) return false
    blk.chosen = index
    this.pending = null
    const last = this.trace[this.trace.length - 1]
    if (last) last.c = index
    const dest = blk.items[index].dest
    if (dest == null || !this.src.page(dest)) { this.emit(); this.toEnding(); return true }
    // 队列里只剩上一页的 pageEnd：丢掉它，「回显」停留一会儿再接下一页
    this.steps = [{ kind: 'wait', ms: WM_TIMING.choiceHold }]
    this.stepAt = 0
    this.queuePage(dest)
    this.run(now)
    return true
  }

  /** 点击正文：把当前页剩下的内容一次补全。没有选项的页面会直接翻到下一页的开头，
   *  下一页照常逐字打（相当于「快进到下一页」）。 */
  skip(now = performance.now()) {
    if (this.phase !== 'typing' || !this.running) return
    let guard = 0
    while (this.stepAt < this.steps.length && guard++ < 400) {
      const s = this.steps[this.stepAt]
      if (s.kind === 'show') { this.push(s.block); this.stepAt++; continue }
      if (s.kind === 'type') {
        // 已经在打的那一行已经 push 过了，补全时只能改 shown，不能再 push（会多出一行）
        if (!s.entered) { s.entered = true; this.push(s.block) }
        s.block.shown = s.block.text.length
        this.stepAt++
        continue
      }
      if (s.kind === 'wait') { this.stepAt++; continue }
      if (s.kind === 'choices') {
        this.push(s.block)
        this.pending = s.block
        this.stepAt++
        this.phase = 'choices'
        this.dispose()
        break
      }
      // 翻到下一页就停手：只补全「当前页」，下一页照常逐字打
      if (!this.turnPage(now, 0)) return
      break
    }
    // 时间线本来就在跑（rAF 已排着），只需把计时起点挪到现在，下一帧从新步骤开始
    this.stepStart = now
    this.emit()
  }

  dispose() {
    this.running = false
    cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  private reset() {
    this.dispose()
    this.blocks = []
    this.trace = []
    this.steps = []
    this.stepAt = 0
    this.pending = null
    this.pageId = null
    this.phase = 'idle'
  }

  private emit() { this.onChange?.() }

  private push<T extends LogBlock>(b: T): T { this.blocks.push(b); return b }

/** 选项组只创建、不入列：要等时间线走到那一步（或 resume 显式补）才 push */
  private makeChoices(items: WmChoiceView[]): WmChoicesBlock {
    return { t: 'choices', id: ++this.seq, page: this.pageId as number, items, chosen: null }
  }

  private cgBlock(pageId: number, cg: string): WmCgBlock {
    return { t: 'cg', id: ++this.seq, page: pageId, cg }
  }

  /** 把一页的步骤追加到队列末尾（等时间线去走） */
  private queuePage(pageId: number) {
    const page = this.src.page(pageId)
    if (!page) { this.toEnding(); return }
    this.pageId = pageId
    this.trace.push({ p: pageId, c: null })
    this.onArrive?.(pageId)
    if (page.cg) this.steps.push({ kind: 'show', hold: WM_TIMING.cgHold, block: this.cgBlock(pageId, page.cg) })
    let gap = false
    for (const text of page.lines) {
      if (text === '') {
        this.steps.push({ kind: 'wait', ms: WM_TIMING.blankGap })
        gap = true
        continue
      }
      this.steps.push({
        kind: 'type', gap: WM_TIMING.lineGap, entered: false,
        block: { t: 'line', id: ++this.seq, page: pageId, text, shown: 0, gap },
      })
      gap = false
    }
    const choices = this.src.choicesOf(pageId)
    if (choices.length) this.steps.push({ kind: 'choices', block: this.makeChoices(choices) })
    this.steps.push({ kind: 'pageEnd' })
  }

  /** resume 用：把一页直接落成已完成态（CG + 整行正文；选项由调用方处理） */
  private appendPageDone(pageId: number) {
    const page = this.src.page(pageId)
    if (!page) return
    this.pageId = pageId
    this.trace.push({ p: pageId, c: null })
    if (page.cg) this.push(this.cgBlock(pageId, page.cg))
    let gap = false
    for (const text of page.lines) {
      if (text === '') { gap = true; continue }
      this.push({ t: 'line', id: ++this.seq, page: pageId, text, shown: text.length, gap })
      gap = false
    }
  }

  /** 从某页开头接着打字（目标页不存在时按结局收尾） */
  private startPage(pageId: number | null, now: number) {
    if (pageId == null || !this.src.page(pageId)) { this.toEnding(); return }
    this.queuePage(pageId)
    this.run(now)
  }

  private run(now: number) {
    this.dispose()
    if (this.stepAt >= this.steps.length) { this.toEnding(); return }
    this.running = true
    this.phase = 'typing'
    this.stepStart = now
    this.raf = requestAnimationFrame(this.tick)
  }

  private toEnding() {
    this.phase = 'ending'
    this.dispose()
    const page = this.pageId
    if (page != null) this.onEnding?.(page)
    this.emit()
  }

  /** 走到某一页的 pageEnd：结局 / 死路就停，否则隔 gap 毫秒接下一页 */
  private turnPage(now: number, gap: number): boolean {
    const page = this.pageId != null ? this.src.page(this.pageId) : null
    if (!page || page.ending || page.next == null || !this.src.page(page.next)) {
      this.toEnding()
      return false
    }
    if (gap > 0) this.steps.push({ kind: 'wait', ms: gap })
    this.stepAt++
    this.queuePage(page.next)
    this.stepStart = now
    return true
  }

  private tick = (now: number) => {
    this.raf = 0
    if (!this.running) return
    let guard = 0
    while (this.running && this.stepAt < this.steps.length && guard++ < 60) {
      const s = this.steps[this.stepAt]
      const t = now - this.stepStart
      if (t < 0) break
      if (s.kind === 'show') {
        this.push(s.block)
        this.emit()
        this.stepAt++
        this.stepStart = now + s.hold
        continue
      }
      if (s.kind === 'type') {
        if (!s.entered) { s.entered = true; this.push(s.block) }
        const len = s.block.text.length
        const n = this.instant ? len : Math.min(len, Math.floor(t / WM_TIMING.type))
        if (n !== s.block.shown) {
          s.block.shown = n
          this.onType?.()
          this.emit()
        }
        if (n >= len) {
          this.stepAt++
          this.stepStart = now + s.gap
          continue
        }
        break
      }
      if (s.kind === 'wait') {
        if (t >= s.ms) { this.stepAt++; this.stepStart = now; continue }
        break
      }
      if (s.kind === 'choices') {
        this.push(s.block)
        this.pending = s.block
        this.stepAt++
        this.phase = 'choices'
        this.dispose()
        this.emit()
        return
      }
      if (!this.turnPage(now, WM_TIMING.pageGap)) return
    }
    if (!this.running || this.stepAt >= this.steps.length) { this.dispose(); return }
    this.raf = requestAnimationFrame(this.tick)
  }
}
