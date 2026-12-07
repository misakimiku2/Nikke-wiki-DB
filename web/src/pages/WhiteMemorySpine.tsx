/**
 * WHITE MEMORY 标题页 / 主菜单的 Spine 人物
 *
 * 两个界面的布局、骨架原点与缩放都取自原版 prefab（bundle 15817 adventure_intro /
 * 15820 adventure_main，设计分辨率 1080×1920）：
 *   标题页 EventTitle_WhiteMemory_01：走廊里 walking 的白雪公主，origin (551.1, 2018.2)，unit 1.0
 *   主菜单 EventTitle_WhiteMemory_02：坐着听随身听，origin (540, 1933)，unit 1.3
 * 映射方式与 FadingIntro 同一套（见 web/src/pages/fadingIntro.tsx）。
 *
 * 画布的后备缓冲按「真实屏幕像素」来开：舞台在桌面上只有 570px 宽，再按 1080×1920
 * 开一张 4K 纹理纯属浪费，也有显卡上限的顾虑。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AnimationState, AnimationStateData, AtlasAttachmentLoader, GLTexture,
  ManagedWebGLRenderingContext, SceneRenderer, Skeleton, SkeletonBinary, TextureAtlas,
} from '@esotericsoftware/spine-webgl'

/** 设计坐标系（原版竖屏画布） */
const DW = 1080
const DH = 1920

/** 图集页是 pma:true，浏览器解码后仍是预乘数据；关掉运行时的再次预乘，
 *  否则半透明层被乘两次 alpha，部件边缘会出现灰白细线（与 FadingIntro 同一处理）。 */
GLTexture.DISABLE_UNPACK_PREMULTIPLIED_ALPHA_WEBGL = true

/** 后备缓冲的高度上限：1080×1920 按 2 倍屏全画要 4551，压到 2880 以内 */
const MAX_BACKBUFFER_H = 2880

type Props = {
  /** 模型目录，如 /whitememory/spine/EventTitle_WhiteMemory_01 */
  dir: string
  name: string
  /** 骨架原点在设计坐标系里的位置 = SkeletonGraphic 节点 pivot 的世界坐标 */
  origin: [number, number]
  /** 一个骨架单位等于多少设计像素（prefab 累计缩放） */
  unit: number
  /** 舞台当前缩放 */
  scale: number
  animation?: string
  reduce?: boolean
  /** 加载失败时顶上的人物替身 */
  fallback?: ReactNode
}

export default function WhiteMemorySpine({ dir, name, origin, unit, scale, animation = 'idle', reduce, fallback }: Props) {
  const cv = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  // 首屏 ResizeObserver 会连着触发几次，缩放变化不到 2% 就不重建 WebGL 上下文
  const px = Math.max(0.2, Math.round(scale * 50) / 50)

  useEffect(() => {
    const canvas = cv.current
    if (!canvas || failed) return
    let alive = true
    let scene: SceneRenderer | null = null
    let gl: WebGLRenderingContext | null = null
    let raf = 0

    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const bh = Math.min(MAX_BACKBUFFER_H, Math.round(DH * px * dpr))
    canvas.width = Math.round((bh * DW) / DH)
    canvas.height = bh

    ;(async () => {
      const [atlasText, skelBuf, pageImg] = await Promise.all([
        fetch(`${dir}/${name}.atlas`).then((r) => { if (!r.ok) throw new Error(`atlas ${r.status}`); return r.text() }),
        fetch(`${dir}/${name}.skel`).then((r) => { if (!r.ok) throw new Error(`skel ${r.status}`); return r.arrayBuffer() }),
        new Promise<HTMLImageElement>((res, rej) => {
          const i = new Image()
          i.onload = () => res(i)
          i.onerror = () => rej(new Error('atlas page image'))
          i.src = `${dir}/${name}.spine.webp`
        }),
      ])
      if (!alive) return

      const ctx = new ManagedWebGLRenderingContext(canvas)
      scene = new SceneRenderer(canvas, ctx)
      gl = ctx.gl
      const atlas = new TextureAtlas(atlasText)
      const premultiplied = atlas.pages.length > 0 && atlas.pages.every((p) => p.pma)
      const tex = new GLTexture(ctx, pageImg)
      atlas.pages[0].setTexture(tex)
      tex.setFilters(gl.LINEAR, gl.LINEAR)

      const data = new SkeletonBinary(new AtlasAttachmentLoader(atlas))
        .readSkeletonData(new Uint8Array(skelBuf))
      const skeleton = new Skeleton(data)
      if (data.defaultSkin) skeleton.setSkin(data.defaultSkin)
      skeleton.setSlotsToSetupPose()

      const state = new AnimationState(new AnimationStateData(data))
      const anim = data.animations.some((a) => a.name === animation) ? animation : data.animations[0]?.name
      if (anim) state.setAnimation(0, anim, true)

      /* 相机把「骨架单位」换算成设计像素：可见世界宽 = 画布宽 / 单位缩放，
         相机中心取设计画布中心所对应的骨架坐标（纵向取反）。 */
      const cam = scene.camera
      cam.viewportWidth = DW / unit
      cam.viewportHeight = DH / unit
      cam.position.x = (DW / 2 - origin[0]) / unit
      cam.position.y = (origin[1] - DH / 2) / unit

      const draw = () => {
        if (!scene || !gl) return
        gl.disable(gl.SCISSOR_TEST)
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
        scene.begin()
        scene.drawSkeleton(skeleton, premultiplied)
        scene.end()
      }

      let last = performance.now()
      const loop = (now: number) => {
        if (!alive) return
        state.update((now - last) / 1000)
        last = now
        state.apply(skeleton)
        skeleton.updateWorldTransform()
        draw()
        raf = requestAnimationFrame(loop)
      }
      if (reduce) {
        state.apply(skeleton)
        skeleton.updateWorldTransform()
        draw()
      } else {
        raf = requestAnimationFrame(loop)
      }
    })().catch(() => { if (alive) setFailed(true) })

    return () => {
      alive = false
      cancelAnimationFrame(raf)
      // 两个界面会反复进出，WebGL 上下文有数量上限，必须显式释放（与 FadingIntro 一致）
      try { scene?.dispose() } catch { /* ignore */ }
      scene = null
    }
  }, [dir, name, px, unit, origin[0], origin[1], animation, reduce, failed])

  if (failed) return <>{fallback}</>
  return (
    <canvas ref={cv} className="wm-spine" aria-hidden="true"
      style={{ position: 'absolute', left: 0, top: 0, width: DW, height: DH }} />
  )
}
