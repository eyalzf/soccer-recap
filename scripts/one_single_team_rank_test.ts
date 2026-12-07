/**
 * Pinned regressions for the 2026-11-01 Barcelona–Alavés report:
 *
 * 1. ONE's per-game headline names only one team
 *    ('עסקים כרגיל: בארסה מתפוצצת עם 1:6 אדיר!') yet is the game's
 *    highlight — the preferred-tier single-team exception (exact
 *    scoreline + near publish date) must keep it, while the same shape
 *    from bulk/general, with a wrong score, or undated must still reject.
 * 2. Club channels write scores as "6 vs 1" — extractScore must parse it
 *    (without breaking the season-range guard or parsing "1vs1").
 * 3. Ranking: the official team-channel video must outrank a league-wide
 *    channel's video (score-first within a tier + team-channel bonus),
 *    while tier-0 'All Goals' re-uploads keep the top spots by tier.
 *
 * Run: npx -y tsx scripts/one_single_team_rank_test.ts
 * Exit code 0 = all assertions pass, 1 = failures (listed on stdout).
 */
import { extractScore, extractScores, filterCandidate } from '../lib/recap/match';
import { isTeamChannel, rankCandidates, scoreCandidate } from '../lib/recap/rank';
import type { GameInput, RawCandidate } from '../lib/recap/types';

let pass = 0;
let fail = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) pass++;
  else {
    fail++;
    failures.push(`${name} :: ${detail}`);
  }
}

function eq<T>(name: string, actual: T, expected: T): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  check(name, a === e, `expected ${e}, got ${a}`);
}

const game: GameInput = {
  home: 'Barcelona',
  away: 'Deportivo Alavés',
  dateISO: '2026-10-31T20:00:00.000Z',
  league: 'la-liga',
  homeScore: 6,
  awayScore: 1,
};

const base: RawCandidate = {
  id: '',
  title: '',
  url: 'https://www.youtube.com/watch?v=TEST',
  source: 'youtube',
  videoId: 'TEST',
  lang: 'en',
  embeddable: true,
};
const mk = (id: string, title: string, over: Partial<RawCandidate> = {}): RawCandidate => ({
  ...base,
  ...over,
  id,
  videoId: id,
  title,
});

// ------------------------------------------------------- score parsing ---
eq('vs score', extractScore('FC BARCELONA 6 vs 1 ALAVÉS | LALIGA 2026/27 MD11'), [6, 1]);
eq('vs-dot score', extractScore('FC BARCELONA 6 vs. 1 ALAVÉS'), [6, 1]);
eq('vs no-boundary', extractScore('Team 1vs1 Team | Highlights'), null);
eq('year guard intact', extractScore('UCL 2026-27: Real Madrid 2-1 Inter | Highlights'), [2, 1]);
eq('season range intact', extractScore('Season 2026-27 review: Barcelona 3-1 Sevilla'), [3, 1]);
eq('multi-score title lists all scores', extractScores('יונייטד חזרה מ-2:0 ל-2:3 דרמטי'), [[2, 0], [2, 3]]);
eq('first-score semantics unchanged', extractScore('יונייטד חזרה מ-2:0 ל-2:3 דרמטי'), [2, 0]);

// ------------------------------------------- ONE single-team exception ---
const oneTitle = 'עסקים כרגיל: בארסה מתפוצצת עם 1:6 אדיר!';
const one = mk('one', oneTitle, {
  channelHandle: 'one-1004',
  lang: 'he',
  publishedAt: '2026-10-31T22:15:00.000Z',
  durationSec: 500,
});
eq('ONE single-team kept', filterCandidate(one, game), { keep: true, reason: 'ok' });

const oneWrongScore = mk('one-wrong', 'עסקים כרגיל: בארסה מתפוצצת עם 1:5 אדיר!', {
  channelHandle: 'one-1004',
  lang: 'he',
  publishedAt: '2026-10-31T22:15:00.000Z',
  durationSec: 500,
});
eq('ONE single-team wrong score rejected', filterCandidate(oneWrongScore, game), {
  keep: false,
  reason: 'teams',
});

const oneUndated = mk('one-undated', oneTitle, {
  channelHandle: 'one-1004',
  lang: 'he',
  durationSec: 500,
});
eq('ONE single-team undated rejected', filterCandidate(oneUndated, game), {
  keep: false,
  reason: 'teams',
});

