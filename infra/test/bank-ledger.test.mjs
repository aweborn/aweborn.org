// The bank function (aweborn-bank-ledger in infra/cloudformation.yml), run as it is written in the
// template against a pretend Mercury and a pretend sync. No AWS, no bank.
//   node --test infra/test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const template = readFileSync(fileURLToPath(new URL('../cloudformation.yml', import.meta.url)), 'utf8');

/** The inline code of one function, as CloudFormation will hand it to Lambda. */
function inlineCode(logicalId) {
  const lines = template.split('\n');
  const at = lines.findIndex((l) => l === `  ${logicalId}:`);
  assert.ok(at >= 0, `${logicalId} is in the template`);
  const zip = lines.findIndex((l, i) => i > at && l.trim() === 'ZipFile: |');
  const out = [];
  for (let i = zip + 1; i < lines.length; i++) {
    if (lines[i].trim() && !lines[i].startsWith('          ')) break;
    out.push(lines[i].slice(10));
  }
  return out.join('\n').trimEnd() + '\n';
}

const code = inlineCode('BankLedgerFunction');

function listen(handler) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => handler(req, res, body));
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };

const txn = (over) => ({
  id: 'id-' + Math.random().toString(36).slice(2), amount: -10, status: 'sent', postedAt: '2027-01-05T10:00:00Z', kind: 'debitCardTransaction',
  counterpartyName: 'Jane Roe', bankDescription: 'ACH JANE ROE 000123456789', note: null, externalMemo: 'memo for Jane', categoryData: null,
  details: { electronicRoutingInfo: { accountNumber: '000123456789', routingNumber: '021000021' } }, ...over,
});

/** Run the handler once with the given bank and sync behaviour. */
async function run({ accounts, transactions = {}, start = '2027-01-01', token = 'secret-token:test', mercuryStatus = 200, syncStatus = 200, rules }) {
  const seen = { mercury: [], posts: [], gets: 0, logs: [] };
  const mercury = await listen((req, res) => {
    seen.mercury.push(req.url);
    if (req.headers.authorization !== 'Bearer ' + token) return json(res, 401, { error: 'no' });
    if (mercuryStatus !== 200) return json(res, mercuryStatus, { message: 'Jane Roe does not bank here' });
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/api/v1/accounts') return json(res, 200, { accounts });
    const m = /^\/api\/v1\/account\/([^/]+)\/transactions$/.exec(u.pathname);
    if (!m) return json(res, 404, {});
    const all = transactions[m[1]] ?? [];
    const offset = Number(u.searchParams.get('offset')), limit = Number(u.searchParams.get('limit'));
    json(res, 200, { transactions: all.slice(offset, offset + limit) });
  });
  const sync = await listen((req, res, body) => {
    if (req.url !== '/api/mana/bank' || req.headers.authorization !== 'Bearer bank-key') return json(res, 401, {});
    if (syncStatus !== 200) return json(res, syncStatus, {});
    if (req.method === 'GET') { seen.gets++; return json(res, 200, { start }); }
    const b = JSON.parse(body);
    seen.posts.push(b);
    json(res, 200, { started: true, ready: b.transactions.length, skipped: 0, known: 0, beforeStart: 0, invalid: 0, held: 2, months: b.last ? ['2027-01'] : [], entries: b.last ? 3 : 0, entriesDollars: b.last ? 170 : 0 });
  });
  const env = { MERCURY_TOKEN: token, MANA_BANK_TOKEN: 'bank-key', SYNC_URL: sync.url, MERCURY_API_BASE: mercury.url + '/api/v1', ...(rules ? { LABEL_RULES: JSON.stringify(rules) } : {}) };
  const exports = {};
  const log = (...a) => seen.logs.push(a.join(' '));
  new Function('exports', 'process', 'console', 'fetch', code)(exports, { env }, { log }, fetch);
  try {
    return { seen, result: await exports.handler({}) };
  } catch (error) {
    return { seen, error };
  } finally {
    mercury.server.close();
    sync.server.close();
  }
}

