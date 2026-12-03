/**
 * 按「CG 场景布局」渲染动态 CG 舞台。
 *
 * 布局由 dev-only 的 CgSceneEditor（/game/cgscene）产出，JSON 放在
 * public/data/cg_scene_layout.json。它描述的是「一个场景 = 若干图片层 + 若干 Spine 模型」，
 * 跟单个 CG 的实时模型不是一回事，所以单独一个组件，不去动 SpinePlayer 的取景逻辑。
 *
 * 与编辑器保持一致的两点（不然会出现「编辑器里对、页面上错位」）：
 *   1. 图片层用绝对定位 + transform-origin（pivot），和编辑器同一套 CSS 语义
 *   2. Spine 模型放在自己的盒子里，盒子尺寸决定模型大小（SpinePlayer 内部 contain）
 *
 * 参考图层（src 是 blob: URL 的外部截图）会被跳过，它只用于对位，不进成品。
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import SpinePlayer, { type SpineController, type SpineStatus } from './SpinePlayer'

export interface SceneLayerLike {
  id: string
  name: string
  kind: 'image' | 'text' | 'rect' | 'spine'
  x: number
  y: number
  w: number
  h: number
  rotate: number
  opacity: number
  z: number
  visible: boolean
  blend: string
  pivotX?: number
  pivotY?: number
  src?: string
  model?: string
}

export interface SceneLayoutLike {
  canvas: { w: number; h: number }
  layers: SceneLayerLike[]
}

/** 布局里被引用的 spine 模型名（用于判断某个 CG 是否属于该场景） */
export function sceneModelNames(layout: SceneLayoutLike | null): Set<string> {
  const out = new Set<string>()
  if (!layout) return out
  for (const l of layout.layers || []) {
    if (l.kind === 'spine' && l.model) out.add(l.model)
  }
  return out
}

/** 对外暴露的接口：截图（按布局坐标合成 PNG）+ 视图控制（整张场景一起缩放平移） */
export interface CgSceneStageHandle {
  saveFrame: (filename: string) => void
  play: () => void
  pause: () => void
  seek: (t: number) => void
  setSpeed: (v: number) => void
  resetView: () => void
  zoomBy: (factor: number) => void
  getScale: () => number
}

/** 缩放上下限：1 是「整张刚好铺满」，再小没意义，6 倍够看细节 */
const MIN_S = 0.6
const MAX_S = 6

const CgSceneStage = forwardRef<
  CgSceneStageHandle,
  {
    layout: SceneLayoutLike
    onScaleChange?: (s: number) => void
    /** 主模型（第一个能取到的 spine 图层）的播放状态，供页面时间轴使用 */
    onStatus?: (s: SpineStatus) => void
  }
