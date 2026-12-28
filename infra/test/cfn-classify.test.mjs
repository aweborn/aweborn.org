// The rule for what the workflow may apply after a merge (infra/cfn-classify.mjs).
// No AWS: the change sets are files in ./change-sets (see its README).
//   node --test infra/test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classify, APPLY_STACKS, APPLY_TYPES } from '../cfn-classify.mjs';

const dir = fileURLToPath(new URL('./change-sets/', import.meta.url));
const load = (name) => JSON.parse(readFileSync(`${dir}${name}.json`, 'utf8'));
const run = (name, stack) => { const d = load(name); return classify(stack ?? d.StackName, d); };

test('a change in place to functions that exist is applied', () => {
  const r = run('modify-in-place');
  assert.equal(r.verdict, 'apply');
  assert.deepEqual(r.reasons, []);
  assert.equal(r.changes, 2);
});

test('a change in place to properties and tags is applied', () => {
  assert.equal(run('modify-in-place-tags').verdict, 'apply');
});

test('an added resource holds the whole stack, also next to a change in place', () => {
  const r = run('add');
  assert.equal(r.verdict, 'hold');
  assert.match(r.reasons.join('\n'), /`ReceiptsBucket` \(AWS::S3::Bucket\) would be added/);
});

test('a removed resource holds', () => {
  const r = run('remove');
  assert.equal(r.verdict, 'hold');
  assert.match(r.reasons.join('\n'), /would be removed/);
});

test('a replacement holds', () => {
  const r = run('replacement-true');
  assert.equal(r.verdict, 'hold');
  assert.match(r.reasons.join('\n'), /would be replaced/);
});

test('a conditional replacement holds', () => {
  const r = run('replacement-conditional');
  assert.equal(r.verdict, 'hold');
  assert.match(r.reasons.join('\n'), /may be replaced \(conditional\)/);
});

// The real shape of a runtime change (2026-12-28, the infra check of pull
// request #30): the function, and every resource that holds its address.
test('a runtime change applies on all three stacks, with the resources that only point at the function', () => {
  assert.deepEqual(run('modify-in-place-runtime-website'), { stack: 'aweborn-website', verdict: 'apply', reasons: [], changes: 4 });
  assert.deepEqual(run('modify-in-place-runtime-mail'), { stack: 'aweborn-mail', verdict: 'apply', reasons: [], changes: 2 });
  assert.deepEqual(run('modify-in-place-runtime-staff'), { stack: 'aweborn-staff', verdict: 'apply', reasons: [], changes: 6 });
});

test('a resource that points at a function holds when it also has a change of its own', () => {
  const r = run('follower-with-own-change');
  assert.equal(r.verdict, 'hold');
  assert.match(r.reasons.join('\n'), /`ForwardRule` \(AWS::SES::ReceiptRule\) may be replaced \(conditional\) \[Dynamic\/ResourceAttribute from Forwarder\.Arn; Static\/DirectModification\]/);
});

test('a resource that points at a function holds when that function is not in the change set', () => {
  assert.equal(run('follower-without-its-function').verdict, 'hold');
});

test('letting a following resource through does not let anything else through: a changed role still holds the stack', () => {
  const r = run('follower-next-to-a-held-role');
  assert.equal(r.verdict, 'hold');
  assert.equal(r.reasons.length, 1, r.reasons.join('\n'));
  assert.match(r.reasons[0], /`ForwarderRole` \(AWS::IAM::Role\)/);
});

