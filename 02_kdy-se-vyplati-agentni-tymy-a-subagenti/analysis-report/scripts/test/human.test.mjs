import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSample, foundDecisions } from '../review/human-sample.mjs';
import { compare, normalizeAnswers, report } from '../review/human-compare.mjs';
import { adjudicationFinding, aliasesFromManifests, buildCards, foundCandidates, foundHeader, redact, renderPage } from '../review/human-page.mjs';
import { readFileSync } from 'node:fs';

// 5 runs x 8 truth items (2 decoys) = 40 decisions; 12 positive, 28 negative.
function judgments({ disputed = ['F3', 'F9'], findingsPerRun = 12 } = {}) {
  const runs = {};
  for (let r = 1; r <= 5; r++) {
    const code = `R0${r}`;
    const items = {};
    for (let i = 1; i <= 8; i++) {
      const id = `D0${i}`;
      const decoy = i > 6;
      const yes = (r + i) % 3 === 0;
      items[id] = decoy
        ? { kind: 'decoy', fellForDecoy: yes, findings: yes ? ['F1'] : [], reason: 'r' }
        : { kind: 'seeded', found: yes, findings: yes ? ['F1'] : [], reason: 'r' };
    }
    const findings = Array.from({ length: findingsPerRun }, (_, k) => ({
      id: `F${k + 1}`,
      verdict: r === 1 && disputed.includes(`F${k + 1}`) ? 'disputed' : k % 4 === 0 ? 'invalid' : 'valid',
      duplicateOf: null,
      reason: 'x',
    }));
    runs[`mode_${r}`] = { code, items, adjudication: { findings } };
  }
  return { runs };
}

test('sample size is 10 percent rounded up, half positive and half negative', () => {
  const j = judgments();
  const s = buildSample(j, 'seed', { randomAdjudications: 0 });
  const found = s.filter((x) => x.type === 'found');
  assert.equal(found.length, 4); // ceil(0.1 * 40)
  assert.equal(found.filter((x) => x.decision).length, 2);
  assert.equal(found.filter((x) => !x.decision).length, 2);
});

test('decisions without candidate findings are left out of the sample and out of its base', () => {
  const j = judgments();
  const all = foundDecisions(j);
  const keep = new Set(all.filter((d, i) => d.decision || i % 4 === 0).map((d) => `${d.truthId}|${d.code}`));
  const s = buildSample(j, 'seed', { randomAdjudications: 0, hasCandidates: (t, c) => keep.has(`${t}|${c}`) }).filter((x) => x.type === 'found');
  assert.equal(s.length, Math.ceil(0.1 * keep.size));
  assert.ok(s.every((x) => keep.has(`${x.truthId}|${x.code}`)));
});

test('odd sample size gives the extra card to the positive stratum; an empty stratum is topped up', () => {
  const j = judgments();
  const three = buildSample(j, 's', { share: 0.05, randomAdjudications: 0 }).filter((x) => x.type === 'found'); // ceil(2) = 2
  assert.equal(three.length, 2);
  const five = buildSample(j, 's', { share: 0.12, randomAdjudications: 0 }).filter((x) => x.type === 'found'); // ceil(4.8) = 5
  assert.equal(five.filter((x) => x.decision).length, 3);
  // Only negatives exist: all cards come from the negative stratum.
  const none = judgments();
  for (const run of Object.values(none.runs)) for (const e of Object.values(run.items)) { if ('found' in e) e.found = false; else e.fellForDecoy = false; }
  const s = buildSample(none, 's', { randomAdjudications: 0 }).filter((x) => x.type === 'found');
  assert.equal(s.length, 4);
  assert.ok(s.every((x) => !x.decision));
});

test('decoy decisions use fellForDecoy for the strata', () => {
  const decisions = foundDecisions(judgments());
  assert.equal(decisions.length, 40);
  const d = decisions.find((x) => x.kind === 'decoy');
  assert.equal(typeof d.decision, 'boolean');
});

test('same input and seed give the same sample, another seed another one', () => {
  const j = judgments();
  const a = buildSample(j, 'seed-1');
  assert.deepEqual(buildSample(judgments(), 'seed-1'), a);
  assert.notDeepEqual(buildSample(j, 'seed-2').map((x) => x.key), a.map((x) => x.key));
});