>(function CgSceneStage({ layout, onScaleChange, onStatus }, ref) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [k, setK] = useState(1)
  /**
   * 整张场景的视图（缩放 + 平移）。放在这一层而不是各图层上，是因为
   * 「多模型合成的场景」在用户眼里就是一张 CG —— 缩放必须整张一起动，
   * 不然就是「两个分开缩放」。
   */
  const [view, setView] = useState({ s: 1, tx: 0, ty: 0 })
  const viewRef = useRef(view)
  viewRef.current = view

  useEffect(() => {
    onScaleChange?.(view.s)
  }, [view.s, onScaleChange])

  // 页面底部的时间轴读这一个状态：场景里所有模型同步播 idle，主模型即可代表
  useEffect(() => {
    if (!onStatus) return
    const tick = () => {
      const first = Object.values(ctrlRefs.current).find((r) => r.current)
      if (first?.current) onStatus(first.current.getStatus())
    }
    tick()
    const id = window.setInterval(tick, 150)
    return () => window.clearInterval(id)
  }, [onStatus])

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const fit = () => {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) return
      setK(Math.min(r.width / layout.canvas.w, r.height / layout.canvas.h))
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [layout.canvas.w, layout.canvas.h])

  /** 滚轮缩放（以光标为锚点）：用原生监听，React 的 wheel 是 passive 拦不住页面滚动 */
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const cx = e.clientX - r.left - r.width / 2
      const cy = e.clientY - r.top - r.height / 2
      const cur = viewRef.current
      const next = Math.min(MAX_S, Math.max(MIN_S, cur.s * Math.exp(-e.deltaY * 0.0015)))
      const ratio = next / cur.s
      setView({
        s: next,
        // 光标下的那个点保持不动
        tx: cx - (cx - cur.tx) * ratio,
        ty: cy - (cy - cur.ty) * ratio,
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  /** 每个 spine 图层的控制器：抓帧（合成导出）与播放控制都靠它 */
  const ctrlRefs = useRef<Record<string, { current: SpineController | null }>>({})

  const dragRef = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null)
  const [dragging, setDragging] = useState(false)

  const zoomTo = (next: number) => {
    const cur = viewRef.current
    const ns = Math.min(MAX_S, Math.max(MIN_S, next))
    const ratio = ns / cur.s
    setView({ s: ns, tx: cur.tx * ratio, ty: cur.ty * ratio })
  }

  const layers = [...(layout.layers || [])]
    .filter((l) => l.visible && !(l.src || '').startsWith('blob:'))
    .sort((a, b) => a.z - b.z)
  // 给每个 spine 层准备一个稳定的 ref 容器（幂等，重复 render 不会丢）
  for (const l of layers) {
    if (l.kind === 'spine' && l.model && !ctrlRefs.current[l.id]) {
      ctrlRefs.current[l.id] = { current: null }
    }
  }

  /**
   * 合成整张场景并下载。尺寸 = 布局画布（1080²），图片按布局坐标绘制，
   * Spine 层直接取它自己渲染好的 canvas（分辨率等于盒子尺寸，1:1 不放大）。
   */
  useImperativeHandle(ref, () => ({
    saveFrame(filename: string) {
      const c = document.createElement('canvas')
      c.width = layout.canvas.w
      c.height = layout.canvas.h
      const ctx = c.getContext('2d')
      if (!ctx) return
      ctx.fillStyle = '#0b0d14'
      ctx.fillRect(0, 0, c.width, c.height)

      const loadImg = (src: string) =>
        new Promise<HTMLImageElement | null>((ok) => {
          const im = new Image()
          im.onload = () => ok(im)
          im.onerror = () => ok(null)
          im.src = src
        })

      // 模型层直接读 <canvas> 会拿到空图：WebGL 的 drawing buffer 在两次
      // 绘制之间就被清掉了（SpinePlayer 里对这点有注释）。所以必须先让播放器
      // 在它自己那一帧把画面导出成 dataURL，再拿回来当普通图片贴。
      const spineLayers = layers.filter((l) => l.kind === 'spine' && l.model)
      const frames: Record<string, HTMLImageElement> = {}

      const compose = async () => {
        for (const l of layers) {
          const px = l.pivotX ?? 0.5
          const py = l.pivotY ?? 0.5
          const cx = l.x + px * l.w
          const cy = l.y + py * l.h
          ctx.save()
          ctx.globalAlpha = l.opacity
          ctx.translate(cx, cy)
          if (l.rotate) ctx.rotate((l.rotate * Math.PI) / 180)
          ctx.translate(-cx, -cy)
          if (l.kind === 'image' && l.src) {
            const im = await loadImg(l.src)
            if (im) ctx.drawImage(im, l.x, l.y, l.w, l.h)
          } else if (frames[l.id]) {
            ctx.drawImage(frames[l.id], l.x, l.y, l.w, l.h)
          }
          ctx.restore()
        }
        const a = document.createElement('a')
        a.href = c.toDataURL('image/png')
        a.download = filename
        a.click()
      }

      if (!spineLayers.length) {
        void compose()
        return
      }
      let pending = spineLayers.length
      const done = () => {
        pending -= 1
        if (pending === 0) void compose()
      }
      for (const l of spineLayers) {
        const ctrl = ctrlRefs.current[l.id]?.current
        if (!ctrl) {
          done()
          continue
        }
        ctrl.captureFrame((url) => {
          // 回调里不能再 await（pending 会拖到下个微任务），先 dec 再用图
          const im = new Image()
          im.onload = () => {
            frames[l.id] = im
            done()
          }
          im.onerror = () => done()
          im.src = url
        })
      }
    },
    /** 场景里所有模型一起动：播放/暂停/定位都按主模型（第一个）的状态为准 */
    play() {
      for (const l of layers) ctrlRefs.current[l.id]?.current?.play()
    },
    pause() {
      for (const l of layers) ctrlRefs.current[l.id]?.current?.pause()
    },
    seek(t: number) {
      for (const l of layers) ctrlRefs.current[l.id]?.current?.seek(t)
    },
    setSpeed(v: number) {
      for (const l of layers) ctrlRefs.current[l.id]?.current?.setSpeed(v)
    },
    resetView() {
      setView({ s: 1, tx: 0, ty: 0 })
    },
    zoomBy(factor: number) {
      zoomTo(viewRef.current.s * factor)
    },
    getScale() {
      return viewRef.current.s
    },
  }), [layout, layers])

  return (
    <div
      className={`cgscene-fit${dragging ? ' is-dragging' : ''}`}
      ref={boxRef}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        const el = boxRef.current
        // 场景里没有可编辑元素，整张就是一张画：任意处都能拖
        el?.setPointerCapture(e.pointerId)
        dragRef.current = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty }
        setDragging(true)
      }}
      onPointerMove={(e) => {
        const d = dragRef.current
        if (!d) return
        setView((v) => ({ ...v, tx: d.tx + (e.clientX - d.x), ty: d.ty + (e.clientY - d.y) }))
      }}
      onPointerUp={() => {
        dragRef.current = null
        setDragging(false)
      }}
      onPointerCancel={() => {
        dragRef.current = null
        setDragging(false)
      }}
      onDoubleClick={() => setView({ s: 1, tx: 0, ty: 0 })}
    >
      <div
        className="cgscene-stage"
        style={{
          width: layout.canvas.w,
          height: layout.canvas.h,
          transform: `translate(${view.tx}px, ${view.ty}px) scale(${k * view.s})`,
        }}
      >
        {layers.map((l) => {
          const px = l.pivotX ?? 0.5
          const py = l.pivotY ?? 0.5
          const style = {
            left: l.x,
            top: l.y,
            width: l.w,
            height: l.h,
            transformOrigin: `${px * 100}% ${py * 100}%`,
            transform: l.rotate ? `rotate(${l.rotate}deg)` : undefined,
            opacity: l.opacity,
            zIndex: l.z,
            mixBlendMode: (l.blend || 'normal') as React.CSSProperties['mixBlendMode'],
          }
          if (l.kind === 'spine' && l.model) {
            return (
              <div key={l.id} className="cgscene-spine" data-spine={l.id} style={style}>
                <SpinePlayer
                  name={l.model}
                  dir="spine"
                  controls={false}
                  controllerRef={ctrlRefs.current[l.id]}
                />
              </div>
            )
          }
          if (l.kind !== 'image' || !l.src) return null
          return (
            <img
              key={l.id}
              className="cgscene-img"
              src={l.src}
              alt=""
              draggable={false}
              style={{ ...style, objectFit: 'fill' }}
            />
          )
        })}
      </div>
    </div>
  )
})

export default CgSceneStage
