# Can game telemetry show how people cooperate, and would it help at work?

**2026-12-24. A literature review for grants, conference submissions and the mission grill.** It covers games as research instruments, team dynamics, flatter organizations and burnout, with the evidence against Aweborn's thesis kept in. A paper marked *(not read in full)* was reachable only as an abstract, a summary or an earlier version.

## The answer

Telemetry from a shared game can measure how teams cooperate, and team-level measures do predict team results, but weakly. This review found no study showing that cooperation patterns in game telemetry predict how the same people work together in a job; the nearest work tests individuals in purpose-built hiring games, or compares teams' play with surveys taken around the game. That missing link is Aweborn's best research question and its weakest claim, so it should be presented as the thing being tested.

The workplace half of the thesis needs narrowing. Hierarchy does slightly hurt team performance on average, but flat organizations have their own documented failures, and the burnout evidence points at workload, control, support and fairness more than at the shape of the org chart. "Give teams control over their work and a load they can carry" is well supported. "Replace hierarchy and burnout goes away" is not.

| Claim | Where it stands | Wording that survives a reviewer |
|---|---|---|
| Games produce valid data on team behaviour | Supported inside the game | "Game logs record team behaviour directly and at scale" |
| Team process in a game predicts success | Supported, small effects | "Team-level measures add a little to predicting results" |
| Game behaviour carries over to work | One self-report study; none found that uses team telemetry | "We test whether it carries over" |
| Hierarchy hurts teams | Small average effect, depends on conditions | "On average slightly harmful, mostly through conflict" |
| Flatter organizations reduce burnout | Survey associations only; case studies point both ways | "Control and support are linked to less exhaustion" |
| Changing the organization reduces burnout | Supported, modest, low-certainty evidence | "Participatory changes modestly reduce exhaustion" |

## Games as research instruments

### What telemetry captures

