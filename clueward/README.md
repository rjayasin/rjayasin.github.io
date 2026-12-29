# clueward

A reverse crossword, at
[rjayasin.github.io/clueward](https://rjayasin.github.io/clueward/): the grid is
filled in and you write a clue for each answer. A clue counts if it matches a
clue the NYT crossword has run for that answer. This file is about how that
match is decided, and how the minis and midis are built.

## Files

- `matcher.js`: the matching rules (`ClueMatcher.judge`). Shared by the page
  and the test.
- `bench.html`: judges one clue for one answer and shows every comparison with
  the answer's past clues: phrase scores, word-by-word coverage, typos, blanks
  and which threshold decided it. Takes `?a=ANSWER&c=clue`. Uses
  `ClueMatcher.internals` for the breakdown and warns if it disagrees with
  `judge`.
- `embed-worker.js`: runs the embedding model in a web worker so the grid stays
  responsive.
- `index.html`: the game. Its `Matcher` loads the worker, caches vectors,
  embeds an entry's past clues while it's selected, and hands the model to
  `ClueMatcher.judge`.
- `keyboard.js`, `keyboard.css`: a copy of the iPhone's keyboard, used on iPhones
  so that iOS's own, and the bar above it that a page can't hide, never opens.
- `data/past/*.json`: every past clue for each answer, most common first (ties
  shortest first), sharded by an FNV-1a hash of the answer. Written by
  `scripts/build-clueward.js`.
- `data/counts/*.json`: how many times each of those clues has run, in the same
  order and shards, leaving off trailing ones. Written by
  `scripts/build-clueward-counts.js`.
- `data/minis/*.json`: the 1,000 minis, written by
  `scripts/build-clueward-minis.js`. See [Minis](#minis).
- `data/midis/*.json`: the 500 midis, written by the same script. See
  [Midis](#midis).

## How a guess is judged

The guess is compared with every past clue for the answer and gets one of four
results:

| Result     | Effect on the page                              |
| ---------- | ----------------------------------------------- |
| `yes`      | the entry is clued; exact matches also earn a ★ |
| `close`    | "close — try another angle", costs nothing      |
| `no`       | a miss, which lowers the entry's points         |
| `giveaway` | the guess contains the answer, costs nothing    |

### 1. Normalize

Both the guess and each past clue are lowercased, accents and punctuation are
dropped, `'s` is dropped, `&` becomes `and`, and any blank (`___`, `--`, `…`,
`blank`) becomes the token `qblank`. Content words are what's left after
dropping stop words (`a`, `the`, `of`, `for`, …) and the blank. Each content
word is crudely stemmed (`-s`, `-es`, `-ies`, `-ing`, `-ed`).

### 2. Checks that don't need the model

In order, the first that applies wins:

1. Empty, or only a blank: `no`.
2. Contains the answer as a word: `giveaway`. Also when a word's stem is the
   answer or, for answers of five or more letters, when a word has the answer
   inside it or whole words spell it together ("ice cream" for ICECREAM),
   unless a past clue says the same.
3. Identical to a past clue once normalized: `yes`, exact.
4. Within a few typos of a past clue: `yes`. None for past clues under 6
   characters, one under 12, and 12% of the length beyond that.

### 3. Checks with the model

The model is [bge-small-en-v1.5](https://huggingface.co/Xenova/bge-small-en-v1.5)
(quantized to 8 bits, run by transformers.js). Texts are embedded as
mean-pooled, normalized vectors, so similarity is a dot product from about 0
to 1. Phrases are embedded with their blanks removed, since otherwise any two
short fill-in-the-blank clues look alike. Each text is embedded on its own:
in a batch, its vector shifts with whatever else is in the batch.

Each past clue is tried two ways. The guess is `yes` as soon as one passes:

**Word by word.** Every content word of the past clue needs a counterpart in
the guess: the same stem, a one-letter typo (words of 5+ letters), or a word
the model scores at least `WORD` (0.8) against it. Words with digits only
match by stem or typo. The guess may then add up to two words of its own, but
only if every counterpart matched by stem or typo. Once any counterpart is
only a near-synonym, it may add none. A one-word past clue takes no
near-synonyms at all, since a lone word sits near everything in its category
("blue" vs "Colour"). The whole phrase must also score at least `LEX_MIN`
(0.7). So:

- "Twisty letter" matches "Letter": a stem match plus one extra word.
- "Mom's husband" matches "Mom's spouse": a near-synonym with no extra words.
- "vocal play" doesn't match "\_\_\_ singing": "vocal" is only a near-synonym
  for "singing", and "play" is extra.

**Whole phrase.** The guess scores at least `YES` (0.8) against the past clue,
or `YES_ONE_WORD` (0.86) if the guess has a single content word, since a lone
word sits near its category ("guitar" vs "Instrument").

**Blanks.** A past clue with a blank only matches a guess that has one too.
Without the blank, "\_\_\_ singing" is just "singing", which is far looser than
the original clue.

If nothing passes, the guess is `close` when its best whole-phrase score is at
least `CLOSE` (0.7) or it covers at least half of some past clue's words.
Otherwise it's `no`.

### 4. Which past clues are compared

Answers can have over a hundred past clues, so the model checks run first on
the `WARM` (40) most common ones, plus any rarer clue whose words the guess
covers by stem alone. Only if none of them gives `yes` is the guess compared
with all of them. While an entry stays selected, the page embeds its past
clues 40 at a time in the background, so a guess usually only needs its own
words embedded.

## Minis

`scripts/build-clueward-minis.js` fills 5×5 grids with answers that have at
least 12 past clues, and gives each entry its answer's most common past clue.

Minis have about as many name clues as full puzzles. A name clue is one about a
specific person, real, fictional or mythological: the clue names them ("Actor
Wallach") or the answer is them ("Famous duelist" for BURR). Places, brands
and titles don't count. Answers clued by name, like ANITA ("Singer Baker"), are
vowel-heavy and cross easily. When the fill picked candidates uniformly, the
minis had nearly twice the name clues of full puzzles. So the build:

1. Scores each answer's name share: the fraction of its past clues with a
   capitalized word after the first, not counting all-caps abbreviations.
   ANITA scores 0.78, ERIE 0.52, ROSE 0.43 and EYE 0.04.
2. Picks each fill candidate with weight (1 − share)², so ANITA is about 1/20
   as likely as an answer with no name clues.
3. Allows at most `MAX_NAMES` (3) answers in a grid with a share of at least
   `NAME_SHARE` (0.5).

| Name clues          | Hand count of 200 random clues | Automatic count of every clue |
| ------------------- | ------------------------------ | ----------------------------- |
| Full NYT puzzles    | 13.5%                          | 11.5%                         |
| Minis, uniform fill | 24.5%                          | 15.3%                         |
| Minis now           | 14.5%                          | 11.3%                         |

The automatic count isn't in the repo. It combines spaCy's English entity model
with name words mined from past clues, so it undercounts, but equally in full
puzzles and minis. The weight and cap were chosen by rebuilding with several
settings and three seeds each, and taking the one whose minis averaged closest
to full puzzles (11.6% against 11.5%). Name share is a proxy: it also counts
places, so it is only used to steer the fill, not to measure it.

A rebuild with new settings or past clues changes every mini, so bump `DATA` in
`index.html` with it.

## Midis

Midis sit between the minis and full puzzles: 9×9 grids of 30 to 32 entries,
three to eight letters long. They are filled and clued like the minis, except:

- Answers of seven or eight letters need only 8 past clues, since long answers run less
  often.
- A grid takes at most 7 answers with a name share of 0.5 or more. Over the
  whole set the average name share is 0.23, the same as the minis.
- A three-letter answer can appear in up to 20 midis and a longer one in up to
  8, against 6 for the minis, since a midi takes about 14 three-letter answers.
- A grid never has both a word and its plural.
- A fill is abandoned after 300 steps rather than 4,000. Most fills that work
  are quick, so starting over beats backtracking.

The midis take about 12 minutes to build and the minis about a minute and a half.
To build one set without touching the other, name it:

```sh
node scripts/build-clueward-minis.js path/to/vocab.txt midis
```

## Testing

`make clueward-test` judges every case in `scripts/clueward-matcher-cases.json`
with `matcher.js` and the same model in Node, and fails if any is judged the
wrong way. It needs a one-time install, and downloads the model on its first
run, so it isn't part of `make check`:

```sh
npm install --no-save --no-package-lock @huggingface/transformers@3.7.5
make clueward-test
```

Each case has an answer, a guess and `want`: `yes` if it should be accepted,
`no` if it shouldn't (`close` is fine). `why` records where the case came from.
`held: true` marks a real past clue, judged against the rest of its answer's
clues. `known` marks a wrong call that was kept because fixing it would cost
more real clues. Those are reported but don't fail the run, and the test says
when one starts passing.

When a guess is judged wrongly in the game, add it as a case before changing
anything. `bench.html` shows why it was judged that way. The browser console
logs the best whole-phrase score for each guess (`match "…" ~ ANSWER: "…"
0.000`), but not for guesses accepted word by word.
Node's scores can differ from the browser's in the third decimal.

A change to the rules or thresholds should also be checked against real clues,
not just the cases. Hold out one past clue from each of a few hundred answers,
then count how many pass and how many come back close when judged against the
rest of their answer's clues. Also count how many pass when judged against
other answers' clues. As of the last change, about 45% of held-out clues
passed, 29% came back close, and 3 of 1,600 passed against the wrong answer.

## History

- **[`c82db9ca`](https://github.com/rjayasin/rjayasin.github.io/commit/c82db9ca)**: blanks are removed before embedding, because "Alfa \_\_\_" and
  other short fill-in-the-blank clues were matching any guess with a blank.
- **[#258](https://github.com/rjayasin/rjayasin.github.io/pull/258)**: "Nixons successor" was accepted for REAGAN. A temporary probe page
  scored 20 probe guesses and held-out clues across 70 threshold combinations
  in the browser. Those probe guesses are now in the test cases.
- **[#259](https://github.com/rjayasin/rjayasin.github.io/pull/259)**: `YES` went from 0.78 to 0.8, since "Nixons successor" scored 0.775
  against "Carter's successor". Real clues passing went from 49% to 45%.
  Raising `WORD` changed none of the probes, so it stayed at 0.8. "Obama's
  predecessor" (CARTER) and "Jefferson's successor" (ADAMS) are still accepted
  on purpose.
- **[`2b83a791`](https://github.com/rjayasin/rjayasin.github.io/commit/2b83a791)**: "vocal play" was accepted for SCAT through "\_\_\_ singing".
  This added the rule against both swapping in near-synonyms and adding words,
  and the blank rule. Of 400 held-out clues, one went from passing to close:
  "Prefix for Norman or Saxon" (ANGLO), which had matched "\_\_\_-Saxon".
- "White and black mixed together" was accepted for GREY through "Colour":
  "black" was a near-synonym for "colour", and a guess that covered every
  word of the past clue scored as a full match however many words it added.
  Now it can't, and a one-word past clue takes no near-synonyms, so "Blue"
  no longer matches "Colour" either. Of 600 held-out clues, three went from
  passing to close: "Entryway" (ACCESS, through "Entry"), a long UTZ clue that
  had only covered "Snack food brand" by the same bug, and one that flips
  either way between runs.
- "sandwich" was accepted for HAM in the game but came back close on
  `bench.html`. Texts were embedded in batches of 32, and a text's vector
  depended on the rest of its batch: "sandwich" against "Sandwich meat"
  scored 0.840 alone, 0.852 as a pair and 0.856 in a batch of eight, either
  side of `YES_ONE_WORD`. Texts are now embedded one at a time, which takes
  about 15% longer. Scores in the test cases moved by up to 0.011, and all
  still pass.
- "\_\_\_-Loompa (chocolate factory dwarf)" was refused for OOMPA as giving
  the answer away, since any run of letters counted, even across words
  ("doctoral student" for ORALS) or in the token for a blank ("\_\_\_-length"
  for ANKLE). 40 real past clues were refused that way. Now only whole words can
  spell the answer together, and anything short of the answer itself is fine if
  a past clue says it too. 12 past clues that contain the answer as a word are
  still refused.
