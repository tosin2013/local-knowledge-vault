/**
 * Offline smoke for hands-on labs (#464): generation from notes (model and
 * no-model), citations checked against the notes sent, "Not in your notes",
 * the exam version, checking pasted output, and missed tasks back into Study.
 * The model is a stub; nothing leaves the machine.
 *
 *   npm run test:labs
 */
import fs from 'fs'
import os from 'os'
import path from 'path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lkv-labs-'))
process.env.LKV_USER_DATA_DIR = tmp
process.env.LKV_OLLAMA_URL = 'http://127.0.0.1:9'
process.env.LKV_LMSTUDIO_URL = 'http://127.0.0.1:9/v1'

let passed = 0
let failed = 0
function assert(cond: boolean, msg: string): void {
  if (cond) {
    passed++
    console.log(`  ✓ ${msg}`)
  } else {
    failed++
    console.error(`  ✗ ${msg}`)
  }
}
function throws(fn: () => unknown, re: RegExp, msg: string): void {
  try {
    fn()
    assert(false, `${msg} (did not throw)`)
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    assert(re.test(m), `${msg} — "${m}"`)
  }
}

const DEPLOY = [
  '# Deployments',
  'A Deployment keeps a set number of Pods running.',
  '```',
  'kubectl create deployment web --image=nginx --replicas=3',
  '```',
  '# Services',
  'Expose a Deployment so other Pods can reach it.',
  '```',
  'kubectl expose deployment web --port=80',
  '```',
].join('\n')

const SAVED_DOC = [
  'Source URL: https://example.test/docs/v1.35/scale.md',
  'From: Context7 documentation search · /kubernetes/website · version v1.35',
  'Saved: 2026-12-14T00:00:00.000Z',
  '',
  '---',
  'Run `kubectl scale deployment web --replicas=5` to change the replica count.',
].join('\n')