const bulkSingle = mk('bulk-single', 'FC BARCELONA 6 vs 1 | LALIGA 2026/27 MD11', {
  channelHandle: 'FCBarcelona',
  bulk: true,
  publishedAt: '2026-11-01T10:00:00.000Z',
  durationSec: 192,
});
eq('bulk single-team still rejected', filterCandidate(bulkSingle, game), {
  keep: false,
  reason: 'teams',
});

const generalSingle = mk('general-single', 'Barcelona celebrate a 6-1 win over their rivals', {
  channelHandle: 'RandomFan',
  publishedAt: '2026-11-01T10:00:00.000Z',
  durationSec: 400,
});
eq('general single-team still rejected', filterCandidate(generalSingle, game), {
  keep: false,
  reason: 'teams',
});

// --------------------------- external single-team exception (2026-11-01) ---
// External candidates pass through filterCandidate on ingest, so the
// single-team exception must cover them too: the Le Havre Sport5
// article matched in matchSport5Index and was then vetoed HERE on
// 'teams' until this clause existed. Same guards as preferred.
const leHavreGame: GameInput = {
  home: 'Le Havre',
  away: 'Paris Saint-Germain',
  dateISO: '2026-10-30T18:00:00.000Z',
  league: 'leading-teams',
  homeScore: 1,
  awayScore: 5,
};
const extBase: RawCandidate = {
  id: '',
  title: '',
  url: 'https://m.sport5.co.il/articles.aspx?FolderID=496&docID=565835',
  source: 'sport5',
  external: true,
  channelName: 'Sport5',
  lang: 'he',
};
const ext = (id: string, title: string, over: Partial<RawCandidate> = {}): RawCandidate => ({
  ...extBase,
  ...over,
  id,
  title,
});
const extSingle = ext('sport5:article:565835', 'שלושער מטורף לחאכימי, 1:5 גדול לפ.ס.ז`', {
  publishedAt: '2026-10-30T12:00:00.000Z',
});
eq('external single-team kept', filterCandidate(extSingle, leHavreGame), {
  keep: true,
  reason: 'ok',
});
const extWrongScore = ext('sport5:article:wrong', 'שלושער מטורף לחאכימי, 1:4 גדול לפ.ס.ז`', {
  publishedAt: '2026-10-30T12:00:00.000Z',
});
eq('external single-team wrong score rejected', filterCandidate(extWrongScore, leHavreGame), {
  keep: false,
  reason: 'teams',
});
const extUndated = ext('sport5:article:undated', 'שלושער מטורף לחאכימי, 1:5 גדול לפ.ס.ז`', {});
eq('external single-team undated rejected', filterCandidate(extUndated, leHavreGame), {
  keep: false,
  reason: 'teams',
});
const extStale = ext('sport5:article:stale', 'שלושער מטורף לחאכימי, 1:5 גדול לפ.ס.ז`', {
  publishedAt: '2026-11-15T12:00:00.000Z',
});
eq('external single-team stale date rejected', filterCandidate(extStale, leHavreGame), {
  keep: false,
  reason: 'teams',
});

// ------------------ comeback headlines carry two scores (2026-11-04) --------
// Sport5's real Man Utd 3-2 Roma headline: only Roma named ('יונייטד'
// is not a registry alias) and the intermediate 2:0 precedes the final
// 2:3. The ingest filter must apply the same any-score rule as
// matchSport5Index, or the item dies here after matching there — and
// the both-teams variant must not be vetoed on the intermediate score.
const utdRomaGame: GameInput = {
  home: 'Manchester United',
  away: 'Roma',
  dateISO: '2026-11-03T20:00:00.000Z',
  league: 'champions-league',
  homeScore: 3,
  awayScore: 2,
};
const extComeback = ext('sport5:article:comeback', 'מטורף! יונייטד חזרה מ-2:0 ל-2:3 דרמטי מול רומא', {
  publishedAt: '2026-11-04T06:00:00.000Z',
});
eq('external comeback single-team kept', filterCandidate(extComeback, utdRomaGame), {
  keep: true,
  reason: 'ok',
});
const extComebackWrong = ext('sport5:article:comeback-wrong', 'מטורף! יונייטד חזרה מ-2:0 ל-2:1 דרמטי מול רומא', {
  publishedAt: '2026-11-04T06:00:00.000Z',
});
eq('external comeback wrong final score rejected', filterCandidate(extComebackWrong, utdRomaGame), {
  keep: false,
  reason: 'teams',
});
const extComebackBoth = ext('sport5:article:comeback-both', 'מנצ`סטר יונייטד חזרה מ-2:0 ל-2:3 דרמטי מול רומא', {
  publishedAt: '2026-11-04T06:00:00.000Z',
});
eq('external comeback both-teams kept (veto must not fire on intermediate score)', filterCandidate(extComebackBoth, utdRomaGame), {
  keep: true,
  reason: 'ok',
});

