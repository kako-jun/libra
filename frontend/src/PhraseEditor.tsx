// 介助者メニューのフレーズ編集(Issue #8)。
// 編集できるのは 返事・返事 › その他・返事 › その他 › その他・不快・不快 › 痛い・不快 › その他・不快 › その他 › その他・要望・要望 › その他・要望 › その他 › その他・その他 › 気持ち・その他 › 気持ち › その他・その他 › あいさつ・その他 › あいさつ › その他・その他 › まわり・その他 › まわり › その他・その他 › 聞きたい・その他 › 聞きたい › その他の「伝達メッセージ」項目だけ。
// 緊急・戻る・はい・いいえ・続けて/やめて/変えて・下位画面への遷移項目・痛みの強さは
// menus.ts が構造で固定するため、
// ここからは触れない(ホームの緊急先頭、通常下位画面の戻る→緊急など §4.1 の固定項目規則を保つ)。

import { For, Index, Show, createSignal } from 'solid-js'
import {
  MAX_PHRASES_PER_GROUP,
  PAIN_PHRASE_GROUPS,
  PHRASE_GROUPS,
  PHRASE_GROUP_LABELS,
  PHRASE_LABEL_MAX,
  PHRASE_TEXT_MAX,
  SCREEN_ITEM_LIMIT,
  isOverItemLimit,
  missingDefaultPhrases,
  newPhraseId,
  phraseProblem,
  phrasesFor,
  screenItemCount,
  type Phrase,
  type PhraseGroup,
} from './lib/phrases'
import type { Settings } from './lib/settings'

/**
 * 編集先の一覧(Issue #145)。ホームからのパネルの階層を字下げで示す。name は実際のパネル名。
 * 上から読む順は PHRASE_GROUPS と同じ。気持ち・あいさつ・まわり・聞きたいは、ホームの
 * 「その他」の下に置く(#203 段階 6。気持ちとあいさつは段階 3・4 で先に作ったグループを移した)
 */
interface PhraseTargetNode {
  name: string
  group?: PhraseGroup
  children?: PhraseTargetNode[]
}

export const PHRASE_TARGET_TREE: PhraseTargetNode[] = [
  {
    name: '返事',
    group: 'reply',
    children: [
      {
        name: 'その他',
        group: 'replyMore',
        children: [{ name: 'その他', group: 'replyMore2' }],
      },
    ],
  },
  {
    name: '不快',
    group: 'discomfort',
    children: [
      {
        name: '痛い',
        group: 'painLocation',
        // 痛い場所の細かい部位は、まとまりごとのグループ(#203 段階 5)
        children: [
          { name: '頭・首', group: 'painHead' },
          { name: '肩・背中・腰', group: 'painBack' },
          { name: 'おなか・お尻', group: 'painBelly' },
          { name: '腕・手', group: 'painArm' },
          { name: '脚・足', group: 'painLeg' },
        ],
      },
      {
        name: 'その他',
        group: 'discomfortOther',
        children: [{ name: 'その他', group: 'discomfortMore' }],
      },
    ],
  },
  {
    name: '要望',
    group: 'moodRequest',
    children: [
      {
        name: 'その他',
        group: 'requestsMore',
        children: [{ name: 'その他', group: 'requestsMore2' }],
      },
    ],
  },
  // ホームの「その他」の下(#203 段階 6)。文字盤・モールスはフレーズでは無いので、ここには出ない
  {
    name: 'その他',
    children: [
      {
        name: '気持ち',
        group: 'feelings',
        children: [{ name: 'その他', group: 'feelingsMore' }],
      },
      {
        name: 'あいさつ',
        group: 'greetings',
        children: [{ name: 'その他', group: 'greetingsMore' }],
      },
      {
        name: 'まわり',
        group: 'surroundings',
        children: [{ name: 'その他', group: 'surroundingsMore' }],
      },
      {
        name: '聞きたい',
        group: 'questions',
        children: [{ name: 'その他', group: 'questionsMore' }],
      },
    ],
  },
]

