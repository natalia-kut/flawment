"use client";

import { useEffect, useRef, useState } from "react";
import TemplatePreviewDialog from "@/components/documents/template-preview-dialog";
import { DocumentProposalCard, proposalTemplate } from "./document-proposal-card";
import { Markdown } from "./markdown";
import { ProjectPlanCard } from "./project-plan-card";
import { EmailDraftCard } from "./email-draft-card";
import { TaskDeletionCard } from "./task-deletion-card";
import { ChoiceCard } from "./choice-card";
import type { FlawiuszChat } from "./use-flawiusz-chat";
import "./flawiusz.css";

export function ChatLog({
  chat,
  onOpenTemplate,
  onOpenProject,
  className,
}: {
  chat: FlawiuszChat;
  onOpenTemplate: (templateId: string) => void;
  onOpenProject?: () => void;
  className: string;
}) {
  const logRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [previewing, setPreviewing] = useState<{ messageId: number; index: number } | null>(null);

  useEffect(() => {
    if (followLatest.current) logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [chat.messages, chat.status]);

  const previewed = previewing
    ? chat.messages.find((message) => message.id === previewing.messageId)?.proposals[previewing.index]
    : undefined;

  // While Flawiusz works, its status shows inside the reply bubble it is writing.
  const workingId = chat.busy ? chat.messages.at(-1)?.id : undefined;

  // The preview dialog sits outside the log, which screen readers announce as it changes;
  // aria-busy holds the announcement until the whole answer is there.
  return (
    <>
    <div className={`flawiusz-log ${className}`} ref={logRef} role="log" aria-label="Chat messages" aria-busy={chat.busy}
      tabIndex={chat.messages.length ? 0 : -1}
      onScroll={(event) => {
        const log = event.currentTarget;
        followLatest.current = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
      }}>
      {chat.messages.map((message) => (
        <div className={`flawiusz-message ${message.role}`} key={message.id}>
          {message.role === "user" ? (
            <p>{message.content}</p>
          ) : (
            <>
              {message.content && <Markdown text={message.content} />}
              {!!message.toolActivity?.length && <details className="flawiusz-tool-activity">
                <summary>Tool activity ({message.toolActivity.length})</summary>
                <ol>{message.toolActivity.map(({ name, ok }, index) => (
                  <li key={index}><code>{name}</code> <span>{ok ? "Completed" : "Failed"}</span></li>
                ))}</ol>
              </details>}
              {message.choice && (
                <ChoiceCard choice={message.choice} onAnswer={(answer) => void chat.send(answer)}
                  // Only the latest question can be answered.
                  disabled={chat.busy || message.id !== chat.messages.at(-1)?.id} />
              )}
              {message.projectChoices.length > 0 && (
                <div className="flawiusz-choices">
                  {[...message.projectChoices, { id: null, name: "All my projects" }].map((choice) => (
                    <button
                      // Only the latest question can be answered.
                      disabled={chat.busy || message.id !== chat.messages.at(-1)?.id}
                      key={choice.id ?? "all"}
                      onClick={() => void chat.send(choice.name, choice.id)}
                      type="button"
                    >
                      {choice.name}
                    </button>
                  ))}
                </div>
              )}
              {message.proposals.map((proposal, index) => (
                <DocumentProposalCard
                  key={index}
                  onOpen={() => proposal.savedId && onOpenTemplate(proposal.savedId)}
                  onPreview={() => setPreviewing({ messageId: message.id, index })}
                  onSave={() => void chat.saveProposal(message.id, index)}
                  onSaveAsNew={() => void chat.saveProposal(message.id, index, true)}
                  proposal={proposal}
                />
              ))}
              {message.projectPlans?.map((draft, index) => (
                <ProjectPlanCard key={index} draft={draft} onOpen={onOpenProject}
                  onEdit={(edit) => chat.editProjectPlan(message.id, index, edit)}
                  onCreate={() => void chat.createProject(message.id, index)} />
              ))}
              {message.emailDrafts?.map((draft, index) => (
                <EmailDraftCard key={index} draft={draft}
                  onEdit={(edit) => chat.editEmail(message.id, index, edit)}
                  onSend={() => void chat.sendEmail(message.id, index)} />
              ))}
              {message.taskDeletions?.map((deletion, index) => (
                <TaskDeletionCard key={index} deletion={deletion} onDelete={() => void chat.deleteTasks(message.id, index)} />
              ))}
              {message.templates.map((template) => (
                <div className="flawiusz-template" key={template.id}>
                  <span>
                    Saved template <strong>{template.name}</strong>
                  </span>
                  <button type="button" className="secondary-button" onClick={() => onOpenTemplate(template.id)}>
                    Open in Documents
                  </button>
                </div>
              ))}
              {message.error && <p className="flawiusz-error" role="alert">{message.error}</p>}
              {chat.canRetry && message.id === chat.messages.at(-1)?.id && (
                <button type="button" className="secondary-button flawiusz-retry" onClick={() => void chat.retry()}>
                  Try again
                </button>
              )}
              {message.id === workingId && (
                <p className="flawiusz-status">
                  <span className="flawiusz-typing" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                  {chat.status}
                </p>
              )}
            </>
          )}
        </div>
      ))}
    </div>

      {previewing && previewed && (
        <TemplatePreviewDialog
          initialProjectId={previewed.projectId}
          onClose={() => setPreviewing(null)}
          onSave={() => void chat.saveProposal(previewing.messageId, previewing.index, previewed.gone)}
          saved={Boolean(previewed.savedId)}
          saving={Boolean(previewed.saving)}
          template={proposalTemplate(previewed)}
        />
      )}
    </>
  );
}
