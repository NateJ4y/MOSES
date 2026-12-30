# MOSES Build Control

An independent, static planning dashboard for tracking the MOSES product vision, implementation roadmap, original Miro build plan, implementation evidence, tasks, risks, decisions and build journal.

## Run locally

Open `index.html` in a browser. No package installation, API keys, database, or paid service is required.

## Original-plan completion score

The Overview percentage is calculated from the 27 phases in the original Miro master checklist. Every phase is equally weighted; each phase has a manually assessed 0–100% capability-coverage estimate based on the current production source and deployment evidence.

This score is a planning estimate, not a claim of launch readiness or a live acceptance-test result. The detailed Miro Crosswalk page shows the evidence and remaining gaps for each phase. Adjust a phase's progress from the Build Tracker when new work is verified.

The separate engineering-gap and capability tasks do not change the 27-phase score. They remain visible in the task status, priority and roadmap metrics.

## State and privacy

Task statuses, task progress, added tasks, decisions and journal entries are saved in the current browser's local storage. Use **Export data** to download a JSON backup. Data is not synchronised across browsers or devices. Do not enter secrets or credentials.

## Deployment

Deploy this directory as the Vercel project root. It is a static HTML site and requires no build command.

## Accuracy

The reconciliation baseline uses the Miro board last edited on 4 October 2026 and the MOSES `main` source / production deployment on commit `f88f618` from 25 December 2026. GitHub verification passed and Vercel reported the production deployment READY.

The audit is source- and deployment-metadata-based. Live Supabase policies, private Vercel environment values, and authenticated production journeys were not independently inspected. Update progress only when implementation or a verification step has been demonstrated.
