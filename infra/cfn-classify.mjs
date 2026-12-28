#!/usr/bin/env node
// Decides whether a CloudFormation change set may be applied by the workflow
// (.github/workflows/infra.yml, job "apply") or waits for Alex.
//
//   node infra/cfn-classify.mjs <stack> <describe-change-set.json | ->
//
// Prints one JSON object: { stack, verdict, reasons, changes }.
// Exit codes: 0 = "apply"; 2 = "hold" (waits for Alex, reasons say why);
//             3 = "nothing" (the stack matches the repository); 1 = "error".
//
// It reads JSON and decides. It never calls AWS. infra/cfn-apply.sh calls it
// and executes only on "apply"; infra/cfn-preview.sh prints its answer.
//
// The rule (Alex, 2026-12-28: maintenance deploys by itself, nothing new that
// costs money): apply only when EVERY change is a Modify, in place, of a
// resource that already exists, of a type in APPLY_TYPES, in a stack in
// APPLY_STACKS. Anything this file does not recognise is a hold, never an apply.
//
// One more kind of row is let through, because every real runtime change has
// it (seen 2026-12-28, the infra check of pull request #30): a resource that
// only points at such a function. An API integration or a mail receipt rule
// holds the function's address, and CloudFormation lists it, sometimes as
// "replacement: Conditional", because it will not know the address is
// unchanged until it has updated the function. A function changed in place
// keeps its name and address, so nothing happens to that row. It is let
// through only when ALL of this holds (isFollower below): the resource exists;
// it is not marked "replacement: True"; only its Properties are listed; and
// every detail is "Dynamic", caused by the name (Ref) or the Arn of a function
// that is itself changed in place by this same change set and passed the rule
// above. A row with any detail of its own (a "Static" one, a change written in
// the template) is judged by the rule above, and holds. The apply role has no
// permission on such resources, so if AWS did touch one the update would fail
// and roll back.
//
// The workflow pins this file by checksum. After changing it, the pin in
// .github/workflows/infra.yml has to be updated by Alex, or the apply job stops.

// Stacks the workflow may apply. The role InfraApplyRole in
// infra/cloudformation-ci.yml names the same three; keep them the same.
//   aweborn-vps: never (the game server; Alex's, by the role file).
//   aweborn-ci:  holds the roles the workflows use, the apply role included.
//   aweborn-ops: the machine the agents run on.
//   aweborn-backups, aweborn-assets: nothing of an APPLY_TYPES type in them.
export const APPLY_STACKS = ['aweborn-website', 'aweborn-mail', 'aweborn-staff'];

// Resource types the workflow may modify in place. The apply role holds the
// update permissions of exactly these (the type's registry schema,
// handlers.update.permissions). IAM roles, users and resource policies are
// left out on purpose: a change in place to one of them can widen access.
export const APPLY_TYPES = ['AWS::Lambda::Function'];

// What of a resource may change. DeletionPolicy and UpdateReplacePolicy are
// left out: turning Retain into Delete is "in place" and not maintenance.
const APPLY_SCOPES = ['Properties', 'Tags', 'Metadata'];

// A follower may only be caused by these of a function: its name and its
// address. Neither changes when a function is changed in place.
const FOLLOW_SOURCES = ['ResourceReference', 'ResourceAttribute'];
const FOLLOW_ATTRIBUTES = ['Arn'];

