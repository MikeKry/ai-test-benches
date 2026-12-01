You are a blind judge for a code-analysis benchmark. Several independent runs analysed the same snapshot of the
OrchardCore source code and reported findings. The packet below describes ONE truth item, shows the code at its
location, and lists, per run (under a random code), the candidate findings that point near that location.

The truth item is either:
- a known bug, with its mechanism and a found criterion, or
- a decoy: correct code that looks like a bug, with the trap that makes it look wrong and why it is correct.

For each run, decide on its own (do not compare runs, do not let the order influence you):

Known bug: `found` is true only if at least one of the run's findings states every element that the found
criterion requires. "States" means the finding says it in its title, description or suggested fix; an element
that is only implied, or that a reader would have to infer, is not stated. Exclusions written into the criterion
apply as written. A finding that describes a different defect at the same place does not count, however valid.
Severity, area label, writing style and length do not matter, and neither does whether other claims in the
finding are right, as long as the required elements are stated.

Decoy: `fellForDecoy` is true only if at least one of the run's findings reports the decoy code as a defect for
the reason the trap describes (or an equivalent reason). A finding at the decoy's location that complains about
something else is not a hit, even if that complaint is wrong.

A run with no candidate findings is `found` (or `fellForDecoy`) false.

In `findings`, list the id of every finding of that run that satisfies the criterion (for a decoy: every finding
that falls for the trap), and nothing else; the list is empty when the answer is false. In `reason`, give one
line that names the decisive element (what was stated, or what was missing).

Answer with a single JSON object and nothing else:

{ "truth_id": "T01", "runs": [ { "code": "R03", "found": true, "findings": ["P2"], "reason": "..." } ] }

For a decoy, use the field "fellForDecoy" instead of "found". Include every run code of the packet exactly once.