function PhraseTargetList(props: {
  nodes: PhraseTargetNode[]
  selected: PhraseGroup
  onSelect: (group: PhraseGroup) => void
}) {
  return (
    <ul>
      <For each={props.nodes}>
        {(node) => (
          <li>
            <Show
              when={node.group}
              fallback={<span class="phrase-target-parent">{node.name}</span>}
            >
              {(target) => (
                <label class="phrase-target-option">
                  <input
                    type="radio"
                    name="phrase-target"
                    value={target()}
                    aria-label={PHRASE_GROUP_LABELS[target()]}
                    checked={props.selected === target()}
                    onChange={() => props.onSelect(target())}
                  />
                  <span>{node.name}</span>
                </label>
              )}
            </Show>
            <Show when={node.children}>
              {(children) => (
                <PhraseTargetList
                  nodes={children()}
                  selected={props.selected}
                  onSelect={props.onSelect}
                />
              )}
            </Show>
          </li>
        )}
      </For>
    </ul>
  )
}

interface PhraseEditorProps {
  settings: Settings
  updateSettings: (patch: Partial<Settings>) => void
}

export default function PhraseEditor(props: PhraseEditorProps) {
  const [group, setGroup] = createSignal<PhraseGroup>('discomfort')
  const overGroups = () => PHRASE_GROUPS.filter((g) => isOverItemLimit(g, props.settings.phrases))

  // 編集中のまとまりで、編集したために出ていない既定の言葉(#203 段階 8)
  const missingDefaults = () => missingDefaultPhrases(group(), props.settings.phrases)
  const missingUrgent = () => missingDefaults().filter((p) => p.tone === 'urgent')

  // 編集中の一覧。編集が無いグループは既定値(編集した時点で既定のコピーから始める)
  const list = () => phrasesFor(group(), props.settings.phrases)

  const save = (next: Phrase[]) =>
    props.updateSettings({ phrases: { ...props.settings.phrases, [group()]: next } })

  // 編集中に空欄になった項目も一覧には残す(消さずに入力を続けられる)。表示には使われない。
  const editable = () => props.settings.phrases[group()] ?? list()

  const update = (index: number, patch: Partial<Phrase>) =>
    save(
      editable().map((p, i) => {
        if (i !== index) return p
        const next = { ...p, ...patch }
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
    const items = editable()
    if (items.length >= MAX_PHRASES_PER_GROUP) return
    save([...items, { id: newPhraseId(items), label: '', text: '' }])
  }

  return (
    <section class="phrase-editor" aria-label="フレーズ編集">
      <p class="phrase-note">
        緊急・戻る・はい・いいえ・続けて/やめて/変えて
        の位置と内容は変えられません。ここで編集できるのは下のフレーズだけです。
      </p>

      <div class="phrase-target">
        <span id="phrase-target-label">編集する画面</span>
        <div role="radiogroup" aria-labelledby="phrase-target-label">
          <PhraseTargetList nodes={PHRASE_TARGET_TREE} selected={group()} onSelect={setGroup} />
        </div>
      </div>

      <Show when={PAIN_PHRASE_GROUPS.includes(group())}>
        <p class="phrase-note">
          痛い場所を選ぶと、続けて強さを選びます。強さは「場所だけ・少し・かなり・とても」の4つです。伝える文に
          「痛いです」を含めると「胸がとても痛いです。」のように強さが入ります。含まない文は、句点で終わるなら句点の前に「…変です、とても。」のように、句点がなければ末尾に、とてもと付きます。
        </p>
      </Show>

      <Show when={group() === 'painLocation'}>
        <p class="phrase-note">
          この一覧から痛い画面に出るのは「胸」だけです。頭・首などのまとまりと細かい部位は、それぞれの編集先で編集します。編集先は、不快
          › 痛い › 頭・首 などです。段階 5
          より前に保存した一覧の胸以外の項目、たとえば頭・おなか・背中腰・手足・その他は、保存には残りますが画面には出ません。部位は新しいまとまりの画面に移りました。
        </p>
      </Show>

      {/* 編集済みのまとまりで新しい既定の言葉が出ていない間は、常に注意を出す(#203 段階 8)。
          保存した言葉を自動で書き換えたり足したりはしない。出したいときは、このタブの
          「初期値に戻す」(タブ全体を戻す既存の操作)への案内だけを出す */}
      <Show when={missingDefaults().length > 0}>
        <p class="caregiver-status warn">
          この画面の言葉は、この端末で編集してあります。そのため、あとから加わった次の言葉は出ていません:{' '}
          {missingDefaults()
            .map((p) => p.label)
            .join('、')}
          。
          <Show when={missingUrgent().length > 0}>
            {' '}
            このうち
            {missingUrgent()
              .map((p) => `「${p.label}」`)
              .join('・')}
            は、押すと緊急になる言葉です。
          </Show>{' '}
          出ていない言葉を出すには、このタブの下にある「初期値に戻す」で、言葉を最初の並びに戻してください。ほかの画面で編集した言葉も、すべて最初の並びに戻ります。
        </p>
      </Show>

      <Show when={overGroups().length > 0}>
        <p class="caregiver-status warn" role="alert">
          目安の {SCREEN_ITEM_LIMIT} 件を超えている画面があります:{' '}
          {overGroups()
            .map(
              (g) => `${PHRASE_GROUP_LABELS[g]}は${screenItemCount(g, props.settings.phrases)}件`,
            )
            .join('、')}
          。選ぶものが多すぎて緊急に届くまで時間がかかるため、件数を減らしてください。
        </p>
      </Show>

      <ul class="phrase-list">
        <Index each={editable()}>
          {(phrase, index) => (
            <li class="phrase-row">
              <label>
                <span>表示ラベル</span>
                <span class="caregiver-hint">短く書いてください。</span>
                <input
                  type="text"
                  maxLength={PHRASE_LABEL_MAX}
                  value={phrase().label}
                  onInput={(event) => update(index, { label: event.currentTarget.value })}
                />
              </label>
              <label>
                <span>伝える文</span>
                <input
                  type="text"
                  maxLength={PHRASE_TEXT_MAX}
                  value={phrase().text}
                  onInput={(event) => update(index, { text: event.currentTarget.value })}
                />
              </label>
              <Show
                when={
                  PAIN_PHRASE_GROUPS.includes(group()) &&
                  phrase().text.trim() !== '' &&
                  !phrase().text.includes('痛いです')
                }
              >
                <p class="phrase-note" role="note">
                  この文には「痛いです」が無いので、強さは「、とても」の形で付きます。句点で終わる文は句点の前に、句点がない文は末尾に付きます。
                </p>
              </Show>
              {/* アイコンの付いた言葉には、その旨を常に出す(#203 §6.1)。
                  ラベルを書き換えると update() がアイコンを外す */}
              <Show when={phrase().icon}>
                <p class="phrase-note" role="note">
                  絵が付いています。ラベルを変えると外れます。
                </p>
              </Show>
              {/* 赤い言葉(tone: 'urgent')は、項目の横に常に出す(menu-tree.md §4.4)。
                  ラベルや文を変えても tone は残るので、赤い既定の言葉は書き換えても赤いまま */}
              <Show when={phrase().tone === 'urgent'}>
                <p class="phrase-note" role="note">
                  押すと緊急になります。
                </p>
              </Show>
              <Show when={phraseProblem(phrase())}>
                {(problem) => (
                  <p class="caregiver-status warn" role="note">
                    このフレーズは表示されません: {problem()}
                  </p>
                )}
              </Show>
              <div class="phrase-row-actions">
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                  aria-label="上へ"
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={index === editable().length - 1}
                  onClick={() => move(index, 1)}
                  aria-label="下へ"
                >
                  ↓
                </button>
                <button type="button" onClick={() => remove(index)} aria-label="削除">
                  削除
                </button>
              </div>
            </li>
          )}
        </Index>
      </ul>

      <div class="phrase-actions">
        <button
          type="button"
          class="caregiver-action"
          onClick={add}
          disabled={editable().length >= MAX_PHRASES_PER_GROUP}
        >
          フレーズを追加
        </button>
      </div>
    </section>
  )
}
