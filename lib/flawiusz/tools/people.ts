import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { visibleProjects, type Actor } from "@/lib/rbac";
import { canSeeAbsenceReason } from "@/lib/time-off/availability";
import { absenceTypeLabels } from "@/lib/time-off/labels";
import { addDays, daySpan, workspaceToday } from "@/lib/time-off/dates";
import type { Prisma } from "@/src/generated/prisma/client";
import { defineTool } from "./define";
import { day, recordId } from "./inputs";
import { personName } from "./names";

const fullName = (user: { first_name: string; last_name: string }) => `${user.first_name} ${user.last_name}`;

/**
 * The people someone works with: everyone on a project they can see, and their own team.
 * A super admin runs every account, so sees every active person.
 */
export async function colleaguesWhere(actor: Actor): Promise<Prisma.UserWhereInput> {
  if (actor.role === "SUPER_ADMIN") return { is_active: true };
  const me = await prisma.user.findUnique({ where: { id: actor.id }, select: { team_id: true } });
  return {
    is_active: true,
    role: "USER",
    OR: [
      { id: actor.id },
      { memberships: { some: { project: visibleProjects(actor) } } },
      ...(me?.team_id ? [{ team_id: me.team_id }] : []),
    ],
  };
}

export const getCurrentUser = defineTool({
  name: "get_current_user",
  description: "Returns who the user is: id, name, pronouns, job title, team, whether they lead it, and their projects with their role in each. Use it for questions about \"me\", \"my\" or \"mine\".",
  status: "Checking who you are…",
  input: z.object({}),
  async run(_, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const user = await prisma.user.findUnique({
      where: { id: actor.id },
      select: {
        id: true, first_name: true, last_name: true, pronouns: true, role: true, team_lead: true,
        job_title: { select: { name: true } }, team: { select: { name: true } },
        memberships: {
          select: { role: true, project: { select: { id: true, name: true, status: true } } },
          orderBy: { project: { start_date: "desc" } }, take: 50,
        },
      },
    });
    if (!user) return { ok: false, error: "Sign in first." };
    return { ok: true, value: {
      id: user.id, name: fullName(user), first_name: user.first_name, pronouns: user.pronouns,
      super_admin: user.role === "SUPER_ADMIN",
      job_title: user.job_title?.name ?? null, team: user.team?.name ?? null, team_lead: user.team_lead,
      projects: user.memberships.map(({ role, project }) => ({ ...project, my_role: role })),
    } };
  },
});

export const findPeople = defineTool({
  name: "find_people",
  description: "Finds people the user works with (on a shared project or in their team) by name, username or job title. Returns ids, names, job titles and teams, up to 20 at a time.",
  status: "Looking for people…",
  input: z.object({ search: z.string().trim().min(1).max(100).optional(), after_id: recordId.optional() }),
  async run({ search, after_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const people = await prisma.user.findMany({
      where: {
        AND: [
          await colleaguesWhere(actor),
          after_id ? { id: { gt: after_id } } : {},
          search ? { AND: search.split(/\s+/).map((term) => ({ OR: [
            { first_name: { contains: term, mode: "insensitive" as const } },
            { last_name: { contains: term, mode: "insensitive" as const } },
            { username: { contains: term, mode: "insensitive" as const } },
            { job_title: { name: { contains: term, mode: "insensitive" as const } } },
          ] })) } : {},
        ],
      },
      select: { id: true, first_name: true, last_name: true, job_title: { select: { name: true } }, team: { select: { name: true } } },
      orderBy: { id: "asc" }, take: 21,
    });
    return { ok: true, value: {
      people: people.slice(0, 20).map((person) => ({
        id: person.id, name: fullName(person), job_title: person.job_title?.name ?? null, team: person.team?.name ?? null,
      })),
      next_after_id: people.length > 20 ? people[19].id : null,
    } };
  },
});

export const listAbsences = defineTool({
  name: "list_absences",
  description: "Lists recorded time off of the people the user works with, between from and to (inclusive, at most 92 days; default: today and the next 13 days). Filter by project or person. The type of absence is only included where the user may see it (their own and, for a team lead, their team's).",
  status: "Checking the calendar of absences…",
  input: z.object({ from: day.optional(), to: day.optional(), project_id: recordId.optional(), person_id: recordId.optional() }),
  async run({ from, to, project_id, person_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    from ??= workspaceToday();
    to ??= addDays(from, 13);
    if (from > to || daySpan(from, to) > 92) return { ok: false, error: "Provide an ordered range of up to 92 days." };
    if (project_id && !await prisma.project.findFirst({ where: { id: project_id, ...visibleProjects(actor) }, select: { id: true } })) {
      return { ok: false, error: "Project unavailable." };
    }
    const viewer = await prisma.user.findUnique({ where: { id: actor.id }, select: { id: true, team_id: true, team_lead: true } });
    if (!viewer) return { ok: false, error: "Sign in first." };
    const absences = await prisma.absence.findMany({
      where: {
        start_date: { lte: new Date(to) }, end_date: { gte: new Date(from) },
        user: {
          AND: [
            await colleaguesWhere(actor),
            person_id ? { id: person_id } : {},
            project_id ? { memberships: { some: { project_id } } } : {},
          ],
        },
      },
      select: { id: true, start_date: true, end_date: true, type: true, user: { select: { id: true, first_name: true, last_name: true, team_id: true } } },
      orderBy: [{ start_date: "asc" }, { id: "asc" }], take: 101,
    });
    return { ok: true, value: {
      from, to,
      absences: absences.slice(0, 100).map(({ id, start_date, end_date, type, user }) => ({
        // Only their own can be removed, with remove_time_off.
        ...(user.id === actor.id ? { absence_id: id } : {}),
        person: { id: user.id, name: personName(user, actor.id), ...(user.id === actor.id ? { is_current_user: true } : {}) },
        from: start_date.toISOString().slice(0, 10), to: end_date.toISOString().slice(0, 10),
        ...(canSeeAbsenceReason(viewer, user) ? { type: absenceTypeLabels[type] } : {}),
      })),
      more: absences.length > 100,
      note: "Only recorded time off is listed; someone missing here may still be unavailable.",
    } };
  },
});
