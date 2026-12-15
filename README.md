# Flawment

[![CI](https://github.com/natalia-kut/flawment/actions/workflows/ci.yml/badge.svg)](https://github.com/natalia-kut/flawment/actions/workflows/ci.yml)
[![CodeQL](https://github.com/natalia-kut/flawment/actions/workflows/codeql.yml/badge.svg)](https://github.com/natalia-kut/flawment/actions/workflows/codeql.yml)

Flawment is an early-stage project management application built with Next.js 16
(App Router), React 19, TypeScript, Tailwind CSS 4, Prisma 7, and PostgreSQL 17.
Try it at [flawment.vercel.app](https://flawment.vercel.app).

- **Projects and tasks:** stages, a board across projects, task pages with
  comments and files.
- **Documents:** written from a project's live data, with a pace forecast, a stage
  roadmap and a team plan.
- **People and teams:** profiles, statuses, job titles and time off. Anyone can
  register, or an administrator adds a person, who gets an email with a one-time link
  to set their password; the same kind of link resets a forgotten one. Accounts of
  people who left are deactivated, not deleted, so their work keeps its author.
- **Flawiusz:** an AI assistant that answers questions about projects, tasks, deadlines,
  time off and the team, edits tasks, plans new projects, drafts emails and creates
  document templates.
- **Notifications and integrations:** a notification bell, Slack and Discord channels
  per project, daily deadline reminders, a calendar feed, personal access tokens, and an
  MCP server for AI assistants such as Claude.

![Dashboard with the Flawiusz assistant, key numbers, a calendar and upcoming tasks](.github/screenshots/dashboard.webp)

<details>
<summary>More screenshots</summary>

| Project page | Tasks board |
| --- | --- |
| ![Project page with progress, status, period and the open tasks](.github/screenshots/project.webp) | ![Tasks board grouped by project, with filters](.github/screenshots/tasks.webp) |
| **Task page** | **Documents** |
| ![Task page with a file, a discussion and the details panel](.github/screenshots/task.webp) | ![Weekly update generated from a project's data](.github/screenshots/documents.webp) |
| **Notifications** | **Slack and Discord** |
| ![The notification bell open over the dashboard, with unread comments, status changes and a reminder](.github/screenshots/notifications.webp) | ![A project's Integrations tab with a Discord and a Slack channel](.github/screenshots/integrations.webp) |
| **Adding a person** | **Setting a password from the link** |
| ![The People page's Add a person dialog showing the one-time link to send to the new person](.github/screenshots/invite.webp) | ![The page the link opens, where the new person chooses a password](.github/screenshots/set-password.webp) |

Shown with the sample data from `npm run db:seed`.

</details>

How it all works is in the **[Wiki](https://github.com/natalia-kut/flawment/wiki)**.

## Quick start

Works on Windows and macOS. Install first:

- [Node.js](https://nodejs.org/) **24 LTS**, including npm. Prisma also supports
  Node.js 20.19+ and 22.12+ on their respective release lines.
- [Docker Desktop](https://www.docker.com/products/docker-desktop/), started and
  ready. On Windows, use Linux containers (the WSL 2 backend is supported).
- Docker Compose v2 supporting `up --wait` (included with current Docker Desktop).

Clone the repository, open a terminal in its root directory, then run:

```sh
npm run bootstrap
npm run dev
```

Bootstrap installs dependencies, creates `.env`, starts PostgreSQL and Mailpit in Docker, applies
migrations and adds an administrator; it is safe to rerun. Open
[http://localhost:3000](http://localhost:3000) and register, or sign in as the local
administrator: `admin@flawment.local` / `FlawmentAdmin123!`.
Email the app sends locally (invitations, password links) lands in Mailpit at
[http://localhost:8025](http://localhost:8025).

For sample projects and people, run `npm run db:seed` before anyone registers (it skips
a database that already has users); the sample
people sign in with `flawment123`.

Something not working? See
[Setup and configuration](https://github.com/natalia-kut/flawment/wiki/Setup-and-configuration).

## Commands

| Command | Purpose |
| --- | --- |
| `npm run bootstrap` | Install dependencies, prepare `.env`, start DB, migrate, generate client |
| `npm run dev` | Start the development server |
| `npm run db:up` | Start PostgreSQL and wait for it to be healthy |
| `npm run db:down` | Stop Compose services, keeping database data |
| `npm run db:migrate -- --name describe_change` | Create/apply a migration after editing the Prisma schema |
| `npm run db:deploy` | Apply committed migrations without prompts |
| `npm run db:generate` | Regenerate Prisma Client after schema changes |
| `npm run db:seed` | Add optional sample data to an empty database |
| `npm run db:seed:admin` | Add the administrator to an existing installation |
| `npm run db:demo` | Bring the sample projects up to date with today |
| `npm test` | Run unit tests |
| `npm run test:integration` | Run integration tests on their own database (`flawment_test`, created and migrated for them) |
| `npm run lint` | Run ESLint |
| `npm run build` | Create a production build |
| `npm run start` | Serve the production build |

After pulling dependency or migration changes, rerun bootstrap. After editing
`prisma/schema.prisma`, run `db:migrate` and then `db:generate`, and commit the
resulting migration.

## Set up Flawiusz

Flawiusz uses the free
[NVIDIA: Nemotron 3.5 Super VL](https://openrouter.ai/nvidia/nemotron-3.5-super-vl)
model through [OpenRouter](https://openrouter.ai/). The app works without Flawiusz;
the chat then shows that the assistant is not set up.

1. Create an API key at [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys).
2. Add these lines to `.env`:

   ```dotenv
   LLM_BASE_URL=https://openrouter.ai/api/v1
   LLM_MODEL=nvidia/nemotron-3.5-super-vl:free
   LLM_API_KEY=sk-or-...
   ```

3. Restart `npm run dev`.

Without credits, OpenRouter allows 50 requests a day to free models, and one question can
take several. Past the limit, Flawiusz says it is unavailable until the limit resets at
midnight UTC.

### What Flawiusz can do

- **Answer questions** about your projects (status, stages, members), tasks (open, overdue,
  this or last week), recent comments across a project, who is away, workload per person or project, and
  what is new in your notifications. It knows who is asking, so "my tasks" needs no name.
- **Change tasks** when asked: add them, edit their title, description, priority,
  deadline, assignee or stage, move them on the board and comment, with your permissions.
  Deleting takes a click on **Delete** on the card it shows.
- **Run a project** you manage: add and change stages, edit the project's details and
  status, and bring people in.
- **Record your time off**, or cancel it.
- **Link** the tasks and projects it mentions, so you can open them from the chat.
- **Suggest your next message:** it shows in the empty message box; **Tab** or **→** puts it
  in, ready to send. It comes with the answer, so it uses no extra request.
- **Ask with buttons:** when there are a few clear options, it shows them to click.
- **Plan a new project** with tasks and suggested people, shown as a draft to edit and
  approve.
- **Draft an email** to people you work with (on a shared project or in your team). The
  draft appears on a card where you can edit it; only its **Send** button sends it, one message per person, with
  replies going to you. This needs `SMTP_URL` (Mailpit locally).
- **Create document templates**, previewed before you save them.

### Demo Flawiusz

Load the optional fixture into a migrated local development database. From
PowerShell at the repo root:

```powershell
Get-Content -Raw prisma/seed-flawiusz-demo.sql | docker compose exec -T db psql -v ON_ERROR_STOP=1 -U app_user -d flawment
```

In a POSIX shell, use
`docker compose exec -T db psql -v ON_ERROR_STOP=1 -U app_user -d flawment < prisma/seed-flawiusz-demo.sql`.
Sign in as `flawiusz.demo.manager@example.test` with `FlawiuszDemo2026!`.
The fixture uses the current Warsaw week. Rerunning resets the seeded tasks
and moves the fictional time off to next week.

1. Ask **“Plan a demo dashboard for next week with an API, a React UI and
   accessibility checks. Consider only Adam Demo, Ola Demo and Nina Demo.
   Check availability and explain who fits. Show me a draft.”**
2. Expand **Tool activity** to see completed tool calls and their outcomes.
   The staffing lookup uses skills, job titles, visible completed-project
   memberships, recorded time off and the visible open-task count.
3. Open **Edit plan**, change a task or assignee, and click **Apply edits**.
   The draft stays in chat. **Create project** rechecks permissions and time off
   before saving the project, tasks and memberships together.
4. Ask **“Summarize last week for [Demo] Customer Portal. What was completed,
   and what was due that week and is still open?”** Expect **3 created,
   2 completed, and 2 due and still open**. Nina Demo is away the following
   Monday through Friday. Expand **Tool activity** to see `summarize_week`.

To show tool calls in a demo, expand **Tool activity** by the staffing
recommendation or weekly summary.

Flawiusz is scoped to Flawment and project work. Its tools use the signed-in
person's permissions. Others' time off shows only as dates: the type is visible only to
the person and their team lead. Project creation requires approval on the draft card,
and in the chat tasks are deleted and emails sent only from their cards.
Staffing suggestions are based on recorded data and cannot guarantee someone
has capacity. Weekly summaries use recorded completion dates and the task's
current state, so they omit reopened tasks and older completions without a
recorded date. The tool activity shows names and outcomes. Chat-only cards
(drafts, emails, questions with buttons) stay in the app, while read tools such as
the weekly summary also work through MCP.

## Set up integrations

Notifications work without any setup. For the rest:

- **Slack and Discord:** a project's owner or coordinator pastes a channel's incoming
  webhook address on the project's **Integrations** tab. Messages are sent from your
  machine, so this works locally too.
- **AI assistants (MCP):** create a token for **AI assistants** on **My profile → Sign-in &
  security**; Flawment shows the command that adds it to Claude Code. Other clients use
  `/api/mcp` with the header `Authorization: Bearer <token>`. A read token sees projects, tasks,
  the people its owner works with, their time off, the owner's notifications and documents
  written from templates, as its owner does, and for those who may start projects, who could
  staff a new one; a token that may also make changes adds, edits and
  moves tasks, comments, changes projects its owner manages (details, stages, new members),
  records its owner's time off and saves templates, with the app's own permissions and notifications.
  It can also send email to people its owner works with and delete tasks. There is no card to
  click here: the MCP client asks its user before each call, so keep that approval on for
  `send_email` and `delete_task`. The app cannot enforce it.
- **Calendar feed and access tokens:** on **My profile → Sign-in & security**. Google
  Calendar fetches the feed from its own servers, so subscribing needs a public
  address (a deployment), not `localhost`.
- **Daily deadline reminders and webhook retries** run on their own while the app is
  running (`npm run dev` or `npm start`): reminders once a day from 6:00 Warsaw time, or
  as soon as the app starts later that day, and webhook retries every 15 minutes. Set
  `DAILY_JOBS=off` to turn this off. On Vercel, where the app does not keep running, its
  cron calls `/api/cron/daily` once a day instead (`vercel.json`): set `CRON_SECRET` in the
  Vercel project's environment variables; without it the route refuses every call. To run
  the jobs by hand, set it in `.env` and call
  `curl -H "Authorization: Bearer <secret>" http://localhost:3000/api/cron/daily`.
- `APP_URL` sets the address used in links sent outside the app: Slack and Discord
  messages and the emails with a password link. Emails (password links and those sent
  from Flawiusz's drafts) need `SMTP_URL`; locally it is Mailpit. On Vercel it defaults to
  the production address.

More in the Wiki: [Integrations](https://github.com/natalia-kut/flawment/wiki/Integrations).

## Credits

Flawiusz icon: [Beaver](https://www.flaticon.com/free-icon/beaver_714030) by Magnific, [Flaticon](https://www.flaticon.com).
