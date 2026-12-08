# Pilot acceptance run

Run on 2026-12-08 from the `codetriage` checkout, the command `node bin/codetriage.js slice <repo> --out <scratch>`,
with the two optional peers (`dependency-cruiser` 18.9.1, `jscpd` 5.4.3) installed into a scratch directory
outside every target and their binaries on `PATH`. Python interpreter: `py -3` (3.14.3). No target repository
was modified; every artifact was written into the scratch `--out` directory.

## Summary

| repository | stack | exit | files | cycles | clone pairs | elapsed | graph analyzer | duplication analyzer |
|---|---|---|---|---|---|---|---|---|
| language-service | NestJS / TypeScript | 0 | 3090 | 0 (`in_cycle` null) | 1839 | ~8 s | dependency-cruiser: **no module cruised** (pure TS needs a project config) | jscpd: ok |
| kanji-flow | Nuxt / Vue + TS | 0 | 1411 | 0 (`in_cycle` false) | 925 | ~457 s | dependency-cruiser: ok (graph present, no cycles) | jscpd: ok |
| space-bot | Python + TS (NestJS-style) | 0 | 80 | 0 (`in_cycle` false) | 4 | ~196 s | own/python-imports: ok (Python graph present, no cycles) | jscpd: ok |

All three exit `0`. Each produced both artifacts, a non-empty top-20, and a warning stream naming any
analyzer that was not healthy.

**Analyzer availability, per run:**

- **language-service** — `dependency-cruiser` ran but cruised **zero modules**: with `--no-config` it does
  not parse a pure-TypeScript tree, so the import graph is absent and every `in_cycle` is `null` (not `false`).
  This is the "graph unknown → null, never false" rule working as designed; a TypeScript cycle count needs a
  per-repository `.dependency-cruiser` config and is deferred to a later version. `jscpd` ran and reported 1839
  clone pairs.
- **kanji-flow** — both peers ran. The graph is present (`in_cycle` is `false` for every file, i.e. measured and
  not cyclic), 925 clone pairs. Attention: **457 s** for 1411 files, dominated by dependency-cruiser.
- **space-bot** — `own/python-imports` produced the Python graph (`in_cycle` false, no cycles) and, on the few
  TypeScript files, `dependency-cruiser` also ran; 4 clone pairs.

## Top 20 by composite score

### language-service (3090 files)

| path | loc | rloc | dup_lines | in_cycle | score |
|---|---|---|---|---|---|
| src/services/srs.service.ts | 638 | 556 | 555 | null | 0.59955 |
| test/adaptive-trainer-aspect-start.int-spec.ts | 457 | 420 | 336 | null | 0.55 |
| test/adaptive-trainer-listen-intro.int-spec.ts | 442 | 400 | 310 | null | 0.54375 |
| src/modules/word/domain/__tests__/word-group-unlock.service.spec.ts | 712 | 618 | 437 | null | 0.52678 |
| migrations/1789990000000-NormalizeWordGroupLearningOrder.spec.ts | 412 | 355 | 287 | null | 0.512738 |
| src/modules/quests/__tests__/quest-progress-bugfix.spec.ts | 751 | 674 | 435 | null | 0.51135 |
| test/adaptive-trainer-pair-key.int-spec.ts | 477 | 437 | 272 | null | 0.505606 |
| src/modules/kanji/domain/__tests__/kanji-pack-unlock.service.spec.ts | 633 | 551 | 341 | null | 0.504719 |
| src/modules/quests/__tests__/quest-public-grouped.spec.ts | 567 | 502 | 301 | null | 0.4999 |
| migrations/1790000000000-WordGroupOrderStartPacksFirst.spec.ts | 457 | 395 | 239 | null | 0.496891 |
| src/modules/quests/public/quest-public.service.spec.ts | 590 | 527 | 309 | null | 0.496584 |
| src/modules/dictionary-import/infrastructure/adapters/kanjidic.adapter.ts | 445 | 412 | 237 | null | 0.493811 |
| src/core/srs/srs-scheduler.service.ts | 325 | 273 | 303 | null | 0.488875 |
| src/modules/kana/task-generation/__tests__/kana-variety-limits.property.spec.ts | 669 | 585 | 322 | null | 0.487607 |
| test/adaptive-trainer-kana-intro.int-spec.ts | 543 | 499 | 273 | null | 0.486774 |
| test/adaptive-trainer-ahead.int-spec.ts | 407 | 370 | 236 | null | 0.483209 |
| test/adaptive-trainer-special-kana.int-spec.ts | 375 | 343 | 249 | null | 0.481612 |
| src/modules/translation/domain/__tests__/translation.service.spec.ts | 570 | 473 | 248 | null | 0.481078 |
| test/adaptive-trainer-long-task-id.int-spec.ts | 359 | 332 | 236 | null | 0.468211 |
| src/modules/word/task-generation/__tests__/word-lesson-generator.property.spec.ts | 540 | 474 | 224 | null | 0.468143 |

### kanji-flow (1411 files)

