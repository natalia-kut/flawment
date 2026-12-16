import { z } from "zod";
import { getCurrentDate } from "./date";
import type { FlawiuszTool, ToolContext, ToolResult } from "./define";
import { getTemplateFormat, listTemplates, proposeTemplate, renderDocument, saveTemplateTool, showDocument } from "./documents";
import { askProject, listProjects } from "./projects";
import { countTasks, findPlanningCandidates, getProject, getTask, listTasks, proposeProjectPlan, summarizeWeek } from "./workspace";
import { addCommentTool, createTaskTool, updateTask, updateTaskStatus } from "./task-writes";
import { findPeople, getCurrentUser, listAbsences } from "./people";
import { listNotifications } from "./notifications";
import { draftEmail } from "./email";
import { askUser } from "./ask";
import { listComments } from "./comments";
import { deleteTasks } from "./delete-tasks";
import { addProjectMember, createStage, updateProject, updateStage } from "./project-writes";
import { getProjectHealth } from "./project-health";
import { deleteStage, removeProjectMember } from "./removals";
import { addTimeOff, removeTimeOff } from "./time-off";

export type { FlawiuszTool, ToolContext, ToolResult } from "./define";
export type { ReadyDocument, TemplateProposal } from "./documents";
export type { ProjectChoice } from "./projects";
export type { ChoiceQuestion } from "./ask";

export const flawiuszTools: FlawiuszTool[] = [
  getCurrentDate,
  getCurrentUser,
  getTemplateFormat,
  listProjects,
  getProject,
  getProjectHealth,
  listTasks,
  getTask,
  listComments,
  countTasks,
  summarizeWeek,
  findPeople,
  listAbsences,
  listNotifications,
  createTaskTool,
  updateTask,
  updateTaskStatus,
  addCommentTool,
  deleteTasks,
  createStage,
  updateStage,
  deleteStage,
  updateProject,
  addProjectMember,
  removeProjectMember,
  addTimeOff,
  removeTimeOff,
  draftEmail,
  findPlanningCandidates,
  proposeProjectPlan,
  askProject,
  askUser,
  listTemplates,
  showDocument,
  renderDocument,
  proposeTemplate,
  saveTemplateTool,
];

export async function runTool(name: string, args: unknown, context: ToolContext): Promise<ToolResult> {
  const tool = flawiuszTools.find((candidate) => candidate.name === name);
  if (!tool) return { ok: false, error: `Unknown tool ${name}.` };
  return runDefinedTool(tool, args, context);
}

/** Validates and executes a tool for either chat or MCP. */
export async function runDefinedTool(tool: FlawiuszTool, args: unknown, context: ToolContext): Promise<ToolResult> {
  const parsed = tool.input.safeParse(args ?? {});
  if (!parsed.success) {
    return { ok: false, error: `Invalid arguments, so nothing was done. Fix them and call ${tool.name} again:\n${z.prettifyError(parsed.error)}` };
  }

  try {
    return await tool.run(parsed.data, context);
  } catch (error) {
    console.error(`Tool ${tool.name} failed`, error);
    return { ok: false, error: "The tool failed unexpectedly. Try again." };
  }
}
