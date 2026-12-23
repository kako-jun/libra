// #239 段 4: パターン作文の文の一覧(スナップショット)。
// どの段も 4 つの選択肢と「飛ばす」の組み合わせを、日本語と英語の文にして 1 つの表に書き出す。
// 文が自然かを、表を読んで一目で確かめるためのもの(型や選択肢を変えたら、表を読み直してから更新する:
// npx vitest run src/lib/__tests__/pattern-sentences.test.ts -u)。
// 表 1 は 何を × どうしたい × どれだけ × どこ の全部(いつ は無し)、表 2 は いつ × どこ を 2 つの文に足したもの
// (いつ は文の頭か終わりに付くだけなので、全部の組み合わせには入れない)。
import { expect, it } from 'vitest'
import {
  PATTERN_OPTIONS,
  composePatternSentence,
  type PatternSlot,
  type PatternSlots,
} from '../pattern'

/** 段の選択肢の id と、飛ばす(null) */
const choices = (slot: PatternSlot): (string | null)[] => [
  ...PATTERN_OPTIONS.ja[slot].map((o) => o.id),
  null,
]
const label = (slot: PatternSlot, id: string | null) =>
  id === null ? '—' : (PATTERN_OPTIONS.ja[slot].find((o) => o.id === id)?.label ?? id)
const slotsOf = (ids: Partial<Record<PatternSlot, string | null>>): PatternSlots =>
  Object.fromEntries(
    Object.entries(ids)
      .filter(([, id]) => id !== null && id !== undefined)
      .map(([slot, id]) => [slot, { optionId: id as string }]),
  )
const row = (ids: Partial<Record<PatternSlot, string | null>>, columns: PatternSlot[]) => {
  const slots = slotsOf(ids)
  const ja = composePatternSentence(slots, 'ja') || '(空)'
  const en = composePatternSentence(slots, 'en') || '(empty)'
  return `| ${columns.map((c) => label(c, ids[c] ?? null)).join(' | ')} | ${ja} | ${en} |`
}

it('文の一覧(日本語と英語)', async () => {
  const lines: string[] = [
    '# パターン作文の文の一覧(#239 段 4)',
    '',
    '`pattern-sentences.test.ts` が書き出す。— は飛ばした段。',
    '',
    '## 表 1: 何を × どうしたい × どれだけ × どこ(いつ は無し)',
    '',
    '| 何を | どうしたい | どれだけ | どこ | 日本語 | English |',
    '|---|---|---|---|---|---|',
  ]
  const main: PatternSlot[] = ['what', 'action', 'amount', 'where']
  for (const action of choices('action'))
    for (const what of choices('what'))
      for (const amount of choices('amount'))
        for (const where of choices('where')) lines.push(row({ what, action, amount, where }, main))
  lines.push(
    '',
    '## 表 2: いつ × どこ(水 › ください › 少し と、ベッド › 上げて › 少し に足す)',
    '',
    '| 何を | どうしたい | どれだけ | いつ | どこ | 日本語 | English |',
    '|---|---|---|---|---|---|---|',
  )
  const withWhen: PatternSlot[] = ['what', 'action', 'amount', 'when', 'where']
  for (const base of [
    { what: 'water', action: 'give', amount: 'little' },
    { what: 'bed', action: 'raise', amount: 'little' },
  ])
    for (const when of choices('when'))
      for (const where of choices('where')) lines.push(row({ ...base, when, where }, withWhen))
  await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('./__snapshots__/pattern-sentences.md')
})
