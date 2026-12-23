// 介助者メニューのフレーズ編集(Issue #8)。段 5(Issue #239)で、両アプリ共通の編集画面に置き換えて消す。
// 段 2 から、読み書きの先は設定ではなくパネル定義(形式 masumel/1。lib/panelTree.ts)である。
// 編集できるのは、パネル定義の画面のうち、ホームとホームの「その他」を除く画面の「定型文」(phrase)だけ。
// 緊急・戻る・はい・いいえ(固定マス)、続けて/やめて/変えて(変えられない定型文)、下の画面へ進むパネル・
// 文字盤の入口・痛みの強さは、ここからは触れない(位置もそのまま。固定マスは menus.ts が構造で差し込む)。
//
// 保存したパネル定義が、いつも検査(仕様 10 章)を通るようにするため:
// - 表示ラベルや伝える文が空の行など、表示に使えない行(phraseProblem)は、パネル定義には保存しない。
//   編集している間だけ一覧に残す(下書き。読み込み直すと消える)
// - 1 画面 8 マス(固定マスとアプリが差し込む項目を含む)を超える追加はできない

import { For, Index, Show, batch, createMemo, createSignal } from 'solid-js'
import { PHRASE_LABEL_MAX, PHRASE_TEXT_MAX, SCREEN_ITEM_LIMIT, phraseProblem } from './lib/phrases'
import {
  HOME_OTHER_SCREEN,
  PAIN_SCREENS,
  editablePhrases,
  findScreen,
  newPhraseId,
  panelCapacity,
  standardTree,
  withEditablePhrases,
} from './lib/panelTree'
import type { MasumelDoc, PhrasePanel } from './lib/masumel'
import { t, type Locale } from './lib/i18n'

/** 編集先の一覧の 1 項目。名前は、その画面へ進むパネルのラベル(ホームからの階層を字下げで示す。Issue #145) */
export interface PhraseTargetNode {
  name: string
  screen: string
  /** 選べるか(ホームの「その他」のように、定型文を置かない画面は見出しだけ) */
  selectable: boolean
  /** ホームからの道順(例「返事 › その他」)。読み上げ名と、初期値に戻すの確認で使う */
  path: string
  children: PhraseTargetNode[]
}

/** 定型文を置かない画面(編集先として選べない)。ホームと、ホームの「その他」 */
function isSelectable(screen: string): boolean {
  return screen !== 'home' && screen !== HOME_OTHER_SCREEN
}

/** パネル定義の木から、編集先の一覧を作る(ホームから screen パネルをたどる) */
export function phraseTargetTree(tree: MasumelDoc): PhraseTargetNode[] {
  const seen = new Set<string>(['home'])
  const walk = (screenId: string, prefix: string[]): PhraseTargetNode[] =>
    (findScreen(tree, screenId)?.panels ?? []).flatMap((panel) => {
      if (panel.type !== 'screen' || seen.has(panel.to)) return []
      seen.add(panel.to)
      const names = [...prefix, panel.label]
      return [
        {
          name: panel.label,
          screen: panel.to,
          selectable: isSelectable(panel.to),
          path: names.join(' › '),
          children: walk(panel.to, names),
        },
      ]
    })
  return walk('home', [])
}

/** 編集先として選べる画面を、一覧の上から順に並べる */
export function phraseTargets(tree: MasumelDoc): PhraseTargetNode[] {
  const out: PhraseTargetNode[] = []
  const visit = (nodes: PhraseTargetNode[]) => {
    for (const node of nodes) {
      if (node.selectable) out.push(node)
      visit(node.children)
    }
  }
  visit(phraseTargetTree(tree))
  return out
}

function PhraseTargetList(props: {
  nodes: PhraseTargetNode[]
  selected: string
  onSelect: (screen: string) => void
}) {
  return (
    <ul>
      <For each={props.nodes}>
        {(node) => (
          <li>
            <Show
              when={node.selectable}
              fallback={<span class="phrase-target-parent">{node.name}</span>}
            >
              <label class="phrase-target-option">
                <input
                  type="radio"
                  name="phrase-target"
                  value={node.screen}
                  aria-label={node.path}
                  checked={props.selected === node.screen}
                  onChange={() => props.onSelect(node.screen)}
                />
                <span>{node.name}</span>
              </label>
            </Show>
            <Show when={node.children.length > 0}>
              <PhraseTargetList
                nodes={node.children}
                selected={props.selected}
                onSelect={props.onSelect}
              />
            </Show>
          </li>
        )}
      </For>
    </ul>
  )
}

