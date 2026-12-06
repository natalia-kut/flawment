import { z } from "zod";
import { getCurrentDate } from "./date";
import type { FlawiuszTool, ToolContext, ToolResult } from "./define";
import { getTemplateFormat, listTemplates, proposeTemplate, renderDocument, saveTemplateTool } from "./documents";
import { askProject, listProjects } from "./projects";
import { findPlanningCandidates, getProject, getTask, listTasks, proposeProjectPlan, summarizeWeek } from "./workspace";
import { addCommentTool, createTaskTool, updateTaskStatus } from "./task-writes";

export type { FlawiuszTool, ToolContext, ToolResult } from "./define";
export type { TemplateProposal } from "./documents";
export type { ProjectChoice } from "./projects";

export const flawiuszTools: FlawiuszTool[] = [
  getCurrentDate,
  getTemplateFormat,
  listProjects,
  getProject,
  listTasks,
  getTask,
  summarizeWeek,
  createTaskTool,
  updateTaskStatus,
  addCommentTool,
  findPlanningCandidates,
  proposeProjectPlan,
  askProject,
  listTemplates,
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
