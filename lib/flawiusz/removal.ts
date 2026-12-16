import { prisma } from "@/lib/prisma";
import { mutateProject, ProjectError } from "@/lib/projects/service";
import { can, visibleProjects, type Actor } from "@/lib/rbac";
import { mutateStage, StageError } from "@/lib/stages/service";
import { form } from "./tools/service-call";

/** A stage to delete or a person to take off a project: nothing happens until the user confirms it. */
export type Removal = {
  kind: "stage" | "member";
  /** The stage or the person. */
  id: number;
  name: string;
  project: { id: number; name: string };
  /** Tasks that stay in the project, without this stage or this assignee. */
  tasks: number;
};

export class RemovalError extends Error {}

/** Checked before the card is shown, so nobody is asked to confirm what they may not do. */
export async function prepareStageRemoval(actor: Actor, stageId: number): Promise<Removal> {
  const stage = await prisma.projectStage.findFirst({
    where: { id: stageId, project: visibleProjects(actor) },
    select: {
      id: true, name: true, _count: { select: { tasks: true } },
      project: { select: { id: true, name: true, memberships: { where: { user_id: actor.id }, select: { role: true } } } },
    },
  });
  if (!stage) throw new RemovalError("Stage unavailable.");
  if (!can(stage.project.memberships[0]?.role ?? null, "project:update", actor.role)) {
    throw new RemovalError("Only people who manage the project can delete its stages.");
  }
  return { kind: "stage", id: stage.id, name: stage.name, project: { id: stage.project.id, name: stage.project.name }, tasks: stage._count.tasks };
}

export async function prepareMemberRemoval(actor: Actor, projectId: number, userId: number): Promise<Removal> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, ...visibleProjects(actor) },
    select: {
      id: true, name: true, owner_id: true,
      memberships: { where: { user_id: { in: [actor.id, userId] } }, select: { role: true, user_id: true, user: { select: { first_name: true, last_name: true, role: true } } } },
      _count: { select: { tasks: { where: { assigned_to: userId } } } },
    },
  });
  if (!project) throw new RemovalError("Project unavailable.");
  const mine = project.memberships.find((member) => member.user_id === actor.id)?.role ?? null;
  if (!can(mine, "members:manage", actor.role)) throw new RemovalError("Only people who manage the project can remove its members.");
  const member = project.memberships.find((item) => item.user_id === userId);
  if (!member || member.user.role === "SUPER_ADMIN") throw new RemovalError("This person is not a member of the project.");
  if (userId === project.owner_id) throw new RemovalError("The project owner cannot be removed.");
  if (member.role !== "CONTRIBUTOR" && !can(mine, "members:roles", actor.role)) throw new RemovalError("Coordinators can only remove contributors.");
  return {
    kind: "member", id: userId, name: `${member.user.first_name} ${member.user.last_name}`,
    project: { id: project.id, name: project.name }, tasks: project._count.tasks,
  };
}

/** The services check everything again; their refusals are meant for the person. */
export async function applyRemoval(actor: Actor, { kind, id, projectId }: { kind: Removal["kind"]; id: number; projectId: number }) {
  try {
    if (kind === "stage") await mutateStage(actor, form({ operation: "delete", project_id: projectId, stage_id: id }));
    else await mutateProject(actor, form({ operation: "remove", project_id: projectId, user_id: id }));
  } catch (error) {
    if (error instanceof StageError || error instanceof ProjectError) throw new RemovalError(error.message);
    throw error;
  }
}