function samePhrases(a: readonly PhrasePanel[], b: readonly PhrasePanel[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

interface PhraseEditorProps {
  /** 表示言語のパネル定義 */
  tree: MasumelDoc
  /** tree の言語 */
  locale: Locale
  /** 書き換えたパネル定義を保存して反映する。保存できなければ false */
  replaceTree: (doc: MasumelDoc) => boolean
}

export default function PhraseEditor(props: PhraseEditorProps) {
  const targets = createMemo(() => phraseTargetTree(props.tree))
  const firstTarget = () => {
    const list = phraseTargets(props.tree)
    return (list.find((n) => n.screen === 'discomfort') ?? list[0])?.screen ?? 'discomfort'
  }
  const [chosen, setChosen] = createSignal<string>(firstTarget())
  // 選んでいた画面が、取り込みなどでパネル定義から無くなったら、最初の編集先に戻す
  const screen = () =>
    phraseTargets(props.tree).some((n) => n.screen === chosen()) ? chosen() : firstTarget()
  const draftKey = () => `${props.locale}:${screen()}`
  /**
   * 編集中の下書き(言語と画面ごと)。表示に使えない行も含めて、このタブを開いている間だけ持つ
   * (タブを離れる・読み込み直すと消える)。下書きのうち保存できる行が、パネル定義の今の定型文と
   * 食い違ったら(初期値に戻したなど)、下書きは捨ててパネル定義から読み直す
   */
  const [drafts, setDrafts] = createSignal<ReadonlyMap<string, PhrasePanel[]>>(new Map())

  /** 標準ツリーと同じ画面・同じ id・同じ言葉の定型文か(英語の「背中」= Back のように、
   *  予約の名前と同じ綴りの標準の言葉を、保存から落とさないため。固定マスとは構造で見分ける) */
  const isStandardPhrase = (p: PhrasePanel) =>
    editablePhrases(standardTree(props.locale), screen()).some(
      (s) => s.id === p.id && s.label === p.label && s.text === p.text,
    )
  /** パネル定義に保存できる行か(表示に使える行) */
  const saveable = (p: PhrasePanel) =>
    phraseProblem(p, props.locale) === null || isStandardPhrase(p)

  const saved = () => editablePhrases(props.tree, screen())
  /** 一覧に出す行。下書きがパネル定義と食い違っていなければ下書き、そうでなければパネル定義の定型文 */
  const editable = (): PhrasePanel[] => {
    const draft = drafts().get(draftKey())
    if (draft && samePhrases(draft.filter(saveable), saved())) return draft
    return saved()
  }

  const save = (next: PhrasePanel[]) => {
    const tree = withEditablePhrases(props.tree, screen(), next.filter(saveable))
    const key = draftKey()
    batch(() => {
      setDrafts((current) => new Map(current).set(key, next))
      props.replaceTree(tree)
    })
  }

  // 定型文でないパネル(下の画面へ進むパネルなど)と、変えられない定型文の数
  const otherPanels = () => (findScreen(props.tree, screen())?.panels.length ?? 0) - saved().length
  const isFull = () => otherPanels() + editable().length >= panelCapacity(screen())

  const update = (index: number, patch: Partial<Pick<PhrasePanel, 'label' | 'text'>>) =>
    save(
      editable().map((p, i) => {
        if (i !== index) return p
        const next: PhrasePanel = { ...p, ...patch }
        // アイコンの付いた言葉は、ラベルを書き換えるとアイコンが外れる(#203 §6.1)。
        // 伝える文だけの変更では外れない
        if (patch.label !== undefined && patch.label !== p.label && p.icon) delete next.icon
        return next
      }),
    )

  const remove = (index: number) => save(editable().filter((_, i) => i !== index))

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta
    const items = [...editable()]
    if (target < 0 || target >= items.length) return
    ;[items[index], items[target]] = [items[target], items[index]]
    save(items)
  }

  const add = () => {
    if (isFull()) return
    const items = editable()
    const phrase: PhrasePanel = {
      type: 'phrase',
      id: newPhraseId(props.tree, screen(), items),
      label: '',
      text: '',
      // 痛い場所の画面で足した言葉も、選んだあとに痛みの強さを選ぶ(今までの痛い場所の言葉と同じ)
      ...(PAIN_SCREENS.includes(screen()) ? { ask: 'painIntensity' } : {}),
    }
    save([...items, phrase])
  }

  return (
    <section class="phrase-editor" aria-label={t('フレーズ編集')}>
      <p class="phrase-note">
        {t(
          '緊急・戻る・はい・いいえ・続けて/やめて/変えて の位置と内容は変えられません。ここで編集できるのは下のフレーズだけです。',
        )}
      </p>

      <div class="phrase-target">
        <span id="phrase-target-label">{t('編集する画面')}</span>
        <div role="radiogroup" aria-labelledby="phrase-target-label">
          <PhraseTargetList nodes={targets()} selected={screen()} onSelect={setChosen} />
        </div>
      </div>

      <Show when={PAIN_SCREENS.includes(screen())}>
        <p class="phrase-note">
          {t(
            '痛い場所を選ぶと、続けて強さを選びます。強さは「場所だけ・少し・かなり・とても」の4つです。伝える文に 「痛いです」を含めると「胸がとても痛いです。」のように強さが入ります。含まない文は、句点で終わるなら句点の前に「…変です、とても。」のように、句点がなければ末尾に、とてもと付きます。',
          )}
        </p>
      </Show>

      <ul class="phrase-list">
        <Index each={editable()}>
          {(phrase, index) => (
            <li class="phrase-row">
              <label>
                <span>{t('表示ラベル')}</span>
                <span class="caregiver-hint">{t('短く書いてください。')}</span>
                <input
                  type="text"
                  maxLength={PHRASE_LABEL_MAX}
                  value={phrase().label}
                  onInput={(event) => update(index, { label: event.currentTarget.value })}
                />
              </label>
              <label>
                <span>{t('伝える文')}</span>
                <input
                  type="text"
                  maxLength={PHRASE_TEXT_MAX}
                  value={phrase().text}
                  onInput={(event) => update(index, { text: event.currentTarget.value })}
                />
              </label>
              <Show
                when={
                  phrase().ask === 'painIntensity' &&
                  phrase().text.trim() !== '' &&
                  !phrase().text.includes('痛いです') &&
                  !phrase().text.includes('hurts')
                }
              >
                <p class="phrase-note" role="note">
                  {t(
                    'この文には「痛いです」が無いので、強さは「、とても」の形で付きます。句点で終わる文は句点の前に、句点がない文は末尾に付きます。',
                  )}
                </p>
              </Show>
              {/* アイコンの付いた言葉には、その旨を常に出す(#203 §6.1)。
                  ラベルを書き換えると update() がアイコンを外す */}
              <Show when={phrase().icon}>
                <p class="phrase-note" role="note">
                  {t('絵が付いています。ラベルを変えると外れます。')}
                </p>
              </Show>
              {/* 赤い言葉(パネル定義の urgent: true)は、項目の横に常に出す(menu-tree.md §4.4)。
                  ラベルや文を変えても urgent は残るので、赤い言葉は書き換えても赤いまま */}
              <Show when={phrase().urgent}>
                <p class="phrase-note" role="note">
                  {t('押すと緊急になります。')}
                </p>
              </Show>
              <Show when={!saveable(phrase()) && phraseProblem(phrase(), props.locale)}>
                {(problem) => (
                  <p class="caregiver-status warn" role="note">
                    {t('このフレーズは表示されません:')} {problem()}
                  </p>
                )}
              </Show>
              <div class="phrase-row-actions">
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                  aria-label={t('上へ')}
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={index === editable().length - 1}
                  onClick={() => move(index, 1)}
                  aria-label={t('下へ')}
                >
                  ↓
                </button>
                <button type="button" onClick={() => remove(index)} aria-label={t('削除')}>
                  {t('削除')}
                </button>
              </div>
            </li>
          )}
        </Index>
      </ul>

      <Show when={isFull()}>
        <p class="phrase-note" role="note">
          {t(
            'この画面はいっぱいです。固定のマスと合わせて {limit} マスまでなので、フレーズを足すには、どれかを削除してください。',
            { limit: SCREEN_ITEM_LIMIT },
          )}
        </p>
      </Show>

      <div class="phrase-actions">
        <button type="button" class="caregiver-action" onClick={add} disabled={isFull()}>
          {t('フレーズを追加')}
        </button>
      </div>
    </section>
  )
}
