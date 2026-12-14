import { prisma } from "@/lib/prisma";
import { actionError } from "@/lib/action-error";
import { visibleProjects, type Actor } from "@/lib/rbac";
import type { Prisma } from "@/src/generated/prisma/client";
import { toCustomTemplate } from "./data";
import { parseTemplateInput, templateGoneMessage, type DocumentTemplate } from "./template-schema";

// Not "use server": these take the user as an argument, which a browser must never choose.

export type ActionResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function parseCustomId(templateId: string) {
  const match = /^custom-(\d+)$/.exec(templateId);
  return match ? Number(match[1]) : null;
}

export function ownTemplates(user: Actor) {
  return user.role === "SUPER_ADMIN" ? {} : { owner_id: user.id };
}

export async function canUseProject(user: Actor, projectId: number) {
  return (await prisma.project.count({ where: { id: projectId, ...visibleProjects(user) } })) > 0;
}

export const STALE = "This template was changed somewhere else in the meantime (another tab or Flawiusz). Your edits are still here: copy what you need, then reload the page to see the latest version.";

/**
 * Creates a template in projectId; editing keeps the template in its project.
 * `expectedVersion` (the template's `version` when the editor opened) refuses to
 * replace a template that was saved since, so an old copy never wins silently.
 */
export async function saveTemplateFor(
  user: Actor,
  templateId: string | null,
  input: unknown,
  projectId: number | null = null,
  expectedVersion?: string,
): Promise<ActionResult<DocumentTemplate>> {
  const parsed = parseTemplateInput(input);
  if (!parsed.ok) return parsed;

  const data = {
    name: parsed.value.name,
    description: parsed.value.description || null,
    blocks: parsed.value.blocks as Prisma.InputJsonValue,
    show_status: parsed.value.showStatus,
    show_name: parsed.value.showName,
  };

  try {
    const id = templateId ? parseCustomId(templateId) : null;
    if (templateId && id === null) return { ok: false, error: "Built-in templates cannot be changed." };
    if (!id && projectId !== null && !(await canUseProject(user, projectId))) {
      return { ok: false, error: "You do not have access to this project." };
    }

    if (id && expectedVersion) {
      const version = new Date(expectedVersion);
      if (Number.isNaN(version.getTime())) return { ok: false, error: STALE };
      const changed = await prisma.documentTemplate.updateMany({ where: { id, ...ownTemplates(user), updated_at: version }, data });
      if (changed.count !== 1) {
        const exists = await prisma.documentTemplate.count({ where: { id, ...ownTemplates(user) } });
        return { ok: false, error: exists ? STALE : templateGoneMessage };
      }
      return { ok: true, value: toCustomTemplate(await prisma.documentTemplate.findUniqueOrThrow({ where: { id } })) };
    }
    if (id) {
      // Deleted meanwhile: say so, as retrying can never succeed.
      const changed = await prisma.documentTemplate.updateMany({ where: { id, ...ownTemplates(user) }, data });
      if (changed.count !== 1) return { ok: false, error: templateGoneMessage };
      return { ok: true, value: toCustomTemplate(await prisma.documentTemplate.findUniqueOrThrow({ where: { id } })) };
    }
    const record = await prisma.documentTemplate.create({ data: { ...data, owner_id: user.id, project_id: projectId } });
    return { ok: true, value: toCustomTemplate(record) };
  } catch (error) {
    return { ok: false, error: actionError(error, null, "The template could not be saved. Try again.") };
  }
}

/** Changes only the name, so renaming from an old page cannot bring back old content. */
