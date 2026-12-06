-- Optional fixture for a migrated LOCAL database. Demo login:
-- flawiusz.demo.manager@example.test / FlawiuszDemo2026!
-- Rerunning brings the demo dates up to date and resets the seeded tasks.
BEGIN;

DO $demo$
DECLARE
  this_monday date := date_trunc('week', now() AT TIME ZONE 'Europe/Warsaw')::date;
  last_monday date := this_monday - 7;
  next_monday date := this_monday + 7;
  manager_id integer;
  backend_id integer;
  frontend_id integer;
  qa_id integer;
  active_project_id integer;
  history_project_id integer;
  task_id integer;
  fixture record;
  account record;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('flawment:flawiusz-demo-seed'));

  INSERT INTO "JobTitle" ("name", "name_key", "can_lead") VALUES
    ('Demo Project Manager', 'demo project manager', true),
    ('Demo Backend Developer', 'demo backend developer', false),
    ('Demo Frontend Developer', 'demo frontend developer', false),
    ('Demo QA Engineer', 'demo qa engineer', false)
  ON CONFLICT ("name_key") DO NOTHING;

  INSERT INTO "User" ("username", "email", "password", "first_name", "last_name", "job_title_id", "skills")
  SELECT username, username || '@example.test',
         CASE WHEN username = 'flawiusz.demo.manager' THEN
           'scrypt$d4ec1637b44daa461d0b563fcf944fe6$b2835ac1acfaf2c1c3e84f931d0e50f4a8d4d96cbf3caf5fade0477d5e700a89'
         ELSE 'demo-lookup-only' END,
         first_name, 'Demo', job_title."id", skills
  FROM (VALUES
    ('flawiusz.demo.manager', 'Marta', 'demo project manager', ARRAY['Project planning', 'Stakeholder management']),
    ('flawiusz.demo.backend', 'Adam', 'demo backend developer', ARRAY['TypeScript', 'PostgreSQL', 'REST API']),
    ('flawiusz.demo.frontend', 'Ola', 'demo frontend developer', ARRAY['React', 'TypeScript', 'Accessibility']),
    ('flawiusz.demo.qa', 'Nina', 'demo qa engineer', ARRAY['Playwright', 'Accessibility', 'QA'])
  ) AS seed(username, first_name, title_key, skills)
  JOIN "JobTitle" AS job_title ON job_title."name_key" = seed.title_key
  ON CONFLICT ("username") DO NOTHING;

  FOR account IN
    SELECT "id", "username", "email", "role", "is_active", "last_name"
    FROM "User"
    WHERE "username" IN ('flawiusz.demo.manager', 'flawiusz.demo.backend', 'flawiusz.demo.frontend', 'flawiusz.demo.qa')
  LOOP
    IF account."email" <> account."username" || '@example.test' OR account."last_name" <> 'Demo'
       OR account."role" <> 'USER' OR NOT account."is_active" THEN
      RAISE EXCEPTION 'Unexpected existing account for %; seed cancelled.', account."username";
    END IF;
    CASE account."username"
      WHEN 'flawiusz.demo.manager' THEN manager_id := account."id";
      WHEN 'flawiusz.demo.backend' THEN backend_id := account."id";
      WHEN 'flawiusz.demo.frontend' THEN frontend_id := account."id";
      WHEN 'flawiusz.demo.qa' THEN qa_id := account."id";
    END CASE;
  END LOOP;

  SELECT "id" INTO active_project_id FROM "Project"
  WHERE "owner_id" = manager_id AND "name" = '[Demo] Customer Portal' ORDER BY "id" LIMIT 1;
  IF active_project_id IS NULL THEN
    INSERT INTO "Project" ("name", "description", "owner_id", "start_date", "end_date", "status", "updated_at")
    VALUES ('[Demo] Customer Portal', 'Fictional client portal used for the Flawiusz weekly recap.',
            manager_id, last_monday - 7, next_monday + 11, 'IN_PROGRESS', now())
    RETURNING "id" INTO active_project_id;
  ELSE
    UPDATE "Project" SET "start_date" = last_monday - 7, "end_date" = next_monday + 11
    WHERE "id" = active_project_id;
  END IF;

  SELECT "id" INTO history_project_id FROM "Project"
  WHERE "owner_id" = manager_id AND "name" = '[Demo] Service Status Dashboard' ORDER BY "id" LIMIT 1;
  IF history_project_id IS NULL THEN
    INSERT INTO "Project" ("name", "description", "owner_id", "start_date", "end_date", "status", "updated_at")
    VALUES ('[Demo] Service Status Dashboard', 'Completed dashboard with an API and an accessible React interface.',
            manager_id, last_monday - 42, last_monday - 7, 'COMPLETED', now())
    RETURNING "id" INTO history_project_id;
  END IF;

  INSERT INTO "ProjectMembership" ("project_id", "user_id", "role") VALUES
    (active_project_id, manager_id, 'OWNER'), (active_project_id, backend_id, 'CONTRIBUTOR'),
    (active_project_id, frontend_id, 'COORDINATOR'), (active_project_id, qa_id, 'CONTRIBUTOR'),
    (history_project_id, manager_id, 'OWNER'), (history_project_id, backend_id, 'CONTRIBUTOR'),
    (history_project_id, frontend_id, 'COORDINATOR')
  ON CONFLICT ("project_id", "user_id") DO NOTHING;

  -- Nina is away for the whole next work week. The agent sees dates only.
  UPDATE "Absence" SET "start_date" = next_monday, "end_date" = next_monday + 4
  WHERE "user_id" = qa_id AND "note" = '[Flawiusz demo] planned time off';
  IF NOT FOUND THEN
    INSERT INTO "Absence" ("user_id", "type", "start_date", "end_date", "note")
    VALUES (qa_id, 'VACATION', next_monday, next_monday + 4, '[Flawiusz demo] planned time off');
  END IF;

  FOR fixture IN SELECT * FROM (VALUES
    ('Draft the login flow', frontend_id, 0, 1, 1, 'COMPLETED'::"TaskStatus"),
    ('Build the profile API', backend_id, -2, 3, 3, 'COMPLETED'::"TaskStatus"),
    ('Run the accessibility checks', qa_id, 2, 4, NULL, 'IN_PROGRESS'::"TaskStatus"),
    ('Review the portal copy', frontend_id, 3, 4, NULL, 'TO_DO'::"TaskStatus"),
    ('Prepare the handoff', manager_id, 7, 9, NULL, 'TO_DO'::"TaskStatus")
  ) AS seed(title, assignee, created_offset, due_offset, completed_offset, task_status)
  LOOP
    SELECT "id" INTO task_id FROM "Task"
    WHERE "project_id" = active_project_id AND "created_by" = manager_id
      AND "title" = fixture.title AND "description" = '[Flawiusz demo] Weekly recap fixture.'
    ORDER BY "id" LIMIT 1;
    IF task_id IS NULL THEN
      INSERT INTO "Task" ("title", "description", "project_id", "assigned_to", "created_by",
                          "deadline", "status", "created_at", "completed_at", "updated_at")
      VALUES (fixture.title, '[Flawiusz demo] Weekly recap fixture.', active_project_id,
              fixture.assignee, manager_id, last_monday + fixture.due_offset, fixture.task_status,
              last_monday + fixture.created_offset + time '12:00',
              last_monday + fixture.completed_offset + time '12:00', now());
    ELSE
      UPDATE "Task" SET "assigned_to" = fixture.assignee, "status" = fixture.task_status,
        "deadline" = last_monday + fixture.due_offset,
        "created_at" = last_monday + fixture.created_offset + time '12:00',
        "completed_at" = last_monday + fixture.completed_offset + time '12:00',
        "updated_at" = now()
      WHERE "id" = task_id;
    END IF;
  END LOOP;
END;
$demo$;

COMMIT;