| path | loc | rloc | dup_lines | in_cycle | score |
|---|---|---|---|---|---|
| app/entities/lesson/ui/tasks/ReadingAssemblyTask.vue | 470 | 418 | 350 | false | 0.55933 |
| app/entities/lesson/ui/tasks/MoraAssemblyTask.vue | 494 | 437 | 341 | false | 0.54508 |
| tests/entities/kanji/ui/KanjiWordsSection.spec.ts | 590 | 461 | 195 | false | 0.455748 |
| app/entities/lesson/ui/tasks/WordRecognitionTask.vue | 264 | 231 | 226 | false | 0.446714 |
| app/entities/lesson/ui/tasks/KanaRecognitionTask.vue | 297 | 258 | 223 | false | 0.441835 |
| app/entities/lesson/ui/tasks/KanaMinimalPairsTask.vue | 352 | 310 | 208 | false | 0.438992 |
| app/entities/lesson/ui/tasks/SpeakingTask.test.ts | 771 | 599 | 204 | false | 0.435142 |
| app/pages/account/__tests__/settings.spec.ts | 429 | 353 | 152 | false | 0.416524 |
| app/features/kana-hiragana-table/ui/kana-table.vue | 988 | 906 | 219 | false | 0.41043 |
| app/entities/lesson/ui/shared/FeedbackPanel.test.ts | 484 | 400 | 92 | false | 0.4075 |
| app/entities/lesson/ui/tasks/KanaAudioTask.vue | 325 | 281 | 179 | false | 0.405128 |
| app/entities/lesson/ui/tasks/KanaWordReadingTask.vue | 395 | 348 | 134 | false | 0.400764 |
| scripts/page-weight-check.mjs | 674 | 615 | 123 | false | 0.4 |
| app/pages/offer.vue | 692 | 673 | 117 | false | 0.393462 |
| app/pages/dashboard/task-demo.vue | 557 | 525 | 91 | false | 0.393333 |
| app/entities/lesson/ui/tasks/KanaCompositionTask.vue | 316 | 275 | 167 | false | 0.392443 |
| app/entities/streak/model/store.test.ts | 994 | 799 | 128 | false | 0.39005 |
| tests/pages/subscription.spec.ts | 567 | 481 | 74 | false | 0.388462 |
| app/entities/lesson/ui/tasks/WordReadingTask.vue | 264 | 231 | 171 | false | 0.38719 |
| app/entities/lesson/ui/tasks/DakutenTransformTask.vue | 434 | 386 | 75 | false | 0.386325 |

### space-bot (80 files)

| path | loc | rloc | dup_lines | in_cycle | score |
|---|---|---|---|---|---|
| apps/web/eslint-config/vue.cjs | 171 | 171 | 171 | false | 0.399625 |
| packages/eslint-config/eslint-config/vue.cjs | 171 | 171 | 171 | false | 0.399625 |
| apps/web/eslint-config/index.cjs | 149 | 147 | 149 | false | 0.378625 |
| packages/eslint-config/eslint-config/index.cjs | 149 | 147 | 149 | false | 0.378625 |
| apps/web/eslint-config/jsdoc.cjs | 17 | 17 | 17 | false | 0.264875 |
| packages/eslint-config/eslint-config/jsdoc.cjs | 17 | 17 | 17 | false | 0.264875 |
| apps/web/src/widgets/war-card/ui/war-card.vue | 307 | 257 | 0 | false | 0.224875 |
| apps/web/src/widgets/game-board/ui/game-board.vue | 277 | 222 | 0 | false | 0.19425 |
| apps/web/src/pages/map/ui/map-page.vue | 154 | 124 | 16 | false | 0.140758 |
| apps/web/src/pages/wallet/ui/wallet-page.vue | 94 | 84 | 0 | false | 0.0735 |
| apps/api/src/modules/grammy/grammy.update.ts | 76 | 69 | 0 | false | 0.060375 |
| apps/web/src/pages/home/ui/hello-world.vue | 76 | 69 | 0 | false | 0.060375 |
| apps/web/src/mockEnv.ts | 71 | 65 | 0 | false | 0.056875 |
| apps/web/src/shared/ui/ui-display-data/ui-display-data.vue | 68 | 59 | 0 | false | 0.051625 |
| apps/api/src/modules/battle/battle.gateway.ts | 62 | 55 | 0 | false | 0.048125 |
| apps/web/src/shared/ui/ui-link/ui-link.vue | 55 | 48 | 0 | false | 0.042 |
| apps/web/src/pages/home/ui/home-page.vue | 42 | 33 | 0 | false | 0.028875 |
| apps/api/src/app.module.ts | 33 | 32 | 0 | false | 0.028 |
| apps/web/src/shared/ui/ui-page/ui-page.vue | 35 | 31 | 0 | false | 0.027125 |
| apps/web/src/app/index.ts | 34 | 30 | 0 | false | 0.02625 |

## Degraded run (analyzers absent)

The same command on **language-service** with `dependency-cruiser` and `jscpd` removed from `PATH`:

- exit code **0**; 3090 files; 0 cycles; 0 clone pairs; ~1 s.
- every record carries `"dup_lines":null` and `"in_cycle":null` (for TypeScript, the graph is unknown;
  for duplication, the analyzer is absent). `loc`/`rloc` stay measured by `own/lines`.
- the warning stream names both missing analyzers (`dependency-cruiser: the analyzer binary is not installed`,
  `jscpd: the analyzer binary is not installed`).

This proves the "graceful absence" rule end to end: a partial install is a smaller answer, exit `0`, never an error.

## Findings carried to 0.1

1. **TypeScript needs a graph config.** `dependency-cruiser --no-config` cruises no module on a pure-TS tree,
   so `in_cycle` is `null` for language-service. A per-repository `.dependency-cruiser` config (or a generated
   one with the TS transpiler) is required before TypeScript cycles can be measured. The pipeline already treats
   this correctly (null, not false), so it is a documented limitation, not a defect.
2. **Performance.** kanji-flow (1411 files) took 457 s, dominated by dependency-cruiser; language-service (3090
   files) took 8 s because the graph was skipped. The graph analyzer, not the number of files, is the cost.
3. **Duplication works on all three** (1839 / 925 / 4 clone pairs), and the top-20 is dominated by test fixtures
   that are near-duplicates of each other — a real, defensible signal for "files worth fixing first".
