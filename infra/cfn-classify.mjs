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

  for (const change of changes) {
    const rc = change?.ResourceChange;
    if (change?.Type !== 'Resource' || !rc || typeof rc !== 'object') {
      reasons.push(`a change of a kind this check does not know (Type: ${String(change?.Type)})`);
      continue;
    }
    const name = `\`${String(rc.LogicalResourceId)}\` (${String(rc.ResourceType)})`;

    if (rc.Action === 'Add') { reasons.push(`${name} would be added`); continue; }
    if (rc.Action === 'Remove') { reasons.push(`${name} would be removed`); continue; }
    if (rc.Action !== 'Modify') { reasons.push(`${name}: action ${String(rc.Action)} is not a change in place`); continue; }

    if (rc.Replacement === 'True') { reasons.push(`${name} would be replaced`); continue; }
    if (rc.Replacement === 'Conditional') { reasons.push(`${name} may be replaced (conditional)`); continue; }
    if (rc.Replacement !== 'False') {
      reasons.push(`${name}: the change set does not say whether it is replaced (Replacement: ${String(rc.Replacement)})`);
      continue;
    }
    if (!rc.PhysicalResourceId) { reasons.push(`${name} does not exist yet (no physical resource)`); continue; }
    if (rc.PolicyAction) { reasons.push(`${name}: a deletion or replacement policy would act (${String(rc.PolicyAction)})`); continue; }
    if (!APPLY_TYPES.includes(rc.ResourceType)) {
      reasons.push(`${name} would be changed in place, and the workflow does not apply that type (only ${APPLY_TYPES.join(', ')})`);
      continue;
    }

    const scope = Array.isArray(rc.Scope) ? rc.Scope : [];
    const outside = scope.filter((s) => !APPLY_SCOPES.includes(s));
    if (scope.length === 0) { reasons.push(`${name}: the change set does not say what part of it changes`); continue; }
    if (outside.length) { reasons.push(`${name}: its ${outside.join(', ')} would change`); continue; }

    const details = Array.isArray(rc.Details) ? rc.Details : [];
    if (details.length === 0) { reasons.push(`${name}: the change set gives no detail of what changes`); continue; }
    for (const d of details) {
      const t = d?.Target ?? {};
      const what = t.Name ? `${String(t.Attribute)}.${String(t.Name)}` : String(t.Attribute);
      if (!APPLY_SCOPES.includes(t.Attribute)) {
        reasons.push(`${name}: its ${what} would change`);
      } else if (t.Attribute === 'Properties' && t.RequiresRecreation !== 'Never') {
        reasons.push(`${name}: changing ${what} can recreate it (RequiresRecreation: ${String(t.RequiresRecreation)})`);
      }
    }
  }

  const unique = [...new Set(reasons)];
  return result(unique.length ? 'hold' : 'apply', unique, changes.length);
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
