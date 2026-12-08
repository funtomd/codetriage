# Pilot acceptance run

Re-run on 2026-12-09 from the `codetriage` checkout after the cycle-visibility defect fix (see
§ Defect fix below). Command `node bin/codetriage.js slice <repo> --out <scratch>`, with the two
optional peers installed into a scratch directory outside every target and their binaries on `PATH`:
`dependency-cruiser` 18.9.1, `jscpd` 5.4.3, and — required beside dependency-cruiser — `typescript`
**5.9.3** (dependency-cruiser 18.9.1 does not apply tsconfig path aliases with TypeScript 7). No target
repository was modified.

## Summary

| repository | stack | exit | files | cycles (SCCs) | files in cycles | clone pairs | elapsed |
|---|---|---|---|---|---|---|---|
| language-service | NestJS / TypeScript | 0 | 3090 | **9** | **45** | 1839 | ~15 s |
| kanji-flow | Nuxt / Vue + TS | 0 | 1411 | 4 | 11 | 925 | **7 s** |
| space-bot | Python + TS (no tsconfig) | 0 | 80 | 0 | 0 | 4 | ~14 s |

**Analyzer availability, per run:**

- **language-service** — `dependency-cruiser` parsed the whole TypeScript graph (typescript 5.9.3 beside
  it, `--ts-config tsconfig.json`). It found **9 strongly-connected components covering 45 files**: a
  6-module SCC (`achievements, auth, notification, quests, streak, user`) plus entity cycles
  (`grammar`, `kanji`, `learning`, `lesson`, `progress`, `word` entities). 2054 unresolved import edges
  were reported on the warning stream (test/migration externals); `jscpd` reported 1839 clone pairs.
- **kanji-flow** — both peers ran; 4 SCCs over 11 files; 925 clone pairs. The run is **7 s** (was 457 s
  before `--do-not-follow ^node_modules`).
- **space-bot** — no `tsconfig.json`, so `dependency-cruiser` parsed without path aliases and reported
  **238 unresolved edges** as a warning; the slice still produced (0 cycles, 4 clone pairs). `jscpd` ran.

## Top 20 by composite score

### language-service (3090 files, 45 in cycles)

| path | loc | rloc | dup_lines | in_cycle | score |
|---|---|---|---|---|---|
| src/modules/achievements/entities/achievement.entity.ts | 336 | 318 | 189 | true | 0.676835 |
| src/services/srs.service.ts | 638 | 556 | 555 | false | 0.59955 |
| src/modules/kanji/entities/kanji.entity.ts | 311 | 275 | 87 | true | 0.569716 |
| src/modules/lesson/entities/lesson-task.entity.ts | 388 | 344 | 25 | true | 0.569169 |
| test/adaptive-trainer-aspect-start.int-spec.ts | 457 | 420 | 336 | false | 0.55 |
| test/adaptive-trainer-listen-intro.int-spec.ts | 442 | 400 | 310 | false | 0.54375 |
| src/modules/word/domain/__tests__/word-group-unlock.service.spec.ts | 712 | 618 | 437 | false | 0.52678 |
| src/modules/grammar/entities/grammar-topic.entity.ts | 86 | 67 | 58 | true | 0.525043 |
| migrations/1789990000000-NormalizeWordGroupLearningOrder.spec.ts | 412 | 355 | 287 | false | 0.512738 |
| src/modules/quests/__tests__/quest-progress-bugfix.spec.ts | 751 | 674 | 435 | false | 0.51135 |
| test/adaptive-trainer-pair-key.int-spec.ts | 477 | 437 | 272 | false | 0.505606 |
| src/modules/achievements/entities/user-stat.entity.ts | 314 | 274 | 17 | true | 0.505261 |
| src/modules/kanji/domain/__tests__/kanji-pack-unlock.service.spec.ts | 633 | 551 | 341 | false | 0.504719 |
| src/modules/quests/__tests__/quest-public-grouped.spec.ts | 567 | 502 | 301 | false | 0.4999 |
| migrations/1790000000000-WordGroupOrderStartPacksFirst.spec.ts | 457 | 395 | 239 | false | 0.496891 |
| src/modules/quests/public/quest-public.service.spec.ts | 590 | 527 | 309 | false | 0.496584 |
| src/modules/dictionary-import/infrastructure/adapters/kanjidic.adapter.ts | 445 | 412 | 237 | false | 0.493811 |
| src/modules/lesson/entities/lesson-theory-page.entity.ts | 96 | 82 | 55 | true | 0.489433 |
| src/core/srs/srs-scheduler.service.ts | 325 | 273 | 303 | false | 0.488875 |
| src/modules/kana/task-generation/__tests__/kana-variety-limits.property.spec.ts | 669 | 585 | 322 | false | 0.487607 |

