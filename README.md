# V3-BIG pretraining corpus: data status page

This repository holds one web page, `index.html`. The page reports the data status of the pretraining corpus for
V3-BIG, the next language model of the TrustLLM project. Work package 2 of TrustLLM collects and prepares this
corpus. The page is for the project partners: it shows what is collected, what is processed, which filter rules
are decided, what goes into the training corpus data_v8, and which decisions are open. The lead of work package 2
asks the partners for feedback on the open decisions.

**State of the page: 21 December 2026.** The catalogue numbers (data sets, documents, text size, tokens)
are the state of 25 November 2026.

## How to read the page

Open the page at <https://acbueff.github.io/v3-big-corpus/>, or open `index.html` from a copy of this repository
in a browser. The file is self-contained: it has no external scripts, fonts or images, and it works from the file
system and on GitHub Pages. It follows the light or dark setting of the system; the buttons at
the top right change the theme by hand.

Sections of the page:

1. Summary, units and terms
2. State of the data: three status cards, the points that a training run waits for, the news, the track of each
   batch of sources through the processing phases, and the text of each group by state (chart)
3. Key numbers
4. Supply against need for each group of the training plan (chart), and the part of the need of each target
   language that native text can carry (chart)
5. Table of the 45 data sets, in groups, with subtotals (sort, filter, fold; the groups are folded at the start)
6. Charts: data sets ranked, target languages by kind of text, composition against the two earlier corpora,
   labels of the sources collected in October
7. New candidate sources: the Dynaword collections, with the measured overlap with the text of the pool (chart)
8. Processing state: steps against batches of sources
9. Filtering pipeline: the rules in order, each with its state
10. What goes into data_v8: each part of the pool with its proposed status (bar and two tables)
11. Decisions where feedback is wanted (each card opens with "Details")
12. Sources of the numbers

## How to give feedback

Open an issue: <https://github.com/acbueff/v3-big-corpus/issues>. Use one issue for each decision, and put the
identifier of the decision (for example `B4`) in the title. Each decision card on the page has a link that starts
such an issue. Do not put personal data or text from the corpus into an issue: this repository is public.

## Files

| File | Content |
|---|---|
| `index.html` | The page. `build.py` writes it. Do not edit it by hand. |
| `build.py` | Builds `index.html` from `src/` and `data/`. Python 3 standard library only. |
| `src/template.html` | The page skeleton with placeholders `{{NAME}}`. |
| `src/style.css` | The style sheet (light and dark colours). |
| `src/app.js` | The charts (inline SVG), the table functions and the theme buttons. Plain JavaScript. |
| `data/meta.json` | Title, dates, summary text, terms, sources, notes, texts of the sections. |
| `data/catalogue.json` | The 45 data sets, the seven groups of the plan, the target languages, the comparison with the two earlier corpora, and the label counts. |
| `data/dynaword.json` | The Dynaword collections: the numbers of the data set cards and the measured overlap with the text of the pool. |
| `data/state.json` | The section "State of the data": status cards, check list, news, the phases of the track, the tokens of the first build for each group, and the need and the native text of each target language. |
| `data/processing.json` | The processing steps and their state for each batch of sources. |
| `data/pipeline.json` | The filter rules in order, each with its state. |
| `data/selection.json` | The section "What goes into data_v8": the rows, their status, and which data sets each row counts. |
| `data/decisions.json` | The open decisions (question, options, recommendation, what it changes). |

The files in `data/` are the one place of truth for the numbers and the texts of the page.

## How to update the page

1. Change the numbers or the texts in `data/*.json`. Change the dates in `data/meta.json` (`state_date`,
   `catalogue_date`) and the `state` lines of the other files.
2. Build the page:

   ```
   python3 build.py
   ```

   The build prints the totals that it computes from the data sets next to the totals of the report
   (`report_totals` in `data/catalogue.json`). If a total does not agree, the build stops with an error after it
   has written the page. Correct the data or the stored totals, and build again.
3. Open `index.html` and look at the page in a wide window and in a narrow window, in light and in dark.
4. Check that the page is up to date, then commit:

   ```
   python3 build.py --check
   git add -A
   git commit
   ```

