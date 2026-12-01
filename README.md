# rubiks-cube-solver-01-run-20261129

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/IlhamBTG22/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/IlhamBTG22/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

Entry for the [make.fun rubiks-cube-solver-01-run-20261129 bounty](https://make.fun/c/rubiks-cube-solver-01-run-20261129): a Rubik's Cube solver that answers 10 scrambled cubes per run with short half-turn-metric solutions.

`main.ts` is a from-scratch implementation of Kociemba's two-phase algorithm: phase 1 drives the cube into the G1 subgroup (twist/flip/slice coordinates, BFS pruning tables generated at startup), phase 2 solves inside G1 optimally for each phase-1 prefix, and the inverse cube is solved as a second view — the shorter solution wins. The search budgets nodes, never the clock, so runs are deterministic.

Run locally on the kit's practice set:

```
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