// ----------------- fixture-mapped ONE website candidates (2026-11-10) --------
// ONE's website video for Fiorentina 2-2 Juventus (Nov 8) is the match's
// summary by ONE's own API (match 479306, video 111304) — but its
// editorial headline 'פיורנטינה נשארת בתחתית אחרי תיקו עם יובה' names
// only Fiorentina ('יובה' is not a Juventus registry alias) and carries
// no scoreline, so ingest vetoed it on 'teams' even though the fixture
// matcher had already proven it correct, and the live card showed
// YouTube only. Fixture-mapped candidates skip the title-based
// teams/score checks; every other guard still applies.
// 2026-11-26 amendment: the scoreless single-team rescue added a
// second, narrower path for title-matched external candidates — a
// scoreless single-team headline within kickoff +24h is kept at
// ingest as the mirror of matchSport5Index's rescue (whose
// fallback-only + uniqueness gating lives in the index matcher).
// The pins below therefore changed for the in-guard scoreless shape;
// what the fixtureMapped flag still buys on its own is pinned by the
// late-date pair: outside the rescue guard, only the flagged
// candidate survives.
const fioGame: GameInput = {
  home: 'Fiorentina',
  away: 'Juventus',
  dateISO: '2026-11-08T19:45:00.000Z',
  league: 'leading-teams',
  homeScore: 2,
  awayScore: 2,
};
const fioOneBase: RawCandidate = {
  id: 'one:111304',
  title: 'פיורנטינה נשארת בתחתית אחרי תיקו עם יובה',
  url: 'https://www.one.co.il/match/479306',
  source: 'one',
  external: true,
  fixtureMapped: true,
  channelName: 'ONE',
  lang: 'he',
  publishedAt: '2026-11-08T19:45:00.000Z',
  durationSec: 280,
};
eq('fixture-mapped ONE scoreless single-team headline kept', filterCandidate(fioOneBase, fioGame), {
  keep: true,
  reason: 'ok',
});
const fioOneUnmapped = { ...fioOneBase, fixtureMapped: undefined };
eq('same headline without fixtureMapped kept via rescue mirror (2026-11-26)', filterCandidate(fioOneUnmapped, fioGame), {
  keep: true,
  reason: 'ok',
});
const fioOneUnmappedLate = { ...fioOneUnmapped, publishedAt: '2026-11-10T21:45:00.000Z' };
eq('unmapped headline outside rescue date guard rejected', filterCandidate(fioOneUnmappedLate, fioGame), {
  keep: false,
  reason: 'teams',
});
const fioOneLate = { ...fioOneBase, publishedAt: '2026-11-10T21:45:00.000Z' };
eq('fixture-mapped headline outside rescue guard still kept (flag exempts)', filterCandidate(fioOneLate, fioGame), {
  keep: true,
  reason: 'ok',
});
const fioSport5 = ext('sport5:article:fio', 'פיורנטינה נשארת בתחתית אחרי תיקו עם יובה', {
  publishedAt: '2026-11-08T19:45:00.000Z',
});
eq('Sport5 title-matched twin kept via rescue mirror (2026-11-26)', filterCandidate(fioSport5, fioGame), {
  keep: true,
  reason: 'ok',
});
const fioSport5Late = ext('sport5:article:fio-late', 'פיורנטינה נשארת בתחתית אחרי תיקו עם יובה', {
  publishedAt: '2026-11-10T21:45:00.000Z',
});
eq('Sport5 twin outside rescue date guard rejected', filterCandidate(fioSport5Late, fioGame), {
  keep: false,
  reason: 'teams',
});
const fioWrongScore = { ...fioOneBase, title: 'פיורנטינה - יובנטוס 0:1: ניצחון דרמטי ליובה' };
eq('fixture-mapped ONE wrong-score title kept (veto skipped)', filterCandidate(fioWrongScore, fioGame), {
  keep: true,
  reason: 'ok',
});
const fioWrongScoreUnmapped = { ...fioWrongScore, fixtureMapped: undefined };
eq('wrong-score title without fixtureMapped vetoed', filterCandidate(fioWrongScoreUnmapped, fioGame), {
  keep: false,
  reason: 'score',
});
const fioTooLong = { ...fioOneBase, durationSec: 2000 };
eq('fixture-mapped ONE too-long still rejected', filterCandidate(fioTooLong, fioGame), {
  keep: false,
  reason: 'too-long',
});