`python3 build.py --check` writes nothing. It ends with an error when `index.html` is not the same as a new
build, or when a total does not agree. The build always gives the same file for the same input.

Notes for changes:

- Texts in the data files can use placeholders such as `{datasets}`, `{unique_plan_groups_t}` or `{dw_new_b}`.
  The build fills them with the computed totals, so a number is not typed two times. The function `compute` in
  `build.py` has the list of the placeholders.
- The token numbers of the section "What goes into data_v8" are not typed. Each row of `data/selection.json`
  names its data sets by `id` (`"datasets": [...]`), or one group of the plan (`"group": "code"`), or one part
  of the Dynaword numbers (`"dynaword": "new_other"`, `"new_forum"` or `"held"`). The build adds the unique
  tokens from `data/catalogue.json` and `data/dynaword.json`. It stops with an error when the rows do not cover
  each data set of the pool exactly one time.
- The status of a row in `data/selection.json` is one of `in`, `in_after`, `candidate`, `held`, `out`, `wait`.
- A data set that feeds two groups has the key `counted_in` with its unique tokens for each group. The supply of
  a group is the sum of these parts.
- The state of a cell in `data/processing.json` is one of `done`, `running`, `waiting`, `not_needed`.
- The state of a rule in `data/pipeline.json` is `decided` or `open`; `state_text` is the text that the page
  shows.
- The build prints a line "public scan" for each e-mail address, absolute file path or long digit run that it
  finds in the visible text. Read these lines before a commit.

## What must not be in this repository

The repository is public. Do not add: file paths or job numbers of the computing centres, user names, e-mail
addresses, names of persons, secrets or tokens, text from the corpus, examples of unsafe text, or statements about
the content of a single source that are not in a public data set card. State licences as the publishers state
them. Do not write that a step is complete when it runs or waits.

## Where the numbers come from

- **Catalogue** (`data/catalogue.json`): the V3-BIG data report of TrustLLM work package 2 of 25 November 2026
  (a PDF report for the partners). An internal script of the work package exported the numbers from the builder
  of that report; the numbers on the page are the numbers of the report. Checked totals: 45 data sets, 15.04 B
  documents, 58.5 TB of text, 14.75 T tokens as collected, 12.08 T unique tokens in the seven groups of the plan.
- **Dynaword collections** (`data/dynaword.json`): the record of the work package of 2 December 2026, the
  public data set cards of `danish-foundation-models/<language>-dynaword` on the Hugging Face Hub, read on
  2 December 2026, and the overlap measured by the work package on 3 December 2026.
- **Processing state, filter rules, decisions** (`data/processing.json`, `data/pipeline.json`,
  `data/decisions.json`): the decision record for the training corpus of 25 November 2026 with the decisions of
  the lead of work package 2 of 28 November and 2 December 2026, the processing notes of 2 December 2026, the
  responses to two independent reviews (29 November and 3 December 2026), and the measurements of 3 December 2026 (audit of the
  first build, term scan, count of the label inputs, state of the GPU labels).
- **What goes into data_v8** (`data/selection.json`): the status of each row follows the decision record and the
  open decisions; the token numbers are computed from the catalogue and from the Dynaword numbers.

Units: M = million, B = billion, T = trillion. Token counts are counts of the project tokenizer (the tokenizer of
the NOLMA-8B model) unless a line says otherwise. The Dynaword data set cards give Llama 3 tokens; the measured
Dynaword numbers are tokens of the project tokenizer.

Licences and terms are given as the publishers state them. The page makes no legal assessment.

## GitHub Pages

GitHub Pages serves the page at <https://acbueff.github.io/v3-big-corpus/> from the branch `main` and the folder
`/` (root). No build step is necessary: `index.html` is in the repository, and the empty file `.nojekyll` tells
GitHub Pages to serve the files as they are. A push to `main` updates the page after about one minute.

## Second page: the data experiments

`ablations.html` (<https://acbueff.github.io/v3-big-corpus/ablations.html>) states the data experiments (ablations) for
V3-BIG that the training team is asked to run: the runs, their order, the training settings, the data that work
package 2 delivers, the evaluation, and what the reviews of the plan said. It is a hand-written page; `build.py` does
not make it. State: 21 December 2026.