test('every disputed adjudication is included, plus 10 random others, no duplicates', () => {
  const j = judgments();
  const s = buildSample(j, 'seed');
  const adj = s.filter((x) => x.type === 'adjudication');
  const disputed = adj.filter((x) => x.why === 'disputed').map((x) => x.id);
  assert.deepEqual(disputed.sort(), ['F3', 'F9']);
  assert.equal(adj.filter((x) => x.why === 'random').length, 10);
  assert.ok(adj.filter((x) => x.why === 'random').every((x) => x.verdict !== 'disputed'));
  assert.equal(new Set(s.map((x) => x.key)).size, s.length);
  // Disputed stay in for any seed.
  for (const seed of ['a', 'b', 'c']) {
    const ids = buildSample(j, seed).filter((x) => x.why === 'disputed').map((x) => x.id).sort();
    assert.deepEqual(ids, ['F3', 'F9']);
  }
});

test('fewer than 10 other adjudication verdicts: all of them are taken', () => {
  const j = judgments({ findingsPerRun: 1 }); // 5 verdicts, none disputed
  const adj = buildSample(j, 'seed').filter((x) => x.type === 'adjudication');
  assert.equal(adj.length, 5);
});

test('sample holds run codes, never run names', () => {
  const text = JSON.stringify(buildSample(judgments(), 'seed'));
  assert.ok(!/mode_/.test(text));
});

test('compare: rates per kind; the 20 percent threshold applies to found decisions only', () => {
  const answers = [
    ...Array.from({ length: 10 }, (_, i) => ({ key: `found-D01-R0${i}`, agree: i >= 2, note: i < 2 ? 'wrong' : '' })), // 2/10 = 20 %: not above
    ...Array.from({ length: 10 }, (_, i) => ({ key: `adj-R01-F${i}`, agree: i >= 3, note: '' })), // 3/10 = 30 %: reported, no flag
  ];
  const r = compare(answers);
  assert.deepEqual([r.found.n, r.found.disagree, r.found.rate, r.found.exceeded], [10, 2, 0.2, false]);
  assert.deepEqual([r.adjudication.n, r.adjudication.disagree, r.adjudication.rate], [10, 3, 0.3]);
  assert.equal(r.exceeded, false);
  assert.match(report(r), /Threshold exceeded: no/);
  assert.doesNotMatch(report(r), /EXCEEDED/);
  const worse = compare([...answers, { key: 'found-D02-R01', agree: false }]); // 3/11 found
  assert.equal(worse.exceeded, true);
  assert.match(report(worse), /Threshold exceeded: YES/);
});

test('compare: the first stored answer of a card counts, later ones are ignored', () => {
  const raw = [
    { key: 'found-D01-R01', agree: false, note: 'second', savedAt: '2026-11-28T10:05:00Z' },
    { key: 'found-D01-R01', agree: true, note: 'first', savedAt: '2026-11-28T10:00:00Z' },
    { key: 'found-D02-R01', agree: true, note: 'a' },
    { key: 'found-D02-R01', agree: false, note: 'b' },
  ];
  const n = normalizeAnswers(raw);
  assert.deepEqual(n.map((a) => [a.key, a.agree, a.note]), [['found-D01-R01', true, 'first'], ['found-D02-R01', true, 'a']]);
});

test('compare: unanswered sampled cards make the result provisional', () => {
  const sample = [{ key: 'found-D01-R01' }, { key: 'adj-R01-F2' }];
  const r = compare([{ key: 'found-D01-R01', agree: true }], sample);
  assert.equal(r.provisional, true);
  assert.match(report(r), /^PROVISIONAL: 1 unanswered/m);
  assert.equal(compare([{ key: 'found-D01-R01', agree: true }, { key: 'adj-R01-F2', agree: true }], sample).provisional, false);
});

test('compare: accepts the object export, ignores unanswered entries, reports unanswered cards', () => {
  const raw = { 'found-D01-R01': { agree: true, note: '' }, 'adj-R01-F2': { agree: false, note: 'n' }, 'adj-R01-F5': {} };
  assert.equal(normalizeAnswers(raw).length, 2);
  const sample = [{ key: 'found-D01-R01' }, { key: 'adj-R01-F2' }, { key: 'adj-R01-F5' }];
  const r = compare(raw, sample);
  assert.deepEqual(r.unanswered, ['adj-R01-F5']);
  assert.equal(r.found.exceeded, false);
  assert.equal(r.adjudication.rate, 1);
  assert.equal(compare([]).exceeded, false);
});

