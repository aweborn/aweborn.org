// The CloudFront function in infra/cloudformation.yml (SiteRoutesFunction) that decides which
// addresses are the game's. Its code is read out of the template and run here, so the test is
// of what gets deployed. No AWS.
//   node --test infra/test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const template = readFileSync(new URL('../cloudformation.yml', import.meta.url), 'utf8');
const block = /SiteRoutesFunction:[\s\S]*?FunctionCode: \|\n((?: {8}.*\n|\n)+)/.exec(template);
assert.ok(block, 'SiteRoutesFunction.FunctionCode found in the template');
const handler = new Function(`${block[1]}; return handler;`)();
const ask = (uri) => handler({ request: { uri, method: 'GET', headers: {}, querystring: {} } });

test("the game's own addresses are served by index.html", () => {
  for (const uri of ['/w/5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7', '/w/5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7/', '/w/', '/j', '/link', '/proto', '/proto/', '/proto/mobile-ui']) {
    assert.equal(ask(uri).uri, '/index.html', uri);
  }
});

test('the home page and real files pass through untouched', () => {
  for (const uri of ['/', '/index.html', '/about.html', '/programs.html', '/contact.html', '/404.html', '/robots.txt', '/sitemap.xml', '/proto/mobile-ui.html', '/assets/index-abc123.js', '/sw.js', '/order.html', '/favicon.svg']) {
    assert.equal(ask(uri).uri, uri, uri);
  }
});

test('an address that is nobody\'s passes through, so the bucket answers "not found"', () => {
  for (const uri of ['/nope', '/about-us', '/w', '/w/a/b', '/jx', '/links', '/linked/x', '/wp-admin', '/nope.png', '/assets/nope.js', '/api/nope']) {
    const out = ask(uri);
    assert.equal(out.uri, uri, uri);
    assert.equal(out.statusCode, undefined, uri);
  }
});

test('the text pages without ".html" are sent on to the page', () => {
  for (const name of ['about', 'programs', 'contact', 'giving', 'privacy', 'terms']) {
    for (const uri of [`/${name}`, `/${name}/`]) {
      const out = ask(uri);
      assert.equal(out.statusCode, 301, uri);
      assert.equal(out.headers.location.value, `/${name}.html`, uri);
    }
  }
});

test('the template answers 404 with the "not found" page, never 200 with the game', () => {
  assert.ok(!/ResponseCode: 200/.test(template), 'no error is turned into a 200');
  assert.equal((template.match(/ResponseCode: 404\n\s+ResponsePagePath: \/404\.html/g) ?? []).length, 2);
});
