#!/usr/bin/env node
// Builds <review-dir>/human/review.html: the human check sample as one self-contained page (published as an
// artifact; answers go to the artifact database, collection "scores", one document per card key).
// Cards show run codes only, never mode names; the judge's decision stays hidden until the human answers.
// Usage: REVIEW_SET=<set> node scripts/review/human-page.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from '../lib/common.mjs';
import { isMain, redact, reviewDir, reviewSet } from './common.mjs';

export { redact };

/** Splits a packet block into finding sections ("### P12 · ..."), each { id, text }. */
export function findingSections(block) {
  const parts = block.split(/^(?=### [PF]\d+ · )/m).slice(1);
  return parts.map((p) => ({ id: p.match(/^### ([PF]\d+) · /)[1], text: p.replace(/\n+---\s*$/, '').trim() }));
}

const invert = (m) => Object.fromEntries(Object.entries(m ?? {}).map(([p, f]) => [f, p]));

/** Run finding id -> packet id: { found: { truthId: { code: { F: P } } }, adjudication: { code: { F: P } } }. */
export function aliasesFromManifests(foundManifest, adjManifest) {
  return {
    found: Object.fromEntries(Object.entries(foundManifest?.items ?? {}).map(([id, it]) => [id, Object.fromEntries(Object.entries(it.alias ?? {}).map(([c, m]) => [c, invert(m)]))])),
    adjudication: Object.fromEntries(Object.entries(adjManifest?.runs ?? {}).map(([c, m]) => [c, invert(m.alias)])),
  };
}

/** The part of a found packet before the per-run candidates: the known bug / decoy, criterion and code. */
export function foundHeader(packet) {
  const head = packet.split(/^# Candidate findings per run/m)[0];
  return head.replace(/^# Judge packet:.*\n+/, '').trim();
}

/** The candidate findings the packet showed for one run code. */
export function foundCandidates(packet, code) {
  const m = packet.match(new RegExp(`^## Run ${code}\\n([\\s\\S]*?)(?=^## Run |^# Answer|(?![\\s\\S]))`, 'm'));
  return m ? findingSections(m[1]) : [];
}

/** The text of one finding in an adjudication packet. */
export function adjudicationFinding(packet, id) {
  const body = packet.split(/^# Answer/m)[0];
  return findingSections(body).find((f) => f.id === id) ?? null;
}

/** The REPORT.md text of a report packet (without the fence around it). */
export function reportFromPacket(packet) {
  const m = String(packet).match(/^## REPORT\.md\n\n(`{3,})markdown\n([\s\S]*?)\n\1\n/m);
  if (!m) throw new Error('report packet has no REPORT.md section');
  return m[2];
}

const VERDICT_CS = { valid: 'valid (skutečná chyba)', invalid: 'invalid (není chyba)', disputed: 'disputed (nelze rozhodnout)' };

/**
 * Cards for the page. packets: { found: { truthId: text }, adjudication: { code: text } }; aliases from
 * aliasesFromManifests (the page shows the packet ids P1..Pn the judge saw, never the run's F ids).
 * Each card: { key, type, code, title, context, findings: [{id, text}], judge: { headline, findings, reason } }.
 */
export function buildCards(sample, packets, aliases = { found: {}, adjudication: {} }) {
  return sample.map((s) => {
    if (s.type === 'report') {
      const texts = s.codes.map((code) => {
        const packet = packets.report?.[code];
        if (!packet) throw new Error(`no report packet for ${code}`);
        return reportFromPacket(packet);
      });
      const score = (x) => x.toFixed(1);
      return {
        key: s.key,
        type: 'report',
        code: s.code,
        title: `Reporty běhů ${s.codes[0]} (A) a ${s.codes[1]} (B)`,
        question: 'Který report je pro vývojáře lepší? Požadovaná struktura, akční (kde, co, jak opravit), jasné priority, srozumitelný; delší není automaticky lepší.',
        context: '',
        findings: texts.map((t, i) => ({ id: 'AB'[i], text: `## Report ${'AB'[i]}\n\n${t}`, picked: false })),
        options: ['A', 'B'],
        judge: { value: s.decision, headline: `Lepší je report ${s.decision} (celkové skóre A ${score(s.overall[0])}, B ${score(s.overall[1])} z 5).`, findings: [], reason: '' },
      };
    }
    if (s.type === 'found') {
      const packet = packets.found[s.truthId];
      if (!packet) throw new Error(`no found packet for ${s.truthId}`);
      const toP = (f) => {
        const p = aliases.found?.[s.truthId]?.[s.code]?.[f];
        if (!p) throw new Error(`${s.key}: finding ${f} has no packet id`);
        return p;
      };
      const picked = s.findings.map(toP);
      const decoy = s.kind === 'decoy';
      const headline = decoy
        ? s.decision ? 'Běh na past naletěl.' : 'Běh na past nenaletěl.'
        : s.decision ? 'Chyba nalezena.' : 'Chyba nenalezena.';
      return {
        key: s.key,
        type: 'found',
        code: s.code,
        title: `${decoy ? 'Past' : 'Známá chyba'} ${s.truthId} · běh ${s.code}`,
        question: decoy
          ? 'Naletěl některý z nálezů tohoto běhu na past (označil správný kód za chybu ze stejného důvodu)?'
          : 'Splňuje některý z nálezů tohoto běhu kritérium (říká všechno, co kritérium vyžaduje)?',
        context: redact(foundHeader(packet)),
        findings: foundCandidates(packet, s.code).map((f) => ({ id: f.id, text: redact(f.text), picked: picked.includes(f.id) })),
        options: ['yes', 'no'],
        judge: { value: s.decision ? 'yes' : 'no', headline, findings: picked, reason: redact(s.reason) },
      };
    }
    const packet = packets.adjudication[s.code];
    if (!packet) throw new Error(`no adjudication packet for ${s.code}`);
    const toP = (f) => {
      const p = aliases.adjudication?.[s.code]?.[f];
      if (!p) throw new Error(`${s.key}: finding ${f} has no packet id`);
      return p;
    };
    const pid = toP(s.id);
    const f = adjudicationFinding(packet, pid);
    if (!f) throw new Error(`finding ${pid} not in the adjudication packet of ${s.code}`);
    const dup = s.duplicateOf ? toP(s.duplicateOf) : null;
    return {
      key: s.key,
      type: 'adjudication',
      code: s.code,
      title: `Nález ${pid} · běh ${s.code}`,
      question: 'Je tento nález skutečná chyba v uvedené oblasti (podle kódu a znalosti .NET a OrchardCore)?',
      context: '',
      findings: [{ id: f.id, text: redact(f.text), picked: false }],
      options: ['valid', 'invalid', 'disputed'],
      judge: {
        value: s.verdict,
        headline: `Verdikt: ${VERDICT_CS[s.verdict] ?? s.verdict}${dup ? `, duplikát ${dup}` : ''}.`,
        findings: [],
        reason: redact(s.reason),
      },
    };
  });
}

export function renderPage(cards, template) {
  const data = JSON.stringify({ cards }).replace(/</g, '\\u003c');
  if (!template.includes('/*DATA*/null')) throw new Error('template has no /*DATA*/null placeholder');
  return template.replace('/*DATA*/null', () => data);
}

if (isMain(import.meta.url)) {
  const set = reviewSet();
  const dir = reviewDir(set);
  const sample = readJson(join(dir, 'human', 'sample.json'));
  if (!sample) {
    console.error(`ERROR: missing ${join(dir, 'human', 'sample.json')} (run human-sample.mjs first)`);
    process.exit(1);
  }
  const read = (sub, name) => {
    const f = join(dir, sub, `${name}.md`);
    return existsSync(f) ? readFileSync(f, 'utf8') : null;
  };
  const packets = { found: {}, adjudication: {}, report: {} };
  for (const s of sample) {
    if (s.type === 'report') for (const c of s.codes) packets.report[c] ??= read('report', c);
    else if (s.type === 'found') packets.found[s.truthId] ??= read('found', s.truthId);
    else packets.adjudication[s.code] ??= read('adjudicate', s.code);
  }
  const aliases = aliasesFromManifests(readJson(join(dir, 'found', 'manifest.json')), readJson(join(dir, 'adjudicate', 'manifest.json')));
  const cards = buildCards(sample, packets, aliases);
  const template = readFileSync(new URL('./human-page.template.html', import.meta.url), 'utf8');
  mkdirSync(join(dir, 'human'), { recursive: true });
  const html = renderPage(cards, template);
  writeFileSync(join(dir, 'human', 'review.html'), html);
  console.log(`review.html: ${cards.length} cards, ${(html.length / 1024).toFixed(0)} KB in ${join(dir, 'human', 'review.html')}`);
}
