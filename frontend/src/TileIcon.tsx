// タイルのラベルに併記するアイコン(Issue #115。#203 段階 7 で黒単色のラスター方式に統一)。
// - 絵は黒(#000)単色・背景透明の画像で、テーマごとに CSS の filter(--icon-filter /
//   --scan-icon-filter。globals.css)で色を変える(docs/menu-tree.md §6.4)
// - 表示専用。読み上げ・スキャン順・aria-label には含めない(alt=""、aria-hidden)
// - 対象は、メニュー項目の `icon`(種類)で決める。項目の id では決めない(Issue #194)
// - 採用済みの絵があるキーだけ画像を出す。絵がまだ採用されていないキー(reply・more・
//   部位など)は何も出さない(文字だけで読めることが第一。§6.1)。採用した絵は
//   icons/registry.ts に足すだけで出るようになる
// - 段階 7 より前の SVG のパスデータは、描き直しの参照として icons/svgReference.ts に残す

import { Show } from 'solid-js'
import type { TileIconKey } from './lib/iconKeys'
import { ICON_ASSETS } from './icons/registry'

export type { TileIconKey }

export default function TileIcon(props: { icon: TileIconKey }) {
  const asset = () => ICON_ASSETS[props.icon]
  return (
    <Show when={asset()}>
      {(a) => (
        <picture class="tile-icon" aria-hidden="true">
          <source srcset={a().webp} type="image/webp" />
          <img class="tile-icon-img" src={a().png} alt="" aria-hidden="true" />
        </picture>
      )}
    </Show>
  )
}