test('every condition of a following resource counts', () => {
  const edit = (fn) => {
    const d = load('modify-in-place-runtime-mail');
    fn(d.Changes[1].ResourceChange, d);
    return classify('aweborn-mail', d).verdict;
  };
  const detail = (rc) => rc.Details[0];
  assert.equal(edit(() => {}), 'apply'); // the starting point really applies
  assert.equal(edit((rc) => { rc.Replacement = 'True'; }), 'hold');
  assert.equal(edit((rc) => { delete rc.Replacement; }), 'hold');
  assert.equal(edit((rc) => { rc.Action = 'Remove'; }), 'hold');
  assert.equal(edit((rc) => { delete rc.PhysicalResourceId; }), 'hold');
  assert.equal(edit((rc) => { rc.PolicyAction = 'ReplaceAndDelete'; }), 'hold');
  assert.equal(edit((rc) => { rc.Scope = ['Properties', 'DeletionPolicy']; }), 'hold');
  assert.equal(edit((rc) => { rc.Scope = ['Tags']; }), 'hold');
  assert.equal(edit((rc) => { rc.Details = []; }), 'hold');
  assert.equal(edit((rc) => { detail(rc).Evaluation = 'Static'; }), 'hold');
  assert.equal(edit((rc) => { detail(rc).ChangeSource = 'ParameterReference'; }), 'hold');
  assert.equal(edit((rc) => { detail(rc).ChangeSource = 'DirectModification'; }), 'hold');
  assert.equal(edit((rc) => { delete detail(rc).CausingEntity; }), 'hold');
  assert.equal(edit((rc) => { detail(rc).CausingEntity = 'ForwarderRole.Arn'; }), 'hold'); // not in this change set
  assert.equal(edit((rc) => { detail(rc).CausingEntity = 'ForwardRule.Arn'; }), 'hold'); // itself
  assert.equal(edit((rc) => { detail(rc).CausingEntity = 'Forwarder.SnapStartResponse.ApplyOn'; }), 'hold');
  assert.equal(edit((rc) => { detail(rc).CausingEntity = 'Forwarder.Version'; }), 'hold');
  assert.equal(edit((rc) => { detail(rc).CausingEntity = 'Forwarder'; }), 'hold'); // an attribute change needs its attribute
  assert.equal(edit((rc) => { detail(rc).Target.Attribute = 'Tags'; }), 'hold');
  // A reference to the function's name follows too; a reference with an attribute does not.
  assert.equal(edit((rc) => { detail(rc).ChangeSource = 'ResourceReference'; detail(rc).CausingEntity = 'Forwarder'; }), 'apply');
  assert.equal(edit((rc) => { detail(rc).ChangeSource = 'ResourceReference'; }), 'hold');
  // The function it follows has to pass the rule itself.
  assert.equal(edit((rc, d) => { d.Changes[0].ResourceChange.Replacement = 'True'; }), 'hold');
  assert.equal(edit((rc, d) => { d.Changes[0].ResourceChange.Details[0].Target.RequiresRecreation = 'Always'; }), 'hold');
});

test('aweborn-vps always holds, even for a change in place', () => {
  const r = run('vps-modify-in-place');
  assert.equal(r.verdict, 'hold');
  assert.match(r.reasons.join('\n'), /never applied/);
  // ... and even when there is nothing to change, or the JSON is not readable.
  assert.equal(classify('aweborn-vps', load('no-changes')).verdict, 'hold');
  assert.equal(classify('aweborn-vps', null).verdict, 'hold');
});

test('a stack outside the list holds: the roles stack, the operations server, an unknown name', () => {
  assert.equal(run('ci-modify-in-place').verdict, 'hold');
  for (const stack of ['aweborn-ci', 'aweborn-ops', 'aweborn-backups', 'aweborn-assets', 'aweborn-gpu', 'something-else']) {
    assert.equal(classify(stack, { ...load('modify-in-place'), StackName: stack }).verdict, 'hold', stack);
  }
});

test('a change in place to an IAM role holds: it can widen access', () => {
  const r = run('modify-iam-role');
  assert.equal(r.verdict, 'hold');
  assert.match(r.reasons.join('\n'), /`StripeCheckoutRole` \(AWS::IAM::Role\) would be changed in place/);
});

test('a changed deletion policy holds', () => {
  const r = run('modify-deletion-policy');
  assert.equal(r.verdict, 'hold');
  assert.match(r.reasons.join('\n'), /DeletionPolicy/);
});

test('an import holds', () => {
  assert.equal(run('import').verdict, 'hold');
});

test('no changes is "nothing", not an apply', () => {
  assert.equal(run('no-changes').verdict, 'nothing');
});

test('a change set that failed for another reason is an error', () => {
  const r = run('failed-other');
  assert.equal(r.verdict, 'error');
  assert.match(r.reasons[0], /undefined resource Nope/);
});

test('a change set with no resource change, an unread page, or not ready does not apply', () => {
  assert.equal(run('outputs-only').verdict, 'hold');
  assert.equal(run('more-pages').verdict, 'hold');
  assert.equal(run('still-creating').verdict, 'error');
});