Team-level measures add to the prediction of winning, but the gain is small. Teammates' history of winning together is the cleaner case: it comes from match records and was tested alongside individual skill. It improved prediction in four professional sports and in *Dota 2*, where explained variance rose from 0.9% to 2.3% ([Mukherjee 2018](https://doi.org/10.1038/s41562-018-0460-y)). A second result is often quoted beside it and is not telemetry: 248 established *League of Legends* teams took a one-hour collective intelligence test outside the game, and their score predicted the teams' rating at the time and six months later (standardized β of .14 and .15), adding about two percentage points of explained variance. The controls were individual and team play time, not skill ([Kim 2017](https://doi.org/10.1145/2998181.2998185)).

Who supports whom also tracks success in long-lived game teams, with a warning attached. Across alliances in the strategy game *Travian*, taking part in mutual support correlated with performance at .67 to .84 within size bands, yet team size alone correlated at .76, and the link between communication density and performance changed sign when sizes were pooled ([Müller 2023](https://doi.org/10.1371/journal.pone.0281114)). Any Aweborn analysis that does not separate team size will mislead.

Very large effects in this field deserve suspicion. A preprint on 31,055 *League of Legends* matches reports that teams with cooperative assist patterns won about 90% of games and that team metrics classify winners with 87% accuracy ([Caldeira 2025, preprint](https://arxiv.org/abs/2506.02706)). Assists are recorded in the same match whose result is being predicted, and winning teams get more kills to assist, so our reading is that part of this is the outcome predicting itself. Aweborn should measure behaviour before the outcome, or in one match to predict the next.

### Whether play reflects the person

Play carries a real but moderate signal about the player. Models built from the logs, social network and character names of 1,040 *World of Warcraft* players matched their personality questionnaires at correlations generally above .35, with names and text contributing more than behaviour did ([Shen 2012](https://doi.org/10.1007/978-3-642-31454-4_22)). Generosity in small-stakes economic games is fairly consistent from game to game and correlated at .36 over about four months ([Peysakhovich 2014](https://doi.org/10.1038/ncomms5939)).

The one direct comparison of play with work that turned up is encouraging and thin. Among 355 *World of Warcraft* players, helpful and harmful behaviour in the game correlated moderately with the same behaviour at work, but both sides were self-reported by the same person ([Short 2019](https://doi.org/10.1386/jgvw.11.2.161_1) *(not read in full)*). No telemetry was involved.

### The case against transfer

The strongest counter-evidence comes from economics, where cooperation games are an unreliable guide to cooperation outside the lab. When 363 people played standard cooperation games and then met real chances to help or give, 1 of 48 correlations was significant, about what chance would produce ([Galizzi 2019](https://doi.org/10.1287/mnsc.2017.2908), read as the 2015 working paper). The field samples were small, at 44 to 73 people per situation, and the 27 earlier studies the authors reviewed gave mixed results, so this is a failure to find transfer and not proof of none. It is still the paper a skeptical reviewer will cite.

Theory agrees that transfer has to be shown case by case. The "mapping principle" sets out when behaviour in a virtual world should be expected to match behaviour outside it, and treats the match as something to test ([Williams 2010](https://doi.org/10.1111/j.1468-2885.2010.01371.x) *(not read in full)*). Results also change with the task: groups beat individuals on efficiency when a task was complex, not when it was simple ([Almaatouq 2021](https://doi.org/10.1073/pnas.2101062118)).

That dependence on the task is also Aweborn's opening. A leading methods paper argues that team research contradicts itself because each study tests one arbitrary setup, and calls for sampling many designs in one comparable space ([Almaatouq 2022](https://doi.org/10.1017/S0140525X22002874)). A world where players keep inventing goals, rules and team sizes, all logged the same way, could supply that. This is the most distinctive argument Aweborn has for a methods audience.

### Play as an intervention

Playing together can improve a new team's next task. In a randomized lab study of 80 student teams, 45 minutes of cooperative console play raised performance on a later scavenger hunt by about 20%, while goal-setting training did almost nothing ([Keith 2018](https://doi.org/10.17705/1thci.00110)). These were new teams of students on a short, timed task, so it supports a pilot with working teams and not a claim about them.

## What makes teams work

### Collective intelligence is contested

Groups do show a general ability across tasks, but what it means is disputed. The founding study tied it to social sensitivity, equal turn-taking and the share of women ([Woolley 2010](https://doi.org/10.1126/science.1193147) *(not read in full)*). A pooled analysis by overlapping authors, covering 1,356 groups, found a single factor and ranked how groups collaborate above individual skill. The share of variance that factor explains was published as 44% and later corrected to 19.6% because of a software error; the authors say their conclusions stand ([Riedl 2021](https://doi.org/10.1073/pnas.2005737118)).

Independent groups are more doubtful. Three studies found that group scores were largely explained by members' own IQ, with no effect of turn-taking or gender mix. The first, with 26 groups, was the weakest: its whole model explained 57% of the variance. In the two larger studies combined, individual IQ alone explained about 81% ([Bates 2017](https://doi.org/10.1016/j.intell.2016.11.004)). A separate meta-analysis put the factor's correlation with other group performance at .26, judged most studies underpowered, and advised against applying it until it is independently replicated ([Rowe 2021](https://doi.org/10.1186/s41235-021-00285-2)).

The game evidence cuts against the turn-taking story in particular. In the *League of Legends* teams, equal chat volume was unrelated to collective intelligence, and teams reporting *more equal* decision-making scored *lower* ([Kim 2017](https://doi.org/10.1145/2998181.2998185)). In fast play, someone calling the shots may help.

### Psychological safety is softer than advertised

Psychological safety goes with learning and sharing more clearly than with measured output. The idea was established in a study of work teams ([Edmondson 1999](https://doi.org/10.2307/2666999) *(not read in full)*). Across 136 samples, its group-level correlation was .52 with learning behaviour and .29 with task performance, and the link was stronger when performance was a rating than when it was measured objectively ([Frazier 2016](https://doi.org/10.1111/peps.12183)). The paper's figure for objective measures, .07 against .40 for ratings, could not be confirmed here as a team-level result, and the authors say their group-level tests were limited by sample size, so it should not be quoted as one.

That gap is a reason for Aweborn to exist. The field leans on surveys and lacks objective, repeated behavioural measures, which telemetry provides. It is also a risk: nobody knows yet how large the objective effect is, and it may be small.

### Rotation and re-matching

"Match, observe, re-match" has direct but small-scale support. Rotating members through a network of teams produced better-rated designs than fixed teams (60 against 46 out of 100), in 29 online teams over five days, and psychological safety fell for the people who were moved ([Salehi 2018](https://doi.org/10.1145/3274420)). Prior shared success pulls the other way, toward keeping winning teams together.

Whether a team works is partly luck, depending on the task. When the same people unknowingly met again as a "new" team, whether they wanted to keep working together matched their first verdict about 73–75% of the time on decision and estimation tasks, but only 48% on a creative task, which is about chance ([Whiting 2019](https://doi.org/10.1145/3359311)). That is the result for teams whose members were disguised from each other. When teammates could recognize each other, the creative figure was 88%: first verdicts mostly stuck. Players in Aweborn normally recognize each other, so a team's opinion of itself will be anchored by its first session whether or not that session was typical. Judging a match fairly needs repeated observations, and re-matching experiments should consider hiding who the teammates were.

## Hierarchy and flatter organizations

### Hierarchy costs a little

On average hierarchy hurts teams, by a small amount. A meta-analysis of 54 studies and 13,914 teams found correlations of −.08 with performance and −.11 with a team's ability to last, running mainly through conflict; hierarchy helped more when the task was ambiguous ([Greer 2018](https://doi.org/10.1037/apl0000291), read as a preprint). A published correction weakened one of its secondary findings, on unstable membership. An effect of −.08 explains under 1% of the difference between teams, so it cannot carry a claim that hierarchy is what is wrong with work.

### Flat structures fail in their own ways

The most relevant counter-example comes from the games industry. Among game start-ups from 1971 to 2015, each added level of hierarchy went with slightly lower review scores, about one point in 100, and about 10% higher sales ([Lee 2021](https://doi.org/10.1002/smj.3333), read as the author's dissertation chapter). Flatness helped ideas a little; structure helped ship them.

Removing managers can leave control in place and make it harder to see. In a two-and-a-half-year ethnography of a small manufacturer that moved to self-managing teams, peers built and enforced their own rules more tightly than supervisors had, and workers reported more strain ([Barker 1993](https://doi.org/10.2307/2393374)). A Danish public clinic that handed managers' tasks to its teams had real gains within teams, but conflict between teams went unresolved and the council that replaced managers stopped functioning ([Jensen 2024](https://doi.org/10.1007/s41469-024-00172-2)). Both are single cases.

The best long-run factory experiment is mixed. Autonomous work groups raised intrinsic job satisfaction lastingly, left motivation and work performance unchanged, saved money by removing supervisor posts, and *raised* turnover ([Wall 1986](https://doi.org/10.2307/256189) *(not read in full)*). In home care, where Dutch self-managing nurse teams are the famous success, a review of 27 papers found almost no controlled studies ([de Bruin 2022](https://doi.org/10.1111/jonm.13836)).

### Self-management and wellbeing

People in self-managed settings report better work lives, but these are comparisons, not experiments. In two surveys, one of them a national sample of 2,000, self-management went with more engagement and less burnout ([Morikawa 2024](https://doi.org/10.1177/23409444241307734) *(not read in full)*). Staff of self-managing organizations reported more autonomy and satisfaction than others, though having more autonomy than a person wanted went with worse outcomes ([Doblinger 2023](https://doi.org/10.3389/fpsyg.2023.1198196)). In an industrial firm with self-managed teams, taking part in the team went with less exhaustion while role conflict went with more ([Elloy 2001](https://doi.org/10.1080/00223980109603702) *(not read in full)*). People who like autonomy may simply choose such places.

## What reduces burnout

Workload, support and control are the best-documented risk factors. Pooling prospective studies, high workload raised the odds of later exhaustion about fourfold (4.2), low support by 1.8 and low control by 1.6, while fair treatment cut them to about a third ([Aronsson 2017](https://doi.org/10.1186/s12889-017-4153-7)). The evidence was graded moderate for control and support and limited for workload. It is not one-way: across 48 longitudinal studies, burnout raised later job stress more than stress raised burnout, and control and support softened that ([Guthier 2020](https://doi.org/10.1037/bul0000304) *(not read in full)*).

Changing the work helps modestly, and better than coping programs appear to. Organizational interventions reduced exhaustion by about 0.3 standard deviations, more when staff helped design them, though the authors rated the evidence very low quality and 12 of 13 studies were in health care ([Bes 2023](https://doi.org/10.1007/s00420-023-02009-z)). In 143 British organizations, people who used mindfulness, resilience or app programs were no better off than colleagues who did not ([Fleming 2024](https://doi.org/10.1111/irj.12418), read as the working paper).

Two studies are the ones to put in front of a business audience. A group-randomized trial at a Fortune 500 firm gave IT teams more say over when and where they worked, and burnout fell (effect size .36) within an unchanged hierarchy. The benefit did not appear in groups who joined after a merger was announced ([Moen 2016](https://doi.org/10.1177/0003122415622391)). A four-day-week trial of 2,896 employees in 141 organizations found lower burnout, not seen in 12 comparison companies, though firms chose to take part ([Fan 2025](https://doi.org/10.1038/s41562-025-02259-6) *(not read in full)*).

No study turned up that measured the shape of the hierarchy and followed burnout over time. The chain "flatter structure, then more control, then less burnout" is plausible link by link and untested as a whole.

## What this means for Aweborn

### The research gap

Three gaps line up with what Aweborn can build:

1. **Transfer.** Do cooperation measures from telemetry predict how the same team works outside the game, as judged by someone who has not seen the game data?
   The nearest existing work stops short of this. Game-based hiring tests assess individuals: a review of 34 studies found the evidence mostly on academic and task performance, with three studies on job performance, and concluded such tests cannot be considered more predictive than traditional ones ([Ramos-Villagrasa 2022](https://doi.org/10.3389/fpsyg.2022.952002)). A team game played by 106 teams, professionals among them, was compared with questionnaires on cohesion and psychological safety taken before and after play, not with work results ([Mayer 2018](https://doi.org/10.1177/1046878118770831) *(not read in full)*). Large telemetry studies, such as one of 140,699 *PUBG* squads, argue that their findings should carry over to work teams and do not test it ([Carrasco-Farré 2024](https://doi.org/10.1038/s41598-024-57919-w)).
2. **Objective process measures.** Team research relies on surveys taken once. Aweborn records behaviour continuously.
3. **Many goals, one instrument.** Player-made goals vary the task, which is what the field says it lacks.

### Design rules from the evidence

- Predict the *next* result, never the one the behaviour came from.
- Control for team size, game skill and time played before claiming a cooperation effect.
- Expect small effects, around .1 to .3, and size studies for them. At a correlation of .15, detecting an effect with the usual 80% power takes roughly 350 *teams*, not players.
- Let teams choose or be assigned different structures (a leader, rotating leads, none) and compare them. That puts hierarchy inside the game, where it can be randomized.
- Keep some teams together for weeks. Burnout cannot appear in a single match.
- Write down the measures and the result that would prove the idea wrong before looking at the data.
- Run a first transfer study with real teams: play, then an unrelated work task or a manager's rating.

### Lines softened in RESEARCH.md

Three lines of [RESEARCH.md](../../../RESEARCH.md) claimed more than the evidence does. They were softened on 2026-12-24 at the project coordinator's request. Alex approved a second wording of the first line on 2026-12-25 and has not reviewed the other two.

- Psychological safety as "the strongest factor" rested on Google's internal study of its own teams, which did rank it first. The meta-analysis gives .29 with task performance at team level. The first softening said the link was "close to zero" when measured objectively; that leaned on a figure not confirmed as team-level, and the line now says the link to measured performance is less certain.
- Collective intelligence "tied to evenly shared turn-taking": the turn-taking part did not hold in two later studies, one of them on game teams.
- "Disclosed, no consent form" now says that acceptance by an ethics board or journal is not settled. The rule itself is unchanged, and this review did not research it.

### A paragraph for grants

> Teams research relies on one-time surveys and single, arbitrary lab tasks, and its best-known findings weaken when performance is measured objectively. Aweborn is a shared online world where players set their own goals and every match is recorded, so the same teams can be observed across many tasks and structures. We will test whether cooperation measured in play predicts later success in the game and, separately, how the same teams perform on work outside it. A null result would be informative: earlier attempts to predict real-world cooperation from laboratory games gave mixed results, and we found none that tested it with team telemetry.

## Coverage

Except where marked, papers were read as an automatic summary of their full text, not the text itself, so check an exact number against the paper before quoting it in an application. The searches covered the open web and PubMed, not a dedicated social-science index, so "no study turned up" means not found here, and very recent work may be missing. Game-based hiring assessment and game-to-work transfer of teamwork were searched on 2026-12-25 with a handful of web queries; that literature is large and mostly commercial, and a vendor's unpublished validation study could exist. Abstracts for Guthier 2020, Elloy 2001 and Greer 2018 are from PubMed.

## Reference details

| Paper | Type | Note |
|---|---|---|
| Mukherjee 2018 | Observational | Corrected 2019; the notice concerns the acknowledgments |
| Riedl 2021 | Pooled reanalysis | Corrected 2022: variance explained is 19.6%, not 44%. Do not quote the original figure |
| Greer 2018 | Meta-analysis | Corrected 2019; the unstable-membership result is no longer significant |
| Caldeira 2025 | Preprint | Not found in a peer-reviewed venue |
| Moen 2016 | Group-randomized trial | One firm, 12 months; the split by merger timing was made afterwards |
| Fan 2025 | Controlled, not randomized | Read as the 2023 draft, which had no comparison companies, plus the final abstract |
