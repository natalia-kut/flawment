import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { visibleProjects } from "@/lib/rbac";
import { defineTool } from "./define";
import { recordId } from "./inputs";

export const listComments = defineTool({
  name: "list_comments",
  description: "Lists the latest comments across all tasks the user can see, newest first, 20 at a time, with the total and each comment's task. Filter by project or author. Use it instead of opening tasks one by one; for one task's discussion use get_task.",
  status: "Reading the discussions…",
  input: z.object({ project_id: recordId.optional(), author_id: recordId.optional(), before_id: recordId.optional() }),
  async run({ project_id, author_id, before_id }, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    const where = { deleted_at: null, author_id, task: { project: visibleProjects(actor), project_id } };
    const [total, comments] = await prisma.$transaction([
      prisma.taskComment.count({ where }),
      prisma.taskComment.findMany({
        where: before_id ? { ...where, id: { lt: before_id } } : where,
        // By id, the order they were written in, so paging does not skip any.
        orderBy: { id: "desc" }, take: 21,
        select: {
          id: true, parent_id: true, body: true, created_at: true,
          author: { select: { first_name: true, last_name: true } },
          task: { select: { id: true, title: true, project: { select: { id: true, name: true } } } },
        },
      }),
    ]);
    return { ok: true, value: {
      total,
      comments: comments.slice(0, 20).map(({ author, ...comment }) => ({
        ...comment, author: author ? `${author.first_name} ${author.last_name}` : "Former user",
      })),
      next_before_id: comments.length > 20 ? comments[19].id : null,
    } };
  },
});