test('the code fits where CloudFormation puts it (4,096 characters inline)', () => {
  assert.ok(code.length <= 4096, `${code.length} characters`);
});

test('only id, day, amount, kind and label leave the function; never a payee, a memo or an account number', async () => {
  const a = [txn({ id: 't-cat', amount: -42.5, categoryData: { id: 'c1', name: 'Servers' } }),
    txn({ id: 't-note', amount: -300, note: 'January, Jane Roe\nledger: Compensation / program; paid by ACH' }),
    txn({ id: 't-none', amount: -7 })];
  const { seen, result } = await run({ accounts: [{ id: 'acc1', name: 'Checking ••1234', accountNumber: '9876543210', routingNumber: '021000021', status: 'active', currentBalance: 700.25 }], transactions: { acc1: a } });
  assert.equal(seen.posts.length, 1);
  assert.deepEqual(seen.posts[0], {
    balanceDollars: 700.25,
    last: true,
    transactions: [
      { id: 't-cat', postedAt: '2027-01-05T10:00:00Z', reversed: false, dollars: 42.5, kind: 'debitCardTransaction', category: 'Servers', tag: null, rule: null },
      { id: 't-note', postedAt: '2027-01-05T10:00:00Z', reversed: false, dollars: 300, kind: 'debitCardTransaction', category: null, tag: 'Compensation / program', rule: null },
      { id: 't-none', postedAt: '2027-01-05T10:00:00Z', reversed: false, dollars: 7, kind: 'debitCardTransaction', category: null, tag: null, rule: null },
    ],
  });
  const left = JSON.stringify(seen.posts) + seen.logs.join('\n') + result;
  assert.ok(!/jane|roe|memo|9876543210|000123456789|021000021|1234/i.test(left), 'nothing private in what was posted or logged');
  assert.match(result, /^payments 3 /);
});

test('the private payee table: the first match gives a label, and only the label leaves the function', async () => {
  const a = [txn({ id: 'p1', counterpartyName: 'Amazon Web Services' }), txn({ id: 'p2', counterpartyName: 'J. Roe', counterpartyNickname: 'Jane Roe bookkeeping' }),
    txn({ id: 'p3', counterpartyName: 'Somebody New' }), txn({ id: 'p4', counterpartyName: 'AMAZON WEB SERVICES', categoryData: { id: 'c', name: 'Software' } })];
  const { seen, result } = await run({
    accounts: [{ id: 'acc1', status: 'active', currentBalance: 1 }], transactions: { acc1: a },
    rules: [['amazon web', 'Servers'], ['jane roe', 'Accounting'], ['roe', 'Other']],
  });
  assert.deepEqual(seen.posts[0].transactions.map((t) => [t.id, t.category, t.rule]), [['p1', null, 'Servers'], ['p2', null, 'Accounting'], ['p3', null, null], ['p4', 'Software', 'Servers']]);
  assert.ok(!/amazon|roe|somebody/i.test(JSON.stringify(seen.posts) + seen.logs.join('\n') + result));
});

test('money in, and payments that are pending, failed or not posted, are not sent', async () => {
  const a = [txn({ id: 'in', amount: 500 }), txn({ id: 'pending', status: 'pending' }), txn({ id: 'failed', status: 'failed' }),
    txn({ id: 'unposted', postedAt: null }), txn({ id: 'zero', amount: 0 }), txn({ id: 'out' })];
  const { seen } = await run({ accounts: [{ id: 'acc1', status: 'active', currentBalance: 1 }], transactions: { acc1: a } });
  assert.deepEqual(seen.posts[0].transactions.map((t) => t.id), ['out']);
});

