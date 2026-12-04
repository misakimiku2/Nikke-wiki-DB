// 解析 ScenarioCharacterSettingTable.mpk → 剧情「立绘 id → 角色 id」官方映射
//
// 该表是客户端剧情系统加载对话立绘时用的设置表，每行结构（小端）：
//   [str portrait_id] [str name_key(如 Locale_Character:33_name)] [u32 char_id]
//   [str "default"] [u32 0] [str spine/standing/cXXX/NN_HD] [str cXXX_NN_var?] [u8 7]
//
// 三层含义：
//   portrait_id  剧情表（ScenarioDialogTable 等）里引用的立绘资源名（如 quiry_w）
//   name_key     该立绘「说话人」的本体角色号（33 = 基里本体）
//   char_id      该立绘实际对应的角色档案 id（34 = 基里：眼花驯鹿）
//                cid == 本体号 → 本体/纯外观换装；cid != 本体号 → 独立换装/身份角色
//
// 输出 build/scenario_char_map.json：{ "<portrait_id>": {cid, name_key, spine, spineVar} }
//
// 用法：node build/scenario_char_map.mjs
import fs from 'node:fs'

const STATIC = 'E:/test/nikke_extract/staticdata'
const OUT = new URL('./scenario_char_map.json', import.meta.url)

const buf = fs.readFileSync(STATIC + '/ScenarioCharacterSettingTable.mpk')

function readStr(off) {
  const v = buf.readInt32LE(off)
  if (v >= 0) return null
  const len = buf.readUInt32LE(off + 4)
  if (len === 0 || len > 300 || -(v) - 1 !== len) return null
  return { s: buf.slice(off + 8, off + 8 + len).toString('utf8'), next: off + 8 + len }
}

const out = new Map()
for (let i = 1; i + 24 <= buf.length; i++) {
  const p = readStr(i)
  if (!p) continue
  const nk = readStr(p.next)
  if (!nk || !/^Locale_Character:.+_name$/.test(nk.s)) continue
  const idOff = nk.next
  if (idOff + 4 > buf.length) continue
  const cid = buf.readUInt32LE(idOff)
  if (cid === 0 || cid > 10000) continue
  const d = readStr(idOff + 4)
  let spine = null, spineVar = null
  if (d && d.s === 'default') {
    const sp = readStr(d.next + 4)
    if (sp && /^spine\/standing\//.test(sp.s)) {
      spine = sp.s
      const sv = readStr(sp.next)
      if (sv && /_var$/.test(sv.s)) spineVar = sv.s
    }
  }
  out.set(p.s, { cid, name_key: nk.s, spine, spineVar })
}

fs.writeFileSync(OUT, JSON.stringify(Object.fromEntries(out), null, 1))
console.log(`ScenarioCharacterSettingTable: ${out.size} portrait rows -> ${OUT.pathname}`)
