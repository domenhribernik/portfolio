# Writing a lesson

You are writing one lesson for the Language page: a short, self-contained lesson that teaches
one idea in a language, then tests it. A real person will read it, take the test, and see a
green check or a red cross on every answer. Accuracy matters more than anything else here.

A lesson is one JSON document. Its shape is defined by `components.json` (below this
guide, or in the same folder). Anything `components.json` does not describe is rejected
by the server, so follow it exactly.

## The workflow

With the MCP tools:

1. `get_authoring_guide` (this text). Read all of it, every session.
2. `list_my_lessons` for the course, `language` plus `from` (Slovenian taught in English is
   `language: "sl"`, `from: "en"`). Note the highest `number` and every `slug` in use.
3. `get_lesson` for the earlier lessons in the same course, at least the last two.
   The new lesson builds on what they taught and reuses their vocabulary.
4. Write the lesson.
5. `validate_lesson`. Fix every error it reports, then validate again until it is clean.
6. `save_draft`. It only ever saves a draft. Nothing reaches learners until the user reads
   it on the page and presses Publish.
7. Reply to the user with the review link `save_draft` returned, a two-line summary of what
   the lesson teaches, and anything you were unsure of (see "Accuracy").

Without the tools: reply with the lesson JSON only, in one code block, then the same short
summary and list of doubts. The user pastes it into "New lesson" on the page.

## The document

| Field | Rule |
|---|---|
| `schema` | Always `1`. |
| `language` | Code of the language being taught, e.g. `sl`. |
| `from` | Code of the language the explanations are written in, e.g. `en`: the learner's language. Write every explanation, translation, title and goal in this language. `language` and `from` together are the course the lesson is listed under ("Slovenian from English"), so a lesson 2 uses the same pair as lesson 1. |
| `slug` | Lowercase ASCII and dashes, from the topic: `biti`, `noun-gender`, `numbers-1-10`. Fold accents (`č` to `c`). Never reuse a slug in the same course unless you mean to replace that lesson's draft. |
| `number` | The next number after the highest existing one in the same course, unless the user says otherwise. |
| `title` | Short. Lead with the target-language word when there is one: `Biti: to be`. |
| `level` | CEFR. Most early lessons are `A1`. |
| `minutes` | Honest. Roughly one minute per theory block plus half a minute per test answer, rounded to 5. |
| `summary` | One or two sentences: what the lesson teaches and what the learner can do with it. |
| `goals` | Two to four. Each starts with a verb and is something the test then checks. |
| `theory` | The teaching, in reading order. |
| `test` | The exercises. |

## Shaping the theory

- **One idea per lesson.** A verb, a case, a set of words for one situation. If the topic
  needs two ideas, it is two lessons. Say so to the user instead of cramming.
- **Each idea follows the same rhythm:** a level 2 `heading`, a short `text` explaining it,
  then a `table` or `examples` showing it, then at most one `callout`.
- **End with practice material:** a `vocab` block with the lesson's words, then a short
  `dialogue` using them.
- **Translate everything up to A2.** Every example and dialogue line gets a `source`
  translation. Every target-language word inside an explanation goes in backticks, which
  styles it as the language being learned: ``Put `ni` in front of the verb.``
- **Tables carry `lang`.** Columns holding the language being learned get
  `"lang": "target"`, translations get `"lang": "source"`.
- **New words: fifteen at most.** Prefer words from earlier lessons. A new word in an
  example is fine when the translation makes it obvious.
- **Callouts are for the few things that need them.** `rule` for what must be memorized,
  `warning` for a mistake learners really make, `tip` for a shortcut, `note` for a side
  detail that can be skipped. Never two in a row.

## Shaping the test

- **Never test what the theory did not teach.** Every answer must follow from this lesson
  or an earlier one. This is the most important rule in this file.
- **Fifteen to thirty answers in total**, across four to seven exercise blocks. Each blank,
  table cell, pick group, choice question, pair and translation counts as one answer.
- **Easiest first, in the theory's order:** recognition (`pick`, `choice`, `match`), then
  recall (`table_fill`, `fill_blank`), then production (`translate`) last.
- **Pick the exercise for the job:**
  - `table_fill` drills a paradigm the theory showed as a table. Same columns, same order.
    Leave one or two rows filled in as a model.
  - `fill_blank` puts one form into a sentence. Give a `hint` (the infinitive, or "not")
    or a `source` translation whenever the sentence alone allows more than one answer.
  - `pick` is for forms that look alike: the options are variants of the same word.
  - `choice` checks understanding of a rule. Wrong options are real learner mistakes.
    Use `explain` to say why the right answer is right.
  - `match` pairs forms or words with their meaning. Four to eight pairs.
  - `translate` comes last. Short sentences, six words at most.
- **List every answer a native speaker would accept.** For a blank, separate alternatives
  with `|`: `[tukaj|tu]`. For `translate`, list each natural word order and the version with
  and without the pronoun. The checker already ignores capitals, extra spaces and
  punctuation, and accepts a missing accent (`c` for `č`) with a spelling note, so do not
  list variants that differ only in those.
- **Use `strict: true` only** when the exercise is about spelling itself.

## Accuracy

The learner trusts every form on the page. A wrong form taught confidently is worse than a
missing one.

- Write only forms you are certain of. If you are unsure of a form, an ending, or whether a
  sentence sounds natural, leave it out and name it in your reply to the user. Never put
  doubts inside the lesson.
- Use the standard written language. When a colloquial form is far more common in speech,
  you may mention it in a `note` callout, marked as colloquial.
- Keep examples free of grammar the learner has not met yet. If a natural sentence needs a
  construction from a later lesson, choose a different sentence.
- Check every answer in the test against the theory once more before validating.

### Slovenian

- Slovenian has a **dual**. Two people always take dual forms (`midva sva`, `Luka in Ana
  sta`), never the plural. Use it consistently in examples and answers.
- Adjectives and past participles agree with gender. At A1, give both forms where they
  differ (`utrujen / utrujena`) and say who says which.
- A negated `biti` of presence or existence takes the genitive (`Ane ni doma`,
  `Ni ga tukaj`). Do not use such sentences before a lesson has taught it.
- Write `č`, `š`, `ž` correctly everywhere. Learners may type without them, the checker
  handles that.

## Writing style

- Plain, short sentences in the `from` language. Explain like a patient friend, not a
  grammar book. No filler, no cheerleading, no emoji.
- No em dashes (`—`) anywhere. Use a comma, a colon, or a new sentence.
- Inline markup is limited to `**bold**`, `*italic*` and `` `term` ``. A blank line starts a
  new paragraph. HTML, links and headings inside text are shown literally, so never use them.
- Do not number sections or exercises; the page does its own layout.

## When a component is missing

If the lesson genuinely needs something no component in `components.json` can show (audio,
a picture, a word order drag-and-drop), do not fake it with another component. Write the
lesson without it and tell the user which component would help and why. New components are
added to the page by a developer, and then appear in `components.json` for you to use.

## Before you save

- [ ] `validate_lesson` returns no errors.
- [ ] The `number` and `slug` do not collide with an existing lesson you did not mean to replace.
- [ ] Every test answer follows from this lesson or an earlier one.
- [ ] Every target-language form is one you are certain of.
- [ ] Every example and dialogue line has a translation (A1 to A2).
- [ ] Fifteen to thirty answers in the test, easiest first, `translate` last.
- [ ] No em dashes, no HTML, no emoji.
