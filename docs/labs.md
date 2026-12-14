# Hands-on labs

Some exams are taken on a live system: you get tasks and a timer, and you type the commands yourself.
Examples are CKA, CKAD and CKS for Kubernetes, RHCSA and RHCE for Red Hat Enterprise Linux, and
EX280 for OpenShift. Flashcards and multiple-choice tests aren't enough for these. A lab is closer
to the real thing: a short scenario, tasks to do on your own practice system, a check for each task,
and a time budget.

Labs are made from your notes. Every solution step names the note it came from, or says
**Not in your notes**. Vault never guesses a step it can't back up.

**Vault never runs commands.** You work on your own practice system, such as kind, minikube,
OpenShift Local or a RHEL virtual machine. When a task has a check, you run the check command
yourself and paste what it prints. Vault compares it with what the task expects.

## Set up the exam

1. Open **Study → Labs** and pick the project for your exam, for example `CKA`.
2. Enter **Exam product** and **Exam version** from the exam's official page, for example
   `Kubernetes` and `v1.33`, then press **Save**. Vault doesn't guess the version.

The version is used in three places:
- The model is told which exam the lab is for.
- **Search the docs** from a lab starts with your exam's product and version. Change the version
  in the search to look at a newer one; results are labeled with the version they show.
- A solution step that cites a saved documentation page for another version is marked, for
  example "From v1.35 docs; your exam is v1.33".
- When you change the version, Labs lists the labs made for the old one and the saved
  documentation pages for another version, so you can redo or replace them. Labs made before you
  set a version, and pages marked "version unknown", aren't listed: there's nothing to compare.

## Exam objectives

Most exams publish a list of objectives (the "domains and competencies" or "exam objectives"
page). Paste it into **Exam objectives** in Labs, one objective per line, and press **Save
objectives**. Bullets and numbering are removed. Vault doesn't look up or guess the list.

Each objective then shows:
- the labs that cover it, matched on their words, or **No lab yet** with a **Make a lab** button
  that uses the objective as the topic;
- the notes in the project that match it, or "No notes match", which is a sign to save some
  documentation first.

Matching compares words, so it's a guide, not a grade: an objective worded very differently from
your notes may show as a gap.

## Make and do a lab

1. Optionally type a **Topic**, for example "Services and networking". Without one, the lab uses
   the whole project.
2. Press **Make a lab**. The lab is also saved as a `lab` note in the project, with its solutions
   at the end.
3. Press **Start timer** to practise at exam pace.
4. For each task:
   - **Show hint** gives a nudge without the answer.
   - **Show solution** lists the steps. Click a step's note to open it. For a step marked **Not in
     your notes**, **Search the docs** looks it up on a documentation server you turned on (see
     [Search the docs](docs-search.md)). Save the page as a note and the next lab can cite it.
   - **Check**: run the command shown and paste its output. Vault marks the task done, or says
     which expected text is missing.
   - **I couldn't do it** marks the task missed. The notes behind it come back in Study as cards
     that are due now, like quiz misses.

Without an AI model, Vault makes a simpler lab from the commands in your notes: one task per
section that has commands, with no checks.

## Not sure what to practise?

Press **Suggest a lab**. Vault suggests up to three things, each with the reason, and a button to
act on it:

| Suggestion | When | Button |
|---|---|---|
| An exam objective with no lab | It has notes; ranked higher when those notes are Shaky or not studied in Study | **Make this lab** |
| A lab to redo | It has tasks you marked "I couldn't do it"; ranked first in the last 7 days before the exam | **Open the lab** |
| A weak note | It's Shaky or not studied, and no lab cites it | **Make this lab** |
| Save documentation first | An objective has no matching notes, so a lab couldn't be grounded | **Search the docs** |

Suggestions come from fixed rules over your own objectives, notes and Study history; no AI model
chooses them, so the same data always gives the same suggestions. Vault never says you're ready
and never predicts a score.

## Limits

- Labs only use your notes. Save the documentation you need first; see [Search the docs](docs-search.md).
- A check compares text. It can't tell if a resource works, only that the output contains what
  the task expects.

Exam rules: labs are written from your notes and public documentation, never from real exam
questions. Don't save, share or recreate exam content.