const NO_CHANGES = [/didn't contain changes/i, /no updates are to be performed/i];

/**
 * @param {string} stack the stack name the change set was made for
 * @param {unknown} desc the output of `aws cloudformation describe-change-set --output json`
 * @returns {{stack: string, verdict: 'apply'|'hold'|'nothing'|'error', reasons: string[], changes: number}}
 */
export function classify(stack, desc) {
  const result = (verdict, reasons, changes = 0) => ({ stack, verdict, reasons, changes });

  if (typeof stack !== 'string' || !stack) return result('error', ['no stack name given']);
  if (stack === 'aweborn-vps') {
    return result('hold', ['`aweborn-vps` is never applied by the workflow: the game server is Alex\'s']);
  }
  if (!APPLY_STACKS.includes(stack)) {
    return result('hold', [`\`${stack}\` is not a stack the workflow applies (only ${APPLY_STACKS.join(', ')})`]);
  }

  if (!desc || typeof desc !== 'object' || Array.isArray(desc)) {
    return result('error', ['the change set description is not a JSON object']);
  }
  if (desc.StackName !== undefined && desc.StackName !== stack) {
    return result('error', [`the change set is for \`${String(desc.StackName)}\`, not \`${stack}\``]);
  }

  const status = desc.Status;
  if (status === 'FAILED') {
    const why = String(desc.StatusReason ?? '');
    if (NO_CHANGES.some((re) => re.test(why))) return result('nothing', []);
    return result('error', [`the change set failed: ${why || 'no reason given'}`]);
  }
  if (status !== 'CREATE_COMPLETE') {
    return result('error', [`the change set is not ready (Status: ${String(status)})`]);
  }
  if (desc.ExecutionStatus !== 'AVAILABLE') {
    return result('error', [`the change set cannot be executed (ExecutionStatus: ${String(desc.ExecutionStatus)})`]);
  }
  if (!Array.isArray(desc.Changes)) {
    return result('error', ['the change set description has no list of changes']);
  }

  const changes = desc.Changes;
  const reasons = [];
  if (desc.NextToken) reasons.push('the list of changes is incomplete (more pages were not read)');
  if (changes.length === 0) {
    reasons.push('the change set lists no resource change but is not empty (outputs or other template parts changed)');
  }

  // First the rows judged on their own: which functions are changed in place
  // and pass. Then every row again, where a row that only follows one of those
  // functions is let through.
  const direct = new Map();
  for (const change of changes) direct.set(change, judgeDirect(change));
  const passed = new Set();
  for (const [change, why] of direct) {
    if (why.length === 0) passed.add(change.ResourceChange.LogicalResourceId);
  }
  for (const change of changes) {
    if (!isFollower(change, passed)) reasons.push(...direct.get(change));
  }

  const unique = [...new Set(reasons)];
  return result(unique.length ? 'hold' : 'apply', unique, changes.length);
}

// The rule for one row on its own. Returns the reasons it holds; none = it passes.
function judgeDirect(change) {
  const reasons = [];
  const rc = change?.ResourceChange;
  if (change?.Type !== 'Resource' || !rc || typeof rc !== 'object') {
    return [`a change of a kind this check does not know (Type: ${String(change?.Type)})`];
  }
  const name = `\`${String(rc.LogicalResourceId)}\` (${String(rc.ResourceType)})`;

  if (rc.Action === 'Add') return [`${name} would be added`];
  if (rc.Action === 'Remove') return [`${name} would be removed`];
  if (rc.Action !== 'Modify') return [`${name}: action ${String(rc.Action)} is not a change in place`];

  if (rc.Replacement === 'True') return [`${name} would be replaced`];
  if (rc.Replacement === 'Conditional') return [`${name} may be replaced (conditional)${causes(rc)}`];
  if (rc.Replacement !== 'False') {
    return [`${name}: the change set does not say whether it is replaced (Replacement: ${String(rc.Replacement)})`];
  }
  if (!rc.PhysicalResourceId) return [`${name} does not exist yet (no physical resource)`];
  if (rc.PolicyAction) return [`${name}: a deletion or replacement policy would act (${String(rc.PolicyAction)})`];
  if (!APPLY_TYPES.includes(rc.ResourceType)) {
    return [`${name} would be changed in place, and the workflow does not apply that type (only ${APPLY_TYPES.join(', ')})${causes(rc)}`];
  }

  const scope = Array.isArray(rc.Scope) ? rc.Scope : [];
  const outside = scope.filter((s) => !APPLY_SCOPES.includes(s));
  if (scope.length === 0) return [`${name}: the change set does not say what part of it changes`];
  if (outside.length) return [`${name}: its ${outside.join(', ')} would change`];

  const details = Array.isArray(rc.Details) ? rc.Details : [];
  if (details.length === 0) return [`${name}: the change set gives no detail of what changes`];
  for (const d of details) {
    const t = d?.Target ?? {};
    const what = t.Name ? `${String(t.Attribute)}.${String(t.Name)}` : String(t.Attribute);
    if (!APPLY_SCOPES.includes(t.Attribute)) {
      reasons.push(`${name}: its ${what} would change`);
    } else if (t.Attribute === 'Properties' && t.RequiresRecreation !== 'Never') {
      reasons.push(`${name}: changing ${what} can recreate it (RequiresRecreation: ${String(t.RequiresRecreation)})`);
    }
  }
  return reasons;
}

// What the change set says caused a row, for the report: when a row holds that
// someone expected to follow a function, this shows which condition it missed.
function causes(rc) {
  const list = (Array.isArray(rc.Details) ? rc.Details : []).map((d) =>
    `${String(d?.Evaluation)}/${String(d?.ChangeSource)}${d?.CausingEntity ? ` from ${String(d.CausingEntity)}` : ''}`);
  return list.length ? ` [${[...new Set(list)].join('; ')}]` : '';
}

// A row that only points at a function this change set changes in place.
// `passed` holds the logical names of the functions that passed judgeDirect.
function isFollower(change, passed) {
  const rc = change?.ResourceChange;
  if (change?.Type !== 'Resource' || !rc || typeof rc !== 'object') return false;
  if (rc.Action !== 'Modify' || !rc.PhysicalResourceId || rc.PolicyAction) return false;
  if (rc.Replacement !== 'False' && rc.Replacement !== 'Conditional') return false;
  if (passed.has(rc.LogicalResourceId)) return false;
  if (!Array.isArray(rc.Scope) || rc.Scope.length !== 1 || rc.Scope[0] !== 'Properties') return false;
  if (!Array.isArray(rc.Details) || rc.Details.length === 0) return false;
  return rc.Details.every((d) => {
    if (d?.Target?.Attribute !== 'Properties') return false;
    if (d.Evaluation !== 'Dynamic' || !FOLLOW_SOURCES.includes(d.ChangeSource)) return false;
    if (typeof d.CausingEntity !== 'string') return false;
    const [cause, attribute, ...rest] = d.CausingEntity.split('.');
    if (rest.length || !passed.has(cause)) return false;
    return d.ChangeSource === 'ResourceReference'
      ? attribute === undefined
      : FOLLOW_ATTRIBUTES.includes(attribute);
  });
}

const EXIT = { apply: 0, error: 1, hold: 2, nothing: 3 };

async function main(argv) {
  const [stack, file] = argv;
  if (!stack || !file) {
    console.error('usage: node infra/cfn-classify.mjs <stack> <describe-change-set.json | ->');
    return 1;
  }
  const { readFileSync } = await import('node:fs');
  let out;
  try {
    out = classify(stack, JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8')));
  } catch (e) {
    out = { stack, verdict: 'error', reasons: [`could not read the change set: ${e.message}`], changes: 0 };
  }
  console.log(JSON.stringify(out));
  return EXIT[out.verdict] ?? 1;
}

const { fileURLToPath } = await import('node:url');
const { realpathSync } = await import('node:fs');
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