### kanji-flow (1411 files, 11 in cycles)

| path | loc | rloc | dup_lines | in_cycle | score |
|---|---|---|---|---|---|
| app/entities/lesson/ui/LessonWrapper.vue | 1142 | 1013 | 0 | true | 0.6 |
| app/entities/lesson/ui/tasks/ReadingAssemblyTask.vue | 470 | 418 | 350 | false | 0.55933 |
| app/entities/lesson/ui/tasks/MoraAssemblyTask.vue | 494 | 437 | 341 | false | 0.54508 |
| app/shared/ui/layout/DesktopSidebar.vue | 195 | 178 | 48 | true | 0.473166 |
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

### space-bot (80 files, 0 in cycles)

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

## Degraded run (analyzers absent) — now fails acceptance, as required

`node bin/codetriage.js slice language-service --out <scratch>` with `dependency-cruiser` and `jscpd`
removed from `PATH`:

- **exit code 1** (`the import graph is degraded (dependency-cruiser): cycles are not measured; pass
  --allow-degraded to accept`). The artifacts are still written, but every record carries
  `"dup_lines":null` and `"in_cycle":null` — the run does **not** look clean.
- with `--allow-degraded`, the same run exits **0** (the caller explicitly accepts a degraded graph).

This is the corrected rule (formerly the pilot recorded a degraded graph as "deferred to a later
version"; a degraded analyzer now fails acceptance).

## Defect fix (2026-12-09)

The first pilot reported 0 cycles on language-service while a manual run found 12 module + 35 entity
cycles. Two independent causes, fixed in `src/adapters/dependency-cruiser/index.js`:

1. **No transpiler beside the binary.** dependency-cruiser resolves `typescript` from its own install
   location; without it, a TypeScript tree cruises zero modules and exits 0. The adapter now checks the
   transpiler is resolvable (target `node_modules/typescript`, beside the binary, or a node resolve) and
   reports `unavailable` with `reason: 'typescript-missing'` **before** running, instead of an empty
   result. (Operational note: dependency-cruiser 18.9.1 needs **TypeScript 5.x** — with TypeScript 7 it
   resolves no tsconfig path aliases and every `@/…` import is unresolved.)
2. **No `--ts-config`.** The adapter now passes `--ts-config <root>/tsconfig.json` when present, so
   path aliases resolve (without it 1837+ edges were lost). It also passes `--do-not-follow "^node_modules"`
   (kanji-flow was 457 s; it is 7 s now), cruises only the candidate source globs (a bare directory
   argument cruises zero modules under `--no-config`, and the whole tree can hit unreadable data files),
   and reports the unresolved-edge count in the warning stream.

The run no longer looks clean when the graph is missing: `slice` exits non-zero unless `--allow-degraded`
is passed, and `in_cycle` stays `null` for a language with cyclable files and no graph.

**Re-run proof (acceptance):** language-service now reports `in_cycle: true` for 45 files and the 6-module
SCC (`achievements, auth, notification, quests, streak, user`); kanji-flow runs in 7 s; a no-`tsconfig`
repository still slices with a warning; two runs on the same commit are byte-identical; the adapter tests
cover the three transpiler states (present, missing, no-`tsconfig`).
