---
name: decision-record
description: Write a short decision note in docs/decisions/ whenever you choose between real alternatives - a library, a protocol shape, a storage choice, a performance trade-off. Use before or right after making such a choice.
---

# Decision records

Reviewers of this repo read the decisions as closely as the code. Every real choice gets a
note, including what we gave up.

## When

- Choosing a library, framework or tool over another.
- Choosing a data shape, protocol or storage location.
- Accepting a cost (bundle size, complexity, performance) for a benefit.
- Not when there was no real alternative.

## Where and how

`docs/decisions/NNNN-short-kebab-title.md`, numbered in order. Add a line for it to
`docs/decisions/README.md`. Keep it to about one page.

```markdown
# NNNN. Title as a decision ("Subscribe to prices by symbol")

Status: accepted | superseded by NNNN · Date: YYYY-MM-DD

## Context
What problem, what constraints, what we knew.

## Options
- A. ...
- B. ...

## Decision
B, in one sentence.

## Trade-offs
| | A | B |
|---|---|---|
| ... | ... | ... |

What we give up, plainly.

## When to revisit
The condition that would change the answer.

## Evidence
Measurements, links, benchmarks. "To be measured" is allowed; fill it in later.
```
