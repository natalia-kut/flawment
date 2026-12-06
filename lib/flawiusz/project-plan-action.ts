"use server";

import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth/session";
import { createPlannedProject, ProjectPlanError } from "./project-plan";
import { prisma } from "@/lib/prisma";
import { canStartProject } from "@/lib/projects/service";

export async function listProjectPlanAssignees() {
  const actor = await currentUser();
  if (!actor || !await canStartProject(actor)) return { ok: false as const, error: "You cannot edit project staffing." };
  const users = await prisma.user.findMany({
    where: { is_active: true, role: "USER" },
    select: { id: true, first_name: true, last_name: true, username: true },
    orderBy: [{ last_name: "asc" }, { first_name: "asc" }, { id: "asc" }],
  });
  return { ok: true as const, people: users.map(({ id, first_name, last_name, username }) => (
    { id, name: `${first_name} ${last_name}`, username }
  )) };
}

export async function applyProjectPlan(plan: unknown) {
  const actor = await currentUser();
  if (!actor) return { ok: false as const, error: "Sign in to create the project." };
  try {
    const project = await createPlannedProject(actor, plan);
    revalidatePath("/");
    return { ok: true as const, project };
  } catch (error) {
    if (error instanceof ProjectPlanError) return { ok: false as const, error: error.message };
    console.error("Could not create planned project", error);
    return { ok: false as const, error: "The project could not be created. Please try again." };
  }
}