// Fixture-mapped excluded-terms exemption (2026-12-07): ONE's real
// 'הגדול בהיסטוריה! 6:5 לבטיס על אתלטיקו!!!' for Atlético 5-6 Betis
// carries 'היסטוריה' as hyperbole about this game, which the
// substring check reads as a history compilation — the fixture-mapped
// candidate was vetoed at ingest even though the ONE matcher had
// proven it (matchId 483444). The exemption is scoped to
// fixtureMapped: the same headline title-matched is still rejected.
const atletiGame: GameInput = {
  home: 'Atlético Madrid',
  away: 'Real Betis',
  dateISO: '2026-12-06T20:00:00.000Z',
  league: 'la-liga',
  homeScore: 5,
  awayScore: 6,
};
const atletiOne: RawCandidate = {
  id: 'one:483444',
  title: 'הגדול בהיסטוריה! 6:5 לבטיס על אתלטיקו!!!',
  url: 'https://www.one.co.il/match/483444',
  source: 'one',
  external: true,
  fixtureMapped: true,
  channelName: 'ONE',
  lang: 'he',
  publishedAt: '2026-12-06T22:30:00.000Z',
  durationSec: 280,
};
eq('fixture-mapped ONE history-hyperbole headline kept', filterCandidate(atletiOne, atletiGame), {
  keep: true,
  reason: 'ok',
});
const atletiOneUnmapped = { ...atletiOne, fixtureMapped: undefined, external: undefined, channelHandle: 'one-1004' };
eq('same headline without fixtureMapped still rejected as excluded', filterCandidate(atletiOneUnmapped, atletiGame), {
  keep: false,
  reason: 'excluded',
});

// Broader fixture-mapped exemption (2026-12-07): competition and
// date/proximity are identity guards too, so they do not apply when
// the mapping is explicit — only watchability guards remain.
const atletiCopa = { ...atletiOne, title: 'אתלטיקו מדריד 5:6 ריאל בטיס | Copa del Rey' };
eq('fixture-mapped ONE competition-contradicting headline kept', filterCandidate(atletiCopa, atletiGame), {
  keep: true,
  reason: 'ok',
});
const atletiCopaUnmapped = { ...atletiCopa, fixtureMapped: undefined, external: undefined, channelHandle: 'one-1004' };
eq('same headline without fixtureMapped rejected as competition', filterCandidate(atletiCopaUnmapped, atletiGame), {
  keep: false,
  reason: 'competition',
});
const atletiEarly = { ...atletiOne, publishedAt: '2026-12-05T22:30:00.000Z' };
eq('fixture-mapped ONE pre-game-day publish date kept', filterCandidate(atletiEarly, atletiGame), {
  keep: true,
  reason: 'ok',
});
const atletiEarlyUnmapped = { ...atletiEarly, fixtureMapped: undefined, external: undefined, channelHandle: 'one-1004' };
eq('same video without fixtureMapped rejected as date', filterCandidate(atletiEarlyUnmapped, atletiGame), {
  keep: false,
  reason: 'date',
});
const atletiLate = { ...atletiOne, title: 'אתלטיקו מדריד - ריאל בטיס 5:6 | תקציר המשחק', publishedAt: '2026-12-14T22:30:00.000Z' };
eq('fixture-mapped ONE far-late publish date kept', filterCandidate(atletiLate, atletiGame), {
  keep: true,
  reason: 'ok',
});
const atletiLateUnmapped = { ...atletiLate, fixtureMapped: undefined, external: undefined, channelHandle: 'one-1004' };
eq('same video without fixtureMapped rejected as date', filterCandidate(atletiLateUnmapped, atletiGame), {
  keep: false,
  reason: 'date',
});

