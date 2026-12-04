// 採用済みタイルアイコンの登録表(#203 段階 7。docs/menu-tree.md §6.4)。
// - 絵は黒(#000)単色・背景透明・256x256。Vite の `?inline` で data URL として
//   JS に埋め込む(ファイルを別に取りに行かないので、オフラインでも必ず出て、
//   出遅れてちらつくこともない)。
// - 新しい絵は imagegen で1枚ずつ作り、採用は人が選ぶ(§6.5)。採用した絵だけを
//   ここに足す。**キーがあっても採用済みの絵が無ければ、何も出ない**(文字が主で、
//   絵は補助。§6.1)。段階 7 では、既存の SVG から変換した 9 種だけが採用済み。
// - 形式は WebP(劣化なし)を第一に、WebP を使えない古いブラウザ向けに PNG を対で持つ
//   (TileIcon.tsx が <picture> で出し分ける)。変換は scripts/render-tile-icons.py。

import type { TileIconKey } from '../lib/iconKeys'

import backPng from '../assets/icons/back.png?inline'
import backWebp from '../assets/icons/back.webp?inline'
import discomfortPng from '../assets/icons/discomfort.png?inline'
import discomfortWebp from '../assets/icons/discomfort.webp?inline'
import emergencyPng from '../assets/icons/emergency.png?inline'
import emergencyWebp from '../assets/icons/emergency.webp?inline'
import lettersPng from '../assets/icons/letters.png?inline'
import lettersWebp from '../assets/icons/letters.webp?inline'
import morsePng from '../assets/icons/morse.png?inline'
import morseWebp from '../assets/icons/morse.webp?inline'
import noPng from '../assets/icons/no.png?inline'
import noWebp from '../assets/icons/no.webp?inline'
import repeatPng from '../assets/icons/repeat.png?inline'
import repeatWebp from '../assets/icons/repeat.webp?inline'
import requestsPng from '../assets/icons/requests.png?inline'
import requestsWebp from '../assets/icons/requests.webp?inline'
import yesPng from '../assets/icons/yes.png?inline'
import yesWebp from '../assets/icons/yes.webp?inline'

export interface IconAsset {
  webp: string
  png: string
}

/** 採用済みの絵だけを持つ。キーが無い = まだ絵が採用されていない(何も出さない) */
export const ICON_ASSETS: Partial<Record<TileIconKey, IconAsset>> = {
  emergency: { webp: emergencyWebp, png: emergencyPng },
  repeat: { webp: repeatWebp, png: repeatPng },
  yes: { webp: yesWebp, png: yesPng },
  no: { webp: noWebp, png: noPng },
  discomfort: { webp: discomfortWebp, png: discomfortPng },
  requests: { webp: requestsWebp, png: requestsPng },
  letters: { webp: lettersWebp, png: lettersPng },
  morse: { webp: morseWebp, png: morsePng },
  back: { webp: backWebp, png: backPng },
}