test('every account and every page is read, from ten days before the start day; closed accounts are left out of the balance', async () => {
  const many = Array.from({ length: 620 }, (_, i) => txn({ id: 'a' + i }));
  const { seen, result } = await run({
    accounts: [{ id: 'acc1', status: 'active', currentBalance: 600 }, { id: 'acc2', status: 'active', currentBalance: 250.25 }, { id: 'old', status: 'archived', currentBalance: 5 }],
    transactions: { acc1: many, acc2: [txn({ id: 'b0' })] },
  });
  assert.deepEqual(seen.mercury.filter((u) => u.includes('acc1')).map((u) => new URL(u, 'http://x').searchParams.get('offset')), ['0', '500']);
  assert.ok(seen.mercury.every((u) => !u.includes('transactions') || u.includes('start=2026-12-22')));
  assert.deepEqual(seen.posts.map((p) => p.transactions.length), [200, 200, 200, 21]);
  assert.deepEqual(seen.posts.map((p) => p.last), [false, false, false, true], 'only the call that ends the run lets sync enter a finished month');
  assert.ok(seen.posts.every((p) => p.balanceDollars === 850.25));
  assert.match(result, /^payments 621 .*"ready":621.*"held":2,"entries":3,"entriesDollars":170} entered 2027-01$/);
});

test('with no payment at all it still reports once, so the balance and the time of the run are known', async () => {
  const { seen } = await run({ accounts: [{ id: 'acc1', status: 'active', currentBalance: 12 }] });
  assert.deepEqual(seen.posts, [{ transactions: [], balanceDollars: 12, last: true }]);
});

test('while the tie has no start day, nothing is sent; the log says what the two category fields hold, and names no payee', async () => {
  const a = [txn({}), txn({ mercuryCategory: 'Software' }), txn({ mercuryCategory: 'Software' }), txn({ categoryData: { id: 'c', name: 'Servers' }, mercuryCategory: 'Software' }), txn({ amount: 50, mercuryCategory: 'Income' })];
  const { seen, result } = await run({ accounts: [{ id: 'acc1', status: 'active', currentBalance: 1 }], start: null, transactions: { acc1: a } });
  assert.deepEqual(seen.mercury, ['/api/v1/accounts', '/api/v1/account/acc1/transactions?limit=500&offset=0']);
  assert.equal(seen.posts.length, 0);
  assert.equal(result, 'no start day yet; 1 account(s) read; payments by category (custom / Mercury): {"- / -":1,"- / Software":2,"Servers / Software":1}');
  assert.ok(!/jane|roe|memo|000123456789/i.test(seen.logs.join('\n') + result));
});

test("Mercury's own category is never sent as a label; only the custom one is", async () => {
  const { seen } = await run({ accounts: [{ id: 'acc1', status: 'active', currentBalance: 1 }], transactions: { acc1: [txn({ id: 'x', mercuryCategory: 'Software' })] } });
  assert.deepEqual([seen.posts[0].transactions[0].category, JSON.stringify(seen.posts).includes('Software')], [null, false]);
});

test('a payment the bank reversed is sent as reversed, so sync can leave it out of a month not yet entered', async () => {
  const a = [txn({ id: 'back', status: 'reversed' }), txn({ id: 'back-unposted', status: 'reversed', postedAt: null, createdAt: '2027-01-04T09:00:00Z' }), txn({ id: 'ok' })];
  const { seen } = await run({ accounts: [{ id: 'acc1', status: 'active', currentBalance: 1 }], transactions: { acc1: a } });
  assert.deepEqual(seen.posts[0].transactions.map((t) => [t.id, t.reversed, t.postedAt]), [['back', true, '2027-01-05T10:00:00Z'], ['back-unposted', true, '2027-01-04T09:00:00Z'], ['ok', false, '2027-01-05T10:00:00Z']]);
});

test('with the placeholder token it calls nobody', async () => {
  const { seen, result } = await run({ accounts: [], token: 'placeholder' });
  assert.equal(seen.mercury.length + seen.gets + seen.posts.length, 0);
  assert.equal(result, 'no bank token yet');
});

test('a refusal from the bank or from sync fails the run, and the error carries no response body', async () => {
  const bank = await run({ accounts: [], mercuryStatus: 403 });
  assert.equal(bank.error.message, 'mercury 403 /accounts');
  assert.equal(bank.seen.posts.length, 0);
  const sync = await run({ accounts: [{ id: 'acc1', status: 'active', currentBalance: 1 }], syncStatus: 503 });
  assert.equal(sync.error.message, 'sync GET 503');
});