// --------------------------------- game-day-or-after filter (2026-11-02) ---
// A highlight cannot predate the game it recaps: IPFL's Oct 27
// Haifa–BS 5-2 extended highlight matched the Nov 1 Petah Tikva–BS
// 2-5 game through the single-team exception (same scoreline, BS
// named, date 'near' — proximity is absolute). Pre-game-day videos
// are rejected on 'date' before the teams check, whatever the tier.
const ptBsGame: GameInput = {
  home: 'Maccabi Petah Tikva',
  away: 'Hapoel Beer Sheva',
  dateISO: '2026-11-01T18:00:00.000Z',
  league: 'israeli-league',
  homeScore: 2,
  awayScore: 5,
};
const haifaTitle = 'מחזור 8 | תקציר מורחב: מכבי חיפה - הפועל ב"ש 5-2';
const ipflPreGame = mk('ipfl-pregame', haifaTitle, {
  channelHandle: 'Ipflofficial',
  lang: 'he',
  publishedAt: '2026-10-27T17:00:00Z',
  durationSec: 600,
});
eq('pre-game single-team preferred rejected', filterCandidate(ipflPreGame, ptBsGame), {
  keep: false,
  reason: 'date',
});
const ipflGameDay = mk('ipfl-gameday', haifaTitle, {
  channelHandle: 'Ipflofficial',
  lang: 'he',
  publishedAt: '2026-11-01T22:00:00Z',
  durationSec: 600,
});
eq('game-day single-team preferred kept', filterCandidate(ipflGameDay, ptBsGame), {
  keep: true,
  reason: 'ok',
});
const bothTeamsPreGame = mk('both-pregame', 'תקציר: מכבי פתח תקווה - הפועל באר שבע 5-2', {
  channelHandle: 'Ipflofficial',
  lang: 'he',
  publishedAt: '2026-10-30T20:00:00Z',
  durationSec: 600,
});
eq('pre-game both-teams rejected', filterCandidate(bothTeamsPreGame, ptBsGame), {
  keep: false,
  reason: 'date',
});
const ipflPostGame = mk('ipfl-postgame', haifaTitle, {
  channelHandle: 'Ipflofficial',
  lang: 'he',
  publishedAt: '2026-11-03T10:00:00Z',
  durationSec: 600,
});
eq('post-game single-team preferred kept', filterCandidate(ipflPostGame, ptBsGame), {
  keep: true,
  reason: 'ok',
});

// ------------------------------------------------------------ vs vetoes ---
const vsWrong = mk('vs-wrong', 'Barcelona 6 vs 2 Alavés | Highlights', {
  publishedAt: '2026-11-01T10:00:00.000Z',
});
eq('vs wrong score vetoed', filterCandidate(vsWrong, game), { keep: false, reason: 'score' });
const vsRight = mk('vs-right', 'Barcelona 6 vs 1 Alavés | Highlights', {
  publishedAt: '2026-11-01T10:00:00.000Z',
});
eq('vs right score kept', filterCandidate(vsRight, game), { keep: true, reason: 'ok' });

// --------------------------------------------------------------- ranking ---
const near = '2026-11-01T10:00:00.000Z';
const five = [
  mk('gen1', 'Barcelona vs Alaves 6-1 | All Goals & Highlights | 2026', {
    channelHandle: 'Generic1',
    publishedAt: near,
    durationSec: 655,
  }),
  mk('gen2', 'Barcelona vs Alaves 6-1 | All Goals & Highlights | 2026', {
    channelHandle: 'Generic2',
    publishedAt: near,
    durationSec: 646,
  }),
  mk('gen3', 'Barcelona vs Alaves 6-1 | All Goals & Highlights | 2026', {
    channelHandle: 'Generic3',
    publishedAt: near,
    durationSec: 620,
  }),
  mk('espn', "Lamine Yamal and Raphinha DOMINATE in Barcelona's 6-1 win over Alaves", {
    channelHandle: 'ESPNFC',
    bulk: true,
    publishedAt: near,
    durationSec: 422,
  }),
  mk('barca', 'FC BARCELONA 6 vs 1 ALAVÉS | LALIGA 2026/27 MD11', {
    channelHandle: 'FCBarcelona',
    bulk: true,
    publishedAt: near,
    durationSec: 192,
  }),
];
const barca = five[4];
const espn = five[3];
check('team channel detected', isTeamChannel(barca, game));
check('league-wide channel not a team channel', !isTeamChannel(espn, game));
check(
  'team video outscores league-wide video',
  scoreCandidate(barca, game) > scoreCandidate(espn, game),
  `barca=${scoreCandidate(barca, game)} espn=${scoreCandidate(espn, game)}`,
);
eq(
  'production five rank order',
  rankCandidates(five, game).map((r) => r.id),
  ['gen1', 'gen2', 'gen3', 'barca', 'espn'],
);

console.log(`one_single_team_rank: ${pass} passed, ${fail} failed`);
if (fail > 0) {
  for (const f of failures) console.log(`  FAIL: ${f}`);
  process.exit(1);
}