async function main(): Promise<void> {
  console.log('\n=== Local Knowledge Vault — hands-on labs (#464) ===\n')
  const db = require('../electron/db') as typeof import('../electron/db')
  const labs = require('../electron/labs') as typeof import('../electron/labs')
  db.initDb(path.join(tmp, 'test.sqlite'))
  const deploy = db.createItem({ title: 'Deployments and Services', body: DEPLOY, kind: 'note', para: 'resources', project: 'CKA' })
  const doc = db.createItem({ title: 'Scale a Deployment', body: SAVED_DOC, kind: 'note', para: 'resources', project: 'CKA' })
  db.createItem({ title: 'Old practice test', body: 'Q1 kubectl get pods', kind: 'practice-test', para: 'projects', project: 'CKA' })
  db.createItem({ title: 'Prose only', body: 'Photosynthesis makes sugar from light.', kind: 'note', para: 'resources', project: 'Bio' })

  console.log('Exam version')
  const s0 = db.getProjectSettings('CKA')
  assert(s0.examProduct === null && s0.examVersion === null, 'no exam version until the user enters one')
  const s1 = db.setProjectExamVersion('CKA', '  Kubernetes ', ' v1.33 ')
  assert(s1.examProduct === 'Kubernetes' && s1.examVersion === 'v1.33', 'saves product and version, trimmed')
  db.setProjectExamDate('CKA', '2027-01-15')
  const s2 = db.getProjectSettings('CKA')
  assert(s2.examDate === '2027-01-15' && s2.examVersion === 'v1.33', 'the exam date and version are kept side by side')
  assert(db.setProjectExamVersion('Bio', '', '').examVersion === null, 'empty clears')
  throws(() => db.setProjectExamVersion(' ', 'x', '1'), /Pick a project/, 'needs a project')

  console.log('\nPure helpers')
  assert(labs.noteDocVersion(SAVED_DOC) === 'v1.35' && labs.noteDocVersion(DEPLOY) === null && labs.noteDocVersion('From: Context7 documentation search · version unknown') === null, 'reads the version of a saved doc page')
  assert(labs.sameVersion('v1.33', '1.33') && labs.sameVersion('10', '10.0') && !labs.sameVersion('1.33', '1.35') && !labs.sameVersion('', ''), 'compares versions loosely')
  assert(labs.normalizeOutput('  "3"\n  Running ') === '3 running', 'normalizes output')
  assert(labs.missingExpected('3\nRunning', 'replicas: 3   STATUS: running').length === 0, 'finds every expected piece')
  const miss = labs.missingExpected('3\nport: 80', "'5'")
  assert(miss.length === 2 && miss[0] === '3', 'lists the pieces that are missing')

  console.log('\nGenerating with a model')
  let sentPrompt = ''
  const modelLab = {
    scenario: `Your team needs a web app [${deploy.id}].`,
    minutes: 20,
    tasks: [
      {
        title: 'Create a deployment web with 3 replicas',
        hint: 'Use the create deployment command.',
        steps: [
          { text: 'kubectl create deployment web --image=nginx --replicas=3', id: deploy.id },
          { text: `kubectl scale deployment web --replicas=3 [${doc.id}]`, id: '' },
          { text: 'kubectl rollout status deployment/web', id: '' },
          { text: 'made-up step', id: 'itm_not_sent' },
        ],
        check: { command: "kubectl get deploy web -o jsonpath='{.spec.replicas}'", expect: '3' },
      },
      { title: 'Expose it on port 80', hint: '', steps: [{ text: 'kubectl expose deployment web --port=80', id: deploy.id }], check: { command: 'kubectl get svc web', expect: '80/TCP' } },
      { title: 'No steps', steps: [] },
      { title: '', steps: [{ text: 'x', id: deploy.id }] },
      'junk',
    ],
  }
  const gen = async (input: { system?: string; prompt: string }) => {
    sentPrompt = input.prompt
    return { ok: true as const, text: '```json\n' + JSON.stringify(modelLab) + '\n```' }
  }
  const r = await labs.generateLab({ project: 'CKA' }, { generate: gen })
  const lab = r.lab!
  assert(!!lab && !r.offline && !r.notice, 'makes a lab from the model')
  assert(sentPrompt.includes(deploy.id) && sentPrompt.includes(doc.id) && !sentPrompt.includes('Old practice test'), 'sends the notes, not practice tests')
  assert(sentPrompt.includes('Kubernetes v1.33'), 'tells the model the exam version')
  assert(lab.tasks.length === 2 && lab.minutes === 20 && lab.examVersion === 'v1.33', 'keeps valid tasks, the time budget and the exam version')
  const steps = lab.tasks[0].steps
  assert(steps[0].sourceId === deploy.id && steps[0].sourceTitle === 'Deployments and Services', 'a step cites its note')
  assert(steps[1].sourceId === doc.id && steps[1].noteVersion === 'v1.35' && !steps[1].text.includes('itm_'), 'a citation in the text counts; a saved doc page carries its version')
  assert(steps[2].sourceId === null && steps[3].sourceId === null, 'a step with no note, or a note that was not sent, is "Not in your notes"')
  assert(!lab.scenario.includes('itm_'), 'citation markers are taken out of the text')

  const note = db.getItem(lab.itemId)!
  assert(note.kind === 'lab' && note.project === 'CKA' && note.title === 'Lab: CKA', 'saves a lab note in the project')
  assert(note.body.includes(`[${deploy.id}]`) && note.body.includes('(Not in your notes)') && note.body.indexOf('## Solutions') > note.body.indexOf('## Tasks'), 'the note lists tasks first, then cited solutions')
  assert(labs.getLab(lab.id)?.tasks.length === 2, 'the lab can be opened again')
  const listed = labs.listLabs('CKA')
  assert(listed.length === 1 && listed[0].total === 2 && listed[0].done === 0 && labs.listLabs('Bio').length === 0 && labs.listLabs().length === 1, 'lists labs by project')

  console.log('\nTopic, no notes, no model')
  const topical = await labs.generateLab({ project: 'CKA', topic: 'expose port' }, { generate: async (i) => { sentPrompt = i.prompt; return { ok: false as const, error: 'down' } } })
  assert(sentPrompt.includes('about "expose port"') && !sentPrompt.includes(doc.id), 'a topic picks matching notes')
  assert(!!topical.lab && topical.offline === true && /No AI model answered/.test(topical.notice ?? ''), 'without a model, tasks come from the commands in the notes')
  assert(topical.lab!.tasks.every((t) => t.steps.every((s) => s.sourceId === deploy.id)) && topical.lab!.tasks.some((t) => t.steps[0].text === 'kubectl expose deployment web --port=80'), 'and every step cites its note')
  const ungrounded = await labs.generateLab({ project: 'CKA', topic: 'deployment' }, { generate: async () => ({ ok: true as const, text: JSON.stringify({ tasks: [{ title: 't', steps: [{ text: 'guess', id: '' }] }] }) }) })
  assert(!!ungrounded.lab && /didn’t check out/.test(ungrounded.notice ?? ''), 'a model lab with no cited step is not used')
  const prose = await labs.generateLab({ project: 'Bio' }, { generate: async () => ({ ok: false as const, error: 'down' }) })
  assert(prose.lab === null && prose.offline === true && /no commands/.test(prose.notice ?? ''), 'notes with no commands and no model → a clear notice, no lab')
  const none = await labs.generateLab({ project: 'CKA', topic: 'zzzqqq' }, { generate: gen })
  assert(none.lab === null && none.notFound === true && /No notes in CKA match/.test(none.notice ?? ''), 'nothing matches → "no notes", no model call needed')
  const empty = await labs.generateLab({ project: 'Nothing' }, { generate: gen })
  assert(empty.notFound === true && /no notes/.test(empty.notice ?? ''), 'an empty project → "no notes"')
  let threw = false
  try { await labs.generateLab({ project: '' }) } catch { threw = true }
  assert(threw, 'needs a project')

  console.log('\nChecking pasted output')
  const blank = labs.checkLabTask({ labId: lab.id, taskIndex: 0, output: '   ' })
  assert(!blank.pass && /Paste what the check command printed/.test(blank.say), 'empty output asks for the output')
  const wrong = labs.checkLabTask({ labId: lab.id, taskIndex: 0, output: "'2'" })
  assert(!wrong.pass && wrong.missing[0] === '3' && /should contain “3”/.test(wrong.say) && wrong.lab.tasks[0].status === 'todo', 'wrong output says what differs')
  const right = labs.checkLabTask({ labId: lab.id, taskIndex: 0, output: "'3'" })
  assert(right.pass && right.lab.tasks[0].status === 'done' && labs.getLab(lab.id)!.tasks[0].lastOutput === "'3'", 'matching output marks the task done and is kept')
  assert(labs.listLabs('CKA').find((l) => l.id === lab.id)?.done === 1, 'progress shows in the list')
  throws(() => labs.checkLabTask({ labId: topical.lab!.id, taskIndex: 0, output: 'x' }), /no check/, 'a task without a check says so')
  throws(() => labs.checkLabTask({ labId: lab.id, taskIndex: 9, output: 'x' }), /not in this lab/, 'an unknown task is refused')
  throws(() => labs.checkLabTask({ labId: 'lab_nope', taskIndex: 0, output: 'x' }), /deleted/, 'an unknown lab is refused')

  console.log('\nMissed tasks come back in Study')
  const missed = labs.missLabTask(lab.id, 1)
  const cards = db.getDb().prepare('SELECT COUNT(*) AS c FROM study_cards WHERE item_id = ?').get(deploy.id) as { c: number }
  assert(missed.lab.tasks[1].status === 'missed' && missed.cards > 0 && Number(cards.c) > 0, 'the notes behind a missed task become Study cards')
  const again = labs.missLabTask(lab.id, 1)
  const due = db.getDb().prepare("SELECT COUNT(*) AS c FROM card_schedule cs JOIN study_cards sc ON sc.id = cs.card_id WHERE sc.item_id = ? AND cs.due_at <= ?").get(deploy.id, new Date().toISOString()) as { c: number }
  assert(again.cards > 0 && Number(due.c) > 0, 'missing again makes those cards due now')

  console.log('\nExam objectives')
  assert(JSON.stringify(db.splitObjectives('1. Create deployments\n- Create deployments\n  • Expose services   \n\n2.1 Back up etcd')) === JSON.stringify(['Create deployments', 'Expose services', 'Back up etcd']), 'pasted objectives: bullets and numbers removed, blanks and repeats dropped')
  assert(db.getProjectSettings('CKA').examObjectives?.length === 0 && labs.examCoverage('CKA').length === 0, 'no objectives until the user pastes them')
  const withObj = db.setProjectExamObjectives('CKA', 'Expose a deployment on a port\nConfigure network policies\nZzz unknown topic')
  assert(withObj.examObjectives?.length === 3 && withObj.examVersion === 'v1.33', 'saves objectives next to the exam version')
  assert(labs.matchWords('The Services and Pods') .join() === 'service,pod' && labs.coversObjective('Expose services', 'kubectl expose service') && !labs.coversObjective('Configure network policies', 'network') && !labs.coversObjective('the and', 'x'), 'matching: half the words, plurals ignored')
  const cov = labs.examCoverage('CKA')
  assert(cov.length === 3 && cov[0].labs.some((l) => l.id === topical.lab!.id) && cov[0].notes.some((n) => n.id === deploy.id), 'an objective lists the labs and notes that cover it')
  assert(cov[1].labs.length === 0 && cov[2].labs.length === 0 && cov[2].notes.length === 0, 'an objective nothing covers shows as a gap')
  assert(!cov.some((c) => c.notes.some((n) => n.id === lab.itemId)), 'lab notes don\'t count as notes covering an objective')
  const made = await labs.generateLab({ project: 'CKA', topic: 'Zzz unknown topic' }, { generate: gen })
  assert(made.notFound === true, '(a topic nothing matches makes no lab)')
  db.setProjectExamObjectives('CKA', 'Configure network policies\nExpose a deployment on a port')
  const fromObjective = await labs.generateLab({ project: 'CKA', topic: 'Expose a deployment on a port' }, { generate: gen })
  assert(!!fromObjective.lab && labs.examCoverage('CKA')[1].labs.some((l) => l.id === fromObjective.lab!.id), 'a lab made for an objective covers it')
  throws(() => db.setProjectExamObjectives('', 'x'), /Pick a project/, 'objectives need a project')
  assert(labs.examCoverage('').length === 0, 'no project, no coverage')

  console.log('\nChanging the exam version')
  const same = labs.versionLeftovers('CKA')
  assert(same.examVersion === 'v1.33' && same.labs.length === 0 && same.notes.length === 1 && same.notes[0].id === doc.id && same.notes[0].version === 'v1.35', 'with the version unchanged: only a doc page saved for another version is listed')
  db.setProjectExamVersion('CKA', 'Kubernetes', '1.34')
  const moved = labs.versionLeftovers('CKA')
  assert(moved.labs.length >= 3 && moved.labs.every((l) => l.version === 'v1.33') && moved.notes.length === 1, 'after a change, labs made for the old version are listed')
  db.setProjectExamVersion('CKA', 'Kubernetes', '1.33.0')
  assert(labs.versionLeftovers('CKA').labs.length === 0, '"1.33.0" is the same version as "v1.33"')
  db.setProjectExamVersion('CKA', 'Kubernetes', '')
  const noVer = labs.versionLeftovers('CKA')
  assert(noVer.examVersion === null && noVer.labs.length === 0 && noVer.notes.length === 0 && labs.versionLeftovers('').labs.length === 0, 'no exam version, nothing to compare')
  db.setProjectExamVersion('CKA', 'Kubernetes', 'v1.33')

  console.log('\nDeleting')
  db.deleteItem(note.id)
  assert(labs.getLab(lab.id) === null && labs.listLabs('CKA').length === 3, 'deleting the lab note removes the lab')

  console.log(`\n${passed} passed, ${failed} failed`)
  fs.rmSync(tmp, { recursive: true, force: true })
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