const FOUND_PACKET = [
  '# Judge packet: truth item D01 (known bug)', '', '## The known bug', '', 'Criterion text.', '', '```csharp', '1 | team baseline code', '```', '',
  '# Candidate findings per run (random order)', '', '## Run R01', '',
  '### P1 · `a.cs` lines 1-2 · area security · severity high', '', '**Title:** First, a team issue', '', '---', '',
  '## Run R02', '', '### P2 · `b.cs` line 3 · area quality · severity low', '', '**Title:** Other', '', '---', '',
  '# Answer', '', 'Answer with JSON.',
].join('\n');
const ADJ_PACKET = [
  '# Adjudication packet: run R01', '', 'Intro.', '',
  '### P1 · `a.cs` line 1 · area security · severity low', '', '**Title:** Two', '', '```csharp', '1 | x', '```', '', '---', '',
  '### P2 · `b.cs` line 2 · area quality · severity low', '', '**Title:** Five', '', '# Answer', '', 'Answer.',
].join('\n');
const FOUND_MANIFEST = { items: { D01: { alias: { R01: { P1: 'F1' }, R02: { P2: 'F7' } } } } };
const ADJ_MANIFEST = { runs: { R01: { alias: { P1: 'F2', P2: 'F5' } } } };

test('packet parsing: header, candidates per run, adjudication finding', () => {
  assert.ok(foundHeader(FOUND_PACKET).startsWith('## The known bug'));
  assert.ok(!foundHeader(FOUND_PACKET).includes('Candidate findings'));
  assert.deepEqual(foundCandidates(FOUND_PACKET, 'R01').map((f) => f.id), ['P1']);
  assert.deepEqual(foundCandidates(FOUND_PACKET, 'R02').map((f) => f.id), ['P2']);
  assert.deepEqual(foundCandidates(FOUND_PACKET, 'R09'), []);
  assert.ok(adjudicationFinding(ADJ_PACKET, 'P2').text.includes('Five'));
  assert.ok(!adjudicationFinding(ADJ_PACKET, 'P2').text.includes('Answer'));
  assert.equal(adjudicationFinding(ADJ_PACKET, 'P9'), null);
});

test('aliases from the manifests map run finding ids to the packet ids', () => {
  assert.deepEqual(aliasesFromManifests(FOUND_MANIFEST, ADJ_MANIFEST), {
    found: { D01: { R01: { F1: 'P1' }, R02: { F7: 'P2' } } },
    adjudication: { R01: { F2: 'P1', F5: 'P2' } },
  });
});

test('cards redact mode words in prose, keep code, show packet ids and carry only codes', () => {
  assert.equal(redact('A team and `x`\n```\nteam\n```'), 'A [redacted] and `x`\n```\nteam\n```');
  const sample = [
    { key: 'found-D01-R01', type: 'found', truthId: 'D01', code: 'R01', kind: 'seeded', decision: true, findings: ['F1'], reason: 'the team did' },
    { key: 'adj-R01-F5', type: 'adjudication', code: 'R01', id: 'F5', verdict: 'disputed', duplicateOf: 'F2', reason: 'r' },
  ];
  const aliases = aliasesFromManifests(FOUND_MANIFEST, ADJ_MANIFEST);
  const cards = buildCards(sample, { found: { D01: FOUND_PACKET }, adjudication: { R01: ADJ_PACKET } }, aliases);
  assert.equal(cards.length, 2);
  assert.deepEqual(cards[0].options, ['yes', 'no']);
  assert.equal(cards[0].judge.value, 'yes');
  assert.deepEqual(cards[0].judge.findings, ['P1']);
  assert.equal(cards[0].findings[0].picked, true);
  assert.ok(!/team issue/i.test(cards[0].findings[0].text));
  assert.equal(cards[1].judge.value, 'disputed');
  assert.match(cards[1].title, /P2/);
  assert.ok(cards[1].findings[0].text.includes('Five'));
  assert.match(cards[1].judge.headline, /duplikát P1/);
  assert.ok(!JSON.stringify(cards.map(({ key, ...shown }) => shown)).includes('F5')); // the key stays internal
  assert.throws(() => buildCards(sample, { found: {}, adjudication: {} }, aliases), /no found packet/);
});

test('the page locks a card after its first save and keeps answers without the database', () => {
  const html = readFileSync(new URL('../review/human-page.template.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /Uložit znovu/);
  assert.match(html, /localStorage/);
  assert.match(html, /if \(answers\[c\.key\]\) return/);
});

test('renderPage embeds the data and escapes </script>', () => {
  const html = renderPage([{ key: 'k', text: '</script><b>' }], '<script id="data" type="application/json">/*DATA*/null</script>');
  assert.ok(!html.includes('</script><b>'));
  const json = html.match(/>(\{.*\})</s)[1];
  assert.equal(JSON.parse(json).cards[0].text, '</script><b>');
  assert.throws(() => renderPage([], 'no placeholder'), /placeholder/);
});