test('a change set made for another stack is an error', () => {
  assert.equal(classify('aweborn-mail', load('modify-in-place')).verdict, 'error');
});

test('anything left out or unknown in a change does not apply', () => {
  const base = load('modify-in-place');
  const edit = (fn) => {
    const d = structuredClone(base);
    fn(d.Changes[0].ResourceChange, d.Changes[0], d);
    return classify('aweborn-website', d).verdict;
  };
  assert.equal(edit(() => {}), 'apply'); // the starting point really applies
  assert.equal(edit((rc) => { delete rc.Replacement; }), 'hold');
  assert.equal(edit((rc) => { delete rc.PhysicalResourceId; }), 'hold');
  assert.equal(edit((rc) => { rc.Action = 'Dynamic'; }), 'hold');
  assert.equal(edit((rc) => { rc.Details = []; }), 'hold');
  assert.equal(edit((rc) => { rc.Scope = []; }), 'hold');
  assert.equal(edit((rc) => { rc.PolicyAction = 'Delete'; }), 'hold');
  assert.equal(edit((rc) => { rc.Details[0].Target.RequiresRecreation = 'Always'; }), 'hold');
  assert.equal(edit((rc) => { delete rc.Details[0].Target.RequiresRecreation; }), 'hold');
  assert.equal(edit((rc) => { rc.Details[0].Target.Attribute = 'UpdateReplacePolicy'; }), 'hold');
  assert.equal(edit((rc) => { rc.ResourceType = 'AWS::Lambda::Permission'; }), 'hold');
  assert.equal(edit((rc, change) => { change.Type = 'Hook'; }), 'hold');
  assert.equal(edit((rc, change) => { delete change.ResourceChange; }), 'hold');
  assert.equal(edit((rc, change, d) => { delete d.Changes; }), 'error');
  assert.equal(edit((rc, change, d) => { d.ExecutionStatus = 'OBSOLETE'; }), 'error');
  for (const junk of [null, undefined, 'text', 7, [], {}]) {
    assert.notEqual(classify('aweborn-website', junk).verdict, 'apply');
  }
});

test('only "modify-in-place*" files apply; every other file in the folder does not', () => {
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    const d = load(f.replace(/\.json$/, ''));
    const verdict = classify(d.StackName, d).verdict;
    assert.equal(verdict === 'apply', f.startsWith('modify-in-place'), f);
  }
});

test('the lists are the ones the apply role is written for', () => {
  assert.deepEqual(APPLY_STACKS, ['aweborn-website', 'aweborn-mail', 'aweborn-staff']);
  assert.deepEqual(APPLY_TYPES, ['AWS::Lambda::Function']);
  // The role in infra/cloudformation-ci.yml names the same stacks, and no other, where it may execute.
  const ci = readFileSync(fileURLToPath(new URL('../cloudformation-ci.yml', import.meta.url)), 'utf8');
  const role = ci.slice(ci.indexOf('  InfraApplyRole:'), ci.indexOf('\nOutputs:'));
  const executeOn = role.slice(role.indexOf('Sid: ApplyOnTheseStacks'), role.indexOf('Sid: UpdateFunctions'));
  const named = [...executeOn.matchAll(/stack\/(aweborn-[a-z]+)\//g)].map((m) => m[1]);
  assert.deepEqual(named.sort(), [...APPLY_STACKS].sort());
});

test('the command line: JSON on stdout, the exit code says the verdict', () => {
  const cli = fileURLToPath(new URL('../cfn-classify.mjs', import.meta.url));
  const call = (stack, name) => spawnSync(process.execPath, [cli, stack, `${dir}${name}.json`], { encoding: 'utf8' });
  const ok = call('aweborn-website', 'modify-in-place');
  assert.equal(ok.status, 0);
  assert.equal(JSON.parse(ok.stdout).verdict, 'apply');
  assert.equal(call('aweborn-website', 'add').status, 2);
  assert.equal(call('aweborn-website', 'no-changes').status, 3);
  assert.equal(call('aweborn-website', 'failed-other').status, 1);
  assert.equal(call('aweborn-website', 'does-not-exist').status, 1);
  const stdin = spawnSync(process.execPath, [cli, 'aweborn-website', '-'], { input: 'not json', encoding: 'utf8' });
  assert.equal(stdin.status, 1);
  assert.equal(JSON.parse(stdin.stdout).verdict, 'error');
});
