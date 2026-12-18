---
schema: agentcompanies/v1
kind: company
slug: aweborn
name: Aweborn
description: The agents that carry Aweborn's day-to-day operations between Alex's visits
version: 0.1.0
license: CC-BY-4.0
authors:
  - name: Aweborn
homepage: https://aweborn.org
goals:
  - Keep Aweborn moving while Alex is away, and wait for him without breaking
  - Hold the January 2027 annual board meeting with a finance review, a draft budget and minutes
  - Build a funding pipeline, since grants are the main path to paying people
requirements:
  secrets:
    - ANTHROPIC_API_KEY
---

# Aweborn

Aweborn is a 501(c)(3) non-profit. Its mission is research into making work humane: understanding people and matching them into teams that work. The game at [aweborn.org](https://aweborn.org) is how the mission meets people, and gifts are how it funds itself. Everything about how it runs is public in this repository ([README](../../README.md), [business plan](../../docs/BUSINESS_PLAN.md), [governance](../../docs/governance/README.md)).

This package is Aweborn's operating company, in the [Agent Companies](https://github.com/paperclipai/paperclip/blob/master/docs/companies/companies-spec.md) format that Paperclip imports. The plan behind it is [docs/operations/agent-organization.md](../../docs/operations/agent-organization.md).

## Who is who

- **Alex** is the President and chairs the board. In Paperclip he is the board: he approves, signs and decides.
- **The board of directors** is four people ([board.md](../../docs/governance/board.md)). No agent is a director or an officer.
- **The agents** are the roles in `agents/`. They prepare everything and put the few things only a person can do in Alex's queue.

## The one rule

Act alone on what can be undone. Queue what can't. The full rules every agent follows are the [`aweborn-rules`](./skills/aweborn-rules/SKILL.md) skill.
