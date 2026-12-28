// infra/cfn-apply.sh, run against a stand-in for the `aws` command (fake-aws.sh).
// What matters: it executes a change set only for a change in place, executes
// the one it read, and deletes every change set it does not execute.
//   node --test infra/test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, symlinkSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const script = join(here, '..', 'cfn-apply.sh');

function apply(fixture, args, env = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'cfn-apply-test-'));
  symlinkSync(join(here, 'fake-aws.sh'), join(tmp, 'aws'));
  const log = join(tmp, 'calls.log');
  const r = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env, ...env,
      PATH: `${tmp}:${process.env.PATH}`,
      FAKE_AWS_CHANGE_SET: join(here, 'change-sets', `${fixture}.json`),
      FAKE_AWS_LOG: log,
      GITHUB_STEP_SUMMARY: '',
    },
  });
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : [];
  // A change set is known by the id create-change-set answered with ("... => <id>" in the log).
  const created = calls.filter((c) => c.startsWith('create-change-set')).map((c) => c.split(' => ')[1]);
  const ids = (verb) => calls.filter((c) => c.startsWith(verb)).map((c) => /--change-set-name (\S+)/.exec(c)?.[1]);
  return { status: r.status, out: r.stdout, err: r.stderr, calls, created, described: ids('describe-change-set'), executed: ids('execute-change-set'), deleted: ids('delete-change-set') };
}

test('a change in place is executed, and it is the change set that was read', () => {
  const r = apply('modify-in-place', ['aweborn-website']);
  assert.equal(r.status, 0, r.out + r.err);
  assert.equal(r.created.length, 1);
  assert.match(r.created[0], /^arn:/);
  assert.deepEqual(r.described, r.created);
  assert.deepEqual(r.executed, r.created);
  assert.deepEqual(r.deleted, []);
  assert.match(r.out, /Applied 2 change\(s\)/);
  // Deployed parameters keep their values; one new in the template is not passed (it takes its default).
  const create = r.calls.find((c) => c.startsWith('create-change-set'));
  assert.match(create, /ParameterKey=HostedZoneId,UsePreviousValue=true/);
  assert.doesNotMatch(create, /BrandNewParameter/);
  assert.match(create, /--change-set-type UPDATE/);
});

for (const [fixture, why] of [
  ['add', /would be added/],
  ['remove', /would be removed/],
  ['replacement-true', /would be replaced/],
  ['modify-iam-role', /AWS::IAM::Role/],
  ['outputs-only', /no resource change/],
]) {
  test(`${fixture}: nothing is executed, the change set is deleted, the report says why`, () => {
    const r = apply(fixture, ['aweborn-website']);
    assert.equal(r.status, 4, r.out + r.err);
    assert.deepEqual(r.executed, []);
    assert.deepEqual(r.deleted, r.created);
    assert.match(r.out, /Waits for Alex\. Nothing applied\./);
    assert.match(r.out, why);
  });
}

test('a runtime change on aweborn-staff, receipt rules listed as conditional: that change set is executed', () => {
  const r = apply('modify-in-place-runtime-staff', ['aweborn-staff']);
  assert.equal(r.status, 0, r.out + r.err);
  assert.deepEqual(r.executed, r.created);
  assert.deepEqual(r.deleted, []);
  assert.match(r.out, /Applied 6 change\(s\)/);
});

test('a receipt rule with a change of its own on aweborn-mail: nothing is executed', () => {
  const r = apply('follower-with-own-change', ['aweborn-mail']);
  assert.equal(r.status, 4, r.out + r.err);
  assert.deepEqual(r.executed, []);
  assert.deepEqual(r.deleted, r.created);
  assert.match(r.out, /may be replaced/);
});

test('a conditional replacement on aweborn-staff: nothing is executed', () => {
  const r = apply('replacement-conditional', ['aweborn-staff']);
  assert.equal(r.status, 4, r.out + r.err);
  assert.deepEqual(r.executed, []);
  assert.deepEqual(r.deleted, r.created);
  assert.match(r.out, /may be replaced/);
});

test('aweborn-vps: no change set is even made', () => {
  const r = apply('vps-modify-in-place', ['aweborn-vps']);
  assert.equal(r.status, 4, r.out + r.err);
  assert.deepEqual(r.calls, []);
  assert.match(r.out, /never applied by the workflow/);
});

test('a stack outside the list: no change set is made', () => {
  for (const stack of ['aweborn-ci', 'aweborn-ops', 'nope']) {
    const r = apply('modify-in-place', [stack]);
    assert.equal(r.status, 4, r.out + r.err);
    assert.deepEqual(r.calls, []);
  }
});

test('in sync: nothing executed, exit 0', () => {
  const r = apply('no-changes', ['aweborn-website']);
  assert.equal(r.status, 0, r.out + r.err);
  assert.deepEqual(r.executed, []);
  assert.deepEqual(r.deleted, r.created);
  assert.match(r.out, /In sync/);
});

test('a failed change set: nothing executed, exit 1', () => {
  const r = apply('failed-other', ['aweborn-website']);
  assert.equal(r.status, 1, r.out + r.err);
  assert.deepEqual(r.executed, []);
  assert.deepEqual(r.deleted, r.created);
});

test('--dry-run never executes, even a change in place', () => {
  const r = apply('modify-in-place', ['--dry-run', 'aweborn-website']);
  assert.equal(r.status, 0, r.out + r.err);
  assert.deepEqual(r.executed, []);
  assert.deepEqual(r.deleted, r.created);
  assert.match(r.out, /Would apply 2 change\(s\)/);
});

test('a stack that does not exist, or is mid-update, is left alone', () => {
  const gone = apply('modify-in-place', ['aweborn-website'], { FAKE_AWS_NO_STACK: '1' });
  assert.equal(gone.status, 4, gone.out + gone.err);
  assert.deepEqual(gone.calls, []);
  const busy = apply('modify-in-place', ['aweborn-website'], { FAKE_AWS_STATE: 'UPDATE_IN_PROGRESS' });
  assert.equal(busy.status, 4, busy.out + busy.err);
  assert.deepEqual(busy.calls, []);
});

test('an update that rolls back is reported as an error', () => {
  const r = apply('modify-in-place', ['aweborn-website'], { FAKE_AWS_AFTER: 'UPDATE_ROLLBACK_COMPLETE' });
  assert.equal(r.status, 1, r.out + r.err);
  assert.equal(r.executed.length, 1);
  assert.match(r.out, /did not finish/);
});

test('with no stack named it goes through the three it may apply, and no other', () => {
  // (The one file answers for all three, so two of them report a wrong stack name; nothing may be executed.)
  const r = apply('modify-in-place', []);
  assert.equal(r.status, 1, r.out + r.err);
  assert.equal(r.created.length, 3);
  assert.deepEqual(r.executed, [r.created[0]]);
  assert.deepEqual(r.deleted, r.created.slice(1));
  const stacks = r.calls.filter((c) => c.startsWith('create-change-set')).map((c) => /--stack-name (\S+)/.exec(c)[1]);
  assert.deepEqual(stacks, ['aweborn-website', 'aweborn-mail', 'aweborn-staff']);
});

test('when a call fails half way, the change set is still deleted and nothing is executed', () => {
  const r = apply('modify-in-place', ['aweborn-website'], { FAKE_AWS_DESCRIBE_FAILS: '1' });
  assert.notEqual(r.status, 0);
  assert.equal(r.created.length, 1);
  assert.deepEqual(r.executed, []);
  assert.deepEqual(r.deleted, r.created);
  assert.match(r.out, /apply after a merge/); // the report so far is still printed
});
